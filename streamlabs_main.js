// Streamlabs: a second source for YouTube Super Chats and members, plus Streamlabs' own tips. It uses none of Google's
// daily limit. It speaks Socket.IO 2 over a plain WebSocket, which needs only a few of its messages:
//   0{...} hello, 40 ready, 44 refused, 42["event",{...}] an event, 2 / 3 "still there?" and its answer
const WS = globalThis.WebSocket || require('ws');
const RETRY_MS = +process.env.DT_STREAMLABS_RETRY_MS || 5000;

// Money arrives as a number, as text ("5.00", "1,234.50", "4,99") or, for Super Chats, in millionths (5000000).
function money(v, millionths) {
  let t = String(v ?? '').replace(/[^\d.,]/g, '');
  t = /,\d{1,2}$/.test(t) ? t.replace(/\./g, '').replace(',', '.') : t.replace(/,/g, '');
  const n = Number(t) || 0;
  return millionths && Number.isInteger(n) && n >= 100000 ? n / 1e6 : n;
}
// One entry of a Streamlabs event -> the event rules see, or null
function toEvent(type, account, m) {
  const user = m.name || m.gifter || m.from || 'someone', input = String(m.comment || m.message || '');
  if (type === 'donation') return { src: 'streamlabs', kind: 'tip', user, amount: money(m.amount), input };
  if (account !== 'youtube_account') return null;             // Twitch is connected directly
  if (type === 'superchat') return { src: 'youtube', kind: 'superchat', user, amount: money(m.amount, true), input };
  if (type === 'subscription') { const months = Number(m.months) || 0; return { src: 'youtube', kind: months > 1 ? 'milestone' : 'member', user, amount: months > 1 ? months : '', input }; }
  if (type === 'membershipGift') return { src: 'youtube', kind: 'giftmember', user, amount: Number(m.giftMembershipsCount || m.amount) || 1, input: '' };
  return null;
}

// YouTube and Streamlabs both report the same Super Chat. Whichever is first counts; the other's copy is dropped. They
// don't always agree on names, so copies are matched by kind and number: one here cancels one there.
function firstOnly(event, windowMs = 180000) {
  const GROUP = { superchat: 'superchat', member: 'member', milestone: 'member', giftmember: 'giftmember' };
  let waiting = [];                 // passed on, with no copy from the other source yet
  return (source, ev) => {
    const group = ev.src === 'youtube' && GROUP[ev.kind], now = Date.now();
    if (!group) return event(ev);
    waiting = waiting.filter((w) => now - w.at < windowMs);
    const copy = waiting.findIndex((w) => w.group === group && w.source !== source);
    if (copy >= 0) { waiting.splice(copy, 1); return; }
    waiting.push({ group, source, at: now });
    event(ev);
  };
}

function createStreamlabs({ url, token, event, setStatus }) {
  let ws = null, timers = [], run = 0, failures = 0;
  const seen = new Set();
  const clear = () => { timers.forEach(clearInterval); timers = []; };
  function received(data) {
    for (const m of Array.isArray(data.message) ? data.message : [data.message]) {
      if (!m || typeof m !== 'object') continue;
      const id = m._id || m.event_id;
      if (id) { if (seen.has(id)) continue; seen.add(id); if (seen.size > 500) seen.delete(seen.values().next().value); }
      const ev = toEvent(data.type, data.for, m); if (ev) event(ev);
    }
  }
  function open(mine) {
    let ready = false, over = false, heard = Date.now();
    const s = ws = new WS(`${url}/socket.io/?EIO=3&transport=websocket&token=${encodeURIComponent(token())}`);
    const say = (t) => { try { s.send(t); } catch (e) { /* closed */ } };
    s.onmessage = (msg) => {
      if (mine !== run || over) return;
      heard = Date.now();
      const t = typeof msg.data === 'string' ? msg.data : String(msg.data);
      if (t[0] === '0') {
        let h = {}; try { h = JSON.parse(t.slice(1)); } catch (e) { /* the usual times, then */ }
        const every = h.pingInterval || 25000, patience = every + (h.pingTimeout || 5000);
        clear();
        timers.push(setInterval(() => { if (Date.now() - heard > patience) end(); else say('2'); }, every));
      } else if (t[0] === '2') say('3');
      else if (t.startsWith('40')) { ready = true; failures = 0; setStatus('connected'); }
      else if (t.startsWith('44')) end(true);
      else if (t.startsWith('42')) { let d; try { d = JSON.parse(t.slice(2)); } catch (e) { return; } if (d[0] === 'event' && d[1]) received(d[1]); }
    };
    s.onerror = () => {};
    s.onclose = () => end();
    function end(refused) {            // doesn't wait for a goodbye, which a dead connection never sends
      if (mine !== run || over) return;
      over = true; clear(); try { s.close(); } catch (e) { /* closed */ }
      if (refused) { run++; setStatus('error: Streamlabs refused the token. Copy it again.'); return; }
      failures++;
      const wait = Math.min(60000, RETRY_MS * 2 ** (failures - 1));
      setStatus(ready ? 'disconnected, retrying...' : "disconnected: no connection to Streamlabs. If this stays, check the token. Retrying...");
      setTimeout(() => { if (mine === run) open(mine); }, wait);
    }
  }
  const drop = () => { run++; clear(); if (ws) { try { ws.close(); } catch (e) { /* closed */ } } ws = null; };
  return {
    start() {
      drop(); failures = 0;
      if (!token()) { setStatus('no token'); return { ok: false, error: 'no token' }; }
      setStatus('connecting...'); open(run); return { ok: true };
    },
    stop() { drop(); setStatus('off'); },
  };
}
module.exports = { createStreamlabs, firstOnly, toEvent, money };
