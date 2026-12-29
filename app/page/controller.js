// the controller the avatar holds. It moves with the real one, as
// DummyController reports it. Its buttons face the avatar, so we see its back, and left and right are swapped: the left stick is on the
// right of the picture, and pushing it left moves the controller to the right. A 2D model whose forearms are parts of their own bends them to reach it.
import { drawHeldPad, handsFor, padFor, PADS, tinted, lightUp, CUFF_AT, CUFF_SLOPE } from '../held_pad.js';
import { $, clamp } from './page.js';
import { canvas, bare, seen, avatarBounds, whileBare } from './draw.js';
import { model } from './models.js';

export const heldPad = (() => {
  const c = $('#pad'), g = c.getContext('2d');
  const REST = { lx: 0, ly: 0, rx: 0, ry: 0, l2: 0, r2: 0, buttons: [] };
  let on = false, input = REST, mine = 'ps4', arms = null, loose = null, bob = 0, wrists = null, chosen = { hands: 'auto', pad: 'auto', skin: '#f1c7a5', size: 100 }, look = chosen, over = {}, weight = null, sways = true, at = null;
  const press = { l1: 0, r1: 0, l2: 0, r2: 0 }, FRAME = 0.045, waited = {}, lean = { lx: 0, ly: 0, rx: 0, ry: 0 };       // where the sticks push the controller
  const ease01 = (v) => { v = clamp(v, 0, 1); return v * v * (3 - 2 * v); };
  const ease = (from, to, dt, rate = 18) => from + (to - from) * (1 - Math.exp(-rate * dt));

  // The model's own forearms: { meshes: [left, right], hands: Set of meshes to hide, upper: the arms above them },
  // or false when it has none
  function ownArms() {
    if (!model || model.is3D) return false;
    if (arms && arms.model === model) return arms.found;
    const ids = model.m['artMeshes.ids'] || [], at = (n) => ids.indexOf(n), L = at('forearm_L'), R = at('forearm_R');
    arms = { model, found: L >= 0 && R >= 0 && { meshes: [L, R], bones: new Map(), hands: new Set([at('hand_L'), at('hand_R')].filter((i) => i >= 0)), upper: [at('arm_L'), at('arm_R')] } };
    return arms.found;
  }
  // How the model holds a forearm right now. Its picture never changes shape, so that says where the elbow is, however the arm swings.
  function fit(uv, p) {          // the turn, stretch and place that lead from uv to p
    const n = uv.length / 2; let mu = 0, mv = 0, mx = 0, my = 0;
    for (let k = 0; k < uv.length; k += 2) { mu += uv[k] / n; mv += uv[k + 1] / n; mx += p[k] / n; my += p[k + 1] / n; }
    let uu = 0, vv = 0, uw = 0, xu = 0, xv = 0, yu = 0, yv = 0;
    for (let k = 0; k < uv.length; k += 2) { const u = uv[k] - mu, v = uv[k + 1] - mv, x = p[k] - mx, y = p[k + 1] - my; uu += u * u; vv += v * v; uw += u * v; xu += x * u; xv += x * v; yu += y * u; yv += y * v; }
    const D = uu * vv - uw * uw || 1e-12, a = (xu * vv - xv * uw) / D, b = (xv * uu - xu * uw) / D, c = (yu * vv - yv * uw) / D, d = (yv * uu - yu * uw) / D;
    return ([u, v]) => [a * (u - mu) + b * (v - mv) + mx, c * (u - mu) + d * (v - mv) + my];
  }
  function restOf(mesh) {        // { rest: its points hanging down, box: around them }
    const { bones } = ownArms();
    if (!bones.has(mesh)) {
      const m = model.m, from = m['artMeshes.uvSourcesBeginIndices'][mesh], uv = m['uvs.xys'].slice(from, from + model.meshPts[mesh].length), to = fit(uv, model.meshPts[mesh]);
      const o = to([0, 0]), axis = (q) => { const t = to(q), d = [t[0] - o[0], t[1] - o[1]], l = Math.hypot(...d); return Math.abs(d[0]) > Math.abs(d[1]) ? [Math.sign(d[0]) * l, 0] : [0, Math.sign(d[1]) * l]; };      // however the arm swings at this moment
      const U = axis([1, 0]), V = axis([0, 1]), rest = new Float32Array(uv.length), box = [1e9, 1e9, -1e9, -1e9];
      for (let k = 0; k < uv.length; k += 2) { rest[k] = U[0] * uv[k] + V[0] * uv[k + 1]; rest[k + 1] = U[1] * uv[k] + V[1] * uv[k + 1]; box[0] = Math.min(box[0], rest[k]); box[1] = Math.min(box[1], rest[k + 1]); box[2] = Math.max(box[2], rest[k]); box[3] = Math.max(box[3], rest[k + 1]); }
      const made = { rest, box }; if (!(box[3] - box[1] > 1e-6)) return made;      // the model has no pose yet
      bones.set(mesh, made);
    }
    return bones.get(mesh);
  }
  function bone(mesh) {          // and elbow and wrist in them, and now: from there to where it is
    const b = restOf(mesh);
    if (!b.elbow) {
      const { rest, box: [, top, , low] } = b;
      const long = low - top, middle = (a, b) => { let x0 = 1e9, x1 = -1e9; for (let k = 0; k < rest.length; k += 2) if (rest[k + 1] >= a && rest[k + 1] <= b) { x0 = Math.min(x0, rest[k]); x1 = Math.max(x1, rest[k]); } return (x0 + x1) / 2; };
      Object.assign(b, { elbow: [middle(top, top + long * 0.2), top + long * 0.135], wrist: [middle(low - long * 0.08, low), low] });
    }
    return { ...b, now: fit(b.rest, model.meshPts[mesh]) };
  }
  // CrashDummyVillain's elbow is painted on the upper arm as well as on the forearm. While the forearm is bent only its own shows. This goes
  // around the upper arm's, in pixels of that 600 x 1341 picture (the left arm's), along the lower edge of the sleeve.
  const JOINT = [[-20, 1400], [-20, 1168], [240, 1168], [271, 1160], [277, 1088], [300, 1080], [330, 1071], [380, 1065], [412, 1067], [440, 1083], [470, 1116], [500, 1130], [528, 1126], [552, 1100], [566, 1076], [620, 1076], [620, 1400]];
  const hasJoint = (mesh) => { if (mesh < 0) return false; const [x0, y0, x1, y1] = restOf(mesh).box; return Math.abs((y1 - y0) / (x1 - x0) / (1341 / 600) - 1) < 0.04; };
  function cut(mesh) {           // the outline of what to leave out of a mesh now, or null
    if (!on || bare || !wrists || wrists.model !== model || !ownArms() || !ownArms().upper.includes(mesh) || !hasJoint(mesh)) return null;
    const { rest, box: [x0, y0, x1, y1] } = restOf(mesh), now = fit(rest, model.meshPts[mesh]), right = mesh === ownArms().upper[1];
    return new Float32Array(JOINT.flatMap(([x, y]) => now([x0 + (right ? 600 - x : x) / 600 * (x1 - x0), y0 + y / 1341 * (y1 - y0)])));
  }
  const scaleOf = () => Math.min(canvas.clientWidth, canvas.clientHeight) * seen().zoom;
  const toPixels = ([x, y]) => [canvas.clientWidth / 2 + (x - seen().cx) * scaleOf(), canvas.clientHeight / 2 + (y - seen().cy) * scaleOf()];
  const fromPixels = ([x, y]) => [(x - canvas.clientWidth / 2) / scaleOf() + seen().cx, (y - canvas.clientHeight / 2) / scaleOf() + seen().cy];
  // Arms that hold something are tense, so they hardly sway. They also swing out at the shoulder, which leaves room for the
  // whole length of the forearms
  const OUT = 7; let held = 0;
  function pose(dt, tracked) {   // tracked: a camera or suit moves the arms. Yours aren't where his are, so they don't count while he holds something
    const own = ownArms(); held = ease(held, on && own ? 1 : 0, dt, 8); if (!own || held < 0.001) return;
    const out = own.upper.every((mesh) => mesh >= 0) ? OUT : 0;
    for (const id of ['ParamArmLA', 'ParamArmRA', 'ParamArmLB', 'ParamArmRB']) if (id in model.index) model.set(id, model.get(id) * (1 - (tracked ? 1 : 0.8) * held) + (id.endsWith('A') ? out * held : 0));
  }
  const SEAT = [0.06, 0.03];     // how far the bent forearm moves in and up, so its elbow sits under the upper arm
  function bend(mesh) {          // the forearm's points, turned at the elbow so that it ends at the controller
    if (!on || bare || !wrists || wrists.model !== model || !ownArms() || !ownArms().meshes.includes(mesh)) return null;
    const { rest, elbow, wrist, now } = bone(mesh), left = toPixels(now(elbow))[0] < wrists.middle, tall = wrist[1] - elbow[1];
    const e = now([elbow[0] + (left ? 1 : -1) * tall * SEAT[0], elbow[1] - tall * SEAT[1]]), to = fromPixels(left ? wrists.left : wrists.right);
    const rx = wrist[0] - elbow[0], ry = wrist[1] - elbow[1], long = Math.hypot(rx, ry), want = Math.hypot(to[0] - e[0], to[1] - e[1]), end = now(wrist), size = Math.hypot(end[0] - e[0], end[1] - e[1]) / long;
    const ux = rx / long, uy = ry / long, tx = (to[0] - e[0]) / want, ty = (to[1] - e[1]) / want, short = want / long, thin = 0.92 * size, way = left ? 1 : -1, slope = wrists.tilt + CUFF_SLOPE * way, hx = Math.cos(slope) * way, hy = Math.sin(slope) * way;
    const out = new Float32Array(rest.length);
    for (let k = 0; k < rest.length; k += 2) {
      const dx = rest[k] - elbow[0], dy = rest[k + 1] - elbow[1], a = dx * ux + dy * uy, far = a / long;
      const b = (dy * ux - dx * uy) * thin, joint = size * 0.85, knee = 0.19;      // the elbow keeps its shape, and what's in front of it makes up the length
      const along = far < knee ? a * joint : knee * long * joint + (far - knee) / (1 - knee) * (want - knee * long * joint);
      // the cuff points straight into the hand, and the arm curves from one to the other
      const c = (wrist[1] - rest[k + 1]) * short, d = (wrist[0] - rest[k]) * thin * 0.84, w = ease01((far - 0.15) / 0.8);
      out[k] = (e[0] + tx * along - ty * b) * (1 - w) + (to[0] - hx * c - hy * d) * w; out[k + 1] = (e[1] + ty * along + tx * b) * (1 - w) + (to[1] - hy * c + hx * d) * w;
    }
    return out;
  }
  function place(w, h) {         // { x, y, k: size, elbows: [left, right] }
    const own = ownArms();
    if (own) {
      let [a, b] = own.meshes.map((m) => { const k = bone(m); return toPixels(k.now(k.elbow)); }); if (a[0] > b[0]) [a, b] = [b, a];
      const d = b[0] - a[0], long = own.meshes.reduce((sum, m) => { const k = bone(m), [e, f] = [k.now(k.elbow), k.now(k.wrist)]; return sum + Math.hypot(f[0] - e[0], f[1] - e[1]) / 2; }, 0) * scaleOf();
      return { x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2, k: long / 358, turn: Math.atan2(b[1] - a[1], d) * 0.8, elbows: [a, b], own: true };
    }
    if (!loose || loose.model !== model || performance.now() - loose.when > 2000) {      // reading the picture back is slow
      const src = model.is3D ? model.canvas : canvas, b = src.width && whileBare(avatarBounds);
      const to = b ? { x: b.headX / src.width, y: Math.min(0.86, (b.y + b.w * 0.8) / src.height), d: Math.min(0.6 * src.height, b.w * 0.8) / src.height } : { x: 0.5, y: 0.8, d: 0.4 };
      loose = { ...to, model, when: performance.now(), now: loose && loose.model === model ? loose.now : { ...to } };
    }
    const n = loose.now; for (const k of ['x', 'y', 'd']) n[k] = ease(n[k], loose[k], 1 / 60, 4);
    const x = n.x * w, y = n.y * h, d = n.d * h;
    return { x, y, k: d * 0.33 / 200, turn: 0, elbows: [[x - d * 0.46, y + d * 0.42], [x + d * 0.46, y + d * 0.42]], own: false };
  }
  // The hands weigh something: they come along a touch late
  function swing(p, dt) {
    const [x, y] = fromPixels([p.x, p.y]), goal = { x, y, turn: p.turn }, most = { x: 0.035, y: 0.035, turn: 0.04 }, unit = p.k / scaleOf() * 740;      // unit: from elbow to elbow
    if (!weight || weight.model !== model || !sways) weight = { model, x: [x, 0], y: [y, 0], turn: [p.turn, 0] };
    for (const k in goal) {
      const v = weight[k], room = most[k] * (k === 'turn' ? 1 : unit), n = Math.ceil(dt / 0.008) || 1;
      for (let i = 0; i < n; i++) { v[1] += ((goal[k] - v[0]) * 700 - v[1] * 46) * dt / n; v[0] += v[1] * dt / n; }
      const kept = clamp(v[0], goal[k] - room, goal[k] + room); if (kept !== v[0]) { v[0] = kept; v[1] = 0; }
    }
    [p.x, p.y] = toPixels([weight.x[0], weight.y[0]]); p.turn = weight.turn[0];
  }
  // Drawing the hands takes a while, so the finished picture is kept and only drawn again when an input or the arms changed.
  // It's made for a slightly larger size, in steps, so breathing doesn't need a new one.
  const kept = document.createElement('canvas'), kg = kept.getContext('2d'); let keptKey = '';
  function picture(p, kind, elbows, scale, art, padName, pad) {
    const step = (v, n) => Math.round(v * n) / n, s = { buttons: input.buttons }, size = Math.ceil(scale * 8) / 8;
    for (const k of ['lx', 'ly', 'rx', 'ry']) s[k] = step(input[k], 12);
    for (const n of [-1, 1]) if (elbows.own) elbows[n] = [n * 370, 104]; else elbows[n] = elbows[n].map((v) => step(v, 0.2));
    const left = elbows.own ? -245 : Math.min(-245, elbows[-1][0] - 60), right = elbows.own ? 245 : Math.max(245, elbows[1][0] + 60), top = -105, low = elbows.own ? 120 : Math.max(120, elbows[-1][1] + 60, elbows[1][1] + 60);
    const thumbs = [press.thumb1, press['thumb-1']].map((t) => t && t.map((v) => step(v, 2)));
    const key = JSON.stringify([kind, padName, input.lightbar, look.skin, size, s, elbows, press.l1, press.r1, press.l2, press.r2, thumbs]);
    if (key !== keptKey) {
      keptKey = key; kept.width = Math.ceil((right - left) * size); kept.height = Math.ceil((low - top) * size);
      kg.setTransform(size, 0, 0, size, -left * size, -top * size); drawHeldPad(kg, s, press, art, elbows, pad);
    }
    g.drawImage(kept, left, top, kept.width / size, kept.height / size);
  }
  // Works out where everything is. The forearms are part of the model, so this comes before it's drawn, and draw() after
  function step(dt) {
    at = null;
    if (!on || !model || document.body.classList.contains('editing')) { wrists = null; if (c.style.display !== 'none') c.style.display = 'none'; return; }
    c.style.display = 'block';
    const w = c.clientWidth, h = c.clientHeight, dpr = Math.min(window.devicePixelRatio || 1, 2), s = input;
    if (!w || !h) return;
    const p = place(w, h); if (p.own && p.k > 0.01) swing(p, dt); p.k *= look.size / 100;
    if (!(p.k > 0.01)) { wrists = null; return; }      // the model isn't laid out yet
    for (const b in press) {     // 0 idle, 1 pressing, 2 holding: one frame at a time, there and back
      if (b.length > 2) continue;                      // the thumbs glide
      const to = b[1] === '1' ? (s.buttons.includes(b) ? 2 : 0) : s[b] > 0.6 ? 2 : s[b] > 0.08 ? 1 : 0;
      waited[b] = (waited[b] || 0) + dt;
      if (to !== press[b] && waited[b] >= FRAME) { press[b] += Math.sign(to - press[b]); waited[b] = 0; }
    }
    press.fast = 1 - Math.exp(-28 * dt);
    bob = ease(bob, (s.l2 + s.r2) * 1.5 + s.buttons.length * 1.2, dt);
    for (const k in lean) lean[k] = ease(lean[k], k[1] === 'x' ? -s[k] : s[k], dt, 14);
    const tilt = p.turn + lean.lx * 0.03 + lean.rx * 0.07, x = p.x + (lean.lx * 7 + lean.rx * 2) * p.k, y = p.y + (bob - lean.ly * 5 - lean.ry * 3) * p.k, co = Math.cos(tilt), si = Math.sin(tilt);
    const world = (lx, ly) => [x + (lx * co - ly * si) * p.k, y + (lx * si + ly * co) * p.k];
    const kind = look.hands === 'auto' ? (p.own ? 'robot' : 'human') : look.hands, art = handsFor(kind);
    if (input.model) mine = ({ xbox: 'xbox', switch_pro: 'switch' })[input.model] || (input.model.startsWith('dualsense') ? 'ps5' : 'ps4');
    const padName = PADS[look.pad] ? look.pad : mine, pad = padFor(padName);
    wrists = p.own ? { model, middle: p.x, tilt, left: world(-CUFF_AT[0], CUFF_AT[1]), right: world(...CUFF_AT) } : null;
    at = { p, x, y, tilt, co, si, w, h, dpr, kind, art, padName, pad };
  }
  function draw() {
    if (!at) return;
    const { p, x, y, tilt, co, si, w, h, dpr, kind, art, padName, pad } = at;
    if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h);
    if (!art || !pad) return;                // the pictures are still loading
    g.save(); g.translate(x, y); g.rotate(tilt); g.scale(p.k, p.k);
    const local = ([ex, ey]) => { const dx = (ex - x) / p.k, dy = (ey - y) / p.k; return [dx * co + dy * si, dy * co - dx * si]; };
    if (!p.own) p.elbows = [[x - 480 * p.k, y + 190 * p.k], [x + 480 * p.k, y + 190 * p.k]];
    if (press.kind !== kind) { delete press.thumb1; delete press['thumb-1']; press.kind = kind; }      // each kind keeps its thumbs its own way
    if (kind === 'human') tinted(art, /^#[0-9a-f]{6}$/i.test(look.skin) ? look.skin : '#f1c7a5');
    lightUp(pad, padName, input.lightbar);
    picture(p, kind, { own: p.own, [-1]: local(p.elbows[0]), 1: local(p.elbows[1]) }, p.k * dpr, art, padName, pad);
    g.restore();
  }
  return { step, draw, pose, bend, cut, isOn: () => on, state: () => ({ on, input, look, sways }), sway(v) { sways = !!v; }, dress(l) { chosen = { ...chosen, ...l }; look = { ...chosen, ...over }; },
    wear(l) { over = l; look = { ...chosen, ...over }; },                // for a while, on top of what was chosen
    show(v) { on = !!v; if (!on) wrists = null; }, move(s) { input = s ? { ...REST, ...s } : REST; },
    hides: (mesh) => !!wrists && !bare && wrists.model === model && ownArms().hands.has(mesh),
    inFront: (mesh) => !!wrists && !bare && wrists.model === model && ownArms().meshes.includes(mesh) };
})();
