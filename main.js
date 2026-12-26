// DummyTuber desktop app (Electron). Runs the same web app in its own window and serves it from a small
// local server inside the app, with the rig editor's save/import/install features. Your models, edits and
// exports live in your user folder (see Help > Open data folder), so updating the app keeps them.
const { app, BrowserWindow, Menu, shell, session, dialog, ipcMain } = require('electron');
const trackers = require('./trackers_main');
const integrations = require('./integrations_main');
const emotes = require('./emotes_main');
const obs = require('./obs_output');
const obsPlugin = require('./obs_plugin_main');
const http = require('http');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');

const NAME = 'CrashDummyVillain';
const APP_DIR = path.join(__dirname, 'app');                 // read-only inside the package
const DEFAULTS = path.join(APP_DIR, 'defaults');
let DATA, PROJECT, LAYERS, EDITS, ORIG, IMPORTED;

// ------------------------------------------------------------ data folder (first run: copy the bundled model + project)
function setupData() {
  DATA = path.join(app.getPath('userData'), 'data');
  for (const d of ['models', 'rig_project']) {
    const dst = path.join(DATA, d);
    if (!fs.existsSync(dst)) fs.cpSync(path.join(DEFAULTS, d), dst, { recursive: true });
  }
  fs.mkdirSync(path.join(DATA, 'exports'), { recursive: true });
  PROJECT = path.join(DATA, 'rig_project');
  LAYERS = path.join(PROJECT, 'layers');
  EDITS = path.join(PROJECT, 'edits.json');
  ORIG = path.join(PROJECT, 'originals');
  IMPORTED = path.join(PROJECT, 'imported.json');
}

// The model is copied only once, so an update of the app doesn't touch it. Offer the new one when they differ, once for each new one.
const mocHash = (dir) => { try { return crypto.createHash('sha256').update(fs.readFileSync(path.join(dir, 'models', NAME, NAME + '.moc3'))).digest('hex'); } catch (e) { return ''; } };
function resetModel() {          // what was there goes to a backup folder
  const bk = path.join(DATA, 'reset-backup-' + Date.now()); fs.mkdirSync(bk);
  for (const d of ['models', 'rig_project']) { if (fs.existsSync(path.join(DATA, d))) fs.renameSync(path.join(DATA, d), path.join(bk, d)); }
  setupData(); win.reload();
}
async function offerModelUpdate() {
  const newest = mocHash(DEFAULTS), mine = mocHash(DATA), seenFile = path.join(DATA, 'model-offered.txt');
  if (!newest || !mine || newest === mine || (fs.existsSync(seenFile) && fs.readFileSync(seenFile, 'utf8') === newest)) return;
  const r = await dialog.showMessageBox(win, { type: 'question', buttons: ['Keep mine', 'Update'], defaultId: 1, cancelId: 0,
    message: 'Update CrashDummyVillain?', detail: 'Your model is different from the one in this version of DummyTuber. It may be older. The new one turns his head properly when you look around.\n\nIf you changed him in the rig editor, updating undoes that. Your current model and rig edits are kept in a backup folder in the data folder.' });
  fs.writeFileSync(seenFile, newest);
  if (r.response === 1) resetModel();
}

// ------------------------------------------------------------ project API (same as editor_server.py)
const LEGS0 = new Set(['shin_R', 'shin_L', 'shoe_R', 'shoe_L', 'knee_R', 'knee_L']);
const HIPS0 = new Set(['pelvis', 'thigh_R', 'thigh_L']);
function defaultAttach(n, g) {
  if (LEGS0.has(n)) return 'legs';
  if (HIPS0.has(n)) return 'hips';
  if (n === 'neck' || n === 'neck_shadow') return 'neck';
  if (/^(arm|shoulder)_/.test(n)) return 'arm_' + n.slice(-1);
  if (/^(forearm|hand)_/.test(n)) return 'forearm_' + n.slice(-1);
  if (g === 'body' || g === 'extra') return 'body';
  if (n === 'skull_back') return 'skull';
  if (/^(side|earbase|earcap)_[LR]$/.test(n) || n === 'chin_under') return 'turn';
  if (n === 'face' || n === 'ear_L' || n === 'ear_R' || g === 'head') return 'head';
  return 'face';
}
const readJson = (p, dflt) => (fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : dflt);
const writeJson = (p, o) => fs.writeFileSync(p, JSON.stringify(o, null, 1));
function pngSize(p) { const b = Buffer.alloc(24); const fd = fs.openSync(p, 'r'); fs.readSync(fd, b, 0, 24, 0); fs.closeSync(fd); return [b.readUInt32BE(16), b.readUInt32BE(20)]; }
function loadProject() {
  const meta = readJson(path.join(LAYERS, 'layers.json'));
  const layers = [];
  for (const l0 of meta.layers.concat(readJson(IMPORTED, []))) {
    const l = Object.assign({}, l0), p = path.join(LAYERS, l.name + '.png');
    if (!fs.existsSync(p)) continue;
    [l.w, l.h] = pngSize(p);
    if (!l.attach) l.attach = defaultAttach(l.name, l.group);
    layers.push(l);
  }
  const custom = fs.existsSync(path.join(PROJECT, 'reference_custom.png'));
  return { layers, anchors: meta.anchors, edits: readJson(EDITS, null), server: true,
    reference: custom ? 'rig_project/reference_custom.png' : 'rig_project/reference.png', reference_custom: custom };
}
function pngFromDataUrl(d) {
  const b = Buffer.from(String(d).split(',').pop(), 'base64');
  if (b.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') throw new Error('Only PNG images can be stored.');
  return b;
}
function upload(req) {
  const kind = req.kind;
  if (kind === 'reference') { fs.writeFileSync(path.join(PROJECT, 'reference_custom.png'), pngFromDataUrl(req.data)); return { ok: true, url: 'rig_project/reference_custom.png' }; }
  if (kind === 'replace' || kind === 'restore') {
    const n = req.name, p = path.join(LAYERS, n + '.png'), keep = path.join(ORIG, n + '.png');
    if (!/^[A-Za-z0-9_]+$/.test(n) || !fs.existsSync(p)) throw new Error('No layer named ' + n);
    if (kind === 'replace') {
      fs.mkdirSync(ORIG, { recursive: true });
      if (!fs.existsSync(keep)) fs.copyFileSync(p, keep);
      fs.writeFileSync(p, pngFromDataUrl(req.data));
    } else {
      if (!fs.existsSync(keep)) throw new Error('This layer still has its original image.');
      fs.copyFileSync(keep, p);
    }
    const [w, h] = pngSize(p); return { ok: true, name: n, w, h };
  }
  const base = 'x_' + ((String(req.name || 'part').replace(/\.[^.]+$/, '').replace(/[^A-Za-z0-9_]+/g, '_').replace(/^_+|_+$/g, '')) || 'part');
  const taken = new Set(loadProject().layers.map((l) => l.name));
  let n = base, i = 2;
  while (taken.has(n) || fs.existsSync(path.join(LAYERS, n + '.png'))) n = base + '_' + i++;
  const p = path.join(LAYERS, n + '.png');
  fs.writeFileSync(p, pngFromDataUrl(req.data));
  const [w, h] = pngSize(p);
  const imp = readJson(IMPORTED, []);
  imp.push({ name: n, group: 'extra', x: Math.round((req.x || 0) - w / 2), y: Math.round((req.y || 0) - h / 2), w, h, attach: req.attach || 'body' });
  writeJson(IMPORTED, imp);
  return { ok: true, name: n, w, h, x: imp[imp.length - 1].x, y: imp[imp.length - 1].y };
}
function removeLayer(name) { writeJson(IMPORTED, readJson(IMPORTED, []).filter((l) => l.name !== name)); return { ok: true }; }
function unzip(buf) {           // the editor writes plain zips; deflated entries are handled too
  const files = [];
  let e = buf.length - 22; while (e >= 0 && buf.readUInt32LE(e) !== 0x06054b50) e--;
  if (e < 0) throw new Error('Not a zip file.');
  const n = buf.readUInt16LE(e + 10); let p = buf.readUInt32LE(e + 16);
  for (let i = 0; i < n; i++) {
    const method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20), nl = buf.readUInt16LE(p + 28), xl = buf.readUInt16LE(p + 30), cl = buf.readUInt16LE(p + 32);
    const off = buf.readUInt32LE(p + 42), name = buf.toString('utf8', p + 46, p + 46 + nl);
    p += 46 + nl + xl + cl;
    const lnl = buf.readUInt16LE(off + 26), lxl = buf.readUInt16LE(off + 28), data = buf.subarray(off + 30 + lnl + lxl, off + 30 + lnl + lxl + csize);
    files.push([name, method === 0 ? data : zlib.inflateRawSync(data)]);
  }
  return files;
}
function install(buf) {
  const files = unzip(buf);
  if (!files.some(([n]) => n.endsWith('.model3.json'))) throw new Error('That zip has no .model3.json in it.');
  for (const [n] of files) if (n.startsWith('/') || n.split('/').includes('..') || n.includes('\\')) throw new Error('Unsafe path in the zip: ' + n);
  const dest = path.join(DATA, 'models', NAME), tmp = dest + '.new';
  fs.rmSync(tmp, { recursive: true, force: true });
  for (const [n, d] of files) {
    if (n.endsWith('/')) continue;
    const rel = n.startsWith(NAME + '/') ? n.slice(NAME.length + 1) : n;
    const out = path.join(tmp, ...rel.split('/'));
    fs.mkdirSync(path.dirname(out), { recursive: true }); fs.writeFileSync(out, d);
  }
  if (fs.existsSync(dest)) {
    const bdir = path.join(DATA, 'models', '_backups'); fs.mkdirSync(bdir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
    fs.renameSync(dest, path.join(bdir, NAME + '-' + stamp));
    const old = fs.readdirSync(bdir).sort(); for (const o of old.slice(0, -5)) fs.rmSync(path.join(bdir, o), { recursive: true, force: true });
  }
  fs.renameSync(tmp, dest);
  fs.writeFileSync(path.join(DATA, 'exports', NAME + '.zip'), buf);
  return { ok: true, model: `models/${NAME}/${NAME}.model3.json`, zip: `exports/${NAME}.zip` };
}

// ------------------------------------------------------------ local server
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.png': 'image/png',
  '.wasm': 'application/wasm', '.task': 'application/octet-stream', '.moc3': 'application/octet-stream', '.zip': 'application/zip', '.css': 'text/css' };
function resolve(urlPath) {
  const rel = decodeURIComponent(urlPath).replace(/^\/+/, '') || 'index.html';
  const parts = rel.split('/');
  if (parts.includes('..')) return null;
  const root = ['models', 'rig_project', 'exports'].includes(parts[0]) ? DATA : APP_DIR;
  const p = path.join(root, ...parts);
  return p.startsWith(root) ? p : null;
}
// The port stays the same between starts: the page's saved settings and rules belong to its address, and OBS needs an
// address to point at. If something else has the port, any free one is used for this run.
const APP_PORT = +process.env.DT_APP_PORT || 18766;
// Other websites open on this PC must not reach the app: the Host check stops DNS rebinding, the Origin check stops
// cross-site posts.
function fromThisApp(req) {
  const hosts = [`127.0.0.1:${PORT}`, `localhost:${PORT}`], origin = req.headers.origin;
  return hosts.includes(req.headers.host) && (!origin || hosts.some((h) => origin === 'http://' + h));
}
function startServer() {
  const srv = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    const send = (code, obj) => { const b = Buffer.from(JSON.stringify(obj)); res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(b); };
    if (!fromThisApp(req)) return send(403, { ok: false, error: 'Refused' });
    if (url.pathname.startsWith('/live/') && (emotes.handle(req, res, url.pathname) || obs.handle(req, res, url.pathname))) return;
    if (url.pathname.startsWith('/api/')) {
      if (req.method === 'GET' && url.pathname === '/api/project') { try { return send(200, loadProject()); } catch (e) { return send(500, { ok: false, error: e.message }); } }
      const chunks = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        try {
          const body = Buffer.concat(chunks);
          if (url.pathname === '/api/install') return send(200, install(body));
          const j = JSON.parse(body.toString('utf8') || '{}');
          if (url.pathname === '/api/save') { writeJson(EDITS, j); return send(200, { ok: true }); }
          if (url.pathname === '/api/upload') return send(200, upload(j));
          if (url.pathname === '/api/remove') return send(200, removeLayer(j.name));
          send(404, { ok: false, error: 'unknown endpoint' });
        } catch (e) { console.error(e); send(500, { ok: false, error: e.message }); }
      });
      return;
    }
    const p = resolve(url.pathname);
    if (!p || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(p).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    fs.createReadStream(p).pipe(res);
  });
  srv.on('upgrade', (req, socket) => { if (fromThisApp(req)) obsPlugin.upgrade(req, socket, `http://127.0.0.1:${PORT}`); else socket.destroy(); });
  return new Promise((ok, fail) => {
    srv.on('error', (e) => { if (e.code === 'EADDRINUSE' && srv.triedPort !== 0) srv.listen(srv.triedPort = 0, '127.0.0.1'); else fail(e); });
    srv.on('listening', () => { PORT = srv.address().port; ok(PORT); });
    srv.listen(APP_PORT, '127.0.0.1');
  });
}

// ------------------------------------------------------------ window + menu
let win, PORT;
function createWindow(query = '') {
  win = new BrowserWindow({ width: 1440, height: 900, minWidth: 900, minHeight: 600, backgroundColor: '#111111', title: 'DummyTuber',
    icon: path.join(__dirname, 'build', 'icon.png'), webPreferences: { contextIsolation: true, backgroundThrottling: false, preload: path.join(__dirname, 'preload.js') } });
  win.loadURL(`http://127.0.0.1:${PORT}/${query}`);
  win.on('closed', () => obsPlugin.close());                  // its hidden windows must not keep the app open
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:\/\/(?!127\.0\.0\.1)/.test(url)) shell.openExternal(url); return { action: 'deny' }; });
}
function installObsPlugin() {
  const r = obsPlugin.install();
  if (win && !win.isDestroyed()) win.webContents.send('obsPlugin:panels', obsPlugin.panels());      // so the OBS section shows it's there
  return r;
}
function menu() {
  const isMac = process.platform === 'darwin';
  const tpl = [
    ...(isMac ? [{ role: 'appMenu' }] : []),
    { label: 'File', submenu: [
      { label: 'Open exports folder (VTube Studio zip)', click: () => shell.openPath(path.join(DATA, 'exports')) },
      { label: 'Open data folder', click: () => shell.openPath(DATA) },
      ...(process.platform === 'linux' ? [{ label: 'Install OBS plugin…', click: () => { const r = installObsPlugin(); dialog.showMessageBox(win, { type: r.ok ? 'info' : 'error', message: r.ok ? 'OBS plugin installed' : 'Could not install the OBS plugin', detail: r.message || r.error }); } }] : []),
      { label: 'Install Elgato Stream Deck plugin…', click: () => installStreamDeck().then((r) => { if (!r.ok) dialog.showMessageBox(win, { type: 'error', message: 'Could not open the Stream Deck plugin', detail: r.error }); }) },
      { type: 'separator' },
      { label: 'Reset model and rig project to the original…', click: async () => {
        const r = await dialog.showMessageBox(win, { type: 'warning', buttons: ['Cancel', 'Reset'], defaultId: 0, cancelId: 0,
          message: 'Reset to the original model?', detail: 'Your rig edits, added parts and installed model are moved to a backup folder in the data folder, and the original model comes back.' });
        if (r.response !== 1) return;
        resetModel();
      } },
      { type: 'separator' }, isMac ? { role: 'close' } : { role: 'quit' } ] },
    { label: 'View', submenu: [
      { label: 'Rig editor', accelerator: 'CmdOrCtrl+E', click: () => win.loadURL(`http://127.0.0.1:${PORT}/?edit=1`) },
      { label: 'VTuber view', accelerator: 'CmdOrCtrl+Shift+E', click: () => win.loadURL(`http://127.0.0.1:${PORT}/`) },
      { type: 'separator' }, { role: 'reload' }, { role: 'togglefullscreen' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { role: 'resetZoom' },
      { type: 'separator' }, { role: 'toggleDevTools' } ] },
    { label: 'Help', submenu: [{ label: 'About DummyTuber', click: () => dialog.showMessageBox(win, { message: 'DummyTuber ' + app.getVersion(),
      detail: 'VTuber app and rig editor for the CrashDummyVillain model.\nData folder: ' + DATA + '\nFace tracking: Google MediaPipe (Apache-2.0).' }) }] },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(tpl));
}

// The Elgato plugin is a .streamDeckPlugin file: opening it hands it to the Stream Deck app, which installs it.
async function installStreamDeck() {
  const name = 'com.dummytuber.control.streamDeckPlugin';
  const dst = path.join(app.getPath('temp'), name);
  try { fs.copyFileSync(path.join(__dirname, 'streamdeck', name), dst); } catch (e) { return { ok: false, error: e.message }; }
  const err = await shell.openPath(dst);
  return err ? { ok: false, error: err + ' (is the Elgato Stream Deck app installed?)' } : { ok: true };
}

app.whenReady().then(async () => {
  setupData();
  // the webcam (face tracking) and mic (lip sync) are used only inside this window
  session.defaultSession.setPermissionRequestHandler((wc, perm, cb) => cb(['media', 'mediaKeySystem', 'clipboard-sanitized-write'].includes(perm)));
  session.defaultSession.setPermissionCheckHandler((wc, perm) => ['media'].includes(perm));
  await startServer();
  trackers.setEmitter((id, frame) => { if (win && !win.isDestroyed()) win.webContents.send('tracker:frame', id, frame); });
  ipcMain.handle('tracker:start', (_e, id, kind, opts) => trackers.start(id, kind, opts));
  ipcMain.handle('tracker:stop', (_e, id) => trackers.stop(id));
  ipcMain.handle('tracker:status', () => trackers.status());
  ipcMain.handle('tracker:addresses', () => trackers.addresses());
  ipcMain.handle('live:info', () => ({ url: `http://127.0.0.1:${PORT}/?obs=1`, fixed: PORT === APP_PORT, viewers: obs.viewers() }));
  ipcMain.on('live:send', (_e, kind, data) => obs.send(kind, data));
  obs.setOnViewers((n) => { if (win && !win.isDestroyed()) win.webContents.send('live:viewers', n); });
  ipcMain.handle('integ:installStreamDeck', () => installStreamDeck());
  // integrations: actions requested over the control API / by Twitch & Discord rules run in the page
  const pending = new Map(); let seq = 0;
  ipcMain.on('control:result', (_e, id, result) => { const r = pending.get(id); if (r) { pending.delete(id); r(result); } });
  // fromPanel: the Dummy panel in OBS, which has a key, may do things the Control API may not
  const runInPage = (action, fromPanel = false) => new Promise((resolve) => {
    if (!win || win.isDestroyed()) return resolve({ ok: false, error: 'DummyTuber window is closed' });
    const id = ++seq; pending.set(id, resolve);
    win.webContents.send('control:run', id, action, fromPanel);
    setTimeout(() => { if (pending.has(id)) { pending.delete(id); resolve({ ok: false, error: 'timed out' }); } }, 5000);
  });
  obsPlugin.init({ userData: app.getPath('userData'), port: PORT, runAction: (action) => runInPage(action, true),
    onPanels: (n) => { if (win && !win.isDestroyed()) win.webContents.send('obsPlugin:panels', n); } });
  ipcMain.handle('obsPlugin:state', () => ({ ...obsPlugin.state(), panels: obsPlugin.panels() }));
  ipcMain.handle('obsPlugin:install', installObsPlugin);
  ipcMain.handle('obsPlugin:remove', () => obsPlugin.remove());
  ipcMain.on('obsPlugin:panel', (_e, content) => obsPlugin.showPanel(content));
  integrations.init({
    ipcMain, userData: app.getPath('userData'),
    sendToPage: (ch, ...a) => { if (win && !win.isDestroyed()) win.webContents.send(ch, ...a); },
    runAction: (action) => runInPage(action),
  });
  menu();
  createWindow(process.argv.includes('--edit') ? '?edit=1' : '');
  win.webContents.once('did-finish-load', () => setTimeout(() => { if (win && !win.isDestroyed()) offerModelUpdate().catch((e) => console.error(e)); }, 1500));
  if (process.env.DT_SCREENSHOT) {         // self-test: grab the window after it settles, then quit
    setTimeout(async () => { const img = await win.webContents.capturePage(); fs.writeFileSync(process.env.DT_SCREENSHOT, img.toPNG()); app.quit(); }, +(process.env.DT_WAIT || 12000));
  }
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on('window-all-closed', () => app.quit());
app.on('before-quit', () => { try { trackers.stopAll(); } catch (e) { /* ignore */ } });
