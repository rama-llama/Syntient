// Compare: is B different from A? One module with an A plug and a B plug, and "What changed most?", which ranks what it finds.
// The statistics are in python/neurobridge/compare.py. Every difference is B minus A.
import { rgb, css, theme } from './color.js?v=29';
import { niceTicks } from '../plot.js?v=29';
import { BAND, axes, clock, ink, line, marker, num, pval, raster, scalp, text, esc } from './panels.js?v=29';
import { condColor, twin } from './neurons.js?v=29';
import { result } from './choices.js?v=29';
import { whatOf } from './cables.js?v=29';

let S;
export function connect(state) { S = state; }
// what: what can be compared. call: the name Python knows it by. part: which kept results it rests on. kinds: which sorts of A and B it takes.
// draw: dots (one for each neuron or region), lines (over time or frequency), map (region by region), head, brain or list.
export const WHAT = {
  rate: { t: 'Firing rates', call: 'rate', of: 'neu', kinds: ['type', 'time'], draw: 'dots', tone: 'neu', unit: 'spikes/s' },
  response: { t: 'Response to trials', call: 'response', of: 'neu', kinds: ['type', 'time'], draw: 'lines', tone: 'neu', unit: 'spikes/s', x: 'seconds from start', needs: () => !!S.res?.neu?.trials },
  active: { t: 'Response to events, by region', call: 'active', of: 'fmri', kinds: ['event'], draw: 'dots', tone: 'fmri', needs: () => !!S.res?.glm },
  actbrain: { t: 'Response to events, on the brain', call: 'active', of: 'fmri', kinds: ['event'], draw: 'brain', tone: 'fmri', needs: () => !!S.res?.glm },
  links: { t: 'Connections', call: 'links', of: 'fmri', kinds: ['time'], draw: 'map', tone: 'fmri', unit: 'correlation' },
  strongest: { t: 'Strongest links of a region', call: 'links', of: 'fmri', kinds: ['time'], draw: 'list', tone: 'fmri', unit: 'correlation' },
  onbrain: { t: 'Links of a region, on the brain', call: 'links', of: 'fmri', kinds: ['time'], draw: 'brain', tone: 'fmri', unit: 'correlation' },
  erp: { t: 'EEG after events', call: 'erp', of: 'eeg', kinds: ['event', 'time'], draw: 'lines', tone: 'eeg', unit: 'µV', x: 'seconds from the event', needs: () => !!S.res?.erp },
  spectrum: { t: 'EEG spectrum', call: 'spectrum', of: 'eeg', kinds: ['event', 'time'], draw: 'lines', tone: 'eeg', unit: 'dB', x: 'Hz' },
  bands: { t: 'Scalp map', call: 'bands', of: 'eeg', kinds: ['event', 'time'], draw: 'head', tone: 'eeg', unit: 'dB' },
};
const has = () => ({ fmri: !!S.info.fmri, eeg: !!S.info.eeg, events: !!S.res.ev });
export const can = () => Object.entries(WHAT).filter(([, w]) => S.info[w.of] && (!w.needs || w.needs())).map(([k]) => k);
export const what = (my) => { const w = whatOf(has(), { what: my.what }), all = can(); return all.includes(w) ? w : all[0]; };

// ------------------------------------------------------------------ A and B
export const words = (s) => (!s ? '' : s[0] === 'time' ? `${clock(s[1])} to ${clock(s[2])}` : `“${s[1]}”`), KINDS = { type: 'Trial types', event: 'Kinds of event', time: 'Stretches of time' };
export function choicesFor(id) {
  const k = WHAT[id].kinds, out = [], T = S.res.neu?.trials, d = S.duration, half = [['The first half', ['time', 0, d / 2]], ['The second half', ['time', d / 2, d]], ['The first third', ['time', 0, d / 3]], ['The middle third', ['time', d / 3, 2 * d / 3]], ['The last third', ['time', 2 * d / 3, d]]];
  if (k.includes('type') && T?.labels.length > 1) out.push(['type', T.labels.map((l) => [l, ['type', l]])]); if (k.includes('event') && S.res.ev?.labels.length > 1) out.push(['event', S.res.ev.labels.map((l) => [l, ['event', l]])]); if (k.includes('time')) out.push(['time', half]); return out;
}
// The two sides: from their cables, or chosen here, or else the first two there are
export function sides(my) {
  const id = what(my), sets = choicesFor(id), first = sets[0]?.[1] || [], ok = (s) => s && (s[0] === 'time' ? WHAT[id].kinds.includes('time') : sets.some(([k, l]) => k === s[0] && l.some(([n]) => n === s[1]))), pa = my.side('a'), pb = my.side('b'), a = pa || (ok(my.own.a) ? my.own.a : null), b = pb || (ok(my.own.b) ? my.own.b : null);
  const like = (o, k) => { const list = o ? sets.find(([n]) => n === o[0])?.[1] || [] : first, l = list.map(([, s]) => s).filter((s) => JSON.stringify(s) !== JSON.stringify(o)); return l[o ? 0 : k] || null; };
  return { a: a || like(b, 0), b: b || like(a, 1), plugged: { a: !!pa, b: !!pb } };
}
// What to ask Python for, and the name its answer is kept under. Everything the answer rests on is in one or the other.
export function ask(my) {
  const id = what(my), w = WHAT[id], { a, b } = sides(my); if (!a || !b) return null; const timed = a[0] === 'time' && b[0] === 'time';
  const part = w.of === 'neu' ? 'neu' : id === 'active' || id === 'actbrain' ? 'glm' : w.of === 'fmri' ? 'fmri' : id === 'erp' || !timed ? 'erp' : 'eeg', args = { what: w.call, a, b, ...(w.call === 'response' && { unit: my.unit }), ...(w.call === 'erp' && timed && { ev: my.ev }), ...Object.fromEntries(Object.entries(my.sends('arg')).filter(([k]) => (k === 'form' ? w.draw === 'lines' : id === 'response'))) };
  return { part, args, key: `cmp.${part}|${JSON.stringify(args)}` };
}
export const got = (my) => { const q = ask(my); return q ? result(my, q.key) : null; };
export const from = (my) => (my.view === 'changed' ? my.up('versus') : my);           // the Compare module behind "What changed most?"

const side = (k, a, b) => condColor(k, { labels: [a, b], angle: null });
export const tones = (my) => { const { a, b } = sides(my); return [side(0, a, b), side(1, a, b)]; };
export const shows = (my) => (['dots', 'lines'].includes(WHAT[what(my)].draw) ? ['a', 'b', 'both', 'diff'] : ['a', 'b', 'diff']);
export const show = (my) => (shows(my).includes(my.show) ? my.show : 'diff');
export const unitOf = (my, q) => WHAT[what(my)].unit || (q?.unit === '%' ? '%' : 'SD');
const signed = (v, d = 2) => (v > 0 ? '+' : '') + num(v, d);
const area = (g, up, down, c) => { g.beginPath(); up.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); [...down].reverse().forEach(([x, y]) => g.lineTo(x, y)); g.closePath(); g.fillStyle = c; g.globalAlpha = BAND; g.fill(); g.globalAlpha = 1; };
const most = (a) => { let m = 0; for (const v of a) if (Math.abs(v) > m && Number.isFinite(v)) m = Math.abs(v); return m; };

export const drawings = {
  // One dot for each neuron or region, the biggest rise on the left. Dots that could be chance are faint
  dots: {
    box: (w, h) => ({ l: 48, r: w - 12, t: 18, b: h - 24 }),
    order: (q) => q.sorted ??= [...q.diff.keys()].sort((i, j) => q.diff[j] - q.diff[i]),
    names: (my) => (WHAT[what(my)].of === 'neu' ? S.info.neu.names : S.info.fmri.names), chosen: (my) => (WHAT[what(my)].of === 'neu' ? my.unit : my.region),
    draw(g, w, h, q) {
      const my = this.my, b = this.box(w, h), o = this.order(q), n = o.length, how = show(my), X = (i) => b.l + (i + 0.5) / n * (b.r - b.l), [ca, cb] = tones(my), dot = Math.max(1.6, Math.min(4.5, (b.r - b.l) / n * 0.32)); let lo = 0, hi = 0;
      for (const i of o) { if (how === 'diff') { lo = Math.min(lo, q.lo[i]); hi = Math.max(hi, q.hi[i]); } else { if (how !== 'b') { lo = Math.min(lo, q.a[i]); hi = Math.max(hi, q.a[i]); } if (how !== 'a') { lo = Math.min(lo, q.b[i]); hi = Math.max(hi, q.b[i]); } } } const pad = (hi - lo) * 0.05 || 1; if (lo < 0) lo -= pad; hi += pad; const Y = (v) => b.b - (v - lo) / (hi - lo) * (b.b - b.t);
      axes(g, b, [], niceTicks(lo, hi, 4), null, (v) => String(+v.toFixed(2)).replace('-', '−'), '', null, Y); line(g, [[b.l, Y(0)], [b.r, Y(0)]], ink.axis, 1); text(g, unitOf(my, q), 4, 8); text(g, `${n} ${WHAT[what(my)].of === 'neu' ? 'neurons' : 'regions'}, ordered by B minus A`, b.r, b.b + 13, { align: 'right' });
      const at = o.indexOf(this.chosen(my)); if (at >= 0) { g.fillStyle = ink.grid; g.fillRect(X(at) - Math.max(dot + 2, 4), b.t, 2 * Math.max(dot + 2, 4), b.b - b.t); }
      const put = (i, v, c) => { g.beginPath(); g.arc(X(i), Y(v), dot, 0, 7); g.fillStyle = c; g.fill(); };
      o.forEach((i, k) => { g.globalAlpha = q.q[i] < 0.05 ? 1 : 0.3; if (how === 'diff') { line(g, [[X(k), Y(q.lo[i])], [X(k), Y(q.hi[i])]], ink[WHAT[what(my)].tone], 1); put(k, q.diff[i], ink[WHAT[what(my)].tone]); } else { if (how === 'both') line(g, [[X(k), Y(q.a[i])], [X(k), Y(q.b[i])]], ink.axis, 1); if (how !== 'b') put(k, q.a[i], ca); if (how !== 'a') put(k, q.b[i], cb); } }); g.globalAlpha = 1;
    },
    at(x, w, h, q) { const b = this.box(w, h), k = Math.floor((x - b.l) / (b.r - b.l) * q.diff.length); return k >= 0 && k < q.diff.length ? this.order(q)[k] : -1; },
    hover(x, y, w, h, q) { const i = this.at(x, w, h, q); return i < 0 ? null : `${esc(this.names(this.my)[i])}<br>A ${num(q.a[i])}, B ${num(q.b[i])}<br><b>${signed(q.diff[i])} ${unitOf(this.my, q)}</b>, ${num(q.lo[i])} to ${num(q.hi[i])}<br>adjusted p ${pval(q.q[i])}`; },
    click(x, y, w, h, q) { const i = this.at(x, w, h, q); if (i >= 0) WHAT[what(this.my)].of === 'neu' ? this.my.act.unit(i) : this.my.act.region(i); },
  },
  // A and B over time or frequency, for one neuron or electrode. The bar marks where they differ by more than chance
  lines: {
    box: (w, h) => ({ l: 48, r: w - 12, t: 20, b: h - 34 }), row: (my, q) => (q.map.shape[0] > 1 ? my.elec : 0),
    draw(g, w, h, q) {
      const my = this.my, b = this.box(w, h), n = q.x.length, r = this.row(my, q) * n, how = show(my), W = WHAT[what(my)], x0 = q.x[0], x1 = q.x[n - 1], X = (v) => b.l + (v - x0) / (x1 - x0) * (b.r - b.l), ids = [...Array(n).keys()]; let lo = Infinity, hi = -Infinity; const see = (v) => { if (Number.isFinite(v)) { lo = Math.min(lo, v); hi = Math.max(hi, v); } };
      for (const i of ids) { if (how === 'diff') { see(q.lo[r + i]); see(q.hi[r + i]); } else { if (how !== 'b') { see(q.a[r + i] + q.a_half[r + i]); see(q.a[r + i] - q.a_half[r + i]); } if (how !== 'a') { see(q.b[r + i] + q.b_half[r + i]); see(q.b[r + i] - q.b_half[r + i]); } } } if (how === 'diff' || W.call !== 'spectrum') { lo = Math.min(lo, 0); hi = Math.max(hi, 0); } const pad = (hi - lo) * 0.06 || 1; lo -= pad; hi += pad; const Y = (v) => b.b - (Math.max(lo, Math.min(hi, v)) - lo) / (hi - lo) * (b.b - b.t), pts = (f) => ids.map((i) => [X(q.x[i]), Y(f(r + i))]);
      axes(g, b, niceTicks(x0, x1, Math.max(3, w / 80)), niceTicks(lo, hi, 4), (v) => String(+v.toFixed(2)).replace('-', '−'), (v) => String(+v.toFixed(2)).replace('-', '−'), W.x, X, Y); text(g, how === 'diff' ? `${unitOf(my, q)}, B minus A` : unitOf(my, q), 4, 9);
      const m = q.map.shape[1], first = n - m, at = this.row(my, q) * m; g.fillStyle = ink.ink; const wide = (b.r - b.l) / (n - 1); for (let i = 0; i < m; i++) if (q.map[at + i]) g.fillRect(X(q.x[first + i]) - wide / 2, b.b - 5, wide + 0.5, 4);
      if (lo < 0 && hi > 0) line(g, [[b.l, Y(0)], [b.r, Y(0)]], ink.axis, 1); if (x0 < 0) marker(g, [[X(0), b.t], [X(0), b.b]]);
      if (how === 'diff') { const c = ink[W.tone]; area(g, pts((i) => q.hi[i]), pts((i) => q.lo[i]), c); line(g, pts((i) => q.diff[i]), c); return; }
      const [ca, cb] = tones(my); for (const [k, v, half, c] of [['a', q.a, q.a_half, ca], ['b', q.b, q.b_half, cb]]) { if (how !== 'both' && how !== k) continue; area(g, pts((i) => v[i] + half[i]), pts((i) => v[i] - half[i]), c); line(g, pts((i) => v[i]), c); }
    },
    hover(x, y, w, h, q) { const b = this.box(w, h), n = q.x.length, f = (x - b.l) / (b.r - b.l); if (f < 0 || f > 1) return null; const i = Math.round(f * (n - 1)), k = this.row(this.my, q) * n + i, W = WHAT[what(this.my)]; return `${num(q.x[i], W.x === 'Hz' ? 1 : 2)} ${W.x === 'Hz' ? 'Hz' : 's'}<br>A ${num(q.a[k])}, B ${num(q.b[k])}<br><b>${signed(q.diff[k])} ${unitOf(this.my, q)}</b>, ${num(q.lo[k])} to ${num(q.hi[k])}`; },
    click(x, y, w, h, q) { if (what(this.my) !== 'erp') return; const b = this.box(w, h), n = q.x.length, f = (x - b.l) / (b.r - b.l); if (f >= 0 && f <= 1) this.my.act.moment(Math.round(q.x[Math.round(f * (n - 1))] * 100) / 100); },
  },
  map: {
    box(w, h) { const s = Math.max(40, Math.min(w - 26, h - 16)); return { x: (w - s) / 2, y: 8, s }; },
    draw(g, w, h, q) {
      const my = this.my, o = q.order, n = o.length, b = this.box(w, h), how = show(my), v = q[how === 'diff' ? 'diff' : how], top = reachOf(q, how);
      const pic = raster(this.pic ??= {}, [ask(my).key, my.recs.fmri.data.v, how, theme.id].join(), n, n, (d) => { for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { const k = o[i] * n + o[j], c = rgb('div', i === j ? 0 : v[k] / top * (how === 'diff' && q.q[k] >= 0.05 ? 0.3 : 1)), p = (i * n + j) * 4; d[p] = c[0]; d[p + 1] = c[1]; d[p + 2] = c[2]; d[p + 3] = 255; } });
      g.imageSmoothingEnabled = false; g.drawImage(pic, b.x, b.y, b.s, b.s); if (my.region >= 0) { const u = b.s / n, k = o.indexOf(my.region), z = Math.max(u, 3); g.strokeStyle = ink.ink; g.lineWidth = 1.5; g.strokeRect(b.x, b.y + k * u + u / 2 - z / 2, b.s, z); g.strokeRect(b.x + k * u + u / 2 - z / 2, b.y, z, b.s); }
    },
    at(x, y, w, h, q) { const n = q.order.length, b = this.box(w, h), i = Math.floor((y - b.y) / b.s * n), j = Math.floor((x - b.x) / b.s * n); return i < 0 || j < 0 || i >= n || j >= n ? null : [q.order[i], q.order[j]]; },
    hover(x, y, w, h, q) { const p = this.at(x, y, w, h, q), N = S.info.fmri.names; if (!p) return null; const k = p[0] * q.order.length + p[1]; return p[0] === p[1] ? esc(N[p[0]]) : `${esc(N[p[0]])}<br>${esc(N[p[1]])}<br>A ${num(q.a[k])}, B ${num(q.b[k])}<br><b>${signed(q.diff[k])}</b>, ${num(q.lo[k])} to ${num(q.hi[k])}<br>adjusted p ${pval(q.q[k])}`; },
    click(x, y, w, h, q) { const p = this.at(x, y, w, h, q); if (p) this.my.act.region(p[0]); },
  },
  head: {
    __proto__: scalp,
    values() { const my = this.my, q = got(my), n = S.info.eeg.names.length, how = show(my), v = q[how === 'diff' ? 'diff' : how], out = new Float32Array(n); let lo = Infinity, hi = -Infinity; for (let i = 0; i < n; i++) { out[i] = v[my.band * n + i]; lo = Math.min(lo, out[i]); hi = Math.max(hi, out[i]); } if (how === 'diff') { for (let i = 0; i < n; i++) if (q.q[my.band * n + i] >= 0.05) out[i] *= 0.35; return { out, kind: 'div', max: Math.max(Math.ceil(Math.max(-lo, hi)), 1) }; } return { out: out.map((x) => x - lo), kind: 'amt', max: hi - lo || 1, lo, hi }; },
    draw(g, w, h) { scalp.draw.call(this, g, w, h); },
    hover(x, y, w, h, q) { const i = this.at(x, y, w, h), k = this.my.band * S.info.eeg.names.length + i; return i < 0 ? null : `${esc(S.info.eeg.names[i])}<br>A ${num(q.a[k], 1)}, B ${num(q.b[k], 1)}<br><b>${signed(q.diff[k], 1)} dB</b>, ${num(q.lo[k], 1)} to ${num(q.hi[k], 1)}<br>adjusted p ${pval(q.q[k])}`; },
    click(x, y, w, h) { const i = this.at(x, y, w, h); if (i >= 0) this.my.act.elec(i); },
  },
};
export const reachOf = (q, how) => { if (how !== 'diff') return 0.8; return (q.reach ??= Math.max(0.1, Math.ceil(most(q.diff) * 10) / 10)); };
// One value for each region, from −1 to 1, for the 3D brain. Regions that could be chance are pale
export function onBrain(my) {
  const q = got(my), n = S.info.fmri.names.length, how = show(my), act = what(my) === 'actbrain', v = q[how === 'diff' ? 'diff' : how], o = act ? 0 : Math.max(my.region, 0) * n, top = act ? most(v) || 1 : reachOf(q, how);
  return { top, values: Array.from({ length: n }, (_, i) => (!act && i === my.region ? 0 : v[o + i] / top * (how === 'diff' && q.q[o + i] >= 0.05 ? 0.25 : 1))), says: (i) => `A ${num(q.a[o + i])}, B ${num(q.b[o + i])}<br><b>${signed(q.diff[o + i])}</b>${act ? ` ${unitOf(my, q)}` : ''}, adjusted p ${pval(q.q[o + i])}` };
}

// ------------------------------------------------------------ ranked changes
// One ranked change, in words, and what choosing it selects. id: what is being compared
export function change(id, q, k) {
  const r = q.rank, i = r.i[k], j = r.j[k], F = S.info.fmri?.names, E = S.info.eeg?.names;
  if (WHAT[id].call === 'rate') return { name: S.info.neu.names[i], go: (act) => act.unit(i) };
  if (WHAT[id].call === 'links') return { name: `${F[i]} – ${F[j]}`, go: (act) => act.region(i) };
  if (WHAT[id].call === 'active') return { name: F[i], go: (act) => act.region(i) };
  if (id === 'bands') return { name: `${E[i]}, ${S.res.eeg.bands[j].name.toLowerCase()}`, go: (act) => { act.elec(i); act.band(j); } };
  const x = q.x[(q.x.length - q.map.shape[1]) + j]; return { name: `${E[i]}, at ${id === 'erp' ? `${Math.round(x * 1000)} ms` : `${num(x, 0)} Hz`}`, go: (act) => { act.elec(i); if (id === 'erp') act.moment(Math.round(x * 100) / 100); else { const b = S.res.eeg.bands.findIndex((B) => x >= B.lo && x < B.hi); if (b >= 0) act.band(b); } } };
}
const isOn = (id, q, k, my) => { const r = q.rank, i = r.i[k], j = r.j[k], c = WHAT[id].call; return c === 'rate' ? i === my.unit : c === 'links' ? i === my.region || j === my.region : c === 'active' ? i === my.region : i === my.elec && (id !== 'bands' || j === my.band); };
export function rows(list, q, id, my, unit) {
  let top = 0; for (const k of list) top = Math.max(top, Math.abs(q.rank.lo[k]), Math.abs(q.rank.hi[k])); const X = (v) => 50 + Math.max(-1, Math.min(1, v / top)) * 50, r = q.rank;
  return `<ul>${list.map((k) => `<li data-k="${k}" class="${r.q[k] < 0.05 ? '' : 'faint'}${isOn(id, q, k, my) ? ' on' : ''}"><button type="button">${esc(change(id, q, k).name)}</button><b title="A ${num(r.a[k])}, B ${num(r.b[k])}. p is adjusted for everything compared">${signed(r.diff[k])}${unit} <small>p ${pval(r.q[k])}</small></b><div class="range"><i class="zero"></i><i class="ci" style="left:${X(r.lo[k])}%;width:${X(r.hi[k]) - X(r.lo[k])}%"></i><i class="dot" style="left:${X(r.diff[k])}%;background:${css('div', r.diff[k] / top)}"></i></div></li>`).join('')}</ul>`;
}
export function listen(box, q, id, my) { box.querySelectorAll('[data-k] button').forEach((b) => { b.onclick = () => change(id, q, +b.closest('li').dataset.k).go(my.act); }); }
export function changedHtml(my) {
  const c = from(my), q = got(c), id = what(c), { a, b } = sides(c), u = unitOf(c, q); if (!q.rank) return `<p>${esc(WHAT[id].t)} looks at one neuron, so there’s nothing to rank. Compare “Firing rates” to rank every neuron.</p>`;
  const n = q.rank.i.length, list = [...Array(Math.min(n, 30)).keys()]; return `<p>${esc(WHAT[id].t)}, from A (${esc(words(a))}) to B (${esc(words(b))}). ${q.rank.passed.toLocaleString()} of ${q.rank.tested.toLocaleString()} changed more than chance explains.</p>${rows(list, q, id, my, u === '%' ? '%' : u === 'correlation' ? '' : ` ${u}`)}<p class="side-note">The clearest changes come first. Bars are 95% intervals. Faint rows could be chance. Click one to choose it in the other views.${n > 30 ? ' Export has the rest.' : ''}</p>`;
}
// Links of the chosen region that changed most
export function linksOf(my, q) { const r = q.rank, all = [...r.i.keys()].filter((k) => r.i[k] === my.region || r.j[k] === my.region).slice(0, 14), other = (k) => S.info.fmri.names[r.i[k] === my.region ? r.j[k] : r.i[k]], how = show(my); if (how === 'diff') return { html: rows(all, q, 'strongest', my, '').replace(/<button type="button">[^<]*<\/button>/g, () => '<button type="button"></button>'), names: all.map(other), list: all };
  const n = S.info.fmri.names.length, v = q[how], ids = [...Array(n).keys()].filter((i) => i !== my.region).sort((x, y) => v[my.region * n + y] - v[my.region * n + x]).slice(0, 12); return { html: `<ul>${ids.map((i) => `<li data-i="${i}"><button type="button">${esc(S.info.fmri.names[i])}</button><b>${num(v[my.region * n + i])}</b></li>`).join('')}</ul>`, names: null, list: null }; }

export function csv(my) {
  const c = from(my), q = got(c), id = what(c), cell = (s) => `"${String(s).replace(/"/g, '""')}"`, { a, b } = sides(c), f = (v) => (v === null || !Number.isFinite(v) ? '' : +v.toPrecision(6)); const head = `# ${WHAT[id].t}. A: ${words(a)}. B: ${words(b)}. difference = B minus A, in ${unitOf(c, q)}\n`;
  if (!q.rank) return `${head}time_s,a,b,difference,low_95,high_95,passes\n${[...q.x.keys()].map((i) => [f(q.x[i]), f(q.a[i]), f(q.b[i]), f(q.diff[i]), f(q.lo[i]), f(q.hi[i]), q.map[i] ? 'yes' : 'no'].join()).join('\n')}\n`;
  const r = q.rank; return `${head}what,a,b,difference,low_95,high_95,p_adjusted\n${[...r.i.keys()].map((k) => [cell(change(id, q, k).name), f(r.a[k]), f(r.b[k]), f(r.diff[k]), f(r.lo[k]), f(r.hi[k]), f(r.q[k])].join()).join('\n')}\n`;
}
export const looksTwice = (my, q) => WHAT[what(my)].call === 'rate' && q.rank && [...q.rank.i.keys()].slice(0, q.rank.passed).some((k, _, l) => l.some((m) => q.rank.i[m] > q.rank.i[k] && twin(q.rank.i[k], q.rank.i[m])));
