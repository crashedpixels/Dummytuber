// =====================================================================================
//  Rig editor inside DummyTuber: move, resize, rotate, attach and import parts, and edit
//  the rig's pivots, on the live model. Every change rebuilds the rig in the browser
//  (rig_builder.js) so the edited model keeps tracking, blinking and talking.
//  Export packs textures, writes the .moc3 and the json files and zips it for VTube Studio.
// =====================================================================================
import * as B from '../rig_builder/rig_builder.js';

const HIDDEN_DEFAULT = new Set(['mouth_back', 'tongue', 'teeth_low', 'teeth_up', 'grin', 'lips_tight']);
const MIRROR_PAIR = (n) => (n.endsWith('_R') ? n.slice(0, -2) + '_L' : n.endsWith('_L') ? n.slice(0, -2) + '_R' : null);
const ATTACH_LABEL = {
  head: 'Head (turns and tilts with the head)', face: 'Face (eye/mouth area, a little more 3D turn)', neck: 'Neck (bends between head and body)',
  body: 'Body (chest and belly: leans and breathes)', arm_R: 'Upper arm R (swings at the shoulder)', forearm_R: 'Forearm / hand R (swings at the elbow)',
  arm_L: 'Upper arm L (swings at the shoulder)', forearm_L: 'Forearm / hand L (swings at the elbow)', hips: 'Hips (pelvis and thighs)', legs: 'Legs (stay still)',
};
const PIVOT_INFO = {
  SHOULDER_R: 'Shoulder pivot R', SHOULDER_L: 'Shoulder pivot L', ELBOW_R: 'Elbow pivot R', ELBOW_L: 'Elbow pivot L',
  EYE_R: 'Eye centre R (blink line)', EYE_L: 'Eye centre L (blink line)', MOUTH: 'Mouth (lip parting line)',
  HIP_Y: 'Hip line (body bends above it)', SHOULDER_Y: 'Shoulder line (top of the body lean)', FCX: 'Centre line',
};

export function startEditor(ctx) {
  const $ = (id) => document.getElementById(id);
  const ov = $('edOverlay'), og = ov.getContext('2d');
  const rc = $('edRef'), rg = rc.getContext('2d');
  const E = {
    on: false, server: false, P: null, L: [], A: {}, R: { x: 160, y: 160, s: 2 }, ref: null, refUrl: null,
    sel: new Set(), undo: [], redo: [], dirty: false, tex: new Map(), needBuild: false, lastBuild: 0, buildErr: null,
  };
  ctx.editor = E;

  // ------------------------------------------------------------ coordinates
  const cnvInfo = () => { const m = ctx.getModel(); return m ? m.m.canvas : { ppu: E.A.CANVAS[0], originX: E.A.CANVAS[0] / 2, originY: E.A.CANVAS[1] / 2 }; };
  const scale = () => Math.min(ov.clientWidth, ov.clientHeight) * ctx.view.zoom;       // screen px per model unit
  function toScreen(X, Y) {   // canvas px -> screen px
    const c = cnvInfo(), s = scale();
    return [ov.clientWidth / 2 + ((X - c.originX) / c.ppu - ctx.view.cx) * s, ov.clientHeight / 2 + ((Y - c.originY) / c.ppu - ctx.view.cy) * s];
  }
  function toCanvas(x, y) {
    const c = cnvInfo(), s = scale();
    return [((x - ov.clientWidth / 2) / s + ctx.view.cx) * c.ppu + c.originX, ((y - ov.clientHeight / 2) / s + ctx.view.cy) * c.ppu + c.originY];
  }
  const pxPerCanvas = () => scale() / cnvInfo().ppu;

  // ------------------------------------------------------------ project loading
  async function loadProject() {
    let r = null;
    try { r = await fetch('api/project'); } catch (e) { r = null; }
    if (r && r.ok) { E.P = await r.json(); E.server = true; }
    else {
      const m = await (await fetch('rig_project/layers/layers.json')).json();
      E.P = { layers: m.layers, anchors: m.anchors, edits: null, reference: 'rig_project/reference.png' };
      E.server = false;
    }
    const ed = E.P.edits || JSON.parse(localStorage.getItem('rigEditorOffline') || 'null');
    E.A = JSON.parse(JSON.stringify(E.P.anchors));
    if (ed && ed.anchors) for (const k in ed.anchors) if (k in E.A) E.A[k] = ed.anchors[k];
    if (ed && ed.ref) E.R = ed.ref;
    const byName = Object.fromEntries(E.P.layers.map((l) => [l.name, l]));
    const em = {}; let order = E.P.layers.map((l) => l.name);
    if (ed && ed.layers) { ed.layers.forEach((e) => (em[e.name] = e)); const eo = ed.layers.map((e) => e.name).filter((n) => byName[n]); if (eo.length === order.length) order = eo; }
    E.L = order.map((n) => {
      const l = byName[n], e = em[n];
      return { name: n, group: l.group, w0: l.w, h0: l.h, x0: l.x, y0: l.y, attach: (e && e.attach) || l.attach || B.defaultAttach(n, l.group),
        cx: e ? e.cx : l.x + l.w / 2, cy: e ? e.cy : l.y + l.h / 2, sx: e ? e.sx : 1, sy: e ? e.sy : 1, rot: e ? e.rot : 0, flip: e ? !!e.flip : false,
        vis: e && 'vis' in e ? e.vis : true, img: null, alpha: null };
    });
    ctx.status('Loading the rig project...');
    await Promise.all(E.L.map((l) => loadImg(l)));
    loadRef(E.P.reference, E.P.reference_custom && !(ed && ed.ref));
    if (!E.server) banner('Started without the DummyTuber server, so imports and saving stay in this browser only and "Install in DummyTuber" is off. Start DummyTuber with its start script to keep everything.');
  }
  function loadImg(l, src) {
    return new Promise((res) => {
      const im = new Image();
      im.onload = async () => {
        l.img = im; l.w0 = im.width; l.h0 = im.height;
        const c = document.createElement('canvas'); c.width = im.width; c.height = im.height;
        const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(im, 0, 0);
        const d = g.getImageData(0, 0, im.width, im.height).data;
        const a = new Uint8Array(im.width * im.height); for (let i = 0; i < a.length; i++) a[i] = d[4 * i + 3];
        l.alpha = a;
        const bmp = await createImageBitmap(im, { premultiplyAlpha: 'premultiply', colorSpaceConversion: 'none' });
        if (E.tex.has(l.name)) ctx.deleteTexture(E.tex.get(l.name));
        E.tex.set(l.name, ctx.makeTexture(bmp));
        res();
      };
      im.onerror = () => res();
      im.src = src || ('rig_project/layers/' + l.name + '.png?v=' + Date.now());
    });
  }
  function loadRef(url, fit) {
    E.ref = new Image();
    E.ref.onload = () => {
      if (fit) { const s = E.A.CANVAS[1] / E.ref.height; E.R = { s: +s.toFixed(4), x: Math.round((E.A.CANVAS[0] - E.ref.width * s) / 2), y: 0 }; }
      refFields();
    };
    E.ref.src = url + (url.startsWith('data:') ? '' : '?v=' + Date.now());
    E.refUrl = url;
  }

  // ------------------------------------------------------------ rebuild the live model
  function project() {
    return { layers: E.L.map((l) => ({ name: l.name, group: l.group, attach: l.attach, w0: l.w0, h0: l.h0, cx: l.cx, cy: l.cy, sx: l.sx, sy: l.sy, rot: l.rot, flip: l.flip, alpha: l.alpha })), anchors: E.A };
  }
  function rebuild() {
    E.needBuild = false; E.lastBuild = performance.now();
    try {
      const res = B.build(project());
      ctx.installLive(res, E.L.map((l) => E.tex.get(l.name)));
      E.buildErr = null;
      $('edErr').textContent = '';
    } catch (err) {
      console.error(err); E.buildErr = err.message; $('edErr').textContent = 'Rig error: ' + err.message;
    }
  }
  const schedule = () => { E.needBuild = true; };

  // ------------------------------------------------------------ UI
  const W = (l) => l.w0 * l.sx, H = (l) => l.h0 * l.sy;
  const get = (n) => E.L.find((l) => l.name === n);
  function banner(t) { const b = $('edBanner'); b.textContent = t; b.style.display = t ? 'block' : 'none'; }
  function status(t) { $('edStatus').textContent = t + (E.dirty ? ' · unsaved' : ''); }
  const isEdited = (l) => l.sx !== 1 || l.sy !== 1 || l.rot !== 0 || l.flip || Math.abs(l.cx - (l.x0 + l.w0 / 2)) > 0.01 || Math.abs(l.cy - (l.y0 + l.h0 / 2)) > 0.01;
  function buildList() {
    const ul = $('edLayers'); ul.innerHTML = '';
    for (let i = E.L.length - 1; i >= 0; i--) {
      const l = E.L[i];
      const li = document.createElement('li');
      li.className = (E.sel.has(l.name) ? 'sel ' : '') + (isEdited(l) ? 'edited' : '');
      li.innerHTML = `<span class="nm">${l.name}</span><span class="g">${l.attach}</span>`;
      li.title = ATTACH_LABEL[l.attach] || '';
      li.onclick = (e) => { if (e.ctrlKey || e.metaKey) { E.sel.has(l.name) ? E.sel.delete(l.name) : E.sel.add(l.name); } else E.sel = new Set([l.name]); buildList(); inspector(); };
      ul.appendChild(li);
    }
  }
  function inspector() {
    const one = E.sel.size === 1 ? get([...E.sel][0]) : null;
    $('edSel').textContent = E.sel.size === 0 ? 'Nothing selected: click a part on the model or in the list' : one ? one.name : E.sel.size + ' parts (move together)';
    for (const id of ['edX', 'edY', 'edW', 'edH', 'edS', 'edR']) $(id).disabled = !one;
    $('edAttach').disabled = !E.sel.size;
    const atts = new Set([...E.sel].map((n) => get(n).attach));
    $('edAttach').value = atts.size === 1 ? [...atts][0] : '';
    $('edRestore').disabled = !one || !E.server; $('edDelete').disabled = !one || !one.name.startsWith('x_');
    if (!one) { for (const id of ['edX', 'edY', 'edW', 'edH', 'edS', 'edR']) $(id).value = ''; return; }
    $('edX').value = Math.round(one.cx - W(one) / 2); $('edY').value = Math.round(one.cy - H(one) / 2);
    $('edW').value = Math.round(W(one)); $('edH').value = Math.round(H(one));
    $('edS').value = Math.round(one.sx * 100); $('edR').value = +one.rot.toFixed(1);
  }
  function refFields() { $('edRX').value = Math.round(E.R.x); $('edRY').value = Math.round(E.R.y); $('edRS').value = E.R.s; }

  // ------------------------------------------------------------ undo / save
  const stateOf = () => JSON.stringify({ L: E.L.map(({ name, cx, cy, sx, sy, rot, flip, vis, attach }) => ({ name, cx, cy, sx, sy, rot, flip, vis, attach })), A: E.A, R: E.R });
  function applyState(s) {
    const o = JSON.parse(s);
    E.L = o.L.filter((e) => get(e.name)).map((e) => Object.assign(get(e.name), e)); E.A = o.A; if (o.R) E.R = o.R; refFields();
  }
  const snap = () => { E.undo.push(stateOf()); if (E.undo.length > 200) E.undo.shift(); E.redo = []; };
  function changed() { E.dirty = true; buildList(); inspector(); schedule(); status('Edited'); }
  const payload = () => ({ layers: E.L.map(({ name, cx, cy, sx, sy, rot, flip, vis, attach }) => ({ name, cx, cy, sx, sy, rot, flip, vis, attach })), anchors: E.A, ref: E.R });
  async function save() {
    if (!E.server) { localStorage.setItem('rigEditorOffline', JSON.stringify(payload())); E.dirty = false; status('Saved in this browser'); return; }
    const r = await fetch('api/save', { method: 'POST', body: JSON.stringify(payload()) });
    E.dirty = !r.ok; status(r.ok ? 'Saved' : 'Save failed');
  }

  // ------------------------------------------------------------ drawing (overlay + reference)
  function resize() {
    const dpr = devicePixelRatio || 1;
    for (const c of [ov, rc]) { const w = Math.round(c.clientWidth * dpr), h = Math.round(c.clientHeight * dpr); if (c.width !== w || c.height !== h) { c.width = w; c.height = h; } }
  }
  function drawRef(g, alpha) {
    if (!E.ref || !E.ref.complete || !E.ref.width) return;
    const [x0, y0] = toScreen(E.R.x, E.R.y), k = pxPerCanvas();
    g.save(); g.globalAlpha = alpha; g.drawImage(E.ref, x0, y0, E.ref.width * E.R.s * k, E.ref.height * E.R.s * k); g.restore();
  }
  const corner = (l, u, v) => { const a = l.rot * Math.PI / 180; return toScreen(l.cx + u * Math.cos(a) - v * Math.sin(a), l.cy + u * Math.sin(a) + v * Math.cos(a)); };
  function handlePts(l) {
    const hw = W(l) / 2, hh = H(l) / 2, r = 26 / pxPerCanvas();
    const p = { nw: [-hw, -hh], n: [0, -hh], ne: [hw, -hh], e: [hw, 0], se: [hw, hh], s: [0, hh], sw: [-hw, hh], w: [-hw, 0], rot: [0, -hh - r] };
    const out = {}; for (const k in p) out[k] = corner(l, p[k][0], p[k][1]); return out;
  }
  function pivotHandle(p) {
    if (p.type === 'pt') return toScreen(p.x, p.y);
    if (p.type === 'hy') return [14, toScreen(0, p.y)[1]];
    return [toScreen(p.x, 0)[0], 14];
  }
  function pivots() {
    const out = [];
    for (const k in PIVOT_INFO) {
      if (!(k in E.A)) continue;
      const v = E.A[k];
      if (Array.isArray(v)) out.push({ k, type: 'pt', x: v[0], y: v[1] });
      else if (k === 'FCX') out.push({ k, type: 'vx', x: v });
      else out.push({ k, type: 'hy', y: v });
    }
    return out;
  }
  function draw() {
    resize();
    const dpr = devicePixelRatio || 1;
    rg.setTransform(dpr, 0, 0, dpr, 0, 0); og.setTransform(dpr, 0, 0, dpr, 0, 0);
    rg.clearRect(0, 0, rc.clientWidth, rc.clientHeight); og.clearRect(0, 0, ov.clientWidth, ov.clientHeight);
    if (!E.on) return;
    const bgc = ctx.backgroundCss();
    if (bgc) { rg.fillStyle = bgc; rg.fillRect(0, 0, rc.clientWidth, rc.clientHeight); }
    const refOp = +$('edRefOp').value;
    if ($('edRefOn').checked && !$('edRefTop').checked) drawRef(rg, refOp);
    if ($('edRefOn').checked && $('edRefTop').checked) drawRef(og, refOp);
    // canvas bounds
    const [a0, b0] = toScreen(0, 0), [a1, b1] = toScreen(E.A.CANVAS[0], E.A.CANVAS[1]);
    og.strokeStyle = 'rgba(255,255,255,.18)'; og.lineWidth = 1; og.strokeRect(a0, b0, a1 - a0, b1 - b0);
    const box = (l, col, w) => {
      const hw = W(l) / 2, hh = H(l) / 2;
      const pts = [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]].map(([u, v]) => corner(l, u, v));
      og.strokeStyle = col; og.lineWidth = w; og.beginPath(); pts.forEach(([x, y], i) => (i ? og.lineTo(x, y) : og.moveTo(x, y))); og.closePath(); og.stroke();
    };
    if ($('edOutlines').checked) for (const l of E.L) if (!E.sel.has(l.name)) box(l, 'rgba(245,197,24,.45)', 1);
    for (const n of E.sel) box(get(n), '#3b82f6', 2);
    if (E.sel.size === 1) {
      const hp = handlePts(get([...E.sel][0]));
      og.strokeStyle = '#3b82f6'; og.lineWidth = 1.5;
      og.beginPath(); og.moveTo(...hp.n); og.lineTo(...hp.rot); og.stroke();
      for (const k in hp) {
        og.fillStyle = k === 'rot' ? '#f5c518' : '#fff'; og.beginPath();
        if (k === 'rot') og.arc(hp[k][0], hp[k][1], 6, 0, 7); else og.rect(hp[k][0] - 5, hp[k][1] - 5, 10, 10);
        og.fill(); og.stroke();
      }
    }
    if ($('edPivots').checked) {
      og.font = '12px system-ui'; og.lineWidth = 1.5; og.strokeStyle = og.fillStyle = '#ff4fd8';
      for (const p of pivots()) {
        if (p.type === 'pt') {
          const [x, y] = toScreen(p.x, p.y);
          og.beginPath(); og.arc(x, y, 8, 0, 7); og.moveTo(x - 14, y); og.lineTo(x + 14, y); og.moveTo(x, y - 14); og.lineTo(x, y + 14); og.stroke();
          og.fillText(p.k, x + 10, y - 10);
        } else if (p.type === 'hy') {
          const y = toScreen(0, p.y)[1]; og.setLineDash([10, 7]); og.beginPath(); og.moveTo(0, y); og.lineTo(ov.clientWidth, y); og.stroke(); og.setLineDash([]);
          og.beginPath(); og.arc(14, y, 7, 0, 7); og.fill(); og.fillText(p.k + ' (drag the dot)', 26, y - 6);
        } else {
          const x = toScreen(p.x, 0)[0]; og.setLineDash([10, 7]); og.beginPath(); og.moveTo(x, 0); og.lineTo(x, ov.clientHeight); og.stroke(); og.setLineDash([]);
          og.beginPath(); og.arc(x, 14, 7, 0, 7); og.fill(); og.fillText(p.k + ' (drag the dot)', x + 12, 18);
        }
      }
    }
  }
  function tick() {
    if (E.on && E.needBuild && performance.now() - E.lastBuild > 50) rebuild();
    draw();
    requestAnimationFrame(tick);
  }

  // ------------------------------------------------------------ hit testing + mouse
  function localOf(l, X, Y) { const a = -l.rot * Math.PI / 180, dx = X - l.cx, dy = Y - l.cy; return [dx * Math.cos(a) - dy * Math.sin(a), dx * Math.sin(a) + dy * Math.cos(a)]; }
  function hit(l, X, Y) {
    if (!l.alpha) return false;
    if (HIDDEN_DEFAULT.has(l.name) && !$('edHidden').checked) return false;
    const [u, v] = localOf(l, X, Y), w = W(l), h = H(l);
    if (Math.abs(u) > Math.abs(w) / 2 || Math.abs(v) > Math.abs(h) / 2) return false;
    let fx = u / w + 0.5; const fy = v / h + 0.5; if (l.flip) fx = 1 - fx;
    const i = Math.min(l.w0 - 1, Math.floor(fx * l.w0)), j = Math.min(l.h0 - 1, Math.floor(fy * l.h0));
    return l.alpha[j * l.w0 + i] > 20;
  }
  let drag = null, space = false;
  ov.addEventListener('contextmenu', (e) => e.preventDefault());
  ov.addEventListener('pointerdown', (e) => {
    ov.setPointerCapture(e.pointerId);
    const [X, Y] = toCanvas(e.offsetX, e.offsetY);
    const panStart = () => { drag = { type: 'pan', x: e.clientX, y: e.clientY, cx: ctx.view.cx, cy: ctx.view.cy }; };
    if (e.button === 1 || e.button === 2 || space) return panStart();
    if (E.sel.size === 1) {
      const l = get([...E.sel][0]), hp = handlePts(l);
      for (const k in hp) if (Math.hypot(hp[k][0] - e.offsetX, hp[k][1] - e.offsetY) < 9) {
        snap(); drag = { type: k === 'rot' ? 'rot' : 'scale', k, l, s0: { cx: l.cx, cy: l.cy, sx: l.sx, sy: l.sy, rot: l.rot } }; return;
      }
    }
    if ($('edPivots').checked) for (const p of pivots()) {
      // points grab anywhere on their circle; lines only by the tab at their end (so parts on them stay clickable)
      const [hx, hy] = pivotHandle(p);
      if (Math.hypot(hx - e.offsetX, hy - e.offsetY) < 10) { snap(); drag = { type: 'pivot', p }; return; }
    }
    const hits = []; for (let i = E.L.length - 1; i >= 0; i--) if (hit(E.L[i], X, Y)) hits.push(E.L[i]);
    let pick = hits[0];
    if (e.altKey && hits.length > 1) { const cur = hits.findIndex((l) => E.sel.has(l.name)); pick = hits[(cur + 1) % hits.length]; }
    if (!pick) { if (!(e.ctrlKey || e.metaKey)) E.sel.clear(); buildList(); inspector(); return panStart(); }
    if (e.ctrlKey || e.metaKey) { E.sel.has(pick.name) ? E.sel.delete(pick.name) : E.sel.add(pick.name); }
    else if (!E.sel.has(pick.name) || e.altKey) E.sel = new Set([pick.name]);
    buildList(); inspector(); snap();
    drag = { type: 'move', X, Y, start: [...E.sel].map((n) => { const l = get(n); return [l, l.cx, l.cy]; }) };
  });
  ov.addEventListener('pointermove', (e) => {
    if (!drag) return;
    if (drag.type === 'pan') { const s = scale(); ctx.view.cx = drag.cx - (e.clientX - drag.x) / s; ctx.view.cy = drag.cy - (e.clientY - drag.y) / s; return; }
    const [X, Y] = toCanvas(e.offsetX, e.offsetY);
    drag.moved = true;
    if (drag.type === 'move') {
      let dx = X - drag.X, dy = Y - drag.Y;
      if (e.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
      for (const [l, cx, cy] of drag.start) { l.cx = cx + dx; l.cy = cy + dy; }
    } else if (drag.type === 'pivot') {
      const p = drag.p;
      if (p.type === 'pt') E.A[p.k] = [Math.round(X), Math.round(Y)]; else if (p.type === 'hy') E.A[p.k] = Math.round(Y); else E.A[p.k] = Math.round(X);
    } else if (drag.type === 'rot') {
      let a = Math.atan2(X - drag.s0.cx, -(Y - drag.s0.cy)) * 180 / Math.PI;
      if (e.shiftKey) a = Math.round(a / 15) * 15;
      drag.l.rot = +a.toFixed(1);
    } else {
      const l = drag.l, s0 = drag.s0, k = drag.k;
      const fx = k.includes('e') ? 1 : k.includes('w') ? -1 : 0, fy = k.includes('s') ? 1 : k.includes('n') ? -1 : 0;
      const [u, v] = localOf(Object.assign({}, l, s0), X, Y);
      const w0 = l.w0 * s0.sx, h0 = l.h0 * s0.sy;
      let nw = fx ? Math.max(4, fx * u + w0 / 2) : w0, nh = fy ? Math.max(4, fy * v + h0 / 2) : h0;
      if (e.shiftKey && fx && fy) { const r = Math.max(nw / w0, nh / h0); nw = w0 * r; nh = h0 * r; }
      else if (e.shiftKey) { const r = fx ? nw / w0 : nh / h0; nw = w0 * r; nh = h0 * r; }
      l.sx = nw / l.w0; l.sy = nh / l.h0;
      const du = fx ? fx * (nw - w0) / 2 : 0, dv = fy ? fy * (nh - h0) / 2 : 0, a = s0.rot * Math.PI / 180;
      l.cx = s0.cx + du * Math.cos(a) - dv * Math.sin(a); l.cy = s0.cy + du * Math.sin(a) + dv * Math.cos(a);
    }
    inspector(); schedule();
  });
  ov.addEventListener('pointerup', () => { if (drag && drag.type !== 'pan') { if (drag.moved) changed(); else E.undo.pop(); } drag = null; });
  ov.addEventListener('wheel', (e) => {
    e.preventDefault();
    // zoom about the cursor
    const before = toCanvas(e.offsetX, e.offsetY);
    ctx.view.zoom *= Math.exp(-e.deltaY * 0.0015);
    const after = toCanvas(e.offsetX, e.offsetY), c = cnvInfo();
    ctx.view.cx += (before[0] - after[0]) / c.ppu; ctx.view.cy += (before[1] - after[1]) / c.ppu;
  }, { passive: false });
  ov.addEventListener('dragover', (e) => { e.preventDefault(); e.stopPropagation(); });
  ov.addEventListener('drop', (e) => {
    e.preventDefault(); e.stopPropagation();
    const files = [...e.dataTransfer.files].filter((f) => f.type.startsWith('image/'));
    if (files.length) { const [X, Y] = toCanvas(e.offsetX, e.offsetY); importNew(files, X, Y); }
  });
  addEventListener('keydown', (e) => {
    if (!E.on || e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
    if (e.code === 'Space') { space = true; e.preventDefault(); }
    const mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
    if (mod && k === 'z') { e.preventDefault(); e.stopImmediatePropagation(); (e.shiftKey ? doRedo : doUndo)(); return; }
    if (mod && k === 'y') { e.preventDefault(); doRedo(); return; }
    if (mod && k === 's') { e.preventDefault(); save(); return; }
    if (k === 'escape') { E.sel.clear(); buildList(); inspector(); }
    if (k === 'f') zoomTo(null);
    if (k === 'z' && !mod) zoomTo(E.sel);
    const arrows = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    if (arrows[e.key] && E.sel.size) {
      e.preventDefault(); snap();
      const m = e.shiftKey ? 10 : 1;
      for (const n of E.sel) { const l = get(n); l.cx += arrows[e.key][0] * m; l.cy += arrows[e.key][1] * m; }
      changed();
    }
  }, true);
  addEventListener('keyup', (e) => { if (e.code === 'Space') space = false; });
  function doUndo() { if (!E.undo.length) return; E.redo.push(stateOf()); applyState(E.undo.pop()); changed(); }
  function doRedo() { if (!E.redo.length) return; E.undo.push(stateOf()); applyState(E.redo.pop()); changed(); }
  function zoomTo(names) {
    if (!names || !names.size) return ctx.frame('full');
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (const n of names) { const l = get(n); const hw = Math.abs(W(l)) / 2 + 10, hh = Math.abs(H(l)) / 2 + 10; x0 = Math.min(x0, l.cx - hw); x1 = Math.max(x1, l.cx + hw); y0 = Math.min(y0, l.cy - hh); y1 = Math.max(y1, l.cy + hh); }
    const c = cnvInfo();
    ctx.view.cx = ((x0 + x1) / 2 - c.originX) / c.ppu; ctx.view.cy = ((y0 + y1) / 2 - c.originY) / c.ppu;
    const span = Math.max((x1 - x0) * ov.clientHeight / ov.clientWidth, y1 - y0) / c.ppu;
    ctx.view.zoom = 1 / (span * 1.5) * Math.min(1, ov.clientHeight / Math.min(ov.clientWidth, ov.clientHeight));
  }

  // ------------------------------------------------------------ inspector fields + buttons
  const onField = (id, fn) => $(id).addEventListener('change', () => { const l = E.sel.size === 1 && get([...E.sel][0]); if (!l) return; snap(); fn(l, +$(id).value); changed(); });
  onField('edX', (l, v) => (l.cx = v + W(l) / 2));
  onField('edY', (l, v) => (l.cy = v + H(l) / 2));
  onField('edW', (l, v) => (l.sx = Math.max(0.02, v / l.w0)));
  onField('edH', (l, v) => (l.sy = Math.max(0.02, v / l.h0)));
  onField('edS', (l, v) => { const k = Math.max(0.02, v / 100) / l.sx; l.sx *= k; l.sy *= k; });
  onField('edR', (l, v) => (l.rot = v));
  $('edAttach').innerHTML = B.ATTACH_OPTIONS.map((a) => `<option value="${a}">${ATTACH_LABEL[a]}</option>`).join('');
  $('edAttach').addEventListener('change', () => { if (!E.sel.size) return; snap(); for (const n of E.sel) get(n).attach = $('edAttach').value; changed(); });
  for (const id of ['edRX', 'edRY', 'edRS']) $(id).addEventListener('change', () => { snap(); E.R = { x: +$('edRX').value, y: +$('edRY').value, s: Math.max(0.01, +$('edRS').value) }; E.dirty = true; status('Edited'); });
  $('edUndo').onclick = doUndo; $('edRedo').onclick = doRedo; $('edSave').onclick = save;
  $('edFlip').onclick = () => { if (!E.sel.size) return; snap(); for (const n of E.sel) get(n).flip = !get(n).flip; changed(); };
  $('edReset').onclick = () => { if (!E.sel.size) return; snap(); for (const n of E.sel) { const l = get(n); Object.assign(l, { cx: l.x0 + l.w0 / 2, cy: l.y0 + l.h0 / 2, sx: 1, sy: 1, rot: 0, flip: false }); } changed(); };
  $('edMirror').onclick = () => {
    if (!E.sel.size) return; snap();
    for (const n of E.sel) { const l = get(n), o = get(MIRROR_PAIR(n) || ''); if (!o) continue; o.cy = l.cy; o.cx = 2 * E.A.FCX - l.cx; o.rot = -l.rot; o.sx = W(l) / o.w0; o.sy = H(l) / o.h0; }
    changed();
  };
  const reorder = (d) => {
    if (!E.sel.size) return; snap();
    const idx = E.L.map((l, i) => (E.sel.has(l.name) ? i : -1)).filter((i) => i >= 0);
    const L = E.L;
    if (d > 0) for (const i of idx.reverse()) { if (i < L.length - 1 && !E.sel.has(L[i + 1].name)) [L[i], L[i + 1]] = [L[i + 1], L[i]]; }
    else for (const i of idx) { if (i > 0 && !E.sel.has(L[i - 1].name)) [L[i], L[i - 1]] = [L[i - 1], L[i]]; }
    changed();
  };
  $('edUp').onclick = () => reorder(1); $('edDown').onclick = () => reorder(-1);
  $('edZoom').onclick = () => zoomTo(E.sel);

  // ------------------------------------------------------------ import
  const readFile = (f) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(f); });
  async function toPngDataUrl(f) {      // any image -> PNG data URL
    const url = await readFile(f);
    if (f.type === 'image/png') return url;
    const im = new Image(); im.src = url; await im.decode();
    const c = document.createElement('canvas'); c.width = im.width; c.height = im.height; c.getContext('2d').drawImage(im, 0, 0);
    return c.toDataURL('image/png');
  }
  async function api(path, body) {
    const r = await fetch(path, { method: 'POST', body: JSON.stringify(body) });
    const j = await r.json(); if (!j.ok) throw new Error(j.error); return j;
  }
  function attachAt(X, Y) {
    const f = get('face');
    if (f && Y < f.cy + H(f) / 2) return 'head';
    if (Y > E.A.HIP_Y + 300) return 'hips';
    return 'body';
  }
  async function importNew(files, X, Y) {
    if (X === undefined) [X, Y] = toCanvas(ov.clientWidth / 2, ov.clientHeight / 2);
    const added = [];
    for (const f of files) {
      try {
        const data = await toPngDataUrl(f);
        const att = attachAt(X, Y);
        let name = 'x_' + (f.name.replace(/\.[^.]+$/, '').replace(/[^A-Za-z0-9_]+/g, '_') || 'part');
        if (E.server) name = (await api('api/upload', { kind: 'layer', name: f.name, data, x: X, y: Y, attach: att })).name;
        else { let n = name, i = 2; while (get(n)) n = name + '_' + i++; name = n; }
        const l = { name, group: 'extra', w0: 1, h0: 1, x0: X, y0: Y, cx: X, cy: Y, sx: 1, sy: 1, rot: 0, flip: false, vis: true, attach: att };
        await loadImg(l, E.server ? undefined : data);
        l.x0 = X - l.w0 / 2; l.y0 = Y - l.h0 / 2;
        const at = E.sel.size ? Math.max(...[...E.sel].map((n) => E.L.indexOf(get(n)))) + 1 : E.L.length;
        snap(); E.L.splice(at, 0, l); added.push(name); X += 40; Y += 40;
      } catch (err) { alert('Import failed: ' + err.message); }
    }
    if (added.length) { E.sel = new Set(added); changed(); if (E.server) save(); status('Added ' + added.join(', ') + ', attached to ' + get(added[0]).attach); }
  }
  async function replaceImg(l, file, kind) {
    try {
      const dw = W(l), dh = H(l);
      if (E.server) {
        const body = { kind, name: l.name }; if (file) body.data = await toPngDataUrl(file);
        await api('api/upload', body);
        await loadImg(l);
      } else {
        if (kind === 'restore') throw new Error('needs the DummyTuber server');
        await loadImg(l, await toPngDataUrl(file));
      }
      snap(); l.sx = dw / l.w0; l.sy = dh / l.h0; changed(); if (E.server) save();
    } catch (err) { alert((kind === 'restore' ? 'Restore' : 'Replace') + ' failed: ' + err.message); }
  }
  $('edImport').onclick = () => $('edFileNew').click();
  $('edFileNew').onchange = (e) => { importNew([...e.target.files]); e.target.value = ''; };
  $('edReplace').onclick = () => { if (E.sel.size !== 1) { alert('Select one part first.'); return; } $('edFileRep').click(); };
  $('edFileRep').onchange = (e) => { const f = e.target.files[0]; if (f) replaceImg(get([...E.sel][0]), f, 'replace'); e.target.value = ''; };
  $('edRestore').onclick = () => { if (E.sel.size === 1) replaceImg(get([...E.sel][0]), null, 'restore'); };
  $('edDelete').onclick = async () => {
    const l = E.sel.size === 1 && get([...E.sel][0]); if (!l || !l.name.startsWith('x_') || !confirm('Delete ' + l.name + '?')) return;
    try { if (E.server) await api('api/remove', { name: l.name }); snap(); E.L.splice(E.L.indexOf(l), 1); E.sel.clear(); changed(); if (E.server) save(); } catch (err) { alert(err.message); }
  };
  $('edRefLoad').onclick = () => $('edFileRef').click();
  $('edFileRef').onchange = async (e) => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    try {
      const data = await toPngDataUrl(f);
      if (E.server) { const j = await api('api/upload', { kind: 'reference', data }); loadRef(j.url, true); } else loadRef(data, true);
      E.dirty = true; status('Reference loaded');
    } catch (err) { alert('Could not load the reference: ' + err.message); }
  };
  $('edRefDefault').onclick = () => { E.R = { x: 160, y: 160, s: 2 }; loadRef('rig_project/reference.png', false); E.dirty = true; };

  // ------------------------------------------------------------ export (all in the browser)
  async function encodePng(rgba, w, h) {
    const raw = new Uint8Array((w * 4 + 1) * h);
    for (let y = 0; y < h; y++) { raw[y * (w * 4 + 1)] = 0; raw.set(rgba.subarray(y * w * 4, (y + 1) * w * 4), y * (w * 4 + 1) + 1); }
    const z = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());
    const crcT = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
    const crc = (b) => { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = crcT[(c ^ b[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
    const chunk = (type, data) => {
      const out = new Uint8Array(12 + data.length), dv = new DataView(out.buffer);
      dv.setUint32(0, data.length); for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
      out.set(data, 8); dv.setUint32(8 + data.length, crc(out.subarray(4, 8 + data.length))); return out;
    };
    const ihdr = new Uint8Array(13), dv = new DataView(ihdr.buffer);
    dv.setUint32(0, w); dv.setUint32(4, h); ihdr[8] = 8; ihdr[9] = 6;
    const parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', z), chunk('IEND', new Uint8Array(0))];
    const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0)); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; }
    return out;
  }
  function bleedPage(px, w, h) {
    // spread edge colours into transparent texels so the outlines don't pick up dark fringes when filtered
    const a = new Float32Array(w * h), r = new Float32Array(w * h), g = new Float32Array(w * h), b = new Float32Array(w * h);
    for (let i = 0; i < w * h; i++) { const al = px[4 * i + 3] / 255; a[i] = al; r[i] = px[4 * i] * al; g[i] = px[4 * i + 1] * al; b[i] = px[4 * i + 2] * al; }
    const box = (src, rad) => {        // separable box blur
      const t = new Float32Array(w * h), o = new Float32Array(w * h);
      for (let y = 0; y < h; y++) { let s = 0; const row = y * w; for (let x = -rad; x < w; x++) { if (x + rad < w) s += src[row + x + rad]; if (x - rad - 1 >= 0) s -= src[row + x - rad - 1]; if (x >= 0) t[row + x] = s / (2 * rad + 1); } }
      for (let x = 0; x < w; x++) { let s = 0; for (let y = -rad; y < h; y++) { if (y + rad < h) s += t[(y + rad) * w + x]; if (y - rad - 1 >= 0) s -= t[(y - rad - 1) * w + x]; if (y >= 0) o[y * w + x] = s / (2 * rad + 1); } }
      return o;
    };
    const filled = new Uint8Array(w * h); for (let i = 0; i < w * h; i++) filled[i] = a[i] > 0.99 ? 1 : 0;
    for (const rad of [2, 4, 8]) {
      const ab = box(a, rad), rb = box(r, rad), gb = box(g, rad), bb = box(b, rad);
      for (let i = 0; i < w * h; i++) {
        if (filled[i] || ab[i] < 1e-3) continue;
        const al = a[i];
        px[4 * i] = px[4 * i] * al + rb[i] / ab[i] * (1 - al);
        px[4 * i + 1] = px[4 * i + 1] * al + gb[i] / ab[i] * (1 - al);
        px[4 * i + 2] = px[4 * i + 2] * al + bb[i] / ab[i] * (1 - al);
        filled[i] = 1;
      }
    }
  }
  async function exportModel(install) {
    const btn = install ? $('edInstall') : $('edExport');
    const label = btn.textContent; btn.disabled = true;
    try {
      const ATLAS = 4096, gap = 8;
      btn.textContent = 'Packing textures...'; await new Promise((r) => setTimeout(r, 20));
      // shelf packing, tallest first (as the Python builder)
      const order = [...E.L].sort((a, b) => b.h0 - a.h0);
      const pages = [[]], place = {};
      let x = 0, y = 0, shelf = 0;
      for (const l of order) {
        if (l.w0 > ATLAS || l.h0 > ATLAS) throw new Error(l.name + ' is larger than 4096 px');
        if (x + l.w0 > ATLAS) { x = 0; y += shelf + gap; shelf = 0; }
        if (y + l.h0 > ATLAS) { pages.push([]); x = y = shelf = 0; }
        place[l.name] = [pages.length - 1, x, y, ATLAS, ATLAS]; pages[pages.length - 1].push(l);
        x += l.w0 + gap; shelf = Math.max(shelf, l.h0);
      }
      const files = [];
      const name = B.NAME;
      const texNames = [];
      for (let p = 0; p < pages.length; p++) {
        btn.textContent = `Texture ${p + 1} of ${pages.length}...`; await new Promise((r) => setTimeout(r, 20));
        const c = document.createElement('canvas'); c.width = c.height = ATLAS;
        const g = c.getContext('2d', { willReadFrequently: true });
        for (const l of pages[p]) g.drawImage(l.img, place[l.name][1], place[l.name][2]);
        const id = g.getImageData(0, 0, ATLAS, ATLAS);
        bleedPage(id.data, ATLAS, ATLAS);
        const png = await encodePng(id.data, ATLAS, ATLAS);
        const tn = `${name}.4096/texture_${String(p).padStart(2, '0')}.png`;
        texNames.push(tn); files.push([`${name}/${tn}`, png]);
      }
      btn.textContent = 'Writing the rig...'; await new Promise((r) => setTimeout(r, 20));
      const res = B.build(project(), { texture: (n) => place[n] });
      const enc = new TextEncoder(), js = (o) => enc.encode(JSON.stringify(o, null, '\t'));
      files.push([`${name}/${name}.moc3`, B.writeMoc3(res.moc, ctx.SCHEMA)]);
      files.push([`${name}/${name}.model3.json`, js(B.model3Json(texNames))]);
      files.push([`${name}/${name}.cdi3.json`, js(res.cdi)]);
      files.push([`${name}/${name}.physics3.json`, js(res.physics)]);
      for (const [n, e] of Object.entries(res.expressions)) files.push([`${name}/expressions/${n}.exp3.json`, js(e)]);
      const blob = B.zip(files);
      if (install) {
        btn.textContent = 'Installing...';
        const r = await fetch('api/install', { method: 'POST', body: blob });
        const j = await r.json(); if (!j.ok) throw new Error(j.error);
        ctx.onInstalled(j.model);
        if (E.server) await save();
        status('Installed: DummyTuber now opens this model, and exports/' + name + '.zip is ready for VTube Studio');
        $('edOut').innerHTML = `Installed in models/${name}. <a href="exports/${name}.zip" download>Download the VTube Studio zip</a>`;
      } else {
        const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name + '.zip'; a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 60000);
        status('Exported ' + name + '.zip (unzip it into VTube Studio\'s Live2DModels folder)');
      }
    } catch (err) { console.error(err); alert('Export failed: ' + err.message); status('Export failed'); }
    btn.disabled = false; btn.textContent = label;
  }
  $('edExport').onclick = () => exportModel(false);
  $('edInstall').onclick = () => exportModel(true);

  // ------------------------------------------------------------ enter / leave edit mode
  async function enter() {
    if (!E.P) {
      try { await loadProject(); } catch (err) { alert('Could not load the rig project: ' + err.message); return; }
    }
    E.on = true; document.body.classList.add('editing');
    $('edToggle').textContent = 'Leave edit mode'; $('edToggle').classList.add('on');
    buildList(); inspector(); refFields();
    rebuild();
    ctx.frame('full');
    status(E.server ? 'Editing the live model' : 'Editing (browser only)');
    ctx.status('Rig editor: changes apply to the live model as you make them.');
  }
  function leave() {
    if (E.dirty && !confirm('Leave edit mode? Unsaved edits stay on the model until you reload, but are not saved.')) return;
    E.on = false; document.body.classList.remove('editing');
    $('edToggle').textContent = 'Edit rig'; $('edToggle').classList.remove('on');
  }
  $('edToggle').onclick = () => (E.on ? leave() : enter());
  addEventListener('beforeunload', (e) => { if (E.dirty) { e.preventDefault(); e.returnValue = ''; } });
  E.enter = enter;
  ['edRefOn', 'edRefTop', 'edRefOp', 'edPivots', 'edOutlines', 'edHidden'].forEach((id) => $(id).addEventListener('input', draw));
  requestAnimationFrame(tick);
  return E;
}
