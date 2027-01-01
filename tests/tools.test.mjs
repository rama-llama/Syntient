// Scripts for other tools, zip files and SVG pictures.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from '../assets/js/wb/tools.js';
import * as L from '../assets/js/wb/lab.js';
import { zip } from '../assets/js/wb/zip.js';
import { svgContext } from '../assets/js/wb/svg.js';

const base = { reref: true, lo: 0.01, hi: 0.1, kind: 'correlation', density: 10 }, planned = (kind, extra = {}) => L.planOf([{ id: 'input', view: 'input', set: {} }, { id: 'pop', view: 'pop', set: { lab: { kind, n: 7 } }, from: { drive1: 'input', syn1: 'synapse' } }, { id: 'synapse', view: 'synapse', set: { lab: { kind: 'builds' } }, from: { pre: 'pop' } }], (i) => extra.name || i.id).plan;
test('tools: every script says where it was run, and what differs', () => {
  const all = { mne: T.mne({ title: 'A', s: base, fs: 250 }), nilearn: T.nilearn({ title: 'A', s: base, tr: 2, placed: true }), brian2: T.brian2({ title: 'A', plan: planned('lif') }), neuron: T.neuron({ title: 'A', plan: planned('hh') }) }; for (const [k, t] of Object.entries(all)) { assert.match(t, /were run in .*on simulated examples\. Not every mix/); assert.ok(t.includes(T.CHECKED[k].join(' ')), k); assert.match(t, /What will differ from NeuroBridge:\n- /); assert.ok(!/undefined|NaN|\[object/.test(t), k); }
});
test('tools: the script follows the work', () => {
  const plain = T.mne({ title: 'A', s: { ...base, reref: false }, fs: 250 }); for (const t of ['set_eeg_reference', 'raw.filter(', 'notch', 'interpolate', 'ICA', 'Epochs', 'crop']) assert.ok(!plain.includes(t), t);
  const full = T.mne({ title: 'A', s: { ...base, cut: true, eeg_lo: 1, eeg_hi: 40, stretch: [5, 60], ev_win: [-0.5, 1], ev_base: null, ev_reject: 80, mend: { line: true, bad: ['T7'], drop: [3] } }, line: 60, events: ['A “b”', "C'd"], fs: 250 }); for (const t of ['set_eeg_reference("average")', 'raw.filter(1, 40)', 'np.arange(60,', '["T7"]', 'tmin=-0.5, tmax=1, baseline=None', 'dict(eeg=80e-6)', 'tmin=5, tmax=60', 'you have to choose them again']) assert.ok(full.includes(t), t);
  assert.match(T.nilearn({ title: 'A', s: { ...base, kind: 'partial', gsr: true }, tr: 2, placed: false }), /partial correlation[\s\S]*LedoitWolf/); assert.match(T.nilearn({ title: 'A', s: { ...base, lo: 0 }, tr: 2, placed: true }), /high_pass=None/);
  assert.match(T.neuron({ title: 'A', plan: planned('hh') }), /keeps a fixed strength/); assert.match(T.brian2({ title: 'A', plan: planned('hh') }), /defaultclock\.dt = 0\.0(1|25)\*ms/); assert.match(T.nilearn({ title: 'A', s: base, tr: 2, placed: true, events: ['x'] }), /Expect Nilearn to call more regions/); assert.match(T.mne({ title: 'A', s: { ...base, mend: { line: true } }, line: 60.00000000000001, fs: 250 }), /arange\(60, /); assert.equal(T.forNeuron(planned('lif')), false); assert.equal(T.forNeuron(planned('hh')), true);
});
test('tools: names can’t break out of a script', () => { for (const bad of ['a"""\nimport os\nos.system("x")', "it's \\ odd\r\n", '"); evil(']) { const t = T.brian2({ title: bad, plan: planned('izh', { name: bad }) }); assert.equal((t.match(/"""/g) || []).length % 2, 0); assert.ok(!/^\s*(import os|os\.system|evil\()/m.test(t), t.slice(0, 300)); } });
test('zip: a known file', () => { const b = Buffer.concat(zip([['a.txt', 'hello'], ['b.bin', new Uint8Array([1, 2, 3])]], new Date(2026, 0, 2, 3, 4, 6)).map((p) => Buffer.from(p))); assert.equal(b.readUInt32LE(0), 0x04034b50); assert.equal(b.readUInt32LE(14), 0x3610a686); assert.equal(b.readUInt32LE(b.length - 22), 0x06054b50); assert.equal(b.readUInt16LE(b.length - 12), 2); assert.equal(b.length, 30 + 5 + 5 + 30 + 5 + 3 + 46 + 5 + 46 + 5 + 22); });
test('svg: what’s drawn is written down, and words are only words', () => {
  const g = svgContext(100, 50, { font: '', measureText: (t) => ({ width: t.length * 6 }) }); g.fillStyle = '#ff0000'; g.fillRect(10, 20, -5, 4); g.globalAlpha = 0.5; g.strokeStyle = 'rgba(1, 2, 3, 0.5)'; g.beginPath(); g.moveTo(0, 0); g.lineTo(10, 10); g.stroke(); g.font = '600 12px Arial'; g.textAlign = 'right'; g.fillText('<script>&"', 5, 5); g.save(); g.beginPath(); g.rect(0, 0, 5, 5); g.clip(); g.fillRect(0, 0, 1, 1); g.restore(); g.beginPath(); g.arc(5, 5, 2, 0, 7); g.fill(); const t = g.done();
  assert.ok(t.includes('<rect x="5" y="20" width="5" height="4" fill="#ff0000"/>')); assert.ok(t.includes('stroke-opacity="0.25"')); assert.ok(!t.includes('<script>') && t.includes('&#60;script&#62;')); assert.ok(t.includes('font-weight="600"') && t.includes('text-anchor="end"')); assert.equal((t.match(/clip-path=/g) || []).length, 1); assert.ok(t.includes('A2 2 0 1 1')); assert.throws(() => g.createLinearGradient, /doesn’t know/);
});
