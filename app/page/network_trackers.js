// Trackers that send over the network, and the Kinect. Only in the desktop app.
import { $ } from './page.js';
import { TRACKERS, FACE_PRIORITY, BODY_PRIORITY, HUB } from './trackers.js';

(function setupTrackerUI() {
  const fill = (sel, ids) => { $(sel).innerHTML = '<option value="auto">Auto (best available)</option>' + ids.map((id) => `<option value="${id}">${TRACKERS[id]}</option>`).join('') + '<option value="off">Off</option>'; };
  fill('#faceFrom', FACE_PRIORITY); fill('#bodyFrom', BODY_PRIORITY);
  const B = window.trackerBridge;
  if (!B) { $('#netSources').style.display = 'none'; $('#netNote').style.display = 'block'; return; }
  B.addresses().then((ips) => { if (ips.length) $('#pcAddr').textContent = 'This PC\'s address, for apps on other devices: ' + ips.join(' or '); });
  const saved = JSON.parse(localStorage.getItem('dummytuberTrackers') || '{}');
  B.onFrame((id, fr) => { if (fr.error) { const st = document.querySelector(`.trk[data-kind="${id}"] .st`); if (st) st.textContent = fr.error; return; } HUB.put(id, fr); });
  document.querySelectorAll('.trk').forEach((el) => {
    const kind = el.dataset.kind, ip = el.querySelector('.ip'), port = el.querySelector('.port'), go = el.querySelector('.go'), st = el.querySelector('.st');
    if (saved[kind]) { if (ip && saved[kind].ip) ip.value = saved[kind].ip; if (port && saved[kind].port) port.value = saved[kind].port; }
    if (kind === 'kinect' && saved.kinect) { const k = saved.kinect, q = (c) => el.querySelector(c); q('.kbackend').value = k.backend === 'demo' || k.backend === 'nite' ? k.backend : 'auto'; q('.kswap').checked = !!k.swap; q('.kpython').value = k.python || ''; }
    let on = false, startedAt = 0;
    const label = go.textContent;
    go.onclick = async () => {
      if (on) { await B.stop(kind); on = false; go.textContent = label; go.classList.remove('on'); st.textContent = ''; return; }
      const opts = {};
      if (kind === 'kinect') {
        const q = (c) => el.querySelector(c);
        Object.assign(opts, { backend: q('.kbackend').value, swap: q('.kswap').checked, python: q('.kpython').value.trim() });
        saved.kinect = { backend: opts.backend, swap: opts.swap, python: opts.python }; localStorage.setItem('dummytuberTrackers', JSON.stringify(saved));
      } else if (ip) { if (!ip.value.trim()) { st.textContent = 'Enter the phone\'s IP address (shown in the phone app).'; return; } opts.ip = ip.value.trim(); }
      if (port) opts.port = +port.value || undefined;
      if (kind !== 'kinect') saved[kind] = { ip: ip && ip.value, port: port && port.value }; localStorage.setItem('dummytuberTrackers', JSON.stringify(saved));
      const r = await B.start(kind, kind, opts); startedAt = performance.now();
      if (!r.ok) { st.textContent = 'Could not start: ' + r.error; return; }
      on = true; go.textContent = 'Stop'; go.classList.add('on'); st.textContent = kind === 'kinect' ? 'Starting...' : 'Waiting for data on port ' + r.port + '...';
    };
    setInterval(() => {
      if (!on) return;
      const S = HUB.src[kind];
      if (S && (HUB.fresh(kind, 'face') || HUB.fresh(kind, 'body'))) { st.textContent = 'Receiving' + (S.face && HUB.fresh(kind, 'face') ? ' face' : '') + (S.body && HUB.fresh(kind, 'body') ? ' body' : ''); return; }
      if (!B.status) return;
      B.status().then((all) => {
        const T = all && all[kind]; if (!on || !T) return;
        if (T.kinect) {
          st.textContent = T.msg || '';
          if (!T.running) { on = false; go.textContent = label; go.classList.remove('on'); }
          else if (T.packets && !T.faces) st.textContent = (T.msg ? T.msg + ' - ' : '') + 'no person in view yet. Stand or sit facing the sensor, 1.5 to 3 m away.';
          return;
        }
        if (!T.packets) { if (performance.now() - startedAt > 5000) st.textContent = 'Nothing arriving on port ' + T.port + '. Check your firewall allows incoming UDP on port ' + T.port + ' and both devices are on the same network.'; return; }
        if (T.lastMs > 2000) { st.textContent = 'Data stopped arriving ' + Math.round(T.lastMs / 1000) + ' s ago (from ' + T.from + ').'; return; }
        st.textContent = T.info === 'no-face' ? 'Connected to ' + T.from + ', but the phone can\'t see your face.' : 'Getting data from ' + T.from + ' (' + T.packets + ' packets) but no face in it.';
      }).catch(() => {});
    }, 500);
  });
})();
