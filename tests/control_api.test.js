// The Control API over real HTTP, with small stand-ins for Electron and the page.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
const Module = require('module');

const load = Module._load;
Module._load = function (name, ...rest) {
  if (name === 'electron') return { safeStorage: { isEncryptionAvailable: () => false }, shell: { openExternal() {} } };
  return load.call(this, name, ...rest);
};
const integrations = require('../integrations_main');

// A new connection each time: the server is restarted between tests
const fetch = (url, o = {}) => globalThis.fetch(url, { ...o, headers: { ...o.headers, Connection: 'close' } });

const handlers = {}, ran = [], sent = [];
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dummytuber-'));
integrations.init({
  ipcMain: { handle: (name, f) => { handlers[name] = f; }, on() {} }, userData: dir, sendToPage: (...a) => sent.push(a),
  runAction: async (a) => { ran.push(a); return { ok: true, did: a.type }; },
});
const control = (...a) => handlers['integ:control'](null, ...a);
let port, base;
test.before(async () => {
  port = await new Promise((ok) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); }); });
  base = `http://127.0.0.1:${port}`;
});
test.beforeEach(() => { ran.length = sent.length = 0; });
test.after(async () => { await control(false); fs.rmSync(dir, { recursive: true, force: true }); });

test('without a token: programs may, web pages may not', async () => {
  assert.equal((await control(true, port, '', false)).ok, true);
  const r = await fetch(base + '/api/action', { method: 'POST', body: JSON.stringify({ type: 'react', name: 'wave' }) });
  assert.deepEqual([r.status, await r.json()], [200, { ok: true, did: 'react' }]);
  assert.deepEqual(ran, [{ type: 'react', name: 'wave' }]);
  assert.equal((await fetch(base + '/api/action?type=react', { headers: { Origin: 'https://example.com' } })).status, 403);
  assert.equal(ran.length, 1);
});

test('with a token: only with the right one, and it is not passed on', async () => {
  assert.equal((await control(true, port, 'secret', false)).ok, true);
  assert.equal((await fetch(base + '/api/state')).status, 401);
  assert.equal((await fetch(base + '/api/state', { headers: { 'X-DummyTuber-Token': 'wrong' } })).status, 401);
  assert.equal(ran.length, 0);
  for (const headers of [{ 'X-DummyTuber-Token': 'secret' }, { Authorization: 'Bearer secret' }]) assert.equal((await fetch(base + '/api/state', { headers })).status, 200);
  assert.equal((await fetch(base + '/api/action?type=react&name=nod&token=secret')).status, 200);
  assert.deepEqual(ran.at(-1), { type: 'react', name: 'nod' });
});

test('bad requests get an answer', async () => {
  assert.equal((await control(true, port, '', false)).ok, true);
  assert.equal((await fetch(base + '/api/action', { method: 'POST', body: '{broken' })).status, 400);
  assert.equal((await fetch(base + '/api/nothing')).status, 404);
  assert.equal(ran.length, 0);
});
