// Draws a Live2D model with WebGL, and takes pictures of the avatar.
import { $, OBS_PAGE, status } from './page.js';
import { model } from './models.js';
import { heldPad } from './controller.js';

export const canvas = $('#gl');
export const gl = canvas.getContext('webgl', { stencil: true, premultipliedAlpha: true, alpha: true, preserveDrawingBuffer: true, antialias: true });
if (!gl) { status('WebGL is not available in this browser.'); throw new Error('no webgl'); }
const VS = `attribute vec2 aPos; attribute vec2 aUv; uniform vec4 uView; varying vec2 vUv;
void main(){ vUv = aUv; gl_Position = vec4((aPos.x - uView.x) * uView.z, -(aPos.y - uView.y) * uView.w, 0.0, 1.0); }`;
const FS = `precision mediump float; varying vec2 vUv; uniform sampler2D uTex; uniform float uOpacity; uniform float uAlphaTest;
void main(){ vec4 c = texture2D(uTex, vUv) * uOpacity; if (c.a < uAlphaTest) discard; gl_FragColor = c; }`;
function shader(type, src) { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; }
const prog = gl.createProgram();
gl.attachShader(prog, shader(gl.VERTEX_SHADER, VS)); gl.attachShader(prog, shader(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(prog);
const loc = { aPos: gl.getAttribLocation(prog, 'aPos'), aUv: gl.getAttribLocation(prog, 'aUv'), uView: gl.getUniformLocation(prog, 'uView'),
  uTex: gl.getUniformLocation(prog, 'uTex'), uOpacity: gl.getUniformLocation(prog, 'uOpacity'), uAlphaTest: gl.getUniformLocation(prog, 'uAlphaTest') };

// checkerboard + solid backgrounds are drawn by clearing / a CSS background
export let gpu = null;
export function setGpu(v) { gpu = v; }
export function makeTexture(img) {
  {
    const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);   // ImageBitmaps arrive premultiplied
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
    const pot = (img.width & (img.width - 1)) === 0 && (img.height & (img.height - 1)) === 0;
    if (pot) { gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); }
    else gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }
}
export function freeGpu(g, keepTextures) {
  if (!g) return;
  for (const m of g.meshes) { gl.deleteBuffer(m.uvBuf); gl.deleteBuffer(m.posBuf); gl.deleteBuffer(m.iBuf); }
  if (!keepTextures) for (const t of g.textures) gl.deleteTexture(t);
}
export function uploadModel(model, images, prebuilt) {
  const m = model.m;
  const textures = prebuilt || images.map(makeTexture);
  const meshes = [];
  for (let a = 0; a < model.nMesh; a++) {
    const n = m['artMeshes.vertexCounts'][a];
    const ub = m['artMeshes.uvSourcesBeginIndices'][a];
    const uv = m['uvs.xys'].slice(ub, ub + 2 * n);
    const ib = m['artMeshes.positionIndexSourcesBeginIndices'][a], ic = m['artMeshes.positionIndexSourcesCounts'][a];
    const idx = m['positionIndices.indices'].slice(ib, ib + ic);
    const uvBuf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, uvBuf); gl.bufferData(gl.ARRAY_BUFFER, uv, gl.STATIC_DRAW);
    const posBuf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, posBuf); gl.bufferData(gl.ARRAY_BUFFER, 8 * n, gl.DYNAMIC_DRAW);
    const iBuf = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, iBuf); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW);
    const mb = m['artMeshes.drawableMaskSourcesBeginIndices'][a], mc = m['artMeshes.drawableMaskSourcesCounts'][a];
    const masks = []; for (let k = mb; k < mb + mc; k++) masks.push(m['drawableMasks.artMeshSourcesIndices'][k]);
    meshes.push({ uvBuf, posBuf, iBuf, count: ic, tex: textures[m['artMeshes.textureNos'][a]], flags: m['artMeshes.drawableFlags'][a], masks });
  }
  return { textures, meshes };
}

export const view = { cx: 0, cy: 0, zoom: 1, near: 1, faceX: 0, faceY: 0 };     // zoom = canvas-units visible across the shorter screen side ^-1
function drawMesh(model, a, opacity, alphaTest) {
  const g = gpu.meshes[a];
  gl.bindBuffer(gl.ARRAY_BUFFER, g.posBuf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, heldPad.bend(a) || model.meshPts[a]);
  gl.vertexAttribPointer(loc.aPos, 2, gl.FLOAT, false, 0, 0);
  gl.bindBuffer(gl.ARRAY_BUFFER, g.uvBuf); gl.vertexAttribPointer(loc.aUv, 2, gl.FLOAT, false, 0, 0);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, g.iBuf);
  gl.bindTexture(gl.TEXTURE_2D, g.tex);
  gl.uniform1f(loc.uOpacity, opacity); gl.uniform1f(loc.uAlphaTest, alphaTest);
  gl.drawElements(gl.TRIANGLES, g.count, gl.UNSIGNED_SHORT, 0);
}
let lastDt = 1 / 60;
export function setLastDt(v) { lastDt = v; }
export function render(model) {
  if (model && model.is3D) { model.render(lastDt, background(), view); return; }
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = Math.round(canvas.clientWidth * dpr), h = Math.round(canvas.clientHeight * dpr);
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  gl.viewport(0, 0, w, h);
  const bg = background();
  gl.clearColor(bg[0], bg[1], bg[2], bg[3]); gl.clearStencil(0);
  gl.clear(gl.COLOR_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
  if (!model || !gpu) return;
  gl.useProgram(prog);
  gl.enableVertexAttribArray(loc.aPos); gl.enableVertexAttribArray(loc.aUv);
  const s = Math.min(w, h), V = seen();
  gl.uniform4f(loc.uView, V.cx, V.cy, 2 * V.zoom * s / w, 2 * V.zoom * s / h);
  gl.uniform1i(loc.uTex, 0); gl.activeTexture(gl.TEXTURE0);
  gl.enable(gl.BLEND);
  const order = [...Array(model.nMesh).keys()].sort((a, b) => (heldPad.inFront(a) - heldPad.inFront(b)) || (model.meshOrder[a] - model.meshOrder[b]) || (model.rank[a] - model.rank[b]));
  for (const a of order) {
    const op = model.meshOpacity[a];
    if (op <= 0.001 || heldPad.hides(a)) continue;
    const g = gpu.meshes[a];
    if (g.masks.length) {
      gl.enable(gl.STENCIL_TEST);
      gl.clear(gl.STENCIL_BUFFER_BIT);
      gl.colorMask(false, false, false, false);
      gl.stencilFunc(gl.ALWAYS, 1, 0xff); gl.stencilOp(gl.KEEP, gl.KEEP, gl.REPLACE);
      for (const k of g.masks) drawMesh(model, k, 1, 0.5);
      gl.colorMask(true, true, true, true);
      gl.stencilFunc((g.flags & 8) ? gl.NOTEQUAL : gl.EQUAL, 1, 0xff); gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);
    }
    const blend = g.flags & 3;
    if (blend === 1) gl.blendFunc(gl.ONE, gl.ONE);
    else if (blend === 2) gl.blendFunc(gl.DST_COLOR, gl.ONE_MINUS_SRC_ALPHA);
    else gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    const cut = !g.masks.length && heldPad.cut(a);
    if (cut) {                   // even-odd, as the outline has dents
      if (!gpu.cut) gpu.cut = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, gpu.cut); gl.bufferData(gl.ARRAY_BUFFER, cut, gl.DYNAMIC_DRAW);
      gl.vertexAttribPointer(loc.aPos, 2, gl.FLOAT, false, 0, 0); gl.disableVertexAttribArray(loc.aUv);
      gl.enable(gl.STENCIL_TEST); gl.clear(gl.STENCIL_BUFFER_BIT); gl.colorMask(false, false, false, false);
      gl.stencilFunc(gl.ALWAYS, 0, 0xff); gl.stencilOp(gl.KEEP, gl.KEEP, gl.INVERT); gl.uniform1f(loc.uAlphaTest, 0); gl.drawArrays(gl.TRIANGLE_FAN, 0, cut.length / 2);
      gl.colorMask(true, true, true, true); gl.enableVertexAttribArray(loc.aUv); gl.stencilFunc(gl.EQUAL, 0, 0xff); gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);
    }
    drawMesh(model, a, op, 0.0);
    if (g.masks.length || cut) gl.disable(gl.STENCIL_TEST);
  }
}
export let bare = false;                 // no background, for a picture of just the avatar
function background() {
  if (bare) return [0, 0, 0, 0];
  if (OBS_PAGE) return [0, 0, 0, 0];
  if (document.body.classList.contains('editing')) return [0, 0, 0, 0];
  const mode = $('#bgMode').value;
  if (mode === 'green') return [0, 1, 0, 1];
  if (mode === 'magenta') return [1, 0, 1, 1];
  if (mode === 'checker') return [0, 0, 0, 0];
  const c = $('#bgColor').value; return [parseInt(c.slice(1, 3), 16) / 255, parseInt(c.slice(3, 5), 16) / 255, parseInt(c.slice(5, 7), 16) / 255, 1];
}

// leaning into the camera makes the whole avatar bigger, around the face (near: 1 is where you normally sit)
export const seen = () => { const k = view.near || 1; return { cx: view.faceX + (view.cx - view.faceX) / k, cy: view.faceY + (view.cy - view.faceY) / k, zoom: view.zoom * k }; };

// Where the avatar is on its canvas, in pixels: { x, y, w, h } around it and { headX, headY } for its head.
// The scene must have been drawn without a background (bare).
export function avatarBounds() {
  const src = model.is3D ? model.canvas : canvas, c = document.createElement('canvas');
  const k = Math.min(1, 256 / Math.max(src.width, src.height, 1));     // a small copy is enough to find the avatar
  c.width = Math.max(1, Math.round(src.width * k)); c.height = Math.max(1, Math.round(src.height * k));
  const small = c.getContext('2d', { willReadFrequently: true });
  small.drawImage(src, 0, 0, c.width, c.height);
  const px = small.getImageData(0, 0, c.width, c.height).data;
  let x0 = c.width, x1 = -1, y0 = c.height, y1 = -1;
  const solid = (x, y) => px[(y * c.width + x) * 4 + 3] > 20;
  for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) if (solid(x, y)) {
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  }
  if (x1 < 0) return null;
  // the head: the middle of what's in the avatar's upper part, however much of the body is in view
  const depth = Math.max(1, Math.min(y1 - y0, (x1 - x0) * 0.8) * 0.5);
  let sum = 0, n = 0;
  for (let y = y0; y <= Math.min(y1, y0 + depth); y++) for (let x = x0; x <= x1; x++) if (solid(x, y)) { sum += x; n++; }
  return { x: x0 / k, y: y0 / k, w: (x1 - x0 + 1) / k, h: (y1 - y0 + 1) / k, headX: sum / n / k, headY: (y0 + depth * 0.7) / k };
}
// Runs fn while the scene is drawn without a background, then draws it normally again.
export function whileBare(fn) { bare = true; try { render(model); return fn(); } finally { bare = false; render(model); } }
// A square picture of just the avatar, for a pad: transparent, and cropped to its upper part when it is taller than wide.
export function avatarPicture(size) {
  if (!model) return null;
  const src = model.is3D ? model.canvas : canvas;
  const out = document.createElement('canvas'); out.width = out.height = size;
  const found = whileBare(() => {
    const b = avatarBounds(); if (!b) return false;
    const side = b.w * 1.06, top = b.h > side ? b.y - b.w * 0.03 : b.y + b.h / 2 - side / 2;
    out.getContext('2d').drawImage(src, b.x + b.w / 2 - side / 2, top, side, side, 0, 0, size, size);
    return true;
  });
  return found ? out.toDataURL('image/png').split(',')[1] : null;
}
export function snapshotPng() { render(model); return model && model.is3D ? model.snapshot() : canvas.toDataURL('image/png').split(',')[1]; }
