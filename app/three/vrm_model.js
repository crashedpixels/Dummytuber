// A VRM (3D) model that looks like a Live2D model to the rest of DummyTuber: the same standard parameters
// (ParamAngleX, ParamEyeLOpen, ParamMouthOpenY, ParamArmLA, ...) go in, and evaluate() turns them into bone
// rotations and VRM expressions. So tracking, idle motion, reactions, motions, pins and the Control API all work
// unchanged. Renders with three.js on its own canvas.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { VRMLoaderPlugin, VRMUtils } from '@pixiv/three-vrm';

const deg = Math.PI / 180;
// id, min, default, max, label
const PARAMS = [
  ['ParamAngleX', -30, 0, 30, 'Head turn'], ['ParamAngleY', -30, 0, 30, 'Head nod'], ['ParamAngleZ', -30, 0, 30, 'Head tilt'],
  ['ParamBodyAngleX', -10, 0, 10, 'Body turn'], ['ParamBodyAngleY', -10, 0, 10, 'Body lean'], ['ParamBodyAngleZ', -10, 0, 10, 'Body tilt'],
  ['ParamBreath', 0, 0, 1, 'Breath'],
  ['ParamEyeLOpen', 0, 1, 1, 'Left eye open'], ['ParamEyeROpen', 0, 1, 1, 'Right eye open'],
  ['ParamEyeBallX', -1, 0, 1, 'Look left/right'], ['ParamEyeBallY', -1, 0, 1, 'Look up/down'],
  ['ParamMouthOpenY', 0, 0, 1, 'Mouth open'], ['ParamMouthForm', -1, 0, 1, 'Mouth smile'],
  ['ParamBrowLY', -1, 0, 1, 'Left brow'], ['ParamBrowRY', -1, 0, 1, 'Right brow'],
  ['ParamArmLA', -10, 0, 10, 'Left arm out'], ['ParamArmRA', -10, 0, 10, 'Right arm out'],
  ['ParamArmLB', -10, 0, 10, 'Left elbow'], ['ParamArmRB', -10, 0, 10, 'Right elbow'],
];
// finger curl, 0 = straight, 1 = fist; a relaxed hand rests a little curled
export const FINGERS = ['Thumb', 'Index', 'Middle', 'Ring', 'Little'];
for (const side of ['L', 'R']) for (const f of FINGERS) PARAMS.push(['ParamHand' + side + f, 0, f === 'Thumb' ? 0.15 : 0.25, 1, (side === 'L' ? 'Left ' : 'Right ') + f.toLowerCase()]);
// how far each joint bends at a full curl (degrees): base, middle, tip
const CURL = { Thumb: [25, 35, 50], Index: [70, 95, 60], Middle: [75, 95, 60], Ring: [75, 95, 60], Little: [75, 90, 60] };
const JOINTS = { Thumb: ['Metacarpal', 'Proximal', 'Distal'], Index: ['Proximal', 'Intermediate', 'Distal'], Middle: ['Proximal', 'Intermediate', 'Distal'],
  Ring: ['Proximal', 'Intermediate', 'Distal'], Little: ['Proximal', 'Intermediate', 'Distal'] };
// lighting presets: key light (strength, colour, direction), fill (sky/ground ambient), rim, exposure
export const LIGHT_PRESETS = {
  Studio: { key: 2.2, keyColor: '#ffffff', az: 25, el: 35, fill: 1.6, sky: '#ffffff', ground: '#6a6a78', rim: 0.9, rimColor: '#ffffff', exposure: 1 },
  Soft: { key: 1.2, keyColor: '#fff6ea', az: 10, el: 25, fill: 2.4, sky: '#f4f6ff', ground: '#9a9aa8', rim: 0.4, rimColor: '#ffffff', exposure: 1.05 },
  Dramatic: { key: 3.4, keyColor: '#ffffff', az: 70, el: 30, fill: 0.35, sky: '#8090b0', ground: '#101018', rim: 2.2, rimColor: '#9fc4ff', exposure: 1 },
  Sunset: { key: 2.6, keyColor: '#ffb070', az: -55, el: 12, fill: 1.0, sky: '#ffcfa0', ground: '#4a3040', rim: 1.6, rimColor: '#ff7a4a', exposure: 1 },
  Neon: { key: 1.6, keyColor: '#ff3fd2', az: 60, el: 20, fill: 0.7, sky: '#4060ff', ground: '#200830', rim: 2.6, rimColor: '#20e0ff', exposure: 1.1 },
  Flat: { key: 0.6, keyColor: '#ffffff', az: 0, el: 20, fill: 3.0, sky: '#ffffff', ground: '#ffffff', rim: 0, rimColor: '#ffffff', exposure: 1 },
};
// the VRM expressions offered as toggles (whichever the model has)
const MOODS = ['happy', 'angry', 'sad', 'relaxed', 'surprised'];
const ARM_REST = 72;            // degrees the arms hang down from the T-pose

export class VRMModel {
  constructor(canvas) {
    this.is3D = true;
    this.canvas = canvas;
    this.ids = PARAMS.map((p) => p[0]);
    this.labels = Object.fromEntries(PARAMS.map((p) => [p[0], p[4]]));
    this.index = Object.fromEntries(this.ids.map((id, i) => [id, i]));
    this.min = Float32Array.from(PARAMS.map((p) => p[1]));
    this.def = Float32Array.from(PARAMS.map((p) => p[2]));
    this.max = Float32Array.from(PARAMS.map((p) => p[3]));
    this.values = Float32Array.from(this.def);
    this.moods = {};            // VRM expression name -> weight (0..1), set from the expression toggles
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true, premultipliedAlpha: true });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(24, 1, 0.05, 50);
    this.fill = new THREE.HemisphereLight(0xffffff, 0x6a6a78, 1.6); this.scene.add(this.fill);
    this.key = new THREE.DirectionalLight(0xffffff, 2.2); this.scene.add(this.key); this.scene.add(this.key.target);
    this.rim = new THREE.DirectionalLight(0xffffff, 0.9); this.scene.add(this.rim); this.scene.add(this.rim.target);
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.setLighting(LIGHT_PRESETS.Studio);
    this.clock = 0;
    this.shot = { target: new THREE.Vector3(0, 1.4, 0), height: 1.0 };
  }
  // l: { key, keyColor, az, el, fill, sky, ground, rim, rimColor, exposure }; az/el in degrees (az 0 = from the camera)
  setLighting(l) {
    this.light = Object.assign({}, this.light || LIGHT_PRESETS.Studio, l);
    const L = this.light, c = (x) => new THREE.Color().setStyle(x, THREE.SRGBColorSpace);
    const dir = (az, el, d = 3) => new THREE.Vector3(Math.sin(az * deg) * Math.cos(el * deg) * d, Math.sin(el * deg) * d, Math.cos(az * deg) * Math.cos(el * deg) * d);
    this.key.intensity = +L.key; this.key.color = c(L.keyColor); this.key.position.copy(dir(+L.az, +L.el)).add(new THREE.Vector3(0, 1.3, 0)); this.key.target.position.set(0, 1.3, 0);
    // the rim light sits behind the model, opposite the key, a little higher
    this.rim.intensity = +L.rim; this.rim.color = c(L.rimColor); this.rim.position.copy(dir(+L.az + 180, Math.min(60, +L.el + 15))).add(new THREE.Vector3(0, 1.3, 0)); this.rim.target.position.set(0, 1.3, 0);
    this.fill.intensity = +L.fill; this.fill.color = c(L.sky); this.fill.groundColor = c(L.ground);
    this.renderer.toneMappingExposure = +L.exposure;
    this.renderer.toneMapping = Math.abs(+L.exposure - 1) > 0.01 ? THREE.LinearToneMapping : THREE.NoToneMapping;
    return this.light;
  }
  get(id) { const i = this.index[id]; return i === undefined ? 0 : this.values[i]; }
  set(id, v) { const i = this.index[id]; if (i !== undefined) this.values[i] = Math.min(this.max[i], Math.max(this.min[i], v)); }

  async load(url) {
    const loader = new GLTFLoader();
    loader.register((parser) => new VRMLoaderPlugin(parser));
    const gltf = await loader.loadAsync(url);
    const vrm = gltf.userData.vrm;
    if (!vrm) throw new Error('This file has no VRM data (a plain .glb needs a humanoid rig: export it as .vrm)');
    VRMUtils.removeUnnecessaryVertices(gltf.scene);
    VRMUtils.combineSkeletons ? VRMUtils.combineSkeletons(gltf.scene) : VRMUtils.removeUnnecessaryJoints(gltf.scene);
    this.isVRM0 = !(vrm.meta && vrm.meta.metaVersion === '1');
    VRMUtils.rotateVRM0(vrm);                 // VRM 0.x models face the other way
    vrm.scene.traverse((o) => { o.frustumCulled = false; });
    if (this.vrm) { this.scene.remove(this.vrm.scene); VRMUtils.deepDispose(this.vrm.scene); }
    this.vrm = vrm;
    this.scene.add(vrm.scene);
    if (vrm.lookAt) vrm.lookAt.autoUpdate = false;
    const em = vrm.expressionManager;
    this.exprNames = em ? em.expressions.map((e) => e.expressionName) : [];
    this.moodNames = MOODS.filter((m) => this.exprNames.includes(m));
    const B = (n) => vrm.humanoid.getNormalizedBoneNode(n);
    this.bone = {};
    for (const n of ['hips', 'spine', 'chest', 'upperChest', 'neck', 'head', 'leftUpperArm', 'rightUpperArm', 'leftLowerArm', 'rightLowerArm', 'leftHand', 'rightHand', 'leftShoulder', 'rightShoulder']) this.bone[n] = B(n);
    this.fingers = {};
    for (const side of ['left', 'right']) for (const f of FINGERS) this.fingers[side + f] = JOINTS[f].map((j) => B(side + f + j));
    this.hasFingers = Object.values(this.fingers).some((a) => a.some(Boolean));
    this.meta = vrm.meta || {};
    this.evaluate();
    vrm.update(0);
    this.frame('upper');
    return this;
  }
  info() {
    let tris = 0, meshes = 0;
    this.vrm.scene.traverse((o) => { if (o.isMesh) { meshes++; tris += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3; } });
    const name = this.meta.name || this.meta.title || 'VRM model';
    return `${name}: 3D (VRM ${this.meta.metaVersion === '1' ? '1.0' : '0.x'}), ${meshes} meshes, ${Math.round(tris / 1000)}k triangles, ${this.exprNames.length} expressions` + (this.hasFingers ? ', finger bones' : ', no finger bones');
  }

  // parameters -> pose and expressions
  evaluate() {
    const v = this.vrm; if (!v) return;
    const g = (id) => this.get(id);
    // directions below are for VRM 0.x models, which three-vrm turns around to face the camera; that turn reverses
    // the X and Z axes of their bones, so VRM 1.0 models (which face the camera as they are) get those flipped
    const k = this.isVRM0 ? 1 : -1;
    const set = (b, x, y, z) => { if (b) b.rotation.set(x * k, y, z * k); };
    // head and neck share the turn; Live2D AngleX + is the viewer's right, AngleZ + is clockwise on screen
    const ax = g('ParamAngleX') * deg, ay = g('ParamAngleY') * deg, az = g('ParamAngleZ') * deg;
    set(this.bone.neck, ay * 0.4, ax * 0.4, az * 0.4);
    set(this.bone.head, ay * 0.6, ax * 0.6, az * 0.6);
    // body: +-10 units -> +-15 degrees, spread over spine and chest; breathing lifts the chest a little
    const bx = g('ParamBodyAngleX') * 1.5 * deg, by = g('ParamBodyAngleY') * 1.5 * deg, bz = g('ParamBodyAngleZ') * 1.5 * deg;
    const br = (g('ParamBreath') - 0.5) * 1.6 * deg;
    set(this.bone.spine, by * 0.5, bx * 0.5, bz * 0.5);
    set(this.bone.chest || this.bone.upperChest, by * 0.5 - br, bx * 0.5, bz * 0.5);
    // arms hang from the T-pose; ArmA swings the upper arm out (3 degrees a unit), ArmB bends the elbow (4 a unit)
    const la = (ARM_REST - 3 * g('ParamArmLA')) * deg, ra = (ARM_REST - 3 * g('ParamArmRA')) * deg;
    set(this.bone.leftUpperArm, 0, 0, la);
    set(this.bone.rightUpperArm, 0, 0, -ra);
    set(this.bone.leftLowerArm, 0, 12 * deg, -4 * g('ParamArmLB') * deg);
    set(this.bone.rightLowerArm, 0, -12 * deg, 4 * g('ParamArmRB') * deg);
    set(this.bone.leftHand, 0, 0, -8 * deg); set(this.bone.rightHand, 0, 0, 8 * deg);
    // fingers: each joint bends toward the palm (palms face down in the rest T-pose); the thumb folds across it
    if (this.hasFingers) for (const [side, sgn, S] of [['left', 1, 'L'], ['right', -1, 'R']]) for (const f of FINGERS) {
      const c = g('ParamHand' + S + f), bones = this.fingers[side + f];
      bones.forEach((b, j) => {
        if (!b) return;
        const a = CURL[f][j] * c * deg;
        if (f === 'Thumb') set(b, 0, sgn * a * 0.8, sgn * a * 0.35 * (j === 0 ? 1 : 0.4));
        else set(b, 0, 0, sgn * a);
      });
    }
    // face
    const em = v.expressionManager;
    if (em) {
      const ex = (n, w) => { if (this.exprNames.includes(n)) em.setValue(n, Math.min(1, Math.max(0, w))); };
      const mood = (n) => this.moods[n] || 0;
      const happyMood = mood('happy');
      // a happy expression usually closes the eyes on its own, so blinking backs off while it's on
      ex('blinkLeft', (1 - g('ParamEyeLOpen')) * (1 - happyMood));
      ex('blinkRight', (1 - g('ParamEyeROpen')) * (1 - happyMood));
      const open = g('ParamMouthOpenY'), form = g('ParamMouthForm');
      ex('aa', open * (form < 0 ? 1 : 1 - 0.4 * form));
      ex('ih', open * Math.max(0, form) * 0.5);
      ex('ou', open * Math.max(0, -form) * 0.5);
      for (const n of MOODS) ex(n, mood(n));
      if (!happyMood) ex('happy', Math.max(0, form - 0.35) * 0.5);       // a small smile from the mouth tracking
    }
    if (v.lookAt) { v.lookAt.yaw = g('ParamEyeBallX') * 18; v.lookAt.pitch = g('ParamEyeBallY') * 12; }
  }

  frame(which) {
    const v = this.vrm; if (!v) return;
    v.scene.updateMatrixWorld(true);
    const p = (n) => { const b = v.humanoid.getNormalizedBoneNode(n); return b ? b.getWorldPosition(new THREE.Vector3()) : null; };
    const head = p('head'), hips = p('hips') || new THREE.Vector3(0, 0.9, 0), foot = p('leftFoot') || new THREE.Vector3(0, 0.05, 0);
    const top = head.y + (head.y - hips.y) * 0.32;
    if (which === 'full') this.shot = { target: new THREE.Vector3(0, (top + foot.y) / 2, 0), height: (top - foot.y) * 1.12 };
    else if (which === 'head') this.shot = { target: new THREE.Vector3(0, head.y + 0.05, 0), height: 0.42 };
    else this.shot = { target: new THREE.Vector3(0, (top + hips.y) / 2 + 0.08, 0), height: (top - hips.y) * 1.25 };
    this.viewReset = true;
  }

  // view: the 2D app's pan/zoom state ({cx, cy, zoom}); zoom 1 = the framed shot
  render(dt, bg, view) {
    if (!this.vrm) return;
    const c = this.canvas, dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.round(c.clientWidth * dpr), h = Math.round(c.clientHeight * dpr);
    if (c.width !== w || c.height !== h) { this.renderer.setSize(w, h, false); }
    this.vrm.update(dt);                    // spring bones, look-at, expressions
    const z = (view && view.zoom3 ? view.zoom3 : 1) * (view && view.near ? view.near : 1);
    const hgt = this.shot.height / z;
    const dist = hgt / 2 / Math.tan(this.camera.fov * deg / 2);
    this.camera.aspect = w / h;
    if (w < h) this.camera.fov = 24 * h / w > 60 ? 60 : 24; else this.camera.fov = 24;
    const pan = view ? new THREE.Vector3(-(view.px3 || 0) * hgt, (view.py3 || 0) * hgt, 0) : new THREE.Vector3();
    const t = this.shot.target.clone().add(pan);
    this.camera.position.set(t.x, t.y, t.z + dist);
    this.camera.lookAt(t);
    this.camera.updateProjectionMatrix();
    this.renderer.setClearColor(new THREE.Color().setRGB(bg[0], bg[1], bg[2], THREE.SRGBColorSpace), bg[3]);   // same colour as the 2D view
    this.renderer.render(this.scene, this.camera);
  }
  snapshot() { return this.canvas.toDataURL('image/png').split(',')[1]; }
  dispose() { if (this.vrm) { this.scene.remove(this.vrm.scene); VRMUtils.deepDispose(this.vrm.scene); this.vrm = null; } }
}
