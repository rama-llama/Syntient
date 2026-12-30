import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { place, spot, tidy, restore, fit, bottom } from '../assets/js/wb/layout.js';
import * as P from '../assets/js/wb/pairs.js';

const c = (id, x, y, w, h) => ({ id, x, y, w, h });
const clash = (l) => l.some((a) => l.some((b) => a !== b && a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h));
let seed = 3; const rnd = (n) => { seed = (seed * 16807) % 2147483647; return seed % n; };

test('canvas: moving a card pushes only what it lands on', () => {
  const l = place([c('a', 0, 0, 6, 2), c('b', 6, 0, 6, 2), c('d', 0, 2, 6, 2)], c('b', 0, 0, 6, 2)), at = Object.fromEntries(l.map((i) => [i.id, [i.x, i.y]]));
  assert.deepEqual(at, { b: [0, 0], a: [0, 2], d: [0, 4] });
});
test('canvas: cards never overlap or leave the canvas, whatever is done', () => {
  let l = [];
  for (let k = 0; k < 600; k++) {
    const id = String(rnd(9)); l = place(l, c(id, rnd(16) - 2, rnd(12) - 2, rnd(14), rnd(7)));
    if (k % 7 === 0) l = tidy(l);
    assert.ok(!clash(l)); assert.ok(l.every((i) => i.x >= 0 && i.y >= 0 && i.x + i.w <= 12 && i.w >= 3 && i.h >= 2));
  }
});
test('canvas: new cards take the first gap, tidying closes gaps', () => {
  assert.deepEqual(spot([c('a', 0, 0, 6, 2), c('b', 9, 0, 3, 2)], 3, 2), { x: 6, y: 0 });
  assert.deepEqual(spot([], 5, 4), { x: 0, y: 0 });
  assert.equal(bottom(tidy([c('a', 0, 5, 6, 2), c('b', 0, 9, 6, 2)])), 4);
  assert.deepEqual(fit(c('a', 11, -1, 1, 99)), c('a', 9, 0, 3, 12));
});
test('canvas: a damaged saved layout is repaired', () => {
  const l = restore([c('a', 0, 0, 6, 2), c('a', 1, 1, 3, 2), c('b', 0, 0, 6, 2), c('zz', 0, 0, 3, 2), null, { id: 'd', x: 'no' }], ['a', 'b', 'd']);
  assert.deepEqual(l.map((i) => i.id), ['a', 'b']); assert.ok(!clash(l)); assert.deepEqual(restore('junk', ['a']), []);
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
