// Runs one of DummyTuber's Python helper programs (tools/*.py) and reads its JSON-line output.
// Python is the user's own install: a path given in the app, else DUMMYTUBER_PYTHON, else py -3 / python3 / python.
const { spawn } = require('child_process');

function candidates(custom) {
  const c = [];
  if (custom) c.push([custom, []]);
  if (process.env.DUMMYTUBER_PYTHON) c.push([process.env.DUMMYTUBER_PYTHON, []]);
  if (process.platform === 'win32') c.push(['py', ['-3']], ['python', []], ['python3', []]);
  else c.push(['python3', []], ['python', []]);
  return c;
}

// start(script, args, { python, onMessage(obj), onLog(text), onExit(code, info) }) -> { stop(), pid }
function start(script, args, h) {
  const list = candidates(h.python);
  let child = null, stopped = false, i = 0;
  const handle = {
    stop() {
      stopped = true;
      if (!child) return;
      try { child.kill(process.platform === 'win32' ? undefined : 'SIGTERM'); } catch (e) { /* gone */ }
      const c = child; setTimeout(() => { try { c.kill('SIGKILL'); } catch (e) { /* gone */ } }, 3000);
    },
  };
  const tryNext = () => {
    if (stopped) return;
    if (i >= list.length) { h.onExit(-1, { error: 'Python 3 was not found', hint: 'Install Python 3, or enter the full path to python in the Python field.' }); return; }
    const [cmd, pre] = list[i++];
    let buf = '', err = '', started = false;
    try {
      child = spawn(cmd, [...pre, '-u', script, ...args], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    } catch (e) { tryNext(); return; }
    handle.pid = child.pid;
    child.on('error', (e) => { if (e.code === 'ENOENT' && !started) tryNext(); else h.onExit(-1, { error: e.message }); });
    child.on('spawn', () => { started = true; });
    child.stdout.on('data', (d) => {
      buf += d;
      let n;
      while ((n = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, n).trim(); buf = buf.slice(n + 1);
        if (!line) continue;
        let obj; try { obj = JSON.parse(line); } catch (e) { if (h.onLog) h.onLog(line); continue; }
        h.onMessage(obj);
      }
    });
    child.stderr.on('data', (d) => { err = (err + d).slice(-4000); if (h.onLog) h.onLog(String(d)); });
    child.on('exit', (code) => {
      // the Windows "python" app alias opens the Store and exits 9009 without running anything
      if (!stopped && (code === 9009 || (code !== 0 && /was not found|App execution aliases/i.test(err)))) { tryNext(); return; }
      child = null;
      const last = err.trim().split('\n').slice(-3).join(' ');
      h.onExit(code, stopped ? {} : code ? { error: last || 'exited with code ' + code } : {});
    });
  };
  tryNext();
  return handle;
}

module.exports = { start };
