// Philips Hue lights for rules, straight through the Hue Bridge on the home network (its "CLIP v2" interface).
// The bridge gives out a key after someone presses its button. Its certificate isn't signed by a public authority, so the
// one seen while pairing is remembered, and nothing is sent to a device that shows another one.
const tls = require('tls');
const http = require('http');
const dgram = require('dgram');

const MDNS = { host: '224.0.0.251', port: 5353 };
const PAIR_MS = 60000;
const ALL = 'All lights';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function toXY(color) {             // #rrggbb in the color space Hue uses
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(String(color || '').trim());
  if (!m) throw new Error('The color must look like #ff8800');
  const [r, g, b] = m.slice(1).map((h) => parseInt(h, 16) / 255).map((c) => (c > 0.04045 ? ((c + 0.055) / 1.055) ** 2.4 : c / 12.92));
  const x = r * 0.4124 + g * 0.3576 + b * 0.1805, y = r * 0.2126 + g * 0.7152 + b * 0.0722, z = r * 0.0193 + g * 0.1192 + b * 0.9505;
  const sum = x + y + z, four = (n) => Math.round(n * 1e4) / 1e4;
  return { xy: sum ? { x: four(x / sum), y: four(y / sum) } : { x: 0.3127, y: 0.329 } };
}

function findBridge() {            // asks the network with multicast DNS; resolves to an address or null
  return new Promise((done) => {
    const sock = dgram.createSocket('udp4');
    const name = Buffer.concat([...['_hue', '_tcp', 'local'].map((p) => Buffer.concat([Buffer.from([p.length]), Buffer.from(p)])), Buffer.from([0])]);
    const ask = Buffer.concat([Buffer.from([0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0]), name, Buffer.from([0, 12, 0x80, 1])]);
    const end = (found) => { clearTimeout(timer); try { sock.close(); } catch (e) { /* closed */ } done(found); };
    const timer = setTimeout(() => end(null), 2500);
    sock.on('error', () => end(null));
    sock.on('message', (msg, from) => { if (msg.length > 12 && msg[2] & 0x80 && msg.toString('latin1').toLowerCase().includes(name.subarray(0, -1).toString('latin1'))) end(from.address); });
    sock.bind(0, () => { for (const wait of [0, 700]) setTimeout(() => { try { sock.send(ask, MDNS.port, MDNS.host); } catch (e) { /* closed */ } }, wait); });
  });
}

// store: { get(), set(changes) } keeps { address, key, certificate, paired }; key is kept encrypted by the caller
function createHue({ store, setStatus }) {
  let pairing = 0, targets = new Map(), scenes = new Map(), members = new Map();
  const holding = new Map();       // light id -> { before, timer } while a rule has changed it for some seconds

  async function open(address, certificate) {
    const [host, port] = address.split(':');
    const socket = await new Promise((ok, fail) => {
      const s = tls.connect({ host, port: +port || 443, rejectUnauthorized: false }, () => ok(s));   // checked below instead
      s.setTimeout(8000, () => s.destroy(new Error('the Hue Bridge did not answer'))); s.on('error', fail);
    });
    const seen = socket.getPeerCertificate().fingerprint256;
    if (certificate && seen !== certificate) { socket.destroy(); const e = new Error("This isn't the Hue Bridge you paired. If you replaced it, pair again."); e.wrong = true; throw e; }
    return { socket, seen, host };
  }
  async function request(at, method, path, body) {
    const { socket, seen, host } = await open(at.address, at.certificate);
    const headers = { Host: host, Connection: 'close' }; if (at.key) headers['hue-application-key'] = at.key;
    const data = body === undefined ? undefined : JSON.stringify(body);
    if (data) { headers['Content-Type'] = 'application/json'; headers['Content-Length'] = Buffer.byteLength(data); }
    const [status, text] = await new Promise((ok, fail) => {
      const req = http.request({ method, path, headers, createConnection: () => socket }, (res) => {
        const parts = []; res.on('data', (c) => parts.push(c)); res.on('end', () => ok([res.statusCode, Buffer.concat(parts).toString()])); res.on('error', fail);
      });
      req.on('error', fail); req.end(data);
    });
    let j = null; try { j = JSON.parse(text); } catch (e) { /* not JSON */ }
    if (status === 403) throw new Error('The Hue Bridge no longer knows DummyTuber. Pair again.');
    if (status >= 400 || (j && j.errors && j.errors.length)) throw new Error((j && j.errors && j.errors[0] && j.errors[0].description) || 'the Hue Bridge answered HTTP ' + status);
    return { json: j, certificate: seen };
  }
  // Calls the paired bridge, looking for it again when the router gave it another address
  async function call(method, path, body) {
    const s = store.get(); if (!s.key) throw new Error('Pair with the Hue Bridge first (Connections > Philips Hue)');
    const at = { address: s.address || s.paired, key: s.key, certificate: s.certificate };
    try { return (await request(at, method, path, body)).json.data; } catch (e) {
      if (s.address || !(e.code || e.wrong)) throw e;
      const found = await findBridge(); if (!found || found === s.paired) throw e;
      const r = await request({ ...at, address: found }, method, path, body); store.set({ paired: found }); return r.json.data;
    }
  }
  const put = (kind, id, change) => call('PUT', `/clip/v2/resource/${kind}/${id}`, change);

  async function load() {
    const items = await call('GET', '/clip/v2/resource');
    targets = new Map(); scenes = new Map(); members = new Map();
    const byId = new Map(items.map((i) => [i.id, i])), all = items.filter((i) => i.type === 'light').map((i) => i.id);
    const add = (name, kind, id, lights) => { let n = name; for (let k = 2; targets.has(n); k++) n = `${name} (${k})`; targets.set(n, { kind, id }); members.set(id, lights); };
    const inside = (group) => group.children.flatMap((c) => (c.rtype === 'light' ? [c.rid] : items.filter((i) => i.type === 'light' && i.owner && i.owner.rid === c.rid).map((i) => i.id)));
    for (const i of items) if (['bridge_home', 'room', 'zone'].includes(i.type)) {
      const g = (i.services || []).find((s) => s.rtype === 'grouped_light');
      if (g) add(i.type === 'bridge_home' ? ALL : i.metadata.name, 'grouped_light', g.rid, i.type === 'bridge_home' ? all : inside(i));
    }
    for (const i of items) {
      if (i.type === 'light') add(i.metadata.name, 'light', i.id, [i.id]);
      if (i.type === 'scene') { const g = byId.get(i.group.rid); scenes.set(`${(g && g.metadata && g.metadata.name) || 'Home'}: ${i.metadata.name}`, { id: i.id, lights: g ? (g.type === 'bridge_home' ? all : inside(g)) : all }); }
    }
    return { ok: true, lights: [...targets.keys()], scenes: [...scenes.keys()].sort() };
  }
  async function connect() {
    if (!store.get().key) { setStatus('off'); return { ok: false, error: 'not paired' }; }
    setStatus('connecting...');
    try { const r = await load(); setStatus('connected'); return r; } catch (e) { setStatus('error: ' + e.message); return { ok: false, error: e.message }; }
  }
  async function pair(address) {
    const mine = ++pairing;
    try {
      setStatus('looking for the bridge...');
      address = String(address || '').trim().replace(/^https?:\/\//, '').replace(/\/+$/, '');
      const at = { address: address || await findBridge() };
      if (!at.address) throw new Error('No Hue Bridge found on your network. Enter its address (Hue app: Settings, Hue Bridges).');
      setStatus('now press the round button on your Hue Bridge');
      for (const until = Date.now() + PAIR_MS; Date.now() < until && mine === pairing;) {
        const r = await request(at, 'POST', '/api', { devicetype: 'dummytuber#pc', generateclientkey: true });
        at.certificate = r.certificate;
        const first = (Array.isArray(r.json) && r.json[0]) || {};
        if (first.success) { store.set({ address, paired: at.address, certificate: at.certificate, key: first.success.username }); return connect(); }
        if (!first.error || first.error.type !== 101) throw new Error((first.error && first.error.description) || 'the bridge gave no key');   // 101: not pressed yet
        await sleep(1500);
      }
      if (mine !== pairing) return { ok: false, error: 'cancelled' };
      throw new Error("the button wasn't pressed in time. Press Pair again.");
    } catch (e) { if (mine === pairing) setStatus('error: ' + e.message); return { ok: false, error: e.message }; }
  }
  function forget() { pairing++; store.set({ address: '', paired: '', certificate: '', key: '' }); targets = new Map(); scenes = new Map(); setStatus('off'); }

  // -------- what rules do
  // Remember how these lights are, and put them back after some seconds. A second change meanwhile only moves the end.
  async function hold(lights, seconds) {
    const now = new Map((await call('GET', '/clip/v2/resource/light')).map((l) => [l.id, l]));
    const put1 = (id) => {
      const { before } = holding.get(id); holding.delete(id);
      return put('light', id, before).catch((e) => setStatus('connected · a light was not put back: ' + e.message));
    };
    for (const id of lights) {
      const l = now.get(id); if (!l) continue;
      const old = holding.get(id); if (old) clearTimeout(old.timer);
      const before = old ? old.before : { on: { on: l.on.on } };
      if (!old && l.on.on) {       // a light that was off is only switched off again
        if (l.dimming) before.dimming = { brightness: l.dimming.brightness };
        if (l.color_temperature && l.color_temperature.mirek) before.color_temperature = { mirek: l.color_temperature.mirek };
        else if (l.color) before.color = { xy: l.color.xy };
      }
      holding.set(id, { before, timer: setTimeout(() => put1(id), seconds * 1000) });
    }
  }
  function release(lights) { for (const id of lights) { const h = holding.get(id); if (h) { clearTimeout(h.timer); holding.delete(id); } } }   // a lasting change replaces a passing one
  async function run(a) {
    try {
      if (!targets.size) await load();
      const seconds = Math.max(0, Math.min(600, +a.seconds || 0));
      if (a.type === 'hue_scene') {
        const s = scenes.get(a.scene); if (!s) return { ok: false, error: `No Hue scene called '${a.scene || ''}'` };
        if (seconds) await hold(s.lights, seconds); else release(s.lights);
        await put('scene', s.id, { recall: { action: 'active' } }); return { ok: true, message: 'Hue scene: ' + a.scene };
      }
      const want = String(a.light || ALL).toLowerCase(), name = [...targets.keys()].find((n) => n.toLowerCase() === want), t = targets.get(name);
      if (!t) return { ok: false, error: `No Hue light or room called '${a.light}'` };
      if (a.type === 'hue_flash') {
        const color = toXY(a.color || '#ff0000');
        try { await put(t.kind, t.id, { signaling: { signal: 'on_off_color', duration: Math.max(1, Math.min(60, Math.round(seconds) || 3)) * 1000, colors: [color] } }); }   // the bridge puts the lights back itself
        catch (e) { await put(t.kind, t.id, { alert: { action: 'breathe' } }); }     // an older bridge, or a light without colors
        return { ok: true, message: 'Hue: flashed ' + name };
      }
      const change = a.color === 'off' ? { on: { on: false } } : { on: { on: true }, color: toXY(a.color || '#ffffff') };
      const bright = Math.round(+a.brightness || 0); if (bright && a.color !== 'off') change.dimming = { brightness: Math.max(1, Math.min(100, bright)) };
      if (seconds) await hold(members.get(t.id), seconds); else release(members.get(t.id));
      await put(t.kind, t.id, change); return { ok: true, message: 'Hue: ' + name };
    } catch (e) { return { ok: false, error: 'Hue: ' + e.message }; }
  }
  return { pair, connect, forget, run, load: () => load().catch((e) => ({ ok: false, error: e.message })) };
}
module.exports = { createHue, toXY };
