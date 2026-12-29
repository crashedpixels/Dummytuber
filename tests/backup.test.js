// Saving settings and rules to a file, and loading them again.
const test = require('node:test');
const assert = require('node:assert/strict');
const backup = import('../app/settings/backup.js');

const store = (o = {}) => ({ o, getItem: (k) => o[k] ?? null, setItem(k, v) { o[k] = v; } });
const rule = { on: true, name: 'Hi', trig: 'twitch:chat', match: '!hi', cooldown: 3, actions: [{ type: 'reaction', name: 'nod' }] };

test('there and back, without the Kinect program', async () => {
  const { exportSettings, importSettings } = await backup;
  const mine = store({ dummytuber: '{"smooth":"0.4","mirror":true}', dummytuberRules: JSON.stringify([rule]), dummytuberTrackers: '{"kinect":{"backend":"auto","python":"/my/python"},"ifm":{"ip":"10.0.0.9"}}', other: '"secret"' });
  const file = JSON.parse(JSON.stringify(exportSettings(mine)));
  assert.ok(!/secret|my.python/.test(JSON.stringify(file)));
  const theirs = store({ dummytuberTrackers: '{"kinect":{"python":"/their/python"}}', dummytuberLight: '{"preset":"Neon"}' });
  importSettings(theirs, { ...file, trackers: { ...file.trackers, kinect: { backend: 'nite', python: '/evil' } } });
  assert.deepEqual(JSON.parse(theirs.o.dummytuberRules), [rule]);
  assert.equal(theirs.o.dummytuber, mine.o.dummytuber);
  assert.deepEqual(JSON.parse(theirs.o.dummytuberTrackers).kinect, { backend: 'nite', python: '/their/python' });
  assert.equal(theirs.o.dummytuberLight, '{"preset":"Neon"}');      // not in the file
});

test('a bad file changes nothing', async () => {
  const { importSettings } = await backup, app = 'DummyTuber';
  for (const bad of [null, [], {}, { app: 'Other', rules: [] }, { app }, { app, rules: {} }, { app, rules: [{ trig: 'x' }] }, { app, rules: [{ ...rule, name: 5 }] },
    { app, rules: [{ ...rule, actions: [{ type: 'look', what: { a: 1 } }] }] }, { app, settings: { smooth: '1' }, rules: [5] }, { app, trackers: { ifm: 'x' } }]) {
    const s = store();
    assert.throws(() => importSettings(s, bad), /DummyTuber settings file|damaged/);
    assert.deepEqual(s.o, {});
  }
});
