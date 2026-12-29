// Works out each frame and draws it.
import { OneEuro } from '../tracking/accuracy.js';
import { $, OBS_PAGE, clamp } from './page.js';
import { view, setLastDt, render } from './draw.js';
import { model, physics, expressions, loadModel, loadVRM } from './models.js';
import { pinned, toggleExpr, frame } from './view.js';
import { readFace } from './webcam.js';
import { TRACKERS, HUB, bodyToParams, faceToParams } from './trackers.js';
import { micLevel } from './mic.js';
import { idleParams, autoBlink, demo, DEMOS, reactionOffsets } from './motions.js';
import { heldPad } from './controller.js';
import { fx } from './throwing.js';
import { live } from './obs.js';

const smoothState = {};
const euro = {};
let lastT = performance.now(), clockT = 0;
export const app = window.app = { manual: false, step: null, model: () => model, hub: () => HUB, view: () => view };
function update(dt, nowMs) {
  if (!model) return;
  clockT += dt;
  if (document.body.classList.contains('editing') && $('#edStill').checked) {
    model.values.set(model.def);
    for (const [id, v] of pinned) model.set(id, v);
    model.evaluate();
    return;
  }
  const target = {};
  readFace(nowMs);                                  // webcam frames go into the hub
  const fp = HUB.pick('face'), bp = HUB.pick('body');
  const face = fp ? fp.data : null, body = bp ? bp.data : null;
  if (demo.name) {
    demo.t += dt; const d = DEMOS[demo.name]; if (demo.t > d.len) { demo.name = null; } else d.f(demo.t, target);
  } else {
    if (face) faceToParams(face, target, fp.n, fp.id, dt);
    else if (!body) idleParams(clockT, target);
    if (body) bodyToParams(body, bp.n, target);
  }
  const live = $('#trkLive'); if (live && (uiTick % 15 === 0)) live.textContent = (face ? 'Face: ' + TRACKERS[fp.id] : 'Face: none') + ' · ' + (body ? 'Body: ' + TRACKERS[bp.id] : 'Body: none');
  // tracked values: One Euro filter (steady when you hold still, little lag when you move); idle / demo: as is
  if (uiTick % 15 === 0) { $('#chipFace').textContent = face ? 'Face: ' + TRACKERS[fp.id] : ''; $('#chipBody').textContent = body ? 'Body: ' + TRACKERS[bp.id] : ''; }
  const tracked = (face || body) && !demo.name;
  const sm = +$('#smooth').value;
  const vals = {};
  for (const [id, v] of Object.entries(target)) {
    if (!tracked) { vals[id] = v; euro[id] = null; continue; }
    const i = model.index[id], span = i === undefined ? 2 : model.max[i] - model.min[i];
    const fast = /EyeLOpen|EyeROpen|MouthOpen/.test(id);           // blinks and speech stay snappy
    const minCut = (0.25 + 4.5 * Math.pow(1 - sm / 0.95, 2)) * (fast ? 4 : 1);
    const f = euro[id] || (euro[id] = new OneEuro(minCut, 4 / span, 1));
    f.minCutoff = minCut; f.beta = 4 / span;
    vals[id] = f.filter(v, dt);
  }
  view.near = vals.near !== undefined ? 1 + vals.near : 1 + ((view.near || 1) - 1) * Math.exp(-6 * dt); delete vals.near;
  if ($('#autoBlink').checked && !face && !demo.name) autoBlink(dt, vals);
  if ($('#breath').checked) vals.ParamBreath = 0.5 + 0.5 * Math.sin(clockT * 2 * Math.PI / 3.6);
  const rx = reactionOffsets(dt);
  for (const [k, v] of Object.entries(rx)) {
    if (k.endsWith('Mul')) { const id = k.slice(0, -3); vals[id] = (vals[id] ?? 1) * v; }
    else vals[k] = (vals[k] || 0) + v;
  }
  const ml = micLevel(); if (ml > 0) vals.ParamMouthOpenY = Math.max(vals.ParamMouthOpenY || 0, ml);
  // write: defaults, then inputs, then pins
  model.values.set(model.def);
  for (const [id, v] of Object.entries(vals)) model.set(id, v);
  // expressions (fade 0.25 s)
  for (const e of expressions) {
    const fade = (e.on ? e.data.FadeInTime : e.data.FadeOutTime) ?? 0.25;
    e.w = clamp(e.w + (e.on ? 1 : -1) * dt / Math.max(fade, 0.01), 0, 1);
    if (e.vrm) { if (model.moods) model.moods[e.vrm] = e.w; continue; }   // (a 3D model's own expressions)
    if (e.w <= 0) continue;
    for (const p of e.data.Parameters || []) {
      const cur = model.get(p.Id);
      if (p.Blend === 'Add') model.set(p.Id, cur + p.Value * e.w);
      else if (p.Blend === 'Multiply') model.set(p.Id, cur * (1 + (p.Value - 1) * e.w));
      else model.set(p.Id, cur * (1 - e.w) + p.Value * e.w);
    }
  }
  for (const [id, v] of pinned) model.set(id, v);
  if (physics && $('#physics').checked) physics.update(dt);
  if (body && !demo.name) for (const id of ['ParamArmLA', 'ParamArmRA', 'ParamArmLB', 'ParamArmRB']) if (id in vals && !pinned.has(id)) model.set(id, vals[id]);  // tracked arms win over sway
  for (const id of ['ParamArmLA', 'ParamArmRA', 'ParamArmLB', 'ParamArmRB']) if (id in rx && !pinned.has(id)) { if (!body || demo.name) model.set(id, model.get(id) + rx[id]); }   // reactions move arms on top of the sway too
  heldPad.pose(dt, !!body && !demo.name);
  model.evaluate();
}

let uiTick = 0;
function loop(now) {
  const dt = clamp((now - lastT) / 1000, 0, 0.1); lastT = now; setLastDt(dt);
  if (OBS_PAGE) live.show(); else if (!app.manual) { update(dt, now); live.sendFrame(); }
  if (!app.manual) { heldPad.step(dt); render(model); heldPad.draw(); fx.draw(dt); }
  if (model && (uiTick++ % 6 === 0) && document.querySelector('#params').closest('details').open) document.querySelectorAll('#params .param').forEach((r) => r._update && r._update());
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
// deterministic stepping for automated tests: app.manual = true; app.advance(seconds, fps)
app.advance = (sec, fps = 60) => { const n = Math.round(sec * fps); for (let i = 0; i < n; i++) { update(1 / fps, performance.now()); heldPad.step(1 / fps); } render(model); heldPad.draw(); };
app.setDemo = (name) => { if (!DEMOS[name]) return false; demo.name = name; demo.t = 0; return true; };
app.pin = (obj) => { for (const [k, v] of Object.entries(obj)) pinned.set(k, v); };
app.unpin = () => pinned.clear();
app.expr = (k) => toggleExpr(k);
app.frame = frame;
app.loadVRM = (url) => loadVRM(url, url.split('/').pop());
app.loadModel = (base, name) => loadModel(base, name);
