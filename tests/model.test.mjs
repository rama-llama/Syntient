import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as M from '../assets/js/wb/model.js';
await M.loadModel(fs.readFileSync(new URL('../assets/js/wb/model.wasm', import.meta.url)));
const flat = (v, s = 20) => new Float32Array(s * 1000).fill(v), rate = (x, p, n = 20) => { let c = 0; for (let i = 0; i < n; i++) c += M.simulate(x, p, i).length; return c / n / (x.length / 1000); };
const lif = { ...M.START };

test('model: rates match Siegert’s formula', () => { for (const [v, tau, sigma, refractory] of [[0.8, 10, 0.3, 2], [1.2, 20, 0.2, 2], [0.5, 15, 0.4, 3], [2, 8, 0.6, 1]]) { const want = M.steadyRate(v, tau, sigma, refractory), got = rate(flat(v), { ...lif, tau, sigma, refractory }); assert.ok(Math.abs(got / want - 1) < 0.05, `${got} for ${want}`); } });
test('model: a random neuron has the right rate and unevenness', () => { const p = { ...lif, lif: false }, x = flat(20, 100), s = M.simulate(x, p, 1); assert.ok(Math.abs(rate(x, p) - 20) < 0.5); assert.ok(Math.abs(M.describe(s, { end: 100 }, null).even - 1) < 0.1); });
test('model: follows the rate it is given, after-effects or not', () => { for (const after of [false, true]) { const p = { ...lif, after, burst: 1, adapt: 0.2 }, want = Float32Array.from({ length: 60000 }, (_, i) => (i % 2000 < 1000 ? 25 : 4)), x = M.prepare(want, p); assert.ok(Math.abs(rate(x, p) / 14.5 - 1) < 0.06); if (!after) { let on = 0, all = 0; for (let k = 0; k < 10; k++) for (const t of M.simulate(x, p, k)) { all++; on += t % 200000 < 100000; } assert.ok(Math.abs(on / all - 25 / 29) < 0.03); } } });
test('model: no spike inside the pause after a spike', () => { const s = M.simulate(flat(3), { ...lif, refractory: 4 }, 2); for (let i = 1; i < s.length; i++) assert.ok(s[i] - s[i - 1] >= 380); });
test('model: same seed, same spikes', () => assert.deepEqual(M.simulate(flat(1), lif, 5), M.simulate(flat(1), lif, 5)));

// Recordings made by the model itself should pass; recordings with something extra should fail on that thing
const k = 4, nb = 130, shape = Object.assign(Float32Array.from({ length: k * nb }, (_, i) => (i % nb < 100 ? 6 + 9 * Math.floor(i / nb) : 4)), { shape: [k, nb] }), n = 100;
const trials = { start: Float32Array.from({ length: n }, (_, i) => 1 + i * 2), cond: Int32Array.from({ length: n }, (_, i) => i % k) }, d = { end: 202, step: 0.01, base: 4, post: 1.3, shape, half: Int32Array.from({ length: n }, (_, i) => Math.floor(i / k) % 2), drift: null, follow: [0, 0] };
const want = M.wanted(d, trials, false), P = { ...lif, tau: 12, sigma: 0.35 }, X = M.prepare(want, P), sims = Array.from({ length: 60 }, (_, i) => M.simulate(X, P, 100 + i)), failed = (s) => M.score(s, sims, d, trials).filter((c) => !c.ok).map((c) => c.id);

test('scorecard: a neuron that is the model passes about 99 times in 100', () => { let bad = 0; const which = {}; for (let i = 0; i < 100; i++) for (const c of failed(M.simulate(X, P, 5000 + i))) { bad++; which[c] = (which[c] || 0) + 1; } assert.ok(bad / 600 < 0.03, `${bad} of 600 ${JSON.stringify(which)}`); });
test('scorecard: names what is missing', () => {
  const B = { ...P, after: true, burst: 1.5 }; assert.ok(failed(M.simulate(M.prepare(want, B), B, 1)).includes('bursts'));
  const wave = want.map((v, i) => v * (1 + 0.8 * Math.cos(2 * Math.PI * 30 * i / 1000))); assert.ok(failed(M.simulate(M.prepare(wave, P), P, 1)).includes('rhythm'));
  const drift = want.map((v, i) => v * Math.exp(0.5 * Math.sin(i / 9000))), f = failed(M.simulate(M.prepare(drift, P), P, 1)); assert.ok(f.includes('spread') && f.includes('drift'));
  const flipped = { ...trials, cond: trials.cond.map((c) => k - 1 - c) }; assert.ok(failed(M.simulate(M.prepare(M.wanted(d, flipped, false), P), P, 1)).includes('response'));
});
test('fit: a model with after-effects explains bursts, one without can’t', async () => {
  const B = { ...P, after: true, burst: 3, adapt: 0 }, real = M.simulate(M.prepare(want, B), B, 3), left = async (o) => { const q = await M.fit(real, want, { ...lif, ...o }), x = M.prepare(want, q); return [q, M.score(real, Array.from({ length: 40 }, (_, i) => M.simulate(x, q, i)), d, trials).filter((c) => !c.ok).map((c) => c.id)]; };
  const [q, with_] = await left({ after: true }), [, without] = await left({}); assert.ok(with_.length <= 1 && q.burst > 0.3 && without.length > with_.length, JSON.stringify([q, with_, without])); });
