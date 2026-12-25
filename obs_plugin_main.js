// The OBS plugin (source in obs_plugin/): the avatar as an OBS source, and a Dummy panel inside OBS.
// It talks to this app over a plain local connection, opened as an HTTP upgrade on the app's own server:
//   dummytuber-frames  the avatar page drawn out of sight at the size OBS asks for, sent as finished pictures
//   dummytuber-panel   what the panel shows, one line of JSON at a time, and the actions its buttons send back
const { BrowserWindow } = require('electron');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const BUILT = path.join(__dirname, 'obs_plugin', 'dist', 'dummytuber.so');

// ------------------------------------------------------------ frames
const FRAME_MAGIC = 0x31465444;               // "DTF1"
const studios = new Map();                    // "width x height" -> { win, watchers }: sources of the same size share one

function studio(width, height, baseUrl) {
  const key = `${width}x${height}`;
  if (studios.has(key)) return studios.get(key);
  const win = new BrowserWindow({ width: 64, height: 64, show: false, frame: false, transparent: true, backgroundColor: '#00000000', useContentSize: true,
    webPreferences: { offscreen: { deviceScaleFactor: 1 }, contextIsolation: true, backgroundThrottling: false } });
  win.setContentSize(width, height);          // not when creating it: that would shrink it to fit this PC's screen
  const s = { win, watchers: new Set(), last: null };
  studios.set(key, s);
  win.webContents.on('paint', (_e, _dirty, image) => {
    const { width: w, height: h } = image.getSize(); if (!w || !h) return;
    const head = Buffer.alloc(12); head.writeUInt32LE(FRAME_MAGIC, 0); head.writeUInt32LE(w, 4); head.writeUInt32LE(h, 8);
    s.last = [head, image.toBitmap()];        // BGRA, already multiplied by its alpha
    for (const send of s.watchers) send(s.last);
  });
  win.webContents.on('render-process-gone', () => { if (!win.isDestroyed()) win.reload(); });
  win.loadURL(`${baseUrl}/?obs=1`);
  return s;
}
// Paint only for sources that are on screen, as fast as the fastest one wants
function pace(s) {
  if (s.win.isDestroyed()) return;
  const wanted = [...s.watchers].filter((w) => w.shown).map((w) => w.fps), wc = s.win.webContents;
  if (!wanted.length) return wc.stopPainting();
  wc.setFrameRate(Math.max(...wanted));
  if (!wc.isPainting()) wc.startPainting();
}
function streamFrames(socket, url, baseUrl) {
  const size = (name, usual) => Math.min(3840, Math.max(64, Math.round(+url.searchParams.get(name)) || usual));
  const width = size('width', 1920), height = size('height', 1080), key = `${width}x${height}`;
  const s = studio(width, height, baseUrl);
  let busy = false, next = null;              // an OBS that can't keep up gets the newest picture, not a queue of old ones
  const send = (frame) => {
    if (busy) { next = frame; return; }
    busy = true;
    socket.write(frame[0]);
    socket.write(frame[1], () => { busy = false; const n = next; next = null; if (n) send(n); });
  };
  send.shown = true; send.fps = Math.min(120, Math.max(1, Math.round(+url.searchParams.get('fps')) || 60));
  s.watchers.add(send); pace(s);
  if (s.last) send(s.last);
  socket.on('data', (d) => { send.shown = d[d.length - 1] !== 0x30; pace(s); });      // "0": not on screen in OBS, "1": on screen
  socket.on('close', () => {
    s.watchers.delete(send); pace(s);
    // changing a scene collection drops the source for a moment, so don't rush to close
    setTimeout(() => { if (!s.watchers.size && studios.get(key) === s) { studios.delete(key); if (!s.win.isDestroyed()) s.win.destroy(); } }, 5000);
  });
}

// ------------------------------------------------------------ panel
const panels = new Set();
let panelNow = null, onPanels = () => {}, runAction = async () => ({ ok: false, error: 'Not ready' });
const line = (o) => JSON.stringify(o) + '\n';
function showPanel(content) {
  panelNow = content;
  for (const p of panels) p.write(line({ panel: content }));
}
function streamPanel(socket) {
  panels.add(socket); onPanels(panels.size);
  if (panelNow) socket.write(line({ panel: panelNow }));
  let text = '';
  socket.on('data', async (d) => {
    text += d; if (text.length > 1e5) return socket.destroy();
    const lines = text.split('\n'); text = lines.pop();
    for (const l of lines) {
      let r; try { r = await runAction(JSON.parse(l)); } catch (e) { r = { ok: false, error: e.message }; }
      if (!socket.destroyed) socket.write(line({ said: r.ok ? r.message || 'Done' : r.error || 'That did not work', ok: !!r.ok }));
    }
  });
  socket.on('close', () => { panels.delete(socket); onPanels(panels.size); });
}

// ------------------------------------------------------------ installing: the same file works in a normal OBS and in the Flatpak
let dataDir = '', port = 0, secret = '';
const home = () => os.homedir();
const FLATPAK = 'com.obsproject.Studio';
function places() {
  const has = (...p) => { try { return fs.existsSync(path.join(...p)); } catch (e) { return false; } };
  const config = process.env.XDG_CONFIG_HOME || path.join(home(), '.config');
  return [
    { id: 'normal', name: 'OBS', root: path.join(config, 'obs-studio'),
      found: has(config, 'obs-studio') || (process.env.PATH || '').split(':').some((d) => d && has(d, 'obs')) },
    { id: 'flatpak', name: 'OBS (Flatpak)', root: path.join(home(), '.var/app', FLATPAK, 'config/obs-studio'),
      found: has(home(), '.var/app', FLATPAK) || has(home(), '.local/share/flatpak/app', FLATPAK) || has('/var/lib/flatpak/app', FLATPAK) },
  ].map((p) => ({ ...p, dir: path.join(p.root, 'plugins', 'dummytuber') }));
}
const pluginFile = (p) => path.join(p.dir, 'bin/64bit/dummytuber.so');
const installed = (p) => fs.existsSync(pluginFile(p));
// Written beside the old file, then swapped in: OBS may have it open
function put(file, content, mode) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.new`; fs.rmSync(tmp, { force: true });
  fs.writeFileSync(tmp, content, { mode }); fs.renameSync(tmp, file);
}
function installTo(p) {
  const file = pluginFile(p), ours = fs.readFileSync(BUILT);
  if (!installed(p) || !fs.readFileSync(file).equals(ours)) put(file, ours, 0o755);
  put(path.join(p.dir, 'data', 'link.json'), JSON.stringify({ port, key: secret }), 0o600);
}
function state() {
  if (process.platform !== 'linux') return { supported: false };
  return { supported: true, built: fs.existsSync(BUILT), places: places().filter((p) => p.found || installed(p)).map((p) => ({ name: p.name, installed: installed(p) })) };
}
function install() {
  const targets = places().filter((p) => p.found);
  if (!targets.length) return { ok: false, error: "Couldn't find OBS on this PC. Install it and open it once first." };
  if (!fs.existsSync(BUILT)) return { ok: false, error: 'This copy of DummyTuber has no OBS plugin in it (from source: run obs_plugin/build.sh first)' };
  try { targets.forEach(installTo); } catch (e) { return { ok: false, error: "Couldn't copy the plugin: " + e.message }; }
  return { ok: true, message: `Installed in ${targets.map((p) => p.name).join(' and ')}. Restart OBS to see it.` };
}
function remove() {
  try { for (const p of places()) if (installed(p)) fs.rmSync(p.dir, { recursive: true, force: true }); } catch (e) { return { ok: false, error: e.message }; }
  return { ok: true, message: 'Removed. Restart OBS to finish.' };
}

function init(o) {
  dataDir = o.userData; port = o.port; runAction = o.runAction; onPanels = o.onPanels;
  const keyFile = path.join(dataDir, 'obs_plugin_key');
  try { secret = fs.readFileSync(keyFile, 'utf8').trim(); } catch (e) { /* first start */ }
  if (!/^[0-9a-f]{48}$/.test(secret)) { secret = crypto.randomBytes(24).toString('hex'); fs.writeFileSync(keyFile, secret, { mode: 0o600 }); }
  // keep installed copies up to date with this app, and with the port it got this time
  if (process.platform === 'linux' && fs.existsSync(BUILT)) for (const p of places()) if (installed(p)) try { installTo(p); } catch (e) { console.warn('OBS plugin:', e.message); }
}
// The app's server hands over upgrade requests it has already checked for coming from this PC
function upgrade(req, socket, baseUrl) {
  const kind = String(req.headers.upgrade || '').toLowerCase(), url = new URL(req.url, 'http://x');
  const refuse = (why) => socket.end(`HTTP/1.1 ${why}\r\nConnection: close\r\n\r\n`);
  socket.on('error', () => socket.destroy());
  if (!['dummytuber-frames', 'dummytuber-panel'].includes(kind)) return refuse('400 Bad Request');
  // the panel can press DummyDeck pads, so it needs the key that installing the plugin gave it
  const given = Buffer.from(String(req.headers['x-dummytuber-key'] || '')), key = Buffer.from(secret);
  if (given.length !== key.length || !crypto.timingSafeEqual(given, key)) return refuse('403 Forbidden');
  socket.setNoDelay(true); socket.setTimeout(0);
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: ${kind}\r\n\r\n`);
  if (kind === 'dummytuber-frames') streamFrames(socket, url, baseUrl); else streamPanel(socket);
}
function close() {
  for (const s of studios.values()) if (!s.win.isDestroyed()) s.win.destroy();
  studios.clear(); for (const p of panels) p.destroy();
}
module.exports = { init, upgrade, showPanel, panels: () => panels.size, state, install, remove, close };
