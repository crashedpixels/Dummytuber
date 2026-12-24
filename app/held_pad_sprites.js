// The held controller and hands from painted pictures (app/held_pad, cut out by tools/build_pad_art.py). Every picture keeps the
// place it had in the 1344 x 756 drawing, so all positions here are pixels of that. Hands are the left one, mirrored for the right.
// Fingers and thumbs are cut at their joints: each part turns and stretches from one joint to the next.
import { HANDS } from './held_pad_art.js';
const MIDDLE = [672, 380], PER_UNIT = 2.16, WIDE = 1344;       // a unit is the one held_pad_art.js uses
const WRIST = [268, 420];
export const ART_WRIST = [(MIDDLE[0] - WRIST[0]) / PER_UNIT, (WRIST[1] - MIDDLE[1]) / PER_UNIT];
// picture: [file, x, y, and the two joints it lies between]
const PAD = { pad: ['pad', 380, 250], lit: ['lit', 380, 250], stick: ['stick', 550, 250] };
const HAND = {
  hand: ['hand', 246, 238], arm: ['arm', 0, 322, [275, 420], [30, 458]],
  finger1: ['finger1', 360, 372, [385, 401], [445, 434]], finger2: ['finger2', 426, 404, [445, 434], [517, 446]], finger3: ['finger3', 508, 417, [517, 446], [575, 450]],
  thumb1: ['thumb1', 395, 215, [402, 300], [472, 257]], thumb2: ['thumb2', 484, 205, [502, 252], [602, 244]],
};
const SPOTS = {                 // buttons, where they are on the left side; the avatar looks at them from the other side
  triangle: [505, 347], circle: [468, 330], cross: [510, 313], square: [545, 330],
  up: [508, 343], down: [508, 318], left: [481, 330], right: [535, 330],
};
const COLORS = { triangle: '#3fd6a4', circle: '#ff5d6c', cross: '#6c9cff', square: '#f08ad8' };
// idle, pressing, holding: knuckle, two joints and tip
const INDEX = [[[386, 402], [438, 397], [484, 391], [523, 397]], [[386, 402], [439, 401], [484, 400], [522, 410]], [[386, 402], [439, 406], [483, 410], [518, 425]]];
const LONG = [[[385, 461], [438, 456], [484, 451], [523, 459]], [[385, 461], [439, 460], [484, 460], [522, 471]], [[385, 461], [439, 464], [483, 470], [516, 487]]];

const loaded = {};
// The pictures of one kind of hand and the controller, or null while they load
export function artFor(kind) {
  if (!loaded[kind]) {
    const art = loaded[kind] = { ready: false };
    const get = ([name, [file, x, y, from, to]], dir) => new Promise((ok, no) => {
      const image = new Image(); image.onload = () => { art[name] = { image, x, y, from, to }; ok(); }; image.onerror = () => no(new Error('missing ' + file));
      image.src = `./held_pad/${dir}${file}.png`;
    });
    Promise.all([...Object.entries(PAD).map((p) => get(p, '')), ...Object.entries(HAND).map((p) => get(p, kind + '/'))])
      .then(() => { art.ready = true; }, (e) => { console.warn(e); setTimeout(() => { delete loaded[kind]; }, 3000); });
  }
  return loaded[kind].ready ? loaded[kind] : null;
}

const lerp = (a, b, t) => a + (b - a) * t;
export function drawArtPad(g, s, press, art, elbows) {
  const put = (p, dx = 0, dy = 0) => g.drawImage(p.image, p.x + dx, p.y + dy);
  function part(p, from, to, wide) {      // lays a picture from one joint to another
    const [ax, ay] = p.from, nx = p.to[0] - ax, ny = p.to[1] - ay, tx = to[0] - from[0], ty = to[1] - from[1];
    g.save(); g.translate(...from); g.rotate(Math.atan2(ty, tx)); g.scale(Math.hypot(tx, ty) / Math.hypot(nx, ny), wide); g.rotate(-Math.atan2(ny, nx)); g.translate(-ax, -ay);
    put(p); g.restore();
  }
  function lit(x0, y0, x1, y1, dy = 0, tall = 1, alpha = 1) {      // a button's lit picture, moved or squeezed
    g.save(); g.globalAlpha = alpha;
    g.drawImage(art.lit.image, x0 - art.lit.x, y0 - art.lit.y, x1 - x0, y1 - y0, x0, y0 + dy, x1 - x0, (y1 - y0) * tall); g.restore();
  }
  const has = (b) => s.buttons.includes(b);
  const each = (fn) => HANDS.forEach((hand) => { g.save(); if (hand.side > 0) { g.translate(WIDE, 0); g.scale(-1, 1); } fn(hand); g.restore(); });

  g.imageSmoothingQuality = 'high';
  g.save(); g.scale(1 / PER_UNIT, 1 / PER_UNIT); g.translate(-MIDDLE[0], -MIDDLE[1]);
  if (!elbows.own) each(({ side }) => {
    const e = elbows[side], to = [MIDDLE[0] - e[0] * side * PER_UNIT, MIDDLE[1] + e[1] * PER_UNIT];
    g.fillStyle = '#2b2c31'; g.strokeStyle = '#0c0b0d'; g.lineWidth = 5; g.beginPath(); g.arc(WRIST[0] - 6, WRIST[1] - 2, 56, 0, Math.PI * 2); g.fill(); g.stroke();
    part(art.arm, WRIST, to, 1);
  });
  put(art.pad);
  if (has('touchpad')) lit(578, 325, 766, 408);
  if (has('ps')) { lit(656, 297, 688, 310); g.save(); g.globalCompositeOperation = 'lighter'; g.fillStyle = '#9cc8ff90'; g.beginPath(); g.ellipse(672, 427, 78, 8, 0, 0, Math.PI * 2); g.fill(); g.restore(); }
  if (has('options')) lit(551, 350, 574, 377);
  if (has('share')) lit(770, 350, 793, 377);
  each((hand) => {              // lights are looked up on their own side, so the mirrored side is turned back for them
    const turn = (fn) => { g.save(); if (hand.side > 0) { g.translate(WIDE, 0); g.scale(-1, 1); } fn(); g.restore(); };
    const area = (x0, x1) => (hand.side > 0 ? [WIDE - x1, WIDE - x0] : [x0, x1]);
    for (const b of Object.keys(hand.keys)) if (has(b)) {
      const [x, y] = SPOTS[b], color = COLORS[b] || '#dfe8ff', f = g.createRadialGradient(x, y, 4, x, y, 44);
      f.addColorStop(0, color); f.addColorStop(1, color + '00'); g.fillStyle = f; g.beginPath(); g.ellipse(x, y, 44, 34, 0, 0, Math.PI * 2); g.fill();
      const [a, c] = area(x - 18, x + 18); turn(() => lit(a, y - 12, c, y + 12, 1));
    }
    const [a, c] = area(465, 548), trigger = press[hand.trigger] || 0, bumper = press[hand.bumper] || 0;
    if (trigger) turn(() => lit(a, 430, c, 497, 0, 1, trigger / 2));
    if (bumper) turn(() => lit(a, 386, c, 430, 0, 1, bumper / 2));
  });
  each((hand) => {
    const click = has(hand.click), dx = hand.side * s[hand.stick + 'x'] * 11, dy = -s[hand.stick + 'y'] * 7 + (click ? 5 : 0);
    if (click) { const x = hand.side > 0 ? WIDE - 628 : 552; g.save(); if (hand.side > 0) { g.translate(WIDE, 0); g.scale(-1, 1); } g.translate(hand.side > 0 ? -dx : dx, 0); put(hand.side > 0 ? { ...art.stick, x: WIDE - 630 } : art.stick, 0, dy); lit(x, 250, x + 76, 300, dy); g.restore(); }
    else put(art.stick, dx, dy);
    put(art.hand);

    // the thumb: on the stick, or on a button while one is down
    const key = s.buttons.find((b) => hand.keys[b]), base = [432, 295];
    const goal = key ? [SPOTS[key][0] + 5, SPOTS[key][1] + 5] : [601 + dx, 245 + dy];
    const t = press['thumb' + hand.side] || (press['thumb' + hand.side] = [...goal]); goal.forEach((v, n) => { t[n] = lerp(t[n], v, press.fast); });
    // where its joint is follows from the length of its two parts. They look shorter when it points toward us, at a near button
    const far = Math.max(20, Math.hypot(t[0] - base[0], t[1] - base[1])), all = Math.min(184, Math.max(112, far * 1.08)), one = all * 0.457, two = all - one;
    const ux = (t[0] - base[0]) / far, uy = (t[1] - base[1]) / far, along = (one * one - two * two + far * far) / (2 * far), up = Math.sqrt(Math.max(0, one * one - along * along));
    const joint = [base[0] + ux * along + uy * up, base[1] + uy * along - ux * up], wide = Math.min(1, 0.55 + all / 409);
    part(art.thumb1, base, joint, wide); part(art.thumb2, joint, t, wide);

    for (const pose of [LONG[press[hand.trigger] || 0], INDEX[press[hand.bumper] || 0]]) {
      part(art.finger3, pose[2], pose[3], 0.85); part(art.finger2, pose[1], pose[2], 0.85); part(art.finger1, pose[0], pose[1], 0.85);
    }
  });
  g.restore();
}
