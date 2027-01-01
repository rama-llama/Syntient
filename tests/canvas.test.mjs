import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as L from '../assets/js/wb/layout.js';
import * as K from '../assets/js/wb/cables.js';
import { clean, choices, print, result, untie } from '../assets/js/wb/choices.js';
import * as P from '../assets/js/wb/pairs.js';
import { LOOK, cleanStyle, shared } from '../assets/js/wb/styles.js';
import { pairGrid } from '../assets/js/wb/neurons.js';

const c = (id, x, y, w = 300, h = 200, more) => ({ id, view: id.split('-')[0], x, y, w, h, z: 0, set: {}, ...more });
const clash = (l) => l.some((a) => l.some((b) => a !== b && a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + L.tall(b) && b.y < a.y + L.tall(a)));
const at = (l) => Object.fromEntries(l.map((i) => [i.id, [i.x, i.y]]));
let seed = 3; const rnd = (n) => { seed = (seed * 16807) % 2147483647; return seed % n; };

test('canvas: moving a card moves only that card, and a locked one stays', () => {
  const l = L.move([c('a', 0, 0), c('b', 320, 0), c('d', 0, 220, 300, 200, { locked: true })], ['b', 'd'], -320, 40);
  assert.deepEqual(at(l), { a: [0, 0], b: [0, 40], d: [0, 220] });
  assert.deepEqual([L.resize(l, 'a', 10, 1e9)[0].w, L.resize(l, 'a', 10, 1e9)[0].h], [L.MIN_W, 4000]); assert.deepEqual(L.resize(l, 'd', 500, 500)[2], l[2]);
});
test('canvas: new cards and tidying never cover anything', () => {
  for (let k = 0; k < 60; k++) {
    let l = []; const n = 2 + rnd(20);
    for (let q = 0; q < n; q++) { const w = 240 + rnd(20) * 20, h = 160 + rnd(12) * 20, p = L.spot(l, w, h, { x: 0, y: 0, w: 1200 }); l.push(c(`v-${q + 2}`, p.x, p.y, w, h)); assert.ok(p.x >= 0 && p.x + w <= Math.max(1200, w)); }
    assert.ok(!clash(l));
    l = l.map((i, q) => ({ ...i, x: rnd(900), y: rnd(900), ...(q % 5 === 1 && { shut: true }), ...(q < 3 && { group: 'g1' }) })); const was = l, t = L.tidy(l, 1200); assert.equal(t.length, n);
    const free = t.filter((i) => i.group !== 'g1'); assert.ok(!clash(free)); const f = L.frame(t, 'g1'); assert.ok(!f || !clash([...free, { ...f, id: 'frame' }]));
    const [a, b] = [0, 1].map((q) => [t[q].x - was[q].x, t[q].y - was[q].y]); if (n > 2) assert.deepEqual(a, b);      // a group keeps its shape
  }
  assert.deepEqual(L.spot([], 300, 200, { x: 0, y: 0, w: 1200 }), { x: 0, y: 0 });
  const locked = L.tidy([c('a', 505, 77, 300, 200, { locked: true }), c('b', 900, 900)], 1200); assert.deepEqual(at(locked).a, [505, 77]); assert.ok(!clash(locked));
});
test('canvas: line up, space out and match sizes', () => {
  const l = [c('a', 0, 0, 300, 200), c('b', 500, 90, 240, 160), c('d', 1000, 400, 400, 300)], ids = ['a', 'b', 'd'];
  assert.deepEqual(L.align(l, ids, 'left').map((i) => i.x), [0, 0, 0]); assert.deepEqual(L.align(l, ids, 'right').map((i) => i.x + i.w), [1400, 1400, 1400]); assert.deepEqual(L.align(l, ids, 'bottom').map((i) => i.y + i.h), [700, 700, 700]);
  const s = L.spread(l, ids, 'x'); assert.equal(s[1].x - 300, s[2].x - (s[1].x + 240)); assert.deepEqual([s[0].x, s[2].x], [0, 1000]);
  assert.deepEqual(L.same(l, ids).map((i) => [i.w, i.h]), Array(3).fill([300, 200]));
  assert.ok(!clash(L.spread([c('a', 0, 0), c('b', 10, 0), c('d', 20, 0)], ids, 'x')));
});
test('canvas: an old layout opens in the same arrangement, and nothing overlaps', () => {
  const old = [{ id: 'raster', x: 0, y: 0, w: 8, h: 4 }, { id: 'cells', x: 8, y: 0, w: 4, h: 4 }, { id: 'tuning', x: 0, y: 4, w: 4, h: 3 }, { id: 'gaps', x: 4, y: 4, w: 4, h: 3 }], known = ['raster', 'cells', 'tuning', 'gaps'];
  for (const [col, row] of [[98, 112], [85, 98], [127.3, 131.7]]) {
    const l = L.fromGrid(old, known, col, row), p = Object.fromEntries(l.map((i) => [i.id, i])); assert.deepEqual(l.map((i) => i.id), known); assert.ok(!clash(l));
    assert.ok(p.cells.x > p.raster.x + p.raster.w && p.cells.y === p.raster.y && p.tuning.y > p.raster.y + p.raster.h && p.gaps.y === p.tuning.y && p.raster.w > 1.8 * p.cells.w);
    assert.ok(Math.abs(p.raster.w - 8 * col) < 40 && Math.abs(p.raster.h - 4 * row) < 40); assert.deepEqual(L.restore({ items: l }, known).items, l);      // and saves in the new form unchanged
  }
  assert.deepEqual(L.fromGrid('junk', known, 98, 112), []); assert.deepEqual(L.fromGrid([null, { id: 'zz', x: 0, y: 0, w: 1, h: 1 }, { id: 'gaps', x: 'no' }], known, 98, 112), []);
  for (let k = 0; k < 40; k++) assert.ok(!clash(L.fromGrid(known.map((id) => ({ id, x: rnd(14) - 1, y: rnd(9) - 1, w: rnd(14), h: rnd(14) })), known, 98, 112)));
});
test('canvas: a damaged saved layout is repaired', () => {
  const s = L.restore({ items: [c('a', 0, 0, 1, 1e9), c('a', 5, 5), c('a-2', 9, 9, 300, 200, { group: 'g1' }), c('zz', 0, 0), null, { id: 'b', view: 'b', x: 'no' }, c('b', 1e12, 0, 300, 200, { id: '<img>', set: { unit: -4, elecs: 'yes', span: 60, other: 1 }, locked: 'x', group: 'g2' })], groups: { g1: 'One card', g2: 5, __proto__: 'x' }, stack: [1, 'a'], look: { x: 0, y: NaN, z: 1 } }, ['a', 'b']);
  assert.deepEqual(s.items.map((i) => i.id), ['a', 'a-2', 'a-3', 'b']); assert.deepEqual(s.items[3].set, { span: 60 }); assert.deepEqual([s.items[0].w, s.items[0].h], [L.MIN_W, 4000]);
  assert.deepEqual([s.groups, s.stack, s.look, s.items[3].locked], [{}, ['a'], null, undefined]); for (const junk of ['junk', null, 5, [], { items: 'x' }]) assert.deepEqual(L.restore(junk, ['a']).items, []);
  assert.ok(L.restore({ items: Array(500).fill(c('a', 0, 0)) }, ['a']).items.length <= L.MOST);
});

test('choices: a card follows the side panel until it has its own, and never changes it', () => {
  const S = { unit: 2, mate: 5, region: 1, elec: 0, band: 2, opt: { lif: true, after: false, group: false }, hand: { tau: 9 }, res: { coupling: null }, recs: { neu: { found: new Map([['neu|12', 7]]) }, fmri: { wins: { 60: { start: 0 }, 90: { start: 5 } }, found: new Map() } } };
  let own = {}; const a = choices(S, () => ({}), 'A'), b = choices(S, () => own, 'B', () => null, () => null, 'matrix');
  assert.deepEqual([a.unit, b.unit, a.hand.tau, a.win], [2, 2, 9, null]); own = { unit: 12, conn: 'now', map: 'eeg' };
  assert.deepEqual([a.unit, b.unit, b.mate, S.unit], [2, 12, 5, 2]); S.unit = 4; assert.deepEqual([a.unit, b.unit], [4, 12]);
  assert.equal(b.hand, null); assert.equal(b.win.start, 0); assert.equal(b.map, 'links'); assert.equal(result(b, 'neu|12'), 7); own = {}; assert.equal(b.unit, 4);
  assert.deepEqual([a.act, b.act], ['A', 'B']); assert.throws(() => { 'use strict'; a.unit = 9; });
});
test('choices: a neuron chosen in one recording is not used on another', () => {
  assert.deepEqual(untie(clean({ unit: 3, mate: 4, region: 5, elec: 1, span: 60, sort: 'rate' })), clean({ span: 60, sort: 'rate' }));
  const neu = (n, d) => ({ neu: { names: Array.from({ length: n }, (_, i) => `Unit ${i + 1}`), ticks: { length: n * 10 }, duration: d } }); assert.equal(print(neu(4, 60)), print(neu(4, 60))); assert.notEqual(print(neu(4, 60)), print(neu(4, 61)));
});
test('choices: views read a card’s own choices from the card, never from the shared state', () => {
  const read = (f) => fs.readFileSync(new URL(`../assets/js/wb/${f}`, import.meta.url), 'utf8'), only = 'map|look|elecs|scalp|clear|conn|span|sort|acg|respShow|cut|turn|cam|evShow|what|show', both = `unit|mate|region|elec|band|opt|hand|ev|moment|${only}`;
  for (const f of ['neurons.js', 'panels.js', 'model-views.js', 'event-views.js', 'compare-view.js', 'sure.js', 'brain3d.js']) assert.deepEqual([...read(f).matchAll(new RegExp(`(?<![\\w.])S\\.(?:${f === 'model-views.js' ? only : both})\\b`, 'g'))].map((m) => `${f}: ${m[0]}`), []);
  assert.deepEqual([...read('app.js').matchAll(new RegExp(`(?<![\\w.])S\\.(?:${only})\\b`, 'g'))].map((m) => m[0]), []);
  for (const f of ['neurons.js', 'panels.js', 'sure.js']) assert.deepEqual([...read(f).matchAll(/(?<![\w.])S\.res\.\w+/g)].map((m) => `${f}: ${m[0]}`), []);      // results come from the card too, since a filter may be plugged in
});

await P.loadPairs(fs.readFileSync(new URL('../assets/js/wb/pairs.wasm', import.meta.url)));
const train = (n, T) => Int32Array.from({ length: n }, () => rnd(T)).sort();

test('pairs: counting matches a slow, obvious version', () => {
  const a = train(400, 200000), b = train(500, 200000), step = 50, half = 20, slow = new Int32Array(41);
  for (const x of a) for (const y of b) { const k = Math.floor((y - x) / step + 0.5) + half; if (k >= 0 && k < 41) slow[k]++; }
  assert.deepEqual([...P.correlogram(a, b, step, half)], [...slow]);
  const self = P.correlogram(a, a, step, half, true); for (let k = 1; k < 20; k++) assert.ok(Math.abs(self[20 - k] - self[20 + k]) <= 3);
});
test('pairs: Poisson tails', () => {
  assert.ok(Math.abs(P.poissonTail(0, 2, false) - Math.exp(-2) / 2) < 1e-9);
  for (const [k, m] of [[3, 5], [12, 5], [40, 30]]) assert.ok(Math.abs(P.poissonTail(k, m, true) + P.poissonTail(k, m, false) - 1) < 1e-6);
});
test('pairs: false discovery rate', () => assert.deepEqual([...P.fdr([0.01, 0.04, 0.03, 0.5])].map((q) => +q.toFixed(4)), [0.04, 0.0533, 0.0533, 0.5]));
test('pairs: a planted 2 ms link is found, unrelated pairs rarely are', () => {
  const T = 20000000, a = train(2000, T), b = Int32Array.from([...train(2000, T), ...a.filter((_, i) => i % 8 === 0).map((t) => t + 200)]).sort();
  const j = P.jitterTest(a, b, 50, 50, 1000, 400, 1, 10); assert.ok(j.p < 0.01 && j.peak === 4 && j.more);
  let bad = 0; for (let k = 0; k < 100; k++) bad += P.jitterTest(train(1500, T), train(1500, T), 50, 50, 1000, 200, 1, 10, k + 1).p < 0.05; assert.ok(bad <= 12, String(bad));
});
test('pairs: spike times rounded to a coarse clock don’t look like timing', () => {
  const T = 20000000, go = (x, y, q) => P.jitterTest(q.to(x, 0), q.to(y, 0), q.step, q.half, q.window, 200, 1, Math.max(1, Math.round(5 / q.ms))).p < 0.05;
  for (const [grid, wide] of [[1e-3, 1], [1 / 25000, 0.52], [1 / 30000, 0.5], [null, 0.5]]) {
    const q = pairGrid({ tick: 1e-5, grid }), u = grid ? grid / 1e-5 : 1, snap = (s) => Int32Array.from(s, (t) => Math.round(Math.round(t / u) * u)).sort(); assert.ok(Math.abs(q.ms - wide) < 1e-9 && Math.abs(q.half * q.ms - 25) <= q.ms, `${grid} ${q.ms}`);
    let bad = 0; for (let k = 0; k < 40; k++) bad += go(snap(train(3000, T)), snap(train(3000, T)), q); assert.ok(bad <= 7, `${grid}: ${bad}`);
    const a = train(2000, T), b = Int32Array.from([...train(2000, T), ...a.filter((_, i) => i % 8 === 0).map((t) => t + 200)]).sort(); assert.ok(go(snap(a), snap(b), q));
  }
});
test('looks: every view has one, and a saved look is checked', () => {
  const app = fs.readFileSync(new URL('../assets/js/wb/app.js', import.meta.url), 'utf8'), views = [...app.matchAll(/^  \{ id: '(\w+)', kind: /gm)].map((m) => m[1]); assert.deepEqual(views.filter((v) => !LOOK[v]), []); assert.deepEqual(Object.keys(LOOK).filter((v) => !views.includes(v)), []);
  const good = { title: 'Unit 3', note: 'n', width: 4, grid: false, top: 25, colors: { trial: '#ff0000' }, div: 'yellow', sure: 'mark' }; assert.deepEqual(clean({ style: good, unit: 2 }), { unit: 2, style: good }); assert.deepEqual(untie(clean({ style: good, unit: 2 })), { style: good });
  assert.equal(cleanStyle({ title: '   ', width: 99, grid: true, top: -1, low: 'x', colors: { bg: '#ffffff', neu: 'red' }, div: '__proto__', sure: 'off', extra: 1 }), null); assert.deepEqual(clean({ style: 'x' }), {}); assert.equal(cleanStyle({ title: `a\n${'b'.repeat(99)}` }).title.length, 60);
  assert.deepEqual(shared(good, 'response'), { width: 4, grid: false, top: 25, colors: { trial: '#ff0000' }, sure: 'mark' }); assert.deepEqual(shared(good, 'matrix'), { div: 'yellow', sure: 'mark' }); assert.equal(shared({ title: 'x', note: 'y' }, 'tuning'), null);
});
test('cables: how much they hang follows the theme', () => { const nums = (h) => K.curve(0, 50, 300, 50, h).match(/-?[\d.]+/g).map(Number)[3]; assert.equal(nums(0), 50); assert.ok(nums(2) > nums(1) && nums(1) > 50); assert.equal(K.curve(0, 50, 300, 50), K.curve(0, 50, 300, 50, 1)); });
test('raster: spikes come out in order of time, near enough, and none is lost', async () => {
  const { slots, firstSlot } = await import('../assets/js/wb/spikes-gl.js'); let r = 7; const rand = () => ((r = (r * 1103515245 + 12345) % 2147483648) / 2147483648), units = Array.from({ length: 9 }, (_, u) => Int32Array.from({ length: u === 4 ? 0 : 400 }, () => 5000 + Math.floor(rand() * 9e6)).sort()), start = [0]; for (const u of units) start.push(start.at(-1) + u.length);
  const ticks = Int32Array.from(units.flatMap((u) => [...u])), s = slots(ticks, start, 500), pair = (t, u) => `${t}/${u}`, want = units.flatMap((q, u) => [...q].map((t) => pair(t, u))).sort(), got = [...s.t].map((t, i) => pair(t, s.unit[i])).sort(); assert.deepEqual(got, want); for (let i = 1; i < s.t.length; i++) assert.ok(s.t[i] > s.t[i - 1] - s.slot);
  for (const [from, span] of [[0, 1e5], [4e6, 3e5], [8.9e6, 5e6]]) { const a = firstSlot(s, from), b = firstSlot(s, from + span + s.slot); s.t.forEach((t, i) => { if (t >= from && t < from + span) assert.ok(i >= a && i < b, `${t} ${i} ${a} ${b}`); }); } assert.equal(slots(new Int32Array(0), [0, 0]).t.length, 0);
});
