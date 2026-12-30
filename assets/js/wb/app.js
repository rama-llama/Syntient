import { startEngine } from './engine.js?v=7';
import { Brain3D } from './brain3d.js?v=7';
import * as P from './panels.js?v=7';
import * as U from './neurons.js?v=7';
import * as W from './model-views.js?v=7';
import * as H from './sure.js?v=7';
import { loadModel } from './model.js?v=7';
import { loadPairs } from './pairs.js?v=7';
import { createCanvas } from './canvas.js?v=7';
import { SKETCH } from './sketches.js?v=7';
import { hex, rgb, netRgb, netCss, ramp, theme } from './color.js?v=7';

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
const { esc, num, clock } = P;

const S = { info: null, res: null, region: -1, elec: -1, band: 2, t: 0, duration: 1, map: 'links', look: 'surface', elecs: true, rmax: 0.8, scalp: 'now', clear: false, conn: 'whole', win: null, version: 0, eegWin: null, big: null,
  unit: 0, mate: -1, showMate: false, span: 10, whole: false, sort: 'depth', acg: 50, respShow: 'best', resp: null, path: null };
let engine, canvas, brain, playing = false;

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
  unit(u) { S.touched = true; if (u === S.unit) return; S.unit = u; if (S.mate === u) S.mate = -1; W.model.hand = null; pickMate(); refresh(); wantResp(); wantModel(); wantSure(); },
  pair(a, b) { S.touched = true; S.unit = a; S.mate = b; W.model.hand = null; refresh(); wantResp(); wantModel(); wantSure(); },
  respKey: () => `${S.version},${S.unit}`,
  pathKey: () => `${S.version}`,
  draw: (id) => canvas.cards.get(id)?.v.draw?.(),
  colors: () => regionColors(),
  redraw: () => refresh(),
};
P.connect(S, act); U.connect(S, act); W.connect(S, act); H.connect(S);
const has = (...ids) => ids.some((id) => canvas.has(id));
// Something sensible to compare with: a neuron this one seems linked to, or else its neighbour
function pickMate() { if (!S.info.neu || S.mate >= 0 || !has('pair')) return; const all = U.links.data().found; if (!S.touched && all.length) { S.unit = all[0].a; S.mate = all[0].b; refresh(); wantModel(); wantSure(); return; } const f = all.find((r) => r.a === S.unit || r.b === S.unit), o = U.order(), k = o.indexOf(S.unit); S.mate = f ? (f.a === S.unit ? f.b : f.a) : o[k + 1] ?? o[k - 1] ?? -1; }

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
    for (let i = 0; i < mm.length / 3; i++) balls.push({ p: [mm[i * 3], mm[i * 3 + 1], mm[i * 3 + 2]], r: i === S.elec ? 4.2 : 2.8, c: V ? rgb(V.kind, V.out[i] / V.max) : hex(i === S.elec ? P.ink.eeg : P.ink.axis), id: 5000 + i, on: i === S.elec });
  }
  brain.setMarks(balls, edges); brain.draw();
}

// -------------------------------------------------------------------- views
const F = 'fmri', E = 'eeg', NEU = 'neu', MOD = 'model', BOTH = 'both';
const KINDS = [[NEU, 'Neurons'], [MOD, 'Model neuron'], [F, 'fMRI'], [E, 'EEG'], [BOTH, 'fMRI and EEG']];
const loaded = (k) => !!S.info && (k === BOTH ? !!(S.info.fmri || S.info.eeg) : !!S.info[k === MOD ? 'neu' : k]);
const trials = () => (S.info.neu.groups.length ? '' : 'Needs trial times, and this recording has none.');
const angles = () => trials() || (S.res?.neu && S.res.neu.trials?.labels.length < 2 ? 'Needs at least two kinds of trial.' : '');
// ask: the question a view answers. uses: which settings it needs on the left. lack: why it can't be shown, if it can't.
const html = (f) => () => el('span', { className: 'nets', innerHTML: f() });
const VIEWS = [
  { id: 'raster', kind: NEU, title: 'Spike raster', ask: 'When did every neuron fire?', w: 8, h: 4, p: U.spikes, bar: rasterBar, uses: ['unit'], clock: true, help: 'Each row is a neuron and each tick is one spike. The background is lighter while a trial runs, and the coloured bars along the top show which kind. Click a row to choose that neuron. Drag sideways to move through time.' },
  { id: 'cells', kind: NEU, title: 'Neuron list', ask: 'Which neurons are here, and how good are they?', w: 4, h: 4, custom: cellsPanel, uses: [], help: 'Rate is spikes per second. Short gaps are spikes closer than 1.5 ms, which one healthy neuron shouldn’t produce, so more than about 0.5% suggests two neurons were mixed together. Click a row to choose a neuron.' },
  { id: 'response', kind: NEU, title: 'Response to trials', ask: 'What does this neuron do when something happens?', tone: 'trial', w: 5, h: 4, p: U.response, bar: responseBar, foot: responseFoot, uses: ['unit', 'group'], lack: trials, help: 'Top: every trial is a row, lined up so the event starts at zero. Bottom: the average rate. The pale band is a 95% interval, found by resampling trials. If the band is wide, more trials are needed.' },
  { id: 'tuning', kind: NEU, title: 'Tuning curve', ask: 'Which condition does this neuron prefer?', tone: 'trial', w: 4, h: 3, p: U.tuning, foot: tuningFoot, uses: ['unit', 'group'], lack: angles, help: 'Average rate for each condition, with 95% intervals. The dashed line is the rate just before trials. The p value comes from shuffling the condition labels, and is adjusted for testing every neuron.' },
  { id: 'rate', kind: NEU, title: 'Firing rate', ask: 'Is this neuron steady, or does it drift?', w: 8, h: 2, p: U.rate, sub: unitName, uses: ['unit'], clock: true, help: 'Smoothed spikes per second across the whole recording. A neuron that fades away or appears halfway may have drifted off the probe, so compare conditions with care.' },
  { id: 'population', kind: NEU, title: 'Population activity', ask: 'Do neurons rise and fall together?', w: 8, h: 4, p: U.population, bar: () => sortPick(), foot: () => legend('div', '−3', '3', 'SD from each neuron’s average'), uses: ['unit'], clock: true, help: 'Each row is a neuron, coloured by how far it is above or below its own average. Vertical stripes mean many neurons changed at once.' },
  { id: 'path', kind: NEU, title: 'Population path', ask: 'How does the whole group move through a trial?', tone: 'trial', w: 4, h: 4, p: U.path, foot: pathFoot, uses: ['group'], lack: trials, help: 'All neurons squeezed into three dimensions with PCA. Each loop is the average path for one condition, with a dot where the trial starts. Loops that stay apart mean the group carries information about the condition. Drag to turn it.' },
  { id: 'pair', kind: NEU, title: 'Two neurons', ask: 'Does one neuron fire right after another?', w: 5, h: 3, p: U.pair, foot: pairFoot, uses: ['unit', 'mate'], help: 'Spikes of the second neuron around each spike of the first. The band is what chance gives: spikes are moved at random within 10 ms windows, and 95% of shuffles stay inside it everywhere. A sharp peak just after zero fits a direct connection, but timing alone can’t prove one.' },
  { id: 'links', kind: NEU, title: 'Possible connections', ask: 'Which neurons might drive each other?', w: 4, h: 4, p: U.links, foot: linksFoot, uses: ['unit'], help: 'Every pair is checked for a sharp change 1 to 4 ms after one neuron fires. Arrows mean more spikes, flat ends mean fewer. Suppression is harder to detect, so some is missed. Two neurons on the same electrode can hide each other’s spikes and look linked. Click a line to see that pair.' },
  { id: 'gaps', kind: NEU, title: 'Time between spikes', ask: 'Is this really one neuron?', w: 4, h: 3, p: U.gaps, foot: gapsFoot, uses: ['unit'], help: 'How long the neuron waits between spikes, on a stretched scale. The red zone is under 1.5 ms, too fast for one neuron. A bump near 3 to 6 ms means it fires in bursts.' },
  { id: 'rhythm', kind: NEU, title: 'Rhythm', ask: 'Does this neuron fire in a rhythm?', w: 4, h: 3, p: U.rhythm, bar: () => seg('Time span', [['50', '50 ms'], ['500', '500 ms']], () => S.acg, (k) => { S.acg = +k; }), sub: unitName, uses: ['unit'], help: 'The chance of another spike at each delay before and after a spike. Evenly spaced bumps mean a rhythm. The gap at zero is the pause every neuron needs after firing.' },
  { id: 'shape', kind: NEU, title: 'Spike shape', ask: 'What does its spike look like?', w: 3, h: 3, p: U.shape, sub: unitName, uses: ['unit'], lack: () => (S.info.neu.waves ? '' : 'Needs spike waveforms, and this file has none.'), foot: () => (S.info.neu.wave_sd ? 'Band: ±1 SD across spikes' : ''), help: 'The average voltage on the neuron’s largest channel. A spike that barely rises above the noise is harder to separate from its neighbours.' },
  { id: 'types', kind: NEU, title: 'Cell types', ask: 'Which neurons have narrow, fast spikes?', w: 4, h: 3, p: U.types, foot: () => 'Up: spikes per second. Narrow is under 0.4 ms.', uses: ['unit'], lack: () => (S.res?.neu && S.res.neu.width.some((v) => v !== null) ? '' : 'Needs spike waveforms with a sampling rate.'), help: 'Narrow spikes with high rates are often fast-spiking inhibitory neurons, and broad ones are often excitatory. It’s a useful guess, not proof. Click a dot to choose that neuron.' },
  { id: 'score', kind: MOD, title: 'Model scorecard', ask: 'What does a simple model neuron explain, and what does it miss?', w: 4, h: 4, custom: scorePanel, uses: ['unit', 'model', 'group'], help: `A simple neuron is fitted to this one and run ${W.REPEATS} times. The bar is where 99% of runs should land, and the dot is the recording. A dot outside the bar means the real neuron probably does something the model can’t. By luck alone, even the right model misses 2 or 3 checks in 100. The model is told only the average response, from half the trials.` },
  { id: 'twin', kind: MOD, title: 'Model next to recording', ask: 'Does the model answer trials like the real neuron?', w: 5, h: 4, p: W.twin, foot: html(() => W.twin.foot()), uses: ['unit', 'model', 'group'], lack: trials, help: 'The same trials twice: recorded spikes on top, one run of the model below. The lines compare their averages, using only trials that were held back from the model. The band is where 95% of runs fall.' },
  { id: 'both', kind: MOD, title: 'Gaps, model and real', ask: 'Does the model time its spikes like the real neuron?', w: 4, h: 3, p: W.both, foot: html(() => W.both.foot()), uses: ['unit', 'model'], help: 'How long each waits between spikes. Where orange rises above the model’s band, the real neuron does something extra. Extra short gaps mean bursts.' },
  { id: 'volts', kind: MOD, title: 'Inside the model', ask: 'What makes the model fire?', w: 8, h: 3, p: W.volts, foot: html(() => W.volts.foot()), uses: ['unit', 'model'], clock: true, help: 'The model’s voltage climbs when its input pushes it, leaks back toward rest, and gives a spike at the threshold. Noise makes each run different, so its spikes won’t match the recorded ones one by one. Drag sideways to move through time.' },
  { id: 'brain', kind: BOTH, title: 'Brain', ask: 'Where in the brain is it happening?', w: 5, h: 4, custom: brainPanel, uses: ['region', 'fmri'], clock: true, help: 'Drag to turn the brain and click a region to choose it. Positions are real, but the folds are drawn, not scanned.' },
  { id: 'matrix', kind: F, title: 'Connections', ask: 'Which regions rise and fall together?', w: 4, h: 4, p: P.matrix, bar: matrixBar, foot: matrixFoot, uses: ['region', 'fmri'], clock: true, help: 'Each square is a pair of regions. Orange pairs move together and blue pairs move in opposite directions. Regions in the same network sit side by side.' },
  { id: 'strongest', kind: F, title: 'Strongest links', ask: 'What is this region most connected to?', w: 3, h: 4, custom: linksPanel, uses: ['region', 'fmri'], help: 'The regions most like, and most unlike, the chosen one. Bars are approximate 95% intervals. If a bar crosses the middle, the link could be nothing.' },
  { id: 'signal', kind: F, title: 'Region signal', ask: 'How does this region change over time?', w: 6, h: 2, p: P.signalView, foot: signalFoot, uses: ['region', 'fmri', 'elec', 'band'], clock: true, help: 'Blue is the region’s fMRI signal. If EEG was recorded at the same time, violet is what the EEG rhythm predicts for it.' },
  { id: 'ring', kind: F, title: 'Network ring', ask: 'How is the whole network wired?', w: 4, h: 4, p: P.ring, foot: netLegend, uses: ['region', 'fmri'], help: 'Regions around a circle, left side of the brain on the left. Lines are the strongest links and bigger dots have more of them.' },
  { id: 'carpet', kind: F, title: 'Every region over time', ask: 'Is there movement or noise in the scan?', w: 8, h: 4, p: P.carpet, foot: () => legend('div', '−2.5', '2.5', 'SD from average'), uses: ['region', 'fmri'], clock: true, help: 'Each row is a region. A stripe across every row at once is often head movement or breathing, not brain activity.' },
  { id: 'slices', kind: F, title: 'Scan slices', ask: 'What does the actual scan look like?', w: 12, h: 3, p: P.slices, sub: () => 'colored like the 3D brain', uses: ['region', 'fmri'], lack: () => (S.info.fmri.volume ? '' : 'Needs an original scan file (.nii).'), help: 'The scan cut three ways through the chosen region. Click to move the cuts.' },
  { id: 'spectro', kind: E, title: 'EEG spectrogram', ask: 'Which rhythms come and go?', w: 6, h: 2, p: P.spectro, sub: elecName, uses: ['elec', 'band', 'eeg'], clock: true, help: 'Time runs across and frequency runs up. Brighter means stronger. Dashed lines mark the chosen rhythm.' },
  { id: 'scalp', kind: E, title: 'Scalp map', ask: 'Where on the head is this rhythm strongest?', w: 3, h: 3, p: P.scalp, bar: scalpBar, foot: scalpFoot, uses: ['elec', 'band', 'eeg'], clock: true, help: 'The head from above, nose at the top. Colours between electrodes are filled in. The strongest spot isn’t always right above the source.' },
  { id: 'traces', kind: E, title: 'EEG recording', ask: 'What do the raw brain waves look like?', w: 6, h: 3, p: P.traces, sub: () => '10 seconds around the time below', uses: ['elec', 'eeg'], clock: true, help: 'Voltage at every electrode. Big swings at the front are usually eye blinks.' },
  { id: 'psd', kind: E, title: 'Power spectrum', ask: 'Which rhythms are strongest overall?', w: 3, h: 3, p: P.psd, foot: () => el('span', { innerHTML: `<i class="key" style="background:var(--eeg)"></i>${esc(elecName())} <i class="key" style="background:var(--plot-axis)"></i>all electrodes, µV²/Hz` }), uses: ['elec', 'band', 'eeg'], help: 'How strong each frequency is. A bump above the falling line is a real rhythm, such as alpha near 10 Hz.' },
];
const TONE = { [NEU]: 'neu', [MOD]: 'model', [F]: 'fmri', [E]: 'eeg', [BOTH]: 'fmri' };
for (const q of VIEWS) { q.color = `var(--${q.tone || TONE[q.kind]})`; const why = q.lack; q.lack = () => (loaded(q.kind) ? why?.() || '' : 'no data'); q.ok = () => !q.lack(); }
const STARTS = {
  neu: [['First look', ['raster', 'cells']], ['One neuron up close', ['response', 'tuning', 'gaps', 'shape']], ['Who talks to whom', ['links', 'pair']], ['Model it', ['score', 'twin', 'both']]],
  scan: [['First look', ['brain', 'strongest', 'signal', 'spectro']], ['Networks', ['matrix', 'ring']], ['EEG rhythms', ['scalp', 'psd', 'spectro']]],
};
function unitName() { return S.info.neu?.names[S.unit] || ''; }
function sortPick() { const s = el('select', { ariaLabel: 'Order neurons' }); for (const k of U.sorts()) s.append(new Option(U.SORTS[k], k)); s.onchange = () => { S.sort = s.value; refresh(); }; const b = el('div', { className: 'bar-in' }, s); b.sync = () => { s.value = U.sorts().includes(S.sort) ? S.sort : U.sorts()[0]; }; return b; }
function rasterBar() { const b = sortPick(), g = seg('Time span', [['10', '10 s'], ['60', '1 min'], ['all', 'All']], () => (S.whole ? 'all' : S.span), (k) => { S.whole = k === 'all'; if (!S.whole) S.span = +k; }), sync = b.sync; b.prepend(g); b.sync = () => { g.sync(); sync(); }; return b; }
function responseBar() { const g = seg('Conditions', [['best', 'Preferred'], ['all', 'All']], () => S.respShow, (k) => { S.respShow = k; }), y = g.sync; g.sync = () => { y(); g.hidden = S.res.neu.trials.labels.length < 2; }; return g; }
const swatch = (c, t) => `<span><i class="key" style="background:${c}"></i>${esc(t)}</span>`;
function condLegend() { const T = S.res.neu.trials; return T.labels.length < 2 || T.labels.length > 12 ? '' : el('span', { className: 'nets', innerHTML: T.labels.map((l, i) => swatch(U.condColor(i), l)).join('') }); }
function responseFoot() { const T = S.res.neu.trials; if (T.labels.length < 2) return 'Band: 95% interval'; if (S.respShow === 'all') return condLegend(); const b = U.response.best(); return el('span', { className: 'nets', innerHTML: swatch('var(--trial-line)', `${T.labels[b]}, with 95% interval`) + swatch('var(--plot-axis)', 'average of the others') }); }
function tuningFoot() {
  const t = S.res.neu.tuning, T = S.res.neu.trials, u = S.unit, yes = t.q[u] < 0.05;
  return `${unitName()}: ${yes ? `prefers ${T.labels[t.best[u]]}` : 'no clear preference'}, adjusted p ${P.pval(t.q[u])}. Selectivity ${num(t.select[u])} (chance gives up to ${num(t.chance[u])}).`;
}
function gapsFoot() { const x = S.res.neu.short[S.unit] * 100; return `${unitName()}: ${x.toFixed(2)}% of gaps are under 1.5 ms. ${x > 0.5 ? 'That’s high for one neuron, so two may be mixed together.' : 'That fits a single neuron.'}`; }
function pairFoot() {
  if (S.mate < 0) return ''; const d = U.pair.data(), n = S.info.neu.names, a = esc(n[S.unit]), b = esc(n[S.mate]), lag = Math.abs(d.peak) / 2;
  return d.p < 0.05 ? `${b} fires ${d.more ? 'more' : 'less'} often ${lag ? `${lag} ms ${d.peak > 0 ? 'after' : 'before'}` : 'at the same moment as'} ${a} than chance explains (p ${P.pval(d.p)}).` : `Nothing here that chance can’t explain (p = ${P.pval(d.p)}).`;
}
function linksFoot() { const d = U.links.data(), n = d.found.length; return el('span', { className: 'nets', innerHTML: `${n ? '' : 'No links found. '}${swatch('var(--neu)', 'more spikes')}${swatch('var(--fmri)', 'fewer spikes')}<span>${n} of ${d.tested.toLocaleString()} pairs pass, with about 5% of those expected to be false.${d.units < S.info.neu.names.length ? ` Only the ${d.units} busiest neurons were checked.` : ''}</span>` }); }
function pathFoot() { const q = S.path; if (!q || q.key !== act.pathKey()) return ''; const e = q.explained.map((v) => Math.round(v * 100)), a = q.agree && Math.min(...q.agree); return `Shows ${e.reduce((x, y) => x + y, 0)}% of the pattern. ${a === null ? '' : a > 0.7 ? `Two halves of the trials agree (r = ${num(a)} or better).` : `Two halves of the trials disagree (r as low as ${num(a)}), so don’t trust the shape.`}`; }

function cellsPanel(body, head) {
  const pick = sortPick(), box = el('div', { className: 'cells' }), tb = el('tbody'); head.append(pick); let built = '';
  body.append(box);
  return { full() {
    pick.sync(); const n = S.info.neu, r = S.res.neu, t = r.tuning?.p ? r.tuning : null, T = r.trials, key = `${S.version},${S.sort},${theme.id}`, area = new Set(n.area).size > 1;
    if (built !== key) {
      built = key; tb.innerHTML = U.order().map((u) => `<tr data-u="${u}"><th scope="row"><button type="button">${esc(n.names[u])}</button></th>${area ? `<td>${esc(n.area[u])}</td>` : ''}<td class="n" title="95% interval ${num(r.rate_lo[u], 1)} to ${num(r.rate_hi[u], 1)}">${num(r.rate[u], 1)} <small>±${num((r.rate_hi[u] - r.rate_lo[u]) / 2, 1)}</small></td><td class="n${r.short[u] > 0.005 ? ' warn' : ''}">${(r.short[u] * 100).toFixed(1)}%</td>${t ? `<td>${t.q[u] < 0.05 ? `<i class="key" style="background:${U.condColor(t.best[u])}"></i>${esc(T.labels[t.best[u]])}` : '<span class="dim">–</span>'}</td>` : ''}</tr>`).join('');
      box.replaceChildren(el('table', {}, el('thead', { innerHTML: `<tr><th scope="col">Neuron</th>${area ? '<th scope="col">Area</th>' : ''}<th scope="col" class="n">Rate</th><th scope="col" class="n">Short gaps</th>${t ? '<th scope="col">Prefers</th>' : ''}</tr>` }), tb));
      tb.onclick = (e) => { const q = e.target.closest('tr'); if (q) act.unit(+q.dataset.u); };
    }
    tb.querySelectorAll('tr').forEach((q) => { const me = +q.dataset.u === S.unit; q.classList.toggle('on', me); q.querySelector('button').setAttribute('aria-pressed', me); });
  } };
}
function scorePanel(body, head, sub) { const box = el('div', { className: 'score' }); body.append(box); return { full() { box.innerHTML = W.scoreHtml(); sub.textContent = W.scoreSum(); } }; }
function elecName() { return S.elec >= 0 && S.info.eeg ? S.info.eeg.names[S.elec] : ''; }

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
  return { full() { map.value = S.map; look.sync(); paintBrain(); foot.replaceChildren(S.res.fmri ? (S.map === 'net' ? netLegend() : legend(MAPS[S.map][1], '', '', MAPS[S.map][2]())) : scalpFoot()); if (S.map === 'eeg' && S.res.coupling) foot.append(` · ${elecName()}, ${S.res.eeg.bands[S.band].name.toLowerCase()}`); foot.append(el('span', { className: 'right', textContent: 'schematic surface' })); }, time() { if (S.map === 'now' || !S.res.fmri) paintBrain(); }, png: () => { brain._render(); return c; }, gone: () => { c.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext(); brain = null; } };
}

function linksPanel(body) {
  const box = el('div', { className: 'links' }); body.append(box);
  return {
    full() {
      const f = S.res.fmri, n = f.net.length, i = S.region, fc = P.currentFC(), N = S.info.fmri.names; if (i < 0) return;
      const all = [...Array(n).keys()].filter((j) => j !== i).sort((a, b) => fc[i * n + b] - fc[i * n + a]), top = Math.min(6, Math.ceil((n - 1) / 2)), pick = [...all.slice(0, top), ...all.slice(-Math.min(3, n - 1 - top))];
      const X = (r) => 50 + r * 50;
      const row = (label, r, q, extra, j) => { const a = q ? `<i class="ci" style="left:${X(q[0])}%;width:${X(q[1]) - X(q[0])}%"></i>` : ''; return `<li${j >= 0 ? ` data-j="${j}"` : ''}>${j >= 0 ? `<button type="button">${esc(label)}</button>` : `<span>${esc(label)}</span>`}<b>${num(r)}</b><div class="range"><i class="zero"></i>${a}<i class="dot" style="left:${X(r)}%;background:rgb(${rgb('div', r / S.rmax)})"></i></div>${extra || ''}</li>`; };
      const est = H.linkRange;
      let h = `<p><i class="key" style="background:${netCss(f.net[i], f.nets)}"></i>${esc(f.nets[f.net[i]])}${f.detected && f.nets[f.net[i]] !== 'Ungrouped' ? ' (found in this scan)' : ''}</p><ul>${pick.slice(0, top).map((j) => row(N[j], fc[i * n + j], est(fc[i * n + j], i, j), '', j)).join('')}</ul><h3>Most opposed</h3><ul>${pick.slice(top).reverse().map((j) => row(N[j], fc[i * n + j], est(fc[i * n + j], i, j), '', j)).join('')}</ul>`;
      const c = S.res.coupling;
      if (c) {
        const [nb, nc] = c.r.shape; let best = [0, 0, 0]; for (let b = 0; b < nb; b++) for (let e = 0; e < nc; e++) { const r = c.r[(b * nc + e) * n + i]; if (Math.abs(r) > Math.abs(best[0])) best = [r, b, e]; }
        const now = c.r[(S.band * nc + S.elec) * n + i], q = c.q[(S.band * nc + S.elec) * n + i], q2 = c.q[(best[1] * nc + best[2]) * n + i];
        h += `<h3>fMRI and EEG</h3><ul>${row(`${elecName()} ${S.res.eeg.bands[S.band].name.toLowerCase()}`, now, P.ci(now, c.neff[(S.band * nc + S.elec) * n + i]), `<small>adjusted p ${P.pval(q)}</small>`, -1)}${row(`Strongest: ${S.info.eeg.names[best[2]]} ${S.res.eeg.bands[best[1]].name.toLowerCase()}`, best[0], null, `<small>adjusted p ${P.pval(q2)}</small>`, -1)}</ul>`;
      } else if (S.info.eeg) h += `<h3>fMRI and EEG</h3><p class="side-note">${esc(S.res.coupling_error || 'To compare them, both must be recorded at the same time. Say so when you open the files.')}</p>`;
      h += `<p class="side-note">${f.neff ? S.win ? 'Bars show 95% intervals, −1 to 1. They are wide because this window is short.' : 'Bars show 95% intervals, −1 to 1. They are approximate.' : 'Partial correlation has no simple interval, so none is shown.'}</p>`;
      box.innerHTML = h;
      box.querySelectorAll('[data-j] button').forEach((b) => { b.onclick = () => act.region(+b.closest('li').dataset.j); });
    },
  };
}

function make(q, body, head, sub) {
  let v;
  if (q.custom) v = q.custom(body, head, sub);
  else {
    const c = el('canvas', { className: 'fill' }), wrap = el('div', { className: 'canvas-wrap' }, c), foot = el('div', { className: 'foot' });
    c.setAttribute('role', 'img'); c.setAttribute('aria-label', `${q.title}. ${q.ask}`); body.append(wrap); if (q.foot) body.append(foot);
    const bar = q.bar?.(); if (bar) head.append(bar);
    const draw = () => { const d = devicePixelRatio || 1, W = wrap.clientWidth, H = wrap.clientHeight; if (!W || !H || !S.res) return; if (c.width !== Math.round(W * d) || c.height !== Math.round(H * d)) { c.width = Math.round(W * d); c.height = Math.round(H * d); } const g = c.getContext('2d'); g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, W, H); q.p.draw(g, W, H); };
    const at = (e) => { const r = c.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top, r.width, r.height]; }, scrub = q.p.scrub || ['signal', 'spectro'].includes(q.id);
    let down = null; if (q.p.drag) c.style.cursor = 'grab';
    c.onpointermove = (e) => {
      if (!S.res) return; if (!down) return tip(q.p.hover?.(...at(e)), e); if (scrub) return q.p.click(...at(e)); if (!q.p.drag) return;
      const dx = e.clientX - down.x, dy = e.clientY - down.y; if (!down.on && Math.hypot(dx, dy) < 4) return; down.on = true; tip(null); q.p.drag(dx, dy, wrap.clientWidth, wrap.clientHeight); down.x = e.clientX; down.y = e.clientY;
    };
    c.onpointerleave = () => tip(null); c.onpointerdown = (e) => { if (e.button) return; down = { x: e.clientX, y: e.clientY }; c.setPointerCapture(e.pointerId); if (!q.p.drag) q.p.click?.(...at(e)); };
    c.onpointerup = (e) => { if (down && !down.on && q.p.drag) q.p.click?.(...at(e)); down = null; }; c.onpointercancel = () => { down = null; };
    const size = new ResizeObserver(draw); size.observe(wrap);
    v = { full() { if (!q.ok()) return; bar?.sync(); if (q.sub) sub.textContent = q.sub(); if (q.foot) foot.replaceChildren(q.foot()); draw(); }, draw, time: q.id === 'slices' ? () => { if (S.map === 'now') draw(); } : q.id === 'scalp' ? () => { if (S.scalp === 'now') draw(); } : ['matrix', 'brain'].includes(q.id) || !q.clock ? undefined : draw, png: () => c, gone: () => size.disconnect() };
  }
  const tools = el('div', { className: 'tools' });
  if (v.png) tools.append(el('button', { type: 'button', title: 'Save picture', ariaLabel: `Save ${q.title} as a picture`, innerHTML: '<svg viewBox="0 0 16 16"><path d="M8 2v8M4.5 7 8 10.5 11.500 7M3 13.500h10"/></svg>', onclick: () => savePng(q, v.png()) }));
  tools.append(el('button', { type: 'button', title: 'Enlarge', ariaLabel: `Enlarge ${q.title}`, innerHTML: '<svg viewBox="0 0 16 16"><path d="M9.500 2.500h4v4M6.500 13.500h-4v-4M13.500 2.500 9 7M2.500 13.500 7 9"/></svg>', onclick: () => { S.big = S.big === q.id ? null : q.id; showBig(); } }));
  head.append(tools); return v;
}
function showBig() { if (S.big && !canvas.has(S.big)) S.big = null; document.body.classList.toggle('one', !!S.big); canvas.cards.forEach(({ sec }, id) => sec.classList.toggle('big', id === S.big)); }

// The left side shows only the controls that the views on the canvas need
function changed(ids, fresh) {
  const on = [...canvas.cards.values()], uses = new Set(on.flatMap(({ q }) => q.uses)), set = (id, yes) => { $(id).hidden = !yes; }, i = S.info || {};
  if (canvas.has('brain') && i.eeg) ['elec', 'band', 'eeg'].forEach((k) => uses.add(k)); if (canvas.has('strongest') && i.eeg) ['elec', 'band'].forEach((k) => uses.add(k));
  set('sel-region', i.fmri && uses.has('region')); set('set-fmri', i.fmri && uses.has('fmri')); set('sel-elec', i.eeg && uses.has('elec')); set('sel-band', i.eeg && uses.has('band')); set('set-eeg', i.eeg && uses.has('eeg'));
  set('sel-unit', i.neu && uses.has('unit')); set('sel-mate', i.neu && uses.has('mate')); set('sel-group', i.neu && uses.has('group') && i.neu.groups.length > 1); set('sel-model', i.neu && uses.has('model'));
  document.body.classList.toggle('plain', !$('side').querySelector(':scope > :is(section, details):not([hidden])')); document.querySelector('.wb-time').hidden = !on.some(({ q }) => q.clock);
  S.showMate = uses.has('mate'); if (S.res) pickMate();
  on.forEach(({ sec }) => { if (!sec.dataset.seen) { sec.dataset.seen = '1'; watch.observe(sec); } }); showBig(); start(); gallery(); viewBar();
  if (!S.res) return; fresh.forEach((id) => canvas.cards.get(id)?.v.full()); if (S.showMate) canvas.cards.get('raster')?.v.full(); sidebar(); wantResp(); wantPath(); wantModel(); wantSure(); tick();
}
// The bottom bar: a button for each view opened for this recording, to take it off the canvas or bring it back
let known = [];
function viewBar() {
  const box = $('view-list'), at = document.activeElement?.dataset?.view; for (const id of canvas.cards.keys()) if (!known.includes(id)) known.push(id);
  $('foot').hidden = !S.info || !known.length; box.replaceChildren(...known.map((id) => { const q = VIEWS.find((v) => v.id === id), on = canvas.has(id), b = el('button', { type: 'button', textContent: q.title, title: on ? `Take ${q.title} off the canvas` : `Put ${q.title} back on the canvas`, ariaPressed: String(on), onclick: () => (canvas.has(id) ? canvas.remove(id) : canvas.add(id)) }); b.dataset.view = id; b.style.setProperty('--tone', q.color); return b; }));
  if (at) box.querySelector(`[data-view="${at}"]`)?.focus();
}

// ----------------------------------------------------------------- updating
// Views scrolled out of sight are skipped while time runs, then caught up
const seen = new Set(), stale = new Set();
const watch = new IntersectionObserver((list) => list.forEach((e) => { if (!e.isIntersecting) return seen.delete(e.target); seen.add(e.target); if (stale.delete(e.target)) [...canvas.cards.values()].find((q) => q.sec === e.target)?.v.time?.(); }));
let queued = false;
function refresh() { if (queued || !S.res) return; queued = true; requestAnimationFrame(() => { queued = false; canvas.cards.forEach(({ v }) => v.full()); sidebar(); }); }
function tick() {
  $('time').value = S.t; $('time-out').textContent = `${clock(S.t)} / ${clock(S.duration)}`; $('time').setAttribute('aria-valuetext', clock(S.t));
  canvas.cards.forEach(({ v, sec }) => { if (seen.has(sec)) v.time?.(); else stale.add(sec); }); wantEeg(); if (S.conn === 'now') wantWindow();
}
function latest(fn) { let busy = false, again = false; const go = async () => { if (busy) { again = true; return; } busy = true; try { await fn(); } catch (e) { console.warn(e); } busy = false; if (again) { again = false; go(); } }; return go; }
const wantEeg = latest(async () => {
  if (!S.info?.eeg || !S.res?.eeg || !has('traces')) return;
  const off = S.res.settings.offset || 0, W = S.eegWin, a = S.t; if (W && W.v === S.version && a > W.start + 2 && a < W.start + 8) return;
  const r = await engine.call('eeg_window', { start: S.t + off - 5 }); r.start -= off; r.v = S.version; S.eegWin = r; canvas.cards.get('traces')?.v.full();
});
const wantWindow = latest(async () => {
  if (!S.info?.fmri || S.conn !== 'now') return;
  const w = await engine.call('window_fc', { t: S.t, seconds: 60 }); if (S.conn !== 'now' || S.win?.start === w.start && S.win.v === S.version) return;
  w.v = S.version; S.win = w; ['matrix', 'strongest', 'ring', 'brain'].forEach((id) => canvas.cards.get(id)?.v.full());
});
const wantResp = latest(async () => { if (!S.res?.neu?.trials || !has('response')) return; const key = act.respKey(); if (S.resp?.key === key) return; const r = await engine.call('neuron_response', { unit: S.unit, group: S.res.settings.group }); r.key = key; S.resp = r; canvas.cards.get('response')?.v.full(); if (key !== act.respKey()) wantResp(); });
const wantPath = latest(async () => { if (!S.res?.neu?.trials || !has('path')) return; const key = act.pathKey(); if (S.path?.key === key) return; const r = await engine.call('population_path', { group: S.res.settings.group }); r.key = key; S.path = r; canvas.cards.get('path')?.v.full(); if (key !== act.pathKey()) wantPath(); });

const wantSure = latest(async () => { if (!S.res) return; await H.update((n, p) => engine.call(n, p), has, (ids) => ids.forEach((id) => canvas.cards.get(id)?.v.full())); });

const MODEL = ['score', 'twin', 'both', 'volts'], KNOBS = { tau: ' ms', sigma: '', refractory: ' ms', burst: '', adapt: '' };
function showModel(done) { MODEL.forEach((id) => canvas.cards.get(id)?.v.full()); if (done) exportMenu(); modelSide(); }
function wantModel() { if (S.res?.neu && has(...MODEL)) W.update((n, p) => engine.call(n, p), showModel).catch((e) => { console.error(e); note(e.message); }); }
function modelSide() {
  const m = W.model, p = m.hand || W.settings(); for (const k of ['lif', 'after', 'group']) $('m-' + k).checked = m.opt[k]; $('m-after').disabled = !m.opt.lif; $('m-group').disabled = !W.canGroup();
  $('m-note').textContent = m.busy || (m.hand ? 'Using your own settings.' : ''); $('sel-model').querySelector('details').hidden = !m.opt.lif; $('m-more').hidden = !m.opt.after; $('m-fit').disabled = !m.hand;
  if (p) for (const [k, u] of Object.entries(KNOBS)) { if (document.activeElement !== $('m-' + k)) $('m-' + k).value = p[k]; $(`m-${k}-out`).textContent = +p[k].toFixed(2) + u; }
}

function sidebar() {
  const { fmri, eeg, neu } = S.info;
  if (neu && S.res.neu) { const r = S.res.neu, u = S.unit, d = neu.depth[u]; $('unit').value = u; $('mate').value = S.mate; $('group').value = S.res.settings.group || ''; $('unit-note').textContent = [neu.area[u], d === null ? '' : `${d.toFixed(0)} µm along the probe`, `${num(r.rate[u], 1)} spikes per second`].filter(Boolean).join(', '); }
  if (neu) modelSide();
  if (fmri) { $('region').value = S.region; const f = S.res.fmri, i = S.region, x = fmri.xyz; $('region-note').textContent = i < 0 ? '' : `${f.nets[f.net[i]]}` + (fmri.placed ? `, at ${[0, 1, 2].map((k) => num(x[i * 3 + k], 0)).join(', ')} mm` : ''); }
  if (eeg) { $('elec').value = S.elec; $('elec-note').textContent = S.info.nearest && S.region >= 0 && S.elec === S.info.nearest[S.region] ? 'Closest to the selected region. EEG mixes signals from many places.' : ''; [...$('band').children].forEach((b, i) => b.setAttribute('aria-pressed', i === S.band)); }
}
const tipEl = $('tip');
function tip(html, e) { if (!html) { tipEl.hidden = true; return; } tipEl.innerHTML = html; tipEl.hidden = false; const w = tipEl.offsetWidth, h = tipEl.offsetHeight; tipEl.style.left = Math.min(innerWidth - w - 8, e.clientX + 14) + 'px'; tipEl.style.top = (e.clientY + 16 + h > innerHeight ? e.clientY - h - 10 : e.clientY + 16) + 'px'; }

// ----------------------------------------------------------------- analysis
const settings = () => ({ lo: +$('lo').value, hi: +$('hi').value, kind: $('kind').value, density: $('density').value / 100, gsr: $('gsr').checked, eeg_lo: +$('eeg_lo').value, eeg_hi: +$('eeg_hi').value, reref: $('reref').checked, offset: +$('offset').value || 0, group: $('group').value || null });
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
    if (first) { if (S.res.neu) firstNeuron(); $('band').replaceChildren(...(S.res.eeg?.bands || []).map((b, i) => el('button', { type: 'button', textContent: b.name, title: `${b.lo} to ${b.hi} Hz`, onclick: () => act.band(i) }))); known = []; canvas.load(kindOf(S.info)); }
    refresh(); tick(); wantResp(); wantPath(); wantModel(); wantSure();
  } catch (e) { note(e.message); } finally { document.body.classList.remove('busy'); }
}
const later = (() => { let t; return () => { clearTimeout(t); t = setTimeout(() => analyse(false), 250); }; })();

const kindOf = (i) => (i.neu && (i.fmri || i.eeg) ? 'mixed' : i.neu ? 'neurons' : i.fmri && i.eeg ? 'fmri+eeg' : i.fmri ? 'fmri' : 'eeg');
// Start on a neuron with something to show: the most selective one, or the busiest
function firstNeuron() { const r = S.res.neu, t = r.tuning; let b = 0, m = -1; r.rate.forEach((v, u) => { const k = t?.p && t.q[u] < 0.05 ? 1000 + t.select[u] * Math.log(v + 1) : v; if (k > m) { m = k; b = u; } }); S.unit = b; S.mate = -1; S.touched = false; }
async function show(info) {
  S.info = info; S.t = 0; stop(); S.big = null; S.eegScale = 0; P.slices.mm = null; S.conn = 'whole'; S.win = null; S.map = 'links'; S.scalp = 'now'; S.resp = S.path = S.res = null; S.sure = {};
  S.duration = Math.max(info.fmri ? info.fmri.volumes * info.fmri.tr : 0, info.eeg?.seconds || 0, info.neu?.duration || 0); $('time').max = S.duration; $('time').step = S.duration > 600 ? 1 : 0.1;
  const opts = (names) => names.map((n, i) => new Option(n, i));
  $('offset-row').hidden = !info.together;
  $('region').replaceChildren(...(info.fmri ? opts(info.fmri.names) : [])); $('elec').replaceChildren(...(info.eeg ? opts(info.eeg.names) : []));
  $('unit').replaceChildren(...(info.neu ? opts(info.neu.names) : [])); $('mate').replaceChildren(...(info.neu ? opts(info.neu.names) : [])); $('group').replaceChildren(...(info.neu ? info.neu.groups.map((g) => new Option(g.label, g.id)) : []));
  S.region = -1; S.elec = info.eeg ? 0 : -1;
  if (info.fmri) { const x = info.fmri.xyz; let b = 0, m = 1e9; for (let i = 0; i < x.length / 3; i++) { const d = (x[i * 3] + 25) ** 2 + (x[i * 3 + 1] + 92) ** 2 + (x[i * 3 + 2] - 12) ** 2; if (d < m) { m = d; b = i; } } S.region = b; if (info.nearest) S.elec = info.nearest[b]; }
  const parts = []; if (info.fmri) parts.push(`${info.fmri.names.length} regions, ${info.fmri.volumes} scans, TR ${+info.fmri.tr.toFixed(3)} s`); if (info.eeg) parts.push(`${info.eeg.names.length} electrodes, ${clock(info.eeg.seconds)} at ${+info.eeg.fs.toFixed(1)} Hz`);
  if (info.neu) parts.push(`${info.neu.names.length} neurons, ${info.neu.ticks.length.toLocaleString()} spikes, ${clock(info.neu.duration)}`);
  $('data-label').innerHTML = `${info.simulated ? '<span class="sim">Simulated sample.</span> ' : ''}<span>${parts.join('. ')}. Everything runs on this computer.</span>`;
  exportMenu(); await analyse(true);
  const say = [...info.notes]; if (info.neu && (info.fmri || info.eeg)) say.push('The neurons and the scan share one time slider here, but nothing links their clocks. Only compare moments if they were recorded together.');
  if (!info.simulated && say.length) note(say);
}
function note(m) { const n = $('notes'), a = Array.isArray(m) ? m : m ? [m] : []; n.hidden = !a.length; n.replaceChildren(el('ul', {}, ...a.map((t) => el('li', { textContent: t }))), el('button', { type: 'button', className: 'btn', textContent: 'Close', onclick: () => { n.hidden = true; } })); }

// ------------------------------------------------------------------- export
function save(name, data, type) { const a = el('a', { href: URL.createObjectURL(new Blob([data], { type })), download: name }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }
function savePng(q, c) {
  const o = document.createElement('canvas'), g = o.getContext('2d'), k = devicePixelRatio || 1, cs = getComputedStyle(document.documentElement), how = H.verdict(q.id), font = cs.getPropertyValue('--sans'), small = `${13 * k}px ${font}`, lines = [];
  g.font = small;
  if (how && how.level !== 'wait') for (const w of `How sure? ${how.name}. ${how.say}`.split(' ')) { const s = lines.length ? `${lines.at(-1)} ${w}` : w; if (lines.length && g.measureText(s).width <= c.width - 24 * k) lines[lines.length - 1] = s; else lines.push(w); }
  o.width = c.width; o.height = c.height + (34 + (lines.length && 10 + 16 * lines.length)) * k; // setting the size clears the font
  g.fillStyle = cs.getPropertyValue('--surface'); g.fillRect(0, 0, o.width, o.height); g.fillStyle = cs.getPropertyValue('--plot'); g.fillRect(0, 34 * k, c.width, c.height); g.drawImage(c, 0, 34 * k); g.fillStyle = cs.getPropertyValue('--ink'); g.font = `600 ${15 * k}px ${font}`;
  g.fillText(`${q.title}${S.info.simulated ? ' (simulated data)' : ''}`, 12 * k, 22 * k); g.font = small; g.fillStyle = cs.getPropertyValue('--text-2');
  lines.forEach((s, i) => g.fillText(s, 12 * k, c.height + (34 + 16 * (i + 1)) * k));
  o.toBlob((b) => save(`neurobridge_${q.id}.png`, b, 'image/png'));
}
function script(whole = true) {
  const py = (x) => (x === null ? 'None' : typeof x === 'boolean' ? (x ? 'True' : 'False') : JSON.stringify(x)), args = Object.entries(lastGood).map(([k, x]) => `    ${k}=${py(x)},`).join('\n');
  const o = S.opened, load = S.info.simulated ? (S.info.neu ? 's.load_sample("neurons")' : 's.load_sample()') : `files = [${o.names.map((n) => JSON.stringify(n)).join(', ')}]   # put the right folder in front of each name\ns.open([(f, f if f.endswith(".nwb") else open(f, "rb").read()) for f in files], tr=${o.tr ?? 'None'}, fs=${o.fs ?? 'None'}, table=${py(o.table)}, together=${py(o.together)})`;
  const t = [...(S.info.fmri ? ['connectivity', 'regions', 'signals'] : []), ...(S.info.eeg ? ['eeg_power'] : []), ...(S.res.coupling ? ['coupling'] : []), ...(S.info.neu ? ['neurons', ...(S.res.neu.trials ? ['tuning'] : [])] : [])];
  if (!whole) return load;
  return `"""Repeats this NeuroBridge analysis. Needs Python 3 and NumPy${S.info.neu && !S.info.simulated ? ' (and h5py for .nwb files)' : ''}.\nRun it from the "python" folder of https://github.com/rama-llama/neurobridge"""\nfrom neurobridge import Session\n\ns = Session()\n${load}\nr = s.analyze(\n${args}\n)\nfor name in ${JSON.stringify(t)}:\n    with open(name + ".csv", "w") as f:\n        f.write(s.table(name)["text"])\n    print("Saved", name + ".csv")\n${sureScript()}`;
}
// The numbers behind "How sure?" for what's chosen now
function sureScript() {
  const o = []; if (S.info.neu) o.push(`("neuron", s.neuron_sure(${S.unit}, ${S.res.neu.trials ? JSON.stringify(S.res.settings.group) : 'None'}))`, '("population", s.population_sure())'); if (S.info.fmri) o.push('("network", s.network_sure())'); if (S.info.eeg) o.push('("eeg", s.eeg_sure())');
  return `\n# How sure are we? Lists too long to read are left out here, but they are in the results.\nfor name, found in [${o.join(',\n                    ')}]:\n    for k, v in found.items():\n        if len(str(v)) < 400:\n            print(name, k, v)\n`;
}
function modelScript() {
  const o = W.model.out, p = o.p, g = S.res.neu.trials ? JSON.stringify(S.res.settings.group) : 'None', q = '"""';
  return `${q}Runs the NeuroBridge model of ${S.info.neu.names[S.unit]} again. Needs Python 3 and NumPy${S.info.simulated ? '' : ' (and h5py for .nwb files)'}.
Run it from the "python" folder of https://github.com/rama-llama/neurobridge
It takes a minute or two.${q}
from neurobridge import Session, model, neurons

s = Session()
${script(false)}
unit, group = ${S.unit}, ${g}
d = model.drive(s.neu, unit, group)              # what the model is told
rate = model.assemble(d, neurons.events(s.neu, group) if group else None, follow=${p.group ? 'True' : 'False'})
${p.lif ? `level = model.levels(rate * ${o.input.gain.toPrecision(6)}, tau=${p.tau}, sigma=${p.sigma}, refractory=${p.refractory})
runs = model.simulate(level, tau=${p.tau}, sigma=${p.sigma}, refractory=${p.refractory}, burst=${p.after ? p.burst : 0}, adapt=${p.after ? p.adapt : 0}, repeats=20)` : 'runs = model.random_spikes(rate, repeats=20)'}
real = s.neu["units"][unit]["spikes"]
print("Recorded:", int((real < d["end"]).sum()), "spikes. Model:", round(sum(map(len, runs)) / len(runs)), "on average.")
with open("model_spikes.csv", "w") as f:
    f.write("run,time\\n" + "".join(f"{i},{t:.5f}\\n" for i, r in enumerate(runs) for t in r))
print("Saved model_spikes.csv")
`;
}
function exportMenu() {
  const m = $('export-list'); m.replaceChildren(); const add = (t, d, fn) => m.append(el('button', { type: 'button', onclick: async () => { $('export-menu').open = false; try { await fn(); } catch (e) { note(e.message); } } }, el('b', { textContent: t }), el('span', { textContent: d })));
  const csv = (w) => async () => save(`${w}.csv`, (await engine.call('table', { what: w })).text, 'text/csv'), i = S.info;
  add('Python script', 'repeats this exact analysis', async () => save('neurobridge_analysis.py', script(), 'text/x-python'));
  add('How sure we are', 'the answer under each view on the canvas (.csv)', async () => { const on = VIEWS.filter((q) => canvas.has(q.id)); if (!on.length) throw new Error('Add a view first. This lists how sure we are of each one.'); save('how_sure.csv', H.csv(on), 'text/csv'); });
  if (i.fmri) { add('Connections', 'region by region table (.csv)', csv('connectivity')); add('Regions', 'positions and network measures (.csv)', csv('regions')); add('Region signals', 'filtered fMRI over time (.csv)', csv('signals')); }
  if (i.eeg) add('EEG power', 'average per electrode and rhythm (.csv)', csv('eeg_power'));
  if (i.neu) {
    add('Neurons', 'rate, quality and preference of each one (.csv)', csv('neurons')); if (i.neu.groups.length) add('Tuning', 'rate per condition, with intervals (.csv)', csv('tuning'));
    add('Possible connections', 'every pair tested, with p values (.csv)', async () => save('connections.csv', 'from,to,change,delay_ms,change_per_spike,p,q_fdr\n' + U.links.data().all.map((r) => [r.a, r.b].map((u) => `"${i.neu.names[u].replace(/"/g, '""')}"`).join() + `,${r.up ? 'more' : 'fewer'},${r.delay},${r.gain.toPrecision(4)},${r.p.toPrecision(4)},${r.q.toPrecision(4)}`).join('\n') + '\n', 'text/csv'));
  }
  if (i.neu && S.res?.neu && W.settings()) {
    const name = i.neu.names[S.unit]; add('Model scorecard', `each check for ${name} (.csv)`, async () => save('model_scorecard.csv', W.scoreCsv(name), 'text/csv'));
    add('Model neuron in Python', `runs the model of ${name} again`, async () => save('neurobridge_model.py', modelScript(), 'text/x-python'));
  }
  if (i.together) add('fMRI and EEG links', 'every electrode, rhythm and region (.csv)', csv('coupling'));
}

// --------------------------------------------------------------------- play
let raf, prev;
function stop() { playing = false; cancelAnimationFrame(raf); $('play').textContent = 'Play'; $('play').setAttribute('aria-label', 'Play'); }
function play() {
  if (playing) return stop(); if (S.t >= S.duration - 0.5) S.t = 0; playing = true; prev = performance.now(); $('play').textContent = 'Pause'; $('play').setAttribute('aria-label', 'Pause');
  if (S.res.fmri && has('brain') && S.map !== 'now') { S.map = 'now'; refresh(); }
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
    await ready;
    const o = { names: chosen.map((f) => f.name), tr: +$('tr').value || null, fs: +$('fs').value || null, table: $('table').value, together: $('together').checked };
    const info = await engine.call('open', o, await Promise.all(chosen.map((f) => (/\.nwb$/i.test(f.name) ? f : f.arrayBuffer())))); S.opened = !S.info || S.info.simulated || !S.opened ? o : { ...o, names: [...new Set([...S.opened.names, ...o.names])] };
    $('open-dialog').close(); chosen = []; await show(info);
  } catch (e) { err.textContent = e.message; } finally { go.disabled = false; go.textContent = 'Open'; }
}

// -------------------------------------------------------------------- start
// Before any data: choose some. With data and an empty canvas: suggest a few views, or let them pick.
function start() {
  const box = $('start'), any = !!S.info; box.hidden = any && canvas.items.length > 0; $('add-btn').hidden = $('arrange-menu').hidden = $('export-menu').hidden = !any; if (box.hidden) return;
  if (!any) {
    const card = (t, d, fn) => el('button', { type: 'button', className: 'choice', onclick: fn }, el('b', { textContent: t }), el('span', { textContent: d }));
    box.replaceChildren(el('h2', { textContent: 'What would you like to look at?' }), el('div', { className: 'choices' }, card('Neurons', '48 simulated neurons watching moving stripes', () => sample('neurons')), card('fMRI and EEG', 'A simulated brain scan with EEG', () => sample('scan')), card('Your own files', 'They stay on this computer', openDialog)));
    return;
  }
  const sets = STARTS[S.info.neu ? 'neu' : 'scan'].map(([t, ids]) => [t, ids.filter((id) => VIEWS.find((q) => q.id === id).ok())]).filter(([, ids]) => ids.length);
  box.replaceChildren(el('h2', { textContent: 'Your canvas is empty' }), el('p', { textContent: 'Add only the views you want. You can move, resize and remove them at any time.' }), el('button', { type: 'button', className: 'btn primary', textContent: 'Add a view', onclick: () => openGallery() }),
    el('p', { className: 'or', textContent: 'Or start with a few' }), el('div', { className: 'sets' }, ...sets.map(([t, ids]) => el('button', { type: 'button', className: 'btn', textContent: t, title: ids.map((id) => VIEWS.find((q) => q.id === id).title).join(', '), onclick: () => canvas.add(ids) }))));
}

// ------------------------------------------------------------------ gallery
let where = null;
function openGallery(at) { where = at || null; $('gallery').hidden = false; document.body.classList.add('picking'); $('find').value = ''; gallery(); $('find').focus(); }
function closeGallery() { if ($('gallery').hidden) return; $('gallery').hidden = true; document.body.classList.remove('picking'); $('add-btn').focus(); }
function gallery() {
  if ($('gallery').hidden || !S.info) return; const word = $('find').value.trim().toLowerCase(), box = $('gallery-list'), focus = document.activeElement?.dataset?.id, top = box.scrollTop; box.replaceChildren();
  for (const [k, name] of KINDS) {
    const list = VIEWS.filter((q) => q.kind === k && loaded(k) && (!word || `${q.title} ${q.ask} ${q.help}`.toLowerCase().includes(word))); if (!list.length) continue;
    box.append(el('h3', { textContent: name }), el('ul', {}, ...list.map((q) => {
      const on = canvas.has(q.id), why = q.lack(), b = el('button', { type: 'button', disabled: !!why && !on, ariaPressed: String(on), onclick: () => { if (canvas.has(q.id)) canvas.remove(q.id); else { canvas.add(q.id, where); where = null; } } });
      b.dataset.id = q.id; b.style.setProperty('--tone', q.color); b.innerHTML = `<svg viewBox="0 0 40 28" aria-hidden="true">${SKETCH[q.id] || ''}</svg><span><b>${esc(q.title)}</b><small>${esc(why || q.ask)}</small></span><i aria-hidden="true">${on ? '✓' : why ? '' : '+'}</i>`; return el('li', {}, b);
    })));
  }
  if (!box.children.length) box.append(el('p', { className: 'side-note', textContent: 'Nothing matches. Try a simpler word.' })); box.scrollTop = top; if (focus) box.querySelector(`[data-id="${focus}"]`)?.focus();
}
let sayTimer; function say(t, label, fn) { const s = $('said'); s.replaceChildren(el('span', { textContent: t })); if (fn) s.append(el('button', { type: 'button', textContent: label, onclick: () => { s.classList.remove('up'); fn(); } })); s.classList.toggle('up', !!fn); clearTimeout(sayTimer); sayTimer = setTimeout(() => s.classList.remove('up'), 6000); }
canvas = createCanvas({ grid: $('views'), say, views: VIEWS, make, changed, openGallery, sure: (q) => (S.res && q.ok() ? H.verdict(q.id) : null) });

// A new theme only repaints. Nothing is worked out again.
P.refreshInk(); addEventListener('themechange', () => { P.refreshInk(); refresh(); });
$('unit').onchange = (e) => act.unit(+e.target.value); $('mate').onchange = (e) => { S.touched = true; S.mate = +e.target.value; refresh(); };
for (const k of ['lif', 'after', 'group']) $('m-' + k).onchange = (e) => { W.model.opt[k] = e.target.checked; if (k === 'lif' && !e.target.checked) W.model.opt.after = false; W.model.hand = null; modelSide(); wantModel(); };
for (const k of Object.keys(KNOBS)) { $('m-' + k).oninput = (e) => { $(`m-${k}-out`).textContent = +e.target.value + KNOBS[k]; }; $('m-' + k).onchange = (e) => { const p = W.model.hand || W.settings(); if (!p) return; W.model.hand = { ...p, [k]: +e.target.value }; modelSide(); wantModel(); }; }
$('m-fit').onclick = () => { W.model.hand = null; wantModel(); };
$('region').onchange = (e) => act.region(+e.target.value); $('elec').onchange = (e) => act.elec(+e.target.value);
$('time').oninput = (e) => { if (playing) stop(); act.time(+e.target.value); }; $('play').onclick = play;
for (const id of ['lo', 'hi', 'kind', 'gsr', 'eeg_lo', 'eeg_hi', 'reref', 'offset', 'density', 'group']) $(id).addEventListener('change', later);
$('density').oninput = () => { $('density-out').textContent = $('density').value + '%'; };
function openDialog() { $('data-menu').open = false; listFiles(); $('open-dialog').showModal(); }
$('open-btn').onclick = openDialog; $('od-cancel').onclick = () => $('open-dialog').close(); $('od-go').onclick = openFiles; $('files').onchange = (e) => { addFiles(e.target.files); e.target.value = ''; };
$('s-neurons').onclick = () => sample('neurons'); $('s-scan').onclick = () => sample('scan');
$('add-btn').onclick = () => ($('gallery').hidden ? openGallery() : closeGallery()); $('gallery-close').onclick = closeGallery; $('find').oninput = gallery;
$('tidy').onclick = () => { $('arrange-menu').open = false; canvas.tidy(); }; $('clear').onclick = () => { $('arrange-menu').open = false; canvas.clear(); };
for (const t of [$('drop'), document.body]) { t.addEventListener('dragover', (e) => e.preventDefault()); t.addEventListener('drop', (e) => { e.preventDefault(); e.stopPropagation(); if (!e.dataTransfer.files.length) return; if (!$('open-dialog').open) openDialog(); addFiles(e.dataTransfer.files); }); }
document.addEventListener('click', (e) => document.querySelectorAll('details.menu[open]').forEach((d) => { if (!d.contains(e.target)) d.open = false; }));
document.addEventListener('keydown', (e) => { if (e.key !== 'Escape') return; if (S.big) { S.big = null; showBig(); } else if (!$('open-dialog').open) closeGallery(); document.querySelectorAll('details.menu[open]').forEach((d) => { d.open = false; }); });

if (innerWidth <= 860) $('set-fmri').open = false;
// Python starts loading straight away, so it's usually ready by the time something is chosen
const cover = (t, m) => { $('cover-title').textContent = t; $('cover-text').textContent = m; $('cover').hidden = false; };
const ready = (async () => {
  const [{ engine: en, native }] = await Promise.all([startEngine((m) => { $('cover-text').textContent = m; }), loadPairs(), loadModel(), Promise.all(['', 'bold '].map((b) => document.fonts?.load(b + P.FONT))).catch(() => {})]);
  engine = en; $('engine-note').textContent = native ? 'Analysis is running in Python on this computer.' : 'Analysis is running in Python inside this page.';
})();
ready.catch((e) => console.error(e));
const failed = (e) => { cover('The workbench couldn’t start', e.message); $('cover').classList.add('stopped'); };
async function sample(kind) {
  $('data-menu').open = false; cover('Getting ready', engine ? 'Making the simulated recording…' : 'Loading Python. The first time takes a little longer.');
  try { await ready; } catch (e) { return failed(e); }
  $('cover-text').textContent = 'Making the simulated recording…';
  try { S.opened = null; await show(await engine.call('load_sample', { kind })); } catch (e) { console.error(e); note(e.message); } finally { $('cover').hidden = true; }
}
start();
const asked = new URLSearchParams(location.search).get('sample'); if (['neurons', 'scan'].includes(asked)) sample(asked);
window.__wb = S;
