// Opens the model you start with.
import { OBS_PAGE, status } from './page.js';
import { loadModel, loadVRM } from './models.js';
import { app } from './loop.js';
import { editor } from './editor.js';

const params = new URLSearchParams(location.search);
const startModel = OBS_PAGE ? '' : params.get('model') || 'models/CrashDummyVillain/CrashDummyVillain.model3.json';
if (location.protocol.startsWith('http') && /\.(vrm|glb)$/i.test(startModel)) {
  loadVRM(startModel, startModel.split('/').pop()).then(() => { if (params.get('demo')) app.setDemo(params.get('demo')); });
} else if (OBS_PAGE) {
  status('Waiting for DummyTuber...');
} else if (location.protocol.startsWith('http')) {
  const base = startModel.slice(0, startModel.lastIndexOf('/') + 1), name = startModel.slice(startModel.lastIndexOf('/') + 1);
  loadModel(base, name).then(() => { if (params.get('demo')) app.setDemo(params.get('demo')); if (params.get('edit')) editor.enter(); })
    .catch((e) => { console.warn(e); status('Open a model folder to begin (Model > Open model folder), or drop it on the window. Or click Edit rig to work on the rig project.'); if (params.get('edit')) editor.enter(); });
} else {
  status('Opened as a file: click "Open model folder" and pick the CrashDummyVillain folder (or drop it here). For the webcam, start with the start script instead.');
}
