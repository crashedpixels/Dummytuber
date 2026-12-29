// What the games, trackers and lights send and understand.
const test = require('node:test');
const assert = require('node:assert/strict');
const { cs2Events, dotaEvents } = require('../games_main');
const { oscParse } = require('../trackers_main');
const { toXY } = require('../hue_main');

const kinds = (events) => events.map((e) => e.kind);

test('Counter-Strike 2', () => {
  const was = {};
  const at = ({ me = '1', kills = 0, deaths = 0, mvps = 0, health = 100, phase = 'live', bomb, win, over } = {}) => ({
    provider: { appid: 730, steamid: '1' },
    map: { name: 'de_dust2', phase: over ? 'gameover' : 'live', team_ct: { score: 13 }, team_t: { score: 5 } }, round: { phase, bomb, win_team: win },
    player: { steamid: me, name: 'Ann', team: 'CT', state: { health, round_kills: kills }, match_stats: { kills, deaths, mvps } },
  });
  const step = (o) => kinds(cs2Events(at(o), was));
  assert.deepEqual(step(), [], 'the first message only says how things are');
  assert.deepEqual(step({ kills: 1 }), ['kill']);
  assert.deepEqual(step({ kills: 1, health: 20 }), ['lowhealth']);
  assert.deepEqual(step({ kills: 1, health: 15 }), [], 'once');
  assert.deepEqual(step({ kills: 1, health: 0, deaths: 1 }), ['death']);
  assert.deepEqual(step({ me: '2', kills: 9 }), [], 'someone you watch after dying');
  assert.deepEqual(step({ me: '2', bomb: 'planted' }), ['bomb_planted']);
  assert.deepEqual(step({ me: '2', phase: 'over', win: 'T' }), ['roundlose']);
  assert.deepEqual(step({ me: '2', phase: 'over', win: 'T', over: true }), ['matchwin']);
});

test('Dota 2', () => {
  const was = {};
  const at = ({ kills = 0, deaths = 0, alive = true, health = 100, state = 'IN_PROGRESS', win } = {}) => ({
    map: { matchid: '7', game_state: 'DOTA_GAMERULES_STATE_' + state, win_team: win }, hero: { alive, health_percent: health },
    player: { name: 'Ann', team_name: 'radiant', kills, deaths, kill_streak: kills },
  });
  const step = (o) => kinds(dotaEvents(at(o), was));
  assert.deepEqual(step(), []);
  assert.deepEqual(step({ kills: 1, health: 10 }), ['kill', 'lowhealth']);
  assert.deepEqual(step({ kills: 1, deaths: 1, alive: false, health: 0 }), ['death']);
  assert.deepEqual(step({ kills: 1, deaths: 1 }), ['respawn']);
  assert.deepEqual(step({ kills: 1, deaths: 1, state: 'POST_GAME', win: 'dire' }), ['matchlose']);
  assert.deepEqual(kinds(dotaEvents({ map: { matchid: '8' }, player: {} }, {})), [], 'watching a match');
});

test('OSC messages from trackers, alone and in a bundle', () => {
  const text = (s) => { const b = Buffer.alloc((s.length + 4) & ~3); b.write(s); return b; };
  const float = (v) => { const b = Buffer.alloc(4); b.writeFloatBE(v); return b; }, int = (v) => { const b = Buffer.alloc(4); b.writeInt32BE(v); return b; };
  const message = Buffer.concat([text('/VMC/Ext/Blend/Val'), text(',sfiT'), text('Blink'), float(0.5), int(-3)]);
  const parsed = { addr: '/VMC/Ext/Blend/Val', args: ['Blink', 0.5, -3, true] };
  assert.deepEqual(oscParse(message), [parsed]);
  assert.deepEqual(oscParse(Buffer.concat([text('#bundle'), Buffer.alloc(8), int(message.length), message, int(message.length), message])), [parsed, parsed]);
});

test('Hue colors', () => {
  assert.deepEqual(toXY('#ffffff').xy, { x: 0.3127, y: 0.329 });
  assert.deepEqual(toXY('ff0000').xy, { x: 0.6401, y: 0.33 });
  assert.deepEqual(toXY('#000000').xy, { x: 0.3127, y: 0.329 });
  assert.throws(() => toXY('red'), /#ff8800/);
});
