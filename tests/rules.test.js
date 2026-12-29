// Rules: which events set one off, and the text of their actions.
const test = require('node:test');
const assert = require('node:assert/strict');
const rules = import('../app/rules/rules.js');

const rule = (more) => ({ name: 'Test', on: true, trig: 'twitch:chat', match: '', min: '', cooldown: 0, actions: [], ...more });

test('an event sets off rules of its own kind only', async () => {
  const { fits } = await rules, ev = { src: 'twitch', kind: 'chat', match: '!wave' };
  assert.equal(fits(rule(), ev), true);
  assert.equal(fits(rule({ on: false }), ev), false);
  assert.equal(fits(rule({ trig: 'discord:chat' }), ev), false);
});

test('the text must match, whatever its case', async () => {
  const { fits } = await rules, ev = (match) => ({ src: 'twitch', kind: 'chat', match });
  assert.equal(fits(rule({ match: ' !Wave ' }), ev('!wave')), true);
  assert.equal(fits(rule({ match: '!wave' }), ev('!waves')), false);
  assert.equal(fits(rule({ match: '!wave' }), ev(undefined)), false);
});

test('an emote rule looks for one emote among several', async () => {
  const { fits, KINDS } = await rules, r = rule({ trig: 'twitch:emote', match: 'Kappa' });
  assert.ok(KINDS['twitch:emote'][1]);
  assert.equal(fits(r, { src: 'twitch', kind: 'emote', match: 'PogChamp Kappa' }), true);
  assert.equal(fits(r, { src: 'twitch', kind: 'emote', match: 'KappaPride' }), false);
});

test('a smallest amount', async () => {
  const { fits } = await rules, r = rule({ trig: 'twitch:cheer', min: '100' });
  assert.equal(fits(r, { src: 'twitch', kind: 'cheer', amount: 100 }), true);
  assert.equal(fits(r, { src: 'twitch', kind: 'cheer', amount: 99 }), false);
  assert.equal(fits(r, { src: 'twitch', kind: 'cheer' }), false);
});

test('names and amounts are filled in', async () => {
  const { fill } = await rules;
  assert.equal(fill('{user} sent {amount}: {input}', { user: 'Ann', amount: 5, input: 'hi' }), 'Ann sent 5: hi');
});

test('the examples only use things that exist', async () => {
  const { EXAMPLES, KINDS, GROUPS, ACTS } = await rules;
  for (const kind of Object.keys(KINDS)) assert.ok(GROUPS[kind.split(':')[0]], kind);
  for (const r of EXAMPLES) { assert.ok(KINDS[r.trig], r.trig); for (const a of r.actions) assert.ok(ACTS[a.type], a.type); }
});
