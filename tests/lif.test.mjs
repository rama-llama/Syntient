// Run:  node --test tests/*.test.mjs
// Compares assets/js/lif.js against the NumPy reference (reference/expected.json)
// and against closed-form results.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DEFAULTS, makeInput, simulate, analyticRate, rheobase, spikeStats, fiCurve, eulerCheck } from '../assets/js/lif.js';

const expected = JSON.parse(readFileSync(new URL('../reference/expected.json', import.meta.url)));

for (const c of expected.cases) {
  test(`matches NumPy reference: ${c.name}`, () => {
    const p = c.params;
    const I = makeInput({ kind: c.kind, I0: c.I0, amp: c.amp ?? 1, freq: c.freq ?? 10 }, p.T, p.dt);
    const { V, spikes } = simulate(p, I, { method: c.method });
    assert.equal(spikes.length, c.spikes.length, 'spike count');
    spikes.forEach((s, i) => assert.ok(Math.abs(s - c.spikes[i]) < 1e-9, `spike ${i}: ${s} vs ${c.spikes[i]}`));
    assert.ok(Math.abs(V[V.length - 1] - c.V_end) < 1e-9, 'final voltage');
  });
}

test('analytic rate matches NumPy reference', () => {
  for (const a of expected.analytic) assert.ok(Math.abs(analyticRate(DEFAULTS, a.I) - a.rate) < 1e-9);
});

test('rheobase is (Vth - EL) / R = 1.5 nA for defaults', () => {
  assert.equal(rheobase(DEFAULTS), 1.5);
  assert.equal(analyticRate(DEFAULTS, 1.5), 0);
  assert.ok(analyticRate(DEFAULTS, 1.5001) > 0);
});

test('simulated rate converges to the analytic rate as dt shrinks', () => {
  const errs = [0.1, 0.01].map((dt) => {
    const p = { ...DEFAULTS, dt, T: 2000 };
    const { spikes } = simulate(p, makeInput({ I0: 2 }, p.T, dt), { method: 'exact' });
    return Math.abs(spikeStats(spikes, p.T).rateISI - analyticRate(p, 2));
  });
  assert.ok(errs[1] < errs[0], `error should shrink: ${errs}`);
  assert.ok(errs[1] < 0.1, `fine-dt error ${errs[1]} Hz`);
});

test('no spikes below rheobase without noise', () => {
  const { spikes, V } = simulate(DEFAULTS, makeInput({ I0: 1.4 }, 500, 0.1));
  assert.equal(spikes.length, 0);
  assert.ok(Math.max(...V) < DEFAULTS.Vth);
});

test('noise can drive spikes below rheobase, reproducibly per seed', () => {
  const p = { ...DEFAULTS, sigma: 4, T: 2000 };
  const I = makeInput({ I0: 1.3 }, p.T, p.dt);
  const a = simulate(p, I, { seed: 7 }).spikes;
  const b = simulate(p, I, { seed: 7 }).spikes;
  const c = simulate(p, I, { seed: 8 }).spikes;
  assert.ok(a.length > 0);
  assert.deepEqual(a, b);
  assert.notDeepEqual(a, c);
});

test('refractory period caps the rate at 1000 / tref', () => {
  const p = { ...DEFAULTS, tref: 5, T: 1000 };
  const r = spikeStats(simulate(p, makeInput({ I0: 200 }, p.T, p.dt)).spikes, p.T).rateISI;
  assert.ok(r <= 200 + 1e-9 && r > 180, `rate ${r}`);
});

test('f–I curve is zero below rheobase and increasing above it', () => {
  const pts = fiCurve(DEFAULTS, [1, 1.4, 1.8, 2.5, 4]);
  assert.equal(pts[0].rate, 0);
  assert.equal(pts[1].rate, 0);
  for (let i = 3; i < pts.length; i++) assert.ok(pts[i].rate > pts[i - 1].rate);
});

test('euler check levels', () => {
  assert.equal(eulerCheck(0.1, 10).level, 'ok');
  assert.equal(eulerCheck(3, 10).level, 'warn');
  assert.equal(eulerCheck(15, 10).level, 'bad');
  assert.equal(eulerCheck(25, 10).level, 'fail');
});
