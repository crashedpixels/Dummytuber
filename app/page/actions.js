// Everything the Control API, DummyDeck, the panel in OBS and your rules can make the avatar do.
import { LIGHT_PRESETS } from '../three/vrm_model.js';
import { $, clamp, toast } from './page.js';
import { model, expressions, modelJson, LIGHT_KEYS, lightCfg, showLight, applyLight, setLightPreset } from './models.js';
import { pinned, frame } from './view.js';
import { HUB } from './trackers.js';
import { demo, DEMOS, REACTIONS, playReaction } from './motions.js';
import { avatarPicture, snapshotPng } from './draw.js';
import { heldPad } from './controller.js';
import { throwThings } from './throwing.js';
import { live } from './obs.js';

// Deck / DummyDeck buttons and Twitch / Discord rules
const timers = {};
// Looks: things a viewer can change for a while. Each is laid over your own setting, which comes back when the time is up.
// To add one, give it a name, read(text) that returns the value or undefined, and, if it isn't about the held controller, its own put().
const names = (list) => ({ choices: Object.keys(list), read: (t) => list[t] ?? Object.values(list).find((v) => v === t) });
const COLORS = { 'alien green': '#6fcf5f', 'alien blue': '#5aa9e6', purple: '#a56be0', grey: '#a9b0b8', light: '#f1c7a5', medium: '#d6a077', tan: '#a76d45', deep: '#6b4028' };
function readColor(t) {          // one of ours, #rrggbb, or any color CSS knows by name
  if (COLORS[t]) return COLORS[t];
  if (!/^(#[0-9a-f]{6}|[a-z]+)$/.test(t) || !CSS.supports('color', t) || /^(transparent|currentcolor|inherit|initial|unset|revert)$/.test(t)) return undefined;
  const g = document.createElement('canvas').getContext('2d'); g.fillStyle = t; return /^#/.test(g.fillStyle) ? g.fillStyle : undefined;
}
export const LOOKS = {
  controller: { ...names({ 'playstation 4': 'ps4', 'playstation 5': 'ps5', xbox: 'xbox', switch: 'switch' }), wear: (v) => ({ pad: v }) },
  hands: { ...names({ robot: 'robot', human: 'human' }), wear: (v) => ({ hands: v }) },
  skin: { choices: Object.keys(COLORS), read: readColor, wear: (v) => ({ skin: v, hands: 'human' }) },   // robot hands have no skin
  size: { choices: ['tiny', 'big', 'huge'], read: (t) => ({ tiny: 50, big: 150, huge: 220 })[t] ?? (Number.isFinite(parseFloat(t)) ? clamp(parseFloat(t), 40, 250) : undefined), wear: (v) => ({ size: v }) },
};
export const worn = new Map();          // what -> { to, value }, the newest last
function wearLooks() { heldPad.wear(Object.assign({}, ...[...worn].map(([k, w]) => LOOKS[k].wear(w.value)))); live.sendPad(); }
function takeOff(what) { clearTimeout(timers['look:' + what]); worn.delete(what); }
function changeLook(what, to, secs) {
  const look = LOOKS[what]; if (!look) return { ok: false, error: `No look called ${what} (have: ${Object.keys(LOOKS).join(', ')})` };
  to = String(to ?? '').trim().toLowerCase();
  if (to === 'random') { const others = look.choices.filter((c) => c !== (worn.get(what) || {}).to); to = others[Math.floor(Math.random() * others.length)]; }
  if (to === 'normal') { takeOff(what); wearLooks(); return { ok: true, message: `The ${what} is back to normal` }; }
  const value = look.read(to);
  if (value === undefined) return { ok: false, error: `The ${what} can't be "${to}" (try: ${look.choices.join(', ')}, random or normal)` };
  if (!heldPad.isOn()) return { ok: false, error: "The avatar isn't holding a controller" };
  takeOff(what); worn.set(what, { to, value }); wearLooks();
  if (secs) timers['look:' + what] = setTimeout(() => { takeOff(what); wearLooks(); }, secs * 1000);
  return { ok: true, message: `The ${what} is ${to}${secs ? ` for ${secs} s` : ''}` };
}
function setExpr(name, on) {
  const e = expressions.find((x) => x.name.toLowerCase() === String(name).toLowerCase());
  if (!e) return false;
  e.on = on; if (e.btn) e.btn.classList.toggle('on', on); return true;
}
export const FRAMES = ['face', 'upper', 'full'];
export const BACKGROUNDS = ['color', 'green', 'magenta', 'checker'];
export const motionNames = () => Object.keys(DEMOS).concat(['stop']);
export async function runAction(a) {
  a = a || {};
  const type = String(a.type || '').toLowerCase();
  const secs = Math.max(0, Math.min(600, +a.seconds || 0));
  switch (type) {
    case '_state': return { ok: true, model: modelJson ? 'CrashDummyVillain' : null, expressions: expressions.map((e) => e.name), active: expressions.filter((e) => e.on).map((e) => e.name),
      reactions: Object.keys(REACTIONS), motions: motionNames(), params: model ? model.ids : [], backgrounds: BACKGROUNDS,
      rules: window.DT_ruleNames ? window.DT_ruleNames() : [], controller: heldPad.isOn(), looks: Object.fromEntries([...worn].map(([k, w]) => [k, w.to])), look_choices: Object.fromEntries(Object.entries(LOOKS).map(([k, l]) => [k, l.choices])), lighting: model && model.is3D ? Object.keys(LIGHT_PRESETS) : [] };
    case 'expression': {
      const mode = String(a.mode || (secs ? 'timed' : 'toggle')).toLowerCase();
      const e = expressions.find((x) => x.name.toLowerCase() === String(a.name).toLowerCase());
      if (!e) return { ok: false, error: 'No expression called ' + a.name + ' (have: ' + expressions.map((x) => x.name).join(', ') + ')' };
      const on = mode === 'on' || mode === 'timed' ? true : mode === 'off' ? false : !e.on;
      if (on) expressions.forEach((x) => { if (x !== e) setExpr(x.name, false); });
      setExpr(e.name, on);
      clearTimeout(timers['expr']);
      if (on && secs) timers['expr'] = setTimeout(() => setExpr(e.name, false), secs * 1000);
      return { ok: true, message: `${e.name} ${on ? 'on' : 'off'}${on && secs ? ' for ' + secs + ' s' : ''}` };
    }
    case 'clear_expressions': expressions.forEach((x) => setExpr(x.name, false)); return { ok: true, message: 'Expressions cleared' };
    case 'reaction': return playReaction(String(a.name || '').toLowerCase()) ? { ok: true, message: 'Reaction ' + a.name } : { ok: false, error: 'No reaction called ' + a.name + ' (have: ' + Object.keys(REACTIONS).join(', ') + ')' };
    case 'throw': return throwThings(a.item, a.count, a.how, Array.isArray(a.emotes) ? a.emotes.filter((e) => typeof e === 'string' || /^[\w-]+\/[\w-]+$/.test(e && e.key)) : null);
    case 'frame': {
      const n = String(a.name || 'upper').toLowerCase();
      if (!FRAMES.includes(n)) return { ok: false, error: 'No camera called ' + a.name + ' (have: ' + FRAMES.join(', ') + ')' };
      if (!model) return { ok: false, error: 'No avatar is showing' };
      frame(n); return { ok: true, message: 'Camera: ' + n };
    }
    case 'motion': {
      const n = String(a.name || '').toLowerCase();
      if (n === 'stop') { demo.name = null; return { ok: true, message: 'Motion stopped' }; }
      if (!DEMOS[n]) return { ok: false, error: 'No motion called ' + a.name + ' (have: ' + motionNames().join(', ') + ')' };
      demo.name = n; demo.t = 0; return { ok: true, message: 'Motion ' + n };
    }
    case 'param': {
      if (!model || !(a.id in model.index)) return { ok: false, error: 'No parameter ' + a.id };
      if (a.value === undefined || a.value === '' || !Number.isFinite(+a.value)) return { ok: false, error: 'A parameter needs a number as its value' };
      pinned.set(a.id, +a.value);
      clearTimeout(timers['p:' + a.id]);
      if (secs) timers['p:' + a.id] = setTimeout(() => pinned.delete(a.id), secs * 1000);
      return { ok: true, message: `${a.id} = ${a.value}${secs ? ' for ' + secs + ' s' : ''}` };
    }
    case 'unpin': pinned.clear(); document.querySelectorAll('.pin.on').forEach((p) => p.classList.remove('on')); return { ok: true, message: 'Unpinned' };
    case 'center': { const n = HUB.calibrate(); return { ok: n > 0, message: n ? 'Centered' : 'No tracker running' }; }
    case 'background': {
      const m = String(a.mode || 'color').toLowerCase();
      if (!BACKGROUNDS.includes(m)) return { ok: false, error: 'No background called ' + a.mode + ' (have: ' + BACKGROUNDS.join(', ') + ')' };
      $('#bgMode').value = m; $('#bgMode').onchange(); return { ok: true, message: 'Background ' + m };
    }
    case 'lighting': {
      if (!model || !model.is3D) return { ok: false, error: 'Lighting is for 3D models' };
      if (a.preset) return setLightPreset(a.preset) ? { ok: true, message: 'Lighting ' + a.preset } : { ok: false, error: 'No lighting preset ' + a.preset + ' (have: ' + Object.keys(LIGHT_PRESETS).join(', ') + ')' };
      let n = 0; for (const k of LIGHT_KEYS) if (a[k] !== undefined) { lightCfg[k] = String(a[k]); n++; }
      if (!n) return { ok: false, error: 'Give a preset or a light setting (' + LIGHT_KEYS.join(', ') + ')' };
      lightCfg.preset = 'Custom'; showLight(); applyLight(); return { ok: true, message: 'Lighting changed' };
    }
    case 'toggle_ui': document.body.classList.toggle('hide-ui'); return { ok: true, message: 'Panel toggled' };
    case 'snapshot': {
      if (!a.size) return { ok: true, png: snapshotPng() };
      const png = avatarPicture(Math.min(1024, Math.max(32, Math.round(+a.size) || 320)));
      return png ? { ok: true, png } : { ok: false, error: 'No avatar is showing' };
    }
    case 'discord_post': {
      if (!window.integBridge) return { ok: false, error: 'Discord needs the desktop app' };
      return window.integBridge.discordPost(String(a.text || ''), a.snapshot ? snapshotPng() : null);
    }
    case 'look': return changeLook(String(a.what || '').toLowerCase(), a.to, secs);
    case 'look_reset': for (const what of [...worn.keys()]) takeOff(what); wearLooks(); return { ok: true, message: 'The look is back to normal' };
    case 'controller': {
      const mode = String(a.mode || 'toggle').toLowerCase();
      if (!['on', 'off', 'toggle'].includes(mode)) return { ok: false, error: 'The controller can be on, off or toggle' };
      if (!window.integBridge) return { ok: false, error: 'The controller needs the desktop app' };
      const on = mode === 'toggle' ? !heldPad.isOn() : mode === 'on';
      $('#padOn').checked = on; $('#padOn').onchange();
      return { ok: true, message: 'Controller ' + (on ? 'in hand' : 'put away') };
    }
    case 'controller_rumble': case 'controller_flash': {
      if (!window.integBridge) return { ok: false, error: 'DummyController needs the desktop app' };
      const what = { seconds: Math.min(10, secs || (type === 'controller_rumble' ? 0.6 : 3)) };
      if (type === 'controller_rumble') what.rumble = Math.max(1, Math.min(100, +a.strength || 60)); else what.flash = String(a.color || '#ff0000');
      return window.integBridge.padEffect(what);
    }
    case 'hue_flash': case 'hue_set': case 'hue_scene': return window.integBridge ? window.integBridge.hueRun({ ...a, type }) : { ok: false, error: 'Philips Hue needs the desktop app' };
    case 'deck_press': return window.integBridge ? window.integBridge.deckPress(a.pad) : { ok: false, error: 'DummyDeck needs the desktop app' };
    case 'rule': return window.DT_runRule ? window.DT_runRule(a.id ?? a.name) : { ok: false, error: 'No rules' };
    default: return { ok: false, error: 'Unknown action type: ' + (a.type || '(none)') };
  }
}

window.DT_runAction = runAction;
document.querySelectorAll('#bar [data-act]').forEach((b) => { b.onclick = async () => {
  const kind = b.dataset.act, res = await runAction({ type: kind });
  if (kind === 'snapshot' && res.png) { const a = document.createElement('a'); a.href = 'data:image/png;base64,' + res.png; a.download = 'dummytuber-' + new Date().toISOString().replace(/[:.]/g, '-') + '.png'; a.click(); }
  else if (kind === 'center') toast(res.message);
}; });
window.DT_reactions = () => Object.keys(REACTIONS);
if (window.integBridge) window.integBridge.onRun((a, fromPanel) => (
  // the Control API may have no token, so it can't be a way around DummyDeck's PIN; rules and the panel in OBS can still press pads
  !fromPanel && String((a && a.type) || '').toLowerCase() === 'deck_press' ? { ok: false, error: 'Only DummyTuber rules can press DummyDeck pads' } : runAction(a)));
