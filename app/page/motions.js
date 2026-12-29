// Idle motion, blinking, test motions, and reactions played on top of tracking.
import { $, clamp } from './page.js';

const idle = { blinkT: 2, blinkPhase: -1 };
export function idleParams(t, out) {
  if ($('#idle').checked) {
    out.ParamAngleX = 9 * Math.sin(t * 0.37) + 4 * Math.sin(t * 0.91 + 1);
    out.ParamAngleY = 5 * Math.sin(t * 0.29 + 2) + 2 * Math.sin(t * 1.3);
    out.ParamAngleZ = 6 * Math.sin(t * 0.23 + 0.5);
    out.ParamBodyAngleX = 3 * Math.sin(t * 0.31 + 0.7);
    out.ParamBodyAngleZ = 2 * Math.sin(t * 0.21 + 1.4);
    out.ParamEyeBallX = 0.35 * Math.sin(t * 0.43 + 0.3);
    out.ParamEyeBallY = 0.15 * Math.sin(t * 0.61);
  }
}
export function autoBlink(dt, out) {
  if (idle.blinkPhase < 0) { idle.blinkT -= dt; if (idle.blinkT <= 0) idle.blinkPhase = 0; return; }
  idle.blinkPhase += dt;
  const p = idle.blinkPhase, close = 0.07, hold = 0.04, open = 0.11;
  let v = 1;
  if (p < close) v = 1 - p / close; else if (p < close + hold) v = 0; else if (p < close + hold + open) v = (p - close - hold) / open;
  else { idle.blinkPhase = -1; idle.blinkT = 2 + Math.random() * 4 + (Math.random() < 0.15 ? -1.8 : 0); }
  out.ParamEyeLOpen = Math.min(out.ParamEyeLOpen ?? 1, v); out.ParamEyeROpen = Math.min(out.ParamEyeROpen ?? 1, v);
}
export const demo = { name: null, t: 0 };
export const DEMOS = {
  // each returns params for time t (seconds); duration in .len
  tour: { len: 24, f(t, o) {
    const seg = (a, b) => clamp((t - a) / (b - a), 0, 1), ease = (x) => 0.5 - 0.5 * Math.cos(Math.PI * x);
    const wave = (a, b, amp, cyc) => (t >= a && t < b) ? amp * Math.sin(2 * Math.PI * cyc * (t - a) / (b - a)) : 0;
    o.ParamAngleX = wave(0, 4, 30, 1);
    o.ParamAngleY = wave(4, 7, 25, 1);
    o.ParamAngleZ = wave(7, 10, 25, 1);
    o.ParamBodyAngleX = wave(10, 14, 10, 1); o.ParamBodyAngleZ = wave(10, 14, 8, 2);
    o.ParamEyeBallX = wave(14, 16, 1, 1); o.ParamEyeBallY = wave(14, 16, 0.8, 0.5);
    o.ParamMouthOpenY = t >= 16 && t < 18 ? Math.abs(Math.sin(t * 9)) : 0;
    if (t >= 18 && t < 20) { o.ParamExpAngry = ease(seg(18, 18.3)) * (1 - ease(seg(19.7, 20))); }
    if (t >= 20 && t < 22) { o.ParamExpShock = ease(seg(20, 20.3)) * (1 - ease(seg(21.7, 22))); }
    if (t >= 22 && t < 24) { o.ParamMouthForm = ease(seg(22, 22.3)) * (1 - ease(seg(23.7, 24))); }
  } },
  sway: { len: 10, f(t, o) { o.ParamBodyAngleX = 10 * Math.sin(t * 2.2); o.ParamBodyAngleZ = 7 * Math.sin(t * 1.4 + 1); o.ParamAngleX = 12 * Math.sin(t * 2.2 + 0.4); } },
  // look left, hold, look right, hold, back to centre: the eyes lead, the head follows, the body follows a little
  look: { len: 9, f(t, o) {
    const ease = (x) => 0.5 - 0.5 * Math.cos(Math.PI * clamp(x, 0, 1));
    const keys = [[0, 0], [0.6, 0], [1.6, -1], [3.2, -1], [4.6, 1], [6.2, 1], [7.4, 0], [9, 0]];
    const at = (tt) => { for (let i = 1; i < keys.length; i++) if (tt <= keys[i][0]) {
      const [t0, v0] = keys[i - 1], [t1, v1] = keys[i]; return v0 + (v1 - v0) * ease((tt - t0) / (t1 - t0)); } return 0; };
    const head = at(t - 0.15), eyes = at(t + 0.15), body = at(t - 0.35);
    o.ParamEyeBallX = eyes; o.ParamAngleX = 30 * head; o.ParamAngleZ = -4 * head; o.ParamBodyAngleX = 4 * body;
  } },
  talk: { len: 8, f(t, o) { o.ParamMouthOpenY = clamp(Math.abs(Math.sin(t * 8.5)) * (0.6 + 0.4 * Math.sin(t * 2.3)), 0, 1); o.ParamAngleX = 8 * Math.sin(t * 0.9); o.ParamAngleY = 4 * Math.sin(t * 1.7); o.ParamMouthForm = 0.3 * Math.sin(t * 0.7); } },
};
document.querySelectorAll('[data-demo]').forEach((b) => b.onclick = () => { demo.name = b.dataset.demo === 'stop' ? null : b.dataset.demo; demo.t = 0; });

// ------------------------------------------------------------------ reactions: short motions played ON TOP of tracking
// (for stream redemptions, DummyDeck pads...). Each returns offsets for time t; they fade out by .len
export const REACTIONS = {
  bonk: { len: 1.1, f(t, o) { const k = Math.exp(-t * 4); o.ParamAngleY = -28 * k; o.ParamAngleZ = 12 * k * Math.cos(t * 18); o.ParamEyeLOpenMul = t < 0.35 ? 0.1 : 1; o.ParamEyeROpenMul = t < 0.35 ? 0.1 : 1; o.ParamExpShock = t > 0.3 && t < 0.9 ? 1 : 0; } },
  nod: { len: 1.3, f(t, o) { o.ParamAngleY = 14 * Math.sin(2 * Math.PI * 2 * t) * Math.exp(-t * 1.2); } },
  shake: { len: 1.3, f(t, o) { o.ParamAngleX = 22 * Math.sin(2 * Math.PI * 2.5 * t) * Math.exp(-t * 1.2); } },
  wave: { len: 2.4, f(t, o) { const up = clamp(t / 0.3, 0, 1) * clamp((2.4 - t) / 0.3, 0, 1); o.ParamArmLA = 9 * up; o.ParamArmLB = up * (6 + 4 * Math.sin(2 * Math.PI * 2.2 * t)); o.ParamMouthForm = 0.8 * up; } },
  laugh: { len: 2.2, f(t, o) { const e = clamp((2.2 - t) / 0.4, 0, 1); o.ParamMouthOpenY = e * (0.35 + 0.35 * Math.abs(Math.sin(t * 11))); o.ParamMouthForm = e; o.ParamAngleY = e * 5 * Math.sin(t * 11); o.ParamEyeLOpenMul = 1 - 0.6 * e; o.ParamEyeROpenMul = 1 - 0.6 * e; } },
  spin_eyes: { len: 2, f(t, o) { o.ParamEyeBallX = Math.cos(t * 9); o.ParamEyeBallY = Math.sin(t * 9); } },
};
// A thrown thing hits: the head snaps away from the side it came from (side: -1 left, 1 right on screen)
const HIT = { len: 0.7, f(t, o, side) { const k = Math.exp(-t * 6); o.ParamAngleX = -14 * side * k; o.ParamAngleZ = 11 * side * k * Math.cos(t * 16); o.ParamAngleY = -7 * k; o.ParamEyeLOpenMul = o.ParamEyeROpenMul = t < 0.2 ? 0.05 : 1; } };
const reacting = [];             // { motion, t, side? }
export function playReaction(name) { if (!REACTIONS[name]) return false; reacting.push({ motion: REACTIONS[name], t: 0 }); return true; }
export function playHit(side) {         // the newest replaces the others, so a pile of tomatoes can't break the neck
  for (let i = reacting.length - 1; i >= 0; i--) if (reacting[i].motion === HIT) reacting.splice(i, 1);
  reacting.push({ motion: HIT, t: 0, side });
}
export function reactionOffsets(dt) {
  const o = {};
  for (let i = reacting.length - 1; i >= 0; i--) {
    const r = reacting[i]; r.t += dt;
    const R = r.motion; if (r.t > R.len) { reacting.splice(i, 1); continue; }
    const one = {}; R.f(r.t, one, r.side);
    for (const [k, v] of Object.entries(one)) o[k] = k.endsWith('Mul') ? (o[k] ?? 1) * v : (o[k] || 0) + v;
  }
  return o;
}
