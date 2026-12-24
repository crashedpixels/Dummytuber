// OBS browser source: the same page opened with ?obs=1 shows only the avatar, on a transparent background.
// The DummyTuber window does the tracking and sends each finished pose here; this passes it on to the OBS page as
// server-sent events. Models opened from a folder or a .vrm file exist only in the window, so the window uploads
// them here (kept in memory) for the OBS page to load.
const MAX_MODEL_BYTES = 1024 * 1024 * 1024;
const MAX_BACKLOG = 1024 * 1024;       // an OBS that can't keep up skips frames instead of filling memory

const viewers = new Set();
const KEPT = ['model', 'light', 'pad'];       // a viewer that connects later still needs the last of these
const latest = {};
let shared = { id: '', files: new Map(), bytes: 0 };
let onViewers = () => {};

const packet = (kind, data) => `event: ${kind}\ndata: ${JSON.stringify(data)}\n\n`;
function send(kind, data) {
  if (KEPT.includes(kind)) latest[kind] = data;
  const p = packet(kind, data);
  for (const res of viewers) if (kind !== 'frame' || res.writableLength < MAX_BACKLOG) res.write(p);
}
function stream(req, res) {
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' });
  res.write('retry: 1000\n\n');
  for (const [kind, data] of Object.entries(latest)) res.write(packet(kind, data));
  viewers.add(res); onViewers(viewers.size);
  req.on('close', () => { viewers.delete(res); onViewers(viewers.size); });
}
function upload(req, res, id, name) {
  if (id !== shared.id) shared = { id, files: new Map(), bytes: 0 };     // a new model replaces the last one
  const into = shared, chunks = [];
  req.on('data', (c) => {
    into.bytes += c.length;
    if (into.bytes > MAX_MODEL_BYTES) { res.writeHead(413); res.end(); req.destroy(); return; }
    chunks.push(c);
  });
  req.on('end', () => { into.files.set(name, Buffer.concat(chunks)); res.writeHead(204); res.end(); });
}
// Handles /live/... requests; returns false for anything else.
function handle(req, res, pathname) {
  if (pathname === '/live/stream' && req.method === 'GET') { stream(req, res); return true; }
  const m = pathname.match(/^\/live\/files\/([\w-]+)\/(.+)$/);
  if (!m) return false;
  const name = decodeURIComponent(m[2]);
  if (req.method === 'PUT') { upload(req, res, m[1], name); return true; }
  // model files are often made on Windows, so a reference may differ from the file's name in case
  const files = m[1] === shared.id ? shared.files : new Map();
  const file = files.get(name) || files.get([...files.keys()].find((k) => k.toLowerCase() === name.toLowerCase()));
  res.writeHead(file ? 200 : 404, { 'Content-Type': 'application/octet-stream', 'Cache-Control': 'no-store' });
  res.end(file || 'Not found');
  return true;
}
module.exports = { handle, send, viewers: () => viewers.size, setOnViewers: (f) => { onViewers = f; } };
