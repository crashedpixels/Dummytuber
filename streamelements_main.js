// StreamElements tips, over its "Astro" WebSocket gateway.
const WS = globalThis.WebSocket || require('ws');
const RETRY_MS = +process.env.DT_STREAMELEMENTS_RETRY_MS || 5000;
const HELLO_MS = 60000;

const fromJwt = (t) => { try { return JSON.parse(Buffer.from(t.split('.')[1], 'base64url').toString('utf8')); } catch (e) { return {}; } };
function toEvent(m) {
  const d = m && m.data;
  if (!d || m.type !== 'tip') return null;
  return { src: 'streamelements', kind: 'tip', user: d.displayName || d.username || 'someone', amount: Number(d.amount) || 0, input: String(d.message || '') };
}
function createStreamElements({ url, token, event, setStatus }) {
  let ws = null, run = 0, failures = 0, timer = null;
  const seen = new Set();
  function open(mine) {
    let over = false, ready = false;
    const s = ws = new WS(url), first = String(Date.now()), jwt = token(), channel = fromJwt(jwt).channel;
    const subscribe = (nonce) => { try { s.send(JSON.stringify({ type: 'subscribe', nonce, data: { topic: 'channel.activities', ...(typeof channel === 'string' ? { room: channel } : {}), token: jwt, token_type: 'jwt' } })); } catch (e) { /* closed */ } };
    clearInterval(timer);
    // Sending something now and then is what makes the system notice a dead connection
    timer = setInterval(() => { if (ready) subscribe('again-' + Date.now()); }, HELLO_MS);
    s.onopen = () => subscribe(first);
    s.onmessage = (msg) => {
      if (mine !== run || over) return;
      let j; try { j = JSON.parse(typeof msg.data === 'string' ? msg.data : String(msg.data)); } catch (e) { return; }
      if (j.type === 'response' && j.nonce === first) {
        if (j.error) { end(/auth|token|jwt|forbid|denied/i.test(j.error + ' ' + ((j.data && j.data.message) || ''))); return; }
        ready = true; failures = 0; setStatus('connected');
      } else if (j.type === 'reconnect') end();
      else if (j.type === 'message' && j.topic === 'channel.activities') {
        const id = (j.data && (j.data._id || j.data.activityId)) || j.id;
        if (id) { if (seen.has(id)) return; seen.add(id); if (seen.size > 500) seen.delete(seen.values().next().value); }
        const ev = toEvent(j.data); if (ev) event(ev);
      }
    };
    s.onerror = () => {};
    s.onclose = () => end();
    function end(refused) {
      if (mine !== run || over) return;
      over = true; clearInterval(timer); try { s.close(); } catch (e) { /* closed */ }
      if (refused) { run++; setStatus('error: StreamElements refused the token. Copy it again.'); return; }
      const wait = ready ? 200 : Math.min(60000, RETRY_MS * 2 ** failures++);
      setStatus(ready ? 'reconnecting...' : 'disconnected: no connection to StreamElements, retrying...');
      setTimeout(() => { if (mine === run) open(mine); }, wait);
    }
  }
  const drop = () => { run++; clearInterval(timer); if (ws) { try { ws.close(); } catch (e) { /* closed */ } } ws = null; };
  return {
    start() {
      drop(); failures = 0;
      if (!token()) { setStatus('no token'); return { ok: false, error: 'no token' }; }
      setStatus('connecting...'); open(run); return { ok: true };
    },
    stop() { drop(); setStatus('off'); },
  };
}
module.exports = { createStreamElements };
