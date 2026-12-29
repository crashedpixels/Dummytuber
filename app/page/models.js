// Opens a model, Live2D or 3D (VRM), and lights the 3D ones.
import { VRMModel, LIGHT_PRESETS } from '../three/vrm_model.js';
import { parseMoc, Model, Physics } from '../live2d/model.js';
import { $, toast, status } from './page.js';
import { gpu, setGpu, freeGpu, uploadModel } from './draw.js';
import { buildUI, frame } from './view.js';
import { tracking } from './webcam.js';

export let modelSource = null;         // where the OBS page can get the model: { url } or { files: [[path, File]], main }
export function setModelSource(v) { modelSource = v; }
export let model = null, physics = null, expressions = [], cdi = null, modelJson = null;
let liveTextures = false;       // true while the GPU textures belong to the rig editor (not freed on rebuild)
// the rig editor hands over a freshly built rig: swap it in, keeping parameters, physics and expressions running
export function installLive(res, textures) {
  const M = new Model(res.moc);
  if (model && model.ids.join() === M.ids.join()) M.values.set(model.values);
  freeGpu(gpu, true);
  liveTextures = true;
  setGpu(uploadModel(M, null, textures));
  const first = !model || !physics || model.ids.join() !== M.ids.join();
  if (model && model.is3D) modelSource = null;      // OBS can't show the edited rig until it is installed
  model = M; modelJson = null; show3D(false);
  if (physics && !first) physics.model = M; else physics = new Physics(res.physics, M);
  cdi = res.cdi;
  const prev = Object.fromEntries(expressions.map((e) => [e.name, e]));
  expressions = Object.entries(res.expressions).map(([name, data]) => ({ name, data, w: prev[name] ? prev[name].w : 0, on: prev[name] ? prev[name].on : false }));
  model.evaluate();
  if (first || !document.querySelector('#exprs button')) buildUI();
  else expressions.forEach((e, k) => { e.btn = document.querySelectorAll('#exprs button')[k]; });
  $('#modelInfo').textContent = `Live rig from the editor: ${M.nMesh} art meshes, ${M.nDef} deformers, ${M.nParams} parameters`;
}
const fileMap = new Map();           // for folder picks: relative path -> File
async function readRef(base, name, kind) {
  if (base === null) {
    const want = name.replace(/\\/g, '/').toLowerCase();
    for (const [p, f] of fileMap) if (p.toLowerCase().endsWith('/' + want) || p.toLowerCase() === want) return kind === 'blob' ? f : (kind === 'json' ? JSON.parse(await f.text()) : f.arrayBuffer());
    throw new Error('Missing file: ' + name);
  }
  const r = await fetch(base + name); if (!r.ok) throw new Error('Could not load ' + base + name);
  return kind === 'blob' ? r.blob() : kind === 'json' ? r.json() : r.arrayBuffer();
}
export async function loadModel(base, jsonName) {
  status('Loading model...');
  const mj = await readRef(base, jsonName, 'json');
  const refs = mj.FileReferences;
  const moc = parseMoc(await readRef(base, refs.Moc, 'buf'));
  const images = [];
  for (const t of refs.Textures) images.push(await createImageBitmap(await readRef(base, t, 'blob'), { premultiplyAlpha: 'premultiply', colorSpaceConversion: 'none' }));
  const M = new Model(moc);
  freeGpu(gpu, liveTextures);
  liveTextures = false;
  setGpu(uploadModel(M, images));
  modelSource = null;                    // set again below, once everything has loaded
  model = M; modelJson = mj; show3D(false);
  physics = refs.Physics ? new Physics(await readRef(base, refs.Physics, 'json'), M) : null;
  cdi = refs.DisplayInfo ? await readRef(base, refs.DisplayInfo, 'json').catch(() => null) : null;
  expressions = [];
  for (const e of refs.Expressions || []) expressions.push({ name: e.Name, data: await readRef(base, e.File, 'json'), w: 0, on: false });
  model.evaluate();
  modelSource = base === null ? { files: [...fileMap], main: jsonName } : { url: base + jsonName };
  buildUI();
  frame('upper');
  const name = jsonName.split('/').pop().replace('.model3.json', '');
  $('#modelInfo').textContent = `${name}: ${M.nMesh} art meshes, ${M.nDef} deformers, ${M.nParams} parameters, ${images.length} textures` + (physics ? `, ${physics.settings.length} physics groups` : '');
  status('Model loaded. ' + (tracking.on ? 'Tracking.' : 'Idle (start the webcam to track your face).'));
  window.dispatchEvent(new Event('model-ready'));
}
// ---- 3D models (VRM): same parameters, drawn by three.js on their own canvas
let vrmModel = null;
function show3D(on) { document.body.classList.toggle('is3d', on); }
export async function loadVRM(url, label, file) {
  status('Loading 3D model...');
  try {
    if (!vrmModel) vrmModel = new VRMModel($('#gl3d'));
    await vrmModel.load(url);
  } catch (err) { console.error(err); status('3D model failed to load: ' + err.message); return; }
  modelSource = file ? { files: [[file.name, file]], main: file.name } : { url };
  model = vrmModel; modelJson = null; physics = null; cdi = { Parameters: vrmModel.ids.map((id) => ({ Id: id, Name: vrmModel.labels[id] })) };
  expressions = vrmModel.moodNames.map((n) => ({ name: n.charAt(0).toUpperCase() + n.slice(1), vrm: n, data: { Parameters: [], FadeInTime: 0.25, FadeOutTime: 0.25 }, w: 0, on: false }));
  show3D(true);
  buildUI();
  frame('upper');
  $('#modelInfo').textContent = vrmModel.info() + (label ? ' (' + label + ')' : '');
  status('3D model loaded. ' + (tracking.on ? 'Tracking.' : 'Idle (start the webcam to track your face).'));
  window.dispatchEvent(new Event('model-ready'));
}
// ---- 3D lighting panel
export const LIGHT_KEYS = ['key', 'keyColor', 'az', 'el', 'fill', 'sky', 'ground', 'rim', 'rimColor', 'exposure'];
export let lightCfg = Object.assign({ preset: 'Studio' }, LIGHT_PRESETS.Studio);
export function setLightCfg(v) { lightCfg = v; }
try { Object.assign(lightCfg, JSON.parse(localStorage.getItem('dummytuberLight') || '{}')); } catch (e) { /* defaults */ }
export function showLight() { $('#l_preset').value = lightCfg.preset; for (const k of LIGHT_KEYS) $('#l_' + k).value = lightCfg[k]; }
export function applyLight(save = true) {
  if (vrmModel) vrmModel.setLighting(lightCfg);
  if (save) try { localStorage.setItem('dummytuberLight', JSON.stringify(lightCfg)); } catch (e) { /* private mode */ }
}
export function setLightPreset(name) {
  const p = Object.keys(LIGHT_PRESETS).find((k) => k.toLowerCase() === String(name).toLowerCase());
  if (!p) return false;
  lightCfg = Object.assign({ preset: p }, LIGHT_PRESETS[p]); showLight(); applyLight(); return true;
}
$('#l_preset').innerHTML = Object.keys(LIGHT_PRESETS).map((k) => `<option>${k}</option>`).join('') + '<option value="Custom">Custom</option>';
$('#l_preset').onchange = () => { if ($('#l_preset').value !== 'Custom') setLightPreset($('#l_preset').value); };
$('#l_reset').onclick = () => setLightPreset(lightCfg.preset === 'Custom' ? 'Studio' : lightCfg.preset);
for (const k of LIGHT_KEYS) $('#l_' + k).addEventListener('input', () => { lightCfg[k] = $('#l_' + k).value; lightCfg.preset = 'Custom'; $('#l_preset').value = 'Custom'; applyLight(); });
showLight();
window.addEventListener('model-ready', () => { if (model && model.is3D) applyLight(false); });
$('#btnOpen3d').onclick = () => $('#file3d').click();
$('#file3d').onchange = (e) => { const f = e.target.files[0]; if (f) loadVRM(URL.createObjectURL(f), f.name, f); e.target.value = ''; };
$('#btnOpen').onclick = () => $('#folder').click();
$('#folder').onchange = async (e) => { await openFiles([...e.target.files].map((f) => [f.webkitRelativePath || f.name, f])); };
async function openFiles(list) {
  fileMap.clear(); for (const [p, f] of list) fileMap.set(p.replace(/\\/g, '/'), f);
  const mj = [...fileMap.keys()].find((p) => p.toLowerCase().endsWith('.model3.json'));
  if (!mj) { toast('No .model3.json found in that folder'); return; }
  const dir = mj.includes('/') ? mj.slice(0, mj.lastIndexOf('/') + 1) : '';
  const remap = new Map(); for (const [p, f] of fileMap) if (p.startsWith(dir)) remap.set(p.slice(dir.length), f);
  fileMap.clear(); for (const [p, f] of remap) fileMap.set(p, f);
  try { await loadModel(null, mj.slice(dir.length)); } catch (err) { console.error(err); status('Load failed: ' + err.message); }
}
// drag and drop a folder
addEventListener('dragover', (e) => { e.preventDefault(); document.body.classList.add('dragging'); });
addEventListener('dragleave', (e) => { if (e.target === $('#drop')) document.body.classList.remove('dragging'); });
addEventListener('drop', async (e) => {
  e.preventDefault(); document.body.classList.remove('dragging');
  const out = [];
  const walk = (entry, path) => new Promise((res) => {
    if (entry.isFile) entry.file((f) => { out.push([path + f.name, f]); res(); });
    else entry.createReader().readEntries(async (ents) => { for (const en of ents) await walk(en, path + entry.name + '/'); res(); });
  });
  for (const it of e.dataTransfer.items) { const en = it.webkitGetAsEntry && it.webkitGetAsEntry(); if (en) await walk(en, ''); }
  const vrmFile = out.find(([p]) => /\.(vrm|glb)$/i.test(p));
  if (vrmFile) { loadVRM(URL.createObjectURL(vrmFile[1]), vrmFile[1].name, vrmFile[1]); return; }
  if (out.length) openFiles(out);
});
