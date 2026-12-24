// Counter-Strike 2 and Dota 2 events. Valve's games post what's happening to a local address named in a small file in their
// cfg folder ("Game State Integration"). They only tell about your own match, and it's an official feature, so anti-cheat is fine with it.
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const PORT = +process.env.DT_GAMES_PORT || 18767;
const LOW_HEALTH = 25;
const FILE = 'gamestate_integration_dummytuber.cfg';
const GAMES = {
  730: { name: 'Counter-Strike 2', dir: ['Counter-Strike Global Offensive', 'game', 'csgo', 'cfg'], sub: '', wants: ['provider', 'map', 'round', 'player_id', 'player_state', 'player_match_stats'] },
  570: { name: 'Dota 2', dir: ['dota 2 beta', 'game', 'dota', 'cfg'], sub: 'gamestate_integration', wants: ['provider', 'map', 'player', 'hero'] },
};

function steamLibraries() {
  const home = os.homedir(), flat = path.join(home, '.var', 'app', 'com.valvesoftware.Steam');
  const roots = [path.join(home, '.local', 'share', 'Steam'), path.join(home, '.steam', 'steam'), path.join(flat, '.local', 'share', 'Steam'), path.join(flat, 'data', 'Steam')];
  const found = new Set();
  for (const r of roots) {
    let real; try { real = fs.realpathSync(r); } catch (e) { continue; }
    found.add(real);
    let text = ''; try { text = fs.readFileSync(path.join(real, 'steamapps', 'libraryfolders.vdf'), 'utf8'); } catch (e) { /* only this one */ }
    for (const m of text.matchAll(/"path"\s+"((?:[^"\\]|\\.)*)"/g)) { try { found.add(fs.realpathSync(m[1].replace(/\\(.)/g, '$1'))); } catch (e) { /* a drive that isn't there */ } }
  }
  return [...found];
}
const cfgFiles = () => Object.entries(GAMES).flatMap(([id, g]) => steamLibraries().map((l) => path.join(l, 'steamapps', 'common', ...g.dir)).filter((d) => fs.existsSync(d)).map((d) => ({ id, name: g.name, file: path.join(d, g.sub, FILE) })));
const cfgText = (id, token) => `"DummyTuber"
{
  "uri" "http://127.0.0.1:${PORT}/"
  "timeout" "5.0"
  "buffer" "0.1"
  "throttle" "0.1"
  "heartbeat" "30.0"
  "auth" { "token" "${token}" }
  "data"
  {
${GAMES[id].wants.map((w) => `    "${w}" "1"`).join('\n')}
  }
}
`;

// Compares each message with the one before; returns what happened. `was` is kept by the caller, one per game.
function cs2Events(j, was) {
  const out = [], say = (kind, amount = '') => out.push({ src: 'cs2', kind, amount });
  const map = j.map, p = j.player;
  if (!map || map.name !== was.map) { for (const k of Object.keys(was)) delete was[k]; if (!map) return out; was.map = map.name; }
  // after dying you watch someone else, and then `player` is them
  if (p && j.provider && p.steamid === j.provider.steamid && p.state && p.match_stats) {
    const { health, round_kills: streak } = p.state, { kills, deaths, mvps } = p.match_stats;
    was.name = p.name; was.team = p.team || was.team;
    if (was.kills !== undefined) {
      if (kills > was.kills) say('kill', streak || kills - was.kills);
      if (deaths > was.deaths) say('death');
      if (mvps > was.mvps) say('mvp');
      if (health > 0 && health <= LOW_HEALTH && was.health > LOW_HEALTH) say('lowhealth', health);
    }
    Object.assign(was, { kills, deaths, mvps, health });
  }
  const phase = (j.round && j.round.phase) || '', bomb = (j.round && j.round.bomb) || '';
  if (was.team && was.phase !== undefined) {
    if (bomb && bomb !== was.bomb) say('bomb_' + bomb);
    if (phase === 'over' && was.phase !== 'over' && j.round.win_team) say(j.round.win_team === was.team ? 'roundwin' : 'roundlose');
    if (map.phase === 'gameover' && was.mapPhase !== 'gameover') {
      const ct = (map.team_ct || {}).score || 0, t = (map.team_t || {}).score || 0, lead = was.team === 'CT' ? ct - t : t - ct;
      if (lead) say(lead > 0 ? 'matchwin' : 'matchlose');
    }
  }
  Object.assign(was, { phase, bomb, mapPhase: map.phase });
  return out;
}
function dotaEvents(j, was) {
  const out = [], say = (kind, amount = '') => out.push({ src: 'dota2', kind, amount });
  const map = j.map, p = j.player, h = j.hero || {};
  if (!map || map.matchid !== was.map) { for (const k of Object.keys(was)) delete was[k]; if (!map) return out; was.map = map.matchid; }
  if (!p || typeof p.kills !== 'number') return out;        // watching a match: it's then about all ten players
  was.name = p.name;
  if (was.kills !== undefined) {
    if (p.kills > was.kills) say('kill', p.kill_streak || p.kills - was.kills);
    if (p.deaths > was.deaths) say('death');
    if (h.alive && was.alive === false) say('respawn');
    if (h.alive && h.health_percent <= LOW_HEALTH && was.health > LOW_HEALTH) say('lowhealth', h.health_percent);
    if (/POST_GAME/.test(map.game_state) && !was.over && ['radiant', 'dire'].includes(map.win_team)) say(map.win_team === p.team_name ? 'matchwin' : 'matchlose');
  }
  Object.assign(was, { kills: p.kills, deaths: p.deaths, alive: h.alive, health: h.alive ? h.health_percent : 0, over: /POST_GAME/.test(map.game_state) });
  return out;
}

function createGames({ store, event, setStatus }) {        // store: { get() -> { token }, set({ token }) }
  let server = null;
  const last = { 730: {}, 570: {} };
  const same = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
  function received(j) {
    const id = j.provider && j.provider.appid, was = last[id]; if (!was) return;
    setStatus(`receiving from ${GAMES[id].name}`);
    for (const ev of (id === 730 ? cs2Events : dotaEvents)(j, was)) event({ ...ev, user: was.name || 'You', input: '' });
  }
  function listen() {
    const token = store.get().token; if (server || !token) return;
    const names = [...new Set(cfgFiles().filter((c) => fs.existsSync(c.file)).map((c) => c.name))];
    server = http.createServer((req, res) => {
      const parts = []; let size = 0;
      req.on('data', (d) => { size += d.length; if (size > 1e6) req.destroy(); else parts.push(d); });
      req.on('end', () => {
        let j = null; try { j = JSON.parse(Buffer.concat(parts).toString('utf8')); } catch (e) { /* not a game */ }
        const ok = req.method === 'POST' && j && j.auth && same(j.auth.token, token);
        res.writeHead(ok ? 200 : 403); res.end();
        if (ok) received(j);
      });
    });
    server.on('error', (e) => { server = null; setStatus(e.code === 'EADDRINUSE' ? `error: port ${PORT} is used by another program` : 'error: ' + e.message); });
    server.listen(PORT, '127.0.0.1', () => setStatus(names.length ? `ready for ${names.join(' and ')}` : 'on, but neither game has it set up any more. Press Set up again.'));
  }
  const close = () => { if (server) { server.close(); server.closeAllConnections(); } server = null; };
  return {
    start() { listen(); },
    setUp() {
      const files = cfgFiles();
      if (!files.length) { setStatus("couldn't find Counter-Strike 2 or Dota 2 in your Steam libraries"); return { ok: false }; }
      const token = store.get().token || crypto.randomBytes(16).toString('hex');
      try { for (const f of files) { fs.mkdirSync(path.dirname(f.file), { recursive: true }); fs.writeFileSync(f.file, cfgText(f.id, token)); } }
      catch (e) { setStatus('error: ' + e.message); return { ok: false }; }
      store.set({ token }); close(); listen();
      return { ok: true, games: [...new Set(files.map((f) => f.name))] };
    },
    remove() {
      close(); for (const f of cfgFiles()) fs.rmSync(f.file, { force: true });
      store.set({ token: '' }); setStatus('off');
    },
  };
}
module.exports = { createGames, cs2Events, dotaEvents };
