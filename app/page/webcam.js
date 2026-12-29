// Face, body and hand tracking with a webcam, using MediaPipe.
import { poseToBody, handCurls } from '../tracking/accuracy.js';
import { $, clamp, toast, status } from './page.js';
import { HUB } from './trackers.js';

export const tracking = { on: false, landmarker: null, video: $('#cam'), last: null, neutral: null, lastTs: -1, raw: {}, fps: 0 };
const MP_LOCAL = new URL('vendor/mediapipe/', document.baseURI).href;
const MP_CDN = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/';
async function loadLandmarker() {
  const local = location.protocol.startsWith('http');
  let vision, base, modelPath;
  if (local) {
    try { vision = await import(MP_LOCAL + 'vision_bundle.mjs'); base = MP_LOCAL + 'wasm'; modelPath = MP_LOCAL + 'face_landmarker.task'; }
    catch (e) { console.warn('local MediaPipe failed, trying CDN', e); }
  }
  if (!vision) {
    vision = await import(MP_CDN + 'vision_bundle.mjs'); base = MP_CDN + 'wasm';
    modelPath = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';
  }
  const fs = await vision.FilesetResolver.forVisionTasks(base);
  const opts = (delegate) => ({ baseOptions: { modelAssetPath: modelPath, delegate }, runningMode: 'VIDEO', numFaces: 1,
    outputFaceBlendshapes: true, outputFacialTransformationMatrixes: true });
  try { return await vision.FaceLandmarker.createFromOptions(fs, opts('GPU')); }
  catch (e) { console.warn('GPU delegate failed, using CPU', e); return vision.FaceLandmarker.createFromOptions(fs, opts('CPU')); }
}
async function loadPose() {
  const local = location.protocol.startsWith('http');
  let vision, base, modelPath;
  if (local) {
    try { vision = await import(MP_LOCAL + 'vision_bundle.mjs'); base = MP_LOCAL + 'wasm'; modelPath = MP_LOCAL + 'pose_landmarker_lite.task'; }
    catch (e) { console.warn('local MediaPipe failed, trying CDN', e); }
  }
  if (!vision) {
    vision = await import(MP_CDN + 'vision_bundle.mjs'); base = MP_CDN + 'wasm';
    modelPath = 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task';
  }
  const fs = await vision.FilesetResolver.forVisionTasks(base);
  const opts = (delegate) => ({ baseOptions: { modelAssetPath: modelPath, delegate }, runningMode: 'VIDEO', numPoses: 1 });
  try { return await vision.PoseLandmarker.createFromOptions(fs, opts('GPU')); }
  catch (e) { console.warn('GPU delegate failed, using CPU', e); return vision.PoseLandmarker.createFromOptions(fs, opts('CPU')); }
}
async function loadHands() {
  const local = location.protocol.startsWith('http');
  let vision, base, modelPath;
  if (local) {
    try { vision = await import(MP_LOCAL + 'vision_bundle.mjs'); base = MP_LOCAL + 'wasm'; modelPath = MP_LOCAL + 'hand_landmarker.task'; }
    catch (e) { console.warn('local MediaPipe failed, trying CDN', e); }
  }
  if (!vision) {
    vision = await import(MP_CDN + 'vision_bundle.mjs'); base = MP_CDN + 'wasm';
    modelPath = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';
  }
  const fs = await vision.FilesetResolver.forVisionTasks(base);
  const opts = (delegate) => ({ baseOptions: { modelAssetPath: modelPath, delegate }, runningMode: 'VIDEO', numHands: 2 });
  try { return await vision.HandLandmarker.createFromOptions(fs, opts('GPU')); }
  catch (e) { console.warn('GPU delegate failed, using CPU', e); return vision.HandLandmarker.createFromOptions(fs, opts('CPU')); }
}
async function listCams() {
  try {
    const devs = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput');
    const sel = $('#camSel'); const cur = sel.value; sel.innerHTML = '';
    devs.forEach((d, i) => { const o = document.createElement('option'); o.value = d.deviceId; o.textContent = d.label || `Camera ${i + 1}`; sel.appendChild(o); });
    if (cur) sel.value = cur;
  } catch (e) { /* no permission yet */ }
}
async function startCam() {
  if (tracking.on) { stopCam(); return; }
  try {
    status('Starting webcam...');
    const id = $('#camSel').value;
    const stream = await navigator.mediaDevices.getUserMedia({ video: { deviceId: id ? { exact: id } : undefined, width: 640, height: 480, frameRate: 30 }, audio: false });
    tracking.video.srcObject = stream; await tracking.video.play();
    await listCams();
    if (!tracking.landmarker) { status('Loading face tracker (first time takes a few seconds)...'); tracking.landmarker = await loadLandmarker(); }
    if ($('#camBody').checked && !tracking.pose) { status('Loading body tracker...'); tracking.pose = await loadPose(); }
    if ($('#camHands').checked && !tracking.hands) { status('Loading hand tracker...'); tracking.hands = await loadHands(); }
    tracking.on = true; tracking.neutral = null; $('#btnCam').classList.add('on'); $('#btnCam').textContent = 'Stop webcam';
    status('Tracking. Look straight ahead and press Center to calibrate.');
  } catch (e) { console.error(e); status('Webcam/tracker failed: ' + e.message); }
}
function stopCam() {
  tracking.on = false; const s = tracking.video.srcObject; if (s) s.getTracks().forEach((t) => t.stop());
  tracking.video.srcObject = null; tracking.last = null; $('#btnCam').classList.remove('on'); $('#btnCam').textContent = 'Start webcam';
  status('Webcam stopped. Idle motion.');
}
$('#btnCam').onclick = startCam;
$('#camSel').onchange = () => { if (tracking.on) { stopCam(); startCam(); } };
$('#btnShowCam').onclick = () => { document.body.classList.toggle('show-cam'); $('#btnShowCam').classList.toggle('on'); };
$('#btnCalib').onclick = () => { const n = HUB.calibrate(); toast(n ? 'Centered ' + n + (n > 1 ? ' trackers' : ' tracker') : 'No tracker is running yet'); };
$('#camBody').onchange = async () => { if ($('#camBody').checked && tracking.on && !tracking.pose) { status('Loading body tracker...'); tracking.pose = await loadPose(); status('Tracking face and body.'); } };
$('#camHands').onchange = async () => { if ($('#camHands').checked && tracking.on && !tracking.hands) { status('Loading hand tracker...'); tracking.hands = await loadHands(); status('Tracking fingers too.'); } };
listCams();

export function readFace(nowMs) {
  const v = tracking.video;
  if (!tracking.on || !tracking.landmarker || v.readyState < 2) return null;
  if (v.currentTime === tracking.lastTs) return tracking.last;
  tracking.lastTs = v.currentTime;
  let bodyFrame = null;
  if ($('#camBody').checked && tracking.pose) {           // body runs on its own (works with the face out of frame)
    const pr = tracking.pose.detectForVideo(v, nowMs);
    const lm2 = pr.landmarks && pr.landmarks[0], wl = pr.worldLandmarks && pr.worldLandmarks[0];
    if (lm2) bodyFrame = poseToBody(lm2, wl, v.videoWidth / v.videoHeight);
  }
  if ($('#camHands').checked && tracking.hands) {
    const hr = tracking.hands.detectForVideo(v, nowMs + 2);
    const fingers = {};
    (hr.worldLandmarks || []).forEach((w, i) => {
      // MediaPipe labels hands as if the picture were mirrored, so its "Left" is the person's right hand
      const label = hr.handedness && hr.handedness[i] && hr.handedness[i][0] ? hr.handedness[i][0].categoryName : '';
      fingers[label === 'Left' ? 'R' : 'L'] = handCurls(w);
    });
    if (Object.keys(fingers).length) bodyFrame = Object.assign(bodyFrame || {}, { fingers });
  }
  if (bodyFrame) HUB.put('webcam', { body: bodyFrame });
  const res = tracking.landmarker.detectForVideo(v, nowMs + 1);
  if (!res.faceLandmarks || !res.faceLandmarks.length) { tracking.last = null; return null; }
  const bs = {}; (res.faceBlendshapes[0]?.categories || []).forEach((c) => { bs[c.categoryName] = c.score; });
  const d = res.facialTransformationMatrixes[0].data;   // column-major 4x4
  const r = (i, j) => d[j * 4 + i];
  const yaw = Math.atan2(r(0, 2), r(2, 2)) * 180 / Math.PI;
  const pitch = Math.asin(clamp(r(1, 2), -1, 1)) * 180 / Math.PI;
  const roll = Math.atan2(r(1, 0), r(1, 1)) * 180 / Math.PI;
  const lm = res.faceLandmarks[0];
  tracking.raw = { yaw, pitch, roll, x: d[12], y: d[13], z: d[14], dist: true };      // the head's place, in cm from the camera
  tracking.last = { bs, ...tracking.raw, lm };
  HUB.put('webcam', { face: tracking.last });
  return tracking.last;
}
