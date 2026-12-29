// Every tracker sends its frames here. You (or Auto) pick which one drives the face and which one the body.
import { faceGeometry, stabilizeBlink, makeCalib, eyeOpen, mouthOpen } from '../tracking/accuracy.js';
import { $, clamp } from './page.js';

// user picks (or Auto picks) which source drives the face and which drives the body
export const TRACKERS = { webcam: 'Webcam', kinect: 'Xbox Kinect', vtsphone: 'VTube Studio phone app', ifm: 'iFacialMocap', vmc: 'VMC protocol', osf: 'OpenSeeFace' };
export const FACE_PRIORITY = ['vtsphone', 'ifm', 'osf', 'vmc', 'webcam'], BODY_PRIORITY = ['kinect', 'vmc', 'webcam'];
export const HUB = {
  src: {},                      // id -> { face, body, tf, tb, nf (face neutral), nb (body neutral), n (packets) }
  put(id, fr) {
    const S = this.src[id] || (this.src[id] = { n: 0 });
    const t = performance.now();
    if (fr.face) {
      const f = S.face = fr.face; S.tf = t;
      if (!S.p0 || S.p0.n < 30) { const p = S.p0 || (S.p0 = { x: 0, z: 0, n: 0 }); p.n++; p.x += (f.x - p.x) / p.n; p.z += ((f.z || 0) - p.z) / p.n; f.p0 = p; } else f.p0 = S.p0;      // where you sat when it started
    }
    if (fr.body) { S.body = fr.body; S.tb = t; }
    S.n++;
  },
  fresh(id, kind) { const S = this.src[id]; return S && S[kind] && performance.now() - S[kind === 'face' ? 'tf' : 'tb'] < 700; },
  pick(kind) {
    const sel = $(kind === 'face' ? '#faceFrom' : '#bodyFrom').value;
    if (sel === 'off') return null;
    const ids = sel === 'auto' ? (kind === 'face' ? FACE_PRIORITY : BODY_PRIORITY) : [sel];
    for (const id of ids) if (this.fresh(id, kind)) return { id, data: this.src[id][kind], n: this.src[id][kind === 'face' ? 'nf' : 'nb'] };
    return null;
  },
  calibrate() {
    let n = 0;
    for (const [id, S] of Object.entries(this.src)) {
      if (this.fresh(id, 'face')) { const f = S.face; S.nf = { yaw: f.yaw, pitch: f.pitch, roll: f.roll, x: f.x, y: f.y, z: f.z || 0 }; n++; }
      if (this.fresh(id, 'body')) {
        const b = S.body; S.nb = { torso: { ...(b.torso || { yaw: 0, pitch: 0, roll: 0 }) }, lean: b.lean || 0, arms: JSON.parse(JSON.stringify(b.arms || {})) };
        if (!this.fresh(id, 'face')) n++;
      }
    }
    return n;
  },
};
const wrap180 = (a) => ((a + 540) % 360) - 180;
export function bodyToParams(b, n, out) {
  const mir = $('#mirror').checked ? 1 : -1, fz = $('#flipZ').checked ? -1 : 1, fx = $('#flipX').checked ? -1 : 1;
  const t0 = (n && n.torso) || { yaw: 0, pitch: 0, roll: 0 };
  // fingers (0 straight .. 1 fist); like the arms, in a mirror your left hand drives the model's right
  if (b.fingers) for (const side of ['L', 'R']) {
    const f = b.fingers[side]; if (!f) continue;
    const rig = (side === 'L') === (mir > 0) ? 'R' : 'L';
    for (const [name, c] of Object.entries(f)) out['ParamHand' + rig + name] = clamp(c, 0, 1);
  }
  if (!b.torso) return;                               // a hands-only frame (webcam fingers without body tracking)
  const kb = +$('#sensBody').value, was = out.ParamBodyAngleZ;
  out.ParamBodyAngleX = clamp(-wrap180(b.torso.yaw - t0.yaw) * 0.6 * mir * fx * kb, -10, 10);
  out.ParamBodyAngleY = clamp(wrap180(b.torso.pitch - t0.pitch) * 0.4, -10, 10);
  const lean0 = (n && n.lean) || 0, tilt = b.lean !== undefined ? (wrap180(b.torso.roll - t0.roll) + (b.lean - lean0)) / 2 : wrap180(b.torso.roll - t0.roll);
  out.ParamBodyAngleZ = clamp(-tilt * 0.75 * mir * fz * kb, -10, 10);
  if (out.ParamAngleZ !== undefined && was !== undefined) out.ParamAngleZ += 1.1 * (was - out.ParamBodyAngleZ);
  if (out.near === undefined) out.near = clamp(wrap180(b.torso.pitch - t0.pitch) * 0.01 * kb, -0.25, 0.4);
  const k = +$('#sensArm').value;
  for (const side of ['L', 'R']) {
    const a = b.arms && b.arms[side]; if (!a) continue;
    const a0 = (n && n.arms && n.arms[side]) || { up: 0, low: 0 };
    // in a mirror your left arm is on the screen's left, which is the model's right (R) arm
    const rig = (side === 'L') === (mir > 0) ? 'R' : 'L';
    out['ParamArm' + rig + 'A'] = clamp((a.up - a0.up) * k / 3, -10, 10);
    out['ParamArm' + rig + 'B'] = clamp((a.low - a0.low) * k / 4, -10, 10);
  }
}
// the unit differs between trackers, so everything is measured against your distance to the camera
function headMoved(f, home) {
  const far = Math.abs(home.z || 0), unit = f.dist ? far : far > 15 && far < 150 || far > 0.15 && far < 1.5 ? far : 0;      // 15-150 cm or 0.15-1.5 m
  if (f.z === undefined || (f.dist && far < 0.1)) return { aside: 0, closer: 0 };
  return unit ? { aside: (f.x - home.x) / unit, closer: (unit - Math.abs(f.z)) / unit } : { aside: (f.x - home.x) / 45, closer: ((home.z || 0) - f.z) / 45 };      // measured from a middle, in cm
}
const CAL = {};                     // per tracker: learned open/closed ranges for this user
export function faceToParams(f, out, n, srcId = 'webcam', dt = 1 / 30) {
  const home = n || f.p0 || { x: f.x, z: f.z || 0 };
  n = n || { yaw: f.yaw0 ?? 0, pitch: 0, roll: 0 };
  const cal = CAL[srcId] || (CAL[srcId] = makeCalib());
  const k = +$('#sensHead').value, mir = $('#mirror').checked ? 1 : -1;
  const fx = $('#flipX').checked ? -1 : 1, fy = $('#flipY').checked ? -1 : 1, fz = $('#flipZ').checked ? -1 : 1;
  const ax = -wrap180(f.yaw - n.yaw) * k * mir * fx;
  const ay = wrap180(f.pitch - n.pitch) * k * fy;
  const az = -wrap180(f.roll - n.roll) * k * mir * fz;
  out.ParamAngleX = ax; out.ParamAngleY = ay; out.ParamAngleZ = az;
  // the body goes where your head goes: how far you moved, as a part of your distance to the camera
  const { aside, closer } = headMoved(f, home), kb = +$('#sensBody').value, slide = clamp(-aside * 32 * mir * kb, -10, 10);
  out.ParamBodyAngleX = clamp(ax * 0.3 + slide * 0.7, -10, 10);
  out.ParamBodyAngleY = ay * 0.2;
  out.ParamBodyAngleZ = clamp(az * 0.25 * kb + slide, -10, 10);
  out.near = clamp(Math.sign(closer) * Math.max(0, Math.abs(closer) - 0.02) * kb, -0.25, 0.4);
  out.ParamAngleZ = az - 1.1 * (out.ParamBodyAngleZ - az * 0.125);      // the head doesn't tip over further than you do
  const b = f.bs || {}, g = (s) => b[s] || 0;
  const geo = faceGeometry(f.lm);
  // eyes: blendshape and lid geometry, each auto-calibrated to this user; the far eye is unreliable when the head is
  // turned, so the visible eye then drives both (Kalidokit)
  let oL = eyeOpen('Left', b, geo, cal, dt), oR = eyeOpen('Right', b, geo, cal, dt);
  if (geo) {
    const wr = geo.eyeWidthLeft / geo.eyeWidthRight;
    if (wr < 0.65) oL = oR; else if (wr > 1 / 0.65) oR = oL;
  }
  const st = stabilizeBlink(oL, oR);
  // mirror: your left eye drives the eye on the same side of the screen
  out.ParamEyeLOpen = mir > 0 ? st.l : st.r; out.ParamEyeROpen = mir > 0 ? st.r : st.l;
  // gaze: blendshapes blended with the iris position inside the eye (positive X = looking to your own left)
  let gx = (g('eyeLookInLeft') - g('eyeLookOutLeft')) + (g('eyeLookOutRight') - g('eyeLookInRight'));
  let gy = g('eyeLookUpLeft') + g('eyeLookUpRight') - g('eyeLookDownLeft') - g('eyeLookDownRight');
  if (geo) {
    const px = -(geo.pupilXLeft + geo.pupilXRight) / 2, py = -(geo.pupilYLeft + geo.pupilYRight) / 2;
    gx = gx * 0.5 + px * 1.6; gy = gy * 0.5 + py * 0.8;
  }
  out.ParamEyeBallX = clamp(gx * 1.2 * mir, -1, 1);
  out.ParamEyeBallY = clamp(gy * 0.9, -1, 1);
  out.ParamMouthOpenY = clamp(mouthOpen(b, geo, cal, dt) * +$('#sensMouth').value * 0.75, 0, 1);
  out.ParamMouthForm = clamp((g('mouthSmileLeft') + g('mouthSmileRight')) * 1.1 - (g('mouthFrownLeft') + g('mouthFrownRight')) * 1.5 - 0.1, -1, 1);
  const L = mir > 0 ? 'Left' : 'Right', R = mir > 0 ? 'Right' : 'Left';
  const brow = (s) => clamp(g('browOuterUp' + s) * 1.6 + g('browInnerUp') * 0.8 - g('browDown' + s) * 2.0, -1, 1);
  out.ParamBrowLY = brow(L); out.ParamBrowRY = brow(R);
}
