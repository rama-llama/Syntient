// Modules people write themselves, and charts: what's saved is checked, answers are checked, and every example works.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as O from '../assets/js/wb/own.js';
import * as K from '../assets/js/wb/cables.js';
import { checked } from '../assets/js/wb/sandbox.js';
import { clean } from '../assets/js/wb/choices.js';
import { fromFile, toFile } from '../assets/js/wb/spaces.js';

const own = (p = {}) => ({ code: 'x = 1', ins: [['spikes', 'spikes']], outs: [['x', 'number']], ...p });
test('own: saved modules are checked', () => {
  for (const ok of [own(), own({ seconds: 30 }), own({ ins: [['a', 'numbers'], ['b', 'numbers'], ['s', 'spikes'], ['t', 'trains']] }), O.BLANK, ...O.EXAMPLES.map((e) => e.own)]) assert.deepEqual(O.cleanOwn(ok), ok);
  for (const bad of [null, [], own({ code: 5 }), own({ code: 'x'.repeat(20001) }), own({ ins: [['1a', 'spikes']] }), own({ ins: [['for', 'spikes']] }), own({ ins: [['np', 'spikes']] }), own({ ins: [['x', 'spikes']] }), own({ ins: [['a', 'files']] }), own({ ins: [['a', '__proto__']] }), own({ outs: [] }), own({ outs: Array.from({ length: 5 }, (_, i) => [`o${i}`, 'number']) }), own({ seconds: 9999 }), own({ more: 1 }), own({ ins: [['a', 'eeg'], ['b', 'eeg']] }), own({ ins: [['a<b', 'spikes']] })]) assert.equal(O.cleanOwn(bad), null, JSON.stringify(bad)?.slice(0, 80));
  assert.ok(!('code' in clean({ code: { code: 1 } }))); assert.equal(O.cleanChart({ form: 'pie' }), null); assert.deepEqual(O.cleanChart({ form: 'bars', x: 'a' }), { form: 'bars', x: 'a' }); assert.equal(O.cleanPicks({ num9: 1 }), null);
});
test('own: approval is for exactly this code, with these inputs', async () => {
  const a = await O.mark(own()); assert.match(a, /^[0-9a-f]{64}$/); assert.equal(await O.mark(own()), a); for (const p of [{ code: 'x = 2' }, { ins: [['spikes', 'trains']] }, { outs: [['x', 'columns']] }]) assert.notEqual(await O.mark(own(p)), a);
});
test('own: inputs and outputs become ports', () => {
  const data = { spikes: true, trials: true, fmri: false, eeg: false }, set = { code: own({ ins: [['my_spikes', 'spikes'], ['a', 'numbers'], ['b', 'numbers']], outs: [['x', 'number'], ['y', 'columns']] }) };
  assert.deepEqual(K.inputs('custom', data, set).map((p) => [p.id, p.kind, p.name, p.need]), [['spikes', 'spikes', 'my spikes', true], ['num1', 'res1', 'a', true], ['num2', 'res1', 'b', true]]); assert.deepEqual(K.outputs('custom', data, set), ['res1', 'res2']); assert.deepEqual(K.outputs('tuning', data), ['spikes', 'type']); assert.deepEqual(K.outputs('tuning', { ...data, numbers: true }), ['spikes', 'type', 'res1']);
  const card = (id, view, from, s = {}) => ({ id, view, from, set: s }), items = [card('custom', 'custom', null, set), card('custom-2', 'custom', { num1: 'custom' }, set), card('chart', 'chart')], w = { items, name: (id) => id, ins: (id) => { const i = items.find((k) => k.id === id); return K.inputs(i.view, { ...data, numbers: true }, i.set); } };
  assert.equal(K.refuse(w, { id: 'custom', kind: 'res2' }, { id: 'chart', port: 'num1' }), ''); assert.match(K.refuse(w, { id: 'custom-2', kind: 'res2' }, { id: 'custom', port: 'num1' }), /round in a circle/);
  const on = K.relink(items[2], 'num1', 'custom', 2); assert.deepEqual(on.set.picks, { num1: 2 }); assert.equal(K.flowKind('num1', 'custom', on.set), 'res2'); assert.equal(K.relink(on, 'num1', null).set.picks, undefined); assert.deepEqual(K.untangle([card('raster', 'raster', { num1: 'custom' }), items[0]])[0].from, undefined);
});
test('own: what comes back is checked again, piece by piece', () => {
  const outs = [['x', 'columns']], col = (n, p) => ({ name: 'x', kind: 'columns', columns: [{ name: 'a', numbers: new Float64Array(n) }, ...(p ? [p] : [])] }); assert.ok(checked({ out: [col(3)] }, outs)); assert.ok(checked({ out: [col(3, { name: 'b', words: ['a', 'b', 'c'] })] }, outs));
  for (const bad of [null, {}, { out: [] }, { out: [col(3), col(3)] }, { out: [{ ...col(3), name: 'y' }] }, { out: [{ ...col(3), kind: 'number' }] }, { out: [col(3, { name: 'b', numbers: new Float64Array(2) })] }, { out: [col(3, { name: 'b', words: ['a', 'b', {}] })] }, { out: [col(3, { name: 'b', words: ['a', 'b', 'c'.repeat(500)] })] }, { out: [{ name: 'x', kind: 'columns', columns: [{ name: 'a', numbers: [1, 2] }] }] }, { out: [col(300000)] }]) assert.equal(checked(bad, outs), null);
  assert.equal(checked({ out: [{ name: 'x', kind: 'grid', rows: 2, cols: 2, numbers: new Float64Array(5) }] }, [['x', 'grid']]), null); assert.equal(checked({ out: [{ name: 'x', kind: 'number', number: '1' }] }, [['x', 'number']]), null);
});
test('own: a workspace carries the code, but not the name of an open file', () => {
  const layout = (code) => ({ items: [{ id: 'custom', view: 'custom', x: 0, y: 0, w: 400, h: 400, z: 1, set: { code: own({ code }) } }], groups: {}, stack: [] }), send = (code, names) => toFile({ name: 'A', kind: 'neurons', layout: layout(code), settings: {}, panels: {} }, names);
  const f = send('x = 1  # <b>a</b>', ['mouse_12.nwb']), back = fromFile(f.text, ['custom']); assert.equal(back.code, 1); assert.equal(back.layout.items[0].set.code.code, 'x = 1  # <b>a</b>'); const g = send("open('Mouse_12')", ['/data/mouse_12.nwb']); assert.equal(g.left, 1); assert.ok(!g.text.includes('ouse_12')); assert.equal(fromFile(g.text, ['custom']).code, 0);
});
test('own: six examples, short and with comments', () => { assert.equal(O.EXAMPLES.length, 6); for (const { own: e, name } of O.EXAMPLES) { assert.ok(e.code.split('\n').length <= 24, name); assert.ok((e.code.match(/#/g) || []).length >= 2, name); for (const [n] of [...e.ins, ...e.outs]) assert.ok(e.code.includes(n), `${name}: ${n}`); } });
test('own: every view that offers numbers has some, and the other way round', async () => { const { readFileSync } = await import('node:fs'), t = readFileSync(new URL('../assets/js/wb/numbers.js', import.meta.url), 'utf8'), a = t.indexOf('export const TABLE = {'), body = t.slice(a, t.indexOf('\n};', a)); assert.deepEqual([...body.matchAll(/^  (\w+)(?:\(my\) \{|: \(my\) =>)/gm)].map((m) => m[1]).sort(), [...K.HAS].sort()); });
