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
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x6a6a78, 1.6));
    const key = new THREE.DirectionalLight(0xffffff, 2.2); key.position.set(0.8, 1.6, 2.2); this.scene.add(key);
    const rim = new THREE.DirectionalLight(0xffffff, 0.9); rim.position.set(-1.5, 1.2, -1.5); this.scene.add(rim);
    this.clock = 0;
    this.shot = { target: new THREE.Vector3(0, 1.4, 0), height: 1.0 };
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
    return `${name}: 3D (VRM ${this.meta.metaVersion === '1' ? '1.0' : '0.x'}), ${meshes} meshes, ${Math.round(tris / 1000)}k triangles, ${this.exprNames.length} expressions`;
  }

  // parameters -> pose and expressions
  evaluate() {
    const v = this.vrm; if (!v) return;
    const g = (id) => this.get(id);
    const set = (b, x, y, z) => { if (b) b.rotation.set(x, y, z); };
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
    const z = view && view.zoom3 ? view.zoom3 : 1;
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
