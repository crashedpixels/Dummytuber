// Shared by the plugin and its property inspector: talks to the DummyTuber control API on this computer.
const DT = {
  conn: { port: 18765, token: '' },
  url(p) { return `http://127.0.0.1:${this.conn.port || 18765}${p}`; },
  async call(p, body) {
    const headers = {}; if (this.conn.token) headers['X-DummyTuber-Token'] = this.conn.token;
    // text/plain keeps this a "simple" request (no CORS preflight); DummyTuber reads the JSON either way
    const r = await fetch(this.url(p), body ? { method: 'POST', headers: Object.assign({ 'Content-Type': 'text/plain' }, headers), body: JSON.stringify(body) } : { headers });
    const j = await r.json().catch(() => ({ ok: false, error: 'HTTP ' + r.status }));
    if (!r.ok && j.ok !== false) j.ok = false;
    return j;
  },
  // settings saved on a key -> the action sent to DummyTuber
  toAction(uuid, s) {
    s = s || {};
    if (uuid.endsWith('.expression')) return { type: 'expression', name: s.name || 'Angry', mode: s.mode || 'toggle', seconds: +s.seconds || undefined };
    if (uuid.endsWith('.reaction')) return { type: 'reaction', name: s.name || 'bonk' };
    const t = s.command || 'clear_expressions';
    if (t === 'throw') return { type: 'throw', item: s.item || 'random', count: 1 };
    if (t === 'background') return { type: 'background', mode: s.mode || 'green' };
    if (t === 'rule') return { type: 'rule', name: s.rule || '' };
    if (t === 'custom') { try { return JSON.parse(s.json || '{}'); } catch (e) { return { type: '' }; } }
    return { type: t };
  },
};
