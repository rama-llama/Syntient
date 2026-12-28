import { startEngine } from './engine.js?v=2';
import { Brain3D } from './brain3d.js?v=2';
import * as P from './panels.js?v=2';
import { rgb, netRgb, netCss, ramp, setTheme, theme } from './color.js?v=2';

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
const { esc, num, clock } = P;

const S = { info: null, res: null, region: -1, elec: -1, band: 2, t: 0, duration: 1, map: 'links', look: 'surface', elecs: true, rmax: 0.8, scalp: 'now', clear: false, conn: 'whole', win: null, version: 0, eegWin: null, hidden: new Set(), big: null };
let engine, brain, playing = false;

// -------------------------------------------------------------- shared moves
const act = {
  region(i, follow = true) {
    if (i === S.region) return;
    S.region = i; P.slices.mm = null;
    if (follow && S.info.nearest && i >= 0) S.elec = S.info.nearest[i];
    refresh();
  },
  elec(i) { S.elec = i; refresh(); },
  band(i) { S.band = i; refresh(); },
  time(t) { S.t = Math.max(0, Math.min(S.duration, t)); tick(); },
  colors: () => regionColors(),
  redraw: () => refresh(),
};
P.connect(S, act);

// ------------------------------------------------------------ colouring brain
const MAPS = {
  links: ['Links to selected region', 'div', () => `correlation, −${S.rmax} to ${S.rmax}`],
  now: ['Signal right now', 'div', () => 'SD from average, −2.5 to 2.5'],
  eeg: ['Tracks EEG rhythm', 'div', () => 'correlation, −0.8 to 0.8'],
  net: ['Networks', null, () => ''],
  strength: ['Average connection', 'div', () => 'mean correlation, −0.3 to 0.3'],
  hubs: ['Hubs (betweenness)', 'amt', () => 'low to high'],
};
function regionValues() {
  const f = S.res.fmri, n = f.net.length, c = S.res.coupling, out = [];
  const nt = f.ts.shape[1], p = Math.min(S.t / f.tr, nt - 1), a = Math.floor(p), b = Math.min(a + 1, nt - 1), top = Math.max(...f.betweenness, 1e-9), fc = P.currentFC();
  for (let i = 0; i < n; i++) {
    if (S.map === 'links') out.push(S.region < 0 ? 0 : i === S.region ? 1 : fc[S.region * n + i] / S.rmax);
    else if (S.map === 'now') out.push((f.ts[i * nt + a] * (1 - p + a) + f.ts[i * nt + b] * (p - a)) / 2.5);
    else if (S.map === 'eeg') out.push(c && S.elec >= 0 ? c.r[(S.band * c.r.shape[1] + S.elec) * n + i] / 0.8 : 0);
    else if (S.map === 'strength') out.push(f.strength[i] / 0.3);
    else if (S.map === 'hubs') out.push(f.betweenness[i] / top);
    else out.push(0);
  }
  return out;
}
const regionRgb = (v, i) => (S.map === 'net' ? netRgb(S.res.fmri.net[i], S.res.fmri.nets) : rgb(MAPS[S.map][1], v));
function regionColors() {
  if (!S.res?.fmri) return null;
  const v = regionValues(), out = new Uint8Array(v.length * 4);
  v.forEach((q, i) => { const c = regionRgb(q, i); out.set([...c, 255], i * 4); });
  return out;
}

function paintBrain() {
  if (!brain || brain.failed) return;
  const f = S.res.fmri, balls = [], edges = [];
  brain.mode = S.look; brain.sel = S.region;
  if (f) {
    const n = f.net.length, xyz = S.info.fmri.xyz, v = regionValues(), at = (i) => [xyz[i * 3], xyz[i * 3 + 1], xyz[i * 3 + 2]];
    brain.setColors(regionColors());
    if (S.look === 'glass') {
      const top = Math.max(...f.degree, 1), fc = P.currentFC(), small = Math.min(1, Math.sqrt(100 / n));
      for (let i = 0; i < n; i++) balls.push({ p: at(i), r: (2.2 + 3.2 * f.degree[i] / top) * small, c: regionRgb(v[i], i), id: i, on: i === S.region });
      for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
        if (!f.adjacency[i * n + j]) continue;
        const mine = i === S.region || j === S.region;
        if (S.map === 'links' && S.region >= 0 && !mine) continue;
        const c = S.map === 'net' ? (f.net[i] === f.net[j] ? netRgb(f.net[i], f.nets) : theme.back) : rgb('div', fc[i * n + j] / S.rmax);
        edges.push({ a: at(i), b: at(j), c, w: mine ? 3 : 1.3 });
      }
    }
  } else brain.setColors(new Uint8Array(4));
  if (S.info.eeg && (S.elecs || !f)) {
    const mm = S.info.eeg.mm, V = f ? null : P.scalp.values();
    for (let i = 0; i < mm.length / 3; i++) balls.push({ p: [mm[i * 3], mm[i * 3 + 1], mm[i * 3 + 2]], r: i === S.elec ? 4.2 : 2.8, c: V ? rgb(V.kind, V.out[i] / V.max) : i === S.elec ? rgb('amt', theme.dark ? 0.8 : 0.66) : theme.dark ? [140, 151, 170] : [120, 131, 150], id: 5000 + i, on: i === S.elec });
  }
  brain.setMarks(balls, edges); brain.draw();
}

// -------------------------------------------------------------------- views
const both = (i) => i.fmri && i.eeg;
const VIEWS = [
  { id: 'brain', title: 'Brain', w: 5, h: 4, need: () => true, custom: brainPanel },
  { id: 'matrix', title: 'Connections', w: 4, h: 4, need: (i) => i.fmri, p: P.matrix, bar: matrixBar, foot: matrixFoot },
  { id: 'links', title: 'Strongest links', w: 3, h: 4, need: (i) => i.fmri, custom: linksPanel },
  { id: 'signal', title: 'Region signal', w: 6, h: 2, need: (i) => i.fmri, p: P.signalView, foot: signalFoot },
  { id: 'spectro', title: 'EEG spectrogram', w: 6, h: 2, need: (i) => i.eeg, p: P.spectro, sub: elecName },
  { id: 'scalp', title: 'Scalp map', w: 3, h: 3, need: (i) => i.eeg, p: P.scalp, bar: scalpBar, foot: scalpFoot },
  { id: 'traces', title: 'EEG recording', w: 6, h: 3, need: (i) => i.eeg, p: P.traces, sub: () => '10 seconds around the time below' },
  { id: 'psd', title: 'Power spectrum', w: 3, h: 3, need: (i) => i.eeg, p: P.psd, foot: () => el('span', { innerHTML: `<i class="key" style="background:var(--eeg)"></i>${esc(elecName())} <i class="key" style="background:var(--plot-axis)"></i>all electrodes, µV²/Hz` }) },
  { id: 'ring', title: 'Network ring', w: 4, h: 4, need: (i) => i.fmri, p: P.ring, foot: netLegend },
  { id: 'carpet', title: 'Every region over time', w: 8, h: 4, need: (i) => i.fmri, p: P.carpet, foot: () => legend('div', '−2.5', '2.5', 'SD from average') },
  { id: 'slices', title: 'Scan slices', w: 12, h: 3, need: (i) => i.fmri?.volume, p: P.slices, sub: () => 'colored like the 3D brain' },
];
function elecName() { return S.elec >= 0 && S.info.eeg ? S.info.eeg.names[S.elec] : ''; }
const live = [];

function legend(kind, a, b, label) { return el('span', { className: 'lg', innerHTML: `<span>${a}</span><i style="background:linear-gradient(90deg,${ramp(kind)})"></i><span>${b}</span> <span>${label}</span>` }); }
function netLegend() { const f = S.res.fmri; return el('span', { className: 'nets', innerHTML: f.nets.map((n, i) => `<span><i class="key" style="background:${netCss(i, f.nets)}"></i>${esc(n)}</span>`).join('') }); }
function signalFoot() { return el('span', { innerHTML: `<i class="key" style="background:var(--fmri)"></i>fMRI, ${esc(S.info.fmri.names[S.region] || '')}` + (S.res.coupling ? ` <i class="key" style="background:var(--eeg)"></i>expected from ${esc(elecName())} ${S.res.eeg.bands[S.band].name.toLowerCase()} power` : '') + ', in SD' }); }
function seg(label, items, get, set) {
  const g = el('div', { className: 'seg', role: 'group', ariaLabel: label });
  for (const [k, t] of items) { const b = el('button', { type: 'button', textContent: t }); b.onclick = () => { set(k); refresh(); }; b.dataset.k = k; g.append(b); }
  g.sync = () => [...g.children].forEach((b) => b.setAttribute('aria-pressed', b.dataset.k === String(get())));
  return g;
}
function matrixBar() {
  const s = seg('Time span', [['whole', 'Whole scan'], ['now', '60 s window']], () => S.conn, (k) => { S.conn = k; if (k === 'whole') S.win = null; else wantWindow(); });
  return s;
}
function matrixFoot() {
  const out = el('div', { className: 'mfoot' }, legend('div', `−${S.rmax}`, S.rmax, 'correlation'));
  if (S.conn === 'whole' && S.res.fmri.neff) { const c = el('label', { className: 'tick', title: 'Blank out links whose 95% interval includes zero' }), i = el('input', { type: 'checkbox', checked: S.clear }); i.onchange = () => { S.clear = i.checked; refresh(); }; c.append(i, ' Hide uncertain links'); out.append(c); }
  return out;
}
function scalpBar() { return seg('Scalp map shows', [['now', 'Now'], ['mean', 'Average'], ...(S.res.coupling ? [['fmri', 'Link to region']] : [])], () => S.scalp, (k) => { S.scalp = k; }); }
function scalpFoot() { const V = P.scalp.values(), b = S.res.eeg.bands[S.band].name; return S.scalp === 'fmri' && S.res.coupling ? legend('div', '−0.8', '0.8', 'correlation with fMRI') : S.scalp === 'now' ? legend('div', '−2.5', '2.5', `${b.toLowerCase()} power, SD`) : legend('amt', '0', V.max.toFixed(0), `µV, ${b.toLowerCase()}`); }

function brainPanel(body, head) {
  const c = el('canvas', { tabIndex: 0, ariaLabel: '3D brain. Drag or use arrow keys to turn it. Click a region to select it.' }); c.setAttribute('role', 'img'); c.className = 'fill';
  const wrap = el('div', { className: 'canvas-wrap' }, c), foot = el('div', { className: 'foot' });
  const map = el('select', { ariaLabel: 'Color the brain by' });
  for (const [k, m] of Object.entries(MAPS)) if (S.res.fmri && (k !== 'eeg' || S.res.coupling)) map.append(new Option(m[0], k));
  map.onchange = () => { S.map = map.value; refresh(); };
  const look = seg('Look', [['surface', 'Surface'], ['glass', 'Network']], () => S.look, (k) => { S.look = k; });
  const bar = el('div', { className: 'bar-in' }); if (S.res.fmri) bar.append(map, look); head.append(bar);
  const turn = el('div', { className: 'turn' });
  for (const [k, t] of [['angle', 'Angle'], ['left', 'Left'], ['right', 'Right'], ['top', 'Top'], ['front', 'Front'], ['back', 'Back']]) turn.append(el('button', { type: 'button', textContent: t, onclick: () => brain.view(k) }));
  turn.append(el('button', { type: 'button', textContent: '+', ariaLabel: 'Zoom in', onclick: () => brain.zoomBy(1.2) }), el('button', { type: 'button', textContent: '−', ariaLabel: 'Zoom out', onclick: () => brain.zoomBy(1 / 1.2) }));
  if (S.info.eeg && S.res.fmri) { const b = el('button', { type: 'button', textContent: 'Electrodes', ariaPressed: String(S.elecs) }); b.onclick = () => { S.elecs = !S.elecs; b.ariaPressed = String(S.elecs); paintBrain(); }; turn.append(b); }
  body.append(wrap, turn, foot);
  const name = (i) => (i >= 5000 ? S.info.eeg.names[i - 5000] : S.info.fmri?.names[i]);
  try {
    brain = new Brain3D(c, {
      onPick: (i) => { if (i >= 5000) act.elec(i - 5000); else if (i >= 0) act.region(i); },
      onHover: (i, e) => { c.style.cursor = i >= 0 ? 'pointer' : 'grab'; if (i < 0) return tip(null); let s = esc(name(i)); if (i < 5000 && S.map !== 'net') { const v = regionValues()[i]; s += `<br><b>${{ links: 'r = ' + num(i === S.region ? 1 : v * S.rmax), now: num(v * 2.5, 1) + ' SD', eeg: 'r = ' + num(v * 0.8), strength: 'mean r = ' + num(v * 0.3), hubs: num(S.res.fmri.betweenness[i], 3) }[S.map]}</b>`; } else if (i < 5000) s += `<br>${esc(S.res.fmri.nets[S.res.fmri.net[i]])}`; tip(s, e); },
    });
  } catch (e) { console.error(e); brain = { failed: true, draw() {}, view() {} }; }
  if (brain.failed) wrap.append(el('p', { className: 'none', textContent: '3D graphics are turned off in this browser. The other views still work.' }));
  else brain.setRegions(S.info.fmri ? S.info.fmri.xyz : null);
  return { full() { map.value = S.map; look.sync(); paintBrain(); foot.replaceChildren(S.res.fmri ? (S.map === 'net' ? netLegend() : legend(MAPS[S.map][1], '', '', MAPS[S.map][2]())) : scalpFoot()); if (S.map === 'eeg' && S.res.coupling) foot.append(` · ${elecName()}, ${S.res.eeg.bands[S.band].name.toLowerCase()}`); foot.append(el('span', { className: 'right', textContent: 'schematic surface' })); }, time() { if (S.map === 'now' || !S.res.fmri) paintBrain(); }, png: () => { brain._render(); return c; } };
}

function linksPanel(body) {
  const box = el('div', { className: 'links' }); body.append(box);
  return {
    full() {
      const f = S.res.fmri, n = f.net.length, i = S.region, fc = P.currentFC(), N = S.info.fmri.names; if (i < 0) return;
      const all = [...Array(n).keys()].filter((j) => j !== i).sort((a, b) => fc[i * n + b] - fc[i * n + a]), top = Math.min(6, Math.ceil((n - 1) / 2)), pick = [...all.slice(0, top), ...all.slice(-Math.min(3, n - 1 - top))];
      const X = (r) => 50 + r * 50;
      const row = (label, r, q, extra, j) => { const a = q ? `<i class="ci" style="left:${X(q[0])}%;width:${X(q[1]) - X(q[0])}%"></i>` : ''; return `<li${j >= 0 ? ` data-j="${j}"` : ''}>${j >= 0 ? `<button type="button">${esc(label)}</button>` : `<span>${esc(label)}</span>`}<b>${num(r)}</b><div class="range"><i class="zero"></i>${a}<i class="dot" style="left:${X(r)}%;background:rgb(${rgb('div', r / S.rmax)})"></i></div>${extra || ''}</li>`; };
      const est = (r) => (S.win ? null : P.ci(r, f.neff));
      let h = `<p><i class="key" style="background:${netCss(f.net[i], f.nets)}"></i>${esc(f.nets[f.net[i]])}${f.detected && f.nets[f.net[i]] !== 'Ungrouped' ? ' (found in this scan)' : ''}</p><ul>${pick.slice(0, top).map((j) => row(N[j], fc[i * n + j], est(fc[i * n + j]), '', j)).join('')}</ul><h3>Most opposed</h3><ul>${pick.slice(top).reverse().map((j) => row(N[j], fc[i * n + j], est(fc[i * n + j]), '', j)).join('')}</ul>`;
      const c = S.res.coupling;
      if (c) {
        const [nb, nc] = c.r.shape; let best = [0, 0, 0]; for (let b = 0; b < nb; b++) for (let e = 0; e < nc; e++) { const r = c.r[(b * nc + e) * n + i]; if (Math.abs(r) > Math.abs(best[0])) best = [r, b, e]; }
        const now = c.r[(S.band * nc + S.elec) * n + i], q = c.q[(S.band * nc + S.elec) * n + i], q2 = c.q[(best[1] * nc + best[2]) * n + i];
        h += `<h3>fMRI and EEG</h3><ul>${row(`${elecName()} ${S.res.eeg.bands[S.band].name.toLowerCase()}`, now, P.ci(now, c.neff), `<small>adjusted p ${P.pval(q)}</small>`, -1)}${row(`Strongest: ${S.info.eeg.names[best[2]]} ${S.res.eeg.bands[best[1]].name.toLowerCase()}`, best[0], null, `<small>adjusted p ${P.pval(q2)}</small>`, -1)}</ul>`;
      } else if (S.info.eeg) h += `<h3>fMRI and EEG</h3><p class="side-note">${esc(S.res.coupling_error || 'To compare them, both must be recorded at the same time. Say so when you open the files.')}</p>`;
      h += `<p class="side-note">${S.win ? 'Short windows are noisy, so no intervals are shown.' : f.neff ? 'Bars show 95% intervals, −1 to 1. They are approximate.' : 'Partial correlation has no simple interval, so none is shown.'}</p>`;
      box.innerHTML = h;
      box.querySelectorAll('[data-j] button').forEach((b) => { b.onclick = () => act.region(+b.closest('li').dataset.j); });
    },
  };
}

function buildViews() {
  const grid = $('views'); grid.replaceChildren(); live.length = 0; brain = null; watch.disconnect(); seen.clear(); stale.clear();
  const list = $('views-list'); list.replaceChildren();
  const shown = VIEWS.filter((q) => q.need(S.info)), open = shown.filter((q) => !S.hidden.has(q.id));
  for (const q of shown) { const i = el('input', { type: 'checkbox', checked: !S.hidden.has(q.id) }); i.onchange = () => { S.hidden[i.checked ? 'delete' : 'add'](q.id); S.big = null; buildViews(); refresh(); }; list.append(el('label', { className: 'tick' }, i, ' ' + q.title)); }
  const single = !both(S.info);
  for (const q of open) {
    const sub = el('span', { className: 'sub' }), head = el('div', { className: 'vh' }, el('h2', { textContent: q.title }), sub), body = el('div', { className: 'vb' });
    const sec = el('section', { className: 'view', id: 'v-' + q.id }, head, body); sec.setAttribute('aria-label', q.title);
    const [w, h, order] = (single && (S.info.eeg ? { brain: [4, 3, 1], traces: [8, 3, 2], spectro: [6, 3, 3], scalp: [3, 3, 4], psd: [3, 3, 5] } : { signal: [12, 2, 0] })[q.id]) || [q.w, q.h, 0];
    sec.style.order = order;
    sec.style.setProperty('--w', w); sec.style.setProperty('--h', h);
    let v;
    if (q.custom) v = q.custom(body, head);
    else {
      const c = el('canvas', { className: 'fill' }), wrap = el('div', { className: 'canvas-wrap' }, c), foot = el('div', { className: 'foot' });
      c.setAttribute('role', 'img'); c.setAttribute('aria-label', q.title); body.append(wrap); if (q.foot) body.append(foot);
      const bar = q.bar?.(); if (bar) head.append(bar);
      const draw = () => { const d = devicePixelRatio || 1, W = wrap.clientWidth, H = wrap.clientHeight; if (!W || !H || !S.res) return; if (c.width !== Math.round(W * d) || c.height !== Math.round(H * d)) { c.width = Math.round(W * d); c.height = Math.round(H * d); } const g = c.getContext('2d'); g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, W, H); q.p.draw(g, W, H); };
      const at = (e) => { const r = c.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top, r.width, r.height]; };
      let drag = false;
      c.onpointermove = (e) => { tip(q.p.hover?.(...at(e)), e); if (drag && ['signal', 'spectro'].includes(q.id)) q.p.click(...at(e)); };
      c.onpointerleave = () => tip(null); c.onpointerdown = (e) => { drag = true; q.p.click?.(...at(e)); }; addEventListener('pointerup', () => { drag = false; });
      new ResizeObserver(draw).observe(wrap);
      v = { full() { bar?.sync(); if (q.sub) sub.textContent = q.sub(); if (q.foot) foot.replaceChildren(q.foot()); draw(); }, time: ['matrix', 'psd', 'slices', 'ring'].includes(q.id) ? () => { if (q.id === 'slices' && S.map === 'now') draw(); } : q.id === 'scalp' ? () => { if (S.scalp === 'now') draw(); } : draw, png: () => c };
    }
    const tools = el('div', { className: 'tools' });
    if (v.png) tools.append(el('button', { type: 'button', title: 'Save picture', ariaLabel: `Save ${q.title} as a picture`, innerHTML: '<svg viewBox="0 0 16 16"><path d="M8 2v8M4.5 7 8 10.5 11.500 7M3 13.500h10"/></svg>', onclick: () => savePng(q, v.png()) }));
    const big = el('button', { type: 'button', title: 'Enlarge', ariaLabel: `Enlarge ${q.title}`, innerHTML: '<svg viewBox="0 0 16 16"><path d="M9.500 2.500h4v4M6.500 13.500h-4v-4M13.500 2.500 9 7M2.500 13.500 7 9"/></svg>' });
    big.onclick = () => { S.big = S.big === q.id ? null : q.id; showBig(); }; tools.append(big); head.append(tools);
    grid.append(sec); live.push({ q, v, sec }); watch.observe(sec);
  }
  if (!open.length) grid.append(el('p', { className: 'none', textContent: 'Every view is hidden. Turn some on under Views.' }));
  showBig();
}
function showBig() { document.body.classList.toggle('one', !!S.big); live.forEach(({ q, sec }) => sec.classList.toggle('big', q.id === S.big)); }

// ----------------------------------------------------------------- updating
// Views scrolled out of sight are skipped while time runs, then caught up
const seen = new Set(), stale = new Set();
const watch = new IntersectionObserver((list) => list.forEach((e) => { if (!e.isIntersecting) return seen.delete(e.target); seen.add(e.target); if (stale.delete(e.target)) live.find((q) => q.sec === e.target)?.v.time?.(); }));
let queued = false;
function refresh() { if (queued || !S.res) return; queued = true; requestAnimationFrame(() => { queued = false; live.forEach(({ v }) => v.full()); sidebar(); }); }
function tick() {
  $('time').value = S.t; $('time-out').textContent = `${clock(S.t)} / ${clock(S.duration)}`; $('time').setAttribute('aria-valuetext', clock(S.t));
  live.forEach(({ v, sec }) => { if (seen.has(sec)) v.time?.(); else stale.add(sec); }); wantEeg(); if (S.conn === 'now') wantWindow();
}
function latest(fn) { let busy = false, again = false; const go = async () => { if (busy) { again = true; return; } busy = true; try { await fn(); } catch (e) { console.warn(e); } busy = false; if (again) { again = false; go(); } }; return go; }
const wantEeg = latest(async () => {
  if (!S.info?.eeg || S.hidden.has('traces')) return;
  const off = S.res.settings.offset || 0, W = S.eegWin, a = S.t; if (W && W.v === S.version && a > W.start + 2 && a < W.start + 8) return;
  const r = await engine.call('eeg_window', { start: S.t + off - 5 }); r.start -= off; r.v = S.version; S.eegWin = r; live.find((x) => x.q.id === 'traces')?.v.full();
});
const wantWindow = latest(async () => {
  if (!S.info?.fmri || S.conn !== 'now') return;
  const w = await engine.call('window_fc', { t: S.t, seconds: 60 }); if (S.conn !== 'now' || S.win?.start === w.start && S.win.v === S.version) return;
  w.v = S.version; S.win = w; live.filter(({ q }) => ['matrix', 'links', 'ring', 'brain'].includes(q.id)).forEach(({ v }) => v.full());
});

function sidebar() {
  const { fmri, eeg } = S.info;
  if (fmri) { $('region').value = S.region; const f = S.res.fmri, i = S.region, x = fmri.xyz; $('region-note').textContent = i < 0 ? '' : `${f.nets[f.net[i]]}` + (fmri.placed ? `, at ${[0, 1, 2].map((k) => num(x[i * 3 + k], 0)).join(', ')} mm` : ''); }
  if (eeg) { $('elec').value = S.elec; $('elec-note').textContent = S.info.nearest && S.region >= 0 && S.elec === S.info.nearest[S.region] ? 'Closest to the selected region. EEG mixes signals from many places.' : ''; [...$('band').children].forEach((b, i) => b.setAttribute('aria-pressed', i === S.band)); }
}
const tipEl = $('tip');
function tip(html, e) { if (!html) { tipEl.hidden = true; return; } tipEl.innerHTML = html; tipEl.hidden = false; const w = tipEl.offsetWidth, h = tipEl.offsetHeight; tipEl.style.left = Math.min(innerWidth - w - 8, e.clientX + 14) + 'px'; tipEl.style.top = (e.clientY + 16 + h > innerHeight ? e.clientY - h - 10 : e.clientY + 16) + 'px'; }

// ----------------------------------------------------------------- analysis
const settings = () => ({ lo: +$('lo').value, hi: +$('hi').value, kind: $('kind').value, density: $('density').value / 100, gsr: $('gsr').checked, eeg_lo: +$('eeg_lo').value, eeg_hi: +$('eeg_hi').value, reref: $('reref').checked, offset: +$('offset').value || 0 });
let lastGood = null;
async function analyse(first) {
  const p = settings(); note('');
  if (!(p.lo >= 0 && p.hi > p.lo && p.eeg_lo > 0 && p.eeg_hi > p.eeg_lo)) return note('Each “to” frequency must be higher than its “from” frequency.');
  document.body.classList.add('busy');
  try {
    S.res = await engine.call('analyze', p); lastGood = p; S.version++; S.win = null; S.eegWin = first ? null : S.eegWin;
    S.rmax = p.kind === 'partial' && S.res.fmri ? Math.max(0.05, Math.ceil([...S.res.fmri.fc].reduce((m, r) => (r < 0.999 ? Math.max(m, Math.abs(r)) : m), 0) * 20) / 20) : 0.8;
    if (S.res.eeg) S.band = Math.min(S.band, S.res.eeg.bands.length - 1);
    if (!S.res.coupling) { if (S.map === 'eeg') S.map = 'links'; if (S.scalp === 'fmri') S.scalp = 'now'; }
    if (first) { $('band').replaceChildren(...(S.res.eeg?.bands || []).map((b, i) => el('button', { type: 'button', textContent: b.name, title: `${b.lo} to ${b.hi} Hz`, onclick: () => act.band(i) }))); buildViews(); }
    refresh(); tick();
  } catch (e) { note(e.message); } finally { document.body.classList.remove('busy'); }
}
const later = (() => { let t; return () => { clearTimeout(t); t = setTimeout(() => analyse(false), 250); }; })();

async function show(info) {
  S.info = info; S.t = 0; stop(); S.big = null; S.eegScale = 0; P.slices.mm = null; S.conn = 'whole'; S.win = null; S.map = 'links'; S.scalp = 'now';
  S.duration = info.fmri ? info.fmri.volumes * info.fmri.tr : info.eeg.seconds; $('time').max = S.duration; $('time').step = S.duration > 600 ? 1 : 0.1;
  const opts = (names) => names.map((n, i) => new Option(n, i));
  $('sel-region').hidden = $('set-fmri').hidden = !info.fmri; $('sel-elec').hidden = $('sel-band').hidden = $('set-eeg').hidden = !info.eeg; $('offset-row').hidden = !info.together;
  $('region').replaceChildren(...(info.fmri ? opts(info.fmri.names) : [])); $('elec').replaceChildren(...(info.eeg ? opts(info.eeg.names) : []));
  S.region = -1; S.elec = info.eeg ? 0 : -1;
  if (info.fmri) { const x = info.fmri.xyz; let b = 0, m = 1e9; for (let i = 0; i < x.length / 3; i++) { const d = (x[i * 3] + 25) ** 2 + (x[i * 3 + 1] + 92) ** 2 + (x[i * 3 + 2] - 12) ** 2; if (d < m) { m = d; b = i; } } S.region = b; if (info.nearest) S.elec = info.nearest[b]; }
  const parts = []; if (info.fmri) parts.push(`${info.fmri.names.length} regions, ${info.fmri.volumes} scans, TR ${+info.fmri.tr.toFixed(3)} s`); if (info.eeg) parts.push(`${info.eeg.names.length} electrodes, ${clock(info.eeg.seconds)} at ${+info.eeg.fs.toFixed(1)} Hz`);
  $('data-label').innerHTML = `${info.simulated ? '<b class="sim">Simulated sample</b> ' : ''}<span>${parts.join(' · ')}</span>`;
  exportMenu(); await analyse(true);
  if (!info.simulated && info.notes.length) note(info.notes);
}
function note(m) { const n = $('notes'), a = Array.isArray(m) ? m : m ? [m] : []; n.hidden = !a.length; n.replaceChildren(el('ul', {}, ...a.map((t) => el('li', { textContent: t }))), el('button', { type: 'button', className: 'btn', textContent: 'Close', onclick: () => { n.hidden = true; } })); }

// ------------------------------------------------------------------- export
function save(name, data, type) { const a = el('a', { href: URL.createObjectURL(new Blob([data], { type })), download: name }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }
function savePng(q, c) {
  const o = document.createElement('canvas'), k = devicePixelRatio || 1; o.width = c.width; o.height = c.height + 34 * k; const g = o.getContext('2d'), cs = getComputedStyle(document.documentElement);
  g.fillStyle = cs.getPropertyValue('--surface'); g.fillRect(0, 0, o.width, o.height); g.drawImage(c, 0, 34 * k); g.fillStyle = cs.getPropertyValue('--ink'); g.font = `bold ${14 * k}px "Atkinson Hyperlegible", sans-serif`;
  g.fillText(`${q.title}${S.info.simulated ? ' (simulated data)' : ''}`, 12 * k, 22 * k); o.toBlob((b) => save(`neurobridge_${q.id}.png`, b, 'image/png'));
}
function script() {
  const py = (x) => (typeof x === 'boolean' ? (x ? 'True' : 'False') : JSON.stringify(x)), args = Object.entries(lastGood).map(([k, x]) => `    ${k}=${py(x)},`).join('\n');
  const o = S.opened, load = S.info.simulated ? 's.load_sample()' : `files = [${o.names.map((n) => JSON.stringify(n)).join(', ')}]   # put the right folder in front of each name\ns.open([(f, open(f, "rb").read()) for f in files], tr=${o.tr ?? 'None'}, fs=${o.fs ?? 'None'}, table=${py(o.table)}, together=${py(o.together)})`;
  const t = [...(S.info.fmri ? ['connectivity', 'regions', 'signals'] : []), ...(S.info.eeg ? ['eeg_power'] : []), ...(S.res.coupling ? ['coupling'] : [])];
  return `"""Repeats this NeuroBridge analysis. Needs Python 3 and NumPy.\nRun it from the "python" folder of https://github.com/rama-llama/neurobridge"""\nfrom neurobridge import Session\n\ns = Session()\n${load}\nr = s.analyze(\n${args}\n)\nfor name in ${JSON.stringify(t)}:\n    with open(name + ".csv", "w") as f:\n        f.write(s.table(name)["text"])\n    print("Saved", name + ".csv")\n`;
}
function exportMenu() {
  const m = $('export-list'); m.replaceChildren(); const add = (t, d, fn) => m.append(el('button', { type: 'button', onclick: async () => { $('export-menu').open = false; try { await fn(); } catch (e) { note(e.message); } } }, el('b', { textContent: t }), el('span', { textContent: d })));
  const csv = (w) => async () => save(`${w}.csv`, (await engine.call('table', { what: w })).text, 'text/csv'), i = S.info;
  add('Python script', 'repeats this exact analysis', async () => save('neurobridge_analysis.py', script(), 'text/x-python'));
  if (i.fmri) { add('Connections', 'region by region table (.csv)', csv('connectivity')); add('Regions', 'positions and network measures (.csv)', csv('regions')); add('Region signals', 'filtered fMRI over time (.csv)', csv('signals')); }
  if (i.eeg) add('EEG power', 'average per electrode and rhythm (.csv)', csv('eeg_power'));
  if (i.together) add('fMRI and EEG links', 'every electrode, rhythm and region (.csv)', csv('coupling'));
}

// --------------------------------------------------------------------- play
let raf, prev;
function stop() { playing = false; cancelAnimationFrame(raf); $('play').textContent = 'Play'; $('play').setAttribute('aria-label', 'Play'); }
function play() {
  if (playing) return stop(); if (S.t >= S.duration - 0.5) S.t = 0; playing = true; prev = performance.now(); $('play').textContent = 'Pause'; $('play').setAttribute('aria-label', 'Pause');
  if (S.res.fmri && S.map !== 'now') { S.map = 'now'; refresh(); }
  const go = (n) => { if (!playing) return; act.time(S.t + (n - prev) / 1000 * (S.res.fmri ? 8 : 1)); prev = n; if (S.t >= S.duration) return stop(); raf = requestAnimationFrame(go); }; raf = requestAnimationFrame(go);
}

// -------------------------------------------------------------- open dialog
let chosen = [];
function listFiles() {
  $('file-list').replaceChildren(...chosen.map((f, i) => el('li', {}, el('span', { textContent: `${f.name} (${f.size > 1e6 ? (f.size / 1e6).toFixed(1) + ' MB' : Math.ceil(f.size / 1e3) + ' KB'})` }), el('button', { type: 'button', className: 'btn', textContent: 'Remove', ariaLabel: 'Remove ' + f.name, onclick: () => { chosen.splice(i, 1); listFiles(); } }))));
  $('table-row').hidden = !chosen.some((f) => /\.(csv|tsv|txt)$/i.test(f.name)); $('od-err').textContent = '';
}
const addFiles = (l) => { for (const f of l) if (!chosen.some((c) => c.name === f.name)) chosen.push(f); listFiles(); };
async function openFiles() {
  const err = $('od-err'), go = $('od-go'); err.textContent = ''; if (!chosen.length) { err.textContent = 'Choose at least one file first.'; return; }
  go.disabled = true; go.textContent = 'Opening…';
  try {
    const o = { names: chosen.map((f) => f.name), tr: +$('tr').value || null, fs: +$('fs').value || null, table: $('table').value, together: $('together').checked };
    const info = await engine.call('open', o, await Promise.all(chosen.map((f) => f.arrayBuffer()))); S.opened = S.info?.simulated || !S.opened ? o : { ...o, names: [...new Set([...S.opened.names, ...o.names])] };
    $('open-dialog').close(); chosen = []; await show(info);
  } catch (e) { err.textContent = e.message; } finally { go.disabled = false; go.textContent = 'Open'; }
}

// -------------------------------------------------------------------- start
const dark = matchMedia('(prefers-color-scheme: dark)');
const applyTheme = () => { setTheme(dark.matches); P.refreshInk(); S.version++; refresh(); };
dark.addEventListener('change', applyTheme); setTheme(dark.matches); P.refreshInk();
$('region').onchange = (e) => act.region(+e.target.value); $('elec').onchange = (e) => act.elec(+e.target.value);
$('time').oninput = (e) => { if (playing) stop(); act.time(+e.target.value); }; $('play').onclick = play;
for (const id of ['lo', 'hi', 'kind', 'gsr', 'eeg_lo', 'eeg_hi', 'reref', 'offset', 'density']) $(id).addEventListener('change', later);
$('density').oninput = () => { $('density-out').textContent = $('density').value + '%'; };
$('open-btn').onclick = () => { listFiles(); $('open-dialog').showModal(); }; $('od-cancel').onclick = () => $('open-dialog').close(); $('od-go').onclick = openFiles; $('files').onchange = (e) => { addFiles(e.target.files); e.target.value = ''; };
$('sample').onclick = async () => { $('open-dialog').close(); S.opened = null; await show(await engine.call('load_sample', {})); };
for (const t of [$('drop'), document.body]) { t.addEventListener('dragover', (e) => e.preventDefault()); t.addEventListener('drop', (e) => { e.preventDefault(); e.stopPropagation(); if (!e.dataTransfer.files.length) return; if (!$('open-dialog').open) $('open-btn').click(); addFiles(e.dataTransfer.files); }); }
document.addEventListener('click', (e) => document.querySelectorAll('details.menu[open]').forEach((d) => { if (!d.contains(e.target)) d.open = false; }));
document.addEventListener('keydown', (e) => { if (e.key !== 'Escape') return; if (S.big) { S.big = null; showBig(); } document.querySelectorAll('details.menu[open]').forEach((d) => { d.open = false; }); });

if (innerWidth <= 860) $('set-fmri').open = false;
(async () => {
  try {
    const { engine: en, native } = await startEngine((m) => { $('cover-text').textContent = m; }); engine = en;
    $('engine-note').textContent = native ? 'Analysis is running in Python on this computer.' : 'Analysis is running in Python inside this page.';
    $('cover-text').textContent = 'Preparing the simulated sample…';
    await document.fonts?.load('12px "Atkinson Hyperlegible"').catch(() => {}); await show(await engine.call('load_sample', {})); $('cover').hidden = true;
  } catch (e) { console.error(e); $('cover-title').textContent = 'The workbench couldn’t start'; $('cover-text').textContent = e.message; $('cover').classList.add('stopped'); }
})();
window.__wb = S;
