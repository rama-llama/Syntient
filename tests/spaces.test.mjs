import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as K from '../assets/js/wb/keys.js';
import * as Y from '../assets/js/wb/spaces.js';
import { restore } from '../assets/js/wb/layout.js';

const MOD = K.mac ? 'metaKey' : 'ctrlKey', key = (k, m = {}) => ({ key: k, code: /^[a-z]$/i.test(k) ? `Key${k.toUpperCase()}` : '', ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...m }), make = (saved = null) => { let kept = saved; return [K.createKeys(() => kept, (v) => { kept = structuredClone(v); }), () => kept]; };
test('shortcuts: every usual one is valid, and none clash', () => {
  const [k] = make(); assert.deepEqual(k.clashes(), []); for (const a of K.KEYS) { assert.ok(a.name && a.group); for (const c of a.usual) { assert.equal(K.refuse(c), '', c); assert.deepEqual(K.cleanKeys({ [a.id]: [c] })[a.id], [c]); } }
  assert.equal(k.find(key('z', { [MOD]: true })), 'undo'); assert.equal(k.find(key('Z', { [MOD]: true, shiftKey: true })), 'redo'); assert.equal(k.find(key('c')), 'shut'); assert.equal(k.find(key('+', { shiftKey: true })), 'in'); assert.equal(k.find(key('Shift', { shiftKey: true })), ''); assert.equal(k.find(key('Delete')), 'remove');
});
test('shortcuts: changing one works, a clash is found and said, and bad ones are refused', () => {
  const [k, kept] = make(); k.set('copy', ['mod+j']); assert.equal(k.find(key('d', { [MOD]: true })), ''); assert.equal(k.find(key('j', { [MOD]: true })), 'copy'); assert.deepEqual(kept(), { copy: ['mod+j'] }); assert.ok(k.changed('copy'));
  k.set('lock', ['c']); assert.deepEqual(k.clashes(), [['c', 'shut', 'lock']]); assert.equal(k.find(key('c')), 'shut'); k.reset('lock'); assert.deepEqual(k.clashes(), []); k.set('copy', ['mod+d']); assert.deepEqual(kept(), {});
  assert.match(K.refuse('left'), /already moves things/); assert.match(K.warn('mod+w'), /browser may keep/); assert.equal(K.warn('mod+j'), ''); assert.deepEqual(K.cleanKeys({ copy: ['<b>', 'mod+d', 5, 'escape', 'mod+d'], other: ['x'], __proto__: ['x'], undo: 'z' }), { copy: ['mod+d'] }); assert.deepEqual(K.cleanKeys(null), {});
});

const known = ['raster', 'tuning', 'gaps', 'compare', 'from-neu'], item = (id, more = {}) => ({ id, view: id.replace(/-\d+$/, ''), x: 0, y: 0, w: 300, h: 200, z: 1, ...more });
const layout = restore({ items: [item('from-neu'), item('raster', { set: { span: 60, unit: 4, style: { title: 'My units', note: 'from sub-01_ses-2.nwb', width: 3 } } }), item('tuning', { from: { spikes: 'raster' }, set: { cond: 'face', tune: {} }, group: 'g1' }), item('gaps', { group: 'g1', locked: true, set: { tune: { refractory: 2 } } })], groups: { g1: 'Look at /home/me/data' }, stack: [], print: 99 }, known);
const good = () => JSON.parse(Y.toFile({ name: 'Mine', kind: 'neurons', layout, settings: { lo: 0.02, group: 'secret/col', density: 10 }, panels: { side: 'right' } }).text);
test('workspaces: a file holds the layout, and nothing from the recording', () => {
  const { text, left } = Y.toFile({ name: 'mouse42', kind: 'neurons', layout, settings: { lo: 0.02, group: 'secret/col', density: 10 }, panels: { side: 'right' } }, ['/data/mouse42.nwb']); for (const word of ['sub-01', 'home', 'secret', 'face', 'mouse42', 'print', '"unit"', '99']) assert.ok(!text.includes(word), word); assert.equal(left, 3);
  const w = Y.fromFile(text, known); assert.deepEqual([w.kind, w.modules, w.cables, w.settings, w.panels.side, w.name], ['neurons', 3, 1, { lo: 0.02, density: 10 }, 'right', 'Workspace']); const by = Object.fromEntries(w.layout.items.map((i) => [i.id, i])); assert.deepEqual(by.raster.set, { span: 60, style: { title: 'My units', width: 3 } }); assert.deepEqual(by.tuning.from, { spikes: 'raster' }); assert.deepEqual([by.gaps.locked, by.gaps.set.tune, by.gaps.group], [true, { refractory: 2 }, 'g1']);
});
test('workspaces: every field of a file is checked, and anything odd refuses the whole file', () => {
  const bad = (change, why) => { const w = good(); change(w); assert.throws(() => Y.fromFile(JSON.stringify(w), known), why, String(change)); }; assert.ok(Y.fromFile(JSON.stringify(good()), known));
  bad((w) => { w.script = 'x'; }, /doesn’t know, “script”/); bad((w) => { w.items[1].onload = 'x'; }, /module 2 has a part/); bad((w) => { w.version = 2; }, /newer version/); bad((w) => { w.for = 'other'; }, /kind of recording/); bad((w) => { w.neurobridge = 'theme'; }, /isn’t a NeuroBridge workspace/);
  bad((w) => { w.items[1].view = 'evil'; }, /doesn’t have/); bad((w) => { w.items[1].x = '5'; }, /place, size or cables/); bad((w) => { w.items[1].w = 1e9; }, /place, size/); bad((w) => { w.items[2].from = { spikes: 'nowhere' }; }, /place, size or cables/); bad((w) => { w.items[2].from = { spikes: '<img>' }; }, /cable/); bad((w) => { w.items[1].set.span = 7; }, /setting of module 2/); bad((w) => { w.items[1].set.unit = 3; }, /particular recording/); bad((w) => { w.items[1].set.code = 'x'; }, /setting of module 2/);
  bad((w) => { w.settings.lo = 'x'; }, /setting makes no sense, “lo”/); bad((w) => { w.settings.url = 'x'; }, /“url”/); bad((w) => { w.panels.side = 'up'; }, /panel makes no sense/); bad((w) => { w.items = 'x'; }, /list of modules/); bad((w) => { w.items = Array(99).fill(w.items[1]); }, /list of modules/); bad((w) => { w.stack = ['a', 5]; }, /order/);
  for (const [t, what] of [['see http://x.y', 'web address'], ['go to evil.com now', 'web address'], ['javascript:alert(1)', 'web address'], ['data:text/html,x', 'web address'], ['<img src=x onerror=y>', 'HTML'], ['a &lt;b', 'HTML'], ['() => fetch', 'code'], ['eval(x)', 'code'], ['${x}', 'code'], ['onclick=go', 'code']]) { bad((w) => { w.name = t; }, new RegExp(`its name holds .*${what}`)); bad((w) => { w.items[1].set.style.note = t; }, new RegExp(`the note of module 2 holds .*${what}`)); bad((w) => { w.groups.g1 = t; }, new RegExp(what)); }
  for (const t of ['', 'x', '[]', '5', 'null', '{"neurobridge":"workspace"}', '{"__proto__":{"a":1}}', ' '.repeat(4e5)]) assert.throws(() => Y.fromFile(t, known)); bad((w) => { Object.defineProperty(w.items[1].set, '__proto__', { value: { a: 1 }, enumerable: true }); }, /setting of module 2/); assert.equal({}.a, undefined);
  for (const t of ['Compare 5 < 10 Hz', 'A > B; then rest', 'Unit 3, layer 2/3', 'p < 0.05']) assert.equal(Y.suspect(t), '', t); for (const t of ['rec.nwb', '~/data/x', 'C:\\data', '/home/me']) assert.ok(Y.private_(t), t); assert.ok(!Y.private_('layer 2/3 and 5'));
});
test('workspaces: saved ones are checked, and names stay different', () => {
  const s = Y.cleanSpaces({ neurons: { now: 'w9', list: [{ id: 'w1', name: 'A', layout: { items: [item('raster', { set: { span: 7 } })] } }, { id: 'w1', name: 'twin' }, { id: 'x' }, 5, { id: 'w2', name: '' }] }, other: { list: [] }, eeg: 'x' }, known); assert.deepEqual(Object.keys(s), ['neurons']); assert.equal(s.neurons.now, 'w1'); assert.deepEqual(s.neurons.list.map((w) => [w.id, w.name]), [['w1', 'A'], ['w2', 'Workspace']]); assert.deepEqual(s.neurons.list[0].layout.items[0].set, {});
  assert.equal(Y.newId(s.neurons), 'w3'); assert.equal(Y.newName(s.neurons, 'A'), 'A 2'); assert.equal(Y.newName(s.neurons, 'New'), 'New'); assert.deepEqual(Y.cleanSpaces(null, known), {}); assert.deepEqual(Y.cleanPanels({ side: 'up', hidden: true }), { side: 'left', lists: 'right', hidden: true, bar: true });
});
test('search: every word has to match, and names come before descriptions', async () => {
  globalThis.matchMedia ??= () => ({ matches: false }); const { find } = await import('../assets/js/wb/commands.js'), all = [{ name: 'Spike raster', group: 'Add a view', about: 'When did every neuron fire?' }, { name: 'Rhythm', group: 'Add a view' }, { name: 'Neuron', group: 'Side panel', top: true }, { name: 'Bars', group: 'Module settings', words: 'rhythm chart' }], n = (t) => find(all, t).map((c) => c.name);
  assert.deepEqual(n('neuron'), ['Neuron', 'Spike raster']); assert.deepEqual(n('rhythm'), ['Rhythm', 'Bars']); assert.deepEqual(n('raster fire'), ['Spike raster']); assert.deepEqual(n('zzz'), []); assert.deepEqual(n(''), ['Neuron']);
});
