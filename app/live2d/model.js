// Reads a Live2D model (.moc3, v1 layout), works out where every point of it goes for the current parameters, and swings
// its hair and clothes. Nothing here draws or touches the page: ../page/draw.js does that.
import { clamp } from '../tracking/accuracy.js';

// ------------------------------------------------------------------ moc3 reader
const COUNT_KEYS = ['parts', 'deformers', 'warpDeformers', 'rotationDeformers', 'artMeshes', 'parameters', 'partKeyforms',
  'warpDeformerKeyforms', 'rotationDeformerKeyforms', 'artMeshKeyforms', 'keyformPositions', 'keyformBindingIndices',
  'keyformBindings', 'parameterBindings', 'keys', 'uvs', 'positionIndices', 'drawableMasks', 'drawOrderGroups', 'drawOrderGroupObjects'];
export const SCHEMA = `parts.rt0 rt parts|parts.ids id parts|parts.keyformBindingSourcesIndices i4 parts|parts.keyformSourcesBeginIndices i4 parts|
parts.keyformSourcesCounts i4 parts|parts.isVisible i4 parts|parts.isEnabled i4 parts|parts.parentPartIndices i4 parts|
deformers.rt0 rt deformers|deformers.ids id deformers|deformers.keyformBindingSourcesIndices i4 deformers|deformers.isVisible i4 deformers|
deformers.isEnabled i4 deformers|deformers.parentPartIndices i4 deformers|deformers.parentDeformerIndices i4 deformers|deformers.types i4 deformers|
deformers.specificSourcesIndices i4 deformers|warpDeformers.keyformBindingSourcesIndices i4 warpDeformers|warpDeformers.keyformSourcesBeginIndices i4 warpDeformers|
warpDeformers.keyformSourcesCounts i4 warpDeformers|warpDeformers.vertexCounts i4 warpDeformers|warpDeformers.rows u4 warpDeformers|warpDeformers.columns u4 warpDeformers|
rotationDeformers.keyformBindingSourcesIndices i4 rotationDeformers|rotationDeformers.keyformSourcesBeginIndices i4 rotationDeformers|
rotationDeformers.keyformSourcesCounts i4 rotationDeformers|rotationDeformers.baseAngles f4 rotationDeformers|artMeshes.rt0 rt artMeshes|artMeshes.rt1 rt artMeshes|
artMeshes.rt2 rt artMeshes|artMeshes.rt3 rt artMeshes|artMeshes.ids id artMeshes|artMeshes.keyformBindingSourcesIndices i4 artMeshes|
artMeshes.keyformSourcesBeginIndices i4 artMeshes|artMeshes.keyformSourcesCounts i4 artMeshes|artMeshes.isVisible i4 artMeshes|artMeshes.isEnabled i4 artMeshes|
artMeshes.parentPartIndices i4 artMeshes|artMeshes.parentDeformerIndices i4 artMeshes|artMeshes.textureNos u4 artMeshes|artMeshes.drawableFlags u1 artMeshes|
artMeshes.vertexCounts i4 artMeshes|artMeshes.uvSourcesBeginIndices i4 artMeshes|artMeshes.positionIndexSourcesBeginIndices i4 artMeshes|
artMeshes.positionIndexSourcesCounts i4 artMeshes|artMeshes.drawableMaskSourcesBeginIndices i4 artMeshes|artMeshes.drawableMaskSourcesCounts i4 artMeshes|
parameters.rt0 rt parameters|parameters.ids id parameters|parameters.maxValues f4 parameters|parameters.minValues f4 parameters|parameters.defaultValues f4 parameters|
parameters.isRepeat i4 parameters|parameters.decimalPlaces u4 parameters|parameters.parameterBindingSourcesBeginIndices i4 parameters|
parameters.parameterBindingSourcesCounts i4 parameters|partKeyforms.drawOrders f4 partKeyforms|warpDeformerKeyforms.opacities f4 warpDeformerKeyforms|
warpDeformerKeyforms.keyformPositionSourcesBeginIndices i4 warpDeformerKeyforms|rotationDeformerKeyforms.opacities f4 rotationDeformerKeyforms|
rotationDeformerKeyforms.angles f4 rotationDeformerKeyforms|rotationDeformerKeyforms.originX f4 rotationDeformerKeyforms|rotationDeformerKeyforms.originY f4 rotationDeformerKeyforms|
rotationDeformerKeyforms.scales f4 rotationDeformerKeyforms|rotationDeformerKeyforms.isReflectX i4 rotationDeformerKeyforms|rotationDeformerKeyforms.isReflectY i4 rotationDeformerKeyforms|
artMeshKeyforms.opacities f4 artMeshKeyforms|artMeshKeyforms.drawOrders f4 artMeshKeyforms|artMeshKeyforms.keyformPositionSourcesBeginIndices i4 artMeshKeyforms|
keyformPositions.xys f4 keyformPositions|keyformBindingIndices.indices i4 keyformBindingIndices|keyformBindings.parameterBindingIndexSourcesBeginIndices i4 keyformBindings|
keyformBindings.parameterBindingIndexSourcesCounts i4 keyformBindings|parameterBindings.keysSourcesBeginIndices i4 parameterBindings|
parameterBindings.keysSourcesCounts i4 parameterBindings|keys.values f4 keys|uvs.xys f4 uvs|positionIndices.indices u2 positionIndices|
drawableMasks.artMeshSourcesIndices i4 drawableMasks|drawOrderGroups.objectSourcesBeginIndices i4 drawOrderGroups|drawOrderGroups.objectSourcesCounts i4 drawOrderGroups|
drawOrderGroups.objectSourcesTotalCounts i4 drawOrderGroups|drawOrderGroups.maximumDrawOrders u4 drawOrderGroups|drawOrderGroups.minimumDrawOrders u4 drawOrderGroups|
drawOrderGroupObjects.types u4 drawOrderGroupObjects|drawOrderGroupObjects.indices i4 drawOrderGroupObjects|drawOrderGroupObjects.selfIndices i4 drawOrderGroupObjects`
  .split('|').map((s) => s.trim().split(' '));

export function parseMoc(buf) {
  const dv = new DataView(buf);
  const magic = String.fromCharCode(dv.getUint8(0), dv.getUint8(1), dv.getUint8(2), dv.getUint8(3));
  if (magic !== 'MOC3') throw new Error('Not a .moc3 file');
  const offs = new Uint32Array(buf.slice(0x40, 0x40 + 480 * 4));
  const counts = {};
  COUNT_KEYS.forEach((k, i) => { counts[k] = dv.getUint32(offs[0] + 4 * i, true); });
  const c = offs[1];
  const m = { version: dv.getUint8(4), counts,
    canvas: { ppu: dv.getFloat32(c, true), originX: dv.getFloat32(c + 4, true), originY: dv.getFloat32(c + 8, true),
              width: dv.getFloat32(c + 12, true), height: dv.getFloat32(c + 16, true) } };
  if (m.version > 1) console.warn('moc3 version', m.version, '- only the v1 layout is read; newer sections are ignored');
  const dec = new TextDecoder();
  SCHEMA.forEach(([name, dt, ck], i) => {
    const n = counts[ck], o = offs[2 + i];
    if (dt === 'rt') return;
    if (dt === 'id') {
      const arr = [];
      for (let k = 0; k < n; k++) {
        const b = new Uint8Array(buf, o + 64 * k, 64); let e = b.indexOf(0); if (e < 0) e = 64;
        arr.push(dec.decode(b.subarray(0, e)));
      }
      m[name] = arr; return;
    }
    const T = { i4: Int32Array, u4: Uint32Array, f4: Float32Array, u2: Uint16Array, u1: Uint8Array }[dt];
    m[name] = new T(buf.slice(o, o + n * T.BYTES_PER_ELEMENT));
  });
  return m;
}

// ------------------------------------------------------------------ model evaluator
export class Model {
  constructor(moc) {
    const m = this.m = moc;
    this.nParams = m.counts.parameters;
    this.ids = m['parameters.ids'];
    this.index = Object.fromEntries(this.ids.map((id, i) => [id, i]));
    this.min = m['parameters.minValues']; this.max = m['parameters.maxValues']; this.def = m['parameters.defaultValues'];
    this.values = Float32Array.from(this.def);
    this.pbParam = new Int32Array(m.counts.parameterBindings);
    for (let i = 0; i < this.nParams; i++) {
      const b = m['parameters.parameterBindingSourcesBeginIndices'][i], c = m['parameters.parameterBindingSourcesCounts'][i];
      for (let k = b; k < b + c; k++) this.pbParam[k] = i;
    }
    this.nDef = m.counts.deformers;
    this.nMesh = m.counts.artMeshes;
    this.meshPts = []; for (let a = 0; a < this.nMesh; a++) this.meshPts.push(new Float32Array(2 * m['artMeshes.vertexCounts'][a]));
    this.meshOpacity = new Float32Array(this.nMesh); this.meshOrder = new Float32Array(this.nMesh);
    this.rank = new Int32Array(this.nMesh).map((_, i) => i);
    const dgo = m['drawOrderGroupObjects.indices'], dgt = m['drawOrderGroupObjects.types'];
    let r = 0; for (let k = 0; k < dgo.length; k++) if (dgt[k] === 0) this.rank[dgo[k]] = r++;
  }
  get(id) { const i = this.index[id]; return i === undefined ? 0 : this.values[i]; }
  set(id, v) { const i = this.index[id]; if (i !== undefined) this.values[i] = clamp(v, this.min[i], this.max[i]); }

  weights(kb) {
    if (this._wcache.has(kb)) return this._wcache.get(kb);
    const m = this.m;
    const b = m['keyformBindings.parameterBindingIndexSourcesBeginIndices'][kb];
    const c = m['keyformBindings.parameterBindingIndexSourcesCounts'][kb];
    let res = [[0, 1]], stride = 1;
    for (let q = 0; q < c; q++) {
      const pb = m['keyformBindingIndices.indices'][b + q];
      const kb0 = m['parameterBindings.keysSourcesBeginIndices'][pb], kc = m['parameterBindings.keysSourcesCounts'][pb];
      const keys = m['keys.values'].subarray(kb0, kb0 + kc);
      const v = this.values[this.pbParam[pb]];
      let segs;
      if (kc === 1 || v <= keys[0]) segs = [[0, 1]];
      else if (v >= keys[kc - 1]) segs = [[kc - 1, 1]];
      else {
        let j = 0; while (j < kc - 2 && v >= keys[j + 1]) j++;
        const t = (v - keys[j]) / (keys[j + 1] - keys[j]);
        segs = [[j, 1 - t], [j + 1, t]];
      }
      const nr = [];
      for (const [o, w] of res) for (const [j, wj] of segs) if (w * wj > 0) nr.push([o + j * stride, w * wj]);
      res = nr; stride *= kc;
    }
    this._wcache.set(kb, res);
    return res;
  }
  blendScalar(kb, begin, arr) { let s = 0; for (const [o, w] of this.weights(kb)) s += arr[begin + o] * w; return s; }
  blendPos(kb, begin, starts, n2, out) {
    const kp = this.m['keyformPositions.xys'];
    out.fill(0);
    for (const [o, w] of this.weights(kb)) {
      const s = starts[begin + o];
      for (let k = 0; k < n2; k++) out[k] += kp[s + k] * w;
    }
    return out;
  }

  evaluate() {
    const m = this.m;
    this._wcache = new Map();
    this.dstate = new Array(this.nDef).fill(null);
    this.dopac = new Float32Array(this.nDef);
    for (let i = 0; i < this.nDef; i++) this.evalDef(i);
    for (let a = 0; a < this.nMesh; a++) {
      const kb = m['artMeshes.keyformBindingSourcesIndices'][a], beg = m['artMeshes.keyformSourcesBeginIndices'][a];
      const pts = this.blendPos(kb, beg, m['artMeshKeyforms.keyformPositionSourcesBeginIndices'], this.meshPts[a].length, this.meshPts[a]);
      let op = this.blendScalar(kb, beg, m['artMeshKeyforms.opacities']);
      this.meshOrder[a] = this.blendScalar(kb, beg, m['artMeshKeyforms.drawOrders']);
      const pd = m['artMeshes.parentDeformerIndices'][a];
      if (pd >= 0) { this.transform(pd, pts); op *= this.dopac[pd]; }
      this.meshOpacity[a] = op;
    }
  }
  evalDef(i) {
    if (this.dstate[i]) return;
    const m = this.m, p = m['deformers.parentDeformerIndices'][i];
    if (p >= 0) this.evalDef(p);
    const kb = m['deformers.keyformBindingSourcesIndices'][i], s = m['deformers.specificSourcesIndices'][i];
    let op;
    if (m['deformers.types'][i] === 0) {
      const beg = m['warpDeformers.keyformSourcesBeginIndices'][s], n = m['warpDeformers.vertexCounts'][s];
      const grid = this.blendPos(kb, beg, m['warpDeformerKeyforms.keyformPositionSourcesBeginIndices'], 2 * n, new Float32Array(2 * n));
      op = this.blendScalar(kb, beg, m['warpDeformerKeyforms.opacities']);
      if (p >= 0) this.transform(p, grid);
      this.dstate[i] = { warp: true, grid, rows: m['warpDeformers.rows'][s], cols: m['warpDeformers.columns'][s] };
    } else {
      const beg = m['rotationDeformers.keyformSourcesBeginIndices'][s];
      const K = (n) => this.blendScalar(kb, beg, m['rotationDeformerKeyforms.' + n]);
      let ang = K('angles') + m['rotationDeformers.baseAngles'][s];
      const o = new Float32Array([K('originX'), K('originY')]);
      const sc = K('scales'); op = K('opacities');
      const underWarp = p >= 0 && this.dstate[p].warp;
      if (underWarp) {
        const o0 = Float32Array.from(o), o1 = new Float32Array([o[0], o[1] - 0.01]);
        this.transform(p, o0); this.transform(p, o1);
        ang += Math.atan2(o1[0] - o0[0], -(o1[1] - o0[1])) * 180 / Math.PI;
        o[0] = o0[0]; o[1] = o0[1];
      }
      this.dstate[i] = { warp: false, o, ang, sc, rx: m['rotationDeformerKeyforms.isReflectX'][beg], ry: m['rotationDeformerKeyforms.isReflectY'][beg], underWarp };
    }
    this.dopac[i] = op * (p >= 0 ? this.dopac[p] : 1);
  }
  // in place: deformer i's child space -> root space
  transform(i, pts) {
    const st = this.dstate[i];
    if (st.warp) {
      const { grid: g, rows, cols } = st, W = cols + 1;
      for (let k = 0; k < pts.length; k += 2) {
        const u = pts[k] * cols, v = pts[k + 1] * rows;
        const ci = clamp(Math.floor(u), 0, cols - 1), ri = clamp(Math.floor(v), 0, rows - 1);
        const fu = u - ci, fv = v - ri;
        const i00 = 2 * (ri * W + ci), i01 = i00 + 2, i10 = i00 + 2 * W, i11 = i10 + 2;
        const a = (1 - fu) * (1 - fv), b = fu * (1 - fv), c = (1 - fu) * fv, d = fu * fv;
        pts[k] = g[i00] * a + g[i01] * b + g[i10] * c + g[i11] * d;
        pts[k + 1] = g[i00 + 1] * a + g[i01 + 1] * b + g[i10 + 1] * c + g[i11 + 1] * d;
      }
      return pts;
    }
    const r = st.ang * Math.PI / 180, cs = Math.cos(r), sn = Math.sin(r);
    for (let k = 0; k < pts.length; k += 2) {
      let x = pts[k] * st.sc, y = pts[k + 1] * st.sc;
      if (st.rx) x = -x; if (st.ry) y = -y;
      pts[k] = x * cs - y * sn + st.o[0];
      pts[k + 1] = x * sn + y * cs + st.o[1];
    }
    const p = this.m['deformers.parentDeformerIndices'][i];
    if (p >= 0 && !st.underWarp) this.transform(p, pts);
    return pts;
  }
}

// ------------------------------------------------------------------ physics (Cubism-style pendulums)
export class Physics {
  constructor(json, model) {
    this.model = model;
    this.settings = (json.PhysicsSettings || []).map((s) => {
      const parts = s.Vertices.map((v, i) => ({
        mobility: v.Mobility, delay: v.Delay, acc: v.Acceleration, radius: v.Radius,
        pos: [0, 0], last: [0, 0], vel: [0, 0], lastGravity: [0, 1] }));
      for (let i = 1; i < parts.length; i++) { parts[i].pos = [0, parts[i - 1].pos[1] + parts[i].radius]; parts[i].last = [...parts[i].pos]; }
      return { s, parts, norm: s.Normalization };
    });
  }
  static normalize(value, pmin, pmax, nmin, nmax, ndef, inverted) {
    const maxV = Math.max(pmax, pmin), minV = Math.min(pmax, pmin);
    value = clamp(value, minV, maxV);
    const minN = Math.min(nmin, nmax), maxN = Math.max(nmin, nmax), midN = ndef;
    const midV = minV + (maxV - minV) / 2, pv = value - midV;
    let r = midN;
    if (pv > 0) { const pl = maxV - midV; if (pl) r = pv * ((maxN - midN) / pl) + midN; }
    else if (pv < 0) { const pl = minV - midV; if (pl) r = pv * ((minN - midN) / pl) + midN; }
    return inverted ? r : -r;
  }
  static dirToRad(from, to) {
    let q = Math.atan2(to[1], to[0]) - Math.atan2(from[1], from[0]);
    while (q < -Math.PI) q += 2 * Math.PI; while (q > Math.PI) q -= 2 * Math.PI;
    return q;
  }
  update(dt) {
    const M = this.model;
    dt = Math.min(dt, 1 / 20);
    for (const st of this.settings) {
      const { s, parts, norm } = st;
      let tx = 0, ty = 0, ang = 0;
      for (const inp of s.Input) {
        const i = M.index[inp.Source.Id]; if (i === undefined) continue;
        const w = inp.Weight / 100;
        const v = M.values[i];
        if (inp.Type === 'Angle') ang += Physics.normalize(v, M.min[i], M.max[i], norm.Angle.Minimum, norm.Angle.Maximum, norm.Angle.Default, inp.Reflect) * w;
        else if (inp.Type === 'X') tx += Physics.normalize(v, M.min[i], M.max[i], norm.Position.Minimum, norm.Position.Maximum, norm.Position.Default, inp.Reflect) * w;
        else ty += Physics.normalize(v, M.min[i], M.max[i], norm.Position.Minimum, norm.Position.Maximum, norm.Position.Default, inp.Reflect) * w;
      }
      const ra = -ang * Math.PI / 180;
      tx = tx * Math.cos(ra) - ty * Math.sin(ra);
      ty = tx * Math.sin(ra) + ty * Math.cos(ra);
      // particles
      parts[0].pos = [tx, ty];
      const tr = ang * Math.PI / 180;
      let g = [Math.sin(tr), Math.cos(tr)]; const gl = Math.hypot(g[0], g[1]); g = [g[0] / gl, g[1] / gl];
      const threshold = 0.001 * norm.Position.Maximum;
      for (let i = 1; i < parts.length; i++) {
        const P = parts[i], Q = parts[i - 1];
        const force = [g[0] * P.acc, g[1] * P.acc];
        P.last = [...P.pos];
        const delay = P.delay * dt * 30;
        let dx = P.pos[0] - Q.pos[0], dy = P.pos[1] - Q.pos[1];
        const rad = Physics.dirToRad(P.lastGravity, g) / 5;
        const c = Math.cos(rad), sn = Math.sin(rad);
        [dx, dy] = [c * dx - sn * dy, sn * dx + c * dy];
        P.pos = [Q.pos[0] + dx + P.vel[0] * delay + force[0] * delay * delay,
                 Q.pos[1] + dy + P.vel[1] * delay + force[1] * delay * delay];
        let nx = P.pos[0] - Q.pos[0], ny = P.pos[1] - Q.pos[1]; const nl = Math.hypot(nx, ny) || 1;
        P.pos = [Q.pos[0] + nx / nl * P.radius, Q.pos[1] + ny / nl * P.radius];
        if (Math.abs(P.pos[0]) < threshold) P.pos[0] = 0;
        if (delay !== 0) P.vel = [(P.pos[0] - P.last[0]) / delay * P.mobility, (P.pos[1] - P.last[1]) / delay * P.mobility];
        P.lastGravity = g;
      }
      // outputs
      for (const out of s.Output) {
        const vi = out.VertexIndex; if (vi < 1 || vi >= parts.length) continue;
        const i = M.index[out.Destination.Id]; if (i === undefined) continue;
        const t = [parts[vi].pos[0] - parts[vi - 1].pos[0], parts[vi].pos[1] - parts[vi - 1].pos[1]];
        let val;
        if (out.Type === 'Angle') {
          const pg = vi >= 2 ? [parts[vi - 1].pos[0] - parts[vi - 2].pos[0], parts[vi - 1].pos[1] - parts[vi - 2].pos[1]] : [0, 1];
          val = Physics.dirToRad(pg, t); if (out.Reflect) val = -val;
        } else { val = out.Type === 'X' ? t[0] : t[1]; if (out.Reflect) val = -val; }
        val = clamp(val * out.Scale, M.min[i], M.max[i]);
        const w = out.Weight / 100;
        M.values[i] = w >= 1 ? val : M.values[i] * (1 - w) + val * w;
      }
    }
  }
}
