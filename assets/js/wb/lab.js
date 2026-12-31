// The simulation lab's rules: what each part can be told, turning the modules on the canvas into a plan, and running one.
// Pure: nothing here touches the page. The sums are in wasm/lab.c. python/neurobridge/lab.py does the same ones slowly, and
// gives exactly the same spikes. Units: ms, mV, pA, nS, pF.
const p = (value, label, unit, lo, hi, about = '') => ({ value, label, unit, lo, hi, about });
// The order of these numbers is how they reach C, and the values are Python's (tests check both)
export const CELL = {
  lif: { name: 'Leaky integrate-and-fire', about: 'Input adds up and leaks away. At the threshold it fires and starts again. The simplest useful neuron.', set: {
    C: p(200, 'Capacitance', 'pF', 1, 5000, 'How much charge it takes to move the voltage.'), gL: p(10, 'Leak', 'nS', 0.1, 1000, 'How quickly input leaks away. Capacitance divided by leak is its memory, in ms.'), EL: p(-70, 'Rests at', 'mV', -120, 0), VT: p(-50, 'Threshold', 'mV', -100, 50), Vr: p(-60, 'After a spike', 'mV', -120, 0), ref: p(2, 'Rest after a spike', 'ms', 0, 100, 'It can’t fire again for this long.') } },
  adex: { name: 'Adaptive exponential', about: 'Like the leaky one, but its spikes start sharply and it tires as it fires. Fits many real neurons well (Brette & Gerstner, 2005).', set: {
    C: p(281, 'Capacitance', 'pF', 1, 5000), gL: p(30, 'Leak', 'nS', 0.1, 1000), EL: p(-70.6, 'Rests at', 'mV', -120, 0), VT: p(-50.4, 'Threshold', 'mV', -100, 50), Vr: p(-70.6, 'After a spike', 'mV', -120, 0), ref: p(0, 'Rest after a spike', 'ms', 0, 100), DT: p(2, 'How gradually a spike starts', 'mV', 0.1, 20), a: p(4, 'Tiring from voltage', 'nS', -100, 200), b: p(80.5, 'Tiring from each spike', 'pA', 0, 2000), tw: p(144, 'How long tiring lasts', 'ms', 1, 5000), top: p(20, 'Top of a spike', 'mV', -40, 60) } },
  izh: { name: 'Izhikevich', about: 'Two short equations that can copy many kinds of firing. These values give a regular cortical neuron (Izhikevich, 2007).', set: {
    C: p(100, 'Capacitance', 'pF', 1, 5000), k: p(0.7, 'Sharpness', 'nS/mV', 0.01, 20), vr: p(-60, 'Rests at', 'mV', -120, 0), vt: p(-40, 'Threshold', 'mV', -100, 50), Vr: p(-50, 'After a spike', 'mV', -120, 0), ref: p(0, 'Rest after a spike', 'ms', 0, 100), a: p(0.03, 'How fast it recovers', '1/ms', 0.0001, 1), b: p(-2, 'Recovery from voltage', 'nS', -100, 100), d: p(100, 'Tiring from each spike', 'pA', -500, 2000), top: p(35, 'Top of a spike', 'mV', -30, 80) } },
  hh: { name: 'Hodgkin-Huxley', about: 'The squid axon’s own sodium and potassium channels (Hodgkin & Huxley, 1952). Its spikes are worked out, not drawn on. Needs a small time step.', set: {
    C: p(200, 'Capacitance', 'pF', 1, 5000), gNa: p(24000, 'Sodium', 'nS', 0, 200000), gK: p(7200, 'Potassium', 'nS', 0, 100000), gL: p(60, 'Leak', 'nS', 0.1, 5000), ENa: p(50, 'Sodium pulls towards', 'mV', -50, 100), EK: p(-77, 'Potassium pulls towards', 'mV', -120, 0), EL: p(-54.4, 'Leak pulls towards', 'mV', -120, 0), ref: p(0, 'Rest after a spike', 'ms', 0, 100) } },
};
export const DRIVE = {
  steady: { name: 'Steady current', about: 'The same current all the time.', set: { mean: p(300, 'Current', 'pA', -10000, 20000) } },
  noisy: { name: 'Noisy current', about: 'A current that wanders around its average, differently for each neuron.', set: { mean: p(200, 'Average', 'pA', -10000, 20000), sd: p(100, 'Size of the wander (SD)', 'pA', 0, 10000), tau: p(5, 'How long it takes to wander', 'ms', 0.1, 1000) } },
  spikes: { name: 'Random spikes', about: 'As if many unseen neurons fired at random onto each neuron.', set: { rate: p(1000, 'Spikes arriving', 'per second', 0, 20000), weight: p(1, 'Strength of each', 'nS', 0, 200), tau: p(5, 'How long each lasts', 'ms', 0.1, 500), E: p(0, 'Pulls towards', 'mV', -120, 60, '0 excites. −80 inhibits.') } },
  steps: { name: 'Steps of several strengths', about: 'Switches on and off again, at a strength picked at random each time. Each step is a trial, so Tuning curve and Response to trials work on it.', set: { base: p(0, 'Between steps', 'pA', -10000, 20000), top: p(400, 'Strongest step', 'pA', -10000, 20000), levels: p(4, 'Number of strengths', '', 1, 12), on: p(200, 'Each lasts', 'ms', 1, 10000), every: p(600, 'One every', 'ms', 10, 20000) } },
  rhythm: { name: 'Rhythm', about: 'A current that goes up and down smoothly, the same for every neuron.', set: { mean: p(250, 'Average', 'pA', -10000, 20000), size: p(100, 'Swing', 'pA', 0, 10000), hz: p(8, 'Speed', 'Hz', 0.1, 200) } },
};
const BASIC = { p: p(0.1, 'Chance of a connection', '', 0, 1, 'For each pair of neurons. 1 connects every neuron to every other.'), weight: p(1, 'Strength', 'nS', 0, 500), delay: p(1.5, 'Delay', 'ms', 0.1, 100), tau: p(5, 'How long each lasts', 'ms', 0.1, 500), E: p(0, 'Pulls towards', 'mV', -120, 60, 'Above the threshold it excites, below it inhibits.') };
const CHANGE = { change: p(0, 'Change', '', 0, 2), U: p(0.5, 'Share used by a spike', '', 0.01, 1), rec: p(200, 'Recovers in', 'ms', 1, 10000), fac: p(0, 'Builds up for', 'ms', 0, 10000, '0 means it doesn’t build up.'), up: p(0.01, 'Stronger, each time', 'of the limit', 0, 1), down: p(0.0105, 'Weaker, each time', 'of the limit', 0, 1), tup: p(20, 'Window for stronger', 'ms', 1, 500), tdown: p(20, 'Window for weaker', 'ms', 1, 500), most: p(2, 'Limit', 'nS', 0.001, 500) };
export const SYNAPSE = { ...BASIC, ...CHANGE };
// The kinds in the menu. Each starts from its own values
export const LINK = {
  excite: { name: 'Excitatory', about: 'A spike on one side pushes the other side towards firing.', from: { E: 0, tau: 5, weight: 1 }, shows: Object.keys(BASIC) },
  inhibit: { name: 'Inhibitory', about: 'A spike on one side holds the other side back.', from: { E: -80, tau: 10, weight: 4 }, shows: Object.keys(BASIC) },
  tires: { name: 'Excitatory, tires', about: 'Each spike uses up some of what’s there, so quick spikes count for less (Tsodyks & Markram).', from: { change: 1, U: 0.5, rec: 300, fac: 0, weight: 2 }, shows: [...Object.keys(BASIC), 'U', 'rec', 'fac'] },
  builds: { name: 'Excitatory, builds up', about: 'Quick spikes count for more, for a while.', from: { change: 1, U: 0.1, rec: 50, fac: 500, weight: 4 }, shows: [...Object.keys(BASIC), 'U', 'rec', 'fac'] },
  learns: { name: 'Excitatory, learns', about: 'A connection grows when its spike arrives just before the other side fires, and shrinks when it arrives just after (spike-timing plasticity).', from: { change: 2, weight: 1 }, shows: [...Object.keys(BASIC), 'up', 'down', 'tup', 'tdown', 'most'] },
};
export const MODULES = { cell: CELL, pop: CELL, input: DRIVE, synapse: LINK }, FIRST = { cell: 'lif', pop: 'lif', input: 'noisy', synapse: 'excite' }, isPart = (view) => Object.hasOwn(MODULES, view);
export const LIMIT = { n: [1, 1000], neurons: 1000, links: 400000, work: 4e9 };          // work: about a nanosecond each
export const RUN = { seconds: { value: 10, all: [2, 5, 10, 20, 40, 60, 120] }, dt: { value: 0.1, all: [0.01, 0.025, 0.05, 0.1, 0.2, 0.5, 1] }, seed: { value: 1, all: [1, 9999] } };

// The rules for one part's numbers, with the values its kind starts from
export function numbers(view, kind) { const k = MODULES[view][kind]; return view === 'synapse' ? Object.fromEntries(Object.entries(SYNAPSE).map(([n, q]) => [n, { ...q, value: k.from[n] ?? q.value }])) : k.set; }
export const shown = (view, kind) => (view === 'synapse' ? LINK[kind].shows : Object.keys(MODULES[view][kind].set));
export const kindOf = (view, lab) => (lab?.kind && Object.hasOwn(MODULES[view], lab.kind) ? lab.kind : FIRST[view]);
export const valueOf = (view, lab, k) => lab?.set?.[k] ?? numbers(view, kindOf(view, lab))[k].value;
export const countOf = (view, lab) => (view === 'pop' ? lab?.n ?? 100 : 1);
// What a part has been told, checked: it comes from storage or from someone's file. null when it makes no sense
export function cleanLab(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || Object.keys(raw).some((k) => !['kind', 'n', 'set'].includes(k))) return null; const view = Object.keys(MODULES).find((v) => Object.hasOwn(MODULES[v], raw.kind)); if (!view) return null;
  const out = { kind: raw.kind }; if (raw.n !== undefined) { if (!Number.isInteger(raw.n) || raw.n < LIMIT.n[0] || raw.n > LIMIT.n[1]) return null; out.n = raw.n; }
  if (raw.set !== undefined) { if (!raw.set || typeof raw.set !== 'object' || Array.isArray(raw.set)) return null; const rules = numbers(view, raw.kind); for (const [k, v] of Object.entries(raw.set)) if (!Object.hasOwn(rules, k) || k === 'change' || !Number.isFinite(v) || v < rules[k].lo || v > rules[k].hi || (k === 'levels' && !Number.isInteger(v))) return null; if (Object.keys(raw.set).length) out.set = { ...raw.set }; }
  return out;
}

// ------------------------------------------------------ the canvas as a plan
export const INS = { cell: ['drive1', 'drive2', 'syn1', 'syn2', 'syn3'], pop: ['drive1', 'drive2', 'syn1', 'syn2', 'syn3'], input: [], synapse: ['pre'] }, RECORDS = ['rec1', 'rec2', 'rec3', 'rec4'];
// Each part's own random numbers, from its name on the canvas, so adding or moving one never changes another's luck
export const streamOf = (t) => { let h = 2166136261; for (let i = 0; i < t.length; i++) h = Math.imul(h ^ t.charCodeAt(i), 16777619); return h >>> 1; };
const order = (a, b) => a.id.localeCompare(b.id, 'en', { numeric: true });
// items: the modules on the canvas. nameOf(item): what it's called. Gives the plan, and which group each module became
export function planOf(items, nameOf, { seconds = RUN.seconds.value, dt = RUN.dt.value, seed = RUN.seed.value } = {}) {
  const at = {}, mine = items.filter((i) => isPart(i.view)).sort(order), find = (id) => mine.find((i) => i.id === id), all = (i) => { const lab = i.set.lab, k = kindOf(i.view, lab), q = numbers(i.view, k); return Object.fromEntries(Object.keys(q).map((n) => [n, lab?.set?.[n] ?? q[n].value])); };
  const cells = mine.filter((i) => ['cell', 'pop'].includes(i.view)), groups = cells.map((i, k) => { at[i.id] = k; return { name: nameOf(i), model: kindOf(i.view, i.set.lab), n: countOf(i.view, i.set.lab), set: all(i), record: true }; }), drives = [], synapses = [], from = [], fed = [];
  const recorder = items.find((i) => i.view === 'from-neu'), wanted = RECORDS.map((r) => recorder?.from?.[r]).filter((f) => f && f !== 'off' && f in at); if (wanted.length) groups.forEach((g, k) => { g.record = wanted.some((f) => at[f] === k); });
  for (const i of cells) for (const port of INS.pop) {
    const u = find(i.from?.[port]); if (!u) continue; const stream = streamOf(`${u.id}>${i.id}.${port}`);
    if (u.view === 'input') { drives.push({ kind: kindOf('input', u.set.lab), to: at[i.id], name: nameOf(u), stream: streamOf(kindOf('input', u.set.lab) === 'steps' ? u.id : `${u.id}>${i.id}.${port}`), set: all(u) }); fed.push(u.id); }
    else if (u.view === 'synapse') { const s = find(u.from?.pre); if (s && s.id in at) { synapses.push({ pre: at[s.id], post: at[i.id], stream, set: all(u) }); from.push(u.id); } }
  }
  return { plan: { seconds, dt, seed, groups, drives, synapses }, at, from, fed };          // from, fed: which module each synapse and input is
}
const COST = { lif: 13, adex: 19, izh: 6, hh: 110 };
// Why a plan can't be run, in plain words, or ''. It's said before anything starts
export function tooBig(plan) {
  const n = plan.groups.reduce((s, g) => s + g.n, 0), links = plan.synapses.reduce((s, q) => s + plan.groups[q.pre].n * plan.groups[q.post].n * q.set.p, 0), steps = plan.seconds * 1000 / plan.dt, work = steps * (plan.groups.reduce((s, g) => s + g.n * COST[g.model], 0) + plan.drives.reduce((s, d) => s + plan.groups[d.to].n * 6, 0) + plan.synapses.reduce((s, q) => s + plan.groups[q.post].n * 3, 0));
  if (n > LIMIT.neurons) return `That’s ${n.toLocaleString('en')} neurons in all. This page stays smooth up to ${LIMIT.neurons.toLocaleString('en')}. Use fewer in a group.`;
  if (links > LIMIT.links) return `That’s about ${Math.round(links).toLocaleString('en')} connections. This page stays smooth up to ${LIMIT.links.toLocaleString('en')}. Lower a synapse’s chance of a connection.`;
  if (work > LIMIT.work * 3) return `This would take about ${Math.round(work / 1e9)} seconds each time you change something. Make the recording shorter, the time step longer or the groups smaller.`;
  return '';
}

// ------------------------------------------------------------- running it
let wasm = null, DEFAULTS = null;
export async function loadLab(source) { const bytes = source || await (await fetch(new URL('./lab.wasm', import.meta.url))).arrayBuffer(); wasm = (await WebAssembly.instantiate(bytes, {})).instance.exports; }
const values = (o) => Float64Array.from(Object.values(o)), put = (a) => { const at = wasm.room(a.length * 8); if (!at) throw new Error('There isn’t enough memory for that many. Use fewer neurons or a shorter recording.'); new Float64Array(wasm.memory.buffer, at, a.length).set(a); return at; };
const full = (rules, set) => Object.fromEntries(Object.entries(rules).map(([k, q]) => [k, set?.[k] ?? q.value])), rounded = (v) => Math.floor(v + 0.5);
// When each step of a "steps" input starts, in ms, and which strength it is. The order is shuffled within each round
export function stepsOf(d, seconds) {
  const { levels, every, on } = d.set, m = Math.max(1, Math.floor(levels)), out = []; for (let k = 0; (k + 1) * every <= seconds * 1000; k++) { const r = Math.floor(k / m), v = Array.from({ length: m }, (_, i) => wasm.random(d.stream, r, i)), o = [...v.keys()].sort((a, b) => v[a] - v[b]); out.push([k * every + 0.5 * (every - on), o[k % m]]); } return out;
}
export const TRACE = 0.5;      // the first neuron's voltage is kept every half millisecond
// Sets a plan up and gives a function that runs some more of it. keep: also the voltages and strengths
export function begin(plan, keep = true) {
  const { dt, seconds, seed } = plan, steps = rounded(seconds * 1000 / dt), models = Object.keys(CELL), kinds = Object.keys(DRIVE), every = keep ? Math.max(1, Math.round(TRACE / dt)) : 0, kept = keep ? Math.ceil(steps / every) : 0, check = (i) => { if (i < 0) throw new Error('There isn’t enough memory for a simulation this big. Make it shorter or smaller.'); };
  wasm.reset(); wasm.begin(dt, seed); const room = plan.groups.map((g) => Math.min(4e6, Math.max(2000, Math.ceil(g.n * seconds * 500))));
  plan.groups.forEach((g, k) => { const q = values(full(CELL[g.model].set, g.set)); check(wasm.group(models.indexOf(g.model), g.n, put(q), q.length, room[k], every, kept)); });
  plan.drives.forEach((d) => { const set = full(DRIVE[d.kind].set, d.set), q = values(set); let now = 0; if (d.kind === 'steps') { const a = new Float64Array(steps).fill(set.base), m = Math.max(1, Math.floor(set.levels)); for (const [t, k] of stepsOf({ ...d, set }, seconds)) a.fill(set.base + (set.top - set.base) * (k + 1) / m, rounded(t / dt), rounded((t + set.on) / dt)); now = put(a); } check(wasm.drive(kinds.indexOf(d.kind), d.to, d.stream, put(q), q.length, now, every, kept)); });
  plan.synapses.forEach((s) => { const q = values(full(SYNAPSE, s.set)); check(wasm.synapse(s.pre, s.post, s.stream, put(q), q.length)); });
  let at = 0; const ints = (k, i) => new Int32Array(wasm.memory.buffer, wasm[k](i), Math.min(wasm.spikes(i), room[i])).slice();
  return { steps, get done() { return at / steps; }, more(n) { n = Math.min(n, steps - at); if (n > 0) at = wasm.run(n); return at < steps; },
    result: () => ({ every: every * dt, groups: plan.groups.map((_, k) => ({ step: ints('steps', k), who: ints('who', k), full: wasm.spikes(k) > room[k], volts: keep ? new Float32Array(wasm.memory.buffer, wasm.volts(k), kept).slice() : null })), given: plan.drives.map((_, k) => (keep ? new Float32Array(wasm.memory.buffer, wasm.given(k), kept).slice() : null)), weights: plan.synapses.map((_, k) => (keep ? Float32Array.from(new Float64Array(wasm.memory.buffer, wasm.weights(k), wasm.links(k))) : null)) }) };
}
export function runAll(plan, keep) { const r = begin(plan, keep); while (r.more(1e6)); return r.result(); }

// Is the time step small enough? Runs one neuron alone with four steady currents, at this step and at one eighth of it, and
// compares how often it fires. Gives the largest difference, as a share, or Infinity when it blows up
const tested = new Map();
export function stepError(model, set, dt) {
  const q = full(CELL[model].set, set), key = JSON.stringify([model, q, dt]); if (tested.has(key)) return tested.get(key);
  // About where it starts to fire: the current that holds the voltage at its threshold
  const start = model === 'izh' ? Math.max(20, q.k * (q.vt - q.vr) ** 2 / 4 + Math.max(0, q.b * (q.vt - q.vr))) : model === 'hh' ? 1400 * q.C / 200 : Math.max(20, q.gL * (q.VT - q.EL)) * (model === 'adex' ? 1 + Math.max(0, q.a) / q.gL : 1), levels = [1.2, 1.6, 2.4, 4], seconds = 1;
  const rates = (step) => { const r = runAll({ dt: step, seconds, seed: 1, groups: levels.map(() => ({ model, n: 1, set: q })), drives: levels.map((k, i) => ({ kind: 'steady', to: i, stream: i, set: { mean: start * k } })), synapses: [] }, true); return r.groups.map((g) => (g.volts.every(Number.isFinite) ? g.step.length : NaN)); };
  const a = rates(dt), b = rates(dt / 8); let worst = 0; for (let i = 0; i < a.length; i++) { if (!Number.isFinite(a[i])) worst = Infinity; else if (b[i] >= 10 || a[i] >= 10) worst = Math.max(worst, Math.max(0, Math.abs(a[i] - b[i]) - 1) / Math.max(b[i], 1)); }        // one spike more or less is only where the second ends
  if (tested.size > 200) tested.clear(); tested.set(key, worst); return worst;
}
export const WRONG = 0.05;       // more than 5% off is too much
// Everything wrong with the time step, in words. Synapses need a few steps to fade in
export function stepNotes(plan) {
  const out = []; for (const g of plan.groups) { const e = stepError(g.model, g.set, plan.dt); if (e > WRONG) { const ok = RUN.dt.all.filter((d) => d < plan.dt).reverse().find((d) => stepError(g.model, g.set, d) <= WRONG); out.push(`${g.name}: ${e === Infinity ? 'the sums blow up' : `it fires ${Math.round(e * 100)}% too often or too rarely`} at this time step.${ok ? ` Use ${ok} ms or less.` : ' None of the steps here is small enough.'}`); } }
  for (const [list, what] of [[plan.synapses, 'A synapse'], [plan.drives.filter((d) => 'tau' in d.set), 'An input']]) for (const s of list) if (s.set.tau < plan.dt * 5) { out.push(`${what} fades in ${s.set.tau} ms, which is under five time steps. Use a smaller step.`); break; }
  return [...new Set(out)];
}

// ------------------------------------------------------------ ready to start
// Sets of modules already connected, for the empty canvas: a name, its modules, and how many seconds to run if not the usual.
// `as` names one so others can plug into it
const S_ = (kind, title, set, n) => ({ lab: { kind, ...(n && { n }), ...(set && { set }) }, ...(title && { style: { title } }) });
export const STARTERS = [
  ['One neuron', [{ view: 'input', as: 'i', set: S_('steady') }, { view: 'cell', from: { drive1: 'i' }, set: S_('adex', null, { C: 100, gL: 10, a: 2, b: 40 }) }, 'gaps']],
  ['Steps and a tuning curve', [{ view: 'input', as: 'i', set: S_('steps') }, { view: 'input', as: 'n', set: S_('noisy', 'Background', { mean: 60, sd: 60 }) }, { view: 'pop', from: { drive1: 'i', drive2: 'n' }, set: S_('lif', null, null, 20) }, 'response', 'tuning']],
  ['Balanced network', [{ view: 'input', as: 'i', set: S_('noisy', null, { mean: 240, sd: 60 }) }, { view: 'pop', as: 'e', from: { drive1: 'i', syn1: 'ex', syn2: 'in' }, set: S_('lif', 'Excitatory', null, 320) }, { view: 'pop', as: 'h', from: { drive1: 'i', syn1: 'ex', syn2: 'in' }, set: S_('lif', 'Inhibitory', null, 80) }, { view: 'synapse', as: 'ex', from: { pre: 'e' }, set: S_('excite', 'Excites', { weight: 0.8 }) }, { view: 'synapse', as: 'in', from: { pre: 'h' }, set: S_('inhibit', 'Inhibits', { weight: 7 }) }, 'raster', 'gaps']],
  // Without the inhibition there is no rhythm, and the longer the inhibition lasts the slower it is (tests check both)
  ['A rhythm made by inhibition', [{ view: 'input', as: 'i', set: S_('noisy', 'Drives the excitatory', { mean: 500, sd: 80 }) }, { view: 'input', as: 'j', set: S_('noisy', 'Drives the inhibitory', { mean: 130, sd: 40 }) }, { view: 'pop', as: 'e', from: { drive1: 'i', syn1: 'in' }, set: S_('lif', 'Excitatory', null, 160) }, { view: 'pop', as: 'h', from: { drive1: 'j', syn1: 'ex' }, set: S_('lif', 'Inhibitory', { C: 100, ref: 6 }, 40) }, { view: 'synapse', as: 'ex', from: { pre: 'e' }, set: S_('excite', 'Excites', { weight: 0.6, p: 0.5, tau: 2 }) }, { view: 'synapse', as: 'in', from: { pre: 'h' }, set: S_('inhibit', 'Inhibits', { weight: 5, p: 0.5, tau: 5 }) }, 'raster', 'rhythm']],
  // Needs time: the connections drift apart until most are weak or strong
  ['A synapse that learns', [{ view: 'input', as: 'i', set: S_('spikes', 'Random spikes', { rate: 1500, weight: 0.6 }) }, { view: 'pop', as: 'a', from: { drive1: 'i' }, set: S_('lif', 'First group', null, 60) }, { view: 'synapse', as: 's', from: { pre: 'a' }, set: S_('learns', null, { p: 1, weight: 0.5, most: 1 }) }, { view: 'cell', from: { syn1: 's' }, set: S_('lif', 'Listener') }, 'raster'], 60],
];
