// YouTube Live events for rules: Super Chats, new and gifted members, gifts and chat commands.
// YouTube pushes messages over a connection that it closes after about 10 seconds; it is then opened again where it left
// off, so nothing is missed. Google allows each project 10,000 "units" a day and every opening costs 5, so there's a pause
// in between. pause: between openings; look: how often to look whether a stream started (1 unit).
const PACE = {
  own: { pause: 5000, look: 60000 },          // about 8 hours of streaming a day
  shared: { pause: 60000, look: 180000 },     // everyone together: about 35 hours a day, up to a minute late
};
const paceFor = (kind) => ({ pause: +process.env.DT_YOUTUBE_PAUSE_MS || PACE[kind].pause, look: +process.env.DT_YOUTUBE_LOOK_MS || PACE[kind].look });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// The JSON objects in a growing text: Google sends "[{...}", ",{...}", "]" bit by bit.
function objectReader() {
  let text = '', from = -1, depth = 0, quoted = false, escaped = false, i = 0;
  return (more) => {
    text += more; const found = [];
    for (; i < text.length; i++) {
      const c = text[i];
      if (quoted) { if (escaped) escaped = false; else if (c === '\\') escaped = true; else if (c === '"') quoted = false; continue; }
      if (c === '"') quoted = true;
      else if (c === '{') { if (!depth++) from = i; }
      else if (c === '}' && depth && !--depth) { found.push(JSON.parse(text.slice(from, i + 1))); text = text.slice(i + 1); i = -1; from = -1; }
    }
    return found;
  };
}
// A liveChatMessage -> the event rules see, or null
function toEvent(m) {
  const s = m.snippet || {}, user = (m.authorDetails && m.authorDetails.displayName) || 'someone';
  const make = (kind, amount, input) => ({ src: 'youtube', kind, user, amount: amount || '', input: input || '' });
  const money = (d) => Number(d.amountMicros || 0) / 1e6;
  switch (s.type) {
    case 'textMessageEvent': {
      const words = String((s.textMessageDetails && s.textMessageDetails.messageText) || '').trim().split(/\s+/);
      return { ...make('chat', '', words.slice(1).join(' ')), match: words[0].toLowerCase(), text: words.join(' ') };
    }
    case 'superChatEvent': return make('superchat', money(s.superChatDetails || {}), (s.superChatDetails || {}).userComment);
    case 'superStickerEvent': return make('superchat', money(s.superStickerDetails || {}));
    case 'giftEvent': return make('gift', (s.giftDetails || {}).jewelsAmount, (s.giftDetails || {}).giftName);
    case 'newSponsorEvent': return make('member', '', (s.newSponsorDetails || {}).memberLevelName);
    case 'memberMilestoneChatEvent': return make('milestone', (s.memberMilestoneChatDetails || {}).memberMonth, (s.memberMilestoneChatDetails || {}).userComment);
    case 'membershipGiftingEvent': return make('giftmember', (s.membershipGiftingDetails || {}).giftMembershipsCount || 1);
    default: return null;
  }
}

// api(path, query, {stream}) answers with JSON, or with the raw response when streaming; it renews the sign-in itself
// shared(): whether the sign-in uses the project everyone shares
function createYouTube({ api, event, setStatus, shared = () => false, onChannel = () => {} }) {
  let pace = PACE.own, run = 0, name = '', ended = false;
  const handle = (page, fresh) => {
    if (page.offlineAt) ended = true;
    for (const m of page.items || []) {
      if (m.snippet && m.snippet.type === 'chatEndedEvent') ended = true;
      const ev = fresh ? toEvent(m) : null; if (ev) event(ev);
    }
  };
  async function readStream(query, mine) {
    const res = await api('/youtube/v3/liveChat/messages/stream', query, { stream: true });
    const read = objectReader(), decoder = new TextDecoder(); let next = query.pageToken || '';
    try {
      for await (const part of res.body) {
        if (mine !== run) return next;
        for (const page of read(decoder.decode(part, { stream: true }))) { handle(page, !!next); if (page.nextPageToken) next = page.nextPageToken; }
      }
    } catch (e) { if (!next) throw e; }       // cut off: go on from the last page
    return next;
  }
  async function follow(chat, mine) {
    let page = '', pushed = true, failures = 0; ended = false;
    while (mine === run && !ended) {
      const query = { liveChatId: chat, part: 'id,snippet,authorDetails', maxResults: 2000 }; if (page) query.pageToken = page;
      let wait = pace.pause;
      try {
        if (pushed) page = await readStream(query, mine);
        else { const r = await api('/youtube/v3/liveChat/messages', query); handle(r, !!page); page = r.nextPageToken || page; wait = Math.max(3 * pace.pause, r.pollingIntervalMillis || 0); }
        failures = 0;
      } catch (e) {
        if (e.signedOut || e.quota) throw e;
        if (/chat(Ended|Disabled|NotFound)/i.test(e.reason || '')) return;
        if (pushed && [404, 405, 501].includes(e.status)) { pushed = false; continue; }    // no pushing here: ask now and then
        if (++failures > 5) throw e;
        wait = 5000 * 2 ** failures;
      }
      await sleep(wait);
    }
  }
  async function loop(mine) {
    while (mine === run) {
      let wait = pace.look;
      try {
        if (!name) { const me = await api('/youtube/v3/channels', { part: 'snippet', mine: 'true' }); if (!(me.items || []).length) throw Object.assign(new Error('this Google account has no YouTube channel'), { signedOut: true }); name = me.items[0].snippet.title; onChannel(me.items[0].id); }
        const live = ((await api('/youtube/v3/liveBroadcasts', { part: 'snippet', broadcastStatus: 'active', maxResults: 5 })).items || [])[0];
        if (mine !== run) return;
        const chat = live && live.snippet.liveChatId;
        setStatus(`connected as ${name}` + (chat ? ' · following your stream' : live ? ' · this stream has no chat' : ' · waiting for a stream'));
        if (chat) await follow(chat, mine);
      } catch (e) {
        if (mine !== run) return;
        if (e.signedOut) { run++; setStatus(e.message); return; }
        setStatus('error: ' + e.message + (e.quota ? ' (' + (shared() ? 'today\'s limit, shared by everyone, is used up. Use your own Google project, or Streamlabs' : 'Google\'s daily limit') + '; it resets at midnight Pacific time)' : ', retrying...'));
        if (e.quota) wait = 15 * 60000;
      }
      await sleep(wait);
    }
  }
  return {
    start() { name = ''; pace = paceFor(shared() ? 'shared' : 'own'); setStatus('connecting...'); loop(++run); return { ok: true }; },
    stop() { run++; setStatus('off'); },
  };
}
module.exports = { createYouTube, objectReader, toEvent };
