import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as T from '../assets/js/wb/tune.js';
import { choices, clean } from '../assets/js/wb/choices.js';
import * as P from '../assets/js/wb/panels.js';
import { LOOK, cleanStyle, shared } from '../assets/js/wb/styles.js';

const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8');
test('settings: each has plain words, a unit, a usual value inside its tested range, and what was measured', () => {
  const views = [...read('../assets/js/wb/app.js').matchAll(/^  \{ id: '(\w+)', kind:/gm)].map((m) => m[1]);
  for (const [v, all] of Object.entries(T.TUNE)) {
    assert.ok(views.includes(v), v);
    for (const [k, t] of Object.entries(all)) {
      const at = `${v}.${k}`; assert.ok(t.label && t.about.length > 20 && t.measured && ['neuron', 'arg', 'settings', 'page'].includes(t.to), at); assert.ok(t.vals.includes(t.usual), at); assert.deepEqual([...t.vals].sort((a, b) => a - b), t.vals, at);
      if (t.tested) { assert.ok(T.tested(t, t.usual), at); assert.ok(t.tested.every((x) => t.vals.includes(x)), at); assert.ok(t.unit || t.say, at); } else assert.match(t.measured, /Rough guide/, at);
    }
  }
});
test('settings: every tested range was really measured, at both ends', () => {
  const py = read('../python/measure/settings.py'), names = { bin: 'bin', before: 'before', smooth: 'smooth', piece: 'piece', refractory: 'refractory', least: 'least', slowest: 'slowest', fastest: 'fastest', psd_s: 'psd_s', look: 'look', times: 'times', drift: 'drift', waves: 'waves', window: 'window' }, other = { 'psd.least': 'psd_least', 'compare.smooth': 'versus_smooth', 'compare.form': 'versus', 'evpower.form': 'power_form' };
  for (const [v, all] of Object.entries(T.TUNE)) for (const [k, t] of Object.entries(all)) {
    if (!t.tested || k === 'limit') continue; if (k === 'window' && v === 'pair') { const m = read('../python/measure/pairs.mjs').match(/for \(const w of \[([\d, ]+)\]/)[1].split(', ').map(Number); assert.ok(t.tested.every((x) => m.includes(x))); continue; }
    const name = other[`${v}.${k}`] || (k === 'form' ? 'form' : names[k]), row = py.match(new RegExp(`\\b${name}=\\(\\w+, \\(([^)]+)\\)`)); assert.ok(row, `${v}.${k} isn’t measured`); const vals = row[1].split(',').map(Number); assert.ok(t.tested.every((x) => vals.some((y) => Math.abs(x - y) < 1e-9)), `${v}.${k}: ${t.tested} not in ${vals}`);
  }
});
test('settings: only changes count, and saved ones are checked', () => {
  assert.deepEqual(T.changed('response', { bin: 20, before: 1, smooth: 5, junk: 3 }), { before: 1 }); assert.equal(T.value('response', {}, 'bin'), 20); assert.deepEqual(T.sent('response', { bin: 5, before: 1 }, 'arg'), { step: 0.005 }); assert.deepEqual(T.sent('response', { bin: 5, before: 1 }, 'neuron'), { before: 1 });
  assert.deepEqual(T.words('response', { bin: 5 }), ['width of each step 5 ms (usually 20 ms)']); assert.equal(T.beyond('response', { bin: 5 }).length, 1); assert.equal(T.beyond('response', { bin: 50 }).length, 0); assert.equal(T.beyond('matrix', { window: 90 }).length, 0);
  assert.deepEqual(clean({ tune: { bin: 5, window: 90, form: '<b>', least: 1e9 } }), { tune: { bin: 5, window: 90 } }); assert.deepEqual(clean({ tune: { bin: 5.5 } }), {}); assert.deepEqual(clean({ tune: 'x' }), {});
});
test('settings: a card’s answers are kept apart from those with other settings, and only kept results that change are asked for again', () => {
  const S = { unit: 3, base: { eeg_lo: 1 }, recs: { eeg: 'plain' }, res: { eeg: 'plain' }, runs: { get: (k, s) => ({ data: `${k} ${s.look ?? ''}` }) }, opt: {} }; let set = {}; const make = (v) => choices(S, () => set, null, () => null, () => null, v), a = make('response'), b = make('spectro');
  assert.equal(a.mark, ''); assert.equal(b.res, S.res); set = { tune: { bin: 50, look: 4 } }; assert.equal(a.mark, '|{"bin":50}'); assert.equal(a.res, S.res); assert.equal(b.res.eeg, 'eeg 4'); assert.equal(b.settings.look, 4); assert.equal(a.settings.look, undefined);
});
test('chart styles: a log axis says so and says what happens to zero, and bars never start above it', () => {
  P.connect({}); const box = { t: 0, b: 100 }, run = (style, fn) => { let out; const said = P.styled({ style }, () => { out = fn(); }); return [out, said.join(' ')]; };
  const [a, said] = run({ log: true }, () => P.upright(box, 100, 90)); assert.match(said, /logarithmic.*Zero can’t be drawn/); assert.ok(Math.abs(a.Y(Math.sqrt(a.lo * 100)) - 50) < 1e-6); assert.equal(a.Y(0), 100); assert.equal(a.Y(100), 0);
  assert.deepEqual(run({ log: true }, () => P.yticks(1, 100, 3))[0], [1, 10, 100]); assert.match(run({ log: true, form: 'bars' }, () => P.form('lines'))[1], /line is drawn instead/); assert.equal(run({ log: true }, () => P.form('bars'))[0], 'lines');
  const [c, quiet] = run({ form: 'bars', low: 5 }, () => P.upright(box, 100, 90)); assert.equal(c.lo, 0); assert.equal(quiet, ''); assert.match(run({ low: 5 }, () => P.upright(box, 100, 90))[1], /starts at 5/);
});
test('chart styles: only what suits a view is kept or copied', () => {
  assert.deepEqual(cleanStyle({ form: 'bars', log: true, logx: true, flat: true }), { form: 'bars', log: true, logx: true, flat: true }); assert.equal(cleanStyle({ form: 'pie', log: 1 }), null);
  assert.deepEqual(shared({ form: 'bars', log: true }, 'rate'), { form: 'bars', log: true }); assert.deepEqual(shared({ form: 'dots', log: true }, 'gaps'), { log: true }); assert.equal(shared({ form: 'bars', log: true }, 'matrix'), null); for (const l of Object.values(LOOK)) if (l.form) assert.ok(l.form.length > 1);
});
