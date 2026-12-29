// The sliders and expression buttons of the open model, and framing, moving and zooming the avatar.
import { $, esc } from './page.js';
import { canvas, view } from './draw.js';
import { model, expressions, cdi } from './models.js';

export const pinned = new Map();     // param id -> value held by the user
// A field's name for screen readers is the label just before it
document.querySelectorAll('#panel input, #panel select').forEach((el) => {
  const label = el.previousElementSibling;
  if (label && label.tagName === 'LABEL' && !el.closest('label')) el.setAttribute('aria-label', label.textContent.trim());
});

function paramName(id) { const p = cdi && cdi.Parameters && cdi.Parameters.find((x) => x.Id === id); return p ? p.Name : id.replace(/^Param/, ''); }
export function buildUI() {
  const box = $('#params'); box.innerHTML = '';
  model.ids.forEach((id, i) => {
    const row = document.createElement('div'); row.className = 'param';
    row.innerHTML = `<span class="name" title="${esc(id)}">${esc(paramName(id))}</span><input type="range" aria-label="${esc(paramName(id))}" min="${model.min[i]}" max="${model.max[i]}" step="${(model.max[i] - model.min[i]) / 200}"><span class="val"></span><span class="pin" title="Hold this value"></span>`;
    const [_, rng, val, pin] = row.children;
    rng.value = model.values[i];
    rng.oninput = () => { pinned.set(id, +rng.value); pin.classList.add('on'); };
    pin.onclick = () => { if (pinned.has(id)) { pinned.delete(id); pin.classList.remove('on'); } else { pinned.set(id, +rng.value); pin.classList.add('on'); } };
    row._update = () => { if (document.activeElement !== rng) rng.value = model.values[i]; val.textContent = model.values[i].toFixed(2); };
    box.appendChild(row);
  });
  const ex = $('#exprs'); ex.innerHTML = '';
  expressions.forEach((e, k) => {
    const b = document.createElement('button'); b.textContent = `${k + 1}. ${e.name}`;
    b.onclick = () => toggleExpr(k); e.btn = b; ex.appendChild(b);
  });
  if (!expressions.length) ex.innerHTML = '<span class="hint">This model has no expressions.</span>';
  if (window.DT_redrawRules) window.DT_redrawRules();
}
$('#btnUnpin').onclick = () => { pinned.clear(); document.querySelectorAll('.pin.on').forEach((p) => p.classList.remove('on')); };
export function toggleExpr(k) {
  expressions.forEach((e, j) => { e.on = j === k ? !e.on : false; if (e.btn) e.btn.classList.toggle('on', e.on); });
}
addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
  if (e.key >= '1' && e.key <= '9') { const k = +e.key - 1; if (k < expressions.length) toggleExpr(k); }
  if (e.key === '0') toggleExpr(-1);
  if (e.key === 'h' || e.key === 'H') document.body.classList.toggle('hide-ui');
});

export function frame(which) {
  if (!model) return;
  if (model.is3D) { model.frame(which); view.px3 = 0; view.py3 = 0; view.zoom3 = 1; return; }
  const c = model.m.canvas, H = c.height / c.ppu, Wd = c.width / c.ppu;
  // body bounds from the rendered meshes
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  model.meshPts.forEach((p, a) => { if (model.meshOpacity[a] < 0.01) return; for (let k = 0; k < p.length; k += 2) { x0 = Math.min(x0, p[k]); x1 = Math.max(x1, p[k]); y0 = Math.min(y0, p[k + 1]); y1 = Math.max(y1, p[k + 1]); } });
  const bh = y1 - y0;
  let top = y0, span = bh;
  if (which === 'upper') span = bh * 0.42;
  if (which === 'face') span = bh * 0.2;
  view.cx = (x0 + x1) / 2; view.cy = top + span / 2 - (which === 'full' ? 0 : span * 0.02);
  view.zoom = 1 / (span * 1.08); view.faceX = view.cx; view.faceY = y0 + bh * 0.09;
}
document.querySelectorAll('[data-frame]').forEach((b) => b.onclick = () => frame(b.dataset.frame));
// pan / zoom
let drag = null;
canvas.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY, cx: view.cx, cy: view.cy }; canvas.setPointerCapture(e.pointerId); });
canvas.addEventListener('pointermove', (e) => {
  if (!drag) return; const s = Math.min(canvas.clientWidth, canvas.clientHeight) * view.zoom;
  view.cx = drag.cx - (e.clientX - drag.x) / s; view.cy = drag.cy - (e.clientY - drag.y) / s;
});
canvas.addEventListener('pointerup', () => { drag = null; });
canvas.addEventListener('wheel', (e) => { e.preventDefault(); view.zoom *= Math.exp(-e.deltaY * 0.0015); }, { passive: false });
canvas.addEventListener('dblclick', () => frame('upper'));
{
  const c3 = $('#gl3d'); let d3 = null;
  c3.addEventListener('pointerdown', (e) => { d3 = { x: e.clientX, y: e.clientY, px: view.px3 || 0, py: view.py3 || 0 }; c3.setPointerCapture(e.pointerId); });
  c3.addEventListener('pointermove', (e) => { if (!d3) return; const s = c3.clientHeight; view.px3 = d3.px + (e.clientX - d3.x) / s; view.py3 = d3.py + (e.clientY - d3.y) / s; });
  c3.addEventListener('pointerup', () => { d3 = null; });
  c3.addEventListener('wheel', (e) => { e.preventDefault(); view.zoom3 = Math.min(8, Math.max(0.2, (view.zoom3 || 1) * Math.exp(-e.deltaY * 0.0015))); }, { passive: false });
  c3.addEventListener('dblclick', () => frame('upper'));
}
