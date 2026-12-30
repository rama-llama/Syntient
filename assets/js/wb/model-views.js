// A model neuron beside the recorded one: what a simple neuron explains, and what it misses.
import { niceTicks } from '../plot.js?v=7';
import { BAND, ink, marker, text, line, axes, cursor, clock, num, esc } from './panels.js?v=7';
import { train } from './neurons.js?v=7';
import * as M from './model.js?v=7';

let S, act;
export function connect(state, actions) { S = state; act = actions; }
export const REPEATS = 60, FEW = 100;
// opt: the parts switched on. hand: settings the person has moved themselves. out: the finished result.
export const model = { opt: { lif: true, after: false, group: false }, hand: null, out: null, busy: '', job: 0, drives: new Map(), fits: new Map(), info: null };
const none = (g, w, h, s) => text(g, s, w / 2, h / 2, { align: 'center', max: w - 20 });
const wait = () => new Promise((r) => { const c = new MessageChannel(); c.port1.onmessage = r; c.port2.postMessage(0); });
const group = () => (S.res.neu.trials ? S.res.settings.group : null);
const same = () => `${S.unit}|${group()}`;
const key = () => `${same()}|${JSON.stringify(model.opt)}|${JSON.stringify(model.hand)}`;
export const ready = () => model.info === S.info && model.out?.key === key();
export const settings = () => (ready() ? model.out.p : null);
export const canGroup = () => S.info.neu.names.length >= 5 && S.info.neu.duration >= 20;

// Fit, repeat, compare. Stops quietly as soon as something newer is asked for.
export async function update(call, show) {
  if (model.info !== S.info) { model.info = S.info; model.drives.clear(); model.fits.clear(); model.out = null; model.hand = null; }
  if (ready() || model.running === key()) return;
  const mine = ++model.job, k = key(), info = S.info, now = () => mine === model.job && info === S.info, say = (t) => { model.busy = t; show(false); }, pause = async () => { await wait(); if (!now()) throw model; }; model.running = k;
  try {
    const s0 = train(S.unit), id = same(), opt = { ...model.opt }, hand = model.hand, T = S.res.neu.trials, trials = T ? { start: T.start, cond: T.cond } : null;
    say(hand ? 'Running the model…' : 'Fitting the model to this neuron…');
    if (s0.length < FEW) { model.out = { key: k, few: s0.length }; return; }
    let d = model.drives.get(id); if (!d) { d = await call('model_drive', { unit: S.unit, group: group() }); model.drives.set(id, d); } await pause();
    let n = s0.length; while (n && s0[n - 1] >= d.end / M.TICK) n--; const real = s0.slice(0, n), rate = M.wanted(d, trials, opt.group); if (n < FEW) { model.out = { key: k, few: n }; return; }
    const f = `${id}|${JSON.stringify(opt)}`; let p = hand && { ...hand, ...opt };
    if (!p) { p = model.fits.get(f); if (!p) { p = await M.fit(real, rate, { ...M.START, ...opt }, pause); model.fits.set(f, p); } }
    say('Running the model…'); const input = M.prepare(rate, p), sims = []; await pause();
    for (let i = 0; i < REPEATS; i++) { sims.push(M.simulate(input, p, 100 + i)); if (i % 3 === 2) await pause(); }
    model.out = { key: k, id, p, d, real, input, sims, trials, unit: S.unit, volts: p.lif ? M.trace(input, p, 100) : null, score: M.score(real, sims, d, trials) };
  } catch (e) { if (e !== model) throw e; } finally { if (mine === model.job) { model.busy = ''; model.running = null; show(true); } }
}
const blank = (g, w, h) => { const o = model.out; if (ready() && !o.few) return false; none(g, w, h, ready() ? `Only ${o.few} spikes. The model needs at least ${FEW}.` : model.busy || 'Working…'); return true; };
const grey = () => ink.model;
export const legend = (more = '') => `<span><i class="key" style="background:var(--neu)"></i>recording</span><span><i class="key" style="background:var(--model)"></i>model${more}</span>`;

// ---------------------------------------------------------------- scorecard
// One more digit when rounding would make a miss look like a hit
const show = (c, v) => { const edge = c.z < 0 ? c.lo : c.hi; return num(v, c.digits + (!c.ok && num(edge, c.digits) === num(c.real, c.digits) ? 1 : 0)) + (c.unit || ''); };
export function advice() {
  const o = model.out, bad = (id, up) => o.score.some((c) => c.id === id && !c.ok && (up === undefined || c.z > 0 === up)), out = [];
  if (!o.p.lif) out.push('This model fires at random. Turn on “Builds up and leaks” to see what a membrane adds.');
  else if ((bad('bursts', true) || bad('even', true)) && !o.p.after) out.push('Try adding “After-effects of its own spikes”.');
  if ((bad('spread', true) || bad('drift', true)) && !o.p.group && canGroup()) out.push('Try adding “Ups and downs of the group”.');
  if (bad('rhythm', true)) out.push('Nothing in this model makes a rhythm, so it may come from outside the neuron.');
  if (!out.length) out.push(o.score.every((c) => c.ok) ? 'This simple model is enough for everything checked here. That doesn’t prove the neuron works this way.' : 'What’s left needs something this model doesn’t have.');
  return out;
}
export function scoreHtml() {
  if (!ready() || model.out.few) return `<p class="none">${esc(ready() ? `This neuron has only ${model.out.few} spikes. The model needs at least ${FEW}.` : model.busy || 'Working…')}</p>`;
  const o = model.out, X = (z) => 50 + Math.max(-7, Math.min(7, z)) / 7 * 48;
  return `<table><thead><tr><th scope="col">Check</th><th scope="col">Data</th><th scope="col">Model</th><th scope="col">Fit</th></tr></thead>${o.score.map((c) => `<tbody class="${c.ok ? 'yes' : 'no'}"><tr><th scope="row">${esc(c.name)}</th><td class="val">${show(c, c.real)}</td><td class="val">${show(c, Math.max(c.id === 'response' ? -1 : 0, c.lo))} to ${show(c, c.hi)}</td><td class="fit">${c.ok ? '✓ Match' : '✕ Miss'}</td></tr><tr class="more"><td colspan="4"><div class="gauge" aria-hidden="true"><i class="span" style="left:${X(-2.6)}%;width:${X(2.6) - X(-2.6)}%"></i><i class="dot" style="left:${X(c.z)}%"></i></div>${c.ok ? '' : esc(c.z < 0 ? c.low : c.high)}</td></tr></tbody>`).join('')}</table>${advice().map((t) => `<p class="tipline">${esc(t)}</p>`).join('')}`;
}
export const scoreSum = () => (ready() && !model.out.few ? `${model.out.score.filter((c) => c.ok).length} of ${model.out.score.length} match` : '');
export function scoreCsv(name) { const o = model.out; return 'neuron,check,recording,model_low,model_high,sd_from_model,explained\n' + o.score.map((c) => `"${name.replace(/"/g, '""')}",${c.name},${[c.real, c.lo, c.hi, c.z].map((v) => +v.toPrecision(5)).join()},${c.ok ? 'yes' : 'no'}`).join('\n') + '\n'; }

// ------------------------------------------------- the same trials, both ways
export const twin = {
  // Average rate for one condition in 50 ms steps. Only trials the model wasn't shown.
  curve(s, c) { const { d, trials: T } = model.out, w = 0.05, nb = Math.floor(d.post / w + 1e-6), y = new Float64Array(nb); let k = 0, p = 0; for (let i = 0; i < T.start.length; i++) { if (T.cond[i] !== c || d.half[i] !== 1) continue; k++; const a = T.start[i] / M.TICK; while (p < s.length && s[p] < a) p++; for (let j = p; j < s.length; j++) { const b = Math.floor((s[j] - a) * M.TICK / w); if (b >= nb) break; y[b]++; } } return y.map((v) => v / Math.max(k, 1) / w); },
  data() {
    const o = model.out, c = S.res.neu.tuning.best[o.unit] ?? 0; if (this.for === o) return this.v; this.for = o;
    const all = o.sims.map((s) => this.curve(s, c)), n = all[0].length, lo = [], hi = [], mid = []; for (let b = 0; b < n; b++) { const v = all.map((q) => q[b]).sort((x, y) => x - y); lo.push(v[Math.round(0.025 * (v.length - 1))]); hi.push(v[Math.round(0.975 * (v.length - 1))]); mid.push(v.reduce((x, y) => x + y) / v.length); }
    const rows = []; o.trials.cond.forEach((q, i) => { if (q === c && o.d.half[i] >= 0) rows.push(o.trials.start[i]); });
    return (this.v = { c, real: this.curve(o.real, c), lo, hi, mid, rows });
  },
  boxes(w, h) { const m = Math.max(20, (h - 74) * 0.27); return [{ l: 44, r: w - 12, t: 18, b: 18 + m }, { l: 44, r: w - 12, t: 36 + m, b: 36 + 2 * m }, { l: 44, r: w - 12, t: 56 + 2 * m, b: h - 32 }]; },
  draw(g, w, h) {
    if (blank(g, w, h)) return; const o = model.out, q = this.data(), [A, B, C] = this.boxes(w, h), X = (t) => A.l + t / o.d.post * (A.r - A.l);
    for (const [b, s, col, name] of [[A, o.real, ink.neu, 'Recording'], [B, o.sims[0], grey(), 'Model, one run']]) {
      text(g, `${name}`, b.l, b.t - 8, { color: col }); g.fillStyle = col; const rh = (b.b - b.t) / q.rows.length; let p = 0;
      q.rows.forEach((t0, r) => { const a = t0 / M.TICK; while (p < s.length && s[p] < a) p++; for (let j = p; j < s.length && s[j] < a + o.d.post / M.TICK; j++) g.fillRect(X((s[j] - a) * M.TICK) - 0.6, b.t + r * rh, 1.3, Math.max(rh * 0.88, 1)); });
      text(g, String(q.rows.length), b.l - 6, b.t + 6, { align: 'right' }); text(g, 'trials', b.l - 6, b.t + 20, { align: 'right' });
    }
    const top = Math.max(...q.hi, ...q.real, 1) * 1.05, Y = (v) => C.b - v / top * (C.b - C.t), at = (i) => X((i + 0.5) * 0.05); text(g, 'spikes/s', 4, C.t - 8);
    axes(g, C, niceTicks(0, o.d.post, Math.max(3, w / 80)), niceTicks(0, top, 3), (t) => String(+t.toFixed(2)), String, 'seconds from start', X, Y);
    g.beginPath(); q.hi.forEach((v, i) => g.lineTo(at(i), Y(v))); for (let i = q.lo.length - 1; i >= 0; i--) g.lineTo(at(i), Y(q.lo[i])); g.closePath(); g.globalAlpha = BAND; g.fillStyle = grey(); g.fill(); g.globalAlpha = 1;
    line(g, q.mid.map((v, i) => [at(i), Y(v)]), grey(), 1.5); line(g, Array.from(q.real, (v, i) => [at(i), Y(v)]), ink.neu);
  },
  hover(x, y, w, h) { if (!ready() || model.out.few) return null; const q = this.data(), b = this.boxes(w, h)[2]; if (y < b.t - 6 || x < b.l || x > b.r) return null; const i = Math.min(q.mid.length - 1, Math.floor((x - b.l) / (b.r - b.l) * model.out.d.post / 0.05)); return `${Math.round(i * 50)} to ${Math.round(i * 50 + 50)} ms<br>Recording <b>${q.real[i].toFixed(1)}</b> spikes per second<br>Model ${q.lo[i].toFixed(1)} to ${q.hi[i].toFixed(1)}`; },
  foot() { return ready() && !model.out.few ? `${legend(', with its 95% range')}<span>${S.res.neu.trials.labels.length > 1 ? esc(S.res.neu.trials.labels[this.data().c]) + ' trials. ' : ''}Averages use only trials the model never saw.</span>` : ''; },
};

// -------------------------------------------------------- inside the model
export const volts = {
  span: 1,
  draw(g, w, h) {
    if (blank(g, w, h)) return; const o = model.out; if (!o.volts) return none(g, w, h, 'Random firing has no voltage. Turn on “Builds up and leaks”.');
    const a = Math.max(0, Math.min(o.d.end - this.span, S.t - this.span / 2)), z = a + this.span, b = { l: 78, r: w - 12, t: 34, b: h - 32 }, X = (t) => b.l + (t - a) / this.span * (b.r - b.l); if (S.t > o.d.end) return none(g, w, h, `The model covers the first ${clock(o.d.end)}.`);
    const v = o.volts, i0 = Math.floor(a * 1000), i1 = Math.min(v.length, Math.ceil(z * 1000)); let lo = -0.5; for (let i = i0; i < i1; i++) lo = Math.min(lo, v[i], o.input[i]); lo = Math.max(lo, -2.5); const hi = 1.7, Y = (q) => b.b - (Math.max(lo, Math.min(hi, q)) - lo) / (hi - lo) * (b.b - b.t);
    axes(g, b, niceTicks(a, z, 4).filter((t) => X(t) < b.r - 14 && X(t) > b.l + 10), [0, 1], (t) => `${clock(t)}.${Math.floor((t % 1) * 10 + 1e-6)}`, (q) => (q ? 'threshold' : 'rest'), '', X, Y);
    marker(g, [[b.l, Y(1)], [b.r, Y(1)]]);
    g.save(); g.beginPath(); g.rect(b.l, 0, b.r - b.l, h); g.clip();
    const pts = (y) => { const out = []; for (let i = i0; i < i1; i++) out.push([X((i + 0.5) / 1000), Y(y[i])]); return out; }; line(g, pts(v), grey(), 1.4); line(g, pts(o.input), ink.trial);
    const ticks = (s, y0, y1, col) => { g.fillStyle = col; let p = 0, q = s.length; while (p < q) { const m = (p + q) >> 1; if (s[m] * M.TICK < a) p = m + 1; else q = m; } for (; p < s.length && s[p] * M.TICK < z; p++) g.fillRect(X(s[p] * M.TICK) - 0.8, y0, 1.6, y1 - y0); };
    ticks(o.sims[0], Y(1.65), Y(1), grey()); ticks(o.real, 8, 24, ink.neu); g.restore(); text(g, 'recorded', b.l - 6, 16, { align: 'right', color: ink.neu }); cursor(g, X(S.t), 4, b.b);
  },
  drag(dx, dy, w) { act.time(S.t - dx / (w - 90) * this.span); },
  foot: () => '<span><i class="key" style="background:var(--model)"></i>model voltage</span><span><i class="key" style="background:var(--trial-line)"></i>push from its input</span><span>The recording only has spike times. The voltage is the model’s, not a measurement.</span>',
};

// ---------------------------------------------------- gaps, both on one plot
export const both = {
  data() { const o = model.out; if (this.for === o) return this.v; this.for = o; const all = o.sims.map(M.gapShape), n = all[0].length, lo = [], hi = []; for (let b = 0; b < n; b++) { const v = all.map((q) => q[b]).sort((x, y) => x - y); lo.push(v[1]); hi.push(v[v.length - 2]); } return (this.v = { real: M.gapShape(o.real), lo, hi }); },
  draw(g, w, h) {
    if (blank(g, w, h)) return; const d = this.data(), n = d.real.length, b = { l: 40, r: w - 12, t: 10, b: h - 34 }, top = Math.max(...d.real, ...d.hi) * 1.05, X = (i) => b.l + i / n * (b.r - b.l), Y = (v) => b.b - v / top * (b.b - b.t), at = (m) => X((Math.log10(m) + 0.301) / 4.301 * n);
    axes(g, b, [1, 10, 100, 1000, 10000], niceTicks(0, top, 3), (m) => (m < 1000 ? `${m} ms` : `${m / 1000} s`), (v) => `${v}%`, 'gap to the next spike', (m) => Math.min(at(m), b.r - 8), Y);
    g.fillStyle = ink.neu; g.globalAlpha = 0.75; d.real.forEach((v, i) => g.fillRect(X(i), Y(v), Math.max(1, X(1) - X(0) - 0.5), b.b - Y(v))); g.globalAlpha = 1;
    g.beginPath(); for (let i = 0; i < n; i++) g.lineTo(X(i + 0.5), Y(d.hi[i])); for (let i = n - 1; i >= 0; i--) g.lineTo(X(i + 0.5), Y(d.lo[i])); g.closePath(); g.fillStyle = grey(); g.globalAlpha = 0.45; g.fill(); g.globalAlpha = 1; line(g, d.lo.map((v, i) => [X(i + 0.5), Y((v + d.hi[i]) / 2)]), grey(), 1.4);
  },
  hover(x, y, w) { if (!ready() || model.out.few) return null; const d = this.data(), n = d.real.length, i = Math.floor((x - 40) / (w - 52) * n); if (i < 0 || i >= n) return null; const e = (k) => 10 ** (k / n * 4.301 - 0.301), f = (m) => (m < 1000 ? `${m.toPrecision(2)} ms` : `${(m / 1000).toPrecision(2)} s`); return `${f(e(i))} to ${f(e(i + 1))}<br>Recording <b>${d.real[i].toFixed(1)}%</b><br>Model ${d.lo[i].toFixed(1)} to ${d.hi[i].toFixed(1)}%`; },
  foot: () => legend(', with the range of its runs'),
};
