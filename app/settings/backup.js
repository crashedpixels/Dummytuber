// Settings and rules as one file. Sign-ins and other connections aren't in it: the page never gets to see those.
export const KEYS = { settings: 'dummytuber', rules: 'dummytuberRules', lighting: 'dummytuberLight', controller: 'dummytuberPadLook', trackers: 'dummytuberTrackers' };

const read = (store, key) => { try { return JSON.parse(store.getItem(key)); } catch (e) { return null; } };
const isObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
// The Python program for the Kinect belongs to this PC, and a file from someone else mustn't choose what runs
const noPrograms = (trackers) => { if (isObject(trackers.kinect)) delete trackers.kinect.python; return trackers; };

export function exportSettings(store) {
  const out = { app: 'DummyTuber', version: 1 };
  for (const [name, key] of Object.entries(KEYS)) { const v = read(store, key); if (v) out[name] = v; }
  if (out.trackers) noPrograms(out.trackers);
  return out;
}

const simple = (v) => v === null || ['string', 'number', 'boolean'].includes(typeof v);
const plain = (o) => isObject(o) && Object.values(o).every(simple);
const isRule = (r) => isObject(r) && typeof r.trig === 'string' && ['name', 'match'].every((k) => r[k] === undefined || typeof r[k] === 'string')
  && Array.isArray(r.actions) && r.actions.every((a) => plain(a) && typeof a.type === 'string') && plain({ ...r, actions: 0 });
const FITS = { settings: plain, lighting: plain, controller: plain, rules: (v) => Array.isArray(v) && v.every(isRule),
  trackers: (v) => isObject(v) && Object.values(v).every(plain) };

// Checks all of it first, so a bad file changes nothing. Whatever the file doesn't have stays as it is.
export function importSettings(store, data) {
  if (!isObject(data) || data.app !== 'DummyTuber') throw new Error("That isn't a DummyTuber settings file");
  const parts = Object.keys(KEYS).filter((name) => data[name] !== undefined);
  if (!parts.length || parts.some((name) => !FITS[name](data[name]))) throw new Error('That settings file is damaged');
  const python = ((read(store, KEYS.trackers) || {}).kinect || {}).python;
  for (const name of parts) {
    const v = structuredClone(data[name]);
    if (name === 'trackers') { noPrograms(v); if (python) v.kinect = { ...v.kinect, python }; }
    store.setItem(KEYS[name], JSON.stringify(v));
  }
}
