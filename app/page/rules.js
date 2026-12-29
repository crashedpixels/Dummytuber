// Runs your rules when something happens on stream, and the editor for them. What rules can do is in ../rules/rules.js.
import { LIGHT_PRESETS } from '../three/vrm_model.js';
import { KINDS, GROUPS, AMOUNT, ACTS, EXAMPLES, fill, fits } from '../rules/rules.js';
import { $, esc } from './page.js';
import { model, expressions } from './models.js';
import { REACTIONS } from './motions.js';
import { LOOKS, FRAMES, BACKGROUNDS, motionNames, runAction } from './actions.js';

export let rules = JSON.parse(localStorage.getItem('dummytuberRules') || 'null') || JSON.parse(JSON.stringify(EXAMPLES));
const saveRules = () => localStorage.setItem('dummytuberRules', JSON.stringify(rules));
const lastRun = new Map();
const log = (line) => { const el = $('#evLog'); const t = new Date().toLocaleTimeString(); el.textContent = (t + '  ' + line + '\n' + el.textContent).split('\n').slice(0, 40).join('\n'); };
async function fire(rule, ev) {
  lastRun.set(rule, performance.now());
  for (const a of rule.actions) {
    const act = Object.assign({}, a); for (const k of ['text', 'item', 'count', 'to']) if (act[k]) act[k] = fill(act[k], ev);
    if (act.type === 'throw' && /\{emotes\}/.test(act.item)) { act.emotes = ev.emotes; act.item = act.item.replace(/\{emotes\}/g, ''); }
    const r = await runAction(act);
    log(`  ${rule.name || 'rule'}: ${r.ok ? (r.message || act.type) : 'failed: ' + r.error}`);
  }
}
function matches(rule, ev) {
  if (!fits(rule, ev)) return false;
  const last = lastRun.get(rule); if (last && performance.now() - last < (rule.cooldown || 0) * 1000) { log(`  ${rule.name}: cooling down`); return false; }
  return true;
}
export function onEvent(ev) {
  if (ev.src === 'control') { log(`Control API: ${ev.detail || 'action'}`); return; }
  const what = (KINDS[ev.src + ':' + ev.kind] || [ev.kind])[0];
  if (ev.kind !== 'emote') log(`${what}: ${ev.user || ''}${ev.match && ev.kind !== 'follow' ? ' · ' + ev.match : ''}${ev.amount ? ' · ' + ev.amount : ''}${ev.input ? ' · "' + ev.input + '"' : ''}`);
  for (const r of rules) if (matches(r, ev)) fire(r, ev);
}
window.DT_event = onEvent;                     // for testing without a live channel
window.DT_ruleNames = () => rules.map((r) => r.name).filter(Boolean);
window.DT_runRule = (key) => {
  const r = rules.find((x, i) => String(i) === String(key) || (x.name || '').toLowerCase() === String(key).toLowerCase());
  if (!r) return { ok: false, error: 'No rule ' + key };
  fire(r, { user: 'Button', input: '', amount: '', match: r.match || '' }); return { ok: true, message: 'Rule ' + r.name };
};

// -------- rules editor
const optList = (names, cur) => (cur && !names.includes(cur) ? [cur, ...names] : names).map((n) => `<option ${n === cur ? 'selected' : ''}>${esc(n)}</option>`).join('');
function nameChoices(type) {
  if (type === 'reaction') return Object.keys(REACTIONS);
  if (type === 'expression') return expressions.map((e) => e.name);
  if (type === 'motion') return motionNames();
  if (type === 'frame') return FRAMES;
  if (type === 'how') return ['throw', 'drop'];
  if (type === 'what') return Object.keys(LOOKS);
  if (type === 'hold') return ['on', 'off', 'toggle'];
  if (type === 'background') return BACKGROUNDS;
  if (type === 'id') return model ? model.ids : [];
  if (type === 'light') return ['All lights', ...found.lights.filter((l) => l !== 'All lights')];
  if (type === 'scene') return found.scenes.length ? found.scenes : null;
  if (type === 'preset') return Object.keys(LIGHT_PRESETS);
  return null;
}
// What there is to choose from, once connected: the names on the Hue Bridge, and DummyDeck's pads as { id, name }
export const found = { lights: [], scenes: [], pads: [] };
function padSelect(cur, j) {
  const list = found.pads.some((p) => p.id === cur) ? found.pads : [{ id: cur || '', name: cur ? `(${decodeURIComponent(cur)})` : found.pads.length ? 'Choose a pad' : 'Connect to DummyDeck above' }, ...found.pads];
  return `<select data-k="pad" data-j="${j}" style="max-width:190px">${list.map((p) => `<option value="${esc(p.id)}" ${p.id === (cur || '') ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select>`;
}
function actHtml(a, j) {
  const f = ACTS[a.type] || ['?'];
  let h = `<select data-k="type" data-j="${j}">${Object.entries(ACTS).map(([k, v]) => `<option value="${k}" ${k === a.type ? 'selected' : ''}>${v[0]}</option>`).join('')}</select>`;
  for (const fld of f.slice(1)) {
    const key = fld === 'hold' ? 'mode' : fld;
    const ch = nameChoices(fld === 'name' ? a.type : fld === 'mode' ? 'background' : fld);
    if (fld === 'back') h += `<label>for</label><input data-k="seconds" data-j="${j}" size="4" placeholder="stay" title="Seconds until the lights go back to how they were. Empty: they stay." value="${esc(a.seconds)}"><label>s</label>`;
    else if (fld === 'color') h += `<input type="color" title="Light color" data-k="color" data-j="${j}" value="${/^#[0-9a-f]{6}$/i.test(a.color) ? a.color : '#ff0000'}">`;
    else if (fld === 'to') h += `<label>to</label><input data-k="to" data-j="${j}" list="look_${esc(a.what)}" size="12" placeholder="random" title="Pick one, or {input} for what the viewer typed" value="${esc(a.to)}">`;
    else if (fld === 'pad') h += padSelect(a.pad, j);
    else if (ch) h += `<select data-k="${key}" data-j="${j}">${optList(ch, a[key])}</select>`;
    else if (fld === 'snapshot') h += `<label><input type="checkbox" data-k="snapshot" data-j="${j}" ${a.snapshot ? 'checked' : ''}> with picture</label>`;
    else h += `<input data-k="${key}" data-j="${j}" size="${fld === 'text' || fld === 'item' ? 22 : 4}" placeholder="${{ seconds: 'secs', item: 'emoji, emote, {emotes}...', count: 'how many', brightness: '%', strength: '1-100' }[fld] || fld}" value="${esc(a[key])}">`;
  }
  return `<div class="act"><svg viewBox="0 0 24 24"><path d="M4 12h15M13 6l6 6-6 6"/></svg>${h}<button data-del="${j}" title="Remove this action" aria-label="Remove this action"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>`;
}
export function draw() {
  const box = $('#rules'); box.innerHTML = Object.entries(LOOKS).map(([k, l]) => `<datalist id="look_${k}">${[...l.choices, 'random', '{input}', 'normal'].map((c) => `<option value="${c}">`).join('')}</datalist>`).join('');
  rules.forEach((r, i) => {
    const d = document.createElement('div'); d.className = 'rule' + (r.on ? '' : ' off');
    const hint = (KINDS[r.trig] || ['', ''])[1];
    d.innerHTML = `<div class="row" style="margin:0"><input type="checkbox" data-k="on" title="Rule on or off" ${r.on ? 'checked' : ''}>
      <input data-k="name" size="14" title="The rule's name" value="${esc(r.name)}">
      <select data-k="trig">${KINDS[r.trig] ? '' : '<option selected disabled>No longer available</option>'}${[...new Set(Object.values(GROUPS))].map((n) => `<optgroup label="${n}">${Object.entries(KINDS).filter(([k]) => GROUPS[k.split(':')[0]] === n).map(([k, v]) => `<option value="${k}" ${k === r.trig ? 'selected' : ''}>${v[0]}</option>`).join('')}</optgroup>`).join('')}</select>
      ${hint ? `<input data-k="match" size="11" placeholder="${hint}" value="${esc(r.match)}">` : ''}
      ${AMOUNT[r.trig] ? `<input data-k="min" size="4" placeholder="${AMOUNT[r.trig]}" value="${esc(r.min)}">` : ''}
      <label>cooldown</label><input data-k="cooldown" size="2" title="Seconds before it can run again" value="${esc(r.cooldown || 0)}">s
      <button data-test>Test</button><button data-addact>+ action</button><button data-rm title="Delete rule">Delete</button></div>
      ${r.actions.map(actHtml).join('')}`;
    d.querySelectorAll('[data-k]').forEach((el) => el.onchange = () => {
      const k = el.dataset.k, v = el.type === 'checkbox' ? el.checked : el.value;
      if (el.dataset.j !== undefined) {
        const a = r.actions[+el.dataset.j];
        if (k === 'type') { r.actions[+el.dataset.j] = { type: v }; const ch = nameChoices(v === 'background' ? 'background' : v); if (ch && ch.length) r.actions[+el.dataset.j][v === 'background' ? 'mode' : v === 'param' ? 'id' : 'name'] = ch[0]; if (v === 'param') r.actions[+el.dataset.j].id = (nameChoices('id') || [''])[0]; if (v === 'lighting') r.actions[+el.dataset.j].preset = nameChoices('preset')[0]; if (v === 'hue_flash' || v === 'hue_set') Object.assign(r.actions[+el.dataset.j], { light: 'All lights', color: '#ff0000', seconds: v === 'hue_flash' ? 3 : 10 }); if (v === 'controller') r.actions[+el.dataset.j].mode = 'on'; if (v === 'look') Object.assign(r.actions[+el.dataset.j], { what: 'controller', to: 'random', seconds: 60 }); if (v === 'controller_rumble') Object.assign(r.actions[+el.dataset.j], { strength: 60, seconds: 1 }); if (v === 'controller_flash') Object.assign(r.actions[+el.dataset.j], { color: '#ff0000', seconds: 3 }); if (v === 'hue_scene') r.actions[+el.dataset.j].scene = (nameChoices('scene') || [''])[0]; }
        else if (k === 'what') Object.assign(a, { what: v, to: 'random' });
        else a[k] = ['seconds', 'value', 'brightness', 'strength'].includes(k) ? (v === '' ? undefined : +v) : v;
      } else r[k] = ['cooldown', 'min'].includes(k) ? (v === '' ? undefined : +v) : v;
      saveRules(); if (['trig', 'type', 'on', 'what'].includes(k)) draw();
    });
    d.querySelectorAll('[data-del]').forEach((b) => b.onclick = () => { r.actions.splice(+b.dataset.del, 1); saveRules(); draw(); });
    d.querySelector('[data-addact]').onclick = () => { r.actions.push({ type: 'reaction', name: 'nod' }); saveRules(); draw(); };
    d.querySelector('[data-rm]').onclick = () => { rules.splice(i, 1); saveRules(); draw(); };
    d.querySelector('[data-test]').onclick = () => { log(`Test: ${r.name}`); fire(r, { user: 'TestViewer', input: 'hello', amount: r.min || 100, match: r.match || '' }); };
    box.appendChild(d);
  });
}
$('#ruleAdd').onclick = () => { rules.push({ on: true, name: 'New rule', trig: 'twitch:redemption', match: '', cooldown: 5, actions: [{ type: 'reaction', name: 'bonk' }] }); saveRules(); draw(); };
$('#ruleEmotes').onclick = () => {
  if (!rules.some((r) => r.trig === 'twitch:emote')) rules.push({ on: true, name: 'Emotes from Twitch', trig: 'twitch:emote', cooldown: 0, actions: [{ type: 'throw', item: '{emotes}', how: 'drop' }] });
  saveRules(); draw();
};
$('#ruleReset').onclick = () => { if (!confirm('Replace your rules with the examples?')) return; rules = JSON.parse(JSON.stringify(EXAMPLES)); saveRules(); draw(); };
draw();
window.DT_redrawRules = draw;                      // expressions load after this runs
