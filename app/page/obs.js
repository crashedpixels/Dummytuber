// OBS browser source (see obs_output.js): the window
// sends every finished pose, and the OBS page (?obs=1) loads the same model and shows it
import { $, OBS_PAGE, toast } from './page.js';
import { view } from './draw.js';
import { modelSource, model, loadModel, loadVRM, setLightCfg, lightCfg, applyLight } from './models.js';
import { heldPad } from './controller.js';
import { fx } from './throwing.js';

export const live = (() => {
  const B = window.liveBridge;
  const round = (x) => Math.round(x * 1e4) / 1e4;
  if (OBS_PAGE) {
    let ids = [], pose = null, loading = Promise.resolve(), wanted = null, shown = null;
    const es = new EventSource('/live/stream');
    es.addEventListener('model', (e) => {
      const m = JSON.parse(e.data); ids = m.ids;
      if (wanted === m.rev) return;
      wanted = m.rev;
      const load = async () => {
        if (wanted !== m.rev) return;                // already out of date
        shown = null;                                // the last pose belongs to the old model
        const cut = m.url.lastIndexOf('/') + 1;
        try {
          if (m.is3D) await loadVRM(m.url, ''); else await loadModel(m.url.slice(0, cut), m.url.slice(cut));
          if (!modelSource || modelSource.url !== m.url) throw new Error('model did not load');   // loadVRM only reports errors
        } catch (err) { console.warn(err); await new Promise((r) => setTimeout(r, 1000)); return load(); }
        applyLight(false); shown = m.rev;
      };
      loading = loading.then(load);                  // one at a time
    });
    es.addEventListener('light', (e) => { setLightCfg(JSON.parse(e.data)); applyLight(false); });
    es.addEventListener('pad', (e) => { const p = JSON.parse(e.data); heldPad.show(p.on); heldPad.move(p.input); if (p.look) heldPad.dress(p.look); heldPad.sway(p.sways !== false); });
    es.addEventListener('throw', (e) => fx.add(JSON.parse(e.data)));
    es.addEventListener('frame', (e) => { pose = JSON.parse(e.data); });
    return { sendFrame() {}, sendThrow() {}, sendPad() {}, show() {
      if (!model || !pose || shown !== pose.rev || !pose.shot !== !model.is3D) return;
      ids.forEach((id, i) => model.set(id, pose.v[i]));
      Object.assign(view, pose.view);
      if (model.is3D) { model.moods = pose.moods; model.shot.height = pose.shot.height; model.shot.target.fromArray(pose.shot.target); }
      model.evaluate();
    } };
  }
  if (!B) return { sendFrame() {}, sendThrow() {}, sendPad() {}, show() {} };
  let viewers = 0, source = null, rev = 0, ready = false, light = '';
  const urlPath = (p) => p.split('/').map(encodeURIComponent).join('/');
  async function shareModel() {
    const src = source = modelSource, mine = rev = Date.now(); ready = false;
    const msg = { rev, ids: model.ids, is3D: !!model.is3D };
    if (src.url) msg.url = new URL(src.url, location.href).pathname;
    else {
      for (const [p, f] of src.files) {
        const r = await fetch(`/live/files/${mine}/${urlPath(p)}`, { method: 'PUT', body: f });
        if (source !== src) return;                  // another model was opened meanwhile
        if (!r.ok) throw new Error(r.status === 413 ? 'the model is too big' : 'HTTP ' + r.status);
      }
      msg.url = `/live/files/${mine}/${urlPath(src.main)}`;
    }
    B.send('model', msg); ready = true;
  }
  const show = (n) => { viewers = n; $('#obsSt').textContent = n ? 'OBS is connected.' : 'Not open in OBS yet.'; $('#chipObs').textContent = n ? 'OBS connected' : ''; };
  B.info().then((i) => { $('#obsBox').style.display = 'block'; $('#obsUrl').value = i.url; show(i.viewers);
    if (!i.fixed) $('#obsUrl').title = 'The usual port is taken by another program, so this address is only for now.'; });
  B.onViewers(show);
  $('#obsCopy').onclick = () => navigator.clipboard.writeText($('#obsUrl').value).then(() => toast('Copied'), () => $('#obsUrl').select());
  return { show() {}, sendPad() { B.send('pad', heldPad.state()); }, sendThrow(items) { if (viewers) B.send('throw', items); }, sendFrame() {
    if (!viewers || !model || !modelSource) return;
    if (source !== modelSource) { shareModel().catch((e) => { $('#obsSt').textContent = 'OBS can\'t show this model: ' + e.message; }); return; }
    if (!ready) return;
    const l = JSON.stringify(lightCfg); if (l !== light) { light = l; B.send('light', lightCfg); }
    const f = { rev, v: Array.from(model.values, round), view: { ...view } };
    if (model.is3D) Object.assign(f, { moods: { ...model.moods }, shot: { height: model.shot.height, target: model.shot.target.toArray() } });
    B.send('frame', f);
  } };
})();
