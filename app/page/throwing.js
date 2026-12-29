// Throwing things at the avatar.
import { $, OBS_PAGE } from './page.js';
import { canvas, avatarBounds, whileBare } from './draw.js';
import { model } from './models.js';
import { playHit } from './motions.js';
import { live } from './obs.js';

// and passes it on, so the OBS page shows the same throw.
const THROWABLES = ['🍅', '🥕', '🐟', '🍰', '🧦', '👟', '🎁', '🍕', '🌹', '🦆', '🥚', '🧸'];
const MAX_THROWN = 30, FLIGHT = 0.55, FALL = 0.7, SPACING = 0.09;
const EMOJI = /\p{RI}{2}|\p{Extended_Pictographic}\p{EMod}?\uFE0F?(?:\u200D\p{Extended_Pictographic}\p{EMod}?\uFE0F?)*/gu;
export const fx = (() => {
  const c = $('#fx'), g = c.getContext('2d');
  let flying = [], onHit = () => {}, spot = null;
  const pictures = new Map();    // what -> { frames: [{ image, until }], length } once loaded, null while loading, false when it can't
  function drawEmoji(emoji) {    // text is slow to draw and turn every frame, a picture isn't
    const p = document.createElement('canvas'); p.width = p.height = 160;
    const q = p.getContext('2d'); q.font = '120px "Noto Color Emoji", "Apple Color Emoji", "Segoe UI Emoji", sans-serif'; q.textAlign = 'center'; q.textBaseline = 'middle';
    q.fillText(emoji, 80, 88); return { frames: [{ image: p, until: 1 }], length: 1 };
  }
  async function loadEmote(key) {
    const r = await fetch('/live/emote/' + key); if (!r.ok) throw new Error('HTTP ' + r.status);
    const type = r.headers.get('Content-Type'), data = await r.arrayBuffer();
    const small = (src, w, h) => {           // on a square, as wide emotes exist
      const p = document.createElement('canvas'); p.width = p.height = 160; const k = 160 / Math.max(w, h, 1);
      p.getContext('2d').drawImage(src, 80 - w * k / 2, 80 - h * k / 2, w * k, h * k); return p;
    };
    if (window.ImageDecoder && await ImageDecoder.isTypeSupported(type)) {      // the only way to get at every picture of a moving one
      const d = new ImageDecoder({ data, type }); await d.tracks.ready;
      const total = d.tracks.selectedTrack.frameCount, step = Math.ceil(total / 60), frames = []; let length = 0;
      for (let i = 0; i < total; i++) {
        const { image } = await d.decode({ frameIndex: i });
        const start = length; length += Math.max(0.02, (image.duration || 1e5) / 1e6);
        if (i % step === 0) frames.push({ image: small(image, image.displayWidth, image.displayHeight), start, until: 0 });
        image.close();
      }
      d.close(); frames.forEach((f, n) => { f.until = n + 1 < frames.length ? frames[n + 1].start : length; });
      return { frames, length };
    }
    const b = await createImageBitmap(new Blob([data], { type }));
    return { frames: [{ image: small(b, b.width, b.height), until: 1 }], length: 1 };
  }
  function picture(f) {
    const what = f.key || f.emoji;
    if (!pictures.has(what)) {
      if (pictures.size > 150) for (const [k, p] of pictures) if (p !== null && !flying.some((x) => (x.key || x.emoji) === k)) { pictures.delete(k); break; }
      if (f.key) { pictures.set(what, null); loadEmote(f.key).then((p) => pictures.set(what, p), () => { pictures.set(what, false); setTimeout(() => pictures.delete(what), 30000); }); }
      else pictures.set(what, drawEmoji(f.emoji));
    }
    return pictures.get(what);
  }
  function findAvatar() {        // reading the picture back is slow, so a busy chat doesn't do it for every emote
    if (spot && spot.model === model && performance.now() - spot.when < 1500) return spot;
    const src = model.is3D ? model.canvas : canvas, b = whileBare(avatarBounds);
    const size = b && src.width && src.height ? { x: b.headX / src.width, y: b.headY / src.height, top: b.y / src.height, r: Math.min(b.w / src.width, 0.6) * 0.16 } : { x: 0.5, y: 0.35, top: 0.2, r: 0.05 };
    return spot = { ...size, model, when: performance.now() };
  }
  function add(items) {
    if (!model) return;
    const at = findAvatar();
    for (const i of items) flying.push({ ...i, t: -i.wait, at: i.drop ? { x: at.x + i.dx * at.r * 1.3, y: at.top } : { x: at.x + i.dx * at.r, y: at.y + i.dy * at.r }, hit: false });
  }
  function draw(dt) {
    if (!flying.length) { if (c.style.display !== 'none') c.style.display = 'none'; return; }
    c.style.display = 'block';
    const w = c.clientWidth, h = c.clientHeight, dpr = window.devicePixelRatio || 1;
    if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h);
    const size = Math.min(w, h) * 0.13;
    flying = flying.filter((f) => {
      const pic = picture(f); if (pic === false) return false;
      if (pic || f.t + dt < 0) f.t += dt;                        // it only starts once its picture is here
      if (f.t < 0 || !pic) return true;
      const hx = f.at.x * w, hy = f.at.y * h;
      let x, y;
      if (f.drop) {              // falls onto the head and bounces off, without moving it
        const top = hy - size * 0.3, s = f.t - FALL;
        if (s < 0) { x = hx; y = -size + (top + size) * (f.t / FALL) ** 2; }
        else { x = hx + f.side * w * f.bounce * s; y = top - h * 0.5 * s + h * 1.5 * s * s; }
      } else if (f.t < FLIGHT) { // in an arc from beside the picture
        const k = f.t / FLIGHT, fromX = f.side < 0 ? -size : w + size, fromY = h * f.from;
        x = fromX + (hx - fromX) * k; y = fromY + (hy - fromY) * k - Math.sin(Math.PI * k) * h * 0.16;
      } else {                   // bounces back and falls
        if (!f.hit) { f.hit = true; onHit(f.side); }
        const s = f.t - FLIGHT;
        x = hx + f.side * w * f.bounce * s; y = hy - h * 0.55 * s + h * 1.9 * s * s;
      }
      if (y > h + size) return false;
      g.save(); g.translate(x, y); g.rotate(f.drop ? f.spin * Math.max(0, f.t - FALL) * 0.6 : f.spin * f.t); const now = f.t % pic.length; g.drawImage((pic.frames.find((p) => now < p.until) || pic.frames[0]).image, -size / 2, -size / 2, size, size); g.restore();
      return true;
    });
  }
  return { add, draw, count: () => flying.length, setOnHit: (f) => { onHit = f; } };
})();
// item: emoji and emote names to pick from; emotes: the ones from a chat message, which all fly once unless there's a count
export async function throwThings(item, count, how, emotes) {
  if (!model) return { ok: false, error: 'No avatar is showing' };
  const text = String(item ?? '').trim();
  let wanted = (emotes || []).map((e) => (e.key ? { key: e.key } : { emoji: String(e) })), all = wanted.length && !+count;
  if (!wanted.length && text && !/^random$/i.test(text)) {
    const found = window.integBridge ? await window.integBridge.emoteFind(text) : [];
    wanted = [...(text.match(EMOJI) || []).map((emoji) => ({ emoji })), ...found.map((e) => ({ key: e.key }))];
  }
  if (!wanted.length) wanted = THROWABLES.map((emoji) => ({ emoji }));
  const n = Math.min(MAX_THROWN - fx.count(), all ? wanted.length : Math.max(1, Math.round(+count) || 1));
  if (n < 1) return { ok: false, error: 'Enough is flying already' };
  const pick = (list) => list[Math.floor(Math.random() * list.length)], between = (a, b) => a + Math.random() * (b - a), drop = how === 'drop';
  const items = Array.from({ length: n }, (_, i) => ({ ...(all ? wanted[i] : pick(wanted)), drop, side: pick([-1, 1]), wait: i * SPACING, from: between(0.35, 0.9),
    spin: between(4, 11) * pick([-1, 1]), bounce: between(0.15, 0.45), dx: between(-1, 1), dy: between(-1, 1) }));
  fx.add(items); live.sendThrow(items);
  return { ok: true, message: `${drop ? 'Dropped' : 'Threw'} ${n === 1 ? items[0].emoji || 'an emote' : n + ' things'}` };
}
$('#btnThrow').onclick = () => throwThings('random', 1);
if (!OBS_PAGE) fx.setOnHit(playHit);     // OBS gets the head's movement with the pose
