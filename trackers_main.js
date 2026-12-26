// Network tracking sources for the DummyTuber desktop app (Electron main process).
// Each source listens on UDP and turns its packets into one common frame:
//   face: { yaw (your left is plus), pitch (up is plus), roll (degrees), x (your left is plus), y, z (head position; z grows with the distance), dist (z is the distance to the camera, in the units of x), bs: { arkitBlendshape: 0..1 } }
//   body: { torso: { yaw, pitch, roll }, arms: { L: { up, low }, R: { up, low } } }   (L/R = the person's own sides;
//         up = upper arm swung out from hanging, degrees; low = elbow bend relative to the upper arm, degrees)
const dgram = require('dgram');
const os = require('os');
const path = require('path');
const { KinectManager } = require('./kinect_main');

const SOURCES = {};          // id -> { sock, timer, opts, frames, last }
let emit = () => {};

// ------------------------------------------------------------ helpers
const deg = (r) => r * 180 / Math.PI;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
// ARKit names in any casing / suffix style -> MediaPipe-style camelCase ("eyeBlinkLeft")
function arkitName(n) {
  n = String(n).replace(/_L$/, 'Left').replace(/_R$/, 'Right');
  return n.charAt(0).toLowerCase() + n.slice(1);
}
function quatEuler(x, y, z, w) {     // Unity-style quaternion -> yaw (Y), pitch (X), roll (Z), degrees
  const pitch = deg(Math.asin(clamp(2 * (w * x - y * z), -1, 1)));
  const yaw = deg(Math.atan2(2 * (w * y + x * z), 1 - 2 * (x * x + y * y)));
  const roll = deg(Math.atan2(2 * (w * z + x * y), 1 - 2 * (x * x + z * z)));
  return { yaw, pitch, roll };
}
function quatRotate(q, v) {           // rotate vector v by unit quaternion q = [x,y,z,w]
  const [x, y, z, w] = q;
  const cx = y * v[2] - z * v[1] + w * v[0], cy = z * v[0] - x * v[2] + w * v[1], cz = x * v[1] - y * v[0] + w * v[2];
  return [v[0] + 2 * (y * cz - z * cy), v[1] + 2 * (z * cx - x * cz), v[2] + 2 * (x * cy - y * cx)];
}
const quatMul = (a, b) => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];

// ------------------------------------------------------------ OSC (VMC protocol)
function oscString(buf, o) { let e = o; while (e < buf.length && buf[e] !== 0) e++; return [buf.toString('utf8', o, e), (e + 4) & ~3]; }
function oscParse(buf, out = []) {
  if (buf.length >= 8 && buf.toString('ascii', 0, 7) === '#bundle') {
    let o = 16;
    while (o + 4 <= buf.length) { const n = buf.readInt32BE(o); o += 4; oscParse(buf.subarray(o, o + n), out); o += n; }
    return out;
  }
  let [addr, o] = oscString(buf, 0);
  if (o >= buf.length) return out;
  let [tags, o2] = oscString(buf, o); o = o2;
  const args = [];
  for (const t of tags.slice(1)) {
    if (t === 'f') { args.push(buf.readFloatBE(o)); o += 4; }
    else if (t === 'i') { args.push(buf.readInt32BE(o)); o += 4; }
    else if (t === 'd') { args.push(buf.readDoubleBE(o)); o += 8; }
    else if (t === 's') { const [s, n] = oscString(buf, o); args.push(s); o = n; }
    else if (t === 'T') args.push(true); else if (t === 'F') args.push(false);
  }
  out.push({ addr, args });
  return out;
}
// VRM preset expressions -> ARKit-style blendshapes
const VRM_BS = { blink_l: ['eyeBlinkLeft'], blink_r: ['eyeBlinkRight'], blink: ['eyeBlinkLeft', 'eyeBlinkRight'],
  a: ['jawOpen'], aa: ['jawOpen'], o: ['jawOpen'], ou: ['jawOpen'], joy: ['mouthSmileLeft', 'mouthSmileRight'], happy: ['mouthSmileLeft', 'mouthSmileRight'],
  fun: ['mouthSmileLeft', 'mouthSmileRight'], relaxed: ['mouthSmileLeft', 'mouthSmileRight'], angry: ['browDownLeft', 'browDownRight'],
  sorrow: ['mouthFrownLeft', 'mouthFrownRight'], sad: ['mouthFrownLeft', 'mouthFrownRight'], surprised: ['browInnerUp'] };

function vmcSource(id, opts) {
  const st = { bones: {}, bs: {}, pending: {} };
  const handle = (msg) => {
    const a = msg.args;
    if (msg.addr === '/VMC/Ext/Bone/Pos' && a.length >= 8) st.bones[a[0]] = [a[4], a[5], a[6], a[7]];
    else if (msg.addr === '/VMC/Ext/Blend/Val' && a.length >= 2) st.pending[a[0]] = a[1];
    else if (msg.addr === '/VMC/Ext/Blend/Apply') { st.bs = st.pending; st.pending = {}; }
  };
  return {
    onPacket(buf) {
      for (const m of oscParse(buf)) handle(m);
      const B = st.bones, frame = {};
      if (B.Head || B.Neck) {
        const q = quatMul(B.Neck || [0, 0, 0, 1], B.Head || [0, 0, 0, 1]);
        const e = quatEuler(...q);
        const bs = {};
        for (const [k, v] of Object.entries(st.bs)) {
          const key = k.toLowerCase();
          if (VRM_BS[key]) for (const n of VRM_BS[key]) bs[n] = Math.max(bs[n] || 0, v);
          else bs[arkitName(k)] = v;          // "perfect sync" ARKit names
        }
        frame.face = { yaw: e.yaw, pitch: -e.pitch, roll: e.roll, x: 0, y: 0, bs };
      }
      const torso = ['Spine', 'Chest', 'UpperChest'].reduce((q, n) => (B[n] ? quatMul(q, B[n]) : q), [0, 0, 0, 1]);
      if (B.Spine || B.Chest || B.LeftUpperArm || B.RightUpperArm) {
        const arms = {};
        for (const [side, sx] of [['L', 1], ['R', -1]]) {
          const name = side === 'L' ? 'Left' : 'Right';
          const sh = B[name + 'Shoulder'] || [0, 0, 0, 1];
          const up = B[name + 'UpperArm'], low = B[name + 'LowerArm'];
          if (!up) continue;
          // upper arm direction (VRM T-pose: arms along +-X), measured from hanging straight down, outward positive
          const qa = quatMul(sh, up);
          const d = quatRotate(qa, [sx, 0, 0]);
          const upAng = deg(Math.atan2(sx * d[0], -d[1]));
          let lowAng = 0;
          if (low) { const d2 = quatRotate(quatMul(qa, low), [sx, 0, 0]); lowAng = deg(Math.atan2(sx * d2[0], -d2[1])) - upAng; }
          arms[side] = { up: upAng, low: lowAng };
        }
        frame.body = { torso: quatEuler(...torso), arms };
      }
      // fingers: each joint's rotation angle summed and scaled by a full fist (Unity bone names, as VMC sends them)
      const fingers = {};
      for (const [side, name] of [['L', 'Left'], ['R', 'Right']]) {
        const f = {};
        for (const [fn, fist] of [['Thumb', 1.7], ['Index', 3.9], ['Middle', 4.1], ['Ring', 4.0], ['Little', 3.8]]) {
          const js = ['Proximal', 'Intermediate', 'Distal'].map((j) => B[name + fn + j]).filter(Boolean);
          if (!js.length) continue;
          const bend = js.reduce((a, q) => a + 2 * Math.acos(Math.min(1, Math.abs(q[3]))), 0);
          f[fn] = clamp(bend / fist, 0, 1);
        }
        if (Object.keys(f).length) fingers[side] = f;
      }
      if (Object.keys(fingers).length) { frame.body = frame.body || {}; frame.body.fingers = fingers; }
      return frame;
    },
  };
}

// ------------------------------------------------------------ VTube Studio phone app (iPhone / Android, ARKit-style data)
function vtsPhoneSource(id, opts) {
  return {
    request(sock) {      // the phone streams for "time" seconds after each request; re-sent every 2 s
      if (!opts.ip) return;
      const msg = Buffer.from(JSON.stringify({ messageType: 'iOSTrackingDataRequest', time: 5, sentBy: 'DummyTuber', ports: [opts.port] }));
      sock.send(msg, 21412, opts.ip);
    },
    onPacket(buf) {
      let j; try { j = JSON.parse(buf.toString('utf8')); } catch (e) { return {}; }
      if (!j || j.messageType) return {};                            // our own request echoed back
      const g = (k) => j[k] ?? j[k[0].toLowerCase() + k.slice(1)];   // accept Rotation or rotation, etc.
      const r = g('Rotation'), found = g('FaceFound');
      if (!r) return { info: 'no-rotation' };
      if (found === false) return { info: 'no-face' };
      const bs = {};
      for (const b of g('BlendShapes') || []) bs[arkitName(b.k ?? b.name ?? b.n)] = b.v ?? b.value;
      const p = g('Position') || {};
      // the app sends the turn as x (your left is minus) and the nod as y (up is minus)
      return { face: { yaw: -(r.x || 0), pitch: -(r.y || 0), roll: r.z || 0, x: p.x || 0, y: p.y || 0, z: p.z || 0, bs } };
    },
  };
}

// ------------------------------------------------------------ iFacialMocap (iPhone)
function ifmSource(id, opts) {
  return {
    request(sock) { if (opts.ip) sock.send(Buffer.from('iFacialMocap_sahuasouryya9218sauhuiayeta91555dy3719'), 49983, opts.ip); },
    onPacket(buf) {
      const s = buf.toString('utf8');
      const bs = {}; let head = null;
      for (const part of s.split('|')) {
        if (!part) continue;
        const sharp = part.indexOf('#');
        if (sharp >= 0) {
          const key = part.slice(0, sharp).replace(/^=/, ''), vals = part.slice(sharp + 1).split(',').map(Number);
          if (key === 'head') head = vals;
          continue;
        }
        const m = part.match(/^(.+?)[-&](-?[\d.]+)$/);
        if (m) bs[arkitName(m[1])] = Number(m[2]) / 100;
      }
      if (!head) return {};
      return { face: { pitch: head[0], yaw: head[1], roll: head[2], x: head[3] || 0, y: head[4] || 0, z: head[5] || 0, bs } };
    },
  };
}

// ------------------------------------------------------------ OpenSeeFace (webcam tracker used by VSeeFace)
function osfSource(id, opts) {
  return {
    onPacket(buf) {
      if (buf.length < 1785) return {};
      let o = 8 + 4 + 8;                                     // time, face id, camera width/height
      const eyeR = buf.readFloatLE(o), eyeL = buf.readFloatLE(o + 4); o += 8;
      const success = buf.readUInt8(o); o += 1 + 4;          // 3D fit flag, fit error
      if (!success) return {};
      o += 16;                                               // quaternion
      const ex = buf.readFloatLE(o), ey = buf.readFloatLE(o + 4), ez = buf.readFloatLE(o + 8); o += 12;
      const tx = buf.readFloatLE(o), ty = buf.readFloatLE(o + 4), tz = buf.readFloatLE(o + 8); o += 12;
      o += 68 * 4 + 68 * 8 + 70 * 12;                        // confidences, 2D points, 3D points
      const f = []; for (let i = 0; i < 14; i++) f.push(buf.readFloatLE(o + 4 * i));
      const wrap = (a) => ((a + 540) % 360) - 180;
      const bs = {
        eyeBlinkLeft: clamp(1 - eyeL, 0, 1), eyeBlinkRight: clamp(1 - eyeR, 0, 1),
        jawOpen: clamp(f[12], 0, 1),
        mouthSmileLeft: clamp(f[8], 0, 1), mouthSmileRight: clamp(f[10], 0, 1),
        mouthFrownLeft: clamp(-f[8], 0, 1), mouthFrownRight: clamp(-f[10], 0, 1),
        browOuterUpLeft: clamp(f[3], 0, 1), browOuterUpRight: clamp(f[6], 0, 1),
        browDownLeft: clamp(-f[3], 0, 1), browDownRight: clamp(-f[6], 0, 1),
      };
      return { face: { pitch: wrap(ex), yaw: wrap(ey), roll: wrap(ez - 90), x: tx, y: ty, z: tz, dist: true, bs } };
    },
  };
}

const KINDS = { vmc: vmcSource, vtsphone: vtsPhoneSource, ifm: ifmSource, osf: osfSource };
const DEFAULT_PORT = { vmc: 39539, vtsphone: 21412, ifm: 49983, osf: 11573 };

// Kinect: a Python helper program instead of a UDP port (see kinect_main.js)
let kinect = null;
function kinectMgr() {
  if (!kinect) kinect = new KinectManager({ scriptPath: path.join(__dirname, 'tools', 'kinect_tracker.py'), onFrame: (f) => emit('kinect', f) });
  return kinect;
}

function start(id, kind, opts) {
  stop(id);
  if (kind === 'kinect') { SOURCES[id] = { kinect: true }; return Promise.resolve(kinectMgr().start(opts || {})); }
  opts = Object.assign({ port: DEFAULT_PORT[kind] }, opts || {});
  const src = KINDS[kind](id, opts);
  const sock = dgram.createSocket({ type: 'udp4', reuseAddr: true });
  const S = SOURCES[id] = { sock, src, opts, count: 0, last: 0, timer: null };
  sock.on('message', (buf, rinfo) => {
    let frame;
    try { frame = src.onPacket(buf); } catch (e) { return; }
    S.count++; S.last = Date.now(); S.from = rinfo && rinfo.address;
    if (frame && frame.info) { S.info = frame.info; S.infoAt = Date.now(); }
    if (frame && (frame.face || frame.body)) { S.faces = (S.faces || 0) + 1; emit(id, frame); }
  });
  return new Promise((ok) => {
    sock.on('error', (e) => { emit(id, { error: e.code === 'EADDRINUSE' ? `Port ${opts.port} is already in use by another app` : e.message }); stop(id); ok({ ok: false, error: e.message }); });
    sock.bind(opts.port, () => {
      if (src.request) { src.request(sock); S.timer = setInterval(() => src.request(sock), 2000); }
      ok({ ok: true, port: opts.port });
    });
  });
}
function stop(id) {
  const S = SOURCES[id]; if (!S) return;
  if (S.kinect) { kinectMgr().stop(); delete SOURCES[id]; return; }
  clearInterval(S.timer); try { S.sock.close(); } catch (e) { /* closed */ }
  delete SOURCES[id];
}
function status() {
  const out = {};
  for (const [id, S] of Object.entries(SOURCES)) if (S.kinect) {
    const k = kinectMgr().getStatus();
    out[id] = { kinect: true, running: k.running, packets: k.frames, faces: k.bodies, info: null, lastMs: k.lastMs, msg: k.error ? k.error + (k.hint ? ' ' + k.hint : '') : k.message };
  } else out[id] = { port: S.opts.port, packets: S.count, faces: S.faces || 0, from: S.from || null, info: S.infoAt && Date.now() - S.infoAt < 3000 ? S.info : null, lastMs: S.last ? Date.now() - S.last : null };
  return out;
}
// this PC's addresses on the local network, to type into tracker apps on other devices
const addresses = () => Object.values(os.networkInterfaces()).flat().filter((a) => a.family === 'IPv4' && !a.internal).map((a) => a.address);
module.exports = { start, addresses, stop, status, stopAll: () => Object.keys(SOURCES).forEach(stop), setEmitter: (f) => { emit = f; }, oscParse, DEFAULT_PORT };
