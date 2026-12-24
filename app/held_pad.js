// The controller the avatar holds and the hands around it, from painted pictures (app/held_pad, cut out by tools/build_pad_art.py).
// Every picture keeps the place it had in the 1344 x 756 drawing, so all positions here are pixels of that. The avatar looks at the
// controller from the top of the picture, so its buttons are upside down and swapped. Hands are the left one, mirrored for the right.
// Fingers are whole and turn at the knuckle. The base of the thumb moves along, and its tip always points inward.
// pads.js says where everything is on each controller.
// side: 1 is the right of the picture, the avatar's left hand. keys: the buttons of its thumb, by where they are for that hand
import { PADS } from './held_pad/pads.js';
export { PADS };
const HANDS = [
  { side: 1, stick: 'l', trigger: 'l2', bumper: 'l1', click: 'l3', keys: { left: 'outer', down: 'top', right: 'inner', up: 'bottom', share: 'menu' } },
  { side: -1, stick: 'r', trigger: 'r2', bumper: 'r1', click: 'r3', keys: { circle: 'outer', cross: 'top', square: 'inner', triangle: 'bottom', options: 'menu' } },
];
const MIDDLE = [672, 380], PER_UNIT = 2.16, WIDE = 1344;       // the controller is about 270 units wide, with its middle at 0, 0
const WRIST = [268, 420], KNUCKLE = [440, 270], BOLT = [433.5, 292];      // the thumb turns on its knuckle, just above the bolt
// Where the end of the model's own forearm goes, tucked into the hand, and how steeply the hand slopes down from there: along the line
// from the middle of its wrist to the middle of its knuckles
export const CUFF_AT = [(MIDDLE[0] - 300) / PER_UNIT, (388 - MIDDLE[1]) / PER_UNIT], CUFF_SLOPE = 0.24;
// picture: [file, x, y, and the two joints it lies between]
const PARTS = {
  robot: {
    hand: ['hand', 246, 238], arm: ['arm', 0, 322, [275, 420], [30, 458]], finger: ['finger', 355, 470],
    thumb1: ['thumb1', 395, 215, [420, 281], [485, 250]], thumb2: ['thumb2', 484, 205, [510, 243], [604, 245]],
  },
  human: {
    hand: ['hand', 246, 350], closed: ['hand_closed', 240, 325], arm: ['arm', 0, 322, [268, 420], [30, 462]], finger: ['finger', 312, 336],
    onstick: ['thumb_stick', 250, 195], top: ['thumb_top', 250, 195], inner: ['thumb_inner', 250, 195], bottom: ['thumb_bottom', 250, 195],
  },
};
// Where a button is, on the left side
function spotOf(map, button, side) { const [x0, y0, x1, y1] = map.buttons[button], x = (x0 + x1) / 2; return [side > 0 ? WIDE - x : x, (y0 + y1) / 2]; }
const FAR = 565, LOW = 20;      // a button this far in needs a stretched thumb, a stick this much lower a bent one
// The robot's thumb on each button: how far its tip lies past the button, its angle, its length, and how far its base moves
const THUMB = { bottom: [28, 5, 0.66, 80, -20, 20], top: [28, 4, 0.55, 80, -20, 16], inner: [16, 2, 0.5, 82, -16, 16], outer: [32, 5, 0.66, 74, -38, 12], menu: [12, 4, 0.6, 90, -4, 18] };
const BONES = [74, 91];          // the middle and the tip of a stretched thumb
// The base bends out of the hand: still below BEND[1], moved all the way above BEND[0], and in between by thin strips
const BEND = [300, 342];
// Where the human thumb's tip is in each of its pictures, and how far it lies past the button. In between, the nearest picture is bent
const TIPS = { onstick: [601, 240], top: [536, 311], inner: [556, 324], bottom: [563, 336] };
const PAST = { top: [26, -1], inner: [14, -3], bottom: [30, 5], outer: [30, 4], menu: [12, 2], far: [10, 2] };
// The robot's index finger on the shoulder button and the middle one on the trigger: how far up from the ring finger, and how far
// they turn down when idle, pressing and holding: lifted off the button, and closing up onto it
const RING = [384, 515], INDEX_UP = 115, LONG_UP = 59, INDEX_PRESS = [0.31, 0.26, 0.21], LONG_PRESS = [0.23, 0.18, 0.13];
// The human's: how far the index finger turns down, and how far the middle finger's tip goes down
const TURN = [0.075, 0.04, 0], DIP = [8, 3, -4], INDEX_ROOT = [365, 388], CURL = { long: 170, angle: 0.35, from: 0.14, to: -0.6 };

const loaded = {};
function pictures(key, parts) {      // null while they load
  if (!loaded[key]) {
    const art = loaded[key] = { ready: false };
    const get = ([name, [file, x, y, from, to]]) => new Promise((ok, no) => {
      const image = new Image(); image.onload = () => { art[name] = { image, x, y, from, to }; ok(); }; image.onerror = () => no(new Error('missing ' + file));
      image.src = `./held_pad/${key}/${file}.png`;
    });
    Promise.all(Object.entries(parts).map(get)).then(() => { art.ready = true; }, (e) => { console.warn(e); setTimeout(() => { delete loaded[key]; }, 3000); });
  }
  return loaded[key].ready ? loaded[key] : null;
}
// The pictures of one kind of hand, 'robot' or 'human', and of one controller
export const handsFor = (kind) => pictures(kind, PARTS[kind]);
export function padFor(name) {
  const map = PADS[name], art = pictures(name, { pad: ['pad', ...map.box], lit: ['lit', ...map.box], stick: ['stick', ...map.stick], stickLit: ['stick_lit', ...map.stick] });
  if (art) art.map = map;
  return art;
}

// The human hands are painted purple. This gives them any color: highlights and nails get paler, and shadows warmer when it's a human tone
const PURPLE = 157;                                            // how light the plain purple is
export function tinted(art, tone) {
  if (art.tone === tone) return;
  art.tone = tone;
  const T = [1, 3, 5].map((i) => parseInt(tone.slice(i, i + 2), 16));
  const warm = smooth((T[0] - T[2]) / 40) * smooth((T[0] - T[1]) / 15), curve = [0.75, 1.15, 1.2].map((c) => lerp(1.1, c, warm)), pale = [255, 240, 232].map((c) => lerp(250, c, warm));
  for (const name of Object.keys(PARTS.human)) {
    const p = art[name], c = p.painted = document.createElement('canvas'); c.width = p.image.width; c.height = p.image.height;
    const q = c.getContext('2d'); q.drawImage(p.image, 0, 0);
    const d = q.getImageData(0, 0, c.width, c.height), v = d.data;
    for (let i = 0; i < v.length; i += 4) if (v[i + 3]) {
      const f = (v[i] * 0.3 + v[i + 1] * 0.59 + v[i + 2] * 0.11) / PURPLE, up = Math.max(0, f - 1), low = Math.min(1, f);
      for (let n = 0; n < 3; n++) { const k = T[n] * low ** curve[n]; v[i + n] = k + (pale[n] - k) * Math.min(0.75, up * 1.5); }
    }
    q.putImageData(d, 0, 0);
  }
}

// The light on the PlayStation controllers is painted blue. This gives it the color of the real one; none: as painted
const LIGHT = { ps4: [578, 406, 766, 452], ps5: [554, 318, 792, 412] };
export function lightUp(pad, name, color) {
  const box = LIGHT[name], tone = /^#[0-9a-f]{6}$/i.test(color) ? color : '';
  if (!box || (pad.tone || '') === tone) return;
  pad.tone = tone;
  const T = tone && [1, 3, 5].map((i) => parseInt(tone.slice(i, i + 2), 16)), off = 44;      // off: the dark plastic when it's out
  for (const p of [pad.pad, pad.lit]) {
    if (!tone) { p.painted = null; continue; }
    const c = p.painted = document.createElement('canvas'); c.width = p.image.width; c.height = p.image.height;
    const q = c.getContext('2d'); q.drawImage(p.image, 0, 0);
    const x = Math.max(0, box[0] - p.x), y = Math.max(0, box[1] - p.y), w = Math.min(c.width - x, box[2] - box[0]), h = Math.min(c.height - y, box[3] - box[1]); if (w <= 0 || h <= 0) continue;
    const d = q.getImageData(x, y, w, h), v = d.data;
    for (let i = 0; i < v.length; i += 4) {
      const blue = smooth((v[i + 2] - v[i] - 28) / 50); if (!blue) continue;
      const bright = v[i + 2] / 255, glow = v[i + 1] / 255 * 0.2 * Math.max(...T) / 255;      // the middle glows
      for (let n = 0; n < 3; n++) { const t = Math.max(off, T[n]) * bright; v[i + n] = lerp(v[i + n], t + (255 - t) * glow * bright, blue); }
    }
    q.putImageData(d, x, y);
  }
}

const lerp = (a, b, t) => a + (b - a) * t, smooth = (v) => { v = Math.max(0, Math.min(1, v)); return v * v * (3 - 2 * v); };
export function drawHeldPad(g, s, press, art, elbows, pad) {
  const { map } = pad, { buttons, colors } = map;
  const put = (p, dx = 0, dy = 0) => g.drawImage(p.painted || p.image, p.x + dx, p.y + dy);
  function part(p, from, to, wide) {      // lays a picture from one joint to another
    const [ax, ay] = p.from, nx = p.to[0] - ax, ny = p.to[1] - ay, tx = to[0] - from[0], ty = to[1] - from[1];
    g.save(); g.translate(...from); g.rotate(Math.atan2(ty, tx)); g.scale(Math.hypot(tx, ty) / Math.hypot(nx, ny), wide); g.rotate(-Math.atan2(ny, nx)); g.translate(-ax, -ay);
    put(p); g.restore();
  }
  function lit(button, alpha = 1) {
    const [x0, y0, x1, y1] = buttons[button], w = x1 - x0, h = y1 - y0;
    g.save(); g.globalAlpha = alpha; g.drawImage(pad.lit.painted || pad.lit.image, x0 - pad.lit.x, y0 - pad.lit.y, w, h, x0, y0, w, h); g.restore();
  }
  function bentHand(p, dx, dy) {
    const strip = (y0, y1, w) => g.drawImage(p.image, 0, y0 - p.y, p.image.width, y1 - y0, p.x + dx * w, y0 + dy * w, p.image.width, y1 - y0);
    if (Math.abs(dx) + Math.abs(dy) < 0.2) return put(p);
    strip(BEND[1], p.y + p.image.height, 0);
    for (let y = BEND[1] - 1; y >= BEND[0]; y -= 1) { const t = (BEND[1] - y) / (BEND[1] - BEND[0]); strip(y, y + 3, t * t * (3 - 2 * t)); }
    strip(p.y, BEND[0] + 3, 1);
  }
  // Draws a picture with every point moved by move(x, y), as a net of small triangles
  function bent(p, move, x0 = p.x, y0 = p.y, x1 = p.x + p.image.width, y1 = p.y + p.image.height) {
    const image = p.painted || p.image, nx = Math.ceil((x1 - x0) / 26), ny = Math.ceil((y1 - y0) / 26), sx = (x1 - x0) / nx, sy = (y1 - y0) / ny, at = [], m = g.getTransform(), over = 3 / Math.hypot(m.a, m.b);
    for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) { const x = x0 + i * sx, y = y0 + j * sy, [mx, my] = move(x, y); at.push([x, y, x + mx, y + my]); }
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const n = j * (nx + 1) + i;
      for (const [A, B, C] of [[at[n], at[n + 1], at[n + nx + 1]], [at[n + nx + 2], at[n + nx + 1], at[n + 1]]]) {      // C and B are straight below and beside A
        const ux = (B[2] - A[2]) / (B[0] - A[0]), uy = (B[3] - A[3]) / (B[0] - A[0]), vx = (C[2] - A[2]) / (C[1] - A[1]), vy = (C[3] - A[3]) / (C[1] - A[1]);
        const mx = (A[2] + B[2] + C[2]) / 3, my = (A[3] + B[3] + C[3]) / 3;
        g.save(); g.beginPath();
        for (const [, , x, y] of [A, B, C]) { const dx = x - mx, dy = y - my, k = 1 + over / (Math.hypot(dx, dy) || 1); g.lineTo(mx + dx * k, my + dy * k); }      // a little larger, so no seams show
        g.clip(); g.transform(ux, uy, vx, vy, A[2] - ux * A[0] - vx * A[1], A[3] - uy * A[0] - vy * A[1]); g.drawImage(image, p.x, p.y); g.restore();
      }
    }
  }
  const robot = !!art.thumb1, has = (b) => s.buttons.includes(b);
  const each = (fn) => HANDS.forEach((hand) => { g.save(); if (hand.side > 0) { g.translate(WIDE, 0); g.scale(-1, 1); } fn(hand); g.restore(); });

  g.imageSmoothingQuality = 'high';
  g.save(); g.scale(1 / PER_UNIT, 1 / PER_UNIT); g.translate(-MIDDLE[0], -MIDDLE[1]);
  if (!elbows.own) each(({ side }) => {
    const e = elbows[side], to = [MIDDLE[0] - e[0] * side * PER_UNIT, MIDDLE[1] + e[1] * PER_UNIT];
    if (robot) { g.fillStyle = '#2b2c31'; g.strokeStyle = '#0c0b0d'; g.lineWidth = 5; g.beginPath(); g.arc(WRIST[0] - 6, WRIST[1] - 2, 56, 0, Math.PI * 2); g.fill(); g.stroke(); }
    if (robot) return part(art.arm, WRIST, to, 1);
    const [ax, ay] = art.arm.to, was = Math.atan2(ay - WRIST[1], ax - WRIST[0]), now = Math.atan2(to[1] - WRIST[1], to[0] - WRIST[0]);      // skin bends at the wrist
    const turn = Math.atan2(Math.sin(now - was), Math.cos(now - was)), long = Math.hypot(to[0] - WRIST[0], to[1] - WRIST[1]) / Math.hypot(ax - WRIST[0], ay - WRIST[1]);
    bent(art.arm, (x, y) => {
      const w = smooth((290 - x) / 120), a = turn * w, dx = (x - WRIST[0]) * (1 + (long - 1) * w), dy = y - WRIST[1];
      return [WRIST[0] + dx * Math.cos(a) - dy * Math.sin(a) - x, WRIST[1] + dx * Math.sin(a) + dy * Math.cos(a) - y];
    });
  });
  g.save(); if (!robot || map.grips > 580) { g.beginPath(); g.rect(0, 0, WIDE, 564); g.clip(); } put(pad.pad); g.restore();      // the hands cover the ends of the grips
  if (has('touchpad')) lit('touchpad');
  if (has('ps')) lit('ps');
  for (const { side, keys, trigger, bumper } of HANDS) {
    for (const b of Object.keys(keys)) if (has(b)) {
      const [x0, y0, x1, y1] = buttons[b], x = (x0 + x1) / 2, y = (y0 + y1) / 2, color = colors[b] || '#e2eaff', r = keys[b] === 'menu' ? 27 : 44, f = g.createRadialGradient(x, y, 4, x, y, r);
      f.addColorStop(0, color); f.addColorStop(1, color + '00'); g.fillStyle = f; g.beginPath(); g.ellipse(x, y, r, r * 0.77, 0, 0, Math.PI * 2); g.fill();
      lit(b);
    }
    for (const b of [trigger, bumper]) if (press[b]) lit(b, press[b] / 2);
  }
  for (const { side, stick, click } of HANDS) {
    const [x, y] = map.sticks[stick], down = has(click);
    put(down ? pad.stickLit : pad.stick, x + s[stick + 'x'] * -11, y - s[stick + 'y'] * 7 + (down ? 5 : 0));
  }
  each((hand) => {
    const home = map.home[hand.stick];      // where the stick is, from the PS4 controller's
    const dx = hand.side * s[hand.stick + 'x'] * 11, dy = -s[hand.stick + 'y'] * 7 + (has(hand.click) ? 5 : 0);

    const key = s.buttons.find((b) => hand.keys[b]), spot = key && spotOf(map, key, hand.side), place = key && (spot[0] > FAR ? 'far' : hand.keys[key]), name = 'thumb' + hand.side;
    const glide = (goal) => { const t = press[name] || (press[name] = [...goal]); goal.forEach((v, n) => { t[n] = lerp(t[n], v, press.fast); }); return t; };
    (robot ? robotHand : humanHand)(hand, glide, place, spot, dx, dy, home);
  });
  g.restore();

  // A thumb stretched to a point: the tip, its angle and length, and how far its base moves
  function stretched([x, y]) {
    const bx = Math.max(0, Math.min(22, (x - 590) * 0.4)), by = Math.max(0, Math.min(20, (y - 285) * 0.5)), kx = KNUCKLE[0] + bx, ky = KNUCKLE[1] + by;
    const far = Math.hypot(x - kx, y - ky), k = Math.max(1, far / (BONES[0] + BONES[1]) * 1.01), [a, b] = BONES.map((v) => v * k), way = Math.atan2(y - ky, x - kx), turn = Math.acos((a * a + far * far - b * b) / (2 * a * far));
    const jx = kx + Math.cos(way - turn) * a, jy = ky + Math.sin(way - turn) * a;
    return [x, y, Math.atan2(y - jy, x - jx), b, bx, by];
  }
  function robotHand(hand, glide, place, spot, dx, dy, home) {
    // The thumb is on the stick, or on a button while one is down. The part behind its tip gets shorter for near buttons, as it then points toward us
    const t = glide(place === 'far' ? stretched([spot[0] + 5, spot[1] + 2]) : place ? [spot[0] + THUMB[place][0], spot[1] + THUMB[place][1], ...THUMB[place].slice(2)]
      : home[1] > LOW ? [617 + home[0] + dx, 262 + home[1] + dy, 0.5, 82, -20 + dx * 0.4, 14 + dy * 0.4]
      : [603 + home[0] + dx, 247 + home[1] + dy, 0.06, 92, home[0] + dx * 0.4, home[1] + dy * 0.4]);      // tip, angle, length and base
    const joint = [t[0] - Math.cos(t[2]) * t[3], t[1] - Math.sin(t[2]) * t[3]], size = t[3] / 92;       // one size for both parts, so the round joint fits the end of the middle one
    bentHand(art.hand, t[4], t[5]); part(art.thumb1, [KNUCKLE[0] + t[4], KNUCKLE[1] + t[5]], joint, size);
    g.save(); g.translate(t[4], t[5]); g.beginPath(); g.arc(...BOLT, 18, 0, Math.PI * 2); g.clip(); put(art.hand); g.restore();
    g.fillStyle = '#2b2c31'; g.beginPath(); g.arc(joint[0], joint[1], 24 * size, 0, Math.PI * 2); g.fill();      // the round joint, so no gap shows when it bends
    part(art.thumb2, joint, t, size);
    for (const [up, b, turns] of [[3], [LONG_UP, hand.trigger, LONG_PRESS], [INDEX_UP, hand.bumper, INDEX_PRESS]]) {
      g.save(); g.translate(RING[0], RING[1] - up); if (b) g.rotate(turns[press[b] || 0]); g.scale(1.02, 1.15); g.translate(-RING[0], -RING[1] - 4); put(art.finger); g.restore();
    }
  }

  function humanHand(hand, glide, place, spot, dx, dy, home) {
    const dip = DIP[press[hand.trigger] || 0], palm = elbows.own ? art.closed : art.hand;
    if (dip) bent(palm, (x, y) => [0, dip * smooth((x - 430) / 110) * smooth((560 - y) / 90)]); else put(palm);
    const t = glide(place ? [spot[0] + PAST[place][0], spot[1] + PAST[place][1]] : home[1] > LOW ? [616 + home[0] + dx, 262 + home[1] + dy] : [TIPS.onstick[0] + home[0] + dx, TIPS.onstick[1] + home[1] + dy]);
    let best = 'onstick', off = 1e9;
    for (const n in TIPS) { const d = Math.hypot(t[0] - TIPS[n][0], t[1] - TIPS[n][1]); if (d < off) { off = d; best = n; } }
    const mx = t[0] - TIPS[best][0], my = t[1] - TIPS[best][1], reach = Math.hypot(TIPS[best][0] - 350, TIPS[best][1] - 370);
    g.save(); if (elbows.own) { g.beginPath(); g.rect(276, 0, WIDE, 756); g.clip(); }
    if (off < 0.3) put(art[best]); else bent(art[best], (x, y) => { const w = smooth((Math.hypot(x - 350, y - 370) - 68) / (reach - 90)); return [mx * w, my * w]; });
    g.restore();
    // The index finger was drawn straight, on the trigger. Its knuckle stays where it is, and from there it's laid along an arc: curved
    // like the middle finger, and close to it
    const { long, angle, from, to } = CURL, co = Math.cos(angle), si = Math.sin(angle), bend = (to - from) / long, turn = TURN[press[hand.bumper] || 0];
    bent(art.finger, (x, y) => {
      const w = smooth((x - 405) / 85); if (!w) return [0, 0];
      const dx = x - INDEX_ROOT[0], dy = y - INDEX_ROOT[1], side = dy * co - dx * si, a = from + bend * (dx * co + dy * si);
      const u = (Math.sin(a) - Math.sin(from)) / bend - side * Math.sin(a), v = (Math.cos(from) - Math.cos(a)) / bend + side * Math.cos(a);
      const X = (u * co - v * si) * 1.14, Y = (u * si + v * co) * 1.2;
      return [(INDEX_ROOT[0] + X * Math.cos(turn) - Y * Math.sin(turn) - x) * w, (INDEX_ROOT[1] + 11 + X * Math.sin(turn) + Y * Math.cos(turn) - y) * w];
    });
  }
}
