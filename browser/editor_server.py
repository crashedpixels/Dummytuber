"""DummyTuber local server (Python standard library only).

Serves the DummyTuber folder and the rig editor's small APIs:
  GET  /api/project   -> the rig project's layers, pivots and saved edits
  POST /api/save      -> save the editor state to rig_project/edits.json
  POST /api/upload    -> add a part image, replace/restore a part image, or set a reference image
  POST /api/remove    -> forget an added part
  POST /api/install   -> unpack a model zip built in the browser into models/CrashDummyVillain (+ exports/)
"""
import base64
import datetime
import re
import threading
import http.server
import json
import os
import shutil
import socketserver
import subprocess
import sys
import tempfile
import traceback
import webbrowser
import zipfile

ROOT = os.path.dirname(os.path.abspath(__file__))
PROJECT = os.path.join(ROOT, 'rig_project')
LAYERS = os.path.join(PROJECT, 'layers')
EDITS = os.path.join(PROJECT, 'edits.json')
BUILDER = os.path.join(ROOT, 'rig_builder', 'build_model.py')
NAME = 'CrashDummyVillain'
PORT = int(os.environ.get('PORT', '8765'))
ORIG = os.path.join(PROJECT, 'originals')
IMPORTED = os.path.join(PROJECT, 'imported.json')


LEGS0 = {'shin_R', 'shin_L', 'shoe_R', 'shoe_L', 'knee_R', 'knee_L'}
HIPS0 = {'pelvis', 'thigh_R', 'thigh_L'}


def default_attach(name, group):
    if name in LEGS0:
        return 'legs'
    if name in HIPS0:
        return 'hips'
    if name in ('neck', 'neck_shadow'):
        return 'neck'
    if name.startswith(('arm_', 'shoulder_')):
        return 'arm_' + name[-1]
    if name.startswith(('forearm_', 'hand_')):
        return 'forearm_' + name[-1]
    if group in ('body', 'extra'):
        return 'body'
    if name in ('face', 'ear_L', 'ear_R') or group == 'head':
        return 'head'
    return 'face'


def png_size(path):
    with open(path, 'rb') as f:
        h = f.read(24)
    return int.from_bytes(h[16:20], 'big'), int.from_bytes(h[20:24], 'big')


def imported():
    return json.load(open(IMPORTED)) if os.path.exists(IMPORTED) else []


def load_project():
    meta = json.load(open(os.path.join(LAYERS, 'layers.json')))
    layers = []
    for l in meta['layers'] + imported():
        l = dict(l)
        path = os.path.join(LAYERS, l['name'] + '.png')
        if not os.path.exists(path):
            continue
        l['w'], l['h'] = png_size(path)           # an image may have been replaced
        l.setdefault('attach', default_attach(l['name'], l['group']))
        layers.append(l)
    edits = json.load(open(EDITS)) if os.path.exists(EDITS) else None
    custom = os.path.exists(os.path.join(PROJECT, 'reference_custom.png'))
    return dict(layers=layers, anchors=meta['anchors'], edits=edits, server=True,
                reference='rig_project/reference_custom.png' if custom else 'rig_project/reference.png', reference_custom=custom)


def upload(req):
    """{kind: layer|replace|reference, name, data: base64 PNG/JPEG data URL, x, y}"""
    from_b64 = base64.b64decode(req['data'].split(',', 1)[-1])
    kind = req['kind']
    if kind == 'reference':
        path = os.path.join(PROJECT, 'reference_custom.png')
        open(path, 'wb').write(from_b64)
        return dict(ok=True, url='rig_project/reference_custom.png')
    if kind == 'replace':
        n = req['name']
        path = os.path.join(LAYERS, n + '.png')
        if not os.path.exists(path):
            raise RuntimeError('No layer named ' + n)
        os.makedirs(ORIG, exist_ok=True)
        keep = os.path.join(ORIG, n + '.png')
        if not os.path.exists(keep):
            shutil.copy(path, keep)                     # the first version is kept, so "Restore image" can undo it
        save_png(from_b64, path)
        w, h = png_size(path)
        return dict(ok=True, name=n, w=w, h=h)
    if kind == 'restore':
        n = req['name']
        keep = os.path.join(ORIG, n + '.png')
        if not os.path.exists(keep):
            raise RuntimeError('This layer still has its original image.')
        shutil.copy(keep, os.path.join(LAYERS, n + '.png'))
        w, h = png_size(keep)
        return dict(ok=True, name=n, w=w, h=h)
    # new layer
    base = re.sub(r'[^A-Za-z0-9_]+', '_', os.path.splitext(req.get('name') or 'part')[0]).strip('_') or 'part'
    base = 'x_' + base
    taken = {l['name'] for l in load_project()['layers']}
    n, i = base, 2
    while n in taken or os.path.exists(os.path.join(LAYERS, n + '.png')):
        n, i = '%s_%d' % (base, i), i + 1
    path = os.path.join(LAYERS, n + '.png')
    save_png(from_b64, path)
    w, h = png_size(path)
    imp = imported()
    imp.append(dict(name=n, group='extra', x=int(req.get('x', 0) - w / 2), y=int(req.get('y', 0) - h / 2), w=w, h=h,
                    attach=req.get('attach', 'body')))
    json.dump(imp, open(IMPORTED, 'w'), indent=1)
    return dict(ok=True, name=n, w=w, h=h, x=imp[-1]['x'], y=imp[-1]['y'])


def save_png(data, path):
    """store any uploaded image as an RGBA PNG (Pillow if present; PNG bytes are kept as they are otherwise)"""
    try:
        from PIL import Image
        import io
        Image.open(io.BytesIO(data)).convert('RGBA').save(path)
    except ImportError:
        if data[:8] != b'\x89PNG\r\n\x1a\n':
            raise RuntimeError('Without Pillow only PNG images can be imported (pip install pillow).')
        open(path, 'wb').write(data)


def remove_layer(name):
    imp = [l for l in imported() if l['name'] != name]
    json.dump(imp, open(IMPORTED, 'w'), indent=1)
    return dict(ok=True)


def install(data):
    """Unpack a model zip made by the editor into models/<NAME> (the old one goes to models/_backups) and keep the zip."""
    import io
    z = zipfile.ZipFile(io.BytesIO(data))
    names = z.namelist()
    if not any(n.endswith('.model3.json') for n in names):
        raise RuntimeError('That zip has no .model3.json in it.')
    for n in names:
        if n.startswith('/') or '..' in n.split('/'):
            raise RuntimeError('Unsafe path in the zip: ' + n)
    dest = os.path.join(ROOT, 'models', NAME)
    tmp = dest + '.new'
    shutil.rmtree(tmp, ignore_errors=True)
    os.makedirs(tmp)
    for n in names:
        if n.endswith('/'):
            continue
        rel = n.split('/', 1)[1] if n.startswith(NAME + '/') else n
        out = os.path.join(tmp, *rel.split('/'))
        os.makedirs(os.path.dirname(out), exist_ok=True)
        with open(out, 'wb') as f:
            f.write(z.read(n))
    if os.path.isdir(dest):
        bdir = os.path.join(ROOT, 'models', '_backups')
        os.makedirs(bdir, exist_ok=True)
        stamp = datetime.datetime.now().strftime('%Y%m%d-%H%M%S')
        shutil.move(dest, os.path.join(bdir, NAME + '-' + stamp))
        for old in sorted(os.listdir(bdir))[:-5]:          # keep the five newest backups
            shutil.rmtree(os.path.join(bdir, old), ignore_errors=True)
    shutil.move(tmp, dest)
    ex = os.path.join(ROOT, 'exports')
    os.makedirs(ex, exist_ok=True)
    open(os.path.join(ex, NAME + '.zip'), 'wb').write(data)
    return dict(ok=True, model='models/%s/%s.model3.json' % (NAME, NAME), zip='exports/%s.zip' % NAME)


class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **k):
        super().__init__(*a, directory=ROOT, **k)

    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()

    def _json(self, code, obj):
        b = json.dumps(obj).encode()
        self.send_response(code)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(b)))
        self.end_headers()
        self.wfile.write(b)

    def _body(self):
        n = int(self.headers.get('Content-Length', 0))
        return json.loads(self.rfile.read(n) or b'{}')

    def do_GET(self):
        if self.path.split('?')[0] == '/api/project':
            return self._json(200, load_project())
        return super().do_GET()

    def do_POST(self):
        try:
            if self.path == '/api/save':
                st = self._body()
                json.dump(st, open(EDITS, 'w'), indent=1)
                return self._json(200, dict(ok=True))
            if self.path == '/api/upload':
                return self._json(200, upload(self._body()))
            if self.path == '/api/remove':
                return self._json(200, remove_layer(self._body()['name']))
            if self.path == '/api/install':
                n = int(self.headers.get('Content-Length', 0))
                return self._json(200, install(self.rfile.read(n)))
            self._json(404, dict(ok=False, error='unknown endpoint'))
        except Exception as e:
            traceback.print_exc()
            self._json(500, dict(ok=False, error=str(e)))

    def log_message(self, fmt, *args):
        if '/api/' in (args[0] if args else ''):
            sys.stderr.write('%s\n' % (fmt % args))


class Server(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True
    allow_reuse_address = True


if __name__ == '__main__':
    page = sys.argv[1] if len(sys.argv) > 1 else ''
    srv = None
    for port in range(PORT, PORT + 20):
        try:
            srv = Server(('127.0.0.1', port), Handler)
            break
        except OSError:
            print('Port %d is busy, trying %d' % (port, port + 1))
    if srv is None:
        sys.exit('No free port found.')
    url = 'http://localhost:%d/%s' % (port, page)
    print('DummyTuber is running at ' + url + '   (keep this window open; Ctrl+C or close it to stop)')
    if os.environ.get('NO_BROWSER') != '1':
        threading.Timer(0.8, lambda: webbrowser.open(url)).start()
    srv.serve_forever()
