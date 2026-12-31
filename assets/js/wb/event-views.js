// Views of what happens after events: in the EEG (average response, scalp map, changes in rhythms) and in the scan
// (which regions respond, and the shape of the response). Same form as panels.js: draw(g, w, h), with hover and click.
import { rgb, theme } from './color.js?v=27';
import { niceTicks } from '../plot.js?v=27';
import { BAND, axes, clock, columns, form, cursor, ink, line, marker, num, pval, raster, scalp, text, timeBox, timeHit, timeTicks, esc } from './panels.js?v=27';
import { condColor } from './neurons.js?v=27';
import { result } from './choices.js?v=27';

let S;
export function connect(state) { S = state; }
export const LEAST = 5;
// The chosen kind of event, as its place in a set of results. -1 when those results don't have it
export const which = (my, r) => (r ? r.labels.indexOf(my.ev) : -1);
const color = (i, r) => condColor(i, { labels: r.labels, angle: null }), secs = (t) => String(+t.toFixed(2)).replace('-', '−');
export const tested = (my) => result(my, `erps|${my.ev}${my.mark}`), power = (my) => result(my, `erpw|${my.elec}|${my.ev}${my.mark}`), shaped = (my) => result(my, `shape|${my.region}`);
const none = (g, w, h, s) => text(g, s, w / 2, h / 2, { align: 'center', max: w - 20 });
const near = (a, v) => { let b = 0; for (let i = 1; i < a.length; i++) if (Math.abs(a[i] - v) < Math.abs(a[b] - v)) b = i; return b; };
function band(g, up, down, c) { g.beginPath(); up.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); [...down].reverse().forEach(([x, y]) => g.lineTo(x, y)); g.closePath(); g.fillStyle = c; g.globalAlpha = BAND; g.fill(); g.globalAlpha = 1; }

// ---------------------------------------------------------- when they happened
export const happened = {
  geo(w, h) { const b = timeBox(w, h, 90), n = this.my.res.ev.labels.length; return { b, n, row: (b.b - b.t) / n }; },
  draw(g, w, h) {
    const e = this.my.res.ev, { b, n, row } = this.geo(w, h), X = (t) => b.l + t / S.duration * (b.r - b.l);
    axes(g, b, timeTicks(0, S.duration, Math.max(3, w / 60)), [], clock, null, '', X, null);
    for (let i = 0; i < n; i++) { const y = b.t + i * row, on = e.labels[i] === this.my.ev; if (on) { g.fillStyle = ink.grid; g.fillRect(b.l, y, b.r - b.l, row); } text(g, e.labels[i], b.l - 8, y + row / 2, { align: 'right', max: 80, color: on ? ink.ink : ink.t2 }); }
    e.start.forEach((t, k) => { const c = e.cond[k], y = b.t + c * row, x = X(t); g.fillStyle = n > 1 ? color(c, e) : ink.trial; g.fillRect(x, y + row * 0.18, Math.max(2, X(e.stop[k]) - x), row * 0.64); });
    cursor(g, X(S.t), b.t, b.b);
  },
  row(y, w, h) { const { b, n, row } = this.geo(w, h), i = Math.floor((y - b.t) / row); return i >= 0 && i < n ? i : -1; },
  hover(x, y, w, h) { const e = this.my.res.ev, i = this.row(y, w, h), t = timeHit(x, w, 90); if (i < 0) return null; let k = -1; if (t !== null) e.start.forEach((s, q) => { if (e.cond[q] === i && (k < 0 || Math.abs(s - t) < Math.abs(e.start[k] - t))) k = q; }); return `${esc(e.labels[i])}: ${e.count[i]} events${k >= 0 ? `<br>Nearest at <b>${e.start[k].toFixed(2)} s</b>, lasting ${num(e.stop[k] - e.start[k])} s` : ''}`; },
  click(x, y, w, h) { const i = this.row(y, w, h), t = timeHit(x, w, 90); if (i >= 0) this.my.act.ev(this.my.res.ev.labels[i]); if (t !== null) this.my.act.time(t); },
};

// ------------------------------------------------------- average EEG response
export const erp = {
  box: (w, h) => ({ l: 44, r: w - 12, t: 20, b: h - 34 }),
  draw(g, w, h) {
    const r = this.my.res.erp, me = which(this.my, r), b = this.box(w, h), [k, nc, nt] = r.mean.shape, e = this.my.elec, X = (t) => b.l + (t - r.times[0]) / (r.times[nt - 1] - r.times[0]) * (b.r - b.l), all = this.my.evShow === 'all' && k > 1, at = (c, i) => (c * nc + e) * nt + i;
    let top = 1; for (let c = 0; c < k; c++) if ((all || c === me) && r.kept[c] >= LEAST) for (let i = 0; i < nt; i++) top = Math.max(top, Math.abs(r.mean[at(c, i)]) + (all ? 0 : r.half[at(c, i)]));
    top *= 1.05; const Y = (v) => b.t + (top - v) / (2 * top) * (b.b - b.t), pts = (c, f) => Array.from({ length: nt }, (_, i) => [X(r.times[i]), Y(f(at(c, i)))]);
    axes(g, b, niceTicks(r.times[0], r.times[nt - 1], Math.max(3, w / 80)), niceTicks(-top, top, 4), secs, (v) => String(v).replace('-', '−'), 'seconds from the event', X, Y); text(g, 'µV', 4, 9);
    const q = tested(this.my); if (q?.map && me >= 0) { const [, m] = q.map.shape, step = q.times[1] - q.times[0]; g.fillStyle = ink.eeg; for (let i = 0; i < m; i++) if (q.map[e * m + i]) g.fillRect(X(q.times[i] - step / 2), b.b - 5, X(step) - X(0) + 0.5, 4); }     // the moments that pass the test here
    line(g, [[b.l, Y(0)], [b.r, Y(0)]], ink.axis, 1); marker(g, [[X(0), b.t], [X(0), b.b]]);
    if (all) for (let c = 0; c < k; c++) { if (r.kept[c] >= LEAST) line(g, pts(c, (i) => r.mean[i]), color(c, r), c === me ? 2.6 : 1.5); }
    else if (me >= 0) { band(g, pts(me, (i) => r.mean[i] + r.half[i]), pts(me, (i) => r.mean[i] - r.half[i]), ink.eeg); line(g, pts(me, (i) => r.mean[i]), ink.eeg); }
    const x = X(Math.max(r.times[0], Math.min(r.times[nt - 1], this.my.moment))); g.globalAlpha = 0.6; cursor(g, x, b.t, b.b); g.globalAlpha = 1;
  },
  when(x, w, h) { const r = this.my.res.erp, b = this.box(w, h), f = (x - b.l) / (b.r - b.l), n = r.times.length; return f < 0 || f > 1 ? null : r.times[0] + f * (r.times[n - 1] - r.times[0]); },
  hover(x, y, w, h) { const r = this.my.res.erp, t = this.when(x, w, h), me = which(this.my, r); if (t === null || me < 0) return null; const [, nc, nt] = r.mean.shape, i = near(r.times, t), k = (me * nc + this.my.elec) * nt + i; return `${esc(this.my.ev)}, ${Math.round(r.times[i] * 1000)} ms<br><b>${num(r.mean[k], 1)} µV</b><br>95% interval ${num(r.mean[k] - r.half[k], 1)} to ${num(r.mean[k] + r.half[k], 1)}`; },
  click(x, y, w, h) { const t = this.when(x, w, h); if (t !== null) this.my.act.moment(Math.round(t * 100) / 100); },
};

// The response at one moment, over the head. It draws like the scalp map in panels.js
export const erpmap = Object.assign(Object.create(scalp), {
  values() { const r = this.my.res.erp, me = which(this.my, r), [, nc, nt] = r.mean.shape, i = near(r.times, this.my.moment), out = new Float32Array(nc); let max = 1; for (let e = 0; e < nc; e++) out[e] = r.mean[(me * nc + e) * nt + i]; for (let k = me * nc * nt; k < (me + 1) * nc * nt; k++) max = Math.max(max, Math.abs(r.mean[k])); return { out, kind: 'div', max: Math.ceil(max) }; },
  // Electrodes that pass the test at this moment
  passing() { const q = tested(this.my); if (!q?.map) return []; const [nc, m] = q.map.shape, i = near(q.times, this.my.moment); return Math.abs(q.times[i] - this.my.moment) > 0.03 ? [] : [...Array(nc).keys()].filter((e) => q.map[e * m + i]); },
  draw(g, w, h) { scalp.draw.call(this, g, w, h); const G = this.geo(w, h); g.strokeStyle = ink.ink; g.lineWidth = 1.5; for (const e of this.passing()) { const [x, y] = this.xy(e, G); g.beginPath(); g.arc(x, y, 9, 0, 7); g.stroke(); } },
  hover(x, y, w, h) { const i = this.at(x, y, w, h); return i < 0 ? null : `${esc(S.info.eeg.names[i])}, ${Math.round(this.my.moment * 1000)} ms after ${esc(this.my.ev)}<br><b>${num(this.values().out[i], 1)} µV</b>`; },
});

// ------------------------------------------------- how rhythms change afterwards
export const evpower = {
  box: (w, h) => ({ l: 46, r: w - 12, t: 10, b: h - 34 }),
  most(q) { let m = 1; for (const v of q.change) m = Math.max(m, Math.abs(v)); return Math.ceil(m); },
  draw(g, w, h) {
    const q = power(this.my); if (!q) return none(g, w, h, 'Working…'); if (q.few) return none(g, w, h, 'Too few clean events');
    const [nf, nt] = q.change.shape, b = this.box(w, h), t0 = q.all_times[0], t1 = q.all_times[nt - 1], X = (t) => b.l + (t - t0) / (t1 - t0) * (b.r - b.l), H = (b.b - b.t) / nf, Y = (f) => b.b - (Math.log(f / q.f[0]) / Math.log(q.f[nf - 1] / q.f[0]) * (nf - 1) + 0.5) * H, top = this.most(q);
    const pic = raster(this.pic ??= {}, [this.my.res.erp.v, this.my.elec, this.my.ev, this.my.mark, theme.id].join(), nt, nf, (d) => { for (let f = 0; f < nf; f++) for (let t = 0; t < nt; t++) { const c = rgb('div', q.change[f * nt + t] / top), k = ((nf - 1 - f) * nt + t) * 4; d[k] = c[0]; d[k + 1] = c[1]; d[k + 2] = c[2]; d[k + 3] = 255; } });
    g.imageSmoothingEnabled = false; g.drawImage(pic, b.l, b.t, b.r - b.l, b.b - b.t);
    // An outline round what passes the test
    const [, m] = q.map.shape, dx = (b.r - b.l) / nt, x0 = nt - m, on = (f, t) => f >= 0 && f < nf && t >= 0 && t < m && q.map[f * m + t] > 0; g.strokeStyle = ink.ink; g.lineWidth = 1.75; g.beginPath();
    for (let f = 0; f < nf; f++) for (let t = 0; t < m; t++) { if (!on(f, t)) continue; const x = b.l + (x0 + t) * dx, y = b.b - (f + 1) * H; if (!on(f + 1, t)) { g.moveTo(x, y); g.lineTo(x + dx, y); } if (!on(f - 1, t)) { g.moveTo(x, y + H); g.lineTo(x + dx, y + H); } if (!on(f, t - 1)) { g.moveTo(x, y); g.lineTo(x, y + H); } if (!on(f, t + 1)) { g.moveTo(x + dx, y); g.lineTo(x + dx, y + H); } } g.stroke();
    axes(g, b, niceTicks(t0, t1, Math.max(3, w / 80)), [], secs, null, 'seconds from the event', X, null); for (const f of [4, 8, 13, 20, 30, 40]) if (f > q.f[0] && f < q.f[nf - 1]) text(g, `${f} Hz`, b.l - 5, Y(f), { align: 'right' });
    marker(g, [[X(0), b.t], [X(0), b.b]], ink.ink);
  },
  hover(x, y, w, h) { const q = power(this.my); if (!q?.change) return null; const [nf, nt] = q.change.shape, b = this.box(w, h), t = Math.floor((x - b.l) / (b.r - b.l) * nt), f = Math.floor((b.b - y) / (b.b - b.t) * nf); return t < 0 || f < 0 || t >= nt || f >= nf ? null : `${q.f[f].toFixed(1)} Hz, ${Math.round(q.all_times[t] * 1000)} ms<br><b>${num(q.change[f * nt + t], 1)} dB</b> from before the event`; },
  click(x, y, w, h) { const q = power(this.my); if (!q?.change) return; const nt = q.all_times.length, b = this.box(w, h), f = (x - b.l) / (b.r - b.l); if (f >= 0 && f <= 1) this.my.act.moment(Math.round((q.all_times[0] + f * (q.all_times[nt - 1] - q.all_times[0])) * 100) / 100); },
};

// ----------------------------------------------- the shape of a blood response
export const evshape = {
  box: (w, h) => ({ l: 44, r: w - 12, t: 20, b: h - 34 }),
  draw(g, w, h) {
    const q = shaped(this.my), r = this.my.res.glm; if (!q) return none(g, w, h, 'Working…');
    const me = which(this.my, r), [k, nt] = q.mean.shape, b = this.box(w, h), all = this.my.evShow === 'all' && k > 1, X = (t) => b.l + (t - q.times[0]) / (q.times[nt - 1] - q.times[0]) * (b.r - b.l);
    let lo = 0, hi = 0; for (let c = 0; c < k; c++) if (all || c === me) for (let i = 0; i < nt; i++) { lo = Math.min(lo, all ? q.mean[c * nt + i] : q.lo[c * nt + i]); hi = Math.max(hi, all ? q.mean[c * nt + i] : q.hi[c * nt + i]); } const pad = (hi - lo) * 0.06 || 1; lo -= pad; hi += pad;
    const Y = (v) => b.b - (v - lo) / (hi - lo) * (b.b - b.t), pts = (a, c) => Array.from({ length: nt }, (_, i) => [X(q.times[i]), Y(a[c * nt + i])]);
    axes(g, b, niceTicks(q.times[0], q.times[nt - 1], Math.max(3, w / 80)), niceTicks(lo, hi, 4), secs, (v) => String(+v.toFixed(2)).replace('-', '−'), 'seconds from the event', X, Y); text(g, q.unit === '%' ? '% change' : 'SD', 4, 9);
    line(g, [[b.l, Y(0)], [b.r, Y(0)]], ink.axis, 1); marker(g, [[X(0), b.t], [X(0), b.b]]);
    if (all) for (let c = 0; c < k; c++) line(g, pts(q.mean, c), color(c, r), c === me ? 2.6 : 1.5);
    else if (me >= 0) { if (form('lines') === 'bars') columns(g, pts(q.mean, me), Y(0), ink.fmri, pts(q.lo, me), pts(q.hi, me)); else { band(g, pts(q.hi, me), pts(q.lo, me), ink.fmri); line(g, pts(q.mean, me), ink.fmri); } g.setLineDash([6, 4]); line(g, pts(q.model, me), ink.t2, 1.5); g.setLineDash([]); }
  },
  hover(x, y, w, h) { const q = shaped(this.my), me = which(this.my, this.my.res.glm), b = this.box(w, h); if (!q || me < 0 || x < b.l || x > b.r) return null; const nt = q.times.length, i = Math.round((x - b.l) / (b.r - b.l) * (nt - 1)), k = me * nt + i, u = q.unit === '%' ? '%' : ' SD'; return `${esc(this.my.ev)}, ${num(q.times[i], 1)} s<br><b>${num(q.mean[k])}${u}</b><br>95% interval ${num(q.lo[k])} to ${num(q.hi[k])}`; },
};

// ----------------------------------------------------- which regions respond
export const reach = (r) => { let m = 0; for (const v of r.effect) m = Math.max(m, Math.abs(v)); return m || 1; };
export function activeHtml(my, link) {
  const r = my.res.glm, me = which(my, r), n = S.info.fmri.names.length, at = (k, i) => r[k][me * n + i], order = [...Array(n).keys()].sort((a, b) => Math.abs(at('t', b)) - Math.abs(at('t', a))), pass = order.filter((i) => at('q', i) < 0.05).length, u = r.unit === '%' ? '%' : ' SD';
  const shown = order.slice(0, Math.max(12, Math.min(pass, 40))); if (my.region >= 0 && !shown.includes(my.region)) shown.push(my.region);
  let top = 0; for (const i of shown) top = Math.max(top, Math.abs(at('lo', i)), Math.abs(at('hi', i))); const X = (v) => 50 + v / top * 50;
  return `<p>${pass} of ${n} regions respond to “${esc(my.ev)}” events more than chance explains.</p><ul>${shown.map((i) => `<li data-j="${i}" class="${at('q', i) < 0.05 ? '' : 'faint'}${i === my.region ? ' on' : ''}"><button type="button">${esc(S.info.fmri.names[i])}</button><b title="p, adjusted for every region and kind of event">${num(at('effect', i))}${u} <small>p ${pval(at('q', i))}</small></b><div class="range"><i class="zero"></i><i class="ci" style="left:${X(at('lo', i))}%;width:${X(at('hi', i)) - X(at('lo', i))}%"></i><i class="dot" style="left:${X(at('effect', i))}%;background:rgb(${rgb('div', at('effect', i) / top)})"></i></div></li>`).join('')}</ul><p class="side-note">Bars are 95% intervals, −${num(top)} to ${num(top)}${u}. p is adjusted for every region and kind of event. Faint rows could be chance.${shown.length < n ? ` ${n - shown.length} more ${n - shown.length === 1 ? 'region isn’t' : 'regions aren’t'} listed. Export has them all.` : ''}</p>`;
}

// How many events were used, and what happened to the rest. Always shown
export function used(my) {
  const r = my.res.erp, me = which(my, r); if (me < 0) return ''; const d = r.dropped[me], o = r.outside[me], b = [...r.blame.keys()].filter((i) => r.blame[i] > 0.3).sort((x, y) => r.blame[y] - r.blame[x]).slice(0, 3).map((i) => S.info.eeg.names[i]), lim = my.settings.ev_reject;
  return `${r.kept[me]} of ${r.kept[me] + d + o} events used. ${lim ? `${d || 'None'} dropped for swings over ${lim} µV${d && b.length ? `, mostly at ${b.join(', ')}` : ''}` : 'Bad trials are not being dropped'}${o ? `, ${o} too close to the ends` : ''}.`;
}
