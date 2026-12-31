// The numbers behind the built-in views, for charts and people's own modules: columns, or a grid. Only what's on the screen or right
// behind it: nothing new is worked out here.
import * as L from './lfp-view.js?v=28';
import * as X from './event-views.js?v=28';
import * as C from './compare-view.js?v=28';
import * as D from './learn-view.js?v=28';
import { train } from './neurons.js?v=28';
import { result } from './choices.js?v=28';

let S; export function connect(state) { S = state; }
const n = (name, a) => ({ name, numbers: Float64Array.from(a, (v) => (v === null || v === undefined ? NaN : v)) }), w = (name, a) => ({ name, words: Array.from(a, (v) => String(v ?? '').slice(0, 120)) }), cols = (...columns) => ({ kind: 'columns', columns: columns.filter(Boolean) }), row = (a, i, m) => a.subarray(i * m, (i + 1) * m), grid = (a, rows, c) => ({ kind: 'grid', rows, cols: c, numbers: Float64Array.from(a) });
const neu = () => S.info.neu, tick = () => S.info.neu.tick;
export const TABLE = {
  raster(my) { const t = [], who = []; for (let u = 0; u < neu().names.length && t.length < 200000; u++) for (const v of train(u, my)) { if (t.length >= 200000) break; t.push(v * tick()); who.push(u + 1); } return cols(n('time (s)', t), n('neuron', who)); },
  cells(my) { const r = my.res.neu; return cols(w('neuron', neu().names), n('spikes per second', r.rate), n('low 95%', r.rate_lo), n('high 95%', r.rate_hi), n('short gaps (%)', r.short.map((v) => (v === null ? null : v * 100))), neu().depth.some((d) => d !== null) && n('depth (µm)', neu().depth), w('area', neu().area)); },
  population(my) { const p = my.res.neu.pop; return p.shape[0] <= 1000 && p.shape[1] <= 1000 ? grid(p, ...p.shape) : { ...grid(Float64Array.from({ length: p.shape[0] * 1000 }, (_, k) => p[Math.floor(k / 1000) * p.shape[1] + Math.floor((k % 1000) * p.shape[1] / 1000)]), p.shape[0], 1000) }; },
  response(my) { const q = result(my, `resp|${my.unit}${my.mark}`), T = my.res.neu.trials, m = q.times.length, k = T.labels.length, rep = (a) => Float64Array.from(a), kinds = []; for (let c = 0; c < k; c++) for (let i = 0; i < m; i++) kinds.push(T.labels[c]); return cols(n('time (s)', Float64Array.from({ length: m * k }, (_, i) => q.times[i % m])), n('spikes per second', rep(q.mean)), n('low 95%', rep(q.lo)), n('high 95%', rep(q.hi)), w('kind of trial', kinds)); },
  rate(my) { const r = my.res.neu, m = r.pop.shape[1]; return cols(n('time (s)', Array.from({ length: m }, (_, k) => r.t0 + (k + 0.5) * r.step)), n('firing rate (SD from average)', row(r.pop, my.unit, m))); },
  tuning(my) { const r = my.res.neu, T = r.trials, t = r.tuning, m = T.labels.length; return cols(w('kind of trial', T.labels), n('spikes per second', row(t.mean, my.unit, m)), n('low 95%', row(t.lo, my.unit, m)), n('high 95%', row(t.hi, my.unit, m))); },
  gaps(my) { const s = train(my.unit, my); return cols(n('gap (ms)', Array.from({ length: Math.max(0, s.length - 1) }, (_, k) => (s[k + 1] - s[k]) * tick() * 1000))); },
  matrix: (my) => grid(my.res.fmri.fc, ...my.res.fmri.fc.shape),
  strongest(my) { const f = my.res.fmri, m = S.info.fmri.names.length; return cols(w('region', S.info.fmri.names), n(`link to ${S.info.fmri.names[my.region]}`, row(f.fc, my.region, m))); },
  signal(my) { const f = my.res.fmri, m = f.ts.shape[1]; return cols(n('time (s)', Array.from({ length: m }, (_, k) => f.t0 + k * f.tr)), n('fMRI signal', row(f.ts, my.region, m))); },
  ring(my) { const f = my.res.fmri; return cols(w('region', S.info.fmri.names), n('links', f.degree), n('strength', f.strength), n('clustering', f.clustering), n('betweenness', f.betweenness)); },
  carpet: (my) => grid(my.res.fmri.ts, ...my.res.fmri.ts.shape),
  psd(my) { const e = my.res.eeg; return cols(n('frequency (Hz)', e.f), n('power', row(e.psd, my.elec, e.f.length))); },
  spectro(my) { const e = my.res.eeg, [, t, f] = e.spec.shape; return grid(row(e.spec, my.elec, t * f), t, f); },
  scalp(my) { const e = my.res.eeg, [, c, t] = e.power.shape, p = row(e.power, my.band, c * t); return cols(w('electrode', S.info.eeg.names), n(`${e.bands[my.band].name}, average power`, Array.from({ length: c }, (_, i) => { let s = 0; for (let k = 0; k < t; k++) s += p[i * t + k]; return s / t; }))); },
  happened(my) { const e = my.res.ev; return cols(n('start (s)', e.start), n('stop (s)', e.stop), w('kind', Array.from(e.cond, (c) => e.labels[c]))); },
  erp(my) { const r = my.res.erp, k = X.which(my, r), [, c, t] = r.mean.shape, at = (k * c + my.elec) * t, m = r.mean.subarray(at, at + t), h = r.half.subarray(at, at + t); return cols(n('time (s)', r.times), n('voltage (µV)', m), n('low 95%', m.map((v, i) => v - h[i])), n('high 95%', m.map((v, i) => v + h[i]))); },
  active(my) { const r = my.res.glm, k = X.which(my, r), m = S.info.fmri.names.length; return cols(w('region', S.info.fmri.names), n(`change (${r.unit})`, row(r.effect, k, m)), n('low 95%', row(r.lo, k, m)), n('high 95%', row(r.hi, k, m)), n('adjusted p', row(r.q, k, m))); },
  compare(my) { const q = C.got(my); if (!q) return null; if (!q.rank) return cols(n('time (s)', q.x), n('A', q.a), n('B', q.b), n('B minus A', q.diff), n('low 95%', q.lo), n('high 95%', q.hi)); const r = q.rank; return cols(w('what', Array.from(r.i.keys(), (k) => C.change(C.what(my), q, k).name)), n('A', r.a), n('B', r.b), n('B minus A', r.diff), n('low 95%', r.lo), n('high 95%', r.hi), n('adjusted p', r.q)); },
  decode(my) { const q = D.answer(my).score; return !q ? null : cols(n('trial started (s)', q.start), w('really', Array.from(q.truth, (y) => q.labels[y])), w('it said', Array.from(q.guess, (y) => q.labels[y])), n('right', Array.from(q.truth, (y, i) => +(y === q.guess[i])))); },
  groups(my) { const q = D.got(my, 'learn_groups'); return !q ? null : cols(q.of === 'neurons' ? w('neuron', Array.from(q.rows, (i) => S.info.neu.names[i])) : n('trial started (s)', q.start), n('first direction', q.across), n('second direction', q.up), w('group', Array.from(q.group, (g) => (q.p < 0.05 ? `Group ${g + 1}` : 'no clear groups')))); },
  around(my) { const q = L.got(my); return !q || q.few ? null : cols(n('ms from the spike', q.lag.map((v) => v * 1000)), n('wave (µV)', q.sta), n('chance, low', q.sta_lo), n('chance, high', q.sta_hi)); },
  follows(my) { const q = L.got(my); return !q || q.few ? null : cols(n('rhythm (Hz)', q.f), n('phase consistency', q.ppc), n('low 95%', q.lo), n('high 95%', q.hi), n('adjusted p', q.p)); },
};
export { result };
// What comes out of a module's numbers port: { kind, columns } or { kind, rows, cols, numbers }, or null when there's nothing yet
export function numbersOf(my, pick = 1) {
  if (my.view === 'custom') { const r = S.own.results.get(my.act.card.id), o = r?.out?.[pick - 1]; if (!o || r.stale) return null; return o.kind === 'number' ? { kind: 'columns', name: o.name, columns: [{ name: o.name, numbers: Float64Array.of(o.number) }] } : o; }
  if (my.hold || !TABLE[my.view]) return null; try { return TABLE[my.view](my); } catch (e) { console.warn(e); return null; }
}
// Did any of this come from someone's own code? Everything after it says so
export function custom(my, seen = new Set()) { if (!my || seen.has(my)) return false; seen.add(my); return my.view === 'custom' || ['num1', 'num2', 'num3', 'num4'].some((k) => custom(my.up(k), seen)); }
export function csv(t) { const cell = (v) => (typeof v === 'number' ? (Number.isFinite(v) ? String(+v.toPrecision(10)) : '') : `"${String(v).replace(/"/g, '""').replace(/^([=+@-])/, "'$1")}"`); if (t.kind === 'grid') return Array.from({ length: t.rows }, (_, r) => Array.from(t.numbers.subarray(r * t.cols, (r + 1) * t.cols), cell).join()).join('\n') + '\n'; const list = t.columns.map((c) => c.numbers || c.words); return `${t.columns.map((c) => cell(c.name)).join()}\n${Array.from({ length: list[0].length }, (_, k) => list.map((l) => cell(l[k])).join()).join('\n')}\n`; }
