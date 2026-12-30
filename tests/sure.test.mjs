import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as H from '../assets/js/wb/sure.js';

const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8');

test('how sure: every view has an answer', () => {
  const views = [...read('../assets/js/wb/app.js').matchAll(/\{ id: '(\w+)', kind:/g)].map((m) => m[1]);
  assert.ok(views.length >= 28); assert.deepEqual(views.filter((v) => !H.covered.includes(v)), []); assert.deepEqual(H.covered.filter((v) => !views.includes(v)), []);
});
test('how sure: a share and its interval match known values', () => {
  const q = H.share(5, 100), f = (x) => +x.toFixed(4); assert.deepEqual([q.value, f(q.lo), f(q.hi)], [0.05, 0.0215, 0.1118]);
  assert.equal(H.share(0, 50).lo, 0); assert.ok(H.share(0, 50).hi > 0.05);
});
test('how sure: a short window gives a wider interval than the whole scan', () => {
  const S = { res: { fmri: { neff: [90, 30, 30, 90], neff_mid: 90, net: [0, 0], tr: 2, ts: { shape: [2, 240] } } }, win: null }; H.connect(S); const whole = H.linkRange(0.5);
  S.win = { start: 0, end: 60 }; const part = H.linkRange(0.5); assert.ok(part[1] - part[0] > 2 * (whole[1] - whole[0]) && part[0] < 0.5 && part[1] > 0.5);
  S.win = null; const pair = H.linkRange(0.5, 0, 1); assert.ok(pair[1] - pair[0] > 1.5 * (whole[1] - whole[0]));      // two slow regions hold fewer samples
  S.res.fmri.neff = null; assert.equal(H.linkRange(0.5), null);
});
test('how sure: module versions all match', () => {
  const seen = new Set(); for (const f of ['app', 'canvas', 'panels', 'neurons', 'model-views', 'sure', 'engine', 'brain3d']) for (const m of read(`../assets/js/wb/${f}.js`).matchAll(/\?v=(\d+)/g)) seen.add(m[1]); for (const m of read('../workbench/index.html').matchAll(/\?v=(\d+)/g)) seen.add(m[1]); assert.equal(seen.size, 1, [...seen].join());
});
