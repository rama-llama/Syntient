// The simulation lab: the C version against the slow Python one, networks with known behaviour, and the rules for the canvas.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import * as L from '../assets/js/wb/lab.js';

await L.loadLab(readFileSync(new URL('../assets/js/wb/lab.wasm', import.meta.url)));
const python = readFileSync(new URL('../python/neurobridge/lab.py', import.meta.url), 'utf8');

test('lab: C gives exactly the same spikes and strengths as Python', () => {
  for (const { plan, hash, spikes, weights } of JSON.parse(readFileSync(new URL('./lab-expected.json', import.meta.url)))) {
    const r = L.runAll(plan); assert.deepEqual(r.groups.map((g) => g.step.length), spikes);
    assert.equal(createHash('sha256').update(r.groups.map((g) => [...g.step].map((t, i) => `${t}:${g.who[i]}`).join()).join(';')).digest('hex'), hash); r.weights.forEach((w, k) => assert.ok(Math.abs(w.reduce((a, b) => a + b, 0) - weights[k]) < 1e-3 * Math.max(1, weights[k])));
  }
});
test('lab: the page and Python agree on every usual value', () => {
  const read = (name) => { const a = python.indexOf(`${name} = `), text = python.slice(a, python.indexOf('\n}', a)); return Object.fromEntries([...text.matchAll(/^ {4}"(\w+)": dict\((.*)\),/gm)].map(([, k, v]) => [k, Object.fromEntries([...v.matchAll(/(\w+)=(-?[\d.]+)/g)].map(([, n, x]) => [n, +x]))])); }, mine = (o) => Object.fromEntries(Object.entries(o).map(([k, q]) => [k, Object.fromEntries(Object.entries(q.set).map(([n, x]) => [n, x.value]))]));
  assert.deepEqual(read('CELL'), mine(L.CELL)); assert.deepEqual(read('DRIVE'), mine(L.DRIVE)); for (const k of Object.keys(L.CELL)) assert.deepEqual(Object.keys(read('CELL')[k]), Object.keys(L.CELL[k].set));
  const syn = python.slice(python.indexOf('SYNAPSE = dict('), python.indexOf('_M = ')).replace(/#.*/g, ''); assert.deepEqual([...syn.matchAll(/(\w+)=(-?[\d.]+)/g)].map(([, k, v]) => [k, +v]), Object.entries(L.SYNAPSE).map(([k, q]) => [k, q.value]));
  for (const [v, all] of Object.entries(L.MODULES)) for (const k of Object.keys(all)) for (const [n, q] of Object.entries(L.numbers(v, k))) assert.ok(q.value >= q.lo && q.value <= q.hi && (q.label || n === 'change'), `${k}.${n}`);
});
test('lab: a time step that’s too big is caught, and a small one isn’t', () => {
  for (const m of Object.keys(L.CELL)) { assert.ok(L.stepError(m, {}, 0.1) <= L.WRONG, m); assert.ok(L.stepError(m, {}, 0.025) <= 0.02, m); }
  assert.ok(L.stepError('hh', {}, 1) > 0.5); assert.ok(L.stepError('lif', {}, 1) > L.WRONG); const quick = { C: 20 }; assert.ok(L.stepError('lif', quick, 0.5) > L.stepError('lif', quick, 0.05));
  const plan = { dt: 1, groups: [{ name: 'Squid', model: 'hh', set: {} }], synapses: [], drives: [{ kind: 'noisy', set: { tau: 2 } }] }, said = L.stepNotes(plan); assert.match(said[0], /Squid: .*Use 0\.\d+ ms or less/); assert.match(said[1], /under five time steps/);
});

const item = (id, view, lab, from) => ({ id, view, set: lab ? { lab } : {}, ...(from && { from }) }), name = (i) => i.id;
test('lab: the canvas becomes a plan', () => {
  const items = [item('pop-2', 'pop', { kind: 'izh', n: 20 }, { syn1: 'synapse' }), item('pop', 'pop', { kind: 'lif', n: 80 }, { drive1: 'input', syn1: 'synapse', syn2: 'synapse-2' }), item('input', 'input'), item('synapse', 'synapse', null, { pre: 'pop' }), item('synapse-2', 'synapse', { kind: 'inhibit', set: { weight: 9 } }, { pre: 'pop-2' }), item('raster', 'raster')];
  const { plan, at } = L.planOf(items, name); assert.deepEqual(plan.groups.map((g) => [g.name, g.model, g.n]), [['pop', 'lif', 80], ['pop-2', 'izh', 20]]); assert.deepEqual(at, { pop: 0, 'pop-2': 1 });
  assert.deepEqual(plan.synapses.map((s) => [s.pre, s.post, s.set.weight, s.set.E]), [[0, 0, 1, 0], [1, 0, 9, -80], [0, 1, 1, 0]]); assert.equal(new Set(plan.synapses.map((s) => s.stream)).size, 3);
  assert.deepEqual(L.planOf([...items].reverse(), name).plan, plan);                      // the order on the canvas changes nothing
  assert.deepEqual(L.planOf([...items, item('from-neu', 'from-neu', null, { rec1: 'pop-2' })], name).plan.groups.map((g) => g.record), [false, true]);
  const more = L.planOf([...items, item('cell', 'cell')], name).plan; assert.deepEqual(more.synapses.map((s) => s.stream), plan.synapses.map((s) => s.stream));      // nobody else's luck changes
  assert.deepEqual(L.planOf([item('synapse', 'synapse', null, { pre: 'gone' }), item('pop', 'pop', null, { syn1: 'synapse' })], name).plan.synapses, []);
});
test('lab: too much is refused with a reason, before it starts', () => {
  const plan = (n, p = 0.1, seconds = 10, model = 'lif') => L.planOf([item('pop', 'pop', { kind: model, n }, { syn1: 'synapse' }), item('synapse', 'synapse', { kind: 'excite', set: { p } }, { pre: 'pop' })], name, { seconds }).plan;
  assert.equal(L.tooBig(plan(500)), ''); assert.match(L.tooBig(plan(1000, 1)), /connections/); assert.match(L.tooBig(plan(800, 0.01, 120, 'hh')), /seconds each time/); const two = L.planOf([item('pop', 'pop', { kind: 'lif', n: 900 }), item('pop-2', 'pop', { kind: 'lif', n: 900 })], name).plan; assert.match(L.tooBig(two), /1,800 neurons/);
});
test('lab: settings from storage or a file are checked', () => {
  for (const ok of [{ kind: 'lif' }, { kind: 'hh', n: 5, set: { gNa: 1 } }, { kind: 'learns', set: { up: 0.1 } }, { kind: 'steps', set: { levels: 3 } }]) assert.deepEqual(L.cleanLab(ok), ok);
  for (const bad of [null, [], { kind: 'cat' }, { kind: '__proto__' }, { kind: 'lif', n: 1e6 }, { kind: 'lif', n: 1.5 }, { kind: 'lif', set: { C: 0 } }, { kind: 'lif', set: { nope: 1 } }, { kind: 'lif', set: { C: '200' } }, { kind: 'lif', set: { C: NaN } }, { kind: 'excite', set: { change: 2 } }, { kind: 'steps', set: { levels: 2.5 } }, { kind: 'lif', more: 1 }]) assert.equal(L.cleanLab(bad), null, JSON.stringify(bad));
});

// ------------------------------------------------- the starters do what they say
const ready = (title, patch = {}, seconds = 10) => { const parts = L.STARTERS.find(([t]) => t === title)[1].filter((q) => q.view), id = {}, count = {}, items = parts.map((q) => { const k = (count[q.view] = (count[q.view] || 0) + 1), i = k > 1 ? `${q.view}-${k}` : q.view; if (q.as) id[q.as] = i; return { id: i, view: q.view, from: q.from, set: { ...q.set, lab: { ...q.set.lab, set: { ...q.set.lab.set, ...patch[q.as] } } } }; }); for (const i of items) if (i.from) i.from = Object.fromEntries(Object.entries(i.from).map(([k, f]) => [k, id[f]])); const { plan } = L.planOf(items, (i) => i.id, { seconds }); return { plan, r: L.runAll(plan) }; };
const each = ({ plan, r }, k) => { const by = Array.from({ length: plan.groups[k].n }, () => []); r.groups[k].step.forEach((t, i) => by[r.groups[k].who[i]].push(t * plan.dt)); return by; };
// The strongest rhythm in a group's spikes from 10 to 100 Hz, and how many times stronger it is than chance
const beat = ({ plan, r }, k) => { const n = 1000, best = [0, 0], t = [...r.groups[k].step].map((v) => v * plan.dt); for (let f = 10; f <= 100; f++) { let p = 0; for (let s = 0; s < plan.seconds; s++) { let a = 0, b = 0, c = 0; for (const v of t) if (v >= s * n && v < (s + 1) * n) { a += Math.cos(2 * Math.PI * f * v / n); b += Math.sin(2 * Math.PI * f * v / n); c++; } if (c) p += (a * a + b * b) / c / plan.seconds; } if (p > best[1]) { best[0] = f; best[1] = p; } } return best; };
test('lab: a balanced network fires irregularly, and its neurons mostly on their own', () => {
  const net = ready('Balanced network'), cv = each(net, 0).filter((b) => b.length > 10).map((b) => { const d = b.slice(1).map((v, i) => v - b[i]), m = d.reduce((a, c) => a + c) / d.length; return Math.sqrt(d.reduce((a, c) => a + (c - m) ** 2, 0) / d.length) / m; }), mean = cv.reduce((a, b) => a + b) / cv.length; assert.ok(mean > 0.8 && mean < 1.2, `CV ${mean}`);          // 1 is random, 0 a clock
  // The average link between two neurons, in 10 ms steps. Theory says it's close to nothing, though every pair shares inputs (Renart et al., 2010)
  const link = (n) => { const x = each(n, 0).filter((t) => t.length > 20).slice(0, 80).map((t) => { const c = new Float64Array(n.plan.seconds * 100); for (const v of t) c[Math.floor(v / 10)]++; const m = c.reduce((p, q) => p + q) / c.length, s = Math.sqrt(c.reduce((p, q) => p + (q - m) ** 2, 0)); return c.map((v) => (v - m) / s); }); let sum = 0, k = 0; for (let a = 0; a < x.length; a++) for (let b = 0; b < a; b++) { sum += x[a].reduce((p, v, q) => p + v * x[b][q], 0); k++; } return sum / k; };
  const own = link(net), locked = link(ready('A rhythm made by inhibition')); assert.ok(Math.abs(own) < 0.03, `average link ${own}`); assert.ok(locked > 3 * Math.abs(own), `${locked} in the rhythm, ${own} here`);
  const rate = net.r.groups[0].step.length / 320 / 10; assert.ok(rate > 5 && rate < 40, `rate ${rate}`); const free = ready('Balanced network', { in: { weight: 0 } }); assert.ok(free.r.groups[0].step.length > 4 * net.r.groups[0].step.length, 'without inhibition it runs away');
});
test('lab: the rhythm needs inhibition, and slows as inhibition lasts longer', () => {
  const [f, p] = beat(ready('A rhythm made by inhibition'), 0), [f2, p2] = beat(ready('A rhythm made by inhibition', { in: { tau: 10 } }), 0), [, none] = beat(ready('A rhythm made by inhibition', { in: { weight: 0 } }), 0); assert.ok(f > 35 && f < 50 && p > 100, `${f} Hz, ${p}`); assert.ok(f2 < f - 8 && p2 > 100, `${f2} Hz, ${p2}`); assert.ok(none < 10, `${none}`);
});
test('lab: learning from spike timing sorts connections into weak and strong', () => {
  const { r } = ready('A synapse that learns', {}, 60), w = [...r.weights[0]]; assert.equal(w.length, 60); assert.ok(w.every((v) => v >= 0 && v <= 1)); assert.ok(w.filter((v) => v < 0.2).length >= 10); assert.ok(w.filter((v) => v > 0.8).length >= 10);
});
