// The 2D views. Each has draw(g, w, h) and optional hover / click.
// They read the recording, results and time from the shared state S, and what their card has chosen from this.my (see choices.js).
import { css, rgb, netCss, readTheme, theme, withMaps } from './color.js?v=28';
import { result } from './choices.js?v=28';
import { niceTicks } from '../plot.js?v=28';

let S;
export function connect(state) { S = state; }

// One module's own look (styles.js), while it's being drawn. cut: what its axis leaves out, in words, for the line under it.
let pen = {}, cut = new Set();
export function styled(my, fn) {
  const s = my.style, was = [ink, pen, cut]; cut = new Set(); pen = s || {}; if (s?.colors) ink = { ...ink, ...s.colors };
  try { withMaps(s?.div, s?.amt, fn); if (s?.reach) cut.add(`Colors stop at ±${s.reach}, so links stronger than that look the same.`); return [...cut]; } finally { [ink, pen, cut] = was; }
}
// An up-and-down axis from zero to `top`, unless the module sets its own ends. seen: the largest value that's really drawn.
export function upright(b, top, seen) {
  if (pen.log) {
    const hi = pen.top || top, lo = pen.low && pen.low < hi ? pen.low : 10 ** Math.floor(Math.log10(hi) - 1.7); cut.add(`This axis is logarithmic: equal steps multiply. Zero can’t be drawn on it, so zero and anything under ${+lo.toPrecision(2)} sit on the bottom line.`); if (hi < seen - 1e-9) cut.add(`Values above ${hi} are cut off.`);
    return { lo, hi, Y: (v) => b.b - Math.log(Math.max(lo, Math.min(hi, v)) / lo) / Math.log(hi / lo) * (b.b - b.t) };
  }
  let lo = pen.form === 'bars' ? 0 : pen.low || 0, hi = pen.top || top; if (hi <= lo) { lo = 0; hi = top; } if (lo) cut.add(`This axis starts at ${lo}, not zero.`); if (pen.top && hi < seen - 1e-9) cut.add(`Values above ${hi} are cut off.`);
  return { lo, hi, Y: (v) => b.b - (Math.max(lo, Math.min(hi, v)) - lo) / (hi - lo) * (b.b - b.t) };
}
// Marks for that axis: even steps, or 1, 2, 5, 10... when it's logarithmic
export function yticks(lo, hi, n) { if (!pen.log) return niceTicks(lo, hi, n); const all = []; for (let d = Math.floor(Math.log10(lo)); d <= Math.log10(hi); d++) for (const m of [1, 2, 5]) { const v = +(m * 10 ** d).toPrecision(2); if (v >= lo * 0.999 && v <= hi) all.push(v); } return all.length > n + 1 ? all.filter((v) => /^[0.]*1[0.]*$/.test(String(v))) : all; }
// Lines, bars or dots: what this module draws, given what it usually draws. A bar has to start at zero, and a log axis has none.
export function form(usual) { const f = pen.form || usual; if (f === 'bars' && pen.log) { cut.add('Bars need a zero to start from, so a line is drawn instead.'); return usual === 'dots' ? 'dots' : 'lines'; } return f; }
export const logX = () => !!pen.logx, evenY = () => !!pen.flat, tellCut = (t) => cut.add(t);
// Bars from a base line, with thin lines for the interval
export function columns(g, pts, base, color, lo, hi) { const w = Math.max(1, (pts.length > 1 ? pts[1][0] - pts[0][0] : 20) * 0.82); g.fillStyle = color; g.globalAlpha = 0.75; for (const [x, y] of pts) g.fillRect(x - w / 2, Math.min(y, base), w, Math.max(1, Math.abs(base - y))); g.globalAlpha = 1; if (lo && hi && w > 3) pts.forEach(([x], i) => { if (Number.isFinite(lo[i][1]) && Number.isFinite(hi[i][1])) line(g, [[x, lo[i][1]], [x, hi[i][1]]], ink.ink, 1); }); }
export const rateUnit = () => (pen.unit === 'hz' ? 'Hz' : 'spikes/s');

const v = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
export let ink, FONT;
// Every color and font a drawing uses comes from assets/css/theme.css. Call again when the theme changes.
export function refreshInk() {
  readTheme(v); FONT = v('--plot-font');
  ink = { neu: v('--neu'), mate: v('--mate'), trial: v('--trial-line'), model: v('--model'), fmri: v('--fmri'), eeg: v('--eeg'), quiet: v('--spike-quiet'), fast: v('--too-fast'), ink: v('--ink'), t2: v('--text-2'), grid: v('--plot-grid'), axis: v('--plot-axis'), plot: v('--plot'), pick: v('--bar') };
}
// Sizes shared by every chart: lines, the shading for an interval, and dashed marker lines
export const LINE = 2.2, BAND = 0.25;
export function marker(g, pts, color = ink.t2) { g.setLineDash([4, 4]); line(g, pts, color, 1); g.setLineDash([]); }
export const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
export const num = (x, d = 2) => (x === null || !Number.isFinite(x) ? '–' : (x < 0 ? '−' : '') + Math.abs(x).toFixed(d));
export const pval = (q) => (q < 0.001 ? '< 0.001' : q.toFixed(3));
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export { esc };

export function ci(r, n) {
  if (!n || n < 5) return null;
  const e = Math.atanh(Math.max(-0.999999, Math.min(0.999999, r))), s = 1.959964 / Math.sqrt(n - 3);
  return [Math.tanh(e - s), Math.tanh(e + s)];
}
// Independent samples behind the correlation of regions i and j (or a typical pair). A short window holds only its share of the scan's
export const samples = (i = -1, j = -1, s = S) => { const f = s.res.fmri; if (!f.neff) return null; const n = i < 0 ? f.neff_mid : f.neff[i * f.net.length + j]; return s.win ? n * (s.win.end - s.win.start) / (f.ts.shape[1] * f.tr) : n; };
export const currentFC = (my) => (my.win ? my.win.fc : my.res.fmri.fc);
export const nowIndex = (len, step, t0 = 0) => Math.max(0, Math.min(len - 1, Math.round((S.t - t0) / step)));

// How far the color scale reaches. Partial correlations are smaller, so they get a scale of their own.
export const rmax = (my) => { const f = my.res.fmri; if (my.style?.reach) return my.style.reach; if (f.neff) return 0.8; return (f.rmax ??= Math.max(0.05, Math.ceil([...f.fc].reduce((m, r) => (r < 0.999 ? Math.max(m, Math.abs(r)) : m), 0) * 20) / 20)); };

// A cached picture, rebuilt only when its inputs change
export function raster(cache, key, w, h, paint) {
  if (cache.key !== key) {
    cache.key = key; const c = cache.c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d'), im = g.createImageData(w, h); paint(im.data); g.putImageData(im, 0, 0);
  }
  return cache.c;
}
export function text(g, s, x, y, o = {}) { g.font = o.font || FONT; g.fillStyle = o.color || ink.t2; g.textAlign = o.align || 'left'; g.textBaseline = o.base || 'middle'; if (o.max) while (s.length > 2 && g.measureText(s).width > o.max) s = s.slice(0, -2) + '…'; g.fillText(s, x, y); }
export function line(g, pts, color, w = LINE) { if (pen.width && w > 1) w *= pen.width / LINE; g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.strokeStyle = color; g.lineWidth = w; g.lineJoin = 'round'; g.stroke(); }
// Where the last drawing put its axes, for "Show me" in the explanations
export const drawn = { box: null };
export function axes(g, b, xs, ys, fx, fy, xl, X, Y) {
  drawn.box = b;
  g.lineWidth = 1; g.strokeStyle = ink.grid;
  for (const y of ys) { const p = Math.round(Y(y)) + 0.5; if (pen.grid !== false) { g.beginPath(); g.moveTo(b.l, p); g.lineTo(b.r, p); g.stroke(); } text(g, fy(y), b.l - 6, p, { align: 'right' }); }
  g.strokeStyle = ink.axis; g.beginPath(); g.moveTo(b.l, b.b + .5); g.lineTo(b.r, b.b + .5); g.stroke();
  for (const x of xs) text(g, fx(x), X(x), b.b + 12, { align: 'center' });
  if (xl && pen.xl) xl = pen.xl; if (xl) text(g, xl, b.r, b.b + 27, { align: 'right' });
}
export function cursor(g, x, t, b) { g.strokeStyle = ink.ink; g.lineWidth = 1.5; g.beginPath(); g.moveTo(x, t); g.lineTo(x, b); g.stroke(); }
const duration = () => S.duration;
export function timeTicks(a, b, n) { const st = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200].find((q) => (b - a) / q <= n) || 14400, o = []; for (let t = Math.ceil(a / st) * st; t <= b + 1e-6; t += st) o.push(t); return o; }
export const timeBox = (w, h, l = 46) => ({ l, r: w - 14, t: 10, b: h - 34 });
export const timeHit = (x, w, l) => { const b = timeBox(w, 100, l), f = (x - b.l) / (b.r - b.l); return f < 0 || f > 1 ? null : f * duration(); };

// --------------------------------------------------------- connection matrix
export const matrix = {
  box(w, h) { const side = this.my.style?.nets ? 92 : 0, s = Math.max(40, Math.min(w - 26 - side, h - 22)); return { x: (w - s + side) / 2 + 6, y: 12, s }; },
  draw(g, w, h) {
    const f = this.my.res.fmri, fc = currentFC(this.my), o = f.order, n = o.length, b = this.box(w, h), smooth = !!this.my.style?.smooth;
    const hide = this.my.clear && !this.my.win && f.neff;
    const pic = raster(this.pic ??= {}, [f.v, this.my.win?.start, this.my.win?.end, hide, theme.id, rmax(this.my)].join(), n, n, (d) => {
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
        const r = fc[o[i] * n + o[j]], k = (i * n + j) * 4; let c = i === j ? rgb('div', 0) : rgb('div', r / rmax(this.my));
        if (hide && i !== j) { const q = ci(r, samples(o[i], o[j], this.my)); if (!q || (q[0] <= 0 && q[1] >= 0)) c = rgb('div', 0); }
        d[k] = c[0]; d[k + 1] = c[1]; d[k + 2] = c[2]; d[k + 3] = 255;
      }
    });
    g.imageSmoothingEnabled = smooth; g.imageSmoothingQuality = 'high'; g.drawImage(pic, b.x, b.y, b.s, b.s);
    const u = b.s / n; if (this.my.style?.nets) for (let i = 0; i < n;) { let k = i; while (k < n && f.net[o[k]] === f.net[o[i]]) k++; if ((k - i) * u > 9) text(g, f.nets[f.net[o[i]]], b.x - 16, b.y + (i + k) / 2 * u, { align: 'right', max: 86 }); i = k; }
    for (let i = 0; i < n; i++) { g.fillStyle = netCss(f.net[o[i]], f.nets); g.fillRect(b.x - 9, b.y + i * u, 6, u + .5); g.fillRect(b.x + i * u, b.y + b.s + 3, u + .5, 6); }
    g.strokeStyle = ink.plot; g.lineWidth = 1;
    for (let i = 1; i < n; i++) if (f.net[o[i]] !== f.net[o[i - 1]]) { const p = Math.round(i * u); g.beginPath(); g.moveTo(b.x + p, b.y); g.lineTo(b.x + p, b.y + b.s); g.moveTo(b.x, b.y + p); g.lineTo(b.x + b.s, b.y + p); g.stroke(); }
    if (this.my.region >= 0) { const k = o.indexOf(this.my.region); g.strokeStyle = ink.ink; g.lineWidth = 1.5; const z = Math.max(u, 3); g.strokeRect(b.x, b.y + k * u + u / 2 - z / 2, b.s, z); g.strokeRect(b.x + k * u + u / 2 - z / 2, b.y, z, b.s); }
  },
  at(x, y, w, h) { const o = this.my.res.fmri.order, n = o.length, b = this.box(w, h), j = Math.floor((x - b.x) / b.s * n), i = Math.floor((y - b.y) / b.s * n); return i < 0 || j < 0 || i >= n || j >= n ? null : [o[i], o[j]]; },
  hover(x, y, w, h) {
    const p = this.at(x, y, w, h); if (!p) return null;
    const f = this.my.res.fmri, r = currentFC(this.my)[p[0] * f.order.length + p[1]], q = ci(r, samples(p[0], p[1], this.my)), N = S.info.fmri.names;
    return p[0] === p[1] ? esc(N[p[0]]) : `${esc(N[p[0]])}<br>${esc(N[p[1]])}<br><b>r = ${num(r)}</b>${q ? `, 95% interval ${num(q[0])} to ${num(q[1])}` : ''}`;
  },
  click(x, y, w, h) { const p = this.at(x, y, w, h); if (p) this.my.act.region(p[0]); },
};

// ------------------------------------------------- region signal + EEG model
export const signalView = {
  draw(g, w, h) {
    const f = this.my.res.fmri, n = f.ts.shape[1], b = timeBox(w, h, 34), X = (t) => b.l + t / duration() * (b.r - b.l), Y = (z) => b.t + (3.2 - z) / 6.4 * (b.b - b.t);
    axes(g, b, timeTicks(0, duration(), Math.max(3, w / 60)), [-2, 0, 2], clock, (y) => num(y, 0), '', X, Y);
    const row = (a, i, len) => Array.from({ length: len }, (_, t) => [X(t * f.tr), Y(Math.max(-3.2, Math.min(3.2, a[i * len + t])))]);
    const c = this.my.both;
    if (c && this.my.elec >= 0) { const m = c.predicted.shape; line(g, row(c.predicted, this.my.band * m[1] + this.my.elec, m[2]), ink.eeg); }
    if (this.my.region >= 0) line(g, row(f.ts, this.my.region, n), ink.fmri);
    cursor(g, X(S.t), b.t, b.b);
  },
  hover(x, y, w) { const t = timeHit(x, w, 34); if (t === null || this.my.region < 0) return null; const f = this.my.res.fmri, i = Math.min(Math.round(t / f.tr), f.ts.shape[1] - 1); return `${clock(t)}<br><b>${num(f.ts[this.my.region * f.ts.shape[1] + i])}</b> SD from average`; },
  click(x, y, w) { const t = timeHit(x, w, 34); if (t !== null) this.my.act.time(t); },
};

// ------------------------------------------------------------- spectrogram
export const spectro = {
  draw(g, w, h) {
    const e = this.my.res.eeg, [, nt, nf] = e.spec.shape, b = timeBox(w, h, 40), i0 = this.my.elec * nt * nf;
    const pic = raster(this.pic ??= {}, [e.v, this.my.elec, theme.id].join(), nt, nf, (d) => {
      const a = Float32Array.from(e.spec.subarray(i0, i0 + nt * nf)).sort(), lo = a[Math.floor(a.length * .05)], hi = a[Math.floor(a.length * .995)];
      for (let t = 0; t < nt; t++) for (let k = 0; k < nf; k++) { const c = rgb('amt', Math.max(0, (e.spec[i0 + t * nf + k] - lo) / (hi - lo))), q = ((nf - 1 - k) * nt + t) * 4; d[q] = c[0]; d[q + 1] = c[1]; d[q + 2] = c[2]; d[q + 3] = 255; }
    });
    const fm = e.sf[nf - 1], Y = (q) => b.b - q / fm * (b.b - b.t), X = (t) => b.l + t / duration() * (b.r - b.l);
    g.imageSmoothingEnabled = false; g.drawImage(pic, X(0), b.t, X(nt * e.step) - X(0), b.b - b.t);
    axes(g, b, timeTicks(0, duration(), Math.max(3, w / 60)), [], clock, null, '', X, Y);
    for (const q of niceTicks(0, fm, Math.max(2, h / 50))) text(g, `${q} Hz`, b.l - 5, Math.max(Y(q), b.t + 5), { align: 'right' });
    const B = e.bands[this.my.band]; for (const q of [B.lo, B.hi]) marker(g, [[b.l, Y(q)], [b.r, Y(q)]], ink.ink);
    cursor(g, X(S.t), b.t, b.b);
  },
  hover(x, y, w, h) { const t = timeHit(x, w, 40), e = this.my.res.eeg, [, nt, nf] = e.spec.shape, b = timeBox(w, h, 40), k = Math.floor((b.b - y) / (b.b - b.t) * nf); if (t === null || k < 0 || k >= nf) return null; const i = Math.min(Math.round(t / e.step), nt - 1); return `${clock(t)}, ${e.sf[k].toFixed(1)} Hz<br><b>${(10 ** e.spec[this.my.elec * nt * nf + i * nf + k]).toPrecision(3)}</b> µV²/Hz`; },
  click(x, y, w, h) { const t = timeHit(x, w, 40), e = this.my.res.eeg, b = timeBox(w, h, 40), q = (b.b - y) / (b.b - b.t) * e.sf[e.sf.length - 1]; if (t === null) return; const i = e.bands.findIndex((B) => q >= B.lo && q < B.hi); if (i >= 0) this.my.act.band(i); this.my.act.time(t); },
};

// ---------------------------------------------------------- power spectrum
export const psd = {
  draw(g, w, h) {
    const e = this.my.res.eeg, nf = e.f.length, b = { l: 44, r: w - 14, t: 10, b: h - 34 }, a = Array.from(e.psd.subarray(this.my.elec * nf, (this.my.elec + 1) * nf), (p) => Math.log10(Math.max(p, 1e-6)));
    let lo = 1e9, hi = -1e9; for (const p of e.psd) { const q = Math.log10(Math.max(p, 1e-6)); lo = Math.min(lo, q); hi = Math.max(hi, q); } hi = Math.ceil(hi); lo = Math.max(Math.floor(lo), hi - 6);      // a filter leaves almost nothing outside its range, so don't chase it down
    const fm = e.f[nf - 1], f0 = e.f[0], X = (q) => (logX() ? b.l + Math.log(Math.max(q, f0) / f0) / Math.log(fm / f0) * (b.r - b.l) : b.l + q / fm * (b.r - b.l)), even = evenY(), most = even && Math.max(...a.map((p) => 10 ** p)) * 1.06, Y = (p) => (even ? b.b - Math.min(1, 10 ** p / most) * (b.b - b.t) : b.b - Math.max(0, p - lo) / (hi - lo) * (b.b - b.t)), B = e.bands[this.my.band];
    if (logX()) tellCut(`Frequency is on a logarithmic axis: equal steps multiply. It starts at ${f0} Hz, because zero can’t be drawn on it.`); if (even) tellCut('Power is on an even axis from zero, so weak, fast rhythms are hard to see. Other electrodes may go off the top.');
    g.fillStyle = ink.grid; g.fillRect(X(B.lo), b.t, X(Math.min(B.hi, fm)) - X(B.lo), b.b - b.t);
    const ys = []; for (let p = lo; p <= hi; p++) ys.push(p);
    if (even) { const t = niceTicks(0, most, 4); axes(g, b, logX() ? [1, 2, 5, 10, 20, 40].filter((q) => q >= f0 && q <= fm) : niceTicks(0, fm, Math.max(3, w / 70)), t.map((v) => Math.log10(Math.max(v, 1e-9))), String, (p) => String(+(10 ** p).toPrecision(3)).replace('1e-9', '0'), 'Hz', X, Y); } else axes(g, b, logX() ? [1, 2, 5, 10, 20, 40].filter((q) => q >= f0 && q <= fm) : niceTicks(0, fm, Math.max(3, w / 70)), ys, (q) => String(q), (p) => (p >= 0 && p < 4 ? String(10 ** p) : p < 0 && p > -3 ? String(10 ** p) : `1e${p}`), 'Hz', X, Y);
    const mean = Array.from({ length: nf }, (_, k) => { let s = 0; const c = e.psd.shape[0]; for (let i = 0; i < c; i++) s += Math.log10(Math.max(e.psd[i * nf + k], 1e-6)); return s / c; });
    const u = result(this.my, `eeg${this.my.mark}`)?.spectrum; if (u) { const m = this.my.elec * nf; g.beginPath(); a.forEach((p, k) => g.lineTo(X(e.f[k]), Y(p + Math.log10(u.high[m + k])))); for (let k = nf - 1; k >= 0; k--) g.lineTo(X(e.f[k]), Y(a[k] + Math.log10(u.low[m + k]))); g.closePath(); g.fillStyle = ink.eeg; g.globalAlpha = BAND; g.fill(); g.globalAlpha = 1; }
    line(g, mean.map((p, k) => [X(e.f[k]), Y(p)]), ink.axis, 1.5); line(g, a.map((p, k) => [X(e.f[k]), Y(p)]), ink.eeg);
  },
  hover(x, y, w) { const e = this.my.res.eeg, nf = e.f.length, s = (x - 44) / (w - 58), q = this.hz(s); if (s < 0 || s > 1) return null; const k = Math.max(0, Math.min(nf - 1, Math.round(q / (e.f[1] - e.f[0])) - 1)), u = result(this.my, `eeg${this.my.mark}`)?.spectrum; return `${e.f[k].toFixed(1)} Hz<br><b>${e.psd[this.my.elec * nf + k].toPrecision(3)}</b> µV²/Hz${u ? `<br>95% interval ${(e.psd[this.my.elec * nf + k] * u.low[this.my.elec * nf + k]).toPrecision(3)} to ${(e.psd[this.my.elec * nf + k] * u.high[this.my.elec * nf + k]).toPrecision(3)}` : ''}`; },
  click(x, y, w) { const e = this.my.res.eeg, q = this.hz((x - 44) / (w - 58)), i = e.bands.findIndex((B) => q >= B.lo && q < B.hi); if (i >= 0) this.my.act.band(i); },
  hz(s) { const f = this.my.res.eeg.f, m = f[f.length - 1]; return this.my.style?.logx ? f[0] * (m / f[0]) ** s : s * m; },
};

// --------------------------------------------------------------- scalp map
// One number per electrode. Each electrode's usual level and spread is worked out once for each rhythm.
const usual = new Map();
export function scalpValues(my) {
  const e = my.res.eeg, c = my.both, [, nc, nt] = e.power.shape, out = new Float32Array(nc);
  if (my.scalp === 'fmri' && c && my.region >= 0) { const n = c.r.shape[2]; for (let i = 0; i < nc; i++) out[i] = c.r[(my.band * nc + i) * n + my.region]; return { out, kind: 'div', max: .8 }; }
  const o = my.band * nc * nt;
  if (my.scalp === 'now') {
    const t = nowIndex(nt, e.step, e.t0), key = `${e.v},${my.band}`;
    if (!usual.has(key)) {
      if (usual.size > 12) usual.clear(); const log = new Float32Array(nc * nt), base = []; usual.set(key, { log, base });
      for (let i = 0; i < nc; i++) { let m = 0, s = 0; for (let k = 0; k < nt; k++) m += log[i * nt + k] = Math.log(e.power[o + i * nt + k] + 1e-9); m /= nt; for (let k = 0; k < nt; k++) s += (log[i * nt + k] - m) ** 2; base.push([m, Math.sqrt(s / nt) || 1]); }
    }
    const { log, base } = usual.get(key); for (let i = 0; i < nc; i++) out[i] = (log[i * nt + t] - base[i][0]) / base[i][1];
    return { out, kind: 'div', max: 2.5 };
  }
  for (let i = 0; i < nc; i++) { let m = 0; for (let k = 0; k < nt; k++) m += e.power[o + i * nt + k]; out[i] = Math.sqrt(m / nt); }
  return { out, kind: 'amt', max: Math.max(...out), min: 0 };
}
export const scalp = {
  geo(w, h) { const r = Math.min(w / 2 - 22, h / 2 - 16); return { cx: w / 2, cy: h / 2 + 5, r }; },
  xy(i, G) { const u = S.info.eeg.unit, x = u[i * 3], y = u[i * 3 + 1], z = u[i * 3 + 2], a = Math.acos(Math.max(-1, Math.min(1, z))) / (Math.PI * .56), l = Math.hypot(x, y) || 1; return [G.cx + x / l * a * G.r, G.cy - y / l * a * G.r]; },
  values() { return scalpValues(this.my); },
  draw(g, w, h) {
    const G = this.geo(w, h), V = this.values(), n = V.out.length, pts = Array.from({ length: n }, (_, i) => this.xy(i, G)), N = 72;
    const pic = (() => {
      const c = this.pic ??= Object.assign(document.createElement('canvas'), { width: N, height: N }), q = c.getContext('2d'), im = q.createImageData(N, N);
      for (let a = 0; a < N; a++) for (let b = 0; b < N; b++) {
        const x = G.cx + (b / (N - 1) * 2 - 1) * G.r, y = G.cy + (a / (N - 1) * 2 - 1) * G.r; let s = 0, t = 0;
        for (let i = 0; i < n; i++) { const d = ((pts[i][0] - x) ** 2 + (pts[i][1] - y) ** 2) / (G.r * G.r) + .004, k = 1 / (d * d); s += k * V.out[i]; t += k; }
        const p = rgb(V.kind, s / t / V.max), k = (a * N + b) * 4; im.data[k] = p[0]; im.data[k + 1] = p[1]; im.data[k + 2] = p[2]; im.data[k + 3] = 255;
      }
      q.putImageData(im, 0, 0); return c;
    })();
    g.strokeStyle = ink.axis; g.lineWidth = 2; g.lineJoin = 'round';
    g.beginPath(); g.moveTo(G.cx - 11, G.cy - G.r + 1); g.lineTo(G.cx, G.cy - G.r - 11); g.lineTo(G.cx + 11, G.cy - G.r + 1); g.stroke();
    for (const s of [-1, 1]) { g.beginPath(); g.ellipse(G.cx + s * (G.r + 2), G.cy, 6, 17, 0, 0, 7); g.stroke(); }
    g.save(); g.beginPath(); g.arc(G.cx, G.cy, G.r, 0, 7); g.clip(); g.imageSmoothingEnabled = true; g.drawImage(pic, G.cx - G.r, G.cy - G.r, G.r * 2, G.r * 2); g.restore();
    g.beginPath(); g.arc(G.cx, G.cy, G.r, 0, 7); g.stroke();
    pts.forEach(([x, y], i) => { const on = i === this.my.elec; g.beginPath(); g.arc(x, y, on ? 6 : 3, 0, 7); g.fillStyle = ink.ink; g.fill(); g.lineWidth = on ? 2.5 : 1; g.strokeStyle = ink.plot; g.stroke(); });
    if (this.my.elec >= 0) { const [x, y] = pts[this.my.elec], s = S.info.eeg.names[this.my.elec]; g.font = 'bold ' + FONT; const m = g.measureText(s).width, L = x + 12 + m > G.cx + G.r ? x - 14 - m : x + 9; g.fillStyle = ink.plot; g.beginPath(); g.roundRect(L - 3, y - 9, m + 6, 18, 3); g.fill(); text(g, s, L, y + 1, { color: ink.ink, font: 'bold ' + FONT }); }
  },
  at(x, y, w, h) { const G = this.geo(w, h); let b = -1, m = 484; S.info.eeg.names.forEach((_, i) => { const p = this.xy(i, G), d = (p[0] - x) ** 2 + (p[1] - y) ** 2; if (d < m) { m = d; b = i; } }); return b; },
  hover(x, y, w, h) { const i = this.at(x, y, w, h); if (i < 0) return null; const V = this.values(); return `${esc(S.info.eeg.names[i])}<br><b>${this.my.scalp === 'fmri' && this.my.both ? 'r = ' + num(V.out[i]) : this.my.scalp === 'now' ? num(V.out[i], 1) + ' SD' : V.out[i].toFixed(1) + ' µV'}</b>`; },
  click(x, y, w, h) { const i = this.at(x, y, w, h); if (i >= 0) this.my.act.elec(i); },
};

// -------------------------------------------------------------- EEG traces
export const traces = {
  draw(g, w, h) {
    const E = this.my.recs.eeg, W = E?.win, N = S.info.eeg.names; if (!W) return;
    const [nc, ns] = W.x.shape, b = { l: 44, r: w - 12, t: 6, b: h - 32 }, rowH = (b.b - b.t) / nc, dur = ns / W.fs, X = (t) => b.l + (t - W.start) / dur * (b.r - b.l);
    if (!E.scale) { const s = []; for (let i = 0; i < nc; i++) { let q = 0; for (let k = 0; k < ns; k++) q += W.x[i * ns + k] ** 2; s.push(Math.sqrt(q / ns)); } s.sort((a, c) => a - c); E.scale = 5 * s[Math.floor(nc / 2)] || 50; }
    axes(g, b, timeTicks(W.start, W.start + dur - .4, 6), [], (t) => clock(t), null, '', X, null);
    const skip = Math.ceil(12 / rowH);
    for (let i = 0; i < nc; i++) {
      const y = b.t + (i + .5) * rowH, on = i === this.my.elec; if (i % skip === 0 || on) text(g, N[i], b.l - 6, y, { align: 'right', color: on ? ink.ink : ink.t2, font: on ? 'bold ' + FONT : FONT });
      g.beginPath(); for (let k = 0; k < ns; k++) { const a = y - W.x[i * ns + k] / E.scale * rowH, x = b.l + k / ns * (b.r - b.l); k ? g.lineTo(x, a) : g.moveTo(x, a); }
      g.strokeStyle = on ? ink.eeg : ink.axis; g.lineWidth = on ? 1.75 : .9; g.stroke();
    }
    const u = [10, 20, 50, 100, 200, 500].find((q) => q / E.scale * rowH > 12) || 500, L = u / E.scale * rowH;
    g.strokeStyle = ink.ink; g.lineWidth = 2; g.beginPath(); g.moveTo(b.r - 4, b.b - 6); g.lineTo(b.r - 4, b.b - 6 - L); g.stroke();
    g.font = FONT; const m = g.measureText(u + ' µV').width; g.fillStyle = ink.plot; g.fillRect(b.r - m - 16, b.b - 15 - L / 2 + 1, m + 6, 16); text(g, u + ' µV', b.r - 12, b.b - 6 - L / 2, { align: 'right', color: ink.ink });
    if (S.t >= W.start && S.t <= W.start + dur) cursor(g, X(S.t), b.t, b.b);
  },
  row(y, h) { const n = S.info.eeg.names.length, i = Math.floor((y - 6) / (h - 38) * n); return i >= 0 && i < n ? i : -1; },
  hover(x, y, w, h) { const W = this.my.recs.eeg?.win, i = this.row(y, h); if (!W || i < 0 || x < 44) return null; const ns = W.x.shape[1], k = Math.floor((x - 44) / (w - 56) * ns); return k < 0 || k >= ns ? null : `${esc(S.info.eeg.names[i])} at ${(W.start + k / W.fs).toFixed(2)} s<br><b>${num(W.x[i * ns + k], 1)} µV</b>`; },
  click(x, y, w, h) { const i = this.row(y, h); if (i >= 0) this.my.act.elec(i); },
};

// ------------------------------------------------------- all-region heatmap
export const carpet = {
  draw(g, w, h) {
    const f = this.my.res.fmri, [n, nt] = f.ts.shape, o = f.order, b = timeBox(w, h, 26), X = (t) => b.l + t / duration() * (b.r - b.l);
    const pic = raster(this.pic ??= {}, [f.v, theme.id].join(), nt, n, (d) => { for (let i = 0; i < n; i++) for (let t = 0; t < nt; t++) { const c = rgb('div', f.ts[o[i] * nt + t] / 2.5), k = (i * nt + t) * 4; d[k] = c[0]; d[k + 1] = c[1]; d[k + 2] = c[2]; d[k + 3] = 255; } });
    g.imageSmoothingEnabled = false; g.drawImage(pic, X(0), b.t, X(nt * f.tr) - X(0), b.b - b.t);
    const u = (b.b - b.t) / n; for (let i = 0; i < n; i++) { g.fillStyle = netCss(f.net[o[i]], f.nets); g.fillRect(b.l - 10, b.t + i * u, 6, u + .5); }
    axes(g, b, timeTicks(0, duration(), Math.max(3, w / 60)), [], clock, null, '', X, null);
    if (this.my.region >= 0) { const z = Math.max(u, 3), y = b.t + (o.indexOf(this.my.region) + .5) * u - z / 2; g.strokeStyle = ink.ink; g.lineWidth = 1.5; g.strokeRect(b.l, y, b.r - b.l, z); }
    cursor(g, X(S.t), b.t, b.b);
  },
  row(y, h) { const o = this.my.res.fmri.order, i = Math.floor((y - 10) / (h - 44) * o.length); return i >= 0 && i < o.length ? o[i] : -1; },
  hover(x, y, w, h) { const t = timeHit(x, w, 26), i = this.row(y, h), f = this.my.res.fmri; if (t === null || i < 0) return null; const nt = f.ts.shape[1]; return `${esc(S.info.fmri.names[i])}, ${clock(t)}<br><b>${num(f.ts[i * nt + Math.min(Math.round(t / f.tr), nt - 1)], 1)} SD</b>`; },
  click(x, y, w, h) { const t = timeHit(x, w, 26), i = this.row(y, h); if (t !== null && i >= 0) { this.my.act.region(i); this.my.act.time(t); } },
};

// ------------------------------------------------------------ network ring
export const ring = {
  pts(w, h) {
    const f = this.my.res.fmri, x = S.info.fmri.xyz, n = f.net.length, L = [], R = [];
    for (let i = 0; i < n; i++) (x[i * 3] < 0 ? L : R).push(i);
    const by = (a, b) => f.net[a] - f.net[b] || x[b * 3 + 1] - x[a * 3 + 1]; L.sort(by); R.sort(by);
    const r = Math.min(w, h) / 2 - 20, cx = w / 2, cy = h / 2, p = [];
    [[L, -1], [R, 1]].forEach(([a, s]) => a.forEach((i, k) => { const q = (4 + (k + .5) / a.length * 172) * Math.PI / 180; p[i] = [cx + s * Math.sin(q) * r, cy - Math.cos(q) * r]; }));
    return { p, cx, cy, r };
  },
  draw(g, w, h) {
    const f = this.my.res.fmri, n = f.net.length, { p, cx, cy, r } = this.pts(w, h), sel = this.my.region, fc = currentFC(this.my), q = result(this.my, 'net'), loose = (k) => q && (q.q ? q.q[k] >= 0.05 : q.keep[k] < 0.5);
    const arc = (i, j, c, lw, al) => { if (loose(i * n + j)) g.setLineDash([4, 5]); g.globalAlpha = al; g.strokeStyle = c; g.lineWidth = lw; g.beginPath(); g.moveTo(...p[i]); g.quadraticCurveTo(cx + (p[i][0] + p[j][0] - 2 * cx) * .12, cy + (p[i][1] + p[j][1] - 2 * cy) * .12, ...p[j]); g.stroke(); g.globalAlpha = 1; g.setLineDash([]); };
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) if (f.adjacency[i * n + j] && i !== sel && j !== sel) arc(i, j, f.net[i] === f.net[j] ? netCss(f.net[i], f.nets) : ink.axis, 1, sel >= 0 ? .16 : .4);
    if (sel >= 0) for (let j = 0; j < n; j++) if (f.adjacency[sel * n + j]) arc(sel, j, css('div', fc[sel * n + j] / rmax(this.my)), 2.5, .95);
    const top = Math.max(...f.degree, 1);
    for (let i = 0; i < n; i++) { const q = 2.2 + 5 * f.degree[i] / top; g.beginPath(); g.arc(...p[i], q, 0, 7); g.fillStyle = netCss(f.net[i], f.nets); g.fill(); g.lineWidth = i === sel ? 2.5 : 1; g.strokeStyle = i === sel ? ink.ink : ink.plot; g.stroke(); }
    text(g, 'Left', cx - r - 12, 12); text(g, 'Right', cx + r + 12, 12, { align: 'right' });
  },
  at(x, y, w, h) { const { p } = this.pts(w, h); let b = -1, m = 300; p.forEach((q, i) => { const d = (q[0] - x) ** 2 + (q[1] - y) ** 2; if (d < m) { m = d; b = i; } }); return b; },
  hover(x, y, w, h) { const i = this.at(x, y, w, h), f = this.my.res.fmri; return i < 0 ? null : `${esc(S.info.fmri.names[i])}<br>${esc(f.nets[f.net[i]])}<br><b>${f.degree[i]} links</b> kept`; },
  click(x, y, w, h) { const i = this.at(x, y, w, h); if (i >= 0) this.my.act.region(i); },
};

// ------------------------------------------------------------- scan slices
// my.cut: where the person moved the cuts to. It lasts until another region is chosen.
export const slices = {
  layout(w, h) {
    const V = S.info.fmri.volume, d = V.image.shape, z = [0, 1, 2].map((i) => V.affine[i * 4 + i]), s = d.map((q, i) => q * z[i]);
    const k = Math.min((w - 24) / (s[1] + s[0] + s[0]), (h - 26) / Math.max(s[2], s[1])); let x = (w - k * (s[1] + 2 * s[0]) - 12) / 2;
    return [[1, 2, 0], [0, 2, 1], [0, 1, 2]].map(([a, b, c]) => { const r = { a, b, c, x, y: 4, w: s[a] * k, h: s[b] * k }; x += r.w + 6; return r; });
  },
  centre() { const V = S.info.fmri.volume, x = S.info.fmri.xyz, p = (this.my.cut?.region === this.my.region && this.my.cut.at) || (this.my.region >= 0 ? [0, 1, 2].map((i) => x[this.my.region * 3 + i]) : [0, -18, 12]); return p.map((q, i) => Math.max(0, Math.min(V.image.shape[i] - 1, Math.round((q - V.affine[i * 4 + 3]) / V.affine[i * 4 + i])))); },
  draw(g, w, h) {
    const V = S.info.fmri.volume, d = V.image.shape, c = this.centre(), col = this.my.act.colors(), idx = [0, 0, 0], onScan = v('--on-scan');
    this.layout(w, h).forEach((r, q) => {
      const W = d[r.a], H = d[r.b], cn = (this.pics ??= [])[q] || (this.pics[q] = document.createElement('canvas')); cn.width = W; cn.height = H; const cg = cn.getContext('2d'), im = cg.createImageData(W, H);
      idx[r.c] = c[r.c];
      for (let i = 0; i < W; i++) for (let j = 0; j < H; j++) {
        idx[r.a] = i; idx[r.b] = j; const o = (idx[0] * d[1] + idx[1]) * d[2] + idx[2], m = V.image[o], l = V.label[o] - 1, k = ((H - 1 - j) * W + i) * 4;
        const al = l >= 0 && col ? .6 * col[l * 4 + 3] / 255 : 0;
        for (let u = 0; u < 3; u++) im.data[k + u] = m * (1 - al) + (al ? col[l * 4 + u] * al : 0); im.data[k + 3] = 255;
      }
      cg.putImageData(im, 0, 0); g.imageSmoothingEnabled = false; g.drawImage(cn, r.x, r.y, r.w, r.h);
      const px = r.x + (c[r.a] + .5) / W * r.w, py = r.y + (1 - (c[r.b] + .5) / H) * r.h; g.strokeStyle = onScan; g.lineWidth = 1; g.beginPath(); g.moveTo(px, r.y); g.lineTo(px, r.y + r.h); g.moveTo(r.x, py); g.lineTo(r.x + r.w, py); g.stroke();
      if (q) { text(g, 'L', r.x + 4, r.y + 9, { color: onScan }); text(g, 'R', r.x + r.w - 4, r.y + 9, { color: onScan, align: 'right' }); }
      text(g, `${'xyz'[r.c]} = ${num(c[r.c] * V.affine[r.c * 5] + V.affine[r.c * 4 + 3], 0)} mm`, r.x, r.y + r.h + 11);
    });
  },
  at(x, y, w, h) { const V = S.info.fmri.volume, d = V.image.shape, r = this.layout(w, h).find((q) => x >= q.x && x < q.x + q.w && y >= q.y && y < q.y + q.h); if (!r) return null; const c = this.centre(); c[r.a] = Math.floor((x - r.x) / r.w * d[r.a]); c[r.b] = d[r.b] - 1 - Math.floor((y - r.y) / r.h * d[r.b]); return { c, l: V.label[(c[0] * d[1] + c[1]) * d[2] + c[2]] - 1 }; },
  hover(x, y, w, h) { const q = this.at(x, y, w, h); return q && q.l >= 0 ? esc(S.info.fmri.names[q.l]) : null; },
  click(x, y, w, h) { const q = this.at(x, y, w, h), V = S.info.fmri.volume; if (!q) return; const at = q.c.map((i, a) => i * V.affine[a * 5] + V.affine[a * 4 + 3]); if (q.l >= 0) this.my.act.region(q.l); this.my.act.keep({ cut: { region: Math.max(this.my.region, 0), at } }); },
};
