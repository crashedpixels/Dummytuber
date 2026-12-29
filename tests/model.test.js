// The bundled model: reading it, posing it, physics, and writing it back out.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const DIR = path.join(__dirname, '..', 'app', 'defaults', 'models', 'CrashDummyVillain');
const model3 = JSON.parse(fs.readFileSync(path.join(DIR, 'CrashDummyVillain.model3.json'), 'utf8'));
const refs = model3.FileReferences;
const buffer = (file) => { const b = fs.readFileSync(path.join(DIR, file)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); };
const engine = import('../app/live2d/model.js');

async function load() {
  const { parseMoc, Model, Physics } = await engine;
  const model = new Model(parseMoc(buffer(refs.Moc)));
  return { model, physics: new Physics(JSON.parse(fs.readFileSync(path.join(DIR, refs.Physics), 'utf8')), model) };
}
const pose = (model, values = {}) => {
  model.values.set(model.def);
  for (const [id, v] of Object.entries(values)) model.set(id, v);
  model.evaluate();
  return model.meshPts.flatMap((m) => [...m]);
};

test('every file the model names is there', () => {
  for (const f of [refs.Moc, refs.Physics, ...refs.Textures, ...(refs.Expressions || []).map((e) => e.File)]) assert.ok(fs.existsSync(path.join(DIR, f)), f);
});

test('a file that is no moc3 is refused', async () => {
  const { parseMoc } = await engine;
  assert.throws(() => parseMoc(new ArrayBuffer(4096)));
});

test('parameters move the model, stay in range, and it comes back to rest', async () => {
  const { model } = await load();
  const rest = pose(model);
  assert.ok(rest.length > 1000 && rest.every(Number.isFinite));
  for (const id of ['ParamAngleX', 'ParamAngleY', 'ParamAngleZ', 'ParamMouthOpenY', 'ParamEyeLOpen', 'ParamArmLA']) {
    const i = model.index[id];
    assert.notEqual(i, undefined, id);
    const far = model.def[i] === model.max[i] ? model.min[i] : model.max[i];
    const moved = pose(model, { [id]: far });
    assert.ok(moved.every(Number.isFinite), id);
    assert.notDeepEqual(moved, rest, `${id} moves something`);
    model.set(id, 1e6); model.evaluate();
    assert.ok(model.meshPts.every((m) => m.every(Number.isFinite)), `${id} far out of range`);
  }
  assert.deepEqual(pose(model), rest);
});

test('physics swings after a turn and settles', async () => {
  const { model, physics } = await load();
  const run = (seconds, x) => { let last; for (let i = 0; i < seconds * 60; i++) { model.values.set(model.def); model.set('ParamAngleX', x); physics.update(1 / 60); last = [...model.values]; } return last; };
  const still = run(5, 0), turning = run(0.2, 30), after = run(20, 0);
  assert.ok(turning.every(Number.isFinite));
  const angle = model.index.ParamAngleX;
  assert.ok(turning.some((v, i) => i !== angle && Math.abs(v - still[i]) > 1e-3), 'something swings along');
  after.forEach((v, i) => assert.ok(Math.abs(v - still[i]) < 0.05, `parameter ${i} settles`));
});

test('the rig editor writes a moc3 that reads back the same', async () => {
  const { SCHEMA, parseMoc } = await engine;
  const { writeMoc3 } = await import('../app/rig_builder/rig_builder.js');
  const moc = parseMoc(buffer(refs.Moc)), out = writeMoc3(moc, SCHEMA);
  const again = parseMoc(out.buffer ? out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength) : out);
  for (const [name] of SCHEMA) assert.deepEqual(again[name], moc[name], name);
});
