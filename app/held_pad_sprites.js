// The held controller and hands from painted pictures (app/held_pad, cut out by tools/build_pad_art.py). Every picture keeps the
// place it had in the 1344 x 756 drawing, so all positions here are pixels of that. Hands are the left one, mirrored for the right.
// Fingers are whole and turn at the knuckle. The thumb has two parts, and its tip always points inward.
import { HANDS } from './held_pad_art.js';
const MIDDLE = [672, 380], PER_UNIT = 2.16, WIDE = 1344;       // a unit is the one held_pad_art.js uses
const WRIST = [268, 420], KNUCKLE = [440, 270], BOLT = [433.5, 292];      // the thumb turns on its knuckle, just above the bolt
export const ART_WRIST = [(MIDDLE[0] - WRIST[0]) / PER_UNIT, (WRIST[1] - MIDDLE[1]) / PER_UNIT];
// picture: [file, x, y, and the two joints it lies between]
const PAD = { pad: ['pad', 380, 250], lit: ['lit', 380, 250], stick: ['stick', 550, 250] };
const HAND = {
  hand: ['hand', 246, 238], arm: ['arm', 0, 322, [275, 420], [30, 458]],
  finger: ['finger', 360, 372, [385, 401], [575, 450]],
  thumb1: ['thumb1', 395, 215, [420, 281], [485, 250]], thumb2: ['thumb2', 484, 205, [510, 243], [604, 245]],
};
const SPOTS = {                 // buttons, where they are on the left side; the avatar looks at them from the other side
  triangle: [505, 347], circle: [468, 330], cross: [510, 313], square: [545, 330],
  up: [508, 343], down: [508, 318], left: [481, 330], right: [535, 330],
};
// The thumb on each button: how far its tip lies past the button, its angle and its length
const THUMB = {
  triangle: [30, 3, 0.6, 76], cross: [32, 3, 0.7, 76], square: [30, 2, 0.4, 78], circle: [44, 3, 0.6, 68],
  up: [28, 3, 0.6, 76], down: [34, 0, 0.7, 76], right: [32, 2, 0.4, 78], left: [32, 3, 0.6, 68],
};
const COLORS = { triangle: '#3fd6a4', circle: '#ff5d6c', cross: '#6c9cff', square: '#f08ad8' };
// The index finger on the shoulder button and the middle one on the trigger: knuckle, then the tip when idle, pressing and holding
const INDEX = [[386, 400], [[548, 402], [546, 408], [543, 414]]];
const LONG = [[385, 460], [[546, 459], [543, 467], [539, 475]]];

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

    // The thumb: on the stick, or on a button while one is down. Its last part always points inward, to the middle of the controller,
    // and lies over what it presses. The part behind it gets shorter for near buttons, as it then points toward us
    const key = s.buttons.find((b) => hand.keys[b]);
    const goal = key ? [SPOTS[key][0] + THUMB[key][0], SPOTS[key][1] + THUMB[key][1], ...THUMB[key].slice(2)] : [603 + dx, 247 + dy, 0.06, 92];      // tip, angle and length
    const t = press['thumb' + hand.side] || (press['thumb' + hand.side] = [...goal]); goal.forEach((v, n) => { t[n] = lerp(t[n], v, press.fast); });
    const joint = [t[0] - Math.cos(t[2]) * t[3], t[1] - Math.sin(t[2]) * t[3]], size = t[3] / 92;       // one size for both parts, so the round joint fits the end of the middle one
    put(art.hand); part(art.thumb1, KNUCKLE, joint, size);
    g.save(); g.beginPath(); g.arc(...BOLT, 18, 0, Math.PI * 2); g.clip(); put(art.hand); g.restore();
    part(art.thumb2, joint, t, size);

    for (const [[knuckle, tips], b] of [[LONG, hand.trigger], [INDEX, hand.bumper]]) part(art.finger, knuckle, tips[press[b] || 0], 0.86);
  });
  g.restore();
}
