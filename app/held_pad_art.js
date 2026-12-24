// The controller the avatar holds, and the two hands around it. We see the controller's back, as its buttons face the avatar.
// Units: the controller is about 220 wide with its middle at 0, 0. A hand is about 0.8 of that high, as in life, and its wrist well outside it. Hands are drawn once, for the right of the picture, and mirrored.
// There are two kinds: a robot's, in the style of CrashDummyVillain, and a human's in any skin tone.
const GOLD = '#f8c51c', WHITE = '#f3f4f8';
export const WRIST = [190, 52];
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
  function tube(c, r0, r1, from = 0, to = 1, shift = 0, scale = 1) {
    const p = new Path2D(), N = 36, one = [], two = [], r = (t) => lerp(r0, r1, t) * scale * (c.joints ? 0.95 + c.joints.reduce((n, j) => n + 0.1 * Math.exp(-(((t - j) / 0.07) ** 2)), 0) : 1);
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
  function finger(points, r0, r1, outline = true) {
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
      inside(all, () => { paint(all, fade(skin.shade, c.at(0.2), c.at(0.5)), 0); g.translate(0, -r0 * 0.55); paint(all, skin.base, 1.5, skin.base); });
      nail(c, r1, under);
      if (outline) { g.strokeStyle = fade(skin.ink, c.at(0.1), c.at(0.3)); g.lineWidth = 2.4; g.stroke(all); }      // the lines end softly at the knuckles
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
    const c = curve([[wx, wy], [lerp(wx, elbow[0], 0.33), lerp(wy, elbow[1], 0.33)], [lerp(wx, elbow[0], 0.66), lerp(wy, elbow[1], 0.66)], elbow]);
    const p = tube(c, 36, 50); paint(p, skin.robot ? skin.plate : skin.base, 2.8, skin.ink);
    inside(p, () => paint(tube(c, 36, 50, 0, 1, 1.05), skin.robot ? skin.plateShade : fade(skin.shade, [wx, wy], c.at(0.4)), 0));
    if (skin.robot) { const m = tube(c, 36, 50, 0, 1, -0.1, 0.34); paint(m, skin.base, 2.2, skin.ink); }
    return a;
  }
  function cuff(a) {             // where the robot's hand meets the forearm
    if (!skin.robot) return;
    g.save(); g.translate(...WRIST); g.rotate(a); g.scale(1.45, 1.75);
    const p = path('M-12 -20 Q 0 -24 13 -21 Q 18 0 13 21 Q 0 24 -12 20 Q -8 0 -12 -20 Z'); paint(p, down(-22, 22, skin.light, skin.base, skin.shade), 1.8, skin.ink);
    g.strokeStyle = skin.ink; g.lineWidth = 1.1; g.beginPath(); g.moveTo(2, -22); g.quadraticCurveTo(7, 0, 2, 22); g.stroke(); g.restore();
  }
  const PALM = path('M112 -30 C 114 -38 118 -42 124 -41 C 150 -32 176 -8 199 18 L 182 87 C 166 98 150 100 132 96 C 104 94 92 78 88 50 Z');
  function behind(hand) {
    const { side, stick, keys, click } = hand, x = -side * s[stick + 'x'], y = s[stick + 'y'], key = s.buttons.find((b) => keys[b]);
    paint(PALM, skin.base, skin.robot ? 2.8 : 0, skin.ink);
    if (!skin.robot) { g.strokeStyle = skin.ink; g.lineWidth = 2.6; g.stroke(path('M124 95 C 150 101 166 98 182 87 M199 18 C 176 -8 150 -32 124 -41')); }
    // buttons that stand up over the edge
    for (const [name, [bx, by, color]] of Object.entries(keys)) {
      const lit = s.buttons.includes(name), cx = 76 - side * bx * 10, cy = -31 + by * 2 + (lit ? 2.5 : 0);
      if (lit) { const f = g.createRadialGradient(cx, cy, 2, cx, cy, 24); f.addColorStop(0, color); f.addColorStop(1, color + '00'); paint(oval(cx, cy, 24), f, 0); }
      paint(box(cx - 6, cy - 4, 12, 10, 4), lit ? color : '#3a3c44', 2);
    }
    const sunk = s.buttons.includes(click) ? 4 : 0, cx = 41 + x * 7, cy = -42 + y * 3 + sunk;
    paint(path(`M34 -24 L ${cx - 6} ${cy + 3} L ${cx + 6} ${cy + 3} L 48 -24 Z`), '#1c1d21', 2);
    paint(box(cx - 17, cy - 4, 34, 11, 5.5), sunk ? GOLD : '#2a2b31', 2.4); paint(box(cx - 13, cy - 2, 26, 3, 1.5), sunk ? '#fff0b0' : '#5a5d68', 0);
    const to = key ? [74 - side * keys[key][0] * 10, -39 + keys[key][1] * 2] : [cx + 1, cy - 9], base = key ? [107, -53] : [100, -55], now = [...to, ...base];
    const t = press['thumb' + side] || (press['thumb' + side] = now); now.forEach((v, n) => { t[n] = lerp(t[n], v, press.fast); });
    // two bones between the thumb's base and its tip: where they meet follows from their lengths, with the joint on the upper side.
    // They look shorter while the thumb points away from us, at a near button, so it never folds up
    const [tx, ty, bx, by] = t, far = Math.max(12, Math.hypot(tx - bx, ty - by)), all = Math.max(42, far * 1.16), one = all * 0.56, two = all * 0.44, ux = (tx - bx) / far, uy = (ty - by) / far;
    const along = (one * one - two * two + far * far) / (2 * far), up = Math.sqrt(Math.max(0, one * one - along * along));
    const joint = [bx + ux * along - uy * up, by + uy * along + ux * up], thumb = [[124, -10], [bx, by], joint, [tx, ty]];
    if (skin.robot) { finger(thumb, 14, 9.5); paint(oval(126, -18, 14, 15), skin.joint, 2.6, skin.ink); paint(oval(122, -24, 4.5, 5.5), skin.light, 0); }
    else {                       // one outline around the hand and the thumb: the line goes first, the skin over it
      g.strokeStyle = skin.ink; g.lineWidth = 5; g.stroke(tube(bones(thumb), 17, 10));
      paint(PALM, skin.base, 0); finger(thumb, 17, 10, false);
    }
  }

  // ---- the controller
  const SHELL = path('M-66 -28 C -40 -31 40 -31 66 -28 C 90 -31 104 -20 109 2 C 113 24 117 52 108 70 C 102 82 86 80 78 66 C 72 56 66 46 54 42 C 36 37 20 44 0 44 C -20 44 -36 37 -54 42 C -66 46 -72 56 -78 66 C -86 80 -102 82 -108 70 C -117 52 -113 24 -109 2 C -104 -20 -90 -31 -66 -28 Z');
  function shell() {
    paint(SHELL, down(-30, 76, '#ffffff', '#e4e7ef', '#a9afbf'), 3);
    inside(SHELL, () => {
      paint(path('M-46 -40 L 46 -40 C 45 -12 42 18 48 60 L -48 60 C -42 18 -45 -12 -46 -40 Z'), down(-30, 46, '#f2f4f9', '#c4c9d6', '#9198a9'), 0);
      for (const x of [-1, 1]) { g.strokeStyle = '#7d8495'; g.lineWidth = 1.5; g.stroke(path(`M${x * 46} -40 C ${x * 45} -12 ${x * 42} 18 ${x * 48} 60`)); }
    });
    paint(path('M-31 -31 L 31 -31 L 27 -22 Q 26 -20 23 -20 L -23 -20 Q -26 -20 -27 -22 Z'), '#17181c', 2.2);
    const lit = s.buttons.includes('touchpad') || s.buttons.includes('ps');
    for (const n of [5, 2.5]) paint(box(-20 - n, -28 - n, 40 + n * 2, 4 + n * 2, 2 + n), lit ? '#5fa0ff66' : '#5fa0ff2b', 0);
    paint(box(-20, -28, 40, 4, 2), lit ? '#ffffff' : '#79b2ff', 0);
    paint(box(-7, -13, 14, 6, 3), '#0c0d10', 1.6, '#6a7080');
    for (const x of [-35, -31.5, -28]) paint(box(x, -15, 1.8, 7, 0.9), '#5a6070', 0);
    for (const x of [29, 34]) paint(oval(x, -11.5, 1.7), '#5fa0ff', 0);
    paint(oval(0, 17, 10.5), GOLD, 2.2); for (const a of ['M0 17 L 0 7.5 A 9.5 9.5 0 0 1 9.5 17 Z', 'M0 17 L 0 26.5 A 9.5 9.5 0 0 1 -9.5 17 Z']) paint(path(a), '#0c0b0d', 0);
  }
  function shoulder(hand) {      // the shoulder button, and the trigger below it
    const b = press[hand.bumper] || 0, t = s[hand.trigger];
    const color = (n, y0, y1) => down(y0, y1, mix('#5b5f6b', '#ffe683', n), mix('#33353d', GOLD, n), mix('#202126', '#d8950f', n));
    paint(path('M50 -30 C 70 -33 90 -30 97 -18 L 101 -5 L 52 -5 Z'), '#8d94a5', 2);
    g.save(); g.translate(0, b * 2.5); paint(path('M53 -27 C 70 -31 88 -28 94 -17 Q 97 -10 91 -9 L 57 -8 Q 52 -8 52 -13 Z'), color(b, -29, -8), 2.4); g.restore();
    paint(path('M53 -5 L 99 -5 C 101 8 96 24 86 29 C 74 32 62 27 58 18 Z'), '#8d94a5', 2);
    g.save(); g.translate(0, t * 1.5); g.translate(76, -4); g.scale(1 - t * 0.05, 1 - t * 0.2); g.translate(-76, 4);
    const p = path('M55 -3 L 95 -3 Q 98 -3 97 2 C 96 14 92 23 84 26 C 74 28 65 24 61 16 Q 57 7 54 1 Q 53 -3 55 -3 Z'); paint(p, color(t, -4, 27), 2.4);
    inside(p, () => paint(path('M55 -2 L 97 -2 L 94 6 L 60 7 Z'), '#ffffff30', 0)); g.restore();
  }

  // ---- the four fingers on this side: index on the shoulder button, middle on the trigger, the others around the grip
  const COVER = path('M120 -38 L 124 -41 C 150 -32 176 -8 199 18 L 182 87 C 166 98 150 100 132 96 C 120 92 116 88 114 84 C 126 72 130 54 130 36 C 132 14 128 -8 116 -26 Z');
  function front(hand) {
    if (!skin.robot) paint(COVER, skin.base, 0);
    const b = press[hand.bumper] || 0, t = s[hand.trigger], big = skin.robot ? 1 : 0.94;
    finger([[150, 76], [118, 92], [93, 88], [76, 73]], 13.5 * big, 9.5 * big);
    finger([[154, 51], [116, 64], [87, 61], [63, 49]], 15 * big, 10 * big);
    finger([[156, 22], [116, 27 + t * 3], [86, 20 + t * 2], [61, 13 - t * 4]], 15.5 * big, 10 * big);
    finger([[146, -4], [114, -8 + b * 3], [86, -15 + b * 3], [64, -18 + b * 4]], 14.5 * big, 9.8 * big);
    // the back of the hand runs over where the fingers begin
    if (skin.robot) {
      const p = path('M126 -32 C 150 -24 170 -4 186 18 L 173 80 C 162 88 150 88 140 84 C 148 54 148 10 126 -18 Z');
      paint(p, skin.plate, 0); inside(p, () => { paint(path('M150 100 C 172 70 172 20 138 -30 L 200 -30 L 200 100 Z'), skin.plateShade, 0); paint(path('M132 -23 C 148 -6 156 18 155 44 L 150 44 C 150 20 144 0 129 -17 Z'), skin.plateLight, 0); });
      g.strokeStyle = skin.ink; g.lineWidth = 2.6; g.stroke(p);
      for (const [x, y, a] of [[133, -6, 0.3], [142, 23, 0.1], [142, 52, -0.15], [136, 77, -0.45]]) { paint(oval(x, y, 6.5, 9.5, a), skin.joint, 2, skin.ink); paint(oval(x - 1.5, y - 3, 1.8, 3.2, a), '#8a8c94', 0); }
    } else {
      g.strokeStyle = fade(skin.ink, [130, -38], [148, -28]); g.lineWidth = 2.6; g.stroke(path('M124 -41 C 150 -32 176 -8 199 18')); g.strokeStyle = skin.ink; g.stroke(path('M182 87 C 166 98 150 100 134 96'));
    }
  }

  const each = (fn) => HANDS.forEach((hand) => { g.save(); g.scale(hand.side, 1); fn(hand); g.restore(); });
  const at = {};
  each((hand) => { const e = elbows[hand.side]; at[hand.side] = arm(hand, [e[0] * hand.side, e[1]]); behind(hand); });
  shell();
  each((hand) => { shoulder(hand); front(hand); cuff(at[hand.side]); });
}
