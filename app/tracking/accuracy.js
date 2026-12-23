// =====================================================================================
//  Tracking accuracy helpers for DummyTuber. Techniques taken from open-source trackers:
//   - One Euro filter (Casiez, Roussel & Vogel, CHI 2012): low jitter when still, low lag when moving
//   - Kalidokit (MIT, yeemachine/kalidokit): eye-lid ratio from landmarks, iris-based pupil position,
//     blink stabilisation, hiding the far eye when the head is turned, off-screen hand detection
//   - per-user auto-calibration of eye / mouth ranges (as VTube Studio and others do), because
//     everyone's "open" and "closed" readings differ
// =====================================================================================
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const remap = (v, lo, hi) => clamp((v - lo) / (hi - lo), 0, 1);

export class OneEuro {
  constructor(minCutoff = 1, beta = 0, dCutoff = 1) { Object.assign(this, { minCutoff, beta, dCutoff }); this.x = null; }
  static alpha(fc, dt) { const tau = 1 / (2 * Math.PI * fc); return 1 / (1 + tau / dt); }
  filter(x, dt) {
    if (this.x === null || !isFinite(this.x)) { this.x = x; this.dx = 0; return x; }
    dt = Math.max(dt, 1e-3);
    const dx = (x - this.x) / dt;
    this.dx += OneEuro.alpha(this.dCutoff, dt) * (dx - this.dx);
    const fc = this.minCutoff + this.beta * Math.abs(this.dx);
    this.x += OneEuro.alpha(fc, dt) * (x - this.x);
    return this.x;
  }
}

// a range that widens at once to new extremes and slowly relaxes inward (never narrower than minSpan)
export class AutoRange {
  constructor(lo, hi, minSpan, relaxSeconds = 45) { Object.assign(this, { lo, hi, minSpan, relaxSeconds, lo0: lo, hi0: hi }); }
  update(x, dt) {
    if (!isFinite(x)) return;
    if (x < this.lo) this.lo = x;
    if (x > this.hi) this.hi = x;
    const k = Math.min(1, dt / this.relaxSeconds);
    const mid = (this.lo + this.hi) / 2;
    this.lo += (Math.min(mid - this.minSpan / 2, this.lo0) - this.lo) * k * 0.5;
    this.hi += (Math.max(mid + this.minSpan / 2, this.hi0) - this.hi) * k * 0.5;
    if (this.hi - this.lo < this.minSpan) { const m = (this.lo + this.hi) / 2; this.lo = m - this.minSpan / 2; this.hi = m + this.minSpan / 2; }
  }
  norm(x) { return remap(x, this.lo, this.hi); }
}

// ------------------------------------------------------------ face geometry from MediaPipe's 478 landmarks
// (person's own sides: 263/362 is the person's left eye, 33/133 the right; 473 / 468 are the iris centres)
const EYE = { Left: [263, 362, 387, 386, 385, 373, 374, 380], Right: [130, 133, 160, 159, 158, 144, 145, 153] };
const IRIS = { Left: 473, Right: 468 };
const d2 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
function lidRatio(lm, p) {
  const w = d2(lm[p[0]], lm[p[1]]);
  return { ratio: (d2(lm[p[2]], lm[p[5]]) + d2(lm[p[3]], lm[p[6]]) + d2(lm[p[4]], lm[p[7]])) / 3 / w, width: w };
}
export function faceGeometry(lm) {
  if (!lm || lm.length < 478) return null;
  const g = {};
  for (const s of ['Left', 'Right']) {
    const p = EYE[s], L = lidRatio(lm, p);
    const outer = lm[p[0]], inner = lm[p[1]], iris = lm[IRIS[s]];
    const mx = (outer.x + inner.x) / 2, my = (outer.y + inner.y) / 2 - L.width * 0.075;
    g['eye' + s] = L.ratio; g['eyeWidth' + s] = L.width;
    // pupil offset, image axes (x right, y down), in half-eye-widths
    g['pupilX' + s] = (iris.x - mx) / (L.width / 2); g['pupilY' + s] = (iris.y - my) / (L.width / 4);
  }
  g.mouth = d2(lm[13], lm[14]) / d2(lm[61], lm[291]);      // inner-lip gap over mouth width
  return g;
}

// Kalidokit's blink stabiliser: both eyes take the more-closed value unless it is clearly a wink
export function stabilizeBlink(l, r, { enableWink = true } = {}) {
  l = clamp(l, 0, 1); r = clamp(r, 0, 1);
  const diff = Math.abs(l - r), closing = l < 0.3 && r < 0.3, open = l > 0.6 && r > 0.6;
  if (enableWink && diff >= 0.55 && !closing && !open) return { l, r };
  const v = Math.min(l, r) * 0.95 + Math.max(l, r) * 0.05;
  return { l: v, r: v };
}

// per-source calibration state (ranges learn each user's open/closed readings)
export function makeCalib() {
  return {
    blink: { Left: new AutoRange(0.08, 0.6, 0.3), Right: new AutoRange(0.08, 0.6, 0.3) },
    lid: { Left: new AutoRange(0.12, 0.3, 0.09), Right: new AutoRange(0.12, 0.3, 0.09) },
    jaw: new AutoRange(0.02, 0.45, 0.2), lips: new AutoRange(0.01, 0.35, 0.15),
  };
}

// eye openness 0..1 for the person's 'Left' / 'Right' eye from blendshapes and (when present) lid geometry
export function eyeOpen(side, bs, geo, cal, dt) {
  const b = bs['eyeBlink' + side];
  const parts = [];
  if (b !== undefined) { cal.blink[side].update(b, dt); parts.push(1 - cal.blink[side].norm(b)); }
  if (geo) { const r = geo['eye' + side]; cal.lid[side].update(r, dt); parts.push(cal.lid[side].norm(r)); }
  if (!parts.length) return 1;
  const v = parts.reduce((a, c) => a + c, 0) / parts.length;
  return remap(v, 0.25, 0.75);
}
export function mouthOpen(bs, geo, cal, dt) {
  const parts = [];
  if (bs.jawOpen !== undefined) { cal.jaw.update(bs.jawOpen, dt); parts.push(cal.jaw.norm(bs.jawOpen)); }
  if (geo) { cal.lips.update(geo.mouth, dt); parts.push(cal.lips.norm(geo.mouth)); }
  if (!parts.length) return 0;
  return remap(Math.max(...parts) * 0.6 + (parts.reduce((a, c) => a + c, 0) / parts.length) * 0.4, 0.08, 1);
}

// ------------------------------------------------------------ body from MediaPipe pose
// A Live2D model is a flat front view, so arm angles are measured as the camera sees them (image coordinates,
// corrected for the frame's aspect ratio): tested on renders of the model at known poses this was more accurate
// than the 3D world landmarks (shoulder 2.1 vs 3.0 deg, elbow 3.5 vs 7.4 deg mean error). World landmarks are used
// only for the body's turn (depth). A hand that is off screen or barely visible is dropped, so that arm rests
// instead of flailing (Kalidokit).
export function poseToBody(lm, wl, aspect = 4 / 3) {
  const P = (i) => ({ x: lm[i].x * aspect, y: lm[i].y });
  const vis = (i) => lm[i].visibility ?? 1;
  const ang = (a, b, out) => Math.atan2(out * (P(b).x - P(a).x), P(b).y - P(a).y) * 180 / Math.PI;
  const arms = {};
  for (const [side, sh, el, wr, out] of [['L', 11, 13, 15, 1], ['R', 12, 14, 16, -1]]) {
    if (vis(wr) < 0.23 || lm[wr].y > 0.995 || vis(el) < 0.5) continue;
    const up = ang(sh, el, out);
    arms[side] = { up, low: ang(el, wr, out) - up };
  }
  const roll = Math.atan2(P(11).y - P(12).y, P(11).x - P(12).x) * 180 / Math.PI;
  const yaw = wl ? Math.atan2(wl[11].z - wl[12].z, wl[11].x - wl[12].x) * 180 / Math.PI : 0;
  let lean;                                  // shoulder centre over hip centre, when the hips are in view
  if (vis(23) > 0.5 && vis(24) > 0.5) {
    const sx = (P(11).x + P(12).x) / 2, sy = (P(11).y + P(12).y) / 2, hx = (P(23).x + P(24).x) / 2, hy = (P(23).y + P(24).y) / 2;
    lean = Math.atan2(sx - hx, hy - sy) * 180 / Math.PI;
  }
  return { torso: { yaw, pitch: 0, roll }, lean, arms };
}

// ------------------------------------------------------------ fingers from MediaPipe hands
// One curl per finger, 0 (straight) to 1 (fist), from the 3D hand landmarks: the bend at each knuckle summed and
// scaled by how far that finger bends in a full fist. Uses the world landmarks (metres), so it doesn't depend on
// how big the hand is in the picture.
const FINGER_PTS = { Thumb: [1, 2, 3, 4], Index: [5, 6, 7, 8], Middle: [9, 10, 11, 12], Ring: [13, 14, 15, 16], Little: [17, 18, 19, 20] };
const FIST = { Thumb: 1.7, Index: 3.9, Middle: 4.1, Ring: 4.0, Little: 3.8 };      // radians summed over the three joints
export function handCurls(w) {
  const sub = (a, b) => [a.x - b.x, a.y - b.y, a.z - b.z];
  const ang = (u, v) => { const d = u[0] * v[0] + u[1] * v[1] + u[2] * v[2], n = Math.hypot(...u) * Math.hypot(...v); return n > 1e-9 ? Math.acos(Math.max(-1, Math.min(1, d / n))) : 0; };
  const out = {};
  for (const [f, [a, b, c, d]] of Object.entries(FINGER_PTS)) {
    const base = f === 'Thumb' ? sub(w[a], w[0]) : sub(w[a], w[0]);        // wrist to the first joint
    const s1 = sub(w[b], w[a]), s2 = sub(w[c], w[b]), s3 = sub(w[d], w[c]);
    const bend = (f === 'Thumb' ? 0 : ang(base, s1)) + ang(s1, s2) + ang(s2, s3);
    out[f] = Math.max(0, Math.min(1, (bend - 0.15) / (FIST[f] - 0.15)));
  }
  return out;
}
