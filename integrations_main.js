// DummyTuber integrations (Electron main process):
//  - Control API: a small local HTTP API (default http://127.0.0.1:18765) that Stream Deck, DummyDeck, Streamer.bot,
//    Touch Portal etc. can call to trigger expressions, motions and more. Actions run in the page (renderer).
//  - Twitch: Device Code sign-in, then EventSub over WebSocket for channel point redemptions, chat commands,
//    follows, subs, gift subs, bits and raids.
//  - Streamlabs and StreamElements: tips, and YouTube events through Streamlabs (streamlabs_main.js, streamelements_main.js).
//  - DummyController: the controller in the avatar's hands, rumble and lightbar flashes (psc_main.js).
//  - Counter-Strike 2 and Dota 2 events (games_main.js).
//  - Philips Hue: lights that rules can change (hue_main.js).
//  - Discord: a bot (Gateway WebSocket) that reads "!commands" in your server, and webhooks to post messages / snapshots.
// Secrets (Twitch, Streamlabs and StreamElements tokens, Hue key, Discord bot token, webhook URL) are stored encrypted with Electron's safeStorage.
const http = require('http');
const fs = require('fs');
const path = require('path');
const { safeStorage, shell } = require('electron');
const { createHue } = require('./hue_main');
const { createEmotes } = require('./emotes_main');
const { createStreamlabs } = require('./streamlabs_main');
const { createStreamElements } = require('./streamelements_main');
const { createPsc } = require('./psc_main');
const { createGames } = require('./games_main');
const WS = globalThis.WebSocket || require('ws');

const URLS = {            // overridable for testing
  twitchId: process.env.DT_TWITCH_ID_URL || 'https://id.twitch.tv',
  twitchApi: process.env.DT_TWITCH_API_URL || 'https://api.twitch.tv',
  twitchEventSub: process.env.DT_TWITCH_EVENTSUB_URL || 'wss://eventsub.wss.twitch.tv/ws',
  streamlabs: process.env.DT_STREAMLABS_URL || 'wss://sockets.streamlabs.com',
  streamelements: process.env.DT_STREAMELEMENTS_URL || 'wss://astro.streamelements.com',
  discordApi: process.env.DT_DISCORD_API_URL || 'https://discord.com/api/v10',
  discordGateway: process.env.DT_DISCORD_GATEWAY_URL || 'wss://gateway.discord.gg/?v=10&encoding=json',
};
const TWITCH_SCOPES = ['channel:read:redemptions', 'moderator:read:followers', 'channel:read:subscriptions', 'bits:read', 'user:read:chat',
  'channel:read:hype_train', 'channel:read:ads', 'channel:read:goals', 'channel:read:polls', 'channel:read:predictions'];

let send = () => {};              // (channel, ...args) -> renderer
let runInPage = async () => ({ ok: false, error: 'not ready' });
let store = {};                   // persisted settings (secrets encrypted)
let STORE_PATH = null;
const status = { control: 'off', twitch: 'off', streamlabs: 'off', streamelements: 'off', psc: 'off', games: 'off', discord: 'off', hue: 'off', emotes: '' };
const setStatus = (k, v) => { status[k] = v; send('integ:status', { ...status }); };
const event = (ev) => send('integ:event', ev);
const emotes = createEmotes({ setStatus: (v) => setStatus('emotes', v) });
// A chat message is a possible command, and separately the emotes in it
function chatEvent(ev, text, fragments) {
  event(ev);
  const found = emotes.inMessage(text, fragments);
  if (found.length) event({ src: ev.src, kind: 'emote', user: ev.user, match: found.map((e) => e.name || e).join(' '), amount: found.length, input: '', emotes: found.slice(0, 30) });
}

// ------------------------------------------------------------ settings (secrets encrypted at rest)
const enc = (s) => (s && safeStorage.isEncryptionAvailable() ? 'enc:' + safeStorage.encryptString(s).toString('base64') : s ? 'raw:' + s : '');
const dec = (s) => { if (!s) return ''; if (s.startsWith('enc:')) { try { return safeStorage.decryptString(Buffer.from(s.slice(4), 'base64')); } catch (e) { return ''; } } return s.startsWith('raw:') ? s.slice(4) : s; };
function loadStore(dir) { STORE_PATH = path.join(dir, 'integrations.json'); try { store = JSON.parse(fs.readFileSync(STORE_PATH, 'utf8')); } catch (e) { store = {}; } }
function saveStore() { try { fs.writeFileSync(STORE_PATH, JSON.stringify(store, null, 1)); } catch (e) { /* ignore */ } }
const secret = (k) => dec(store[k]);
const setSecret = (k, v) => { store[k] = enc(v); saveStore(); };

// ------------------------------------------------------------ Control API
let controlServer = null;
// GET /api/events: the state now and after every change, so other apps (DummyDeck) don't have to keep asking
const CHECK_MS = 250, KEEPALIVE_MS = 5000;
const listeners = new Set();
let checkTimer = null, checking = false, lastSaid = 0;
async function tellListeners() {
  if (checking || !listeners.size) return;
  checking = true;
  try {
    const state = JSON.stringify(await runInPage({ type: '_state' })), now = Date.now();
    const alive = now - lastSaid >= KEEPALIVE_MS;
    for (const l of listeners) {
      if (l.said !== state) { l.said = state; l.res.write(`data: ${state}\n\n`); } else if (alive) l.res.write(': \n\n');
    }
    if (alive) lastSaid = now;
  } finally { checking = false; }
}
function listen(res, headers) {
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', ...headers });
  const me = { res, said: '' };
  listeners.add(me);
  res.on('close', () => { listeners.delete(me); if (!listeners.size) { clearInterval(checkTimer); checkTimer = null; } });
  if (!checkTimer) checkTimer = setInterval(tellListeners, CHECK_MS);
  tellListeners();
}
// Without a token, any web page open in a browser on this PC could poke the port, so browser requests are refused.
// Tools (DummyDeck, curl) send neither header. The Stream Deck plugin is a local file, so its origin is "null" or file:.
// Plain GETs (an <img> link) carry no Origin but do carry Sec-Fetch-Site. "same-origin" is refused too: this API serves
// no pages, so that only happens when a site points its own name at 127.0.0.1 (DNS rebinding).
function fromWebPage(headers) {
  const origin = headers.origin, site = headers['sec-fetch-site'];
  if (origin) return origin !== 'null' && !/^(file|streamdeck):/.test(origin);
  return !!site && site !== 'none';
}
function startControl(port, token, allowLan) {
  stopControl();
  store.controlPort = port; store.controlAllowLan = !!allowLan; setSecret('controlToken', token || ''); saveStore();
  return new Promise((ok) => {
    const srv = http.createServer(async (req, res) => {
      const cors = { 'Access-Control-Allow-Origin': req.headers.origin || '*', 'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-DummyTuber-Token', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' };
      const reply = (code, obj) => { res.writeHead(code, Object.assign({ 'Content-Type': 'application/json' }, cors)); res.end(JSON.stringify(obj)); };
      if (req.method === 'OPTIONS') { res.writeHead(204, cors); return res.end(); }
      const url = new URL(req.url, 'http://x');
      const tok = secret('controlToken');
      const given = req.headers['x-dummytuber-token'] || (req.headers.authorization || '').replace(/^Bearer\s+/i, '') || url.searchParams.get('token') || '';
      if (!tok && fromWebPage(req.headers)) return reply(403, { ok: false, error: 'Requests from web pages need a token (set one under Connections > Control API)' });
      if (tok && given !== tok) return reply(401, { ok: false, error: 'Token required (X-DummyTuber-Token header or ?token=)' });
      try {
        if (url.pathname === '/api/state' && req.method === 'GET') return reply(200, await runInPage({ type: '_state' }));
        if (url.pathname === '/api/events' && req.method === 'GET') return listen(res, cors);
        if (url.pathname === '/api/action') {
          let action;
          if (req.method === 'GET') action = Object.fromEntries(url.searchParams.entries());
          else { const body = await new Promise((r) => { let b = ''; req.on('data', (c) => { b += c; if (b.length > 1e6) req.destroy(); }); req.on('end', () => r(b)); }); action = body ? JSON.parse(body) : {}; }
          delete action.token;
          event({ src: 'control', kind: 'action', detail: action.type || '' });
          const done = await runInPage(action); tellListeners();
          return reply(200, done);
        }
        if (url.pathname === '/' || url.pathname === '/api') return reply(200, { ok: true, app: 'DummyTuber', endpoints: ['GET /api/state', 'GET /api/events', 'POST /api/action {type, ...}', 'GET /api/action?type=...'] });
        reply(404, { ok: false, error: 'Unknown endpoint' });
      } catch (e) { reply(400, { ok: false, error: e.message }); }
    });
    srv.on('error', (e) => { setStatus('control', 'error: ' + (e.code === 'EADDRINUSE' ? `port ${port} is in use` : e.message)); ok({ ok: false, error: e.message }); });
    srv.listen(port, allowLan ? '0.0.0.0' : '127.0.0.1', () => { controlServer = srv; setStatus('control', `on http://${allowLan ? '<this PC>' : '127.0.0.1'}:${port}`); ok({ ok: true, port }); });
  });
}
function stopControl() { for (const l of listeners) l.res.end(); if (controlServer) { controlServer.close(); controlServer = null; } setStatus('control', 'off'); }

// ------------------------------------------------------------ Twitch
const tw = { ws: null, user: null, stop: false, keepTimer: null, refreshing: null };
async function jsonFetch(url, opts = {}) {
  const r = await fetch(url, opts);
  const txt = await r.text(); let j = null; try { j = txt ? JSON.parse(txt) : {}; } catch (e) { j = { raw: txt }; }
  if (!r.ok) { const err = new Error((j && (j.message || (j.error && j.error.message) || j.error)) || 'HTTP ' + r.status); err.status = r.status; err.body = j; throw err; }
  return j;
}
const form = (o) => new URLSearchParams(o).toString();
const postForm = (url, o) => jsonFetch(url, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: form(o) });
// Sign-in with a code on the service's own page (OAuth's device flow). Resolves to the tokens.
let signIns = {};                 // the newest one per service counts
async function deviceSignIn({ key, channel, deviceUrl, tokenUrl, ask, poll }) {
  const mine = signIns[key] = (signIns[key] || 0) + 1;
  const d = await postForm(deviceUrl, ask);
  const uri = d.verification_uri || d.verification_url;
  setStatus(key, `enter code ${d.user_code} at ${uri}`);
  shell.openExternal(uri);
  send(channel, { code: d.user_code, uri });
  const until = Date.now() + d.expires_in * 1000;
  let interval = (d.interval ?? 5) * 1000;
  while (Date.now() < until) {
    await new Promise((r) => setTimeout(r, interval));
    if (signIns[key] !== mine) throw Object.assign(new Error('cancelled'), { cancelled: true });
    try { return await postForm(tokenUrl, { ...poll, device_code: d.device_code, grant_type: 'urn:ietf:params:oauth:grant-type:device_code' }); }
    catch (e) {
      const m = String((e.body && e.body.error) || '') + ' ' + String(e.message || '');
      if (/authorization_pending/i.test(m) || !e.status) continue;       // no status: the network was away for a moment
      if (/slow_down/i.test(m)) { interval += 5000; continue; }
      throw new Error('sign-in failed: ' + e.message);
    }
  }
  throw new Error('sign-in timed out');
}
async function twitchSignIn(clientId) {
  store.twitchClientId = clientId; saveStore();
  const scopes = TWITCH_SCOPES.join(' ');
  const t = await deviceSignIn({ key: 'twitch', channel: 'integ:twitchCode', deviceUrl: URLS.twitchId + '/oauth2/device', tokenUrl: URLS.twitchId + '/oauth2/token',
    ask: { client_id: clientId, scopes }, poll: { client_id: clientId, scopes } });
  setSecret('twitchAccess', t.access_token); setSecret('twitchRefresh', t.refresh_token || '');
  return twitchConnect();
}
async function twRefresh() {
  const rt = secret('twitchRefresh'); if (!rt) throw new Error('Signed out. Sign in to Twitch again.');
  const t = await jsonFetch(URLS.twitchId + '/oauth2/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: form({ client_id: store.twitchClientId, grant_type: 'refresh_token', refresh_token: rt }) });
  setSecret('twitchAccess', t.access_token); if (t.refresh_token) setSecret('twitchRefresh', t.refresh_token);
}
async function helix(method, p, body) {
  const call = () => jsonFetch(URLS.twitchApi + '/helix' + p, { method, headers: { 'Client-Id': store.twitchClientId, Authorization: 'Bearer ' + secret('twitchAccess'), 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  try { return await call(); } catch (e) { if (e.status === 401) { await twRefresh(); return call(); } throw e; }
}
async function twitchConnect() {
  tw.stop = false;
  if (!secret('twitchAccess')) { setStatus('twitch', 'not signed in'); return { ok: false, error: 'not signed in' }; }
  let v;
  try { v = await jsonFetch(URLS.twitchId + '/oauth2/validate', { headers: { Authorization: 'OAuth ' + secret('twitchAccess') } }); }
  catch (e) { if (e.status === 401) { try { await twRefresh(); v = await jsonFetch(URLS.twitchId + '/oauth2/validate', { headers: { Authorization: 'OAuth ' + secret('twitchAccess') } }); } catch (e2) { setStatus('twitch', e2.message); return { ok: false, error: e2.message }; } } else { setStatus('twitch', 'error: ' + e.message); return { ok: false, error: e.message }; } }
  tw.user = { id: v.user_id, login: v.login }; tw.scopes = v.scopes || TWITCH_SCOPES;
  emotes.load(v.user_id, async () => {
    const lists = await Promise.all(['/chat/emotes/global', '/chat/emotes?broadcaster_id=' + v.user_id].map((p) => helix('GET', p)));
    return lists.flatMap((l) => l.data || []).map((e) => [e.name, 'twitch/' + e.id]);
  });
  openEventSub(URLS.twitchEventSub);
  return { ok: true, login: v.login };
}
const TWITCH_MORE = [       // [name, permission, [[event, version]]]
  ['Hype Trains', 'channel:read:hype_train', [['channel.hype_train.begin', '2'], ['channel.hype_train.progress', '2'], ['channel.hype_train.end', '2']]],
  ['ad breaks', 'channel:read:ads', [['channel.ad_break.begin', '1']]],
  ['goals', 'channel:read:goals', [['channel.goal.end', '1']]],
  ['polls', 'channel:read:polls', [['channel.poll.begin', '1'], ['channel.poll.end', '1']]],
  ['predictions', 'channel:read:predictions', [['channel.prediction.begin', '1'], ['channel.prediction.lock', '1'], ['channel.prediction.end', '1']]],
];
// These are about the channel, not a viewer: {user} is the channel, {input} the title, or who or what won
function twitchMore(t, e) {
  const say = (kind, amount = '', input = '') => event({ src: 'twitch', kind, user: e.broadcaster_user_name || tw.user.login, amount, input });
  if (t === 'channel.hype_train.begin') { tw.hype = e.level || 1; say('hypetrain', tw.hype); }
  else if (t === 'channel.hype_train.progress') { if (e.level > (tw.hype || 1)) say('hypelevel', e.level); tw.hype = e.level; }
  else if (t === 'channel.hype_train.end') { tw.hype = 0; say('hypeend', e.level); }
  else if (t === 'channel.ad_break.begin') {
    say('ad', e.duration_seconds);
    clearTimeout(tw.adTimer); tw.adTimer = setTimeout(() => say('adend', e.duration_seconds), (Number(e.duration_seconds) || 0) * 1000);   // Twitch doesn't tell when it's over
  }
  else if (t === 'channel.goal.end') { if (e.is_achieved) say('goal', e.target_amount, e.description || ''); }
  else if (t === 'channel.poll.begin') say('poll', '', e.title);
  else if (t === 'channel.poll.end') {
    if (e.status === 'archived') return;                    // hidden from the channel later on; it ended before
    const best = Math.max(0, ...(e.choices || []).map((c) => c.votes || 0));
    say('pollend', best, best ? e.choices.filter((c) => c.votes === best).map((c) => c.title).join(' / ') : 'nobody voted');
  }
  else if (t === 'channel.prediction.begin') say('prediction', '', e.title);
  else if (t === 'channel.prediction.lock') say('predictionlock', '', e.title);
  else if (t === 'channel.prediction.end') { const won = (e.outcomes || []).find((o) => o.id === e.winning_outcome_id); if (e.status === 'resolved' && won) say('predictionend', won.users || '', won.title); }
}
// replacing: the socket Twitch asked us to move away from. Its subscriptions carry over to the new one, so they are not
// made again, and it stays open until the new one is welcomed so that no events are missed.
function openEventSub(url, replacing) {
  if (tw.ws && tw.ws !== replacing) { try { tw.ws.close(); } catch (e) { /* closed */ } }
  if (!replacing) setStatus('twitch', `connecting as ${tw.user.login}...`);
  const ws = new WS(url); tw.ws = ws;
  let keepaliveMs = 15000;
  const arm = () => { clearTimeout(tw.keepTimer); tw.keepTimer = setTimeout(() => { if (tw.ws === ws) ws.close(); }, keepaliveMs + 10000); };
  ws.onmessage = async (m) => {
    let j; try { j = JSON.parse(typeof m.data === 'string' ? m.data : m.data.toString()); } catch (e) { return; }
    const type = j.metadata && j.metadata.message_type;
    if (tw.ws === ws) arm();
    if (type === 'session_welcome') {
      keepaliveMs = (j.payload.session.keepalive_timeout_seconds || 10) * 1000;
      if (replacing) { try { replacing.close(); } catch (e) { /* closed */ } return; }
      const sid = j.payload.session.id, b = tw.user.id;
      const subs = [
        ['channel.channel_points_custom_reward_redemption.add', '1', { broadcaster_user_id: b }],
        ['channel.chat.message', '1', { broadcaster_user_id: b, user_id: b }],
        ['channel.follow', '2', { broadcaster_user_id: b, moderator_user_id: b }],
        ['channel.subscribe', '1', { broadcaster_user_id: b }],
        ['channel.subscription.gift', '1', { broadcaster_user_id: b }],
        ['channel.cheer', '1', { broadcaster_user_id: b }],
        ['channel.raid', '1', { to_broadcaster_user_id: b }],
      ];
      const failed = [], subscribe = (type, version, condition) => helix('POST', '/eventsub/subscriptions', { type, version, condition, transport: { method: 'websocket', session_id: sid } });
      for (const s of subs) { try { await subscribe(...s); } catch (e) { failed.push(s[0].replace('channel.', '') + ' (' + e.message + ')'); } }
      // Added later, so an older sign-in doesn't cover them; and Twitch keeps some for Affiliates and Partners
      const again = [];
      for (const [name, scope, types] of TWITCH_MORE) {
        if (!tw.scopes.includes(scope)) { again.push(name); continue; }
        try { for (const [type, version] of types) await subscribe(type, version, { broadcaster_user_id: b }); } catch (e) { failed.push(name + ' (' + e.message + ')'); }
      }
      if (tw.ws !== ws) return;
      setStatus('twitch', `connected as ${tw.user.login}` + (failed.length ? ` · not available: ${failed.join(', ')}` : '') + (again.length ? ` · press Sign in once more to add ${again.join(', ')}` : ''));
    } else if (type === 'session_reconnect') {
      openEventSub(j.payload.session.reconnect_url, ws);
    } else if (type === 'notification') {
      const t = j.payload.subscription.type, e = j.payload.event || {};
      const user = e.user_name || e.chatter_user_name || e.from_broadcaster_user_name || e.user_login || 'someone';
      if (t === 'channel.channel_points_custom_reward_redemption.add') event({ src: 'twitch', kind: 'redemption', match: e.reward && e.reward.title, user, input: e.user_input || '', amount: e.reward && e.reward.cost });
      else if (t === 'channel.chat.message') { const text = (e.message && e.message.text) || ''; chatEvent({ src: 'twitch', kind: 'chat', match: text.trim().split(/\s+/)[0].toLowerCase(), user, input: text.trim().split(/\s+/).slice(1).join(' ') }, text, (e.message && e.message.fragments) || null); }
      else if (t === 'channel.follow') event({ src: 'twitch', kind: 'follow', user });
      else if (t === 'channel.subscribe') event({ src: 'twitch', kind: 'sub', user, amount: Number(String(e.tier || '1000')) / 1000 });
      else if (t === 'channel.subscription.gift') event({ src: 'twitch', kind: 'giftsub', user, amount: e.total || 1 });
      else if (t === 'channel.cheer') event({ src: 'twitch', kind: 'cheer', user: e.is_anonymous ? 'Anonymous' : user, amount: e.bits, input: e.message || '' });
      else if (t === 'channel.raid') event({ src: 'twitch', kind: 'raid', user, amount: e.viewers });
      else twitchMore(t, e);
    }
  };
  ws.onclose = () => {
    if (replacing) { try { replacing.close(); } catch (e) { /* closed */ } }
    if (tw.ws !== ws) return;          // replaced (reconnect)
    clearTimeout(tw.keepTimer);
    tw.ws = null;
    if (tw.stop) { setStatus('twitch', 'off'); return; }
    setStatus('twitch', 'disconnected, retrying in 5 s...');
    setTimeout(() => { if (!tw.stop) twitchConnect(); }, 5000);
  };
  ws.onerror = () => {};
}
async function twitchRewards() {
  if (!tw.user) return { ok: false, error: 'not connected' };
  try { const r = await helix('GET', '/channel_points/custom_rewards?broadcaster_id=' + tw.user.id); return { ok: true, rewards: (r.data || []).map((x) => x.title) }; }
  catch (e) { return { ok: false, error: e.message }; }
}
function twitchStop(signOut) { tw.stop = true; clearTimeout(tw.adTimer); emotes.stop(); if (tw.ws) { try { tw.ws.close(); } catch (e) { /* closed */ } } tw.ws = null; if (signOut) { setSecret('twitchAccess', ''); setSecret('twitchRefresh', ''); } setStatus('twitch', 'off'); }

// ------------------------------------------------------------ Streamlabs
const streamlabs = createStreamlabs({ url: URLS.streamlabs, token: () => secret('streamlabsToken'), setStatus: (v) => setStatus('streamlabs', v), event });

// ------------------------------------------------------------ StreamElements, DummyController, games
const streamelements = createStreamElements({ url: URLS.streamelements, token: () => secret('streamelementsToken'), setStatus: (v) => setStatus('streamelements', v), event });
const psc = createPsc({ input: (s) => send('integ:pad', s), setStatus: (v) => setStatus('psc', v) });
const games = createGames({ event, setStatus: (v) => setStatus('games', v), store: { get: () => ({ token: secret('gamesToken') }), set: (o) => setSecret('gamesToken', o.token) } });

// ------------------------------------------------------------ Philips Hue
const hue = createHue({ setStatus: (v) => setStatus('hue', v), store: {
  get: () => ({ address: store.hueAddress, paired: store.huePaired, certificate: store.hueCertificate, key: secret('hueKey') }),
  set: (o) => { for (const k of ['address', 'paired', 'certificate']) if (k in o) store['hue' + k[0].toUpperCase() + k.slice(1)] = o[k]; if ('key' in o) setSecret('hueKey', o.key); saveStore(); } } });

// ------------------------------------------------------------ Discord
const dc = { ws: null, stop: false, hb: null, seq: null, user: null };
function discordConnect(token, prefix) {
  if (token) setSecret('discordToken', token);
  if (prefix !== undefined) { store.discordPrefix = prefix || '!'; saveStore(); }
  token = secret('discordToken');
  if (!token) { setStatus('discord', 'no bot token'); return { ok: false, error: 'no bot token' }; }
  dc.stop = false;
  if (dc.ws) { try { dc.ws.close(); } catch (e) { /* closed */ } }
  setStatus('discord', 'connecting...');
  const ws = new WS(URLS.discordGateway); dc.ws = ws;
  ws.onmessage = (m) => {
    let j; try { j = JSON.parse(typeof m.data === 'string' ? m.data : m.data.toString()); } catch (e) { return; }
    if (j.s !== null && j.s !== undefined) dc.seq = j.s;
    if (j.op === 10) {
      clearInterval(dc.hb);
      dc.hb = setInterval(() => { try { ws.send(JSON.stringify({ op: 1, d: dc.seq })); } catch (e) { /* closed */ } }, j.d.heartbeat_interval);
      // GUILD_MESSAGES | DIRECT_MESSAGES | MESSAGE_CONTENT (the last must be switched on in the Developer Portal)
      ws.send(JSON.stringify({ op: 2, d: { token, intents: (1 << 9) | (1 << 12) | (1 << 15), properties: { os: process.platform, browser: 'DummyTuber', device: 'DummyTuber' } } }));
    } else if (j.op === 0 && j.t === 'READY') {
      dc.user = j.d.user; setStatus('discord', `connected as ${j.d.user.username}`);
    } else if (j.op === 0 && j.t === 'MESSAGE_CREATE') {
      const msg = j.d; if (!msg || (msg.author && msg.author.bot)) return;
      const pre = store.discordPrefix || '!', text = (msg.content || '').trim();
      if (store.discordChannel && msg.channel_id !== store.discordChannel) return;
      if (!text.startsWith(pre)) return;
      const parts = text.split(/\s+/);
      event({ src: 'discord', kind: 'command', match: parts[0].toLowerCase(), user: (msg.member && msg.member.nick) || (msg.author && (msg.author.global_name || msg.author.username)) || 'someone', input: parts.slice(1).join(' ') });
    } else if (j.op === 9) { setStatus('discord', 'session refused, reconnecting...'); ws.close(); }
  };
  ws.onclose = (e) => {
    clearInterval(dc.hb);
    if (dc.ws !== ws) return; dc.ws = null;
    if (dc.stop) { setStatus('discord', 'off'); return; }
    if (e && e.code === 4004) { setStatus('discord', 'the bot token was rejected'); return; }
    if (e && e.code === 4014) { setStatus('discord', 'Message Content intent is off: switch it on for your bot in the Discord Developer Portal'); return; }
    setStatus('discord', 'disconnected, retrying in 5 s...');
    setTimeout(() => { if (!dc.stop) discordConnect(); }, 5000);
  };
  ws.onerror = () => {};
  return { ok: true };
}
function discordStop() { dc.stop = true; if (dc.ws) { try { dc.ws.close(); } catch (e) { /* closed */ } } dc.ws = null; setStatus('discord', 'off'); }
async function discordPost(text, pngBase64) {
  const url = secret('discordWebhook');
  if (!url) return { ok: false, error: 'No Discord webhook URL set' };
  try {
    let r;
    if (pngBase64) {
      const fd = new FormData();
      fd.append('payload_json', JSON.stringify({ content: text || '', username: 'DummyTuber' }));
      fd.append('files[0]', new Blob([Buffer.from(pngBase64, 'base64')], { type: 'image/png' }), 'dummytuber.png');
      r = await fetch(url, { method: 'POST', body: fd });
    } else r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ content: text || '', username: 'DummyTuber' }) });
    return r.ok ? { ok: true } : { ok: false, error: 'Discord replied HTTP ' + r.status };
  } catch (e) { return { ok: false, error: e.message }; }
}

// ------------------------------------------------------------ DummyDeck (formerly OpenDeck): add a DummyTuber page
// DummyDeck's REST API needs its 6-digit pairing PIN on every call (X-DummyDeck-Pin), including from this PC.
// Buttons are native "dummytuber" actions, so they light up on the phone while an expression is on.
const DECK_DEFAULT_PORT = 8790;
async function deckCall(base, pin, method, route, body, timeout = 8000) {
  const headers = { 'X-DummyDeck-Pin': pin || '' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const r = await fetch(base + route, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(timeout) });
  let j = {}; try { j = await r.json(); } catch (e) { /* not JSON */ }
  return { status: r.status, ok: r.ok, json: j };
}
function deckError(res) {
  if (res.status === 401) return 'DummyDeck wants its 6-digit PIN (shown in its terminal and in Config Studio). Check the PIN field.';
  if (res.status === 429) return (res.json && res.json.error) || 'Too many wrong PINs; wait a bit and try again.';
  return (res.json && res.json.error) || 'HTTP ' + res.status;
}
const deckBase = (port) => `http://127.0.0.1:${port || DECK_DEFAULT_PORT}`;
const deckUnreachable = (base, e) => `Couldn't reach DummyDeck at ${base} (${e.message}). Is the DummyDeck server running on this PC?`;
const padId = (page, button) => encodeURIComponent(page) + '/' + encodeURIComponent(button);
// Every pad on every page, for the rule editor: [{ id, name }]
async function deckPads(deckPort, pin) {
  const base = deckBase(deckPort);
  let res; try { res = await deckCall(base, pin, 'GET', '/api/profiles'); } catch (e) { return { ok: false, error: deckUnreachable(base, e) }; }
  if (!res.ok) return { ok: false, error: deckError(res) };
  return { ok: true, pads: (res.json.profiles || []).flatMap((p) => (p.buttons || []).map((b) => ({ id: padId(p.id, b.id), name: `${p.name || p.id}: ${b.label || b.icon || b.id}` }))) };
}
async function deckPress(deckPort, pin, pad) {
  if (!pin) return { ok: false, error: 'Connect to DummyDeck first (Stream Deck and DummyDeck, above)' };
  const base = deckBase(deckPort), [page, button] = String(pad || '').split('/').map(decodeURIComponent);
  if (!button) return { ok: false, error: 'No DummyDeck pad chosen' };
  let res;       // a pad can run a long sequence, so give it time
  try { res = await deckCall(base, pin, 'POST', '/api/press', { profile_id: page, button_id: button }, 120000); } catch (e) { return { ok: false, error: deckUnreachable(base, e) }; }
  if (res.status === 404) return { ok: false, error: 'This DummyDeck is too old to press pads for other apps. Update it.' };
  if (!res.ok) return { ok: false, error: deckError(res) };
  return res.json.ok ? { ok: true, message: 'DummyDeck: ' + res.json.message } : { ok: false, error: 'DummyDeck: ' + res.json.message };
}
// Tell DummyDeck where this Control API is
const deckLink = (base, pin, control) => deckCall(base, pin, 'PUT', '/api/integrations/dummytuber',
  { enabled: true, settings: { host: '127.0.0.1', port: control.port, token: control.token || '' } });
// buttons: [{ label, icon?, color?, body }], where body is a Control API action
async function deckAddPage(deckPort, pin, buttons, control) {
  const base = deckBase(deckPort);
  let res;
  try { res = await deckCall(base, pin, 'GET', '/api/profiles'); }
  catch (e) { return { ok: false, error: deckUnreachable(base, e) }; }
  if (!res.ok) return { ok: false, error: deckError(res) };
  let profiles = res.json.profiles || [];

  // Point DummyDeck's DummyTuber integration at this Control API (same PC), so native buttons work.
  try {
    const put = await deckLink(base, pin, control);
    if (put.status === 404) return { ok: false, error: 'This DummyDeck is too old to work with DummyTuber. Update it.' };
    if (!put.ok) return { ok: false, error: "Couldn't set up DummyDeck's DummyTuber integration: " + deckError(put) };
  } catch (e) { return { ok: false, error: `Lost the connection to DummyDeck (${e.message})` }; }

  const cols = 4, rows = Math.min(8, Math.max(1, Math.ceil(buttons.length / cols)));
  const actionFor = (b) => {
    const { type, ...rest } = b.body;
    return Object.assign({ type: 'dummytuber', op: type }, type === 'expression' ? { mode: 'toggle' } : {}, rest);
  };
  const page = { id: 'dummytuber', name: 'DummyTuber', rows, cols, buttons: buttons.slice(0, rows * cols).map((b, i) => ({
    id: 'dt_' + i, row: Math.floor(i / cols), col: i % cols, label: b.label, icon: b.icon || '🎭', color: b.color || '#F2C21B',
    action: actionFor(b) })) };
  profiles = profiles.filter((p) => p.id !== 'dummytuber').concat([page]);
  try {
    const put = await deckCall(base, pin, 'PUT', '/api/profiles', { profiles });
    if (!put.ok) throw new Error(deckError(put));
    return { ok: true, buttons: page.buttons.length };
  } catch (e) { return { ok: false, error: 'DummyDeck refused the page: ' + e.message }; }
}

// ------------------------------------------------------------ wiring
function init({ ipcMain, userData, sendToPage, runAction }) {
  send = sendToPage; runInPage = runAction;
  loadStore(userData);
  // YouTube events now come from Streamlabs; forget the Google sign-in earlier versions kept. It isn't revoked, as DummyDeck may use the same one.
  const old = Object.keys(store).filter((k) => k.startsWith('youtube')); if (old.length) { old.forEach((k) => delete store[k]); saveStore(); }
  // OpenDeck was renamed DummyDeck and moved from port 8765 to 8790.
  if (store.openDeckPort !== undefined) { if (!store.deckPort && store.openDeckPort !== 8765) store.deckPort = store.openDeckPort; delete store.openDeckPort; saveStore(); }
  ipcMain.handle('integ:get', () => ({ status, controlPort: store.controlPort || 18765, controlAllowLan: !!store.controlAllowLan, controlToken: secret('controlToken'),
    twitchClientId: store.twitchClientId || '', twitchSignedIn: !!secret('twitchAccess'), discordPrefix: store.discordPrefix || '!', discordChannel: store.discordChannel || '',
    discordHasToken: !!secret('discordToken'), discordHasWebhook: !!secret('discordWebhook'), deckPort: store.deckPort || DECK_DEFAULT_PORT,
    deckHasPin: !!secret('deckPin'),
    streamlabsHasToken: !!secret('streamlabsToken'), streamelementsHasToken: !!secret('streamelementsToken'),
    hueAddress: store.hueAddress || '', huePaired: !!secret('hueKey') }));
  ipcMain.handle('integ:control', async (_e, on, port, token, lan) => {
    if (!on) { stopControl(); return { ok: true }; }
    const moved = port !== (store.controlPort || 18765) || (token || '') !== secret('controlToken');
    const r = await startControl(port, token, lan);
    if (!r.ok || !moved || !store.deckLinked) return r;
    const put = await deckLink(deckBase(store.deckPort), secret('deckPin'), { port, token }).catch((e) => ({ ok: false, json: { error: e.message } }));
    return { ...r, deck: put.ok ? 'Updated with the new port and token.' : "It still has the old port or token (" + deckError(put) + '). Press "Add a DummyTuber page to it" when it is running.' };
  });
  ipcMain.handle('integ:twitchSignIn', (_e, clientId) => twitchSignIn(clientId).catch((e) => { if (!e.cancelled) setStatus('twitch', 'error: ' + e.message); return { ok: false, error: e.message }; }));
  ipcMain.handle('integ:twitchConnect', () => twitchConnect());
  ipcMain.handle('integ:twitchStop', (_e, signOut) => twitchStop(signOut));
  ipcMain.handle('integ:twitchRewards', () => twitchRewards());
  ipcMain.handle('integ:streamlabsConnect', (_e, token) => { if (token) setSecret('streamlabsToken', token); return streamlabs.start(); });
  ipcMain.handle('integ:streamlabsStop', (_e, forget) => { streamlabs.stop(); if (forget) setSecret('streamlabsToken', ''); });
  ipcMain.handle('integ:streamelementsConnect', (_e, token) => { if (token) setSecret('streamelementsToken', token); return streamelements.start(); });
  ipcMain.handle('integ:streamelementsStop', (_e, forget) => { streamelements.stop(); if (forget) setSecret('streamelementsToken', ''); });
  ipcMain.handle('integ:padWatch', (_e, on) => psc.watch(on));
  ipcMain.handle('integ:padEffect', (_e, what) => psc.effect(what));
  ipcMain.handle('integ:gamesSetUp', () => games.setUp());
  ipcMain.handle('integ:gamesRemove', () => games.remove());
  ipcMain.handle('integ:emoteFind', (_e, text) => emotes.find(text));
  ipcMain.handle('integ:huePair', (_e, address) => hue.pair(address));
  ipcMain.handle('integ:hueLoad', () => hue.load());
  ipcMain.handle('integ:hueForget', () => hue.forget());
  ipcMain.handle('integ:hueRun', (_e, action) => hue.run(action));
  ipcMain.handle('integ:discordConnect', (_e, token, prefix, channel) => { store.discordChannel = channel || ''; saveStore(); return discordConnect(token, prefix); });
  ipcMain.handle('integ:discordStop', () => discordStop());
  ipcMain.handle('integ:discordWebhook', (_e, url) => { setSecret('discordWebhook', url || ''); return { ok: true }; });
  ipcMain.handle('integ:discordPost', (_e, text, png) => discordPost(text, png));
  ipcMain.handle('integ:deckPads', async (_e, port, pin) => {
    if (!pin && !secret('deckPin')) return { ok: false, error: 'Enter the 6-digit PIN DummyDeck shows.' };
    const r = await deckPads(port || store.deckPort, pin || secret('deckPin'));
    if (r.ok) { if (port) store.deckPort = port; if (pin) setSecret('deckPin', pin); saveStore(); }
    return r;
  });
  ipcMain.handle('integ:deckPress', (_e, pad) => deckPress(store.deckPort, secret('deckPin'), pad));
  ipcMain.handle('integ:deckAdd', async (_e, port, pin, buttons) => {
    if (!controlServer) return { ok: false, error: 'The Control API is not running, so the buttons would do nothing. Start it above first.' };
    store.deckPort = port; if (pin) setSecret('deckPin', pin); saveStore();
    const r = await deckAddPage(port, pin || secret('deckPin'), buttons, { port: store.controlPort || 18765, token: secret('controlToken') });
    if (r.ok) { store.deckLinked = true; saveStore(); }
    return r;
  });
  // start what was on last time
  startControl(store.controlPort || 18765, secret('controlToken'), !!store.controlAllowLan);
  if (store.twitchAuto && secret('twitchAccess')) twitchConnect();
  if (store.streamlabsAuto) streamlabs.start();
  if (store.streamelementsAuto) streamelements.start();
  games.start();
  hue.connect();
  if (store.discordAuto && secret('discordToken')) discordConnect();
  ipcMain.handle('integ:auto', (_e, k, v) => { store[k] = !!v; saveStore(); });
}
module.exports = { init, URLS, deckAddPage };
