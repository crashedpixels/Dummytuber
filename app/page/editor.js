// Starts the rig editor.
import { startEditor } from '../rig_editor/editor.js';
import { SCHEMA } from '../live2d/model.js';
import { $, status } from './page.js';
import { gl, makeTexture, view } from './draw.js';
import { setModelSource, model, installLive } from './models.js';
import { frame } from './view.js';
import { app } from './loop.js';

const editorCtx = {
  onInstalled: (url) => { setModelSource({ url }); },             // the OBS page loads the installed model
  view, frame, status, getModel: () => model, installLive, makeTexture, deleteTexture: (t) => gl.deleteTexture(t),
  SCHEMA,
  backgroundCss: () => {
    const mode = $('#bgMode').value;
    if (mode === 'green') return '#00ff00'; if (mode === 'magenta') return '#ff00ff'; if (mode === 'checker') return null;
    return $('#bgColor').value;
  },
};
export const editor = startEditor(editorCtx);
app.editor = editor;
