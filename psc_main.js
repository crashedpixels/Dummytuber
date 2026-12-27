// DummyController (crashedpixels/DummyPSC) on this PC: the controller's live sticks and buttons for the one the avatar holds, and
// rumble or a lightbar flash for rules.
const http = require('http');
const URL_BASE = process.env.DT_PSC_URL || 'http://127.0.0.1:8741';
const RETRY_MS = +process.env.DT_PSC_RETRY_MS || 5000;
const QUIET_MS = 15000;            // it says something at least every 5 seconds

function createPsc({ input, setStatus: tell }) {
  let said = ''; const setStatus = (v) => { if (v !== said) tell(said = v); };     // it's asked for every input
  let req = null, run = 0, timer = null;
  function open(mine) {
    let over = false;
    const end = (why) => {
      if (over || mine !== run) return;
      over = true; req.destroy(); input(null); setStatus(why);
      timer = setTimeout(() => { if (mine === run) open(mine); }, RETRY_MS);
    };
    req = http.get(URL_BASE + '/api/input', { headers: { Accept: 'text/event-stream' } }, (res) => {
      if (res.statusCode !== 200) { res.resume(); end(res.statusCode === 404 ? 'this DummyController is too old to share the controller. Update it.' : 'DummyController answered HTTP ' + res.statusCode); return; }
      setStatus('connected');
      let rest = ''; res.setEncoding('utf8');
      res.on('data', (d) => {
        if (mine !== run) return;
        const lines = (rest + d).split('\n'); rest = lines.pop();
        for (const l of lines) if (l.startsWith('data: ')) { let s; try { s = JSON.parse(l.slice(6)); } catch (e) { continue; } setStatus(s.connected ? 'connected' : 'connected, but the controller is off'); input(s.connected ? s : null); }
      });
      res.on('close', () => end('lost the connection to DummyController, retrying...')); res.on('error', () => {});
    });
    req.setTimeout(QUIET_MS, () => end('DummyController stopped answering, retrying...'));
    req.on('error', () => end("DummyController isn't running, so the controller doesn't move yet"));
  }
  const stop = () => { run++; clearTimeout(timer); if (req) req.destroy(); req = null; };
  return {
    watch(on) { stop(); if (on) { setStatus('connecting...'); open(run); } else setStatus('off'); },
    // { rumble: 0-100, flash: '#rrggbb', seconds }
    async effect(what) {
      let r;
      try { r = await fetch(URL_BASE + '/api/effect', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(what), signal: AbortSignal.timeout(4000) }); }
      catch (e) { return { ok: false, error: "DummyController isn't running" }; }
      if (r.status === 404) return { ok: false, error: 'This DummyController is too old for that. Update it.' };
      const j = await r.json().catch(() => ({}));
      return r.ok && j.ok ? { ok: true, message: j.message } : { ok: false, error: j.message || j.error || 'DummyController answered HTTP ' + r.status };
    },
  };
}
module.exports = { createPsc };
