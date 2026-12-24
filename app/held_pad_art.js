// The controller the avatar holds, and the two hands around it. It's tipped toward us: the avatar looks at it from the top of the
// picture, so the face buttons, sticks and touchpad are upside down and swapped, and the shoulder buttons and triggers are at the bottom.
// Units: the controller is about 220 wide with its middle at 0, 0. Hands are drawn once, for the right of the picture, and mirrored.
// Thumbs, index and middle fingers move; the ring and little fingers stay around the grip.
// There are two kinds: a robot's, in the style of CrashDummyVillain, and a human's in any skin tone.
const GOLD = '#f8c51c';
export const WRIST = [160, 24];
export const FACE = { triangle: [0, -1, '#3fd6a4'], circle: [1, 0, '#ff5d6c'], cross: [0, 1, '#6c9cff'], square: [-1, 0, '#f08ad8'] };
export const DPAD = { up: [0, -1, '#e8eeff'], right: [1, 0, '#e8eeff'], down: [0, 1, '#e8eeff'], left: [-1, 0, '#e8eeff'] };
// side: 1 is the right of the picture, the avatar's left hand
export const HANDS = [{ side: 1, stick: 'l', trigger: 'l2', bumper: 'l1', click: 'l3', keys: DPAD }, { side: -1, stick: 'r', trigger: 'r2', bumper: 'r1', click: 'r3', keys: FACE }];

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const mix = (a, b, t) => { const x = rgb(a), y = rgb(b); return '#' + x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, '0')).join(''); };
const lerp = (a, b, t) => a + (b - a) * t;

export function skinOf(kind, tone) {
  if (kind === 'robot') return { robot: true, ink: '#0c0b0d', base: '#343539', shade: '#1f2023', light: '#5c5e65', plate: GOLD, plateShade: '#c98614', plateLight: '#ffe683', joint: '#4a4b51' };
  const base = /^#[0-9a-f]{6}$/i.test(tone || '') ? tone : '#f1c7a5', [r, g, b] = rgb(base), dark = (r * 0.3 + g * 0.59 + b * 0.11) < 110;
  return { robot: false, ink: mix(base, '#1d0a08', dark ? 0.82 : 0.86), base, shade: mix(base, dark ? '#1a0508' : '#a03c3c', dark ? 0.34 : 0.27), light: mix(base, '#fff4e6', dark ? 0.16 : 0.45), nail: mix(base, '#ffc9cc', dark ? 0.4 : 0.55), nailLight: mix(base, '#ffffff', 0.75) };
}

export function drawHeldPad(g, s, press, skin, elbows) {
  g.lineJoin = g.lineCap = 'round';
  const path = (d) => new Path2D(d);
  const paint = (p, fill, width = 2.6, line = '#0c0b0d') => { g.fillStyle = fill; g.fill(p); if (width) { g.strokeStyle = line; g.lineWidth = width; g.stroke(p); } };
  const inside = (p, fn) => { g.save(); g.clip(p); fn(); g.restore(); };
  const down = (y0, y1, ...colors) => { const f = g.createLinearGradient(0, y0, 0, y1); colors.forEach((c, n) => f.addColorStop(n / (colors.length - 1), c)); return f; };
  const oval = (x, y, rx, ry = rx, turn = 0) => { const p = new Path2D(); p.ellipse(x, y, rx, ry, turn, 0, Math.PI * 2); return p; };
  const box = (x, y, w, h, r) => { const p = new Path2D(); p.roundRect(x, y, w, h, r); return p; };

  // ---- limbs: a tube along a line. An arm is a plain curve; a finger has straight bones that meet at two joints
  function curve(p) {
    const at = (t) => { const u = 1 - t, k = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t]; return [0, 1].map((i) => p.reduce((n, q, j) => n + q[i] * k[j], 0)); };
    const angle = (t) => { const a = at(Math.max(0, t - 0.01)), b = at(Math.min(1, t + 0.01)); return Math.atan2(b[1] - a[1], b[0] - a[0]); };
    return { at, angle };
  }
  function bones(p) {
    const long = [0, 1, 2].map((i) => Math.hypot(p[i + 1][0] - p[i][0], p[i + 1][1] - p[i][1])), all = long[0] + long[1] + long[2];
    const joints = [long[0] / all, (long[0] + long[1]) / all], ends = [0, ...joints, 1];
    const sharp = (t) => { const i = t < joints[0] ? 0 : t < joints[1] ? 1 : 2, k = (t - ends[i]) / (ends[i + 1] - ends[i] || 1); return [0, 1].map((n) => lerp(p[i][n], p[i + 1][n], k)); };
    const at = (t) => { const d = Math.min(0.1, t, 1 - t), p = [0, 0]; for (let i = -4; i <= 4; i++) { const q = sharp(t + d * i / 4), k = (5 - Math.abs(i)) / 25; p[0] += q[0] * k; p[1] += q[1] * k; } return p; };      // rounds the bends
    const angle = (t) => { const a = at(Math.max(0, t - 0.03)), b = at(Math.min(1, t + 0.03)); return Math.atan2(b[1] - a[1], b[0] - a[0]); };
    return { at, angle, joints };
  }
  const width = (c, r0, r1, t) => lerp(r0, r1, t) * (c.joints ? 0.95 + c.joints.reduce((n, j) => n + 0.1 * Math.exp(-(((t - j) / 0.07) ** 2)), 0) : 1);      // a little thicker at the joints
  function tube(c, r0, r1, from = 0, to = 1, shift = 0, scale = 1) {
    const p = new Path2D(), N = 36, one = [], two = [], r = (t) => width(c, r0, r1, t) * scale;
    for (let i = 0; i <= N; i++) {
      const t = lerp(from, to, i / N), [x, y] = c.at(t), a = c.angle(t), nx = -Math.sin(a), ny = Math.cos(a), w = r(t), m = shift * w;
      one.push([x + nx * (w + m), y + ny * (w + m)]); two.push([x - nx * (w - m), y - ny * (w - m)]);
    }
    one.forEach(([x, y], i) => p[i ? 'lineTo' : 'moveTo'](x, y));
    if (to === 1) { const [x, y] = c.at(1), a = c.angle(1), w = r(1), m = shift * w; p.ellipse(x - Math.sin(a) * m, y + Math.cos(a) * m, w * 1.05, w, a, Math.PI / 2, -Math.PI / 2, true); }
    two.reverse().forEach(([x, y]) => p.lineTo(x, y));
    if (from === 0) { const [x, y] = c.at(0), a = c.angle(0), w = r(0), m = shift * w; p.ellipse(x - Math.sin(a) * m, y + Math.cos(a) * m, w * 0.7, w, a, -Math.PI / 2, -Math.PI * 1.5, true); }
    p.closePath(); return p;
  }
  // a shadow or shine that fades out toward the back of the hand
  const fade = (color, [x0, y0], [x1, y1]) => { const f = g.createLinearGradient(x0, y0, x1, y1); f.addColorStop(0.1, color + '00'); f.addColorStop(1, color); return f; };
  function finger(points, r0, r1, soft = [0.1, 0.3]) {      // soft: where the lines of a human finger begin
    const c = bones(points), [j1, j2] = c.joints, all = tube(c, r0, r1), under = Math.cos(c.angle(0.5)) < 0 ? 1 : -1;      // which side is the lower one
    if (skin.robot) {
      paint(all, skin.base, 2.8, skin.ink);
      const plate = (a, b) => {
        const p = tube(c, r0, r1, a, b, 0, 0.96); paint(p, skin.plate, 1.5, skin.plate);
        inside(p, () => { paint(tube(c, r0, r1, 0, 1, -under * 0.95), skin.plateShade, 0); paint(tube(c, r0, r1, 0.02, 0.98, under * 0.5, 0.24), skin.plateLight, 0); });
        g.strokeStyle = skin.ink; g.lineWidth = 2.2; g.stroke(p);
      };
      const gap = 0.055; plate(0.08, j1 - gap); plate(j1 + gap, j2 - gap); plate(j2 + gap, 1);
      for (const j of [j1, j2]) {
        const [x, y] = c.at(j), a = c.angle(j), w = lerp(r0, r1, j); paint(oval(x, y, w * 0.4, w * 0.72, a), skin.joint, 1.8, skin.ink); paint(oval(x - 1, y - 2, w * 0.13, w * 0.28, a), skin.light, 0);
      }
    } else {
      paint(all, skin.base, 1.5, skin.base);
      inside(all, () => { paint(all, fade(skin.shade, c.at(soft[0] + 0.1), c.at(soft[1] + 0.2)), 0); g.translate(0, -r0 * 0.55); paint(all, skin.base, 1.5, skin.base); });
      nail(c, r1, under);
      g.strokeStyle = fade(skin.ink, c.at(soft[0]), c.at(soft[1])); g.lineWidth = 2.4; g.stroke(all);      // the lines end softly at the knuckles
    }
    return all;
  }
  function nail(c, r, under) {
    const [x, y] = c.at(0.97), a = c.angle(0.97);
    g.save(); g.translate(x, y); g.rotate(a); g.scale(1, under);
    const p = new Path2D(); p.moveTo(-r * 0.75, r * 0.05); p.quadraticCurveTo(-r * 0.7, r * 0.72, r * 0.15, r * 0.68); p.quadraticCurveTo(r * 1.15, r * 0.6, r * 1.1, 0); p.quadraticCurveTo(r * 0.9, -r * 0.42, r * 0.1, -r * 0.42); p.quadraticCurveTo(-r * 0.68, -r * 0.42, -r * 0.75, r * 0.05); p.closePath();
    paint(p, skin.nail, 1.1, skin.ink); paint(oval(r * 0.2, r * 0.3, r * 0.5, r * 0.13), skin.nailLight, 0); g.restore();
  }

  // ---- the hand behind the controller, with the thumb on the stick or, while a button is down, on that
  function arm(hand, elbow) {
    const [wx, wy] = WRIST, a = Math.atan2(elbow[1] - wy, elbow[0] - wx);
    if (elbows.own) return a;
    const c = curve([[wx - 26, wy - 12], [lerp(wx, elbow[0], 0.33), lerp(wy, elbow[1], 0.33)], [lerp(wx, elbow[0], 0.66), lerp(wy, elbow[1], 0.66)], elbow]);
    const p = tube(c, 25, 46); paint(p, skin.robot ? skin.plate : skin.base, 2.8, skin.ink);
    inside(p, () => paint(tube(c, 25, 46, 0, 1, 1.05), skin.robot ? skin.plateShade : fade(skin.shade, [wx, wy], c.at(0.4)), 0));
    if (skin.robot) { const m = tube(c, 25, 46, 0, 1, -0.1, 0.34); paint(m, skin.base, 2.2, skin.ink); }
    return a;
  }
  function cuff(a) {             // where the robot's hand meets the forearm
    if (!skin.robot) return;
    g.save(); g.translate(...WRIST); g.rotate(a); g.scale(1.45, 1.75);
    const p = path('M-12 -20 Q 0 -24 13 -21 Q 18 0 13 21 Q 0 24 -12 20 Q -8 0 -12 -20 Z'); paint(p, down(-22, 22, skin.light, skin.base, skin.shade), 1.8, skin.ink);
    g.strokeStyle = skin.ink; g.lineWidth = 1.1; g.beginPath(); g.moveTo(2, -22); g.quadraticCurveTo(7, 0, 2, 22); g.stroke(); g.restore();
  }
  const PALM = path('M120 -56 L 141 -37 C 148 -28 152 -16 154 0 C 157 32 153 56 140 71 C 134 82 122 88 108 84 L 92 66 L 92 -24 C 96 -40 104 -50 120 -56 Z');
  function behind() {            // the palm, and the two fingers that stay where they are
    paint(PALM, skin.base, skin.robot ? 2.8 : 0, skin.ink);
    if (!skin.robot) { g.strokeStyle = skin.ink; g.lineWidth = 2.6; g.stroke(path('M92 -20 L 92 -24 C 93 -32 95 -38 99 -43')); }      // between the thumb and the controller
    finger([[133, 54], [117, 78], [98, 83], [84, 79]], 11.5, 8.5, [0.3, 0.45]);
    finger([[138, 38], [122, 61], [101, 67], [80, 63]], 12.5, 9, [0.3, 0.45]);
  }

  // ---- the controller
  const SHELL = path('M-44 -32 L 44 -32 C 51 -32 54 -38 62 -39 C 80 -42 97 -38 104 -27 C 111 -14 114 4 111 19 C 109 33 105 42 98 48 L 63 48 C 61 39 59 32 54 29 C 40 31 20 37 0 37 C -20 37 -40 31 -54 29 C -59 32 -61 39 -63 48 L -98 48 C -105 42 -109 33 -111 19 C -114 4 -111 -14 -104 -27 C -97 -38 -80 -42 -62 -39 C -54 -38 -51 -32 -44 -32 Z');
  function shell() {
    paint(SHELL, down(-40, 48, '#ffffff', '#eef0f5', '#b4bac8'), 3);
    inside(SHELL, () => paint(path('M-120 60 L -120 12 C -100 -4 -66 -4 -56 13 L -46 17 L 46 17 L 56 13 C 66 -4 100 -4 120 12 L 120 60 Z'), down(0, 48, '#dfe3eb', '#a2a9b9'), 1.4, '#7d8495'));       // the front edge
    // the touchpad, with the light below it
    paint(path('M-42 -28 L 42 -28 L 46 8 Q 46 16 39 16 L -39 16 Q -46 16 -46 8 Z'), '#101116', 2.4);
    const lit = s.buttons.includes('touchpad'), pad = path('M-41 -27 L 41 -27 L 44 3 Q 44 9 38 9 L -38 9 Q -44 9 -44 3 Z');
    paint(pad, lit ? down(-27, 9, '#8fb6e8', '#4d6f9f') : down(-27, 9, '#565b68', '#2b2d35'), 1.4);
    inside(pad, () => paint(path('M-50 -40 L -8 -40 L -30 20 L -60 20 Z'), '#ffffff14', 0));
    g.save(); g.translate(0, -9); g.scale(1, 0.72); paint(oval(0, 0, 11), GOLD, 2);
    for (const a of ['M0 0 L 0 -10 A 10 10 0 0 1 10 0 Z', 'M0 0 L 0 10 A 10 10 0 0 1 -10 0 Z']) paint(path(a), '#0c0b0d', 0); g.restore();
    const on = s.buttons.includes('ps');
    paint(path('M-43 19 L 43 19 L 38 27 L 0 32 L -38 27 Z'), on ? '#5fa0ff99' : '#5fa0ff40', 0);
    paint(path('M-40 20.5 L 40 20.5 Q 41 23 36 24.5 L 0 29 L -36 24.5 Q -41 23 -40 20.5 Z'), on ? '#ffffff' : '#6aa8ff', 1.2, '#1d3f78');
    paint(box(-7, 31.5, 14, 3.6, 1.8), '#0c0d10', 1, '#6a7080');
    for (const [x, name] of [[53, 'share'], [-53, 'options']]) paint(box(x - 3.2, -12, 6.4, 11, 3.2), s.buttons.includes(name) || (name === 'share' && s.buttons.includes('create')) ? GOLD : '#4a4e5a', 1.6);
  }
  // where a face or direction button is, for the right of the picture. The far side of the controller is at the bottom.
  const spot = ({ side, keys }, name) => [77 - side * keys[name][0] * 13, -21 - keys[name][1] * 7];
  const stickAt = ({ side, stick, click }) => [37 - side * s[stick + 'x'] * 6, -43 - s[stick + 'y'] * 4 + (s.buttons.includes(click) ? 3 : 0)];
  function top(hand) {           // the buttons and the stick
    paint(oval(77, -21, 28, 15.5), down(-37, -5, '#3b3e48', '#1d1e24'), 2);
    for (const name of [...Object.keys(hand.keys)].sort((a, b) => spot(hand, a)[1] - spot(hand, b)[1])) {
      const [x, y] = spot(hand, name), on = s.buttons.includes(name), color = hand.keys[name][2], face = hand.keys === FACE, dy = on ? 1 : -1.4;
      if (on) { const f = g.createRadialGradient(x, y, 2, x, y, 22); f.addColorStop(0, color); f.addColorStop(1, color + '00'); paint(oval(x, y, 22), f, 0); }
      paint(oval(x, y + 1.2, 8, 5.4), '#0c0d10', 0); paint(oval(x, y + dy, 7.6, 5), on ? color : down(y - 6, y + 4, '#6a6e7b', '#3a3d47'), 1.4);
      g.save(); g.translate(x, y + dy); g.scale(hand.side, 0.68); g.strokeStyle = on ? '#ffffff' : color; g.lineWidth = 1.5;
      g.stroke(path(face ? { triangle: 'M-3.6 -2.4 L 3.6 -2.4 L 0 3.8 Z', circle: 'M3.6 0 A 3.6 3.6 0 1 1 -3.6 0 A 3.6 3.6 0 1 1 3.6 0', cross: 'M-3 -3 L 3 3 M3 -3 L -3 3', square: 'M-3 -3 L 3 -3 L 3 3 L -3 3 Z' }[name]
        : { up: 'M-2.6 -1.4 L 0 2 L 2.6 -1.4', down: 'M-2.6 1.4 L 0 -2 L 2.6 1.4', left: 'M-1.4 -2.6 L 2 0 L -1.4 2.6', right: 'M1.4 -2.6 L -2 0 L 1.4 2.6' }[name])); g.restore();
    }
    const [x, y] = stickAt(hand), sunk = s.buttons.includes(hand.click);
    paint(oval(39, -31, 13, 6.5), '#17181c', 2);
    paint(path(`M31 -31 L ${x - 6} ${y + 3} L ${x + 6} ${y + 3} L 47 -31 Q 39 -26 31 -31 Z`), '#2a2b31', 2);
    paint(oval(x, y + 2, 12.5, 7.5), '#121317', 2); paint(oval(x, y, 12.5, 7.2), sunk ? GOLD : '#3b3d46', 2); paint(oval(x, y, 8, 4.2), sunk ? '#d8950f' : '#24252b', 0);
  }
  function shoulder(hand) {      // the shoulder button, and the trigger below it
    const b = (press[hand.bumper] || 0) / 2, t = (press[hand.trigger] || 0) / 2;       // 0, half or fully down
    const color = (n, y0, y1) => down(y0, y1, mix('#7a7f8d', '#ffe683', n), mix('#41444e', GOLD, n), mix('#24252b', '#d8950f', n));
    paint(path('M60 10 C 60 2 72 -1 84 0 C 97 1 102 8 101 20 L 99 44 C 97 56 90 61 80 61 C 69 61 64 55 63 44 Z'), '#17181c', 2.2);
    g.save(); g.translate(0, t * 1.5); g.translate(80, 23); g.scale(1 - t * 0.04, 1 - t * 0.26); g.translate(-80, -23);
    paint(path('M64 23 Q 81 27 98 23 L 96 43 C 94 54 89 58 80 58 C 71 58 67 53 66 43 Z'), color(t, 22, 58), 2.2);
    paint(path('M69 28 Q 81 31 93 28 L 92 34 Q 81 37 70 34 Z'), '#ffffff2e', 0); g.restore();
    g.save(); g.translate(0, b * 3.5);
    paint(path('M62 11 C 63 5 73 2 84 3 C 94 4 99 9 99 16 Q 99 20 95 20.5 Q 80 23 66 20.5 Q 62 20 62 16 Z'), color(b, 3, 22), 2.2);
    paint(path('M67 10 C 72 6 86 5 93 10 L 93 12 C 84 8 74 9 67 12.5 Z'), '#ffffff3a', 0); g.restore();
  }

  // ---- the fingers that move: the thumb on the stick or a button, the index finger on the shoulder button, the middle one on the trigger
  // The index and middle fingers have three frames each: idle, pressing, holding. Letting go plays them in reverse.
  const INDEX = [[[141, 0], [122, 16], [103, 16], [82, 9]], [[141, 1], [122, 18], [103, 21], [81, 15]], [[141, 2], [121, 21], [101, 26], [78, 21]]];
  const MIDDLE = [[[142, 26], [123, 42], [103, 44], [80, 37]], [[142, 27], [123, 45], [103, 49], [80, 43]], [[142, 28], [122, 49], [101, 56], [79, 51]]];
  const COVER = path('M122 -40 L 126 -50 L 141 -37 C 148 -28 152 -16 154 0 C 157 32 153 56 140 71 C 134 77 128 79 122 79 C 134 62 138 44 137 24 C 136 4 130 -14 120 -26 Z');
  function thumb(hand) {
    const key = s.buttons.find((b) => hand.keys[b]), at = key ? spot(hand, key) : stickAt(hand);
    const now = key ? [at[0] - 1, at[1] - 6, 110, -57] : [at[0] + 3, at[1] - 8, 105, -60];
    const t = press['thumb' + hand.side] || (press['thumb' + hand.side] = now); now.forEach((v, n) => { t[n] = lerp(t[n], v, press.fast); });
    // two bones between the thumb's base and its tip: where they meet follows from their lengths, with the joint on the upper side.
    // They look shorter while the thumb points toward us, at a near button, so it never folds up
    const [tx, ty, bx, by] = t, far = Math.max(12, Math.hypot(tx - bx, ty - by)), all = Math.max(48, far * 1.1), one = all * 0.52, two = all * 0.48, ux = (tx - bx) / far, uy = (ty - by) / far;
    const along = (one * one - two * two + far * far) / (2 * far), up = Math.sqrt(Math.max(0, one * one - along * along));
    const joint = [bx + ux * along - uy * up, by + uy * along + ux * up], big = skin.robot ? 0.88 : 1;
    const points = hand.thumb = [[128, -28], [bx, by], joint, [tx, ty]];
    finger(points, 16 * big, 10 * big, key ? [0.44, 0.58] : [0.34, 0.5]);
    if (!skin.robot) paint(tube(bones(points), 16, 10, 0, key ? 0.54 : 0.36, 0, key ? 1.08 : 0.92), skin.base, 0);       // no lines where a bent thumb overlaps itself
    if (skin.robot) { paint(oval(127, -36, 13, 14), skin.joint, 2.6, skin.ink); paint(oval(123, -41, 4.5, 5.5), skin.light, 0); }
  }
  function edge(hand) {          // one line along the outside of the thumb and the hand
    const c = bones(hand.thumb), p = path('M119 88.5 Q 132 85 140 71 C 153 56 157 32 154 0 C 152 -16 148 -28 143 -36');
    for (let t = 0.08; t < 0.6; t += 0.03) { const [x, y] = c.at(t), a = c.angle(t), w = width(c, 16, 10, t); p.lineTo(x - Math.sin(a) * w, y + Math.cos(a) * w); }
    g.strokeStyle = skin.ink; g.lineWidth = 2.7; g.stroke(p);
  }
  function front(hand) {
    if (!skin.robot) paint(COVER, skin.base, 0);
    finger(MIDDLE[press[hand.trigger] || 0], 13.5, 9.5);
    finger(INDEX[press[hand.bumper] || 0], 13, 9.2);
    // the back of the hand runs over where the fingers begin
    if (skin.robot) {
      const p = path('M130 -48 C 145 -32 152 -10 152 14 C 153 42 149 58 139 70 L 129 65 C 138 42 138 2 122 -28 Z');
      paint(p, skin.plate, 0); inside(p, () => { paint(path('M140 90 C 150 60 150 0 134 -50 L 170 -50 L 170 90 Z'), skin.plateShade, 0); paint(path('M129 -38 C 141 -18 145 6 144 34 L 140 34 C 141 8 137 -14 126 -33 Z'), skin.plateLight, 0); });
      g.strokeStyle = skin.ink; g.lineWidth = 2.6; g.stroke(p);
      for (const [x, y, a] of [[131, -3, 0.2], [136, 22, 0], [134, 45, -0.25], [128, 63, -0.5]]) { paint(oval(x, y, 6, 8.5, a), skin.joint, 2, skin.ink); paint(oval(x - 1.5, y - 2.5, 1.7, 3, a), '#8a8c94', 0); }
    } else edge(hand);
  }

  const each = (fn) => HANDS.forEach((hand) => { g.save(); g.scale(hand.side, 1); fn(hand); g.restore(); });
  const at = {};
  each((hand) => { const e = elbows[hand.side]; at[hand.side] = arm(hand, [e[0] * hand.side, e[1]]); behind(); });
  shell();
  each((hand) => { top(hand); shoulder(hand); thumb(hand); front(hand); cuff(at[hand.side]); });
}
