// The connections page: Twitch, Discord, lights and the rest, DummyDeck, and the Dummy panel in OBS. Only in the desktop app.
import { $ } from './page.js';
import { expressions } from './models.js';
import { REACTIONS, playReaction } from './motions.js';
import { worn, FRAMES, runAction } from './actions.js';
import { heldPad } from './controller.js';
import { live } from './obs.js';
import { rules, found, draw, onEvent } from './rules.js';

const B = window.integBridge;
document.querySelectorAll('[data-react]').forEach((b) => b.onclick = () => playReaction(b.dataset.react));
if (B) setUp(); else { $('#integNet').style.display = 'none'; $('#integNote').style.display = 'block'; }

function setUp() {
  // -------- desktop connections
  B.onEvent(onEvent);
  let hueSeen = '';
  // The heading of a connection's card: how it is, in a word or two
  const inBrief = (v) => {
    const t = String(v || 'off');
    if (/press Sign in once more/.test(t)) return ['wait', 'Sign in again'];
    if (/controller is off/.test(t)) return ['wait', 'Controller off'];
    if (/^(connected|receiving|on http)/.test(t)) return ['on', t.startsWith('on') ? 'On' : 'Connected'];
    if (/^ready/.test(t)) return ['on', 'Ready'];
    if (/^now press/.test(t)) return ['wait', 'Press the button'];
    if (/^enter code/.test(t)) return ['wait', 'Enter the code'];
    if (/^(connecting|looking|reconnecting|disconnected|session refused)/.test(t)) return ['wait', 'Connecting'];
    return /^(off|no |not signed in)/.test(t) ? ['off', ''] : ['error', 'Needs a look'];
  };
  const showCard = (key, [state, words]) => {
    const card = $(`.card[data-conn=${key}]`); card.dataset.state = state; card.querySelector('em').textContent = words;
    const n = document.querySelectorAll('.card[data-state=on]:not([data-conn=control])').length;
    $('#connCount').textContent = n ? `${n} connected` : '';
  };
  // What went on, where the card's own heading doesn't already say so
  const showLine = (id, v) => { $(id).textContent = v; $(id).style.display = v && v !== 'off' && v !== 'connected' ? '' : 'none'; };
  const signedIn = (yes) => { $('#twIn').style.display = yes ? '' : 'none'; $('#twSign').textContent = yes ? 'Sign in again' : 'Sign in'; };
  const showStatus = (st) => {
    for (const [key, id] of [['twitch', '#twSt'], ['streamlabs', '#slSt'], ['streamelements', '#seSt'], ['discord', '#dcSt'], ['psc', '#padSt'], ['games', '#gsSt'], ['hue', '#hueSt'], ['control', '#ctlSt']]) {
      showLine(id, st[key]); showCard(key, inBrief(st[key]));
    }
    showLine('#emSt', st.emotes);
    if (/^connect/.test(st.twitch)) signedIn(true); else if (st.twitch === 'not signed in') signedIn(false);
    $('#slGo').textContent = /^(connect|disconnected)/.test(st.streamlabs) ? 'Stop' : 'Connect';
    $('#seGo').textContent = /^(connect|disconnected|reconnecting)/.test(st.streamelements) ? 'Stop' : 'Connect';
    if (st.hue === 'connected' && hueSeen !== st.hue) B.hueLoad().then((r) => { if (r.ok) { Object.assign(found, { lights: r.lights, scenes: r.scenes }); draw(); } });
    hueSeen = st.hue;
    $('#twGo').textContent = /^(connect|disconnected)/.test(st.twitch) ? 'Stop' : 'Connect';
    $('#dcGo').textContent = /^(connect|disconnected)/.test(st.discord) ? 'Stop' : 'Connect';
  };
  B.onStatus(showStatus);
  B.onTwitchCode((c) => { showLine('#twSt', `A browser window opened. Enter code ${c.code} at ${c.uri}`); });
  B.get().then((g) => {
    signedIn(g.twitchSignedIn);
    if (g.streamelementsHasToken) $('#seToken').placeholder = '(saved)';
    if (g.streamlabsHasToken) $('#slToken').placeholder = '(saved)';
    $('#hueIp').value = g.hueAddress;
    $('#ctlPort').value = g.controlPort; $('#ctlToken').value = g.controlToken || ''; $('#ctlLan').checked = g.controlAllowLan;
    $('#twId').value = g.twitchClientId; $('#dcPrefix').value = g.discordPrefix; $('#dcChan').value = g.discordChannel; $('#odPort').value = g.deckPort; if (g.deckHasPin) $('#odPin').placeholder = '(saved)';
    if (g.discordHasWebhook) $('#dcHook').placeholder = '(saved)';
    if (!g.discordHasToken) $('#dcToken').placeholder = 'paste bot token';
    showStatus(g.status);
  });
  $('#ctlGo').onclick = async () => { const r = await B.control(true, +$('#ctlPort').value || 18765, $('#ctlToken').value.trim(), $('#ctlLan').checked); if (!r.ok) showLine('#ctlSt', r.error); if (r.deck) showLine('#odSt', r.deck); };
  $('#twSign').onclick = async () => {
    const id = $('#twId').value.trim(); if (!id) { showLine('#twSt', 'Paste your Client ID first.'); return; }
    const r = await B.twitchSignIn(id); if (r && r.ok) B.auto('twitchAuto', true);
  };
  $('#twGo').onclick = async () => {
    if ($('#twGo').textContent === 'Stop') { await B.twitchStop(false); B.auto('twitchAuto', false); return; }
    const r = await B.twitchConnect(); if (r.ok) B.auto('twitchAuto', true);
  };
  $('#twOut').onclick = () => { signedIn(false); B.twitchStop(true); B.auto('twitchAuto', false); };
  $('#slGo').onclick = async () => {
    if ($('#slGo').textContent === 'Stop') { await B.streamlabsStop(false); B.auto('streamlabsAuto', false); return; }
    const r = await B.streamlabsConnect($('#slToken').value.trim());
    $('#slToken').value = ''; if (r.ok) { B.auto('streamlabsAuto', true); $('#slToken').placeholder = '(saved)'; }
  };
  $('#slOut').onclick = () => { B.streamlabsStop(true); B.auto('streamlabsAuto', false); $('#slToken').placeholder = 'paste token'; };
  $('#seGo').onclick = async () => {
    if ($('#seGo').textContent === 'Stop') { await B.streamelementsStop(false); B.auto('streamelementsAuto', false); return; }
    const r = await B.streamelementsConnect($('#seToken').value.trim());
    $('#seToken').value = ''; if (r.ok) { B.auto('streamelementsAuto', true); $('#seToken').placeholder = '(saved)'; }
  };
  $('#seOut').onclick = () => { B.streamelementsStop(true); B.auto('streamelementsAuto', false); $('#seToken').placeholder = 'paste token'; };
  const showPad = () => { const on = $('#padOn').checked; localStorage.setItem('dummytuberPad', on ? '1' : ''); if (on !== heldPad.isOn()) { heldPad.show(on); B.padWatch(on); } live.sendPad(); };
  const tones = [...document.querySelectorAll('#padTones button')], markTone = () => { for (const b of tones) b.classList.toggle('on', b.dataset.c === $('#padSkin').value); };
  for (const b of tones) { b.style.background = b.dataset.c; b.onclick = () => { $('#padSkin').value = b.dataset.c; dressPad(); }; }
  const dressPad = () => {
    markTone();
    const look = { hands: $('#padHands').value, pad: $('#padKind').value, skin: $('#padSkin').value, size: +$('#padSize').value };
    localStorage.setItem('dummytuberPadLook', JSON.stringify(look)); heldPad.dress(look); live.sendPad();
  };
  try { const l = JSON.parse(localStorage.getItem('dummytuberPadLook')); if (l) { $('#padHands').value = l.hands; $('#padKind').value = l.pad || 'auto'; $('#padSkin').value = l.skin; $('#padSize').value = l.size; heldPad.dress(l); } } catch (e) {}
  markTone();
  for (const id of ['#padHands', '#padKind', '#padSkin', '#padSize']) $(id).oninput = dressPad;
  $('#padOn').onchange = showPad;
  $('#physics').addEventListener('change', () => { heldPad.sway($('#physics').checked); live.sendPad(); }); heldPad.sway($('#physics').checked);
  B.onPad((s) => { heldPad.move(s); live.sendPad(); });
  $('#padOn').checked = !!localStorage.getItem('dummytuberPad');
  setTimeout(showPad);                               // once the rest of the page is set up
  $('#gsGo').onclick = () => B.gamesSetUp();
  $('#gsOut').onclick = () => B.gamesRemove();
  $('#huePair').onclick = () => B.huePair($('#hueIp').value.trim());
  $('#hueOut').onclick = () => { B.hueForget(); Object.assign(found, { lights: [], scenes: [] }); draw(); };
  $('#dcGo').onclick = async () => {
    if ($('#dcGo').textContent === 'Stop') { await B.discordStop(); B.auto('discordAuto', false); return; }
    const r = await B.discordConnect($('#dcToken').value.trim(), $('#dcPrefix').value.trim() || '!', $('#dcChan').value.trim());
    $('#dcToken').value = ''; if (r.ok) { B.auto('discordAuto', true); $('#dcToken').placeholder = '(saved)'; }
  };
  $('#dcHookSave').onclick = async () => { await B.discordWebhook($('#dcHook').value.trim()); $('#dcHook').value = ''; $('#dcHook').placeholder = '(saved)'; showLine('#dcSt', 'Webhook saved.'); };
  $('#dcTest').onclick = async () => { const r = await runAction({ type: 'discord_post', text: 'Hello from DummyTuber!', snapshot: true }); showLine('#dcSt', r.ok ? 'Posted.' : r.error); };
  async function loadPads(report) {
    const r = await B.deckPads(+$('#odPort').value || 8790, $('#odPin').value.trim());
    if (r.ok) { found.pads = r.pads; $('#odPin').value = ''; $('#odPin').placeholder = '(saved)'; draw(); }
    if (r.ok || report) { showCard('deck', r.ok ? ['on', 'Connected'] : ['error', 'Needs a look']); showLine('#odSt', r.ok ? `Rules can press its ${r.pads.length} pads.` : r.error); }
    else showCard('deck', ['off', 'Not running']);
  }
  $('#odGo').onclick = () => loadPads(true);
  $('#integDetails').addEventListener('toggle', () => { if ($('#integDetails').open && $('#odPin').placeholder === '(saved)') loadPads(false); });
  // -------- the Dummy panel in OBS (see obs_plugin_main.js): sections of buttons, each with the action it runs
  const cap = (s) => String(s).replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
  function panelContent() {
    const section = (title, buttons) => ({ title, buttons });
    const look = (what, to, label) => ({ label, on: (worn.get(what) || {}).to === to, act: { type: 'look', what, to } });
    const out = [
      section('Reactions', [...Object.keys(REACTIONS).map((n) => ({ label: cap(n), act: { type: 'reaction', name: n } })), { label: 'Throw', act: { type: 'throw', item: 'random', count: 1 } }]),
      section('Expressions', expressions.map((e) => ({ label: e.name, on: !!e.on, act: { type: 'expression', name: e.name, mode: 'toggle' } }))),
      section('Camera', [...FRAMES.map((n) => ({ label: cap(n), act: { type: 'frame', name: n } })), { label: 'Center tracking', act: { type: 'center' } }]),
      section('Controller', [{ label: 'In hand', on: heldPad.isOn(), act: { type: 'controller', mode: 'toggle' } },
        ...(heldPad.isOn() ? [look('controller', 'playstation 4', 'PS4'), look('controller', 'playstation 5', 'PS5'), look('controller', 'xbox', 'Xbox'), look('controller', 'switch', 'Switch Pro'),
          look('hands', 'robot', 'Robot hands'), look('hands', 'human', 'Human hands')] : []),
        ...(worn.size ? [{ label: 'Back to normal', act: { type: 'look_reset' } }] : [])]),
      section('Lights', found.scenes.map((n) => ({ label: n, act: { type: 'hue_scene', scene: n } }))),
      section('Rules', rules.filter((r) => r.name).map((r) => ({ label: r.name, act: { type: 'rule', name: r.name } }))),
    ];
    const pages = new Map();
    for (const p of found.pads) { const [page, ...rest] = p.name.split(': '); if (!pages.has(page)) pages.set(page, []); pages.get(page).push({ label: rest.join(': '), act: { type: 'deck_press', pad: p.id } }); }
    for (const [page, buttons] of pages) out.push(section('DummyDeck: ' + page, buttons));
    return { sections: out.filter((s) => s.buttons.length) };
  }
  const P = window.obsPluginBridge;
  if (P) {
    let timer = 0, sent = '';
    const tell = () => { const c = panelContent(), t = JSON.stringify(c); if (t !== sent) { sent = t; P.panel(c); } };
    const watched = (n) => {                         // only while the panel is open in OBS
      clearInterval(timer); timer = 0;
      if (n) { sent = ''; tell(); timer = setInterval(tell, 250); if ($('#odPin').placeholder === '(saved)') loadPads(false); }
      plug();
    };
    const plug = async (said) => {
      const s = await P.state(); $('#obsPlug').style.display = 'block';
      const inst = (s.places || []).filter((p) => p.installed);
      $('#plugGo').textContent = inst.length ? 'Install again' : 'Install OBS plugin'; $('#plugOut').style.display = inst.length ? '' : 'none';
      $('#plugSt').textContent = said || (s.panels ? 'Connected to OBS.' : inst.length ? `Installed in ${inst.map((p) => p.name).join(' and ')}. OBS isn't connected.` : s.places && s.places.length ? `Found ${s.places.map((p) => p.name).join(' and ')}.` : "Couldn't find OBS on this PC.");
    };
    $('#plugGo').onclick = () => P.install().then((r) => plug(r.ok ? r.message : r.error));
    $('#plugOut').onclick = () => P.remove().then((r) => plug(r.ok ? r.message : r.error));
    P.onPanels(watched); P.state().then((s) => watched(s.panels));      // OBS may already be there when this page reloads
  }
  $('#odAdd').onclick = async () => {
    // each body is a Control API action; integrations_main.js turns it into a DummyDeck button
    const btns = expressions.map((e) => ({ label: e.name, icon: '🎭', body: { type: 'expression', name: e.name } }));
    btns.push({ label: 'Clear', icon: '🧽', color: '#5B6170', body: { type: 'clear_expressions' } });
    const icons = { bonk: '🔨', nod: '👍', shake: '🙅', wave: '👋', laugh: '😂', spin_eyes: '🌀' };
    Object.keys(REACTIONS).forEach((n) => btns.push({ label: n.replace('_', ' ').replace(/^./, (c) => c.toUpperCase()), icon: icons[n] || '✨', color: '#2C2F37', body: { type: 'reaction', name: n } }));
    btns.push({ label: 'Throw', icon: '🍅', color: '#2C2F37', body: { type: 'throw', item: 'random', count: 1 } });
    btns.push({ label: 'Center', icon: '🎯', color: '#5B6170', body: { type: 'center' } });
    btns.push({ label: 'Green', icon: '🟩', color: '#1E7D3A', body: { type: 'background', mode: 'green' } });
    const r = await B.deckAdd(+$('#odPort').value || 8790, $('#odPin').value.trim(), btns);
    if (r.ok) { $('#odPin').value = ''; $('#odPin').placeholder = '(saved)'; }
    showLine('#odSt', r.ok
      ? `Added a "DummyTuber" page with ${r.buttons} buttons (expressions light up on your phone while on).`
      : r.error);
  };
}
