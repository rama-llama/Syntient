// Do spikes follow the brain's slower waves? The raw waves (the local field potential, LFP), the average wave around a spike,
// which rhythms the spikes follow, and where in the wave they fire. The statistics are in python/neurobridge/lfp.py.
import { niceTicks } from '../plot.js?v=27';
import { BAND, axes, clock, cursor, ink, line, marker, num, pval, text, timeTicks, esc } from './panels.js?v=27';
import { train } from './neurons.js?v=27';
import { result } from './choices.js?v=27';

let S;
export function connect(state) { S = state; }
const N = () => S.info.neu, F = () => S.info.neu.lfp;
// Until someone chooses a channel, it's the nearest one that's clear of the neuron's own spikes
export const chanOf = (my) => (my.chan >= 0 && my.chan < F().names.length ? my.chan : F().clear[my.unit]);
export const apart = (my) => F().um[my.unit][chanOf(my)], own = (my) => { const d = apart(my); return d !== null && d < F().close; };
export const chanName = (c) => `${F().names[c]}${F().depth[c] === null ? '' : `, ${Math.round(F().depth[c])} µm`}`;
export const key = (my) => `waves|${my.unit}|${chanOf(my)}${my.mark}`, got = (my) => { const q = result(my, key(my)); return q?.failed ? null : q; };
// Near the neuron, or when the file doesn't say where it is, its own leaked spikes look like following at any frequency, so nothing there counts.
// From 50 Hz up, a wave can be made of spikes on any channel, so nothing there counts either
export const passes = (my, q, k) => q.p[k] < 0.05, close = (my) => own(my) || apart(my) === null, leaky = (my, q, k) => close(my) || q.f[k] >= F().fast;
export const real = (my, q) => [...q.f.keys()].filter((k) => passes(my, q, k) && !leaky(my, q, k));
const best = (q, list) => list.reduce((b, k) => (q.ppc[k] > q.ppc[b] ? k : b), list[0]);
// The rhythm being looked at: the one chosen, or the one the spikes follow most
export function at(my, q) { if (my.hz > 0) { let b = 0; q.f.forEach((f, k) => { if (Math.abs(Math.log(f / my.hz)) < Math.abs(Math.log(q.f[b] / my.hz))) b = k; }); return b; } const all = real(my, q); return best(q, all.length ? all : [...q.f.keys()].filter((k) => close(my) || !leaky(my, q, k))); }
const tenth = (f) => Math.round(f * 10) / 10;
export const rhythms = (my) => { const q = got(my); return !q || q.few ? null : { value: my.hz > 0 ? String(tenth(q.f[at(my, q)])) : '0', options: [['0', 'The one it follows most'], ...Array.from(q.f, (f) => [String(tenth(f)), `${num(f, 1)} Hz`])] }; };
export const where = (a) => { const d = ((a * 180 / Math.PI) % 360 + 360) % 360; return d < 45 || d >= 315 ? 'near the top of the wave' : d < 135 ? 'while the wave falls' : d < 225 ? 'near the bottom of the wave' : 'while the wave rises'; };
const none = (g, w, h, s) => text(g, s, w / 2, h / 2, { align: 'center', max: w - 20 });
const band = (g, up, down, c, a = BAND) => { g.beginPath(); up.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); [...down].reverse().forEach(([x, y]) => g.lineTo(x, y)); g.closePath(); g.fillStyle = c; g.globalAlpha = a; g.fill(); g.globalAlpha = 1; };

// ----------------------------------------------------------------- raw waves
export const raw = {
  box: (w, h) => ({ l: 52, r: w - 12, t: 14, b: h - 30 }),
  draw(g, w, h) {
    const W = this.my.recs.neu.lfp; if (!W) return none(g, w, h, 'Reading…'); const [nc, ns] = W.x.shape, b = this.box(w, h), rowH = (b.b - b.t) / nc, dur = ns / W.fs, X = (t) => b.l + (t - W.start) / dur * (b.r - b.l), me = chanOf(this.my);
    if (!W.scale) { let s = 0; for (let k = 0; k < W.x.length; k += 7) s += W.x[k] ** 2; W.scale = 5 * Math.sqrt(s / (W.x.length / 7)) || 100; }
    const s = train(this.my.unit), tick = N().tick, y0 = b.t + (me + 0.5) * rowH; g.fillStyle = ink.neu; for (const v of s) { const t = v * tick; if (t < W.start) continue; if (t > W.start + dur) break; g.fillRect(X(t) - 0.6, b.t - 9, 1.4, 7); g.globalAlpha = 0.35; g.fillRect(X(t) - 0.5, y0 - rowH * 0.8, 1, rowH * 1.6); g.globalAlpha = 1; }
    axes(g, b, niceTicks(W.start, W.start + dur, Math.max(3, w / 90)), [], (t) => `${+t.toFixed(1)} s`, null, '', X, null); const skip = Math.ceil(13 / rowH), hop = Math.max(1, Math.floor(ns / (b.r - b.l) / 2));
    for (let i = 0; i < nc; i++) { const y = b.t + (i + 0.5) * rowH, on = i === me; if (i % skip === 0 || on) text(g, F().depth[i] === null ? F().names[i].replace('Channel ', '') : `${Math.round(F().depth[i])} µm`, b.l - 6, y, { align: 'right', color: on ? ink.ink : ink.t2 }); const p = []; for (let k = 0; k < ns; k += hop) p.push([X(W.start + k / W.fs), y - W.x[i * ns + k] / W.scale * rowH]); line(g, p, on ? ink.eeg : ink.axis, on ? 1.75 : 0.9); }
    if (S.t >= W.start && S.t <= W.start + dur) cursor(g, X(S.t), b.t, b.b);
  },
  row(y, w, h) { const b = this.box(w, h), n = F().names.length, i = Math.floor((y - b.t) / (b.b - b.t) * n); return i >= 0 && i < n ? i : -1; },
  hover(x, y, w, h) { const i = this.row(y, w, h), d = i < 0 ? null : F().um[this.my.unit][i]; return i < 0 ? null : `${esc(chanName(i))}<br>${d === null ? 'The file doesn’t say how far it is from this neuron' : `${Math.round(d)} µm from ${esc(N().names[this.my.unit])}`}`; },
  click(x, y, w, h) { const i = this.row(y, w, h); if (i >= 0) this.my.act.chan(i); },
};

// ------------------------------------------------------ the wave around a spike
export const around = {
  box: (w, h) => ({ l: 48, r: w - 12, t: 20, b: h - 34 }),
  draw(g, w, h) {
    const q = got(this.my); if (!q) return none(g, w, h, 'Working…'); if (q.few) return none(g, w, h, 'Too few spikes'); const b = this.box(w, h), n = q.lag.length, m = q.lag[n - 1]; let top = 0; for (let i = 0; i < n; i++) top = Math.max(top, Math.abs(q.sta[i]), Math.abs(q.sta_hi[i]), Math.abs(q.sta_lo[i])); top = top * 1.06 || 1;
    const X = (t) => b.l + (t + m) / (2 * m) * (b.r - b.l), Y = (v) => b.t + (top - v) / (2 * top) * (b.b - b.t), pts = (a) => Array.from(a, (v, i) => [X(q.lag[i]), Y(v)]); axes(g, b, niceTicks(-m, m, Math.max(3, w / 80)), niceTicks(-top, top, 4), (t) => String(Math.round(t * 1000)).replace('-', '−'), (v) => String(v).replace('-', '−'), 'ms from the spike', X, Y); text(g, 'µV', 4, 9);
    band(g, pts(q.sta_hi), pts(q.sta_lo), ink.axis, 0.35); marker(g, [[X(0), b.t], [X(0), b.b]]); line(g, pts(q.sta), ink.eeg);
  },
  hover(x, y, w, h) { const q = got(this.my), b = this.box(w, h), f = (x - b.l) / (b.r - b.l); if (!q || q.few || f < 0 || f > 1) return null; const i = Math.round(f * (q.lag.length - 1)); return `${Math.round(q.lag[i] * 1000)} ms from the spike<br><b>${num(q.sta[i], 1)} µV</b><br>chance gives ${num(q.sta_lo[i], 1)} to ${num(q.sta_hi[i], 1)}`; },
};

// ------------------------------------------------- which rhythms they follow
export const follows = {
  box: (w, h) => ({ l: 52, r: w - 12, t: 20, b: h - 34 }),
  draw(g, w, h) {
    const q = got(this.my); if (!q) return none(g, w, h, 'Working…'); if (q.few) return none(g, w, h, 'Too few spikes'); const b = this.box(w, h), n = q.f.length, f0 = q.f[0], f1 = q.f[n - 1], X = (f) => b.l + Math.log(f / f0) / Math.log(f1 / f0) * (b.r - b.l); let lo = 0, hi = 0; for (let k = 0; k < n; k++) { lo = Math.min(lo, q.lo[k]); hi = Math.max(hi, q.hi[k], q.chance[k]); } const pad = (hi - lo) * 0.06 || 0.01; lo -= pad; hi += pad; const Y = (v) => b.b - (v - lo) / (hi - lo) * (b.b - b.t), pts = (a) => Array.from(a, (v, k) => [X(q.f[k]), Y(v)]);
    axes(g, b, [2, 5, 10, 20, 50, 100].filter((f) => f >= f0 * 0.99 && f <= f1 * 1.01), niceTicks(lo, hi, 4), String, (v) => String(+v.toFixed(3)).replace('-', '−'), 'Hz, on a logarithmic axis', X, Y); text(g, 'how alike the phases are', 4, 9); line(g, [[b.l, Y(0)], [b.r, Y(0)]], ink.axis, 1);
    marker(g, pts(q.chance)); band(g, pts(q.hi), pts(q.lo), ink.neu); line(g, pts(q.ppc), ink.neu); const me = at(this.my, q);
    q.f.forEach((f, k) => { if (!passes(this.my, q, k)) return; g.beginPath(); g.arc(X(f), Y(q.ppc[k]), 3.6, 0, 7); g.fillStyle = leaky(this.my, q, k) ? ink.plot : ink.neu; g.fill(); g.strokeStyle = ink.neu; g.lineWidth = 1.5; g.stroke(); }); g.globalAlpha = 0.6; cursor(g, X(q.f[me]), b.t, b.b); g.globalAlpha = 1;
  },
  near(x, w, h, q) { const b = this.box(w, h), s = (x - b.l) / (b.r - b.l), n = q.f.length; return s < -0.02 || s > 1.02 ? -1 : Math.max(0, Math.min(n - 1, Math.round(s * (n - 1)))); },
  hover(x, y, w, h) { const q = got(this.my); if (!q || q.few) return null; const k = this.near(x, w, h, q); return k < 0 ? null : `${num(q.f[k], 1)} Hz<br><b>${num(q.ppc[k], 3)}</b>, 95% interval ${num(q.lo[k], 3)} to ${num(q.hi[k], 3)}<br>adjusted p ${pval(q.p[k])}${passes(this.my, q, k) ? `<br>Fires ${where(q.phase[k])}` : ''}${leaky(this.my, q, k) ? '<br>May be made of spikes, not a wave' : ''}`; },
  click(x, y, w, h) { const q = got(this.my); if (!q || q.few) return; const k = this.near(x, w, h, q); if (k >= 0) this.my.act.hz(this.my.hz > 0 && at(this.my, q) === k ? 0 : tenth(q.f[k])); },
};

// ------------------------------------------------------- where in the wave
export const phases = {
  box: (w, h) => ({ l: 44, r: w - 12, t: 20, b: h - 34 }),
  draw(g, w, h) {
    const q = got(this.my); if (!q) return none(g, w, h, 'Working…'); if (q.few) return none(g, w, h, 'Too few spikes'); const k = at(this.my, q), m = 18, c = Array.from({ length: m }, (_, i) => q.bins[k * m + i] / q.spikes * 100), top = Math.max(...c, 100 / m * 1.3) * 1.12, b = this.box(w, h), X = (d) => b.l + (d + 180) / 720 * (b.r - b.l), Y = (v) => b.b - v / top * (b.b - b.t), bw = (b.r - b.l) / (2 * m);
    axes(g, b, [-180, 0, 180, 360, 540], niceTicks(0, top, 3), (d) => `${String(d).replace('-', '−')}°`, (v) => `${v}%`, 'where in the wave (two turns shown)', (d) => Math.max(b.l + 12, Math.min(b.r - 12, X(d))), Y); text(g, 'of spikes', 4, 9);
    g.fillStyle = ink.neu; for (let r = 0; r < 2; r++) for (let i = 0; i < m; i++) g.fillRect(X(-180 + r * 360 + i * 20) + 0.5, Y(c[i]), Math.max(1, bw - 1), b.b - Y(c[i])); marker(g, [[b.l, Y(100 / m)], [b.r, Y(100 / m)]]);
    line(g, Array.from({ length: 121 }, (_, i) => { const d = -180 + i * 6; return [X(d), b.t + (1 - Math.cos(d * Math.PI / 180)) / 2 * (b.b - b.t) * 0.3 + 2]; }), ink.eeg, 1.75);
    if (passes(this.my, q, k)) for (const r of [0, 360]) { const d = q.phase[k] * 180 / Math.PI + r; if (d > 540) continue; const s = q.turn[k] * 180 / Math.PI; g.fillStyle = ink.ink; g.globalAlpha = 0.18; g.fillRect(Math.max(b.l, X(d - s)), b.t, Math.min(b.r, X(d + s)) - Math.max(b.l, X(d - s)), b.b - b.t); g.globalAlpha = 1; line(g, [[X(d), b.t], [X(d), b.b]], ink.ink, 1.5); }
  },
  hover(x, y, w, h) { const q = got(this.my), b = this.box(w, h), s = (x - b.l) / (b.r - b.l); if (!q || q.few || s < 0 || s >= 1) return null; const i = Math.floor(s * 36) % 18, a = -180 + i * 20; return `${String(a).replace('-', '−')}° to ${String(a + 20).replace('-', '−')}°<br><b>${num(q.bins[at(this.my, q) * 18 + i] / q.spikes * 100, 1)}%</b> of spikes. Chance gives ${num(100 / 18, 1)}%`; },
};
