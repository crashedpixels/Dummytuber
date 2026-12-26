// =====================================================================================
//  Rig builder (JavaScript port of build_model.py): turns the project's layers, their
//  placement and the pivots into a Live2D model in memory, the same structure the moc3
//  reader produces, so DummyTuber can show edits live. Also writes .moc3 / json files.
// =====================================================================================

export const NAME = 'CrashDummyVillain';

export const PARAMS = [
  ['ParamAngleX', -30, 0, 30, 'Angle X'], ['ParamAngleY', -30, 0, 30, 'Angle Y'], ['ParamAngleZ', -30, 0, 30, 'Angle Z'],
  ['ParamEyeLOpen', 0, 1, 1, 'Eye L Open'], ['ParamEyeROpen', 0, 1, 1, 'Eye R Open'],
  ['ParamEyeBallX', -1, 0, 1, 'Eyeball X'], ['ParamEyeBallY', -1, 0, 1, 'Eyeball Y'],
  ['ParamBrowLY', -1, 0, 1, 'Brow L Y'], ['ParamBrowRY', -1, 0, 1, 'Brow R Y'],
  ['ParamMouthForm', -1, 0, 1, 'Mouth Form'], ['ParamMouthOpenY', 0, 0, 1, 'Mouth Open'],
  ['ParamBodyAngleX', -10, 0, 10, 'Body Angle X'], ['ParamBodyAngleY', -10, 0, 10, 'Body Angle Y'],
  ['ParamBodyAngleZ', -10, 0, 10, 'Body Angle Z'], ['ParamBreath', 0, 0, 1, 'Breath'],
  ['ParamArmLA', -10, 0, 10, 'Arm L Swing (+ = out)'], ['ParamArmRA', -10, 0, 10, 'Arm R Swing (+ = out)'],
  ['ParamArmLB', -10, 0, 10, 'Forearm L Swing'], ['ParamArmRB', -10, 0, 10, 'Forearm R Swing'],
  ['ParamExpAngry', 0, 0, 1, 'Angry (tight lips)'],
  ['ParamExpShock', 0, 0, 1, 'Shocked (wide eyes, small irises)'],
];
const KEYS = {};
for (const p of PARAMS) KEYS[p[0]] = (p[1] < p[2] && p[2] < p[3]) ? [p[1], p[2], p[3]] : [p[1], p[3]];
KEYS.ParamEyeLOpen = KEYS.ParamEyeROpen = [0, 0.4, 1];
KEYS.ParamMouthOpenY = [0, 0.3, 1];
for (const p of ['ParamArmLA', 'ParamArmRA', 'ParamArmLB', 'ParamArmRB']) KEYS[p] = [-10, -5, 0, 5, 10];   // finer keys keep big swings rigid
KEYS.ParamAngleX = KEYS.ParamAngleY = [-30, -12, -6, 0, 6, 12, 30];      // and make the head's turn round
const ARM_DEG = 3.0, FARM_DEG = 4.0;   // degrees per unit: +/-30 at the shoulder, +/-40 at the elbow (body tracking)
const PIDX = Object.fromEntries(PARAMS.map((p, i) => [p[0], i]));

export const ATTACH_OPTIONS = ['head', 'skull', 'turn', 'face', 'neck', 'body', 'arm_R', 'forearm_R', 'arm_L', 'forearm_L', 'hips', 'legs'];
const ATTACH_TO = { legs: null, hips: 'Warp_Hips', body: 'Warp_Body', neck: 'Warp_Neck', head: 'Warp_Head', skull: 'Warp_Skull', turn: 'Warp_HeadRot', face: 'Warp_Face',
  arm_R: 'Warp_ArmR', arm_L: 'Warp_ArmL', forearm_R: 'Warp_ForearmR', forearm_L: 'Warp_ForearmL' };
const LEGS0 = new Set(['shin_R', 'shin_L', 'shoe_R', 'shoe_L', 'knee_R', 'knee_L']);
const HIPS0 = new Set(['pelvis', 'thigh_R', 'thigh_L']);
export function defaultAttach(name, group) {
  if (LEGS0.has(name)) return 'legs';
  if (HIPS0.has(name)) return 'hips';
  if (name === 'neck' || name === 'neck_shadow') return 'neck';
  if (/^(arm|shoulder)_/.test(name)) return 'arm_' + name.slice(-1);
  if (/^(forearm|hand)_/.test(name)) return 'forearm_' + name.slice(-1);
  if (group === 'body' || group === 'extra') return 'body';
  if (name === 'skull_back') return 'skull';
  if (/^(side|earbase|earcap)_[LR]$/.test(name) || name === 'chin_under') return 'turn';      // each finds its own way around the head
  if (name === 'face' || name === 'ear_L' || name === 'ear_R' || group === 'head') return 'head';
  return 'face';
}

export const EXPRESSIONS = {
  Angry: [['ParamExpAngry', 1, 'Overwrite'], ['ParamBrowLY', -1, 'Overwrite'], ['ParamBrowRY', -1, 'Overwrite'],
    ['ParamEyeLOpen', 0.8, 'Multiply'], ['ParamEyeROpen', 0.8, 'Multiply'], ['ParamMouthForm', -0.6, 'Overwrite']],
  Shocked: [['ParamExpShock', 1, 'Overwrite'], ['ParamBrowLY', 1, 'Overwrite'], ['ParamBrowRY', 1, 'Overwrite'], ['ParamMouthOpenY', 0.5, 'Add']],
  SmugWink: [['ParamEyeLOpen', 0, 'Multiply'], ['ParamMouthForm', 1, 'Overwrite'], ['ParamBrowRY', 0.6, 'Overwrite'], ['ParamBrowLY', -0.5, 'Overwrite']],
};
const PARTS = [['PartRoot', null, 'Crash Dummy Villain'], ['PartBody', 'PartRoot', 'Body'], ['PartHead', 'PartRoot', 'Head'], ['PartFace', 'PartHead', 'Face']];

// ------------------------------------------------------------------ small helpers (points are [x, y] arrays)
const clip = (v, a, b) => Math.min(b, Math.max(a, v));
const smooth = (t) => { t = clip(t, 0, 1); return t * t * (3 - 2 * t); };
function combos(params) {
  let out = [{}];
  for (const p of params) { const n = []; for (const k of KEYS[p]) for (const c of out) n.push(Object.assign({}, c, { [p]: k })); out = n; }
  return out;
}
class Rect {
  constructor(x0, y0, x1, y1) { Object.assign(this, { x0, y0, x1, y1 }); }
  norm(P) { return P.map(([x, y]) => [(x - this.x0) / (this.x1 - this.x0), (y - this.y0) / (this.y1 - this.y0)]); }
  grid(n) {
    const out = [];
    for (let i = 0; i <= n; i++) for (let j = 0; j <= n; j++) out.push([this.x0 + (this.x1 - this.x0) * j / n, this.y0 + (this.y1 - this.y0) * i / n]);
    return out;
  }
}
function bilinear(g, n, rect, P) {
  return rect.norm(P).map(([u, v]) => {
    const qu = u * n, qv = v * n;
    const ci = clip(Math.floor(qu), 0, n - 1), ri = clip(Math.floor(qv), 0, n - 1);
    const fu = qu - ci, fv = qv - ri;
    const A = g[ri * (n + 1) + ci], B = g[ri * (n + 1) + ci + 1], C = g[(ri + 1) * (n + 1) + ci], D = g[(ri + 1) * (n + 1) + ci + 1];
    return [0, 1].map((k) => A[k] * (1 - fu) * (1 - fv) + B[k] * fu * (1 - fv) + C[k] * (1 - fu) * fv + D[k] * fu * fv);
  });
}
const rot = (P, c, deg) => { const a = deg * Math.PI / 180, cs = Math.cos(a), sn = Math.sin(a); return P.map(([x, y]) => { const dx = x - c[0], dy = y - c[1]; return [dx * cs - dy * sn + c[0], dx * sn + dy * cs + c[1]]; }); };

// layer placement: the layer's image (w0 x h0, local px) -> canvas px
export function layerXf(l) {
  const a = (l.rot || 0) * Math.PI / 180, cs = Math.cos(a), sn = Math.sin(a);
  const fx = l.flip ? -1 : 1;
  return (u, v) => {           // u, v in image px
    const x = (u - l.w0 / 2) * l.sx * fx, y = (v - l.h0 / 2) * l.sy;
    return [l.cx + x * cs - y * sn, l.cy + x * sn + y * cs];
  };
}

// =====================================================================================
//  build(project) -> { moc, physics, cdi, model3, expressions, meshes }
//  project.layers: [{name, group, attach, w0, h0, cx, cy, sx, sy, rot, flip, alpha (Uint8Array w0*h0 or null)}] back -> front
//  project.anchors: the pivots (canvas px)
//  opts.texture(name) -> [page, x, y, atlasW, atlasH] or null for one texture per layer
// =====================================================================================
export function build(project, opts = {}) {
  const ANC = project.anchors;
  const [CW, CH] = ANC.CANVAS;
  const PPU = CW, ORIGIN = [CW / 2, CH / 2];
  const ORDER = project.layers.map((l) => l.name);
  const BY = Object.fromEntries(project.layers.map((l) => [l.name, l]));
  // axis-aligned bounds of every placed layer
  const LAYERS = {};
  for (const l of project.layers) {
    const f = layerXf(l);
    const c = [f(0, 0), f(l.w0, 0), f(0, l.h0), f(l.w0, l.h0)];
    const xs = c.map((p) => p[0]), ys = c.map((p) => p[1]);
    const x = Math.min(...xs), y = Math.min(...ys);
    LAYERS[l.name] = { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y, group: l.group };
  }
  for (const need of ['face', 'lip_low', 'mouth_back', 'pelvis', 'knee_R', 'knee_L']) if (!LAYERS[need]) throw new Error('The rig needs a layer called ' + need);
  const EYE = { L: ANC.EYE_L, R: ANC.EYE_R }, MOUTH = ANC.MOUTH, FCX = ANC.FCX;
  const ATTACH = {};
  for (const n of ORDER) { const a = BY[n].attach || defaultAttach(n, BY[n].group); ATTACH[n] = a in ATTACH_TO ? a : defaultAttach(n, BY[n].group); }
  ATTACH.face = 'head';
  const union = (names, m) => {
    names = names.filter((n) => LAYERS[n]);
    const L = names.map((n) => LAYERS[n]);
    return new Rect(Math.min(...L.map((l) => l.x)) - m, Math.min(...L.map((l) => l.y)) - m,
      Math.max(...L.map((l) => l.x + l.w)) + m, Math.max(...L.map((l) => l.y + l.h)) + m);
  };
  const HIPS = ORDER.filter((n) => ATTACH[n] === 'hips');
  const UPPER = ORDER.filter((n) => ['body', 'neck'].includes(ATTACH[n]) || /^(arm|forearm)_/.test(ATTACH[n]));
  const FACEL = ORDER.filter((n) => ATTACH[n] === 'face');
  const BODY_RECT0 = union(UPPER.length ? UPPER : ['face'], 40);     // shapes the body lean
  const BODY_RECT = union(UPPER.length ? UPPER : ['face'], 300);     // the body warp itself (roomy for swung arms)
  const HEAD_RECT = union(ORDER.filter((n) => ATTACH[n] === 'head'), 60);
  const FACE_RECT = union(FACEL.length ? FACEL : ['face'], 30);
  const HIP_Y = ANC.HIP_Y, HIP = [FCX, HIP_Y], SHOULDER_Y = ANC.SHOULDER_Y;
  const CHIN_Y = LAYERS.face.y + LAYERS.face.h;
  const NECK = [FCX, CHIN_Y - 0.06 * LAYERS.face.h];
  const N_BODY = 7, N_HEAD = 12, N_FACE = 5, N_NECK = 6, N_HIPS = 6, N_ROT = 2;
  const HW = LAYERS.face.w, S_ = HW / 763.0;

  const bodyWarp = (c) => BODY_RECT.grid(N_BODY).map(([x, y]) => {
    const bx = c.ParamBodyAngleX / 10, by = c.ParamBodyAngleY / 10, br = c.ParamBreath;
    const w = smooth((HIP_Y - y) / (HIP_Y - SHOULDER_Y));
    const sx = (x - FCX) / (0.5 * (BODY_RECT0.x1 - BODY_RECT0.x0));
    x = x + bx * w * HW * (0.07 + 0.05 * (1 - sx * sx));
    y = y - by * w * HW * 0.05 * (1 - 0.3 * sx * sx);
    x = x + (x - FCX) * by * w * 0.02;
    y = y - br * HW * 0.02 * Math.pow(w, 1.5);
    x = x + (x - FCX) * br * 0.01 * w;
    return [x, y];
  });
  // The head is a rounded solid that turns around its middle: every point has a depth, so the near side opens up, the far side closes
  // and the features travel towards where he looks.
  const F = LAYERS.face, HC = [FCX, F.y + 0.48 * F.h], HA = 0.45 * HW, HB = 0.5 * F.h, TURN = 32 * Math.PI / 180, NOD = 27 * Math.PI / 180, DEPTH = 0.8 * HA;
  const tall = (v) => (v < 0 ? 1 - 0.9 * Math.pow(Math.min(1, -v), 2.2) : 1 - 0.25 * Math.min(1, v) ** 2);
  const depthAt = (u, v) => {    // u, v: -1..1 across the skull; past its sides it runs on behind the middle
    const side = Math.abs(u) <= 1 ? 1 - u * u : -1.2 * (Math.abs(u) - 1);
    return DEPTH * side * tall(v);
  };
  const turned = (c, x, y, z) => {
    const a = c.ParamAngleX / 30 * TURN, b = c.ParamAngleY / 30 * NOD, z1 = z * Math.cos(a) - x * Math.sin(a);
    return [x * Math.cos(a) + z * Math.sin(a), y * Math.cos(b) - z1 * Math.sin(b)];
  };
  const headWarp = (c) => {
    const n = N_HEAD + 1, P = HEAD_RECT.grid(N_HEAD).map(([x, y]) => { const q = turned(c, x - HC[0], y - HC[1], depthAt((x - HC[0]) / HA, (y - HC[1]) / HB)); return [HC[0] + q[0], HC[1] + q[1]]; });
    // what turns out of sight is squeezed against the edge instead of folding over
    const least = 0.36 * (HEAD_RECT.x1 - HEAD_RECT.x0) / N_HEAD, d = c.ParamAngleX < 0 ? -1 : 1;
    for (let i = 0; i < n; i++) for (let k = 1; k < n; k++) {
      const j = d > 0 ? k : n - 1 - k, p = P[i * n + j], q = P[i * n + j - d];
      if ((p[0] - q[0]) * d < least) p[0] = q[0] + least * d;
    }
    return P;
  };
  // the back of the head goes the other way
  const SKULLL = ORDER.filter((n) => ATTACH[n] === 'skull'), SKULL_RECT = union(SKULLL.length ? SKULLL : ['face'], 40);
  const skullWarp = (c) => SKULL_RECT.grid(N_ROT).map(([x, y]) => {
    const [dx, dy] = turned(c, 0, 0, -0.34 * DEPTH);
    return [HC[0] + (x - HC[0]) * (1 - 0.03 * Math.abs(c.ParamAngleX) / 30) + dx, y + 0.55 * dy];
  });
  const faceWarp = (c) => FACE_RECT.grid(N_FACE).map(([x, y]) => [x + c.ParamAngleX / 30 * 0.012 * HW, y - c.ParamAngleY / 30 * 0.01 * HW]);
  const SH = { R: ANC.SHOULDER_R, L: ANC.SHOULDER_L }, EL = { R: ANC.ELBOW_R, L: ANC.ELBOW_L };
  const neckL = ORDER.filter((n) => ATTACH[n] === 'neck');
  const NECK_RECT = union(neckL.length ? neckL : ['neck'], 20);
  const neckWarp = (c) => {
    const P = NECK_RECT.grid(N_NECK);
    const hw = P.map(([x, y]) => [x + c.ParamAngleX / 30 * 0.09 * HW, y - c.ParamAngleY / 30 * 0.03 * HW]);      // the throat gives a little
    const hp = rot(hw, NECK, 0.55 * c.ParamAngleZ);
    const top = CHIN_Y - 10 * S_, bot = CHIN_Y + 330 * S_;
    return P.map(([x, y], i) => {
      const t = Math.pow(smooth((bot - y) / (bot - top)), 0.8) * smooth((330 * S_ - Math.abs(x - FCX)) / (150 * S_));
      return [x + t * (hp[i][0] - x), y + t * (hp[i][1] - y)];
    });
  };
  const HIPS_RECT = union(HIPS.length ? HIPS : ['pelvis'], 40);
  const KNEE_Y = Math.min(LAYERS.knee_R.y, LAYERS.knee_L.y) + 60 * S_;
  const hipsWarp = (c) => {
    const P = HIPS_RECT.grid(N_HIPS);
    const R = rot(P, HIP, 0.5 * c.ParamBodyAngleZ);
    const pelBot = LAYERS.pelvis.y + LAYERS.pelvis.h;
    return P.map(([x, y], i) => { const t = smooth((KNEE_Y - y) / (KNEE_Y - pelBot)); return [x + t * (R[i][0] - x), y + t * (R[i][1] - y)]; });
  };
  // warp deformers only (no rotation deformers): every turn is a warp whose grid is rotated as a whole, which turns its
  // contents exactly; this is the most common Live2D structure and reads the same in every Cubism runtime
  const HEADL = ORDER.filter((n) => ['head', 'skull', 'turn', 'face'].includes(ATTACH[n]));
  const ARM_RECT = {}, FARM_RECT = {};
  for (const s of ['R', 'L']) {
    const arm = ORDER.filter((n) => ATTACH[n] === 'arm_' + s || ATTACH[n] === 'forearm_' + s), farm = ORDER.filter((n) => ATTACH[n] === 'forearm_' + s);
    ARM_RECT[s] = union(arm.length ? arm : ['face'], 60); FARM_RECT[s] = union(farm.length ? farm : ['face'], 60);
  }
  const BROT_RECT = union(UPPER.concat(HEADL), 400);
  const HROT_RECT = union(HEADL, 120);
  const bodyRot = (c) => rot(BROT_RECT.grid(N_ROT), HIP, 0.5 * c.ParamBodyAngleZ);
  const headRot = (c) => {
    const p = bilinear(bodyWarp(c), N_BODY, BODY_RECT, [NECK])[0], dx = p[0] - NECK[0], dy = p[1] - NECK[1];
    return rot(HROT_RECT.grid(N_ROT), NECK, 0.55 * c.ParamAngleZ + 0.15 * c.ParamBodyAngleX).map(([x, y]) => [x + dx, y + dy]);
  };
  const armRot = (s, sign) => (c) => rot(ARM_RECT[s].grid(N_ROT), SH[s], sign * ARM_DEG * c['ParamArm' + s + 'A']);
  const farmRot = (s, sign) => (c) => rot(FARM_RECT[s].grid(N_ROT), EL[s], sign * FARM_DEG * c['ParamArm' + s + 'B']);

  const DEFORMERS = [
    { id: 'Warp_Hips', type: 'warp', parent: null, n: N_HIPS, rect: HIPS_RECT, params: ['ParamBodyAngleZ'], kf: hipsWarp },
    { id: 'Warp_BodyRot', type: 'warp', parent: null, n: N_ROT, rect: BROT_RECT, params: ['ParamBodyAngleZ'], kf: bodyRot },
    { id: 'Warp_Body', type: 'warp', parent: 'Warp_BodyRot', n: N_BODY, rect: BODY_RECT, params: ['ParamBodyAngleX', 'ParamBodyAngleY', 'ParamBreath'], kf: bodyWarp },
    { id: 'Warp_ArmR', type: 'warp', parent: 'Warp_Body', n: N_ROT, rect: ARM_RECT.R, params: ['ParamArmRA'], kf: armRot('R', 1) },
    { id: 'Warp_ForearmR', type: 'warp', parent: 'Warp_ArmR', n: N_ROT, rect: FARM_RECT.R, params: ['ParamArmRB'], kf: farmRot('R', 1) },
    { id: 'Warp_ArmL', type: 'warp', parent: 'Warp_Body', n: N_ROT, rect: ARM_RECT.L, params: ['ParamArmLA'], kf: armRot('L', -1) },
    { id: 'Warp_ForearmL', type: 'warp', parent: 'Warp_ArmL', n: N_ROT, rect: FARM_RECT.L, params: ['ParamArmLB'], kf: farmRot('L', -1) },
    { id: 'Warp_Neck', type: 'warp', parent: 'Warp_Body', n: N_NECK, rect: NECK_RECT, params: ['ParamAngleX', 'ParamAngleY', 'ParamAngleZ'], kf: neckWarp },
    { id: 'Warp_HeadRot', type: 'warp', parent: 'Warp_BodyRot', n: N_ROT, rect: HROT_RECT, params: ['ParamAngleZ', 'ParamBodyAngleX', 'ParamBodyAngleY', 'ParamBreath'], kf: headRot },
    { id: 'Warp_Skull', type: 'warp', parent: 'Warp_HeadRot', n: N_ROT, rect: SKULL_RECT, params: ['ParamAngleX', 'ParamAngleY'], kf: skullWarp },
    { id: 'Warp_Head', type: 'warp', parent: 'Warp_HeadRot', n: N_HEAD, rect: HEAD_RECT, params: ['ParamAngleX', 'ParamAngleY'], kf: headWarp },
    { id: 'Warp_Face', type: 'warp', parent: 'Warp_Head', n: N_FACE, rect: FACE_RECT, params: ['ParamAngleX', 'ParamAngleY'], kf: faceWarp },
  ];
  const DEF = Object.fromEntries(DEFORMERS.map((d) => [d.id, d]));
  const toParent = (parent, P) => {
    if (parent === null) return P.map(([x, y]) => [(x - ORIGIN[0]) / PPU, (y - ORIGIN[1]) / PPU]);
    return DEF[parent].rect.norm(P);
  };

  // ------------------------------------------------------------------ mesh keyforms
  const EYE_W = 0.62 * HW * 0.33;
  // top-down blink (when the layers carry the eye outlines): the eye white closes onto its lower outline and the
  // upper lash rides the white's top edge
  const TOPDOWN = ANC.EYELINE_R !== undefined && ANC.EYETOPLINE_R !== undefined;
  const interpLine = (L, x) => {
    if (x <= L[0][0]) return L[0][1];
    for (let i = 1; i < L.length; i++) if (x <= L[i][0]) { const t = (x - L[i - 1][0]) / (L[i][0] - L[i - 1][0]); return L[i - 1][1] + t * (L[i][1] - L[i - 1][1]); }
    return L[L.length - 1][1];
  };
  const eyeBotY = (s, x) => interpLine(ANC['EYELINE_' + s], x);
  const eyeClosedY = (s, x) => {
    if (TOPDOWN && ANC['EYEMEET_' + s]) { const [[x0, y0], [x1, y1]] = ANC['EYEMEET_' + s]; return y0 + (x - x0) * (y1 - y0) / (x1 - x0); }
    if (TOPDOWN) return interpLine(ANC['EYELINE_' + s], x) - 1;
    const [ex, ey] = EYE[s]; const u = clip((x - ex) / (EYE_W * 0.55), -1.2, 1.2);
    return ey + EYE_W * 0.06 + EYE_W * 0.05 * (1 - u * u);
  };
  const KW = { 0: 0, 0.4: 0.55, 1: 1 }, KL = { 0: 0.4, 0.4: 0.8, 1: 1 };
  const eyeSquash = (s, c, Q, lash) => {
    const o = c['ParamEye' + s + 'Open'];
    if (TOPDOWN) {
      const kw = KW[o];
      if (!lash) return Q.map(([x, y]) => { const yc = eyeClosedY(s, x); return [x, yc + (y - yc) * kw]; });
      return Q.map(([x, y]) => { const yc = eyeClosedY(s, x), top = interpLine(ANC['EYETOPLINE_' + s], x); return [x, yc + (top - yc) * kw + (y - top) * KL[o]]; });
    }
    const k = (lash ? { 0: 0.24, 0.4: 0.62, 1: 1 } : { 0: 0.06, 0.4: 0.55, 1: 1 })[o];
    return Q.map(([x, y]) => { const yc = eyeClosedY(s, x); return [x, yc + (y - yc) * k]; });
  };
  const shockEye = (s, c, Q) => { const k = c.ParamExpShock, ey = EYE[s][1]; return Q.map(([x, y]) => [x, ey + (y - ey) * (1 + 0.18 * k)]); };
  const openOp = (s) => (c) => (c['ParamEye' + s + 'Open'] === 0 ? 0 : 1);
  const browFn = (s) => (c, P) => {
    const ex = EYE[s][0], b = c['ParamBrow' + s + 'Y'];
    return P.map(([x, y]) => {
      const inner = clip((s === 'L' ? ex - x : x - ex) / (EYE_W * 0.6), -1.5, 1.5);
      y -= b * EYE_W * (b > 0 ? 0.14 : 0.07);
      if (b < 0) y += -b * EYE_W * 0.035 * (inner + 0.3); else y -= b * EYE_W * 0.04 * (1 - inner * inner);
      return [x, y];
    });
  };
  const MW = LAYERS.lip_low.w;
  const mouthCurve = (c, x) => { const f = ANC.MOUTH_BACK_TOP !== undefined ? c.ParamMouthForm : Math.min(0, c.ParamMouthForm); const s = clip((x - MOUTH[0]) / (MW / 2), -1.3, 1.3); return -f * MW * 0.06 * s * s + f * MW * 0.02; };
  const oo = (c) => Math.min(1, c.ParamMouthOpenY / 0.3);
  const smile = (c) => Math.max(0, c.ParamMouthForm);
  const OPEN_H = LAYERS.lip_low.h * 1.05, IN_TOP = LAYERS.mouth_back.y, IN_H = LAYERS.mouth_back.h;
  const _s = (x) => clip((x - MOUTH[0]) / (MW / 2), -1, 1);
  // new-style mouths (with an opening shape) part fully in the middle and stay joined at the corners
  const NEWMOUTH = ANC.MOUTH_BACK_TOP !== undefined;
  const pinch = (x) => Math.pow(clip(1 - (_s(x) / 0.85) ** 2, 0, 1), 0.8);
  const upDy = (c, x) => mouthCurve(c, x) - c.ParamMouthOpenY * OPEN_H * 0.24 * (NEWMOUTH ? Math.pow(pinch(x), 1.4) : Math.pow(clip(1 - _s(x) ** 2, 0, 1), 1.5));
  const lowDy = (c, x) => mouthCurve(c, x) + c.ParamMouthOpenY * OPEN_H * (NEWMOUTH ? pinch(x) : Math.pow(clip(1 - _s(x) ** 2, 0, 1), 1.2));
  const dy = (f, k = 1) => (c, P) => P.map(([x, y]) => [x, y + k * f(c, x)]);
  const mbackFn = (c, P) => {
    const o = c.ParamMouthOpenY, f = 0.06 + o * 1.2 * OPEN_H / IN_H;
    return P.map(([x, y]) => [x, IN_TOP + (y - IN_TOP) * f - o * OPEN_H * 0.22 * clip(1 - _s(x) ** 2, 0, 1) + mouthCurve(c, x)]);
  };
  const tightOp = (c) => c.ParamExpAngry * (1 - oo(c));
  const grinOp = (c) => smile(c) * (1 - oo(c)) * (1 - c.ParamExpAngry);
  const grinFn = (c, P) => {
    const f = smile(c), G = LAYERS.grin; if (!G) return P;
    const gcx = G.x + G.w / 2, gcy = G.y + G.h / 2;
    return P.map(([x, y]) => [gcx + (x - gcx) * (0.85 + 0.15 * f), gcy + (y - gcy) * (0.7 + 0.3 * f)]);
  };
  const MP = ['ParamMouthOpenY', 'ParamMouthForm', 'ParamExpAngry'];
  const SPECS = {
    mouth_back: { params: MP, fn: mbackFn, opf: oo },
    tongue: { params: MP, fn: dy(lowDy, 0.9), opf: oo, masks: ['mouth_back'] },
    teeth_low: { params: MP, fn: dy(lowDy), opf: oo, masks: ['mouth_back'] },
    teeth_up: { params: MP, fn: dy(upDy), opf: oo, masks: ['mouth_back'] },
    ...(ANC.MOUTH_BACK_TOP !== undefined ? (() => {
      // lips part over a still mouth: the opening spans exactly the gap between the lips; teeth, tongue and the
      // inside move rigidly with the upper lip / jaw and are seen only through the opening
      const CX = MOUTH[0], MBT = ANC.MOUTH_BACK_TOP, MBH = ANC.MOUTH_BACK_H;
      const shift = (f) => (c, P) => { const d = f(c); return P.map(([x, y]) => [x, y + d]); };
      return {
        mouth_back: { params: MP, fn: (c, P) => P.map(([x, y]) => {
          const v = clip((y - MBT) / MBH, 0, 1), t = pinch(x);
          const ml = ANC.MOUTH_LINE ? interpLine(ANC.MOUTH_LINE, x) : MOUTH[1];
          const top = ml + upDy(c, x) - 3 * t, bot = ml + lowDy(c, x) + 3 * t;
          return [x, top + (bot - top) * v];
        }) },
        mouth_inner: { params: MP, masks: ['mouth_back'], fn: shift((c) => 0.5 * (lowDy(c, CX) + upDy(c, CX))) },
        tongue: { params: MP, masks: ['mouth_back'], fn: shift((c) => 0.85 * lowDy(c, CX)) },
        teeth_low: { params: MP, masks: ['mouth_back'], fn: shift((c) => lowDy(c, CX)) },
        teeth_up: { params: MP, masks: ['mouth_back'], fn: shift((c) => upDy(c, CX)) },
        // one set of lips for idle and talking: no swapped-in mouths, so nothing fades in or out
        lip_low: { params: MP, fn: dy(lowDy) },
        lip_up: { params: MP, fn: dy(upDy) },
        grin: { params: MP, fn: (c, P) => P, opf: () => 0 },
        lips_tight: { params: MP, fn: (c, P) => P, opf: () => 0 },
      };
    })() : {}),
  };
  if (ANC.MOUTH_BACK_TOP === undefined) Object.assign(SPECS, {
    lip_low: { params: MP, fn: dy(lowDy), opf: (c) => 1 - tightOp(c) - grinOp(c) },
    lip_up: { params: MP, fn: dy(upDy), opf: (c) => 1 - tightOp(c) - grinOp(c) },
    grin: { params: MP, fn: grinFn, opf: grinOp },
    lips_tight: { params: MP, fn: dy(mouthCurve), opf: tightOp },
  });
  for (const s of ['L', 'R']) {
    const eo = 'ParamEye' + s + 'Open';
    SPECS['eyewhite_' + s] = { params: [eo, 'ParamExpShock'], fn: (c, P) => eyeSquash(s, c, shockEye(s, c, P)), opf: openOp(s) };
    SPECS['iris_' + s] = { params: ['ParamEyeBallX', 'ParamEyeBallY', eo, 'ParamExpShock'], opf: openOp(s), masks: ['eyewhite_' + s],
      fn: (c, P) => {
        const I = LAYERS['iris_' + s]; if (!I) return P;
        const k = c.ParamExpShock, cx = I.x + I.w / 2, cy = I.y + I.h / 2;
        const Q = P.map(([x, y]) => [cx + (x - cx) * (1 - 0.3 * k) + c.ParamEyeBallX * EYE_W * 0.16, cy + (y - cy) * (1 - 0.3 * k) - c.ParamEyeBallY * EYE_W * 0.07]);
        return eyeSquash(s, c, shockEye(s, c, Q));
      } };
    SPECS['lash_' + s] = { params: [eo, 'ParamExpShock'], fn: (c, P) => eyeSquash(s, c, shockEye(s, c, P), true) };
    if (TOPDOWN) {
      // natural blink: the eyeball stays put, an eyelid of skin slides straight down over it, the lash rides its edge
      SPECS['eyewhite_' + s] = { params: ['ParamExpShock'], fn: (c, P) => shockEye(s, c, P) };
      SPECS['iris_' + s] = { params: ['ParamEyeBallX', 'ParamEyeBallY', 'ParamExpShock'], masks: ['eyewhite_' + s],
        fn: (c, P) => {
          const I = LAYERS['iris_' + s]; const k = c.ParamExpShock, cx = I.x + I.w / 2, cy = I.y + I.h / 2;
          return P.map(([x, y]) => [cx + (x - cx) * (1 - 0.3 * k) + c.ParamEyeBallX * EYE_W * 0.16, cy + (y - cy) * (1 - 0.3 * k) - c.ParamEyeBallY * EYE_W * 0.06]);
        } };
      SPECS['lidskin_' + s] = { params: [eo, 'ParamExpShock'], fn: (c, P) => {
        const kw = KW[c[eo]];
        return shockEye(s, c, P).map(([x, y]) => [x, y + (1 - kw) * (eyeClosedY(s, x) + 2 - interpLine(ANC['EYETOPLINE_' + s], x))]);
      } };
      SPECS['lidlow_' + s] = { params: [eo, 'ParamExpShock'], fn: (c, P) => {
        const kw = KW[c[eo]];
        return shockEye(s, c, P).map(([x, y]) => [x, y + (1 - kw) * (eyeClosedY(s, x) - eyeBotY(s, x))]);
      } };
    }
    SPECS['brow_' + s] = { params: ['ParamBrow' + s + 'Y'], fn: browFn(s) };
  }
  // ---- what shows when the head turns: drawn flat, as seen from the side, and wrapped around the head here
  const YAWP = ['ParamAngleX', 'ParamAngleY'];
  // half the width of the skull from top to chin, without the ears
  const WIDE = [[-1, 0.1], [-0.94, 0.26], [-0.84, 0.59], [-0.74, 0.76], [-0.66, 0.87], [-0.56, 0.94], [-0.46, 0.98], [-0.28, 1], [0.1, 0.99], [0.28, 0.93], [0.42, 0.87], [0.56, 0.79], [0.66, 0.74], [0.76, 0.65], [0.84, 0.5], [0.94, 0.34], [1.04, 0.1]];
  const onSide = (z, v) => {     // how far out the skull is at that depth
    const W = interpLine(WIDE, v), zs = DEPTH * (1 - W * W) * tall(v), back = zs + HA;
    return HA * (z > zs ? Math.sqrt(Math.max(0, 1 - z / (DEPTH * tall(v)))) : W * Math.sqrt(Math.max(0, 1 - ((zs - z) / back) ** 2)));
  };
  const at = (c, q) => { const t = turned(c, ...q); return [HC[0] + t[0], HC[1] + t[1]]; };
  for (const [s, d] of [['R', 1], ['L', -1]]) {      // d: which way he looks when you see this side
    const seen = (c) => clip(c.ParamAngleX * d / 6, 0, 1), open = (c) => clip((c.ParamAngleX * d - 6) / 6, 0, 1), k = HW / 763;
    SPECS['side_' + s] = { params: YAWP, opf: seen, fn: (c, P) => {
      const a = Math.max(0, c.ParamAngleX * d) / 30 * TURN;
      return P.map(([x, y]) => {
        const px = (x - FCX) * d - 17 * k, v = (y - HC[1]) / HB; let z = px * (px > 0 ? 0.39 : 0.78);
        // past the edge of the head nothing shows, so it stays at the edge
        let edge = 0, far = -1e9; for (let i = 0; i <= 40; i++) { const zz = -HA * i / 40, out = onSide(zz, v) * Math.cos(a) - zz * Math.sin(a); if (out > far) { far = out; edge = zz; } }
        z = Math.max(z, edge);
        return at(c, [-d * onSide(z, v), y - HC[1], z]);
      });
    } };
    const pod = (out) => (c, P) => P.map(([x, y]) => at(c, [-d * out * HA, 0.95 * (y - HC[1]) - 0.005 * HB, 0.95 * (x - FCX) * d]));
    SPECS['earbase_' + s] = { params: YAWP, opf: open, fn: pod(0.95) };
    SPECS['earcap_' + s] = { params: YAWP, opf: open, fn: pod(1.02) };
  }
  SPECS.chin_under = { params: YAWP, opf: (c) => clip(c.ParamAngleY / 6, 0, 1), fn: (c, P) => P.map(([x, y]) => {
    const t = (y - LAYERS.chin_under.y) / LAYERS.chin_under.h; return at(c, [(x - FCX) * 0.95, HB * (0.96 + 0.03 * t), DEPTH * (0.6 - 0.8 * t)]);
  }) };
  // the nose stands out from the face, its tip the most. From the side and from below it's another picture
  const noseOut = (c, P) => P.map(([x, y]) => {
    const t = clip((y - LAYERS.nose.y) / LAYERS.nose.h, 0, 1); return [x + c.ParamAngleX / 30 * 0.05 * HW * t, y - c.ParamAngleY / 30 * 0.03 * HW * t];
  });
  const aside = (c, d) => (LAYERS.nose_side_L && LAYERS.nose_side_R ? clip((c.ParamAngleX * d - 6) / 6, 0, 1) : 0), below = (c) => (LAYERS.nose_low ? clip((c.ParamAngleY - 6) / 6, 0, 1) : 0);
  if (LAYERS.nose) {
    SPECS.nose = { params: YAWP, fn: noseOut, opf: (c) => (1 - aside(c, 1) - aside(c, -1)) * (1 - below(c)) };
    SPECS.nose_side_R = { params: YAWP, fn: noseOut, opf: (c) => aside(c, 1) };
    SPECS.nose_side_L = { params: YAWP, fn: noseOut, opf: (c) => aside(c, -1) };
    SPECS.nose_low = { params: YAWP, fn: noseOut, opf: (c) => below(c) * (1 - aside(c, 1) - aside(c, -1)) };
  }
  for (const n of Object.keys(SPECS)) if (!LAYERS[n]) delete SPECS[n];
  for (const n in SPECS) if (SPECS[n].masks) SPECS[n].masks = SPECS[n].masks.filter((m) => LAYERS[m]);

  const parentOf = (n) => ATTACH_TO[ATTACH[n]];
  const partOf = (n) => {
    const p = parentOf(n);
    if (p === null || ['Warp_BodyRot', 'Warp_Body', 'Warp_Neck', 'Warp_Hips'].includes(p) || /^Warp_(Arm|Forearm)/.test(p)) return 'PartBody';
    if (['Warp_Head', 'Warp_Skull', 'Warp_HeadRot'].includes(p)) return 'PartHead';
    return 'PartFace';
  };
  const gridN = (n) => {
    const l = BY[n], big = Math.max(l.w0 * Math.abs(l.sx), l.h0 * Math.abs(l.sy));
    if (n === 'face' || n === 'neck') return 10;
    if (/^side_/.test(n)) return 16;
    if (TOPDOWN && /^(eyewhite|iris|lash|lidskin|lidlow)/.test(n)) return 10;
    if (ANC.MOUTH_BACK_TOP !== undefined && n === 'mouth_back') return 10;
    if (/^(mouth|lip|eye|iris|brow|lash|grin|teeth|tongue)/.test(n)) return clip(Math.round(big / 60), 3, 7);
    return clip(Math.round(big / 220), 2, 9);
  };
  // the mesh: a grid over the layer's image, keeping only cells with something drawn in them
  const makeMesh = (l, n) => {
    const w = l.w0, h = l.h0, A = l.alpha;
    const xs = [], ys = [];
    for (let i = 0; i <= n; i++) { xs.push(w * i / n); ys.push(h * i / n); }
    const verts = new Map(), pts = [], tris = [];
    const vid = (i, j) => { const k = i * (n + 1) + j; if (!verts.has(k)) { verts.set(k, pts.length); pts.push([xs[j], ys[i]]); } return verts.get(k); };
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      let keep = !A;
      if (A) {
        const y0 = Math.max(Math.floor(ys[i]) - 2, 0), y1 = Math.min(Math.ceil(ys[i + 1]) + 2, h), x0 = Math.max(Math.floor(xs[j]) - 2, 0), x1 = Math.min(Math.ceil(xs[j + 1]) + 2, w);
        for (let y = y0; y < y1 && !keep; y += 1) { const r = y * w; for (let x = x0; x < x1; x++) if (A[r + x] > 2) { keep = true; break; } }
      }
      if (!keep) continue;
      const a = vid(i, j), b = vid(i, j + 1), c = vid(i + 1, j), d = vid(i + 1, j + 1);
      tris.push(a, b, c, b, d, c);
    }
    const f = layerXf(l);
    return { local: pts, P: pts.map(([u, v]) => f(u, v)), tris };
  };

  // ------------------------------------------------------------------ assemble (same layout as moc3)
  const kpos = [];
  const addPos = (P) => { const b = kpos.length; for (const [x, y] of P) kpos.push(x, y); return b; };
  const keys = [], pbBegin = [], pbCount = [];
  for (const [pid] of PARAMS) { pbBegin.push(keys.length); keys.push(...KEYS[pid]); pbCount.push(KEYS[pid].length); }
  const kbList = [[]];
  const kb = (params) => { const t = params.map((p) => PIDX[p]).join(','); let i = kbList.findIndex((x) => x.join(',') === t); if (i < 0) { kbList.push(params.map((p) => PIDX[p])); i = kbList.length - 1; } return i; };
  const partIds = PARTS.map((p) => p[0]), pidx = Object.fromEntries(partIds.map((p, i) => [p, i]));
  const didx = Object.fromEntries(DEFORMERS.map((d, i) => [d.id, i]));
  const D = { ids: [], kb: [], pp: [], pd: [], types: [], spec: [] };
  const W = { kb: [], kbeg: [], kcnt: [], vc: [], n: [] }, R = { kb: [], kbeg: [], kcnt: [] };
  const WK = { op: [], pos: [] }, RK = { op: [], ang: [], ox: [], oy: [], sc: [] };
  for (const d of DEFORMERS) {
    const k = kb(d.params);
    D.ids.push(d.id); D.kb.push(k);
    D.pp.push(pidx[d.id === 'Warp_Face' ? 'PartFace' : /Head|Skull/.test(d.id) ? 'PartHead' : 'PartBody']);
    D.pd.push(d.parent ? didx[d.parent] : -1);
    const cs = combos(d.params);
    if (d.type === 'warp') {
      D.types.push(0); D.spec.push(W.kb.length);
      W.kb.push(k); W.kbeg.push(WK.op.length); W.kcnt.push(cs.length); W.vc.push((d.n + 1) ** 2); W.n.push(d.n);
      for (const c of cs) { WK.op.push(1); WK.pos.push(addPos(toParent(d.parent, d.kf(c)))); }
    } else {
      D.types.push(1); D.spec.push(R.kb.length);
      R.kb.push(k); R.kbeg.push(RK.op.length); R.kcnt.push(cs.length);
      for (const c of cs) { const r = d.kf(c); RK.op.push(1); RK.ang.push(r.angle); RK.ox.push(r.origin[0]); RK.oy.push(r.origin[1]); RK.sc.push(r.scale); }
    }
  }
  const AM = { ids: [], kb: [], kbeg: [], kcnt: [], part: [], pdef: [], vc: [], uvb: [], pib: [], pic: [], mb: [], mc: [], tex: [] };
  const AK = { op: [], do: [], pos: [] };
  const uvs = [], pidxs = [], masks = [], meshes = [];
  const mid = Object.fromEntries(ORDER.map((n, i) => [n, i]));
  ORDER.forEach((name, i) => {
    const l = BY[name];
    const { local, P, tris } = makeMesh(l, gridN(name));
    const spec = SPECS[name] || {};
    const params = spec.params || [], fn = spec.fn || ((c, P) => P);
    const cs = combos(params), par = parentOf(name);
    AM.ids.push(name); AM.kb.push(kb(params)); AM.kbeg.push(AK.op.length); AM.kcnt.push(cs.length);
    AM.part.push(pidx[partOf(name)]); AM.pdef.push(par ? didx[par] : -1); AM.vc.push(P.length);
    AM.uvb.push(uvs.length);
    const tx = opts.texture ? opts.texture(name) : null;
    for (const [u, v] of local) {
      if (tx) { const [, ax, ay, aw, ah] = tx; uvs.push((u + ax) / aw, (v + ay) / ah); }
      else uvs.push(u / l.w0, v / l.h0);
    }
    AM.pib.push(pidxs.length); pidxs.push(...tris); AM.pic.push(tris.length);
    const ms = spec.masks || [];
    AM.mb.push(masks.length); AM.mc.push(ms.length); masks.push(...ms.map((x) => mid[x]));
    AM.tex.push(tx ? tx[0] : i);
    for (const c of cs) {
      AK.pos.push(addPos(toParent(par, fn(c, P))));
      AK.op.push(spec.opf ? spec.opf(c) : 1);
      AK.do.push(200 + 10 * i);
    }
    meshes.push({ name, vertexCount: P.length, triangles: tris.length / 3 });
  });
  if (pidxs.length >= 65536 * 3 || Math.max(...AM.vc) >= 65536) throw new Error('A mesh is too large');
  const kbi = [], kbb = [], kbc = [];
  for (const t of kbList) { kbb.push(kbi.length); kbc.push(t.length); kbi.push(...t); }
  const np = PARAMS.length, nm = ORDER.length, nd = DEFORMERS.length;
  const F4 = (a) => Float32Array.from(a), I4 = (a) => Int32Array.from(a), U4 = (a) => Uint32Array.from(a);
  const counts = { parts: PARTS.length, deformers: nd, warpDeformers: W.kb.length, rotationDeformers: R.kb.length, artMeshes: nm,
    parameters: np, partKeyforms: PARTS.length, warpDeformerKeyforms: WK.op.length, rotationDeformerKeyforms: RK.op.length,
    artMeshKeyforms: AK.op.length, keyformPositions: kpos.length, keyformBindingIndices: kbi.length, keyformBindings: kbList.length,
    parameterBindings: np, keys: keys.length, uvs: uvs.length, positionIndices: pidxs.length, drawableMasks: masks.length,
    drawOrderGroups: 1, drawOrderGroupObjects: nm };
  const fill = (n, v) => new Int32Array(n).fill(v);
  const moc = {
    version: 1, counts,
    canvas: { ppu: PPU, originX: ORIGIN[0], originY: ORIGIN[1], width: CW, height: CH, flags: 0 },
    'parts.ids': partIds, 'parts.keyformBindingSourcesIndices': fill(PARTS.length, 0), 'parts.keyformSourcesBeginIndices': I4(PARTS.map((_, i) => i)),
    'parts.keyformSourcesCounts': fill(PARTS.length, 1), 'parts.isVisible': fill(PARTS.length, 1), 'parts.isEnabled': fill(PARTS.length, 1),
    'parts.parentPartIndices': I4(PARTS.map((p) => (p[1] ? pidx[p[1]] : -1))),
    'deformers.ids': D.ids, 'deformers.keyformBindingSourcesIndices': I4(D.kb), 'deformers.isVisible': fill(nd, 1), 'deformers.isEnabled': fill(nd, 1),
    'deformers.parentPartIndices': I4(D.pp), 'deformers.parentDeformerIndices': I4(D.pd), 'deformers.types': I4(D.types), 'deformers.specificSourcesIndices': I4(D.spec),
    'warpDeformers.keyformBindingSourcesIndices': I4(W.kb), 'warpDeformers.keyformSourcesBeginIndices': I4(W.kbeg), 'warpDeformers.keyformSourcesCounts': I4(W.kcnt),
    'warpDeformers.vertexCounts': I4(W.vc), 'warpDeformers.rows': U4(W.n), 'warpDeformers.columns': U4(W.n),
    'rotationDeformers.keyformBindingSourcesIndices': I4(R.kb), 'rotationDeformers.keyformSourcesBeginIndices': I4(R.kbeg),
    'rotationDeformers.keyformSourcesCounts': I4(R.kcnt), 'rotationDeformers.baseAngles': new Float32Array(R.kb.length),
    'artMeshes.ids': AM.ids, 'artMeshes.keyformBindingSourcesIndices': I4(AM.kb), 'artMeshes.keyformSourcesBeginIndices': I4(AM.kbeg),
    'artMeshes.keyformSourcesCounts': I4(AM.kcnt), 'artMeshes.isVisible': fill(nm, 1), 'artMeshes.isEnabled': fill(nm, 1),
    'artMeshes.parentPartIndices': I4(AM.part), 'artMeshes.parentDeformerIndices': I4(AM.pdef), 'artMeshes.textureNos': U4(AM.tex),
    'artMeshes.drawableFlags': new Uint8Array(nm).fill(4), 'artMeshes.vertexCounts': I4(AM.vc), 'artMeshes.uvSourcesBeginIndices': I4(AM.uvb),
    'artMeshes.positionIndexSourcesBeginIndices': I4(AM.pib), 'artMeshes.positionIndexSourcesCounts': I4(AM.pic),
    'artMeshes.drawableMaskSourcesBeginIndices': I4(AM.mb), 'artMeshes.drawableMaskSourcesCounts': I4(AM.mc),
    'parameters.ids': PARAMS.map((p) => p[0]), 'parameters.maxValues': F4(PARAMS.map((p) => p[3])), 'parameters.minValues': F4(PARAMS.map((p) => p[1])),
    'parameters.defaultValues': F4(PARAMS.map((p) => p[2])), 'parameters.isRepeat': fill(np, 0), 'parameters.decimalPlaces': new Uint32Array(np).fill(1),
    'parameters.parameterBindingSourcesBeginIndices': I4(PARAMS.map((_, i) => i)), 'parameters.parameterBindingSourcesCounts': fill(np, 1),
    'partKeyforms.drawOrders': new Float32Array(PARTS.length).fill(500),
    'warpDeformerKeyforms.opacities': F4(WK.op), 'warpDeformerKeyforms.keyformPositionSourcesBeginIndices': I4(WK.pos),
    'rotationDeformerKeyforms.opacities': F4(RK.op), 'rotationDeformerKeyforms.angles': F4(RK.ang), 'rotationDeformerKeyforms.originX': F4(RK.ox),
    'rotationDeformerKeyforms.originY': F4(RK.oy), 'rotationDeformerKeyforms.scales': F4(RK.sc),
    'rotationDeformerKeyforms.isReflectX': fill(RK.op.length, 0), 'rotationDeformerKeyforms.isReflectY': fill(RK.op.length, 0),
    'artMeshKeyforms.opacities': F4(AK.op), 'artMeshKeyforms.drawOrders': F4(AK.do), 'artMeshKeyforms.keyformPositionSourcesBeginIndices': I4(AK.pos),
    'keyformPositions.xys': F4(kpos), 'keyformBindingIndices.indices': I4(kbi),
    'keyformBindings.parameterBindingIndexSourcesBeginIndices': I4(kbb), 'keyformBindings.parameterBindingIndexSourcesCounts': I4(kbc),
    'parameterBindings.keysSourcesBeginIndices': I4(pbBegin), 'parameterBindings.keysSourcesCounts': I4(pbCount),
    'keys.values': F4(keys), 'uvs.xys': F4(uvs), 'positionIndices.indices': Uint16Array.from(pidxs),
    'drawableMasks.artMeshSourcesIndices': I4(masks),
    'drawOrderGroups.objectSourcesBeginIndices': I4([0]), 'drawOrderGroups.objectSourcesCounts': I4([nm]), 'drawOrderGroups.objectSourcesTotalCounts': I4([nm]),
    'drawOrderGroups.maximumDrawOrders': U4([Math.max(...AK.do)]), 'drawOrderGroups.minimumDrawOrders': U4([Math.min(...AK.do)]),
    'drawOrderGroupObjects.types': new Uint32Array(nm), 'drawOrderGroupObjects.indices': I4(ORDER.map((_, i) => i)), 'drawOrderGroupObjects.selfIndices': fill(nm, -1),
  };
  return { moc, physics: physicsJson(), cdi: cdiJson(), expressions: expressionsJson(), meshes, attach: ATTACH };
}

export function physicsJson() {
  const arm = (i, side, reflect) => ({
    Id: 'PhysicsSetting' + i,
    Input: [
      { Source: { Target: 'Parameter', Id: 'ParamBodyAngleX' }, Weight: 60, Type: 'X', Reflect: false },
      { Source: { Target: 'Parameter', Id: 'ParamBodyAngleZ' }, Weight: 40, Type: 'Angle', Reflect: false },
      { Source: { Target: 'Parameter', Id: 'ParamAngleX' }, Weight: 15, Type: 'X', Reflect: false }],
    Output: [
      { Destination: { Target: 'Parameter', Id: 'ParamArm' + side + 'A' }, VertexIndex: 1, Scale: 14 * 0.5 / 3.0, Weight: 100, Type: 'Angle', Reflect: reflect },
      { Destination: { Target: 'Parameter', Id: 'ParamArm' + side + 'B' }, VertexIndex: 2, Scale: 18 * 0.7 / 4.0, Weight: 100, Type: 'Angle', Reflect: reflect }],
    Vertices: [
      { Position: { X: 0, Y: 0 }, Mobility: 1, Delay: 1, Acceleration: 1, Radius: 0 },
      { Position: { X: 0, Y: 9 }, Mobility: 0.93, Delay: 0.7, Acceleration: 1.2, Radius: 9 },
      { Position: { X: 0, Y: 16 }, Mobility: 0.9, Delay: 0.75, Acceleration: 1.4, Radius: 7 }],
    Normalization: { Position: { Minimum: -10, Default: 0, Maximum: 10 }, Angle: { Minimum: -10, Default: 0, Maximum: 10 } },
  });
  const settings = [arm(1, 'R', false), arm(2, 'L', true)];
  return { Version: 3, Meta: { PhysicsSettingCount: 2, TotalInputCount: 6, TotalOutputCount: 4, VertexCount: 6, Fps: 60,
    EffectiveForces: { Gravity: { X: 0, Y: -1 }, Wind: { X: 0, Y: 0 } },
    PhysicsDictionary: [{ Id: 'PhysicsSetting1', Name: 'Arm R' }, { Id: 'PhysicsSetting2', Name: 'Arm L' }] }, PhysicsSettings: settings };
}
export function cdiJson() {
  return { Version: 3, Parameters: PARAMS.map((p) => ({ Id: p[0], GroupId: '', Name: p[4] })), ParameterGroups: [], Parts: PARTS.map((p) => ({ Id: p[0], Name: p[2] })) };
}
export function expressionsJson() {
  const out = {};
  for (const [n, vals] of Object.entries(EXPRESSIONS)) out[n] = { Type: 'Live2D Expression', FadeInTime: 0.25, FadeOutTime: 0.25, Parameters: vals.map(([Id, Value, Blend]) => ({ Id, Value, Blend })) };
  return out;
}
export function model3Json(textures) {
  return { Version: 3, FileReferences: { Moc: NAME + '.moc3', Textures: textures, DisplayInfo: NAME + '.cdi3.json', Physics: NAME + '.physics3.json',
    Expressions: Object.keys(EXPRESSIONS).map((n) => ({ Name: n, File: 'expressions/' + n + '.exp3.json' })) },
    Groups: [{ Target: 'Parameter', Name: 'EyeBlink', Ids: ['ParamEyeLOpen', 'ParamEyeROpen'] }, { Target: 'Parameter', Name: 'LipSync', Ids: ['ParamMouthOpenY'] }],
    HitAreas: [{ Id: 'face', Name: 'Head' }, { Id: 'chest', Name: 'Body' }] };
}

// ------------------------------------------------------------------ .moc3 writer (v1 layout, as moc3lib.py)
const COUNT_KEYS = ['parts', 'deformers', 'warpDeformers', 'rotationDeformers', 'artMeshes', 'parameters', 'partKeyforms',
  'warpDeformerKeyforms', 'rotationDeformerKeyforms', 'artMeshKeyforms', 'keyformPositions', 'keyformBindingIndices',
  'keyformBindings', 'parameterBindings', 'keys', 'uvs', 'positionIndices', 'drawableMasks', 'drawOrderGroups', 'drawOrderGroupObjects'];
export function writeMoc3(moc, schema) {
  // schema: [[name, dtype, countKey], ...] in file order (DummyTuber's reader SCHEMA)
  const counts = moc.counts;
  const COUNT_OFF = 0x7c0, CANVAS_OFF = 0x840, TABLE_OFF = 0x40, DATA_OFF = 0x880, N_EMPTY = 12;
  const chunks = [];
  let size = DATA_OFF;
  const header = new Uint8Array(DATA_OFF);
  const hv = new DataView(header.buffer);
  header.set([77, 79, 67, 51], 0); header[4] = moc.version || 1;
  COUNT_KEYS.forEach((k, i) => hv.setUint32(COUNT_OFF + 4 * i, counts[k] || 0, true));
  const c = moc.canvas;
  [c.ppu, c.originX, c.originY, c.width, c.height].forEach((v, i) => hv.setFloat32(CANVAS_OFF + 4 * i, v, true));
  header[CANVAS_OFF + 20] = c.flags || 0;
  const offs = [COUNT_OFF, CANVAS_OFF];
  const pad = () => { if (size % 64) { chunks.push(new Uint8Array(64 - size % 64)); size += 64 - size % 64; } };
  const enc = new TextEncoder();
  for (const [name, dt, ck] of schema) {
    const n = counts[ck];
    pad(); offs.push(size);
    let bytes;
    if (dt === 'id') {
      bytes = new Uint8Array(64 * n);
      moc[name].forEach((s, k) => { const b = enc.encode(s); if (b.length >= 64) throw new Error('id too long: ' + s); bytes.set(b, 64 * k); });
    } else if (dt === 'rt') bytes = new Uint8Array(8 * n);
    else {
      const T = { i4: Int32Array, u4: Uint32Array, f4: Float32Array, u2: Uint16Array, u1: Uint8Array }[dt];
      const a = T.from(moc[name]);
      if (a.length !== n) throw new Error(name + ': ' + a.length + ' != ' + n);
      bytes = new Uint8Array(a.buffer, a.byteOffset, a.byteLength);       // little-endian on every browser platform
    }
    chunks.push(bytes); size += bytes.length;
  }
  pad();
  const end = size;
  for (let i = 0; i < N_EMPTY; i++) offs.push(end);
  offs.forEach((v, i) => hv.setUint32(TABLE_OFF + 4 * i, v, true));
  const out = new Uint8Array(end);
  out.set(header, 0);
  let p = DATA_OFF;
  for (const ch of chunks) { out.set(ch, p); p += ch.length; }
  return out;
}

// ------------------------------------------------------------------ zip (stored, no compression needed for PNGs)
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(b) { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
export function zip(files) {   // files: [[path, Uint8Array]]
  const enc = new TextEncoder(), parts = [], central = [];
  let off = 0;
  for (const [path, data] of files) {
    const nm = enc.encode(path), crc = crc32(data);
    const h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true);
    h.setUint32(14, crc, true); h.setUint32(18, data.length, true); h.setUint32(22, data.length, true); h.setUint16(26, nm.length, true);
    parts.push(new Uint8Array(h.buffer), nm, data);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true);
    c.setUint32(16, crc, true); c.setUint32(20, data.length, true); c.setUint32(24, data.length, true); c.setUint16(28, nm.length, true);
    c.setUint32(42, off, true);
    central.push(new Uint8Array(c.buffer), nm);
    off += 30 + nm.length + data.length;
  }
  const csize = central.reduce((s, b) => s + b.length, 0);
  const e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true);
  e.setUint32(12, csize, true); e.setUint32(16, off, true);
  return new Blob([...parts, ...central, new Uint8Array(e.buffer)], { type: 'application/zip' });
}
