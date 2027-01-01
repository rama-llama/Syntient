// The neuron views. Same shape as panels.js: draw(g, w, h), with optional hover, click and drag.
import { hex, rgb, theme } from './color.js?v=28';
import { niceTicks } from '../plot.js?v=28';
import { BAND, FONT, columns, form, yticks, LINE, ink, marker, rateUnit, upright, text, line, axes, cursor, raster, timeTicks, timeBox, timeHit, clock, num, pval, esc } from './panels.js?v=28';
import { result } from './choices.js?v=28';
import { SpikeArt } from './spikes-gl.js?v=28';
import { correlogram, jitterTest, findLinks } from './pairs.js?v=28';

// S is the shared state: the recording, the results and the time. What a card has chosen is this.my (see choices.js).
let S;
export function connect(state) { S = state; }
const N = () => S.info.neu, R = (my) => my.res.neu;   // R: the results this card's cables lead to
// One neuron's spikes. A card with a stretch of time plugged in only sees the ones inside it.
export function train(u, my) {
  const s = N().ticks.subarray(N().start[u], N().start[u + 1]), t = my?.stretch; if (!t) return s;
  const at = (v) => { let a = 0, z = s.length; while (a < z) { const m = (a + z) >> 1; if (s[m] < v) a = m + 1; else z = m; } return a; }; return s.subarray(at(t[0] / N().tick), at(t[1] / N().tick));
}
const trialsOf = (my) => (my.on('trials') ? R(my).trials : null);   // only when they're plugged in
const unitY = (g, t = rateUnit()) => text(g, t, 4, 7);
const unsure = (my) => result(my, `neu|${my.unit}${my.mark}`);   // from sure.py, once it has arrived
// Shading for the 95% interval of each bar
function limits(g, lo, hi, X, Y) { g.beginPath(); for (let i = 0; i < hi.length; i++) { g.lineTo(X(i), Y(hi[i])); g.lineTo(X(i + 1), Y(hi[i])); } for (let i = lo.length - 1; i >= 0; i--) { g.lineTo(X(i + 1), Y(lo[i])); g.lineTo(X(i), Y(lo[i])); } g.closePath(); g.fillStyle = ink.ink; g.globalAlpha = BAND; g.fill(); g.globalAlpha = 1; }
const most = (a) => { let m = 0; for (const v of a) if (v > m) m = v; return m; };
// A condition in words. A bare number or yes/no says nothing without the name of its column.
export const kind = (c, T) => { const l = T.labels[c]; return !T.title || T.angle ? l : /^(yes|no)$/.test(l) ? `${T.title}: ${l}` : l !== '' && !Number.isNaN(+l) ? `${T.title} ${l}` : l; };
export const zero = (T) => (T.at ? `seconds from ${T.at}` : 'seconds from start');
const ms = (x) => `${+x.toFixed(1)} ms`;

// Conditions: directions get a colour wheel, everything else evenly spaced hues
export function condColor(i, t) {
  const k = t.labels.length; if (k < 2) return ink.trial;
  const h = t.angle ? (t.angle[i] * (t.orientation ? 2 : 1) + 40) % 360 : (40 + i * 360 / k) % 360;
  return `oklch(${theme.condition.join(' ')} ${h})`;
}

// ---------------------------------------------------------------- row order
export const SORTS = { depth: 'By depth', rate: 'By firing rate', area: 'By area', prefers: 'By preferred condition' };
export function sorts(my) { const n = N(), out = ['rate']; if (n.depth.some((d) => d !== null)) out.unshift('depth'); if (new Set(n.area).size > 1) out.push('area'); if (R(my).tuning?.p && my.on?.('trials') !== false) out.push('prefers'); return out; }
// A few answers are kept, so two cards that look at different things don't undo each other's work
export function keep(map, key, make, most = 12) { if (map.has(key)) return map.get(key); const v = make(); map.set(key, v); if (map.size > most) map.delete(map.keys().next().value); return v; }
const memo = new Map();
const orderBy = (my) => { const all = sorts(my); return all.includes(my.sort) ? my.sort : all[0]; };   // the chosen order, if this card can still use it
const sorted = (my) => { const how = orderBy(my); return keep(memo, `${R(my).v},${how}`, () => sortBy(how, R(my))); };
export const order = (my) => sorted(my).o;
function sortBy(how, r) {
  const n = N(), d = (i) => n.depth[i] ?? 1e9, o = [...n.names.keys()], sel = (i) => r.tuning.q[i] < 0.05;
  o.sort({ depth: (a, b) => d(a) - d(b), rate: (a, b) => r.rate[b] - r.rate[a], area: (a, b) => n.area[a].localeCompare(n.area[b]) || d(a) - d(b), prefers: (a, b) => sel(b) - sel(a) || r.tuning.best[a] - r.tuning.best[b] || r.rate[b] - r.rate[a] }[how]);
  const row = []; o.forEach((u, k) => { row[u] = k; }); return { o, row };
}
const rowOf = (my, u) => sorted(my).row[u];

// Coloured strip showing when each trial ran
function trialStrip(g, my, b, X, a, z) { const t = trialsOf(my); if (!t) return; for (let i = 0; i < t.start.length; i++) { if (t.stop[i] < a || t.start[i] > z) continue; const x = Math.max(b.l, X(t.start[i])), q = Math.min(b.r, X(t.stop[i])); g.fillStyle = condColor(t.cond[i], t); g.fillRect(x, b.t - 8, Math.max(q - x, 1), 5); } }
function none(g, w, h, s) { text(g, s, w / 2, h / 2, { align: 'center', max: w - 20 }); }

// ------------------------------------------------------------------- raster
let art = null, artFor = null;
export const spikes = {
  span() { return this.my.span === 'all' ? N().duration : Math.min(this.my.span, N().duration); },
  range() { const L = this.span(), a = Math.max(0, Math.min(N().duration - L, S.t - L / 2)); return [a, a + L]; },
  box(w, h) { return { l: 0, r: w, t: 12, b: h - 24 }; },
  draw(g, w, h) {
    const n = N(), b = this.box(w, h), [a, z] = this.range(), X = (t) => b.l + (t - a) / (z - a) * (b.r - b.l), o = order(this.my), d = this.px || 1;
    if (artFor !== n) { try { art?.free(); art = new SpikeArt(n.ticks, n.start); } catch (e) { console.warn(e); art = null; } artFor = n; }
    const T = trialsOf(this.my); if (T && z - a <= 120) { g.fillStyle = ink.grid; T.start.forEach((s, i) => { const l = Math.max(b.l, X(s)), r = Math.min(b.r, X(T.stop[i])); if (r > l) g.fillRect(l, b.t, r - l, b.b - b.t); }); }   // shaded while a trial runs
    const y = rowOf(this.my, this.my.unit), rh = (b.b - b.t) / o.length; g.fillStyle = ink.pick; g.fillRect(b.l, b.t + y * rh - (rh < 3 ? 1 : 0), b.r - b.l, Math.max(rh, 3));
    if (art) {
      const look = new Float32Array(o.length * 4), [base, me, mate] = [ink.quiet, ink.neu, ink.mate].map((q) => hex(q).map((x) => x / 255));
      o.forEach((u, k) => look.set([k, ...(u === this.my.unit ? me : S.showMate && u === this.my.mate ? mate : base)], u * 4));
      g.imageSmoothingEnabled = false; g.drawImage(art.draw(Math.round((b.r - b.l) * d), Math.round((b.b - b.t) * d), Math.round(a / n.tick), Math.round((z - a) / n.tick), look, this.my.unit, d / (devicePixelRatio || 1)), b.l, b.t, b.r - b.l, b.b - b.t);
    } else none(g, w, h, 'This view needs 3D graphics (WebGL), which is turned off in this browser.');
    trialStrip(g, this.my, b, X, a, z); axes(g, b, timeTicks(a, z, Math.max(3, w / 80)).filter((t) => X(t) > 16 && X(t) < w - 16), [], clock, null, '', X, null); cursor(g, X(S.t), b.t, b.b);
  },
  unit(y, h) { const b = this.box(9, h), o = order(this.my), i = Math.floor((y - b.t) / (b.b - b.t) * o.length); return o[i] ?? -1; },
  hover(x, y, w, h) { const u = this.unit(y, h), b = this.box(w, h), [a, z] = this.range(); if (u < 0 || x < b.l || x > b.r) return null; const t = a + (x - b.l) / (b.r - b.l) * (z - a), T = trialsOf(this.my), k = T ? T.start.findIndex((s, i) => t >= s && t <= T.stop[i]) : -1; return `<b>${esc(N().names[u])}</b>${N().area[u] ? ', ' + esc(N().area[u]) : ''}<br>${num(R(this.my).rate[u], 1)} spikes per second${k >= 0 && T.title ? `<br>${esc(T.title)}: ${esc(T.labels[T.cond[k]])}` : ''}`; },
  click(x, y, w, h) { const u = this.unit(y, h); if (u >= 0) this.my.act.unit(u); },
  drag(dx, dy, w) { this.my.act.time(S.t - dx / w * this.span()); },
};

// -------------------------------------------------------------- firing rate
const smoothCache = {};
export const rate = {
  curve(u) {
    const key = `${R(this.my).v},${u},${this.my.tune('smooth')}`; if (smoothCache[key]) return smoothCache[key]; for (const k of Object.keys(smoothCache)) if (!k.startsWith(R(this.my).v + ',')) delete smoothCache[k];
    const D = N().duration, n = Math.min(1200, Math.max(60, Math.round(D / 0.25))), step = D / n, c = new Float64Array(n), q = train(u), out = new Float64Array(n), sd = Math.max(1, this.my.tune('smooth') / step), r = Math.ceil(3 * sd);
    for (const t of q) c[Math.min(n - 1, Math.floor(t * N().tick / step))]++;
    for (let i = 0; i < n; i++) { let s = 0, k = 0; for (let j = -r; j <= r; j++) if (i + j >= 0 && i + j < n) { const e = Math.exp(-0.5 * (j / sd) ** 2); s += e * c[i + j]; k += e; } out[i] = s / k / step; }
    return (smoothCache[key] = { y: out, step });
  },
  draw(g, w, h) {
    unitY(g); const b = { ...timeBox(w, h, 38), t: 20 }, { y, step } = this.curve(this.my.unit), c = unsure(this.my)?.curve, top = Math.max(most(y), c ? most(c.hi) : 0, 1), X = (t) => b.l + t / S.duration * (b.r - b.l), { Y, lo, hi } = upright(b, top * 1.05, top);
    const bar = form('lines') === 'bars'; axes(g, b, timeTicks(0, S.duration, Math.max(3, w / 70)), yticks(lo, hi, Math.max(2, h / 45)), clock, String, '', X, Y); trialStrip(g, this.my, { ...b, t: b.t + 4 }, X, 0, S.duration);
    if (c) { g.beginPath(); c.hi.forEach((v, i) => g.lineTo(X((i + 0.5) * step), Y(v))); for (let i = c.lo.length - 1; i >= 0; i--) g.lineTo(X((i + 0.5) * step), Y(c.lo[i])); g.closePath(); g.fillStyle = ink.neu; g.globalAlpha = BAND; g.fill(); g.globalAlpha = 1; }
    const at = Array.from(y, (v, i) => [X((i + 0.5) * step), Y(v)]); bar ? columns(g, at, b.b, ink.neu) : line(g, at, ink.neu); cursor(g, X(S.t), b.t, b.b);
  },
  hover(x, y, w) { const t = timeHit(x, w, 38); if (t === null) return null; const c = this.curve(this.my.unit), i = Math.min(c.y.length - 1, Math.floor(t / c.step)); return `${clock(t)}<br><b>${c.y[i].toFixed(1)}</b> spikes per second${unsure(this.my) ? `<br>95% interval ${unsure(this.my).curve.lo[i].toFixed(1)} to ${unsure(this.my).curve.hi[i].toFixed(1)}` : ''}`; },
  click(x, y, w) { const t = timeHit(x, w, 38); if (t !== null) this.my.act.time(t); }, scrub: true,
};

// ------------------------------------------------------- population heatmap
export const population = {
  draw(g, w, h) {
    const p = R(this.my).pop, [n, nt] = p.shape, o = order(this.my), b = timeBox(w, h, 14), X = (t) => b.l + t / S.duration * (b.r - b.l), e = X(N().duration) - X(0);
    b.t += 6; const pic = raster(this.pic ??= {}, [R(this.my).v, orderBy(this.my), theme.id].join(), nt, n, (d) => { for (let i = 0; i < n; i++) for (let t = 0; t < nt; t++) { const c = rgb('div', p[o[i] * nt + t] / 3), k = (i * nt + t) * 4; d[k] = c[0]; d[k + 1] = c[1]; d[k + 2] = c[2]; d[k + 3] = 255; } });
    g.imageSmoothingEnabled = nt > e; g.drawImage(pic, b.l, b.t, e, b.b - b.t); trialStrip(g, this.my, b, X, 0, S.duration); axes(g, b, timeTicks(0, S.duration, Math.max(3, w / 70)), [], clock, null, '', X, null);
    const u = (b.b - b.t) / n, z = Math.max(u, 3); g.strokeStyle = ink.ink; g.lineWidth = 1.5; g.strokeRect(b.l, b.t + (rowOf(this.my, this.my.unit) + 0.5) * u - z / 2, e, z); cursor(g, X(S.t), b.t, b.b);
  },
  unit(y, h) { const i = Math.floor((y - 16) / (h - 50) * order(this.my).length); return order(this.my)[i] ?? -1; },
  hover(x, y, w, h) { const t = timeHit(x, w, 14), u = this.unit(y, h), p = R(this.my).pop, nt = p.shape[1]; return t === null || u < 0 || t > N().duration ? null : `<b>${esc(N().names[u])}</b>, ${clock(t)}<br>${num(p[u * nt + Math.min(nt - 1, Math.floor(t / R(this.my).step))], 1)} SD from its average`; },
  click(x, y, w, h) { const t = timeHit(x, w, 14), u = this.unit(y, h); if (t !== null && u >= 0) { this.my.act.unit(u); this.my.act.time(t); } },
};

// ---------------------------------------------------- response to a stimulus
export const response = {
  best() { return Math.max(0, R(this.my).trials.labels.indexOf(this.my.pickedType)); },      // the type along the cable, or the one it prefers
  boxes(w, h) { const m = Math.round((h - 48) * 0.5); return [{ l: 44, r: w - 12, t: 8, b: 8 + m }, { l: 44, r: w - 12, t: 26 + m, b: h - 32 }]; },
  draw(g, w, h) {
    const q = result(this.my, `resp|${this.my.unit}${this.my.mark}`); if (!q) return none(g, w, h, 'Working…');
    const T = R(this.my).trials, [a, b] = this.boxes(w, h), X = (t) => b.l + (t + q.pre) / (q.pre + q.post) * (b.r - b.l), k = T.labels.length, best = this.best(), one = this.my.respShow === 'best' && k > 1, nb = q.times.length;
    g.fillStyle = ink.grid; g.fillRect(X(0), a.t, X(Math.min(q.length, q.post)) - X(0), b.b - a.t);
    // each trial's spikes, grouped by condition
    const rows = []; for (let c = 0; c < k; c++) T.cond.forEach((v, i) => { if (v === c) rows.push(i); });
    const rh = (a.b - a.t) / rows.length, s = train(this.my.unit, this.my), tick = N().tick; let j0;
    rows.forEach((i, r) => {
      const t0 = T.start[i], lo = (t0 - q.pre) / tick, hi = (t0 + q.post) / tick; let p = 0, z = s.length; while (p < z) { const m = (p + z) >> 1; if (s[m] < lo) p = m + 1; else z = m; } j0 = p;
      g.fillStyle = one && T.cond[i] !== best ? ink.axis : one ? ink.trial : condColor(T.cond[i], T); g.globalAlpha = one && T.cond[i] !== best ? 0.55 : 1;
      for (let j = j0; j < s.length && s[j] < hi; j++) g.fillRect(X(s[j] * tick - t0) - 0.6, a.t + r * rh, 1.3, Math.max(rh * 0.9, 1));
    }); g.globalAlpha = 1;
    text(g, String(rows.length), a.l - 6, a.t + 6, { align: 'right' }); text(g, 'trials', a.l - 6, a.t + 20, { align: 'right' }); text(g, rateUnit(), 4, b.t - 7);
    let top = 1; for (let c = 0; c < k; c++) for (let i = 0; i < nb; i++) top = Math.max(top, one && c === best && Number.isFinite(q.hi[c * nb + i]) ? q.hi[c * nb + i] : q.mean[c * nb + i]);
    const { Y, lo, hi } = upright(b, top * 1.05, top), pts = (m, c) => Array.from({ length: nb }, (_, i) => [X(q.times[i]), Y(m[c * nb + i])]);
    axes(g, b, niceTicks(-q.pre, q.post, Math.max(3, w / 80)), yticks(lo, hi, 3), (t) => String(+t.toFixed(2)).replace('-', '−'), String, zero(T), X, Y);
    if (one) {
      const rest = Array.from({ length: nb }, (_, i) => { let m = 0; for (let c = 0; c < k; c++) if (c !== best) m += q.mean[c * nb + i]; return [X(q.times[i]), Y(m / (k - 1))]; }); line(g, rest, ink.axis, 1.5);
      const col = ink.trial; if (form('lines') === 'bars') columns(g, pts(q.mean, best), b.b, col, pts(q.lo, best), pts(q.hi, best)); else { if (Number.isFinite(q.lo[best * nb])) { g.beginPath(); pts(q.hi, best).forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); pts(q.lo, best).reverse().forEach(([x, y]) => g.lineTo(x, y)); g.closePath(); g.globalAlpha = 0.25; g.fillStyle = col; g.fill(); g.globalAlpha = 1; } line(g, pts(q.mean, best), col); }
    } else for (let c = 0; c < k; c++) line(g, pts(q.mean, c), condColor(c, T), k > 1 ? 1.75 : LINE);
    marker(g, [[X(0), a.t], [X(0), b.b]]);
  },
  hover(x, y, w, h) { const q = result(this.my, `resp|${this.my.unit}${this.my.mark}`), [, b] = this.boxes(w, h); if (!q || y < b.t - 6 || x < b.l || x > b.r) return null; const nb = q.times.length, i = Math.min(nb - 1, Math.floor((x - b.l) / (b.r - b.l) * nb)), c = this.best(), at = c * nb + i, T = R(this.my).trials; return `${ms(q.times[i] * 1e3)}${T.labels.length > 1 ? ', ' + esc(kind(c, T)) : ''}<br><b>${q.mean[at].toFixed(1)}</b> spikes per second${Number.isFinite(q.lo[at]) ? `<br>95% interval ${q.lo[at].toFixed(1)} to ${q.hi[at].toFixed(1)}` : ''}`; },
};

// ------------------------------------------------------------- tuning curve
export const tuning = {
  draw(g, w, h) {
    const t = R(this.my).tuning, T = R(this.my).trials, k = T.labels.length, u = this.my.unit, b = { l: 40, r: w - 14, t: 18, b: h - 36 }, wrap = T.angle && !T.orientation && k > 2 && Math.abs(360 - (T.angle[k - 1] + T.angle[1] - T.angle[0]) - T.angle[0]) < 1;
    const idx = [...Array(k).keys(), ...(wrap ? [0] : [])], at = (m, c) => m[u * k + c], ends = idx.map((c) => Math.max(at(t.mean, c), at(t.hi, c) || 0)), top = Math.max(...ends, t.base[u] || 0, 0.5);
    const X = (i) => b.l + (i + 0.5) / idx.length * (b.r - b.l), { Y, lo, hi } = upright(b, top * 1.08, top), skip = Math.ceil(idx.length * 42 / (b.r - b.l));
    axes(g, b, [...idx.keys()].filter((i) => i % skip === 0), yticks(lo, hi, Math.max(2, h / 50)), (i) => T.labels[idx[i]], String, T.title, X, Y);
    unitY(g); if (t.base[u] !== null) marker(g, [[b.l, Y(t.base[u])], [b.r, Y(t.base[u])]]);
    const num_ = T.angle || T.labels.every((l) => l !== '' && !Number.isNaN(+l)); const col = form('dots') === 'bars'; if (col) columns(g, idx.map((c, i) => [X(i), Y(at(t.mean, c))]), b.b, ink.trial, idx.map((c, i) => [X(i), Y(at(t.lo, c))]), idx.map((c, i) => [X(i), Y(at(t.hi, c))])); else if (num_) line(g, idx.map((c, i) => [X(i), Y(at(t.mean, c))]), ink.trial);
    if (!col) idx.forEach((c, i) => { const x = X(i); if (Number.isFinite(at(t.lo, c))) line(g, [[x, Y(at(t.lo, c))], [x, Y(at(t.hi, c))]], ink.trial, 1.5); g.beginPath(); g.arc(x, Y(at(t.mean, c)), c === t.best[u] ? 5 : 3.5, 0, 7); g.fillStyle = ink.trial; g.fill(); g.strokeStyle = ink.plot; g.lineWidth = 1; g.stroke(); });
    const mine = T.labels.indexOf(this.my.cond); if (mine >= 0) { g.beginPath(); g.arc(X(mine), Y(at(t.mean, mine)), 9, 0, 7); g.strokeStyle = ink.ink; g.lineWidth = 2; g.stroke(); }   // the type chosen here, to send along a cable
    this.X = X; this.idx = idx; this.b = b;
  },
  click(x) { if (!this.idx || x < this.b.l || x > this.b.r) return; this.my.act.type(R(this.my).trials.labels[this.idx[Math.min(this.idx.length - 1, Math.floor((x - this.b.l) / (this.b.r - this.b.l) * this.idx.length))]]); },
  hover(x) { if (!this.idx || x < this.b.l || x > this.b.r) return null; const i = Math.min(this.idx.length - 1, Math.floor((x - this.b.l) / (this.b.r - this.b.l) * this.idx.length)), c = this.idx[i], t = R(this.my).tuning, T = R(this.my).trials, q = this.my.unit * T.labels.length + c; return `${esc(kind(c, T))}<br><b>${t.mean[q].toFixed(1)}</b> spikes per second${Number.isFinite(t.lo[q]) ? `<br>95% interval ${t.lo[q].toFixed(1)} to ${t.hi[q].toFixed(1)}` : ''}`; },
};

// --------------------------------------------------- gaps, rhythm, two cells
function bars(g, b, vals, X, Y, color) { const bw = Math.max(1, X(1) - X(0) - 0.5); g.fillStyle = typeof color === 'string' ? color : ink.neu; vals.forEach((v, i) => { if (typeof color === 'function') g.fillStyle = color(i); g.fillRect(X(i), Y(v), bw, b.b - Y(v)); }); }
export const gaps = {
  data(my) { const s = train(my.unit, my), n = 60, c = new Float64Array(n), lo = Math.log10(0.5), hi = 4; let k = 0; for (let i = 1; i < s.length; i++) { const x = (Math.log10((s[i] - s[i - 1]) * N().tick * 1e3 + 1e-9) - lo) / (hi - lo) * n; if (x < n) c[Math.max(0, Math.floor(x))]++; k++; } return { c: c.map((v) => v / k * 100), lo, hi, n }; },
  draw(g, w, h) {
    const d = this.data(this.my), e = unsure(this.my)?.gaps, b = { l: 40, r: w - 12, t: 10, b: h - 34 }, top = Math.max(...d.c, e ? most(e.hi) : 0, 0.1), X = (i) => b.l + i / d.n * (b.r - b.l), { Y, lo, hi } = upright(b, top * 1.05, top), at = (m) => X((Math.log10(m) - d.lo) / (d.hi - d.lo) * d.n);
    g.fillStyle = ink.fast; g.fillRect(b.l, b.t, at(this.my.tune('refractory')) - b.l, b.b - b.t);
    axes(g, b, [1, 10, 100, 1000, 10000], yticks(lo, hi, 3), (m) => (m < 1000 ? `${m} ms` : `${m / 1000} s`), (v) => `${v}%`, 'gap to the next spike (logarithmic)', (m) => Math.min(at(m), b.r - 8), Y); form('bars') === 'bars' ? bars(g, b, d.c, X, Y) : line(g, Array.from(d.c, (v, i) => [X(i + 0.5), Y(v)]), ink.neu); if (e) limits(g, e.lo, e.hi, X, Y);
  },
  hover(x, y, w) { const d = this.data(this.my), i = Math.floor((x - 40) / (w - 52) * d.n); if (i < 0 || i >= d.n) return null; const e = (k) => 10 ** (d.lo + k / d.n * (d.hi - d.lo)), f = (m) => (m < 1000 ? `${m.toPrecision(2)} ms` : `${(m / 1000).toPrecision(2)} s`); return `${f(e(i))} to ${f(e(i + 1))}<br><b>${d.c[i].toFixed(1)}%</b> of gaps${unsure(this.my) ? `<br>95% interval ${unsure(this.my).gaps.lo[i].toFixed(1)} to ${unsure(this.my).gaps.hi[i].toFixed(1)}%` : ''}`; },
};
const lagAxes = (g, b, half, X, Y, top, low = 0) => axes(g, b, [-half, -half / 2, 0, half / 2, half], yticks(low, top, 3), (v) => (v < 0 ? '−' : '') + Math.abs(v), String, 'ms', X, Y);
const autoc = new Map();
export const rhythm = {
  data() { const half = this.my.acg, step = half > 100 ? 5 : 1, s = train(this.my.unit, this.my); return keep(autoc, `${R(this.my).v},${this.my.unit},${half}`, () => ({ c: Array.from(correlogram(s, s, Math.round(step / 1e3 / N().tick), half / step, true), (v) => v / s.length / (step / 1e3)), half, step })); },
  draw(g, w, h) { unitY(g); const d = this.data(), e = unsure(this.my)?.delays[this.my.acg], n = d.c.length, b = { l: 40, r: w - 12, t: 18, b: h - 34 }, top = Math.max(...d.c, e ? most(e.hi) : 0, 1), U = (i) => b.l + i / n * (b.r - b.l), { Y, lo, hi } = upright(b, top * 1.05, top); lagAxes(g, b, d.half, (v) => Math.max(b.l + 8, Math.min(b.r - 8, U(v / d.step + (n - 1) / 2 + 0.5))), Y, hi, lo); form('bars') === 'bars' ? bars(g, b, d.c, U, Y) : line(g, d.c.map((v, i) => [U(i + 0.5), Y(v)]), ink.neu); if (e) limits(g, e.lo, e.hi, U, Y); marker(g, [[b.l, Y(R(this.my).rate[this.my.unit])], [b.r, Y(R(this.my).rate[this.my.unit])]], ink.ink); },
  hover(x, y, w) { const d = this.data(), i = Math.floor((x - 40) / (w - 52) * d.c.length), v = (i - (d.c.length - 1) / 2) * d.step; return i < 0 || i >= d.c.length ? null : `${Math.abs(v)} ms ${v < 0 ? 'before' : 'after'} a spike<br><b>${d.c[i].toFixed(1)}</b> spikes per second${unsure(this.my) && v ? `<br>95% interval ${unsure(this.my).delays[this.my.acg].lo[i].toFixed(1)} to ${unsure(this.my).delays[this.my.acg].hi[i].toFixed(1)}` : ''}`; },
};
const pairc = new Map();
// Bars are half a millisecond wide, or the nearest whole number of the file's own clock steps. Bars that hold different numbers
// of steps would go up and down by themselves, and look like timing. ms: how wide a bar is. half: bars on each side.
export function pairGrid({ tick, grid }, wide = 0.01) {
  if (!grid) return { ms: 0.5, half: 50, step: Math.round(5e-4 / tick), window: Math.round(wide / tick), to: (s) => s };
  const u = grid / tick, step = Math.max(1, Math.round(5e-4 / grid)), ms = step * grid * 1e3;
  return { ms, half: Math.round(25 / ms), step, window: Math.max(2, Math.round(wide / grid)), to: (s, first) => { const off = first - Math.floor(first / u) * u; return Int32Array.from(s, (t) => Math.round((t - off) / u)); } };
}
const windowOf = (my) => (my.view === 'pair' ? my.tune('window') : 10);
export const pairTest = (a, b, my) => keep(pairc, `${R(my).v},${a},${b},${windowOf(my)}`, () => { const q = pairGrid(N(), windowOf(my) / 1e3), f = N().ticks[0], x = q.to(train(a, my), f), y = q.to(train(b, my), f); return { ...jitterTest(x, y, q.step, q.half, q.window, x.length > 30000 ? 200 : 1000, 1, Math.max(1, Math.round(5 / q.ms))), ms: q.ms, half: q.half }; });
// Is this pair probably one neuron, listed twice? Then its share of matching spikes, or 0
export const twin = (a, b) => (N().twins || []).find(([x, y]) => (x === a && y === b) || (x === b && y === a))?.[2] || 0;
export const apart = (a, b) => !!(N().twins || []).find(([x, y]) => (x === a && y === b) || (x === b && y === a))?.[3];        // far from each other, so noise and not one neuron
export const pair = {
  data() { return pairTest(this.my.unit, this.my.mate, this.my); },
  draw(g, w, h) {
    if (this.my.mate < 0 || this.my.mate === this.my.unit) return none(g, w, h, 'Choose a second neuron, on the left or under ⋯.');
    const d = this.data(), n = 2 * d.half + 1, k = train(this.my.unit, this.my).length * d.ms / 1e3, b = { l: 44, r: w - 12, t: 18, b: h - 34 }, top = Math.max(...d.count, ...d.hi, 1) / k, X = (i) => b.l + i / n * (b.r - b.l), up = upright(b, top * 1.05, top), Y = (v) => up.Y(v / k), bw = X(1) - X(0);
    unitY(g); lagAxes(g, b, 25, (v) => Math.max(b.l + 8, Math.min(b.r - 8, X(v / d.ms + d.half + 0.5))), (v) => Y(v * k), up.hi);
    g.beginPath(); for (let i = 0; i < n; i++) { g.lineTo(X(i), Y(d.hi[i])); g.lineTo(X(i + 1), Y(d.hi[i])); } for (let i = n - 1; i >= 0; i--) { g.lineTo(X(i + 1), Y(d.lo[i])); g.lineTo(X(i), Y(d.lo[i])); } g.closePath(); g.fillStyle = ink.mate; g.globalAlpha = BAND; g.fill(); g.globalAlpha = 1;
    d.count.forEach((v, i) => { g.fillStyle = v > d.hi[i] || v < d.lo[i] ? ink.neu : ink.axis; g.fillRect(X(i), Y(v), Math.max(1, bw - 0.5), b.b - Y(v)); });
    line(g, Array.from(d.mean, (v, i) => [X(i + 0.5), Y(v)]), ink.mate, 1.5); marker(g, [[X(d.half + 0.5), b.t], [X(d.half + 0.5), b.b]]);
  },
  hover(x, y, w) { if (this.my.mate < 0) return null; const d = this.data(), n = 2 * d.half + 1, i = Math.floor((x - 44) / (w - 56) * n); if (i < 0 || i >= n) return null; const v = +((i - d.half) * d.ms).toFixed(2); return `${Math.abs(v)} ms ${v < 0 ? 'before' : 'after'} ${esc(N().names[this.my.unit])}<br><b>${d.count[i]}</b> spikes, ${d.lo[i].toFixed(0)} to ${d.hi[i].toFixed(0)} expected by chance`; },
};

// -------------------------------------------------------- possible links
const linkc = new Map();
export const MOST = 300;
export const WORK = 3e8;          // pairs of spikes within 50 ms of each other. About three seconds' worth
const below = (t, v) => { let a = 0, b = t.length; while (a < b) { const m = (a + b) >> 1; if (t[m] < v) a = m + 1; else b = m; } return a; };
const train0 = (us, my) => us.reduce((m, u) => Math.min(m, train(u, my)[0] ?? Infinity), Infinity), stretchOf = (my) => R(my).duration;
export const linkData = (my) => keep(linkc, R(my).v, () => {
  const r = R(my), busy = [...N().names.keys()].sort((a, b) => r.rate[b] - r.rate[a]).slice(0, MOST).sort((a, b) => a - b), from = new Int32Array(busy.length + 1); busy.forEach((u, i) => { from[i + 1] = from[i] + train(u, my).length; });
  // Very dense recordings would freeze the page for a minute or more, so only as much as fits in a few seconds is used. The module says how much
  const long = stretchOf(my), part = Math.min(1, WORK / Math.max(1, from[busy.length] ** 2 / long * 0.05)), cut = part < 0.95 ? train0(busy, my) + long * part / N().tick : Infinity, some = busy.map((u) => { const t = train(u, my); return cut === Infinity ? t : t.subarray(0, below(t, cut)); }); some.forEach((t, i) => { from[i + 1] = from[i] + t.length; });
  const all = new Int32Array(from[busy.length]); some.forEach((t, i) => all.set(t, from[i])); const p = findLinks(all, from, N().tick).map((q) => ({ ...q, a: busy[q.a], b: busy[q.b] }));
  return { all: p, twins: p.filter((q) => q.q < 0.05 && q.a < q.b && twin(q.a, q.b)).length, found: p.filter((q) => q.q < 0.05 && !twin(q.a, q.b)).sort((x, y) => x.q - y.q), tested: p.length, units: busy.length, used: cut === Infinity ? null : [long * part, long] };
}, 4);
export const links = {
  data() { return linkData(this.my); },
  pts(w, h) { const o = order(this.my), r = Math.min(w / 2 - 58, h / 2 - 26), p = []; o.forEach((u, i) => { const a = (i + 0.5) / o.length * 2 * Math.PI; p[u] = [w / 2 + Math.sin(a) * r, h / 2 - Math.cos(a) * r, a]; }); return p; },
  mid(a, b, w, h) { return [(a[0] + b[0]) / 2 * 0.45 + w / 2 * 0.55, (a[1] + b[1]) / 2 * 0.45 + h / 2 * 0.55]; },
  draw(g, w, h) {
    const p = this.pts(w, h), { found } = this.data(), on = new Set(found.flatMap((r) => [r.a, r.b])), col = (r) => (r.up ? ink.neu : ink.fmri);
    for (const r of found) {
      const a = p[r.a], b = p[r.b], m = this.mid(a, b, w, h), me = r.a === this.my.unit && r.b === this.my.mate; g.strokeStyle = g.fillStyle = col(r); g.lineWidth = me ? 3.5 : 1.75; g.beginPath(); g.moveTo(a[0], a[1]); g.quadraticCurveTo(m[0], m[1], b[0], b[1]); g.stroke();
      const t = Math.atan2(b[1] - m[1], b[0] - m[0]), x = b[0] - Math.cos(t) * 7, y = b[1] - Math.sin(t) * 7; g.beginPath(); if (r.up) { g.moveTo(x, y); g.lineTo(x - 9 * Math.cos(t - 0.45), y - 9 * Math.sin(t - 0.45)); g.lineTo(x - 9 * Math.cos(t + 0.45), y - 9 * Math.sin(t + 0.45)); g.closePath(); g.fill(); } else { g.lineWidth = 3; g.moveTo(x - 6 * Math.sin(t), y + 6 * Math.cos(t)); g.lineTo(x + 6 * Math.sin(t), y - 6 * Math.cos(t)); g.stroke(); }
    }
    // With many neurons, names that would land on another are left out. Hovering still shows them
    const put = [], room = (x, y) => { if (put.some(([p, q]) => Math.abs(p - x) < 46 && Math.abs(q - y) < 13)) return false; put.push([x, y]); return true; }; for (const u of [this.my.unit, this.my.mate]) if (p[u]) room(p[u][0], p[u][1]);
    p.forEach(([x, y, a], u) => { const sel = u === this.my.unit || u === this.my.mate; g.beginPath(); g.arc(x, y, sel ? 6 : on.has(u) ? 4.5 : 3, 0, 7); g.fillStyle = u === this.my.unit ? ink.neu : u === this.my.mate ? ink.mate : ink.axis; g.fill(); if (sel || (on.has(u) && room(x, y))) text(g, N().names[u], x + Math.sin(a) * 10, y - Math.cos(a) * 12, { align: Math.sin(a) > 0.25 ? 'left' : Math.sin(a) < -0.25 ? 'right' : 'center', color: sel ? ink.ink : ink.t2, font: sel ? 'bold ' + FONT : FONT }); });
  },
  near(x, y, w, h) { const p = this.pts(w, h); let b = null, m = 90; for (const r of this.data().found) { const c = this.mid(p[r.a], p[r.b], w, h); for (let t = 0.1; t < 0.95; t += 0.05) { const q = [0, 1].map((k) => (1 - t) ** 2 * p[r.a][k] + 2 * t * (1 - t) * c[k] + t * t * p[r.b][k]), d = (q[0] - x) ** 2 + (q[1] - y) ** 2; if (d < m) { m = d; b = r; } } } return b; },
  dot(x, y, w, h) { let b = -1, m = 100; this.pts(w, h).forEach((q, u) => { const d = (q[0] - x) ** 2 + (q[1] - y) ** 2; if (d < m) { m = d; b = u; } }); return b; },
  hover(x, y, w, h) { const u = this.dot(x, y, w, h); if (u >= 0) return `<b>${esc(N().names[u])}</b>${N().area[u] ? ', ' + esc(N().area[u]) : ''}`; const r = this.near(x, y, w, h); return r && `<b>${esc(N().names[r.a])} → ${esc(N().names[r.b])}</b><br>${r.up ? 'more' : 'fewer'} spikes about ${r.delay} ms later<br>${num(Math.abs(r.gain) * 100, 1)} ${r.up ? 'extra' : 'missing'} per 100 spikes, adjusted p ${pval(r.q)}`; },
  click(x, y, w, h) { const u = this.dot(x, y, w, h); if (u >= 0) return this.my.act.unit(u); const r = this.near(x, y, w, h); if (r) this.my.act.pair(r.a, r.b); },
};

// --------------------------------------------------------- shape and types
export const shape = {
  draw(g, w, h) {
    const n = N(), len = n.waves.shape[1], u = this.my.unit, at = (a, i) => a[u * len + i], f = n.wave_fs || null, b = { l: 44, r: w - 12, t: 18, b: h - 34 }; unitY(g, n.wave_unit || 'height (the file gives no unit)'); let lo = 0, hi = 0; for (let i = 0; i < len; i++) { const s = n.wave_sd ? at(n.wave_sd, i) : 0; lo = Math.min(lo, at(n.waves, i) - s); hi = Math.max(hi, at(n.waves, i) + s); }
    const X = (i) => b.l + i / (len - 1) * (b.r - b.l), Y = (v) => b.t + (hi - v) / (hi - lo || 1) * (b.b - b.t), T = f ? (len - 1) / f * 1e3 : len - 1;
    axes(g, b, niceTicks(0, T, 4), niceTicks(lo, hi, 4), String, (v) => num(v, hi - lo < 8 ? 1 : 0), f ? 'ms' : 'samples', (t) => X(t / T * (len - 1)), Y);
    if (n.wave_sd) { g.beginPath(); for (let i = 0; i < len; i++) g.lineTo(X(i), Y(at(n.waves, i) + at(n.wave_sd, i))); for (let i = len - 1; i >= 0; i--) g.lineTo(X(i), Y(at(n.waves, i) - at(n.wave_sd, i))); g.closePath(); g.globalAlpha = BAND; g.fillStyle = ink.neu; g.fill(); g.globalAlpha = 1; }
    line(g, Array.from({ length: len }, (_, i) => [X(i), Y(at(n.waves, i))]), ink.neu);
  },
};
export const types = {
  pts(w, h) { const r = R(this.my), b = { l: 44, r: w - 14, t: 12, b: h - 36 }, W = r.width.filter((v) => v !== null), hx = Math.max(1, ...W) * 1.06, ys = r.rate.map((v) => Math.log10(Math.max(v, 0.02))), lo = Math.floor(Math.min(...ys)), hi = Math.max(lo + 1, Math.max(...ys) + 0.1); return { b, hx, lo, hi, X: (v) => b.l + v / hx * (b.r - b.l), Y: (v) => b.b - (Math.log10(Math.max(v, 0.02)) - lo) / (hi - lo) * (b.b - b.t) }; },
  draw(g, w, h) {
    const q = this.pts(w, h), r = R(this.my), ys = []; for (let e = q.lo; e <= q.hi; e++) for (const m of [1, 3]) if (Math.log10(m * 10 ** e) <= q.hi) ys.push(m * 10 ** e);
    axes(g, q.b, niceTicks(0, q.hx, 4), ys, String, (v) => String(+v.toPrecision(1)), 'trough to peak, ms', q.X, q.Y); marker(g, [[q.X(0.4), q.b.t], [q.X(0.4), q.b.b]]); text(g, 'narrow', q.X(0.4) - 6, q.b.t + 6, { align: 'right' }); text(g, 'broad', q.X(0.4) + 6, q.b.t + 6);
    const dots = [...r.width.keys()].filter((u) => r.width[u] !== null && u !== this.my.unit); if (r.width[this.my.unit] !== null) dots.push(this.my.unit);
    const e = unsure(this.my); if (e?.width) { const x = q.X(r.width[this.my.unit]), y = q.Y(r.rate[this.my.unit]); line(g, [[q.X(Math.min(e.width.lo, q.hx)), y], [q.X(Math.min(e.width.hi, q.hx)), y]], ink.ink, 1.5); line(g, [[x, q.Y(e.rate.lo)], [x, q.Y(e.rate.hi)]], ink.ink, 1.5); }
    for (const u of dots) { const me = u === this.my.unit; g.beginPath(); g.arc(q.X(r.width[u]), q.Y(r.rate[u]), me ? 7 : 4.5, 0, 7); g.fillStyle = me ? ink.neu : ink.axis; g.globalAlpha = me ? 1 : 0.8; g.fill(); g.globalAlpha = 1; g.strokeStyle = me ? ink.ink : ink.plot; g.lineWidth = me ? 2 : 1; g.stroke(); }
  },
  at(x, y, w, h) { const q = this.pts(w, h), r = R(this.my); let b = -1, m = 200; r.width.forEach((v, u) => { if (v === null) return; const d = (q.X(v) - x) ** 2 + (q.Y(r.rate[u]) - y) ** 2; if (d < m) { m = d; b = u; } }); return b; },
  hover(x, y, w, h) { const u = this.at(x, y, w, h); return u < 0 ? null : `<b>${esc(N().names[u])}</b>${N().area[u] ? ', ' + esc(N().area[u]) : ''}<br>${num(R(this.my).width[u])} ms, ${num(R(this.my).rate[u], 1)} spikes per second`; },
  click(x, y, w, h) { const u = this.at(x, y, w, h); if (u >= 0) this.my.act.unit(u); },
};

// -------------------------------------------------------- population path
export const path = {
  get turn() { return this.my.turn || [0.7, 0.5]; },
  draw(g, w, h) {
    const q = result(this.my, 'path'); if (!q) return none(g, w, h, 'Working…');
    const [, k, nt] = q.path.shape, [a, e] = this.turn, P = (c, i) => { const v = [0, 1, 2].map((d) => q.path[(d * k + c) * nt + i]), x = v[0] * Math.cos(a) + v[2] * Math.sin(a), z = -v[0] * Math.sin(a) + v[2] * Math.cos(a); return [x, v[1] * Math.cos(e) - z * Math.sin(e)]; };
    if (q.big === undefined) { q.big = 0; for (let i = 0; i < k * nt; i++) q.big = Math.max(q.big, Math.hypot(q.path[i], q.path[k * nt + i], q.path[2 * k * nt + i])); }
    const s = (Math.min(w, h) / 2 - 16) / q.big, at = ([x, y]) => [w / 2 + x * s, h / 2 - y * s], on = Math.round(q.pre / q.step), off = Math.min(nt - 1, Math.round((q.pre + q.length) / q.step)), T = R(this.my).trials;
    ['1', '2', '3'].forEach((n, d) => { const v = [0, 0, 0]; v[d] = q.big * 0.35; const x = v[0] * Math.cos(a) + v[2] * Math.sin(a), z = -v[0] * Math.sin(a) + v[2] * Math.cos(a), o = [34, h - 34], f = 26 / (q.big * 0.35), e2 = [o[0] + x * f, o[1] - (v[1] * Math.cos(e) - z * Math.sin(e)) * f]; line(g, [o, e2], ink.axis, 1.25); text(g, n, e2[0] + (e2[0] - o[0]) * 0.25, e2[1] + (e2[1] - o[1]) * 0.25, { align: 'center' }); });
    // Tube: where noise alone could move the path, 95% of the time (2.45 SDs, seen in two dimensions)
    if (q.noise) for (let c = 0; c < k; c++) { g.globalAlpha = 0.13; g.lineCap = 'round'; line(g, Array.from({ length: nt }, (_, i) => at(P(c, i))).slice(on, off + 1), condColor(c, T), 2 * 2.45 * q.noise[c] * s); g.lineCap = 'butt'; g.globalAlpha = 1; }
    const tips = []; for (let c = 0; c < k; c++) { const col = condColor(c, T), pt = Array.from({ length: nt }, (_, i) => at(P(c, i))); g.globalAlpha = 0.35; line(g, pt.slice(0, on + 1), col, 1.5); line(g, pt.slice(off), col, 1.5); g.globalAlpha = 1; line(g, pt.slice(on, off + 1), col, 2.25); g.beginPath(); g.arc(...pt[on], 4, 0, 7); g.fillStyle = col; g.fill(); let m = pt[on]; for (const v of pt.slice(on, off + 1)) if (Math.hypot(v[0] - w / 2, v[1] - h / 2) > Math.hypot(m[0] - w / 2, m[1] - h / 2)) m = v; tips.push([T.labels[c], m]); }
    if (k <= 12 && k > 1) for (const [t, m] of tips) { const L = m[0] < w / 2; g.font = 'bold ' + FONT; const q = g.measureText(t).width; text(g, t, Math.max(4 + (L ? q : 0), Math.min(w - 4 - (L ? 0 : q), m[0] + (L ? -7 : 7))), Math.max(8, Math.min(h - 8, m[1])), { color: ink.ink, align: L ? 'right' : 'left', font: 'bold ' + FONT }); }
  },
  drag(dx, dy) { const [a, b] = this.turn; this.my.act.keep({ turn: [a + dx / 120, Math.max(-1.5, Math.min(1.5, b + dy / 120))] }); },
};
