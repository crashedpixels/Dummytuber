// Chat emotes: Twitch's own, 7TV, BetterTTV and FrankerFaceZ. Finds them in chat messages, and passes their pictures to the
// page and to OBS from this app's own address (/live/emote/<service>/<id>), so both can draw them.
const REFRESH_MS = 10 * 60000;         // emotes added while streaming show up after this
const MAX_PICTURE = 5 * 1024 * 1024, MAX_KEPT = 60 * 1024 * 1024;
const BASE = process.env.DT_EMOTES_URL || '';   // for testing
const at = (host, path) => (BASE ? `${BASE}/${host}${path}` : `https://${host}${path}`);
const EMOJI = /\p{RI}{2}|\p{Extended_Pictographic}\p{EMod}?\uFE0F?(?:\u200D\p{Extended_Pictographic}\p{EMod}?\uFE0F?)*/gu;

const PICTURES = {
  twitch: (id) => at('static-cdn.jtvnw.net', `/emoticons/v2/${id}/default/dark/3.0`),      // moving when there is a moving one
  '7tv': (id) => at('cdn.7tv.app', `/emote/${id}/3x.webp`),
  bttv: (id) => at('cdn.betterttv.net', `/emote/${id}/3x.webp`),
  ffz: (id, size) => at('cdn.frankerfacez.com', `/emote/${id}/${size}`),
  'ffz-moving': (id, size) => at('cdn.frankerfacez.com', `/emote/${id}/animated/${size}.webp`),
};
async function json(host, path) {
  const r = await fetch(at(host, path), { signal: AbortSignal.timeout(15000) });
  if (r.status === 404) return null;       // the channel doesn't use this service
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return r.json();
}
// Each returns [[name, key]]
const from7tv = (set) => ((set && set.emotes) || []).map((e) => [e.name, '7tv/' + e.id]);
const fromFFZ = (sets) => sets.flatMap((s) => (s && s.emoticons) || []).filter((e) => !e.modifier).map((e) => {
  const sizes = e.animated || e.urls || {}, size = ['4', '2', '1'].find((n) => n in sizes) || '1';
  return [e.name, `${e.animated ? 'ffz-moving' : 'ffz'}/${e.id}-${size}`];
});
const SERVICES = {
  '7TV': async (platform, id) => {
    const user = await json('7tv.io', `/v3/users/${platform}/${id}`), set = user && user.emote_set, setId = user && (user.emote_set_id || (set && set.id));
    const own = set && set.emotes ? set : setId ? await json('7tv.io', '/v3/emote-sets/' + setId) : null;
    return [...from7tv(await json('7tv.io', '/v3/emote-sets/global')), ...from7tv(own)];
  },
  BTTV: async (platform, id) => {
    const user = await json('api.betterttv.net', `/3/cached/users/${platform}/${id}`) || {};
    return [...(await json('api.betterttv.net', '/3/cached/emotes/global') || []), ...(user.sharedEmotes || []), ...(user.channelEmotes || [])].map((e) => [e.code, 'bttv/' + e.id]);
  },
  FFZ: async (platform, id) => {
    const all = await json('api.frankerfacez.com', '/v1/set/global') || {}, room = platform === 'twitch' ? await json('api.frankerfacez.com', '/v1/room/id/' + id) : null;
    return [...fromFFZ((all.default_sets || []).map((s) => (all.sets || {})[s])), ...fromFFZ(Object.values((room && room.sets) || {}))];
  },
};

function pictureType(b) {              // only real pictures are passed on
  const head = b.subarray(0, 12).toString('latin1');
  if (head.startsWith('GIF8')) return 'image/gif';
  if (head.startsWith('\x89PNG')) return 'image/png';
  if (head.startsWith('RIFF') && head.endsWith('WEBP')) return 'image/webp';
  return null;
}

function createEmotes({ setStatus }) {
  const channels = new Map();          // 'twitch' | 'youtube' -> { id, names: Map(name -> key), timer, own }
  // own(): the service's own emotes as [[name, key]], for looking them up by name
  async function load(platform, id, own) {
    const old = channels.get(platform); if (old && old.id === id) { old.own = own; return; }
    if (old) clearInterval(old.timer);
    const c = { id, own, parts: {}, names: new Map() }; channels.set(platform, c);
    const refresh = async () => {
      const failed = [];
      await Promise.all(Object.entries({ ...SERVICES, ...(c.own ? { Twitch: () => c.own() } : {}) }).map(async ([name, get]) => {
        try { c.parts[name] = await get(platform, id); } catch (e) { failed.push(name); }        // keeps what it had
      }));
      if (channels.get(platform) !== c) return;
      c.names = new Map(['Twitch', 'FFZ', 'BTTV', '7TV'].flatMap((n) => c.parts[n] || []));       // with the same name, 7TV wins
      const counts = ['7TV', 'BTTV', 'FFZ', 'Twitch'].filter((n) => (c.parts[n] || []).length).map((n) => `${n} ${c.parts[n].length}`);
      setStatus((counts.length ? 'Emotes: ' + counts.join(', ') : 'Emotes: none found') + (failed.length ? ` · no answer from ${failed.join(', ')}` : ''));
    };
    c.timer = setInterval(refresh, REFRESH_MS);
    await refresh();
  }
  const named = (platform, word) => { const c = channels.get(platform); return c && c.names.get(word); };
  const words = (text, look) => String(text || '').split(/\s+/).flatMap((w) => { const key = w && look(w); return key ? [{ name: w, key }] : w.match(EMOJI) || []; });
  return {
    load,
    stop(platform) { const c = channels.get(platform); if (c) clearInterval(c.timer); channels.delete(platform); if (!channels.size) setStatus(''); },
    // What was posted in a chat message: { name, key } for an emote, or an emoji. Twitch says itself where its emotes are.
    inMessage(platform, text, fragments) {
      if (!fragments) return words(text, (w) => named(platform, w));
      return fragments.flatMap((f) => (f.type === 'emote' && f.emote ? [{ name: f.text, key: 'twitch/' + f.emote.id }] : words(f.text, (w) => named(platform, w))));
    },
    find(text) { return words(text, (w) => named('twitch', w) || named('youtube', w)).filter((e) => e.key); },
  };
}

// -------- pictures
const kept = new Map(); let keptBytes = 0;     // key -> promise of { type, data }, the latest used last
async function fetchPicture(key) {
  const [service, name] = key.split('/'), cut = service.startsWith('ffz') ? name.lastIndexOf('-') : name.length;   // FFZ: id-size
  const r = await fetch(PICTURES[service](name.slice(0, cut), name.slice(cut + 1)), { signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  if (+r.headers.get('content-length') > MAX_PICTURE) throw new Error('too big');
  const data = Buffer.from(await r.arrayBuffer()), type = pictureType(data);
  if (!type || data.length > MAX_PICTURE) throw new Error('not a picture');
  return { type, data };
}
function picture(key) {
  let p = kept.get(key);
  if (p) { kept.delete(key); kept.set(key, p); return p; }
  p = fetchPicture(key); kept.set(key, p);
  p.then(({ data }) => {
    keptBytes += data.length;
    for (const [k, old] of kept) { if (keptBytes <= MAX_KEPT || k === key) break; kept.delete(k); old.then((o) => { keptBytes -= o.data.length; }, () => {}); }
  }, () => { if (kept.get(key) === p) kept.delete(key); });
  return p;
}
// Handles GET /live/emote/<service>/<id>; returns false for anything else.
function handle(req, res, pathname) {
  const m = /^\/live\/emote\/([\w-]+)\/([\w-]+)$/.exec(pathname);
  if (!m || req.method !== 'GET' || !Object.hasOwn(PICTURES, m[1])) return false;
  picture(`${m[1]}/${m[2]}`).then(({ type, data }) => { res.writeHead(200, { 'Content-Type': type, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'max-age=3600' }); res.end(data); },
    (e) => { res.writeHead(404); res.end(e.message); });
  return true;
}
module.exports = { createEmotes, handle };
