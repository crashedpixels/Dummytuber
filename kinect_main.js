// Kinect v1 / v2 body tracking for the DummyTuber desktop app (Electron main process).
// Starts tools/kinect_tracker.py, reads its skeleton (one JSON line per frame) and turns it into the same body
// frame the other trackers produce:
//   body: { torso: { yaw, pitch, roll }, lean, arms: { L: { up, low }, R: { up, low } } }   (degrees, person's own sides)
// measured the same way as the webcam body tracker (tracking/accuracy.js poseToBody), so the page treats them alike.
const path = require('path');
const sidecar = require('./sidecar');

const deg = (r) => r * 180 / Math.PI;

// joints: name -> [x, y, z, conf] in the sensor's metres, y up. Converted to "camera picture" coordinates first:
// x to the picture's right (the person's left when they face the sensor), y down, z away from the sensor.
function toBody(J, flip, swap) {
  const ok = (n, min = 0.4) => J[n] && J[n][3] >= min;
  const P = (n) => { const p = J[n]; return { x: flip * p[0], y: -p[1], z: p[2] }; };
  // swap: the tracker labels the person's sides the other way round (some NiTE setups)
  const side_n = (base, s) => base + (swap ? (s === 'L' ? 'R' : 'L') : s);
  const ang = (a, b, o) => deg(Math.atan2(o * (P(b).x - P(a).x), P(b).y - P(a).y));
  if (!ok(side_n('shoulder', 'L')) || !ok(side_n('shoulder', 'R'))) return null;
  const sL = P(side_n('shoulder', 'L')), sR = P(side_n('shoulder', 'R'));
  const arms = {};
  for (const [s, o] of [['L', 1], ['R', -1]]) {
    const sh = side_n('shoulder', s), el = side_n('elbow', s), wr = side_n('wrist', s);
    if (!ok(el) || !ok(wr, 0.3)) continue;
    const up = ang(sh, el, o);
    arms[s] = { up, low: ang(el, wr, o) - up };
  }
  const roll = deg(Math.atan2(sL.y - sR.y, sL.x - sR.x));
  const yaw = deg(Math.atan2(sL.z - sR.z, sL.x - sR.x));
  let lean, pitch = 0;
  const hL = side_n('hip', 'L'), hR = side_n('hip', 'R');
  if (ok(hL) && ok(hR)) {
    const a = P(hL), b = P(hR);
    const sx = (sL.x + sR.x) / 2, sy = (sL.y + sR.y) / 2, sz = (sL.z + sR.z) / 2;
    const hx = (a.x + b.x) / 2, hy = (a.y + b.y) / 2, hz = (a.z + b.z) / 2;
    lean = deg(Math.atan2(sx - hx, hy - sy));
    pitch = deg(Math.atan2(hz - sz, hy - sy));        // leaning toward the sensor is positive
  }
  return { torso: { yaw, pitch, roll }, lean, arms };
}

class KinectManager {
  // opts: { scriptPath, onFrame(frame), onStatus(status) }
  constructor(opts) {
    this.scriptPath = opts.scriptPath || path.join(__dirname, 'tools', 'kinect_tracker.py');
    this.onFrame = opts.onFrame || (() => {});
    this.onStatus = opts.onStatus || (() => {});
    this.proc = null;
    this.reset();
  }
  reset() { this.st = { running: false, backend: null, message: '', error: null, hint: null, frames: 0, bodies: 0, last: 0 }; this.flipAvg = 0; }
  getStatus() { const s = this.st; return Object.assign({}, s, { lastMs: s.last ? Date.now() - s.last : null }); }
  _status(patch) { Object.assign(this.st, patch); this.onStatus(this.getStatus()); }

  // opts: { backend: 'auto'|'k1'|'k2'|'nite'|'demo', seated, swap, python, openniPath, nitePath }
  start(opts = {}) {
    this.stop();
    this.reset();
    this.opts = opts;
    const args = ['--backend', opts.backend || 'auto'];
    if (opts.seated) args.push('--seated');
    if (opts.openniPath) args.push('--openni-path', opts.openniPath);
    if (opts.nitePath) args.push('--nite-path', opts.nitePath);
    this._status({ running: true, message: 'Starting the Kinect helper...' });
    this.proc = sidecar.start(this.scriptPath, args, {
      python: opts.python,
      onMessage: (m) => this._message(m),
      onExit: (code, info) => {
        this.proc = null;
        const error = this.st.error || info.error || null;
        this._status({ running: false, message: error ? '' : 'Stopped', error, hint: this.st.hint || info.hint || null });
      },
    });
    return { ok: true, status: this.getStatus() };
  }
  stop() { if (this.proc) { this.proc.stop(); this.proc = null; } if (this.st.running) this._status({ running: false, message: 'Stopped' }); }

  _message(m) {
    if (m.error) { this._status({ error: m.error, hint: m.hint || null }); return; }
    if (m.status) { this._status({ message: m.status, backend: m.backend || this.st.backend, error: null, hint: null }); return; }
    if (!('joints' in m)) return;
    this.st.frames++; this.st.last = Date.now();
    const J = m.joints;
    if (!J) return;
    // which way the sensor's x runs: the person's left shoulder must be on the picture's right when they face it
    if (J.shoulderL && J.shoulderR && J.shoulderL[3] > 0.4 && J.shoulderR[3] > 0.4) {
      const dx = J.shoulderL[0] - J.shoulderR[0];
      if (Math.abs(dx) > 0.15) this.flipAvg = this.flipAvg * 0.9 + Math.sign(dx) * 0.1;
    }
    if (!this.flipAvg) return;                       // not facing the sensor yet
    const flip = this.flipAvg < 0 ? -1 : 1;
    const body = toBody(J, flip, !!(this.opts && this.opts.swap));
    if (!body) return;
    // Kinect v2 reports each hand as open, closed (fist) or lasso (two fingers out)
    if (m.hands) {
      const swap = !!(this.opts && this.opts.swap), fingers = {};
      for (const [side, st] of Object.entries(m.hands)) {
        const c = st === 'closed' ? 1 : st === 'open' ? 0 : st === 'lasso' ? null : undefined;
        if (c === undefined) continue;
        fingers[swap ? (side === 'L' ? 'R' : 'L') : side] = c === null ? { Thumb: 0.8, Index: 0, Middle: 0, Ring: 1, Little: 1 } : { Thumb: c * 0.8, Index: c, Middle: c, Ring: c, Little: c };
      }
      if (Object.keys(fingers).length) body.fingers = fingers;
    }
    this.st.bodies++;
    this.onFrame({ body });
  }
}

module.exports = { KinectManager, toBody };
