import { startEngine } from './engine.js?v=28';
import { Brain3D } from './brain3d.js?v=28';
import * as P from './panels.js?v=28';
import * as U from './neurons.js?v=28';
import * as W from './model-views.js?v=28';
import * as X from './event-views.js?v=28';
import * as C from './compare-view.js?v=28';
import * as Q from './clean-view.js?v=28';
import * as L from './lfp-view.js?v=28';
import * as M from './lab-view.js?v=28';
import * as O from './own-view.js?v=28';
import * as Z from './numbers.js?v=28';
import * as D from './learn-view.js?v=28';
import * as J from './tools.js?v=28';
import { svgContext } from './svg.js?v=28';
import { zip } from './zip.js?v=28';
import { connect as explainConnect, explainPanel } from './explain-view.js?v=28';
import { RUN, STARTERS } from './lab.js?v=28';
import * as H from './sure.js?v=28';
import { loadModel } from './model.js?v=28';
import { loadPairs } from './pairs.js?v=28';
import { createCanvas } from './canvas.js?v=28';
import { FILTERS, choices, isTool, partOf, print, result } from './choices.js?v=28';
import { KIND, inputs } from './cables.js?v=28';
import { createRuns } from './runs.js?v=28';
import { closeMenu, el, phone } from './menus.js?v=28';
import { SKETCH } from './sketches.js?v=28';
import { closePanel, panelKind, syncPanel } from './panel.js?v=28';
import { INK, lookPanel } from './look-panel.js?v=28';
import { tunePanel } from './tune-panel.js?v=28';
import * as T_ from './tune.js?v=28';
import { themes } from './theme-panel.js?v=28';
import { KEYS, createKeys } from './keys.js?v=28';
import { openKeys } from './keys-panel.js?v=28';
import { createCommands } from './commands.js?v=28';
import * as Y from './spaces.js?v=28';
import { hex, rgb, netRgb, netCss, ramp, theme } from './color.js?v=28';

const $ = (id) => document.getElementById(id);
const { esc, num, clock } = P;

// Shared by every card: the recording, the results, the time, and what the side panel has chosen. A card follows the side
// panel until it's given a choice of its own, which is kept with the card and never here (see choices.js).
// base: the side panel's settings. recs: the stored results they give, one for each part of the analysis. res: the numbers in them.
const S = { info: null, base: null, recs: null, res: null, runs: null, t: 0, duration: 1,
  unit: 0, mate: -1, region: -1, elec: -1, band: 2, opt: { lif: true, after: false, group: false }, hand: null, showMate: false, ev: '', moment: 0.3, chan: -1, hz: 0, on: () => true };
let engine, canvas, playing = false;

// -------------------------------------------------------------- shared moves
function setTime(t) { S.t = Math.max(0, Math.min(S.duration, t)); tick(); }
// The side panel's choices. Every card that hasn't made its own follows them.
const all = {
  region(i) { if (i === S.region) return; S.region = i; if (S.info.nearest && i >= 0) S.elec = S.info.nearest[i]; refresh(); want(); },
  elec(i) { S.elec = i; refresh(); want(); },
  ev(name) { if (name === S.ev) return; S.ev = name; refresh(); want(); }, moment(t) { S.moment = t; refresh(); }, chan(c) { S.chan = c; refresh(); want(); }, hz(f) { S.hz = f; refresh(); },
  band(i) { S.band = i; refresh(); },
  unit(u) { S.touched = true; if (u === S.unit) return; S.unit = u; if (S.mate === u) S.mate = -1; S.hand = null; pickMate(); refresh(); want(); wantModel(); },
  mate(u) { S.touched = true; S.mate = u; refresh(); },
};
// What a card's drawing may do. Choosing something changes the card if it has its own, the card it's plugged into if there's
// a cable, or else the side panel.
function acts(card) {
  const own = (k) => k in card.item.set, set = (patch) => canvas.choose(card.id, patch), up = (k) => card.my.via(k)?.act, pick = (k, v) => (up(k) ? up(k)[k](v) : own(k) ? v !== card.item.set[k] && set({ [k]: v }) : all[k](v));
  return {
    time: setTime, set, colors: () => regionColors(card.my),
    keep(patch) { canvas.choose(card.id, patch, true); if (patch.cut) card.v.full(); else card.v.draw?.(); },
    region: (i) => pick('region', i), elec: (i) => pick('elec', i), band: (i) => pick('band', i), unit: (u) => pick('unit', u), ev: (n) => pick('ev', n), moment: (t) => pick('moment', t), chan: (c) => pick('chan', c), hz: (f) => pick('hz', f), type: (t) => set({ cond: card.item.set.cond === t ? null : t }),
    pair(a, b) { if (up('unit')) up('unit').pair(a, b); else if (own('unit') || own('mate')) set({ unit: a, mate: b }); else { S.mate = b; if (S.unit === a) all.mate(b); else { all.unit(a); all.mate(b); } } },
  };
}
P.connect(S); U.connect(S); W.connect(S); X.connect(S); C.connect(S); Q.connect(S); L.connect(S); M.connect(S); O.connect(S); Z.connect(S); D.connect(S); explainConnect(S); H.connect(S);
const has = (...ids) => canvas.has(...ids);
// Something sensible to compare with: a neuron this one seems linked to, or else its neighbour
function pickMate() { if (!S.info.neu || S.mate >= 0 || !has('pair')) return; const found = U.linkData(S).found; if (!S.touched && found.length) { S.unit = found[0].a; S.mate = found[0].b; refresh(); want(); wantModel(); return; } const f = found.find((r) => r.a === S.unit || r.b === S.unit), o = U.order(Object.assign(Object.create(S), { sort: 'depth' })), k = o.indexOf(S.unit); S.mate = f ? (f.a === S.unit ? f.b : f.a) : o[k + 1] ?? o[k - 1] ?? -1; }

// ------------------------------------------------------------ colouring brain
const MAPS = {
  links: ['Links to selected region', 'div', (my) => `correlation, −${P.rmax(my)} to ${P.rmax(my)}`],
  now: ['Signal right now', 'div', () => 'SD from average, −2.5 to 2.5'],
  eeg: ['Tracks EEG rhythm', 'div', () => 'correlation, −0.8 to 0.8'],
  net: ['Networks', null, () => ''],
  strength: ['Average connection', 'div', () => 'mean correlation, −0.3 to 0.3'],
  hubs: ['Hubs (betweenness)', 'amt', () => 'low to high'],
  act: ['Response to events', 'div', (my) => { const r = my.res.glm, m = num(X.reach(r), 1); return `${r.unit === '%' ? 'percent' : 'SD'} after “${my.ev}”, −${m} to ${m}. Pale regions could be chance.`; }],
};
function regionValues(my) {
  const f = my.res.fmri, n = f.net.length, c = my.both, out = [];
  const nt = f.ts.shape[1], p = Math.max(0, Math.min((S.t - f.t0) / f.tr, nt - 1)), a = Math.floor(p), b = Math.min(a + 1, nt - 1), top = Math.max(...f.betweenness, 1e-9), fc = P.currentFC(my);
  for (let i = 0; i < n; i++) {
    if (my.map === 'links') out.push(my.region < 0 ? 0 : i === my.region ? 1 : fc[my.region * n + i] / P.rmax(my));
    else if (my.map === 'now') out.push((f.ts[i * nt + a] * (1 - p + a) + f.ts[i * nt + b] * (p - a)) / 2.5);
    else if (my.map === 'eeg') out.push(c && my.elec >= 0 ? c.r[(my.band * c.r.shape[1] + my.elec) * n + i] / 0.8 : 0);
    else if (my.map === 'act') { const r = my.res.glm, k = X.which(my, r) * n + i; out.push(k < 0 ? 0 : r.effect[k] / X.reach(r) * (r.q[k] < 0.05 ? 1 : 0.25)); }
    else if (my.map === 'strength') out.push(f.strength[i] / 0.3);
    else if (my.map === 'hubs') out.push(f.betweenness[i] / top);
    else out.push(0);
  }
  return out;
}
const regionRgb = (my, v, i) => (my.map === 'net' ? netRgb(my.res.fmri.net[i], my.res.fmri.nets) : rgb(MAPS[my.map][1], v));
function regionColors(my) {
  if (!my.res?.fmri) return null;
  const v = regionValues(my), out = new Uint8Array(v.length * 4);
  v.forEach((q, i) => { const c = regionRgb(my, q, i); out.set([...c, 255], i * 4); });
  return out;
}

function paintBrain(brain, my) {
  if (brain.failed) return;
  const f = my.res.fmri, balls = [], edges = [];
  brain.mode = my.look; brain.sel = my.region;
  if (f) {
    const n = f.net.length, xyz = S.info.fmri.xyz, v = regionValues(my), at = (i) => [xyz[i * 3], xyz[i * 3 + 1], xyz[i * 3 + 2]];
    brain.setColors(regionColors(my));
    if (my.look === 'glass') {
      const top = Math.max(...f.degree, 1), fc = P.currentFC(my), small = Math.min(1, Math.sqrt(100 / n));
      for (let i = 0; i < n; i++) balls.push({ p: at(i), r: (2.2 + 3.2 * f.degree[i] / top) * small, c: regionRgb(my, v[i], i), id: i, on: i === my.region });
      for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
        if (!f.adjacency[i * n + j]) continue;
        const mine = i === my.region || j === my.region;
        if (my.map === 'links' && my.region >= 0 && !mine) continue;
        const c = my.map === 'net' ? (f.net[i] === f.net[j] ? netRgb(f.net[i], f.nets) : theme.back) : rgb('div', fc[i * n + j] / P.rmax(my));
        edges.push({ a: at(i), b: at(j), c, w: mine ? 3 : 1.3 });
      }
    }
  } else brain.setColors(new Uint8Array(4));
  if (S.info.eeg && (my.elecs || !f)) {
    const mm = S.info.eeg.mm, V = f ? null : P.scalpValues(my);
    for (let i = 0; i < mm.length / 3; i++) balls.push({ p: [mm[i * 3], mm[i * 3 + 1], mm[i * 3 + 2]], r: i === my.elec ? 4.2 : 2.8, c: V ? rgb(V.kind, V.out[i] / V.max) : hex(i === my.elec ? P.ink.eeg : P.ink.axis), id: 5000 + i, on: i === my.elec });
  }
  brain.setMarks(balls, edges); brain.draw();
}

// -------------------------------------------------------------------- views
const F = 'fmri', E = 'eeg', NEU = 'neu', MOD = 'model', BOTH = 'both', TOOL = 'tool', EV = 'events', VS = 'versus', LFP = 'lfp', LAB = 'lab', OWN = 'own', LEARN = 'learn';
const KINDS = [[LAB, 'Build a simulation'], [NEU, 'Neurons'], [LFP, 'Spikes and brain waves'], [MOD, 'Model neuron'], [F, 'fMRI'], [E, 'EEG'], [BOTH, 'fMRI and EEG'], [EV, 'Events'], [VS, 'Compare'], [LEARN, 'Machine learning'], [OWN, 'Make your own'], [TOOL, 'Change what goes in']];
const loaded = (k) => !!S.info && (k === OWN || k === LEARN ? true : k === LAB ? !!S.info.lab : [TOOL, VS].includes(k) || ([BOTH, EV].includes(k) ? !!(S.info.fmri || S.info.eeg) : !!S.info[k === MOD || k === LFP ? 'neu' : k]));
const trials = () => (S.info.neu.groups.length ? '' : 'Needs trial times, and this recording has none.');
const angles = () => trials() || (S.res?.neu && S.res.neu.trials?.labels.length < 2 ? 'Needs at least two kinds of trial.' : '');
const learnable = () => (S.info.neu ? (S.info.neu.groups.length ? '' : 'Needs trials, and this recording has none.') : S.info.events ? '' : 'Needs events. Open a table of event times next to the recording.');
const waves = () => (S.info.neu.lfp ? '' : 'Needs brain waves (LFP) in the same file, and this recording has none.');
const timed = (part) => () => (!S.info.events ? 'Needs event times. Open a table with an onset column, such as a BIDS events file, next to the recording.' : S.res && !S.res[part] ? S.res[`${part}_error`] || '' : '');
// ask: the question a view answers. uses: which settings it needs on the left. lack: why it can't be shown, if it can't.
// bar and foot get the card's own choices (my) and drawing (p).
const html = (t) => el('span', { className: 'nets', innerHTML: t });
const VIEWS = [
  { id: 'raster', kind: NEU, title: 'Spike raster', ask: 'When did every neuron fire?', w: 8, h: 4, p: U.spikes, bar: rasterBar, uses: ['unit'], clock: true, help: 'Each row is a neuron and each tick is one spike. The background is lighter while a trial runs, and the coloured bars along the top show which kind. Click a row to choose that neuron. Drag sideways to move through time.' },
  { id: 'cells', kind: NEU, title: 'Neuron list', ask: 'Which neurons are here, and how good are they?', w: 4, h: 4, custom: cellsPanel, uses: [], help: 'Rate is spikes per second. Short gaps are spikes closer than 1.5 ms, which one healthy neuron shouldn’t produce, so more than about 0.5% suggests two neurons were mixed together. Click a row to choose a neuron.' },
  { id: 'response', kind: NEU, title: 'Response to trials', ask: 'What does this neuron do when something happens?', tone: 'trial', w: 5, h: 4, p: U.response, bar: responseBar, foot: responseFoot, uses: ['unit', 'group'], lack: trials, help: 'Top: every trial is a row, lined up so the event starts at zero. Bottom: the average rate. The pale band is a 95% interval, found by resampling trials. If the band is wide, more trials are needed.' },
  { id: 'tuning', kind: NEU, title: 'Tuning curve', ask: 'Which condition does this neuron prefer?', tone: 'trial', w: 4, h: 3, p: U.tuning, foot: tuningFoot, uses: ['unit', 'group'], lack: angles, help: 'Average rate for each condition, with 95% intervals. The dashed line is the rate just before trials. The p value comes from shuffling the condition labels, and is adjusted for testing every neuron.' },
  { id: 'rate', kind: NEU, title: 'Firing rate', ask: 'Is this neuron steady, or does it drift?', w: 8, h: 2, p: U.rate, uses: ['unit'], clock: true, help: 'Smoothed spikes per second across the whole recording. A neuron that fades away or appears halfway may have drifted off the probe, so compare conditions with care.' },
  { id: 'population', kind: NEU, title: 'Population activity', ask: 'Do neurons rise and fall together?', w: 8, h: 4, p: U.population, bar: sortPick, foot: () => legend('div', '−3', '3', 'SD from each neuron’s average'), uses: ['unit'], clock: true, help: 'Each row is a neuron, coloured by how far it is above or below its own average. Vertical stripes mean many neurons changed at once.' },
  { id: 'path', kind: NEU, title: 'Population path', ask: 'How does the whole group move through a trial?', tone: 'trial', w: 4, h: 4, p: U.path, foot: pathFoot, uses: ['group'], lack: trials, help: 'All neurons squeezed into three dimensions with PCA. Each loop is the average path for one condition, with a dot where the trial starts. Loops that stay apart mean the group carries information about the condition. Drag to turn it.' },
  { id: 'pair', kind: NEU, title: 'Two neurons', ask: 'Does one neuron fire right after another?', w: 5, h: 3, p: U.pair, foot: pairFoot, uses: ['unit', 'mate'], help: 'Spikes of the second neuron around each spike of the first. The band is what chance gives: spikes are moved at random within 10 ms windows, and 95% of shuffles stay inside it everywhere. A sharp peak just after zero fits a direct connection, but timing alone can’t prove one.' },
  { id: 'links', kind: NEU, title: 'Possible connections', ask: 'Which neurons might drive each other?', w: 4, h: 4, p: U.links, foot: linksFoot, uses: ['unit'], help: 'Every pair is checked for a sharp change 1 to 4 ms after one neuron fires. Arrows mean more spikes, flat ends mean fewer. Suppression is harder to detect, so some is missed. Two neurons on the same electrode can hide each other’s spikes and look linked. Click a line to see that pair.' },
  { id: 'gaps', kind: NEU, title: 'Time between spikes', ask: 'Is this really one neuron?', w: 4, h: 3, p: U.gaps, foot: gapsFoot, uses: ['unit'], help: 'How long the neuron waits between spikes, on a stretched scale. The red zone is under 1.5 ms, too fast for one neuron. A bump near 3 to 6 ms means it fires in bursts.' },
  { id: 'rhythm', kind: NEU, title: 'Rhythm', ask: 'Does this neuron fire in a rhythm?', w: 4, h: 3, p: U.rhythm, bar: (my) => seg('Time span', [['50', '50 ms'], ['500', '500 ms']], () => my.acg, (k) => my.act.set({ acg: +k })), uses: ['unit'], help: 'The chance of another spike at each delay before and after a spike. Evenly spaced bumps mean a rhythm. The gap at zero is the pause every neuron needs after firing.' },
  { id: 'shape', kind: NEU, title: 'Spike shape', ask: 'What does its spike look like?', w: 3, h: 3, p: U.shape, uses: ['unit'], lack: () => (S.info.neu.waves ? '' : 'Needs spike waveforms, and this file has none.'), foot: () => (S.info.neu.wave_sd ? 'Band: ±1 SD across spikes' : ''), help: 'The average voltage on the neuron’s largest channel. A spike that barely rises above the noise is harder to separate from its neighbours.' },
  { id: 'types', kind: NEU, title: 'Cell types', ask: 'Which neurons have narrow, fast spikes?', w: 4, h: 3, p: U.types, foot: () => 'Up: spikes per second, on a logarithmic axis. Narrow is under 0.4 ms.', uses: ['unit'], lack: () => (S.res?.neu && S.res.neu.width.some((v) => v !== null) ? '' : 'Needs spike waveforms with a sampling rate.'), help: 'Narrow spikes with high rates are often fast-spiking inhibitory neurons, and broad ones are often excitatory. It’s a useful guess, not proof. Click a dot to choose that neuron.' },
  { id: 'lfpraw', kind: LFP, of: NEU, title: 'Brain waves', ask: 'What do the slow waves look like while it fires?', tone: 'eeg', w: 8, h: 3, p: L.raw, uses: ['unit', 'lfp'], clock: true, lack: waves, help: 'The local field potential (LFP): slow voltage around each electrode, made by many cells at once. Each line is a channel, and the marks at the top are the neuron’s spikes. Click a line to choose that channel.' },
  { id: 'around', kind: LFP, of: NEU, title: 'Wave around spikes', ask: 'What does the wave do when it fires?', tone: 'eeg', w: 4, h: 3, p: L.around, foot: () => html(swatch('var(--eeg)', 'average wave') + swatch('var(--plot-axis)', 'chance')), uses: ['unit', 'lfp'], lack: waves, help: 'The wave, averaged with every spike lined up at zero. Outside the grey band, the wave and the spikes are linked. A sharp dip exactly at zero is often the spike itself, leaking into the electrode.' },
  { id: 'follows', kind: LFP, of: NEU, title: 'Rhythms it follows', ask: 'Which brain waves do its spikes follow?', tone: 'neu', w: 5, h: 3, p: L.follows, foot: () => html(swatch('var(--neu)', 'with 95% interval') + '<span>dashed: what chance reaches</span>'), uses: ['unit', 'lfp'], lack: waves, help: 'For each rhythm, how alike the moments are at which spikes land in the wave. 0 means no link. Dots pass the test. Hollow dots pass, but may be made of spikes instead of a wave. Click a rhythm to see it in Preferred phase, and click it again to let go.' },
  { id: 'phases', kind: LFP, of: NEU, title: 'Preferred phase', ask: 'Where in the wave does it fire?', tone: 'neu', w: 4, h: 3, p: L.phases, foot: phaseFoot, uses: ['unit', 'lfp'], lack: waves, help: 'How many spikes land at each part of the wave, which is drawn on top. The same turn is shown twice, so a peak at the edge isn’t cut in half. The line is the average moment, and the shading its 95% interval.' },
  { id: 'score', kind: MOD, title: 'Model scorecard', ask: 'What does a simple model neuron explain, and what does it miss?', w: 4, h: 4, custom: scorePanel, uses: ['unit', 'model', 'group'], help: `A simple neuron is fitted to this one and run ${W.REPEATS} times. The bar is where 99% of runs should land, and the dot is the recording. A dot outside the bar means the real neuron probably does something the model can’t. By luck alone, even the right model misses 2 or 3 checks in 100. The model is told only the average response, from half the trials.` },
  { id: 'twin', kind: MOD, title: 'Model next to recording', ask: 'Does the model answer trials like the real neuron?', w: 5, h: 4, p: W.twin, foot: (my, p) => html(p.foot()), uses: ['unit', 'model', 'group'], lack: trials, help: 'The same trials twice: recorded spikes on top, one run of the model below. The lines compare their averages, using only trials that were held back from the model. The band is where 95% of runs fall.' },
  { id: 'both', kind: MOD, title: 'Gaps, model and real', ask: 'Does the model time its spikes like the real neuron?', w: 4, h: 3, p: W.both, foot: (my, p) => html(p.foot()), uses: ['unit', 'model'], help: 'How long each waits between spikes. Where orange rises above the model’s band, the real neuron does something extra. Extra short gaps mean bursts.' },
  { id: 'volts', kind: MOD, title: 'Inside the model', ask: 'What makes the model fire?', w: 8, h: 3, p: W.volts, foot: (my, p) => html(p.foot()), uses: ['unit', 'model'], clock: true, help: 'The model’s voltage climbs when its input pushes it, leaks back toward rest, and gives a spike at the threshold. Noise makes each run different, so its spikes won’t match the recorded ones one by one. Drag sideways to move through time.' },
  { id: 'brain', kind: BOTH, title: 'Brain', ask: 'Where in the brain is it happening?', w: 5, h: 4, custom: brainPanel, uses: ['region', 'fmri'], clock: true, help: 'Drag to turn the brain and click a region to choose it. Positions are real, but the folds are drawn, not scanned.' },
  { id: 'matrix', kind: F, title: 'Connections', ask: 'Which regions rise and fall together?', w: 4, h: 4, p: P.matrix, bar: matrixBar, foot: matrixFoot, uses: ['region', 'fmri'], clock: true, help: 'Each square is a pair of regions. Orange pairs move together and blue pairs move in opposite directions. Regions in the same network sit side by side.' },
  { id: 'strongest', kind: F, title: 'Strongest links', ask: 'What is this region most connected to?', w: 3, h: 4, custom: linksPanel, uses: ['region', 'fmri'], help: 'The regions most like, and most unlike, the chosen one. Bars are approximate 95% intervals. If a bar crosses the middle, the link could be nothing.' },
  { id: 'signal', kind: F, title: 'Region signal', ask: 'How does this region change over time?', w: 6, h: 2, p: P.signalView, foot: signalFoot, uses: ['region', 'fmri', 'elec', 'band'], clock: true, help: 'Blue is the region’s fMRI signal. If EEG was recorded at the same time, violet is what the EEG rhythm predicts for it.' },
  { id: 'ring', kind: F, title: 'Network ring', ask: 'How is the whole network wired?', w: 4, h: 4, p: P.ring, foot: netLegend, uses: ['region', 'fmri'], help: 'Regions around a circle, left side of the brain on the left. Lines are the strongest links and bigger dots have more of them.' },
  { id: 'carpet', kind: F, title: 'Every region over time', ask: 'Is there movement or noise in the scan?', w: 8, h: 4, p: P.carpet, foot: () => legend('div', '−2.5', '2.5', 'SD from average'), uses: ['region', 'fmri'], clock: true, help: 'Each row is a region. A stripe across every row at once is often head movement or breathing, not brain activity.' },
  { id: 'slices', kind: F, title: 'Scan slices', ask: 'What does the actual scan look like?', w: 12, h: 3, p: P.slices, bar: slicesBar, uses: ['region', 'fmri'], lack: () => (S.info.fmri.volume ? '' : 'Needs an original scan file (.nii).'), help: 'The scan cut three ways through the chosen region. Click to move the cuts.' },
  { id: 'spectro', kind: E, title: 'EEG spectrogram', ask: 'Which rhythms come and go?', w: 6, h: 2, p: P.spectro, uses: ['elec', 'band', 'eeg'], clock: true, help: 'Time runs across and frequency runs up. Brighter means stronger. Dashed lines mark the chosen rhythm.' },
  { id: 'scalp', kind: E, title: 'Scalp map', ask: 'Where on the head is this rhythm strongest?', w: 3, h: 3, p: P.scalp, bar: scalpBar, foot: scalpFoot, uses: ['elec', 'band', 'eeg'], clock: true, help: 'The head from above, nose at the top. Colours between electrodes are filled in. The strongest spot isn’t always right above the source.' },
  { id: 'traces', kind: E, title: 'EEG recording', ask: 'What do the raw brain waves look like?', w: 6, h: 3, p: P.traces, sub: () => '10 seconds around the time below', uses: ['elec', 'eeg'], clock: true, help: 'Voltage at every electrode. Big swings at the front are usually eye blinks.' },
  { id: 'psd', kind: E, title: 'Power spectrum', ask: 'Which rhythms are strongest overall?', w: 3, h: 3, p: P.psd, foot: (my) => el('span', { className: 'keys', innerHTML: `<i class="key" style="background:var(--eeg)"></i>${esc(elecName(my))} <i class="key" style="background:var(--plot-axis)"></i>all electrodes, µV²/Hz${my.style?.flat ? '' : ', on a logarithmic axis'}` }), uses: ['elec', 'band', 'eeg'], help: 'How strong each frequency is. A bump above the falling line is a real rhythm, such as alpha near 10 Hz.' },
  { id: 'happened', kind: EV, title: 'Event times', ask: 'What happened, and when?', tone: 'trial', w: 8, h: 2, p: X.happened, uses: ['ev', 'evset'], clock: true, lack: timed('ev'), help: 'Each row is one kind of event, and each mark is one time it happened. Click a row to choose that kind for the other views. If the marks are late or early, correct them under Events in the side panel.' },
  { id: 'erp', kind: EV, of: E, title: 'EEG after events', ask: 'What does the EEG do after each event?', tone: 'eeg', w: 5, h: 3.5, p: X.erp, bar: kindsBar, foot: erpFoot, uses: ['elec', 'ev', 'evset', 'eegset'], lack: timed('erp'), help: 'The average voltage at one electrode, with every event lined up at zero. Averaging leaves what happens every time and cancels the rest. The band is a 95% interval. The bar along the bottom marks moments that pass the test. Click a moment to see it on the EEG map after events.' },
  { id: 'erpmap', kind: EV, of: E, title: 'EEG map after events', ask: 'Where on the head is the response at one moment?', tone: 'eeg', w: 3, h: 3.5, p: X.erpmap, bar: momentBar, foot: erpmapFoot, uses: ['elec', 'ev', 'evset', 'eegset'], lack: timed('erp'), help: 'The average voltage at every electrode, at one moment after the event. Move the slider, or click a moment in EEG after events. Ringed electrodes pass the test at that moment. Colours between electrodes are filled in.' },
  { id: 'evpower', kind: EV, of: E, title: 'Rhythms after events', ask: 'Which rhythms get stronger or weaker after an event?', tone: 'eeg', w: 5, h: 3.5, p: X.evpower, foot: evpowerFoot, uses: ['elec', 'ev', 'evset', 'eegset'], lack: timed('erp'), help: 'Time runs across and frequency runs up, on a logarithmic axis. Orange is stronger than just before the event, and blue is weaker. 3 dB is double the power, and −3 dB is half. The outline marks what passes the test.' },
  { id: 'active', kind: EV, of: F, title: 'Regions that respond', ask: 'Which regions respond to an event?', tone: 'fmri', w: 4, h: 4, custom: activePanel, uses: ['region', 'ev', 'evset', 'glmset'], lack: timed('glm'), help: 'Every region is compared with the blood response that events should cause. The strongest are at the top. The number is how far the signal moves at the peak of one typical event. Bars are 95% intervals. Click a region to choose it.' },
  { id: 'evshape', kind: EV, of: F, title: 'fMRI after events', ask: 'What does this region do after an event?', tone: 'fmri', w: 4, h: 3.5, p: X.evshape, bar: kindsBar, foot: evshapeFoot, uses: ['region', 'ev', 'evset', 'glmset'], lack: timed('glm'), help: 'The average fMRI signal after an event, with overlap between close events taken apart. Blood responds slowly, so a peak near 5 seconds is normal. The dashed line is the standard response, fitted to this region.' },
  { id: 'compare', kind: VS, title: 'Compare', ask: 'Is B different from A?', tone: 'text-2', w: 5, h: 4, custom: comparePanel, uses: [], lack: () => (S.res && !C.can().length ? 'Nothing here can be compared.' : ''), help: 'Choose what to compare, then what A and B are. Or plug in cables: a trial type from Tuning curve, a kind of event from Event times, or a Time stretch. The difference is always B minus A. Faint marks could be chance. Two single stretches of time can show that something changed, but not why.' },
  { id: 'changed', kind: VS, title: 'What changed most?', ask: 'Which differences between A and B are the clearest?', tone: 'text-2', w: 4, h: 4, custom: changedPanel, uses: [], help: 'Plug a Compare module into it. It lists every neuron, region, link or electrode, the clearest change first. Click a row to choose it in the other views. Faint rows could be chance.' },
  { id: 'bold', kind: TOOL, of: F, title: 'fMRI filter', ask: 'Which speeds of change should the scan keep?', tone: 'fmri', w: 3, h: 2.5, custom: filterPanel, uses: [], help: 'Plug its right side into an fMRI view, and that view uses only what gets through. Two filters can feed two copies of the same view, to compare them side by side. Narrow ranges leave fewer independent waves, so links become less certain.' },
  { id: 'waves', kind: TOOL, of: E, title: 'EEG filter', ask: 'Which frequencies should the EEG keep?', tone: 'eeg', w: 3, h: 2.5, custom: filterPanel, uses: [], help: 'Plug its right side into an EEG view, and everything that view shows and checks uses only what gets through. Rhythms outside the range are marked as filtered out.' },
  { id: 'clean', kind: TOOL, of: E, title: 'EEG cleanup', ask: 'Which parts of the EEG aren’t brain?', tone: 'eeg', w: 6, h: 5, custom: Q.cleanPanel, uses: ['elec'], clock: true, lack: () => (S.info.eeg.names.length < 6 ? 'Needs at least 6 electrodes.' : ''), help: 'It finds power line noise, bad electrodes, blinks, eye movements, muscle and heartbeat, and suggests what to do. You decide. Then plug its right side into any EEG view or filter, and that view uses the cleaned signal. The recording itself never changes.' },
  { id: 'cell', kind: LAB, title: 'Neuron', ask: 'How does one neuron turn input into spikes?', tone: 'neu', w: 4, h: 3.5, custom: M.labPanel, uses: [], sub: M.about, clock: true, help: 'One simulated neuron. Choose its kind, and plug Inputs and Synapses into its left side. The line is its voltage over one second around the time slider. Under Values you can change every number. Its right side goes into a Synapse, or into the recorder.' },
  { id: 'pop', kind: LAB, title: 'Group of neurons', ask: 'What do many of these do together?', tone: 'neu', w: 4, h: 3.5, custom: M.labPanel, uses: [], sub: M.about, clock: true, help: 'Many simulated neurons of one kind, up to 1,000. They differ only in the luck of their inputs and connections. To connect them to each other, run a cable from the group to a Synapse and from the Synapse back to the group.' },
  { id: 'input', kind: LAB, title: 'Input', ask: 'What drives the neurons?', tone: 'trial', w: 4, h: 3, custom: M.labPanel, uses: [], sub: M.about, clock: true, help: 'What the neurons receive from outside the model. Plug its right side into a Neuron or a Group. Steps of several strengths count as trials, so Tuning curve and Response to trials work on them.' },
  { id: 'synapse', kind: LAB, title: 'Synapse', ask: 'How does one group affect another?', tone: 'model', w: 4, h: 3, custom: M.labPanel, uses: [], sub: M.about, help: 'Plug the neurons it comes from into its left side, and its right side into the neurons it goes to. The same group can be both. Some kinds change as they’re used, and one learns from the timing of spikes.' },
  { id: 'feats', kind: LEARN, title: 'Features', ask: 'What could a model learn from?', tone: 'neu', w: 6, h: 3.5, p: D.feats, bar: D.featsBar, foot: D.featsFoot, uses: ['group'], lack: learnable, help: 'Turns the recording into a table: one row for each trial, one column for each input. Choose what an input is, and which part of each trial to use. Rows are sorted by kind, so an input that differs between kinds shows as a change in color down its column. Plug its right side into Results or Find groups.' },
  { id: 'labels', kind: LEARN, title: 'Labels', ask: 'What should it tell apart?', tone: 'trial', w: 3, h: 3.5, custom: D.labelsPanel, uses: ['group'], sub: D.sub, lack: learnable, help: 'Tick the kinds of trial the model has to tell apart, and plug its right side into Results. Without this module it tells all of them apart.' },
  { id: 'learner', kind: LEARN, title: 'Model', ask: 'What should do the learning?', tone: 'model', w: 3, h: 3.5, custom: D.learnerPanel, uses: [], lack: learnable, help: 'Choose a model, and plug its right side into Results. Start with the simplest. If a complicated one isn’t clearly better on trials it hasn’t seen, it has only learned luck. Without this module, Results uses ridge regression.' },
  { id: 'decode', kind: LEARN, title: 'Results', ask: 'Can what happened be read out of the recording?', tone: 'neu', w: 6, h: 4, custom: D.decodePanel, uses: [], sub: D.sub, lack: learnable, help: 'The model learns from some trials and is tested on others it has never seen. The line is how often it was right, the band its 95% interval, and the grey hills what luck gives when the kinds are shuffled. The menu shows what it mixes up, which inputs matter, when in the trial it works, and every step.' },
  { id: 'groups', kind: LEARN, title: 'Find groups', ask: 'Do they fall into groups by themselves?', tone: 'neu', w: 4, h: 4, p: D.groups, foot: D.groupsFoot, uses: ['group'], lack: () => (S.info.neu ? '' : learnable()), help: 'Looks for trials that are alike, without being told their kinds. With nothing plugged in it looks at neurons instead, by how they fire. Every dot is one row, and dots near each other are alike. They’re only colored when the groups are clearer than a cloud with none would give.' },
  { id: 'chart', kind: OWN, title: 'Chart', ask: 'What does it look like when I draw it my way?', tone: 'text-2', w: 5, h: 4, p: O.chart, bar: O.chartBar, foot: O.chartFoot, uses: [], help: 'Draws the numbers behind another module. While a Chart is on the canvas, modules that have numbers to give show an extra port for them. Choose the style, what goes across, what goes up, and what sets the color. It adds no test of its own.' },
  { id: 'custom', kind: OWN, title: 'Your own module', ask: 'What if I work it out myself, in Python?', tone: 'text-2', w: 6, h: 6, custom: O.customPanel, uses: [], help: 'Write a few lines of Python. What goes in becomes ports on the left, and what comes out becomes ports on the right, which plug into a Chart or another module of your own. The code runs closed in: it sees only what’s plugged in, and can’t reach the internet, your files or this page. Results are always marked as not checked by us.' },
  { id: 'stretch', kind: TOOL, title: 'Time stretch', ask: 'What if only part of the recording is used?', tone: 'text-2', w: 3, h: 2.5, custom: stretchPanel, uses: [], help: 'Choose where to start and stop, then plug its right side into the time input of another module. That module is worked out again from that stretch alone. Shorter stretches give less certain answers. Views that draw the whole recording along a time axis don’t take one.' },
];
const TONE = { [NEU]: 'neu', [MOD]: 'model', [F]: 'fmri', [E]: 'eeg', [BOTH]: 'fmri', [EV]: 'trial', [LFP]: 'eeg', [LAB]: 'neu', [OWN]: 'text-2', [LEARN]: 'neu', [VS]: 'text-2', [TOOL]: 'text-2' };
for (const q of VIEWS) { q.color = `var(--${q.tone || TONE[q.kind]})`; const why = q.lack; q.lack = () => (loaded(q.of || q.kind) ? why?.() || '' : 'no data'); q.ok = () => !q.lack() || (!!S.info?.lab && q.kind === NEU); }          // a simulation can gain trials at any time, so those views stay and say what's missing
// What each view is about, named in its title bar. The rest only point at the chosen neuron or region, so they name it when it's their own choice.
const ABOUT = { response: ['unit'], tuning: ['unit'], rate: ['unit'], pair: ['unit', 'mate'], gaps: ['unit'], rhythm: ['unit'], shape: ['unit'], score: ['unit'], twin: ['unit'], both: ['unit'], volts: ['unit'], strongest: ['region'], signal: ['region'], spectro: ['elec'], psd: ['elec'], erp: ['elec', 'ev'], erpmap: ['ev'], evpower: ['elec', 'ev'], active: ['ev'], evshape: ['region', 'ev'], compare: ['unit', 'region', 'elec', 'band'], lfpraw: ['unit', 'chan'], around: ['unit', 'chan'], follows: ['unit', 'chan'], phases: ['unit', 'chan'], custom: ['unit', 'region', 'elec'] };
// Which side panel choices a card uses. Each one can also be given to the card alone, under its ⋯.
function takes({ q, my }) {
  const u = new Set(q.uses), e = S.res?.eeg; if (q.id === 'custom') { for (const [, t] of O.codeOf(my).ins) u.add({ spikes: 'unit', fmri: 'region', eeg: 'elec' }[t]); return ['unit', 'region', 'elec'].filter((k) => u.has(k) && { unit: S.info.neu, region: S.info.fmri, elec: S.info.eeg }[k]); } if (q.id === 'cells') u.add('unit'); if (u.has('model')) u.add('opt');
  if (e && ['brain', 'strongest'].includes(q.id)) ['elec', 'band'].forEach((k) => u.add(k)); if (q.id === 'scalp' && my.scalp === 'fmri') u.add('region'); if (['brain', 'slices'].includes(q.id) && my.map === 'act') u.add('ev'); if (q.id === 'compare') { const w = C.what(my); u.add({ response: 'unit', links: 'region', strongest: 'region', onbrain: 'region', erp: 'elec', spectrum: 'elec', bands: 'band' }[w]); if (w === 'erp' && C.sides(my).a?.[0] === 'time') u.add('ev'); }
  if (u.has('lfp')) u.add('chan'); return ['unit', 'mate', 'opt', 'region', 'elec', 'band', 'ev', 'chan'].filter((k) => u.has(k) && (k !== 'ev' || S.res?.ev) && (e || !['elec', 'band'].includes(k)) && (S.info.fmri || k !== 'region'));
}
const PARTS = [[{ lif: false, after: false, group: false }, 'Random firing'], [{ lif: true, after: false, group: false }, 'Builds up and leaks'], [{ lif: true, after: true, group: false }, 'and after-effects'], [{ lif: true, after: false, group: true }, 'and the group’s ups and downs'], [{ lif: true, after: true, group: true }, 'and both']];
const parts = (o) => PARTS.find(([p]) => JSON.stringify(p) === JSON.stringify(o))?.[1] || 'Random firing, with the group’s ups and downs';
const NAME = { unit: (v) => S.info.neu.names[v], mate: (v) => S.info.neu.names[v] || 'none', region: (v) => S.info.fmri.names[v] || 'none', elec: (v) => S.info.eeg.names[v] || 'none', band: (v) => S.res.eeg.bands[v]?.name || 'none', opt: parts, ev: (v) => `“${v}” events`, chan: (v) => (v < 0 ? 'the nearest clear channel' : S.info.neu.lfp.names[v]) };
// What the open recording has, for the connection rules
const data = () => ({ lab: !!S.info?.lab, spikes: !!S.res?.neu || !!S.info?.lab, lfp: !!S.info?.neu?.lfp, trials: S.res ? !!S.res.neu?.trials : !!S.info?.lab && !!S.info.neu.groups.length, fmri: !!S.res?.fmri, eeg: !!S.res?.eeg, both: !!S.res?.coupling, events: !!S.res?.ev, type: !!S.res?.neu?.trials && !!canvas?.has('tuning'), time: !!canvas?.has('stretch'), numbers: !!canvas?.has('chart', 'custom') }), plugsOf = (c) => inputs(c.q.id, data(), c.my.own);
// Settings that came along the cables, in words: a filter's range, or a stretch of time
const hzWords = (a, b) => `${+a.toFixed(3)} to ${+b.toFixed(3)} Hz`, spanWords = ([a, b]) => `${clock(a)} to ${clock(b)}`;
function through(my, kinds = ['fmri', 'eeg', 'time']) {
  const out = []; for (const k of kinds) {
    if (k === 'time') { if (my.stretch) out.push(spanWords(my.stretch)); continue; } const c = my.cuts(k); if (k === 'eeg' && c.mend) out.push(Q.words(c.mend)); if (!Object.keys(c).some((q) => q !== 'mend')) continue;
    out.push(k === 'fmri' ? `fMRI ${hzWords(c.lo, c.hi)}${c.gsr ? ', whole-brain average removed' : ''}` : `EEG ${hzWords(c.eeg_lo, c.eeg_hi)}${c.reref ? '' : ', no average reference'}`);
  } return out;
}
// What a module passes on: the one neuron, region, electrode or model it's about, or what a filter lets through
function carries({ my, item }, kind) { if (item.view.startsWith('from-') || !S.res) return KIND[kind].name;          // no results for a moment, while a recording opens or a simulation swaps in
  if (item.view === 'stretch') return my.whole ? 'the whole recording' : spanWords(my.part); if (item.view === 'clean') return through(my, ['eeg'])[0] || 'the EEG, with nothing changed yet'; if (isTool(item.view)) return through(my, [kind]).join(', '); if (M.isPart(item.view)) return M.gives(my); if (['feats', 'labels', 'learner'].includes(item.view)) return D.gives(my); return { spikes: () => NAME.unit(my.unit), fmri: () => NAME.region(my.region), eeg: () => `${NAME.elec(my.elec)} ${NAME.band(my.band).toLowerCase()}`, events: () => NAME.ev(my.ev), lfp: () => `the LFP on ${S.info.neu.lfp.names[L.chanOf(my)]}`, versus: () => { const { a, b } = C.sides(my); return `${C.WHAT[C.what(my)].t.toLowerCase()}, ${C.words(a)} against ${C.words(b)}`; }, model: () => `the model “${parts(my.opt)}”`, ...Object.fromEntries([1, 2, 3, 4].map((k) => [`res${k}`, () => (item.view === 'custom' ? O.codeOf(my).outs[k - 1]?.[0] || 'numbers' : 'its numbers')])), type: () => `“${U.kind(Math.max(0, S.res.neu.trials.labels.indexOf(my.pickedType)), S.res.neu.trials)}” trials` }[kind]?.() || ''; }
// The recordings, as modules: what each one gives, and whether anything came up while opening it
function sources() {
  const i = S.info, r = S.res; if (!i || !r) return []; const files = (re, tables) => { const all = S.opened?.names || [], mine = all.filter((n) => re.test(n)); return i.simulated ? 'Simulated sample' : (mine.length ? mine : all.filter((n) => tables.test(n))).join(', ') || all.join(', '); }, table = /\.(csv|tsv|txt|json)$/i, n = (k, one) => `${k.toLocaleString()} ${one}${k === 1 ? '' : 's'}`;
  if (i.lab) { const T = r.neu?.trials, lab = S.lab, some = lab.plan?.groups.some((g) => !g.record), rows = i.lab.empty ? ['Spikes, none yet'] : [`Spikes, ${n(i.neu.names.length, 'neuron')}`, ...(T ? [`Trials, ${n(T.labels.length, 'strength')}`] : [])]; return [{ id: 'from-neu', title: 'Recorder', file: 'Made by a simulation', rows: [...rows, ...Array(4 - rows.length).fill('')], note: lab.error || lab.notes[0] || i.notes[0] || (some ? 'Records only what’s plugged into it.' : 'Records every neuron, until you plug some in.'), more: null }]; }
  const T = r.neu?.trials, note = i.simulated ? 'Made up for trying things out. Not a real recording.' : i.notes.length ? `${n(i.notes.length, 'note')} from opening it. Show ${i.notes.length === 1 ? 'it' : 'them'}.` : 'No problems found while opening.', more = !i.simulated && i.notes.length ? () => shownNotes(i) : null;
  return [i.neu && { id: 'from-neu', title: 'Neuron recording', file: files(/\.nwb$/i, table), rows: [`Spikes, ${n(i.neu.names.length, 'neuron')}`, ...(T ? [`Trials, ${T.labels.length > 1 ? `${T.labels.length} kinds` : T.start.length}`] : []), ...(i.neu.lfp ? [`LFP, ${n(i.neu.lfp.names.length, 'channel')}`] : [])] }, i.fmri && { id: 'from-fmri', title: 'fMRI recording', file: files(/\.(nii|nii\.gz|gz)$/i, table), rows: [`fMRI signals, ${n(i.fmri.names.length, 'region')}`] }, i.eeg && { id: 'from-eeg', title: 'EEG recording', file: files(/\.(edf|bdf)$/i, table), rows: [`EEG signals, ${n(i.eeg.names.length, 'electrode')}`] }, r.ev && { id: 'from-events', title: 'Events', file: i.simulated ? 'Simulated sample' : i.events.tables.map((t) => (i.events.inside.includes(t) ? 'Inside the EEG file' : t)).join(', '), rows: [`Events, ${r.ev.labels.length > 1 ? `${r.ev.labels.length} kinds` : r.ev.start.length}`] }].filter(Boolean).map((q) => ({ ...q, note, more }));
}
const LABEL = { unit: 'Neuron', mate: 'Second neuron', region: 'Region', elec: 'Electrode', band: 'EEG rhythm', opt: 'Model', ev: 'Kind of event', chan: 'LFP channel' };
const EVERY = { unit: () => S.info.neu.names, mate: () => S.info.neu.names, region: () => S.info.fmri.names, elec: () => S.info.eeg.names, band: () => S.res.eeg.bands.map((b) => b.name), opt: () => PARTS.filter(([p]) => !p.group || W.canGroup()).map(([, t]) => t), ev: () => S.res.ev.labels, chan: () => S.info.neu.lfp.names.map((_, c) => L.chanName(c)) };
const linked = (c, k) => c.my.via(k)?.act.card, special = (c, k) => k in c.my.own || !!linked(c, k);   // not simply what the side panel says
const valueOf = (c, k) => (k === 'chan' ? L.chanOf(c.my) : c.my[k]);       // the usual channel depends on the neuron, so say which one it is
const detail = (c, all = true) => (S.info && S.res ? [...takes(c).filter((k) => ABOUT[c.q.id]?.includes(k) || special(c, k)).map((k) => NAME[k](valueOf(c, k))), ...(!all || isTool(c.q.id) ? [] : through(c.my, uses(c))), c.q.sub?.(c.my)].filter(Boolean).join(', ') : '');
// Which kinds of data a card really gets, for the filters it should mention
const uses = (c) => [...plugsOf(c).filter((p) => ['fmri', 'eeg'].includes(p.kind) && c.my.on(p.id)).map((p) => p.kind), 'time'];
const looking = (c) => (c.my.lacks.length ? [`Not connected: nothing is plugged into ${c.my.lacks.join(' or ')}`] : takes(c).map((k) => `${LABEL[k]}: ${NAME[k](valueOf(c, k))}${linked(c, k) ? ` (from ${linked(c, k).name})` : k in c.my.own ? ' (its own choice)' : ''}`).concat(isTool(c.q.id) ? [`Set to: ${c.q.id === 'stretch' ? carries(c, 'time') : c.q.id === 'clean' ? carries(c, 'eeg') : through(c.my, [FILTERS[c.q.id].kind]).join(', ')}`] : through(c.my, uses(c)).map((t) => `Used only: ${t}`)).concat(c.my.up('type') ? [`Trial type: ${carries(c.my.up('type').act.card, 'type')} (from ${c.my.up('type').act.card.name})`] : c.q.id === 'tuning' && c.my.own.cond ? [`Trial type chosen: ${carries(c, 'type')}`] : []).concat(windowed().includes(c) ? [`Links from the ${c.my.tune('window')} seconds around ${clock(S.t)}`] : [])).concat(plugsOf(c).filter((p) => !p.need && !c.my.on(p.id)).map((p) => `${p.name}: not plugged in`)).concat(c.my.tuned && Object.keys(c.my.tuned).length ? [`Changed settings: ${T_.words(c.q.id, c.my.own.tune).join(', ')}`] : []).concat(c.limits || []).join('; ');
// The drop-downs at the top of a card's ⋯ menu
function picks(c) {
  if (!S.res) return [];
  const { my, q } = c, only = (k, label, options) => ({ label, value: my[k], options, set: (v) => my.act.set({ [k]: v }) });
  const out = takes(c).map((k) => { const mine = k in my.own, from = linked(c, k), at = k === 'opt' ? PARTS.findIndex(([p]) => JSON.stringify(p) === JSON.stringify(my.opt)) : k === 'ev' ? S.res.ev.labels.indexOf(my.ev) : my[k];
    return { label: `${LABEL[k]} for this module`, value: from ? '@' : mine ? String(at) : '', note: from ? 'It comes along the cable. Choosing here takes the cable out.' : mine ? 'Its own choice. The side panel won’t change it.' : '', options: [...(from ? [['@', `Same as ${from.name}: ${NAME[k](my[k])}`]] : []), ['', `Same as the workbench: ${NAME[k](S[k])}`], ...EVERY[k]().map((n, i) => [String(i), n])], set: (v) => v !== '@' && my.act.set({ [k]: v === '' ? null : k === 'opt' ? { ...PARTS[+v][0] } : k === 'ev' ? S.res.ev.labels[+v] : +v }) }; });
  if (q.id === 'tuning' && S.res.neu.trials) { const T = S.res.neu.trials; out.push({ label: 'Trial type to send', value: my.own.cond ?? '', note: 'Send it along a cable to Response to trials, or to a model view.', options: [['', 'The one this neuron prefers'], ...T.labels.map((l, i) => [l, U.kind(i, T)])], set: (v) => my.act.set({ cond: v || null }) }); }
  const r = ['follows', 'phases'].includes(q.id) && L.rhythms(my); if (r) out.push({ label: 'Rhythm', ...r, note: 'Clicking a rhythm in “Rhythms it follows” does the same. Click it again to let go.', set: (v) => my.act.set({ hz: +v }) });
  if (q.id === 'links') out.push(only('sort', 'Order around the circle', U.sorts(my).map((k) => [k, U.SORTS[k]])));
  if (S.res.fmri && ['strongest', 'brain'].includes(q.id)) out.push(only('conn', 'Links from', [['whole', 'The whole scan'], ['now', 'A short window around the time below']]));
  if (!S.res.fmri && q.id === 'brain') out.push(only('scalp', 'Color shows', [['now', 'Now'], ['mean', 'Average']]));
  return out;
}
const LEARNING = [{ view: 'feats', as: 'f' }, { view: 'labels', as: 'l' }, { view: 'learner', as: 'm' }, { view: 'decode', from: { feat: 'f', label: 'l', learner: 'm' } }];
const STARTS = {
  lab: STARTERS,
  neu: [['First look', ['raster', 'cells']], ['One neuron up close', ['response', 'tuning', 'gaps', 'shape']], ['Who talks to whom', ['links', 'pair']], ['Model it', ['score', 'twin', 'both']], ['Spikes and brain waves', ['lfpraw', 'around', 'follows', 'phases']], ['Read it out', LEARNING]],
  scan: [['First look', ['brain', 'strongest', 'signal', 'spectro']], ['Networks', ['matrix', 'ring']], ['EEG rhythms', ['scalp', 'psd', 'spectro']], ['What events do', ['happened', 'erp', 'erpmap', 'active', 'evshape']], ['Clean the EEG', ['clean', 'traces']], ['Read it out', LEARNING]],
};
const unitName = (my) => S.info.neu?.names[my.unit] || '';
function sortPick(my) { const s = el('select', { ariaLabel: 'Order neurons' }); s.onchange = () => my.act.set({ sort: s.value }); const b = el('div', { className: 'bar-in' }, s); b.sync = () => { const all = U.sorts(my); if (s.options.length !== all.length) s.replaceChildren(...all.map((k) => new Option(U.SORTS[k], k))); s.value = all.includes(my.sort) ? my.sort : all[0]; }; return b; }
function rasterBar(my) { const b = sortPick(my), g = seg('Time span', [['10', '10 s'], ['60', '1 min'], ['all', 'All']], () => my.span, (k) => my.act.set({ span: k === 'all' ? k : +k })), sync = b.sync; b.prepend(g); b.sync = () => { g.sync(); sync(); }; return b; }
function responseBar(my) { const g = seg('Conditions', [['best', 'Preferred'], ['all', 'All']], () => my.respShow, (k) => my.act.set({ respShow: k })), y = g.sync; g.sync = () => { y(); g.hidden = (my.res.neu?.trials || S.res.neu.trials).labels.length < 2; }; return g; }
const swatch = (c, t) => `<span><i class="key" style="background:${c}"></i>${esc(t)}</span>`;
function condLegend(my) { const T = my.res.neu.trials; return T.labels.length < 2 || T.labels.length > 12 ? '' : el('span', { className: 'nets', innerHTML: (U.kind(0, T) === T.labels[0] ? '' : `<span>${esc(T.title)}:</span>`) + T.labels.map((l, i) => swatch(U.condColor(i, T), l)).join('') }); }
function responseFoot(my, p) { const T = my.res.neu.trials; if (T.labels.length < 2) return 'Band: 95% interval'; if (my.respShow === 'all') return condLegend(my); const b = p.best(); return el('span', { className: 'nets', innerHTML: swatch('var(--trial-line)', `${U.kind(b, T)}, with 95% interval`) + swatch('var(--plot-axis)', 'average of the others') }); }
function tuningFoot(my) {
  const t = my.res.neu.tuning, T = my.res.neu.trials, u = my.unit, yes = t.q[u] < 0.05;
  return `${unitName(my)}: ${yes ? `prefers ${U.kind(t.best[u], T)}` : 'no clear preference'}, adjusted p ${P.pval(t.q[u])}. Selectivity ${num(t.select[u])} (chance gives up to ${num(t.chance[u])}).`;
}
function gapsFoot(my) { const g = result(my, `neu|${my.unit}${my.mark}`), x = 'refractory' in my.tuned ? (g ? g.short.value * 100 : NaN) : my.res.neu.short[my.unit] * 100; if (Number.isNaN(x)) return ''; return `${unitName(my)}: ${x.toFixed(2)}% of gaps are under ${my.tune('refractory')} ms. ${x > my.tune('limit') ? 'That’s high for one neuron, so two may be mixed together.' : 'That fits a single neuron.'}`; }
function pairFoot(my, p) {
  if (my.mate < 0 || my.mate === my.unit) return ''; const d = p.data(), n = S.info.neu.names, a = esc(n[my.unit]), b = esc(n[my.mate]), lag = +(Math.abs(d.peak) * d.ms).toFixed(1), same = U.twin(my.unit, my.mate);
  if (same) return `${Math.round(same * 100)}% of the quieter one’s spikes match the other’s to within half a millisecond.`;
  return d.p < 0.05 ? `${b} fires ${d.more ? 'more' : 'less'} often ${lag ? `${lag} ms ${d.peak > 0 ? 'after' : 'before'}` : 'at the same moment as'} ${a} than chance explains (p ${P.pval(d.p)}).` : `Nothing here that chance can’t explain (p = ${P.pval(d.p)}).`;
}
function linksFoot(my) { const d = U.linkData(my), n = d.found.length; return el('span', { className: 'nets', innerHTML: `${n ? '' : 'No links found. '}${swatch('var(--neu)', 'more spikes')}${swatch('var(--fmri)', 'fewer spikes')}<span>${n} of ${d.tested.toLocaleString()} pairs pass, with about 5% of those expected to be false.${d.units < S.info.neu.names.length ? ` Only the ${d.units} busiest neurons were checked.` : ''}${d.twins ? ` ${d.twins === 1 ? 'One pair' : `${d.twins} pairs`} firing at the very same moment ${d.twins === 1 ? 'was' : 'were'} left out: one neuron listed twice, or shared noise.` : ''}${d.used ? ` There are so many spikes that only the first ${num(d.used[0] / 60, 0)} of ${num(d.used[1] / 60, 0)} minutes were used. Plug in a Time stretch to choose another part.` : ''}</span>` }); }
function pathFoot(my) { const q = result(my, 'path'); if (!q) return ''; const e = q.explained.map((v) => Math.round(v * 100)), a = q.agree && Math.min(...q.agree); return `Shows ${e.reduce((x, y) => x + y, 0)}% of the pattern. ${a === null ? '' : a > 0.7 ? `Two halves of the trials agree (r = ${num(a)} or better).` : `Two halves of the trials disagree (r as low as ${num(a)}), so don’t trust the shape.`}`; }

function cellsPanel({ my }, body, head) {
  const pick = sortPick(my), box = el('div', { className: 'cells' }), tb = el('tbody'); head.append(pick); let built = '';
  body.append(box);
  return { full() {
    pick.sync(); const n = S.info.neu, r = my.res.neu, t = r.tuning?.p && my.on('trials') ? r.tuning : null, T = r.trials, key = `${r.v},${my.sort},${!!t},${theme.id}`, area = new Set(n.area).size > 1;
    if (built !== key) {
      built = key; tb.innerHTML = U.order(my).map((u) => `<tr data-u="${u}"><th scope="row"><button type="button">${esc(n.names[u])}</button></th>${area ? `<td>${esc(n.area[u])}</td>` : ''}<td class="n" title="95% interval ${num(r.rate_lo[u], 1)} to ${num(r.rate_hi[u], 1)}">${num(r.rate[u], 1)} <small>±${num((r.rate_hi[u] - r.rate_lo[u]) / 2, 1)}</small></td><td class="n${r.short[u] > 0.005 ? ' warn' : ''}">${r.short[u] === null ? '–' : `${(r.short[u] * 100).toFixed(1)}%`}</td>${t ? `<td>${t.q[u] < 0.05 ? `<i class="key" style="background:${U.condColor(t.best[u], T)}"></i>${esc(T.labels[t.best[u]])}` : '<span class="dim">–</span>'}</td>` : ''}</tr>`).join('');
      box.replaceChildren(el('table', {}, el('thead', { innerHTML: `<tr><th scope="col">Neuron</th>${area ? '<th scope="col">Area</th>' : ''}<th scope="col" class="n">Rate</th><th scope="col" class="n">Short gaps</th>${t ? '<th scope="col">Prefers</th>' : ''}</tr>` }), tb));
      tb.onclick = (e) => { const q = e.target.closest('tr'); if (q) my.act.unit(+q.dataset.u); };
    }
    tb.querySelectorAll('tr').forEach((q) => { const me = +q.dataset.u === my.unit; q.classList.toggle('on', me); q.querySelector('button').setAttribute('aria-pressed', me); });
  } };
}
function scorePanel({ my }, body) { const box = el('div', { className: 'score' }); body.append(box); return { full() { box.innerHTML = W.scoreHtml(my); } }; }
const elecName = (my) => (my.elec >= 0 && S.info.eeg ? S.info.eeg.names[my.elec] : '');

function legend(kind, a, b, label) { return el('span', { className: 'lg', innerHTML: `<span>${a}</span><i style="background:linear-gradient(90deg,${ramp(kind)})"></i><span>${b}</span> <span>${label}</span>` }); }
function netLegend(my) { const f = my.res.fmri; return el('span', { className: 'nets', innerHTML: f.nets.map((n, i) => `<span><i class="key" style="background:${netCss(i, f.nets)}"></i>${esc(n)}</span>`).join('') }); }
function signalFoot(my) { return el('span', { className: 'keys', innerHTML: `<i class="key" style="background:var(--fmri)"></i>fMRI, ${esc(S.info.fmri.names[my.region] || '')}` + (my.both ? ` <i class="key" style="background:var(--eeg)"></i>expected from ${esc(elecName(my))} ${S.res.eeg.bands[my.band].name.toLowerCase()} power` : '') + ', in SD' }); }
function seg(label, items, get, set) {
  const g = el('div', { className: 'seg', role: 'group', ariaLabel: label });
  for (const [k, t] of items) { const b = el('button', { type: 'button', textContent: t }); b.onclick = () => set(k); b.dataset.k = k; g.append(b); }
  g.sync = () => [...g.children].forEach((b) => b.setAttribute('aria-pressed', b.dataset.k === String(get())));
  return g;
}
function matrixBar(my) { return seg('Time span', [['whole', 'Whole scan'], ['now', 'Around now']], () => my.conn, (k) => my.act.set({ conn: k })); }
function mapPick(my) { const s = el('select', { ariaLabel: 'Color by' }); for (const [k, m] of Object.entries(MAPS)) if (S.res.fmri && (k !== 'eeg' || S.res.coupling) && (k !== 'act' || S.res.glm)) s.append(new Option(m[0], k)); s.onchange = () => my.act.set({ map: s.value }); s.sync = () => { s.value = my.map; }; return s; }
function slicesBar(my) { const s = mapPick(my), b = el('div', { className: 'bar-in' }, s); b.sync = s.sync; return b; }
function matrixFoot(my) {
  const out = el('div', { className: 'mfoot' }, legend('div', `−${P.rmax(my)}`, P.rmax(my), 'correlation'));
  if (my.conn === 'whole' && my.res.fmri.neff) { const c = el('label', { className: 'tick', title: 'Blank out links whose 95% interval includes zero' }), i = el('input', { type: 'checkbox', checked: my.clear }); i.onchange = () => my.act.set({ clear: i.checked }); c.append(i, ' Hide uncertain links'); out.append(c); }
  return out;
}
function scalpBar(my) { return seg('Scalp map shows', [['now', 'Now'], ['mean', 'Average'], ...(S.res.coupling ? [['fmri', 'Link to region']] : [])], () => my.scalp, (k) => my.act.set({ scalp: k })); }
function scalpFoot(my) { const V = P.scalpValues(my), b = my.res.eeg.bands[my.band].name; return my.scalp === 'fmri' && my.both ? legend('div', '−0.8', '0.8', 'correlation with fMRI') : my.scalp === 'now' ? legend('div', '−2.5', '2.5', `${b.toLowerCase()} power, SD`) : legend('amt', '0', V.max.toFixed(0), `µV, ${b.toLowerCase()}`); }

// --------------------------------------------------------------- comparing
function comparePanel(card, body, head) {
  const { my } = card, pick = el('select', { ariaLabel: 'What to compare' }), how = el('div', { className: 'seg', role: 'group', ariaLabel: 'Show' }), ab = el('div', { className: 'ab' }), wrap = el('div', { className: 'canvas-wrap' }), foot = el('div', { className: 'foot' }), warn = el('p', { className: 'side-note ab-warn' }), box = el('div', { className: 'links' }); let c = null, brain = null, kind = '', p = null;
  head.append(el('div', { className: 'bar-in' }, pick)); body.append(ab, wrap, box, foot, warn); pick.onchange = () => my.act.set({ what: pick.value, a: null, b: null, ...(!['dots', 'lines'].includes(C.WHAT[pick.value].draw) && my.show === 'both' && { show: null }) });
  const pickers = ['a', 'b'].map((k) => { const s = el('select', { ariaLabel: `What ${k.toUpperCase()} is` }), key = el('i', { className: 'key' }), l = el('label', {}, key, el('b', { textContent: k.toUpperCase() }), s); s.onchange = () => my.act.set({ [k]: JSON.parse(s.value) }); ab.append(l); return { k, s, key }; }); ab.append(how);
  const lose = () => { size.disconnect(); if (brain) c.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext(); c?.remove(); c = brain = p = null; }, size = new ResizeObserver(() => paint()), at = (e) => { const r = c.getBoundingClientRect(), k = c.clientWidth / r.width || 1; return [(e.clientX - r.left) * k, (e.clientY - r.top) * k, c.clientWidth, c.clientHeight]; };
  // A drawing surface of the right sort: flat, or 3D for the brain
  function surface(k) {
    if (k === kind) return; lose(); kind = k; wrap.hidden = k === 'list'; box.hidden = k !== 'list'; if (k === 'list') return; c = el('canvas', { className: 'fill' }); c.setAttribute('role', 'img'); wrap.append(c); size.observe(wrap);
    if (k === 'brain') { c.tabIndex = 0; try { brain = new Brain3D(c, { onPick: (i) => i >= 0 && my.act.region(i), onTurn: () => my.act.keep({ cam: [brain.yaw, brain.pitch, brain.zoom] }), onHover: (i, e) => { if (i < 0 || !C.got(my)) return tip(null); tip(`${esc(S.info.fmri.names[i])}<br>${C.onBrain(my).says(i)}`, e); } }); brain.setRegions(S.info.fmri.xyz); if (my.cam) [brain.yaw, brain.pitch, brain.zoom] = my.cam; } catch (e) { console.error(e); wrap.append(el('p', { className: 'none', textContent: '3D graphics are turned off in this browser.' })); brain = null; } return; }
    p = Object.create(C.drawings[k]); p.my = my; c.onpointermove = (e) => { const q = C.got(my); tip(q && !my.hold ? p.hover(...at(e), q) : null, e); }; c.onpointerleave = () => tip(null); c.onclick = (e) => { const q = C.got(my); if (q && !my.hold && !e.shiftKey) p.click?.(...at(e), q); };
  }
  function paint() {
    const q = C.got(my), id = C.what(my); if (!q || my.hold || q.failed) return; if (kind === 'list') { const r = C.linksOf(my, q); box.innerHTML = `<p>${esc(S.info.fmri.names[my.region] || 'Choose a region')}</p>${r.html}`; if (r.names) { [...box.querySelectorAll('li button')].forEach((b, i) => { b.textContent = r.names[i]; b.onclick = () => my.act.region(S.info.fmri.names.indexOf(r.names[i])); }); } else box.querySelectorAll('li button').forEach((b) => { b.onclick = () => my.act.region(+b.closest('li').dataset.i); }); return; }
    if (kind === 'brain') { if (!brain || brain.failed) return; const v = C.onBrain(my).values, out = new Uint8Array(v.length * 4); v.forEach((x, i) => out.set([...rgb('div', x), 255], i * 4)); brain.sel = my.region; brain.mode = 'surface'; brain.setColors(out); brain.setMarks([], []); brain.sharp = card.sharp; brain.draw(); return; }
    const d = (devicePixelRatio || 1) * card.sharp, W = c.clientWidth, H = c.clientHeight; if (!W || !H) return; if (c.width !== Math.round(W * d) || c.height !== Math.round(H * d)) { c.width = Math.round(W * d); c.height = Math.round(H * d); } const g = c.getContext('2d'); g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, W, H); P.styled(my, () => p.draw(g, W, H, q)); c.setAttribute('aria-label', `${C.WHAT[id].t}, ${C.show(my)}`);
  }
  function legendFor(q) {
    const id = C.what(my), W = C.WHAT[id], how2 = C.show(my), unit = C.unitOf(my, q), [ca, cb] = C.tones(my); if (['dots', 'lines'].includes(W.draw)) return html(how2 === 'diff' ? swatch(`var(--${W.tone})`, `B minus A${W.draw === 'dots' || W.draw === 'lines' ? ', with 95% interval' : ''}`) : (how2 !== 'b' ? swatch(ca, `A, ${C.words(C.sides(my).a)}`) : '') + (how2 !== 'a' ? swatch(cb, `B, ${C.words(C.sides(my).b)}`) : ''));
    if (W.draw === 'head') { const V = C.drawings.head.values.call({ my }), n = P.num; return how2 === 'diff' ? legend('div', `−${V.max}`, String(V.max), 'dB, B minus A') : legend('amt', n(V.lo, 0), n(V.hi, 0), 'dB'); } if (W.draw === 'list') return ''; const top = +(W.draw === 'brain' ? C.onBrain(my).top : C.reachOf(q, how2)).toFixed(2); return legend('div', `−${top}`, String(top), `${unit}${how2 === 'diff' ? ', B minus A' : ''}`);
  }
  // The controls stay in use while there's nothing to show, so a choice that can't be compared can be changed back
  function controls() {
    const id = C.what(my), all = C.can(); if (pick.options.length !== all.length) pick.replaceChildren(...all.map((k) => new Option(C.WHAT[k].t, k))); pick.value = id; const s = C.sides(my), sets = C.choicesFor(id), [ca, cb] = C.tones(my);
    for (const { k, s: sel, key } of pickers) { key.style.background = k === 'a' ? ca : cb; const on = s[k], v = JSON.stringify(on); sel.disabled = s.plugged[k]; sel.title = s.plugged[k] ? 'It comes along the cable' : ''; const known = !s.plugged[k] && sets.some(([, l]) => l.some(([, o]) => JSON.stringify(o) === v)); sel.replaceChildren(...(known || !on ? [] : [new Option(C.words(on).replace(/[“”]/g, ''), v)]), ...sets.map(([t, l]) => { const o = el('optgroup', { label: C.KINDS[t] }); o.append(...l.map(([n, x]) => new Option(n, JSON.stringify(x)))); return o; })); sel.value = v ?? ''; }
    const list = C.shows(my), now = C.show(my); if ([...how.children].map((b) => b.dataset.k).join() !== list.join()) how.replaceChildren(...list.map((k) => { const b = el('button', { type: 'button', textContent: { a: 'A', b: 'B', both: 'Both', diff: 'Difference' }[k], onclick: () => my.act.set({ show: k }) }); b.dataset.k = k; return b; })); [...how.children].forEach((b) => b.setAttribute('aria-pressed', b.dataset.k === now));
  }
  return { always: controls, full() { const q = C.got(my); surface(C.WHAT[C.what(my)].draw); if (!q || q.failed) { foot.replaceChildren(); warn.textContent = ''; const g = !brain && c?.getContext('2d'); g?.clearRect(0, 0, c.width, c.height); box.replaceChildren(); return; } foot.replaceChildren(legendFor(q)); warn.textContent = q.warn.join(' '); warn.hidden = !q.warn.length; paint(); }, draw: paint, png: () => { if (kind === 'list') throw new Error('This list has no picture. Export its numbers instead.'); if (brain) brain._render(); return c; }, gone: lose };
}
function changedPanel({ my }, body) { const box = el('div', { className: 'links active' }); body.append(box); return { full() { const c = C.from(my), q = c && C.got(c); if (!q) return void box.replaceChildren(); const top = box.scrollTop; box.innerHTML = C.changedHtml(my); box.scrollTop = top; C.listen(box, q, C.what(c), my); } }; }
function phaseFoot(my) { const q = L.got(my); if (!q || q.few) return ''; const k = L.at(my, q); return html(`<span>${P.num(q.f[k], 1)} Hz${my.hz > 0 ? '' : ', the rhythm it follows most'}</span>`); }
// ------------------------------------------------------------ after events
function kindsBar(my) { const g = seg('Kinds of event', [['one', 'Chosen'], ['all', 'All']], () => my.evShow, (k) => my.act.set({ evShow: k })), y = g.sync; g.sync = () => { y(); g.hidden = S.res.ev.labels.length < 2; }; return g; }
const kindsKey = (r) => r.labels.map((l, i) => swatch(U.condColor(i, { labels: r.labels, angle: null }), l)).join(''), usedNote = (my) => `<span class="wide">${esc(X.used(my))}</span>`, two = (...a) => { const f = document.createDocumentFragment(); f.append(...a); return f; };
function erpFoot(my) { return html((my.evShow === 'all' ? kindsKey(my.res.erp) : swatch('var(--eeg)', `${NAME.ev(my.ev)}, with 95% interval`)) + usedNote(my)); }
function erpmapFoot(my) { const m = X.erpmap.values.call({ my }).max; return two(legend('div', `−${m}`, String(m), 'µV'), html(usedNote(my))); }
function evpowerFoot(my) { const q = X.power(my), m = q?.change ? X.evpower.most(q) : 1; return two(legend('div', `−${m}`, String(m), 'dB from before the event'), html(usedNote(my))); }
function evshapeFoot(my) { const r = my.res.glm; return html(my.evShow === 'all' ? kindsKey(r) : `${swatch('var(--fmri)', `${NAME.ev(my.ev)}, with 95% interval`)}${swatch('var(--text-2)', 'standard response')}`); }
function momentBar(my) {
  const i = el('input', { type: 'range', step: 0.01, ariaLabel: 'Moment after the event' }), o = el('output'), b = el('div', { className: 'bar-in moment' }, i, o), say = (v) => { o.textContent = `${Math.round(v * 1000)} ms`; i.setAttribute('aria-valuetext', o.textContent); };
  i.oninput = () => { say(+i.value); my.act.moment(+i.value); }; b.sync = () => { const t = my.res.erp.times; i.min = Math.ceil(t[0] * 100) / 100; i.max = Math.floor(t[t.length - 1] * 100) / 100; if (document.activeElement !== i || +i.value !== my.moment) i.value = my.moment; say(my.moment); }; return b;
}
function activePanel({ my }, body) { const box = el('div', { className: 'links active' }); body.append(box); return { full() { const top = box.scrollTop; box.innerHTML = X.activeHtml(my); box.scrollTop = top; box.querySelectorAll('[data-j] button').forEach((b) => { b.onclick = () => my.act.region(+b.closest('li').dataset.j); }); } }; }

function brainPanel(card, body, head) {
  const { my } = card; let brain;
  const c = el('canvas', { tabIndex: 0, ariaLabel: '3D brain. Drag or use arrow keys to turn it. Click a region to select it.' }); c.setAttribute('role', 'img'); c.className = 'fill';
  const wrap = el('div', { className: 'canvas-wrap' }, c), foot = el('div', { className: 'foot' });
  const map = mapPick(my), paint = () => paintBrain(brain, my);
  const look = seg('Look', [['surface', 'Surface'], ['glass', 'Network']], () => my.look, (k) => my.act.set({ look: k }));
  const bar = el('div', { className: 'bar-in' }); if (S.res.fmri) bar.append(map, look); head.append(bar);
  const turn = el('div', { className: 'turn' });
  for (const [k, t] of [['angle', 'Angle'], ['left', 'Left'], ['right', 'Right'], ['top', 'Top'], ['front', 'Front'], ['back', 'Back']]) turn.append(el('button', { type: 'button', textContent: t, onclick: () => brain.view(k) }));
  turn.append(el('button', { type: 'button', textContent: '+', ariaLabel: 'Zoom in', onclick: () => brain.zoomBy(1.2) }), el('button', { type: 'button', textContent: '−', ariaLabel: 'Zoom out', onclick: () => brain.zoomBy(1 / 1.2) }));
  if (S.info.eeg && S.res.fmri) { const b = el('button', { type: 'button', textContent: 'Electrodes', ariaPressed: String(my.elecs) }); b.onclick = () => { my.act.set({ elecs: !my.elecs }); b.ariaPressed = String(my.elecs); }; turn.append(b); }
  body.append(wrap, turn, foot);
  const name = (i) => (i >= 5000 ? S.info.eeg.names[i - 5000] : S.info.fmri?.names[i]);
  try {
    brain = new Brain3D(c, {
      onPick: (i) => { if (i >= 5000) my.act.elec(i - 5000); else if (i >= 0) my.act.region(i); },
      onTurn: () => my.act.keep({ cam: [brain.yaw, brain.pitch, brain.zoom] }),
      onHover: (i, e) => { c.style.cursor = i >= 0 ? 'pointer' : 'grab'; if (i < 0) return tip(null); let s = esc(name(i)); if (i < 5000 && my.map !== 'net') { const v = regionValues(my)[i]; s += `<br><b>${{ links: 'r = ' + num(i === my.region ? 1 : v * P.rmax(my)), now: num(v * 2.5, 1) + ' SD', eeg: 'r = ' + num(v * 0.8), strength: 'mean r = ' + num(v * 0.3), hubs: num(my.res.fmri.betweenness[i], 3), act: my.map === 'act' && actSays(my, i) }[my.map]}</b>`; } else if (i < 5000) s += `<br>${esc(my.res.fmri.nets[my.res.fmri.net[i]])}`; tip(s, e); },
    });
  } catch (e) { console.error(e); brain = { failed: true, draw() {}, view() {} }; }
  if (brain.failed) wrap.append(el('p', { className: 'none', textContent: '3D graphics are turned off in this browser. The other views still work.' }));
  else { brain.setRegions(S.info.fmri ? S.info.fmri.xyz : null); if (my.cam) [brain.yaw, brain.pitch, brain.zoom] = my.cam; }
  return { full() { map.sync(); look.sync(); paint(); foot.replaceChildren(S.res.fmri ? (my.map === 'net' ? netLegend(my) : legend(MAPS[my.map][1], '', '', MAPS[my.map][2](my))) : scalpFoot(my)); if (my.map === 'eeg' && my.both) foot.append(` · ${elecName(my)}, ${S.res.eeg.bands[my.band].name.toLowerCase()}`); foot.append(el('span', { className: 'right', textContent: 'schematic surface' })); }, draw() { brain.sharp = card.sharp; brain.draw(); }, time() { if (my.map === 'now' || !S.res.fmri) paint(); }, png: () => { brain._render(); return c; }, gone: () => { c.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext(); } };
}

function linksPanel({ my }, body) {
  const box = el('div', { className: 'links' }); body.append(box);
  return {
    full() {
      const f = my.res.fmri, n = f.net.length, i = my.region, fc = P.currentFC(my), N = S.info.fmri.names; if (i < 0) return;
      const all = [...Array(n).keys()].filter((j) => j !== i).sort((a, b) => fc[i * n + b] - fc[i * n + a]), top = Math.min(6, Math.ceil((n - 1) / 2)), pick = [...all.slice(0, top), ...all.slice(-Math.min(3, n - 1 - top))];
      const X = (r) => 50 + r * 50;
      const row = (label, r, q, extra, j) => { const a = q ? `<i class="ci" style="left:${X(q[0])}%;width:${X(q[1]) - X(q[0])}%"></i>` : ''; return `<li${j >= 0 ? ` data-j="${j}"` : ''}>${j >= 0 ? `<button type="button">${esc(label)}</button>` : `<span>${esc(label)}</span>`}<b>${num(r)}</b><div class="range"><i class="zero"></i>${a}<i class="dot" style="left:${X(r)}%;background:rgb(${rgb('div', r / P.rmax(my))})"></i></div>${extra || ''}</li>`; };
      const est = (r, a, b) => H.linkRange(r, a, b, my);
      let h = `<p><i class="key" style="background:${netCss(f.net[i], f.nets)}"></i>${esc(f.nets[f.net[i]])}${f.detected && f.nets[f.net[i]] !== 'Ungrouped' ? ' (found in this scan)' : ''}</p><ul>${pick.slice(0, top).map((j) => row(N[j], fc[i * n + j], est(fc[i * n + j], i, j), '', j)).join('')}</ul><h3>Most opposed</h3><ul>${pick.slice(top).reverse().map((j) => row(N[j], fc[i * n + j], est(fc[i * n + j], i, j), '', j)).join('')}</ul>`;
      const c = my.both;
      if (c) {
        const gone = my.res.eeg.bands[my.band].left < 0.5, [nb, nc] = c.r.shape; let best = [0, 0, 0]; for (let b = 0; b < nb; b++) for (let e = 0; e < nc; e++) { const r = c.r[(b * nc + e) * n + i]; if (Math.abs(r) > Math.abs(best[0])) best = [r, b, e]; }
        const now = c.r[(my.band * nc + my.elec) * n + i], q = c.q[(my.band * nc + my.elec) * n + i], q2 = c.q[(best[1] * nc + best[2]) * n + i];
        h += `<h3>fMRI and EEG</h3><ul>${row(`${elecName(my)} ${S.res.eeg.bands[my.band].name.toLowerCase()}`, now, P.ci(now, c.neff[(my.band * nc + my.elec) * n + i]), `<small>${gone ? 'outside the EEG filter' : `adjusted p ${P.pval(q)}`}</small>`, -1)}${row(`Strongest: ${S.info.eeg.names[best[2]]} ${S.res.eeg.bands[best[1]].name.toLowerCase()}`, best[0], null, `<small>adjusted p ${P.pval(q2)}</small>`, -1)}</ul>`;
      } else if (S.info.eeg && (!S.res.coupling || my.res.coupling_error)) h += `<h3>fMRI and EEG</h3><p class="side-note">${esc(my.res.coupling_error || S.res.coupling_error || 'To compare them, both must be recorded at the same time. Say so when you open the files.')}</p>`;
      h += `<p class="side-note">${f.neff ? my.win ? 'Bars show 95% intervals, −1 to 1. They are wide because this window is short.' : 'Bars show 95% intervals, −1 to 1. They are approximate.' : 'Partial correlation has no simple interval, so none is shown.'}</p>`;
      box.innerHTML = h;
      box.querySelectorAll('[data-j] button').forEach((b) => { b.onclick = () => my.act.region(+b.closest('li').dataset.j); });
    },
  };
}

function make(card, body, head, sub) {
  const { q, my } = card, limits = el('p', { className: 'limits', hidden: true }), note = el('p', { className: 'noted', hidden: true }), tuned = el('p', { className: 'tuned', hidden: true }); let v;
  // What the module's own look leaves out of the picture, such as values above the top of the axis. It's always said.
  card.limits = []; const tell = (list) => { if (list.join() === card.limits.join()) return; card.limits = list; limits.textContent = list.join(' '); limits.hidden = !list.length; };
  if (q.custom) v = q.custom(card, body, head);
  else {
    const p = card.p = Object.create(q.p), c = el('canvas', { className: 'fill' }), wrap = el('div', { className: 'canvas-wrap' }, c), foot = el('div', { className: 'foot' }); p.my = my;
    c.setAttribute('role', 'img'); c.setAttribute('aria-label', `${card.name}. ${q.ask}`); body.append(wrap); if (q.foot) body.append(foot);
    const bar = q.bar?.(my); if (bar) head.append(bar);
    const draw = () => { const d = p.px = (devicePixelRatio || 1) * card.sharp, W = c.clientWidth, H = c.clientHeight; if (!W || !H || !S.res || my.hold) return; if (c.width !== Math.round(W * d) || c.height !== Math.round(H * d)) { c.width = Math.round(W * d); c.height = Math.round(H * d); } const g = c.getContext('2d'); g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, W, H); tell(P.styled(my, () => p.draw(g, W, H))); };
    // The canvas may be zoomed, so the pointer is turned back into the drawing's own pixels
    const at = (e) => { const r = c.getBoundingClientRect(), k = c.clientWidth / r.width || 1; return [(e.clientX - r.left) * k, (e.clientY - r.top) * k, c.clientWidth, c.clientHeight]; }, scrub = p.scrub || ['signal', 'spectro'].includes(q.id);
    let down = null; if (p.drag) c.style.cursor = 'grab';
    c.onpointermove = (e) => {
      if (!S.res || idle()) return; if (!down) return tip(p.hover?.(...at(e)), e); if (scrub) return p.click(...at(e)); if (!p.drag) return;
      const k = c.clientWidth / c.getBoundingClientRect().width || 1, dx = (e.clientX - down.x) * k, dy = (e.clientY - down.y) * k; if (!down.on && Math.hypot(dx, dy) < 4) return; down.on = true; tip(null); p.drag(dx, dy, c.clientWidth, c.clientHeight); down.x = e.clientX; down.y = e.clientY;
    };
    c.onpointerleave = () => tip(null); c.onpointerdown = (e) => { if (e.button || e.shiftKey || idle()) return; down = { x: e.clientX, y: e.clientY }; c.setPointerCapture(e.pointerId); if (!p.drag) p.click?.(...at(e)); };
    c.onpointerup = (e) => { if (down && !down.on && p.drag) p.click?.(...at(e)); down = null; }; c.onpointercancel = () => { down = null; };
    const size = new ResizeObserver(draw); size.observe(wrap);
    v = { full() { if (!q.ok()) return; bar?.sync(); if (q.foot) foot.replaceChildren(q.foot(my, p)); draw(); }, draw, time: q.id === 'slices' ? () => { if (my.map === 'now') draw(); } : q.id === 'scalp' ? () => { if (my.scalp === 'now') draw(); } : q.id === 'matrix' || !q.clock ? undefined : draw, png: () => c, svg: () => { const W = c.clientWidth, H = c.clientHeight, g = svgContext(W, H, c.getContext('2d')); p.px = 2; P.styled(my, () => p.draw(g, W, H)); return g; }, gone: () => size.disconnect() };
  }
  // With nothing plugged into an input it needs, or results that aren't ready, a card says so. It never shows an old answer
  const none = el('div', { className: 'unplugged', hidden: true }, el('p')), idle = () => !!my.hold; body.append(limits, tuned, note, none); const { full, draw, time, png } = v, own = (fn) => { P.drawn.box = null; const list = P.styled(my, fn); if (P.drawn.box) card.plot = P.drawn.box; if (q.custom) tell(list); };
  // The module's own colors, for its words and legends. Its ports and cables keep the color of their data
  function dress() { const s = my.style || {}; for (const [k, name] of Object.entries(INK)) if (s.colors?.[k]) body.style.setProperty(name, s.colors[k]); else body.style.removeProperty(name); note.textContent = s.note || ''; note.hidden = !s.note; card.sec.classList.toggle('no-legend', s.legend === false); card.sec.classList.toggle('mark-only', s.sure === 'mark'); const w = T_.words(q.id, my.own.tune); tuned.hidden = !w.length; tuned.replaceChildren(...(w.length ? [`Changed: ${w.join('; ')}. `, el('button', { type: 'button', textContent: 'Reset', title: 'Back to the usual settings', onclick: () => canvas.choose(card.id, { tune: null }) })] : [])); }
  v.full = () => { if (!S.res) return; v.always?.(); const why = isTool(q.id) ? null : my.hold; none.hidden = !why; card.sec.classList.toggle('idle', !!why); if (why) none.firstChild.textContent = why.text; dress(); if (!why) own(full); else tell([]); sub.textContent = why?.level === 'off' ? '' : detail(card, false); if (panelKind() === 'explain' && whyPanel.at === card.id) requestAnimationFrame(syncPanel); };
  if (draw) v.draw = () => { if (!idle()) own(draw); }; if (time) v.time = () => { if (!idle()) own(time); }; if (png) v.png = () => { if (idle()) throw new Error('There’s no picture yet. The module says why.'); return png(); }; return v;
}

const actSays = (my, i) => { const r = my.res.glm, k = X.which(my, r) * S.info.fmri.names.length + i; return `${num(r.effect[k])}${r.unit === '%' ? '%' : ' SD'}, adjusted p ${P.pval(r.q[k])}`; };
// Which parts of the analysis a card rests on
function partsOf(c) { if (c.q.kind === LEARN) { const f = D.from(c.my), at = c.q.id; if (at === 'learner') return []; if (at === 'labels') return [S.info.neu ? 'neu' : 'ev']; return f ? [...new Set([D.partOfTable(f), ...(D.whatOf(f) === 'rates' ? [] : ['ev'])])] : at === 'groups' && S.info.neu ? ['neu'] : []; } const on = new Set(plugsOf(c).filter((p) => c.my.on(p.id)).map((p) => p.kind)), out = []; if (c.q.kind === VS) { const k = C.from(c.my), q = k && C.ask(k); return q ? [q.part] : []; } if (c.q.kind === EV) return !on.has('events') ? [] : c.q.id === 'happened' ? ['ev'] : [c.q.of === E ? 'erp' : 'glm']; if (c.my.map === 'act' && on.has('events') && ['brain', 'slices'].includes(c.q.id)) out.push('glm'); if (on.has('spikes')) out.push('neu'); if (on.has('fmri')) out.push('fmri'); if (on.has('eeg')) out.push('eeg'); if (on.has('fmri') && on.has('eeg') && S.res?.coupling) out.push('coupling'); return out; }
// Why a card has nothing to show, or null when it's ready: { level, text }
function holdOf(c) {
  const { my, q, item } = c; if (!S.res || q.id === 'stretch') return null; if (S.info.lab) { if (q.kind === LAB && my.lacks.length) return { level: 'off', text: `Nothing is plugged into ${my.lacks.join(' or ')}. Drag a cable from a Neuron or a Group to the dashed port on the left, or press it to choose.` }; const why = M.hold(my); if (why || q.kind === LAB) return why; const no = q.lack(); if (no) return { level: 'rough', text: `${no} Add an Input that gives steps of several strengths, with at least 5 steps.` }; } if (q.id === 'clean') { const f = my.recs.eeg.found.get(Q.looksKey(my))?.failed; return f ? { level: 'rough', text: f } : null; }
  if (q.id === 'changed') { const k = C.from(my); if (!k) return { level: 'off', text: 'Nothing is plugged into Comparison. Drag a cable from the right side of a Compare module to the dashed port on the left.' }; if (k.hold) return { level: k.hold.level, text: k.hold.level === 'wait' ? 'Working it out…' : `Nothing to rank. ${k.hold.text}` }; return null; }
  if (q.id === 'compare') { const s = C.sides(my); if (my.lacks.length) return { level: 'off', text: `Nothing is plugged into ${my.lacks.join(' or ')}.` }; if (s.a && s.b && s.a[0] !== s.b[0]) return { level: 'rough', text: `A is ${C.words(s.a)} and B is ${C.words(s.b)}. They have to be the same sort of thing: two trial types, two kinds of event, or two stretches of time.` }; }
  if (q.kind === LEARN && ['decode', 'groups'].includes(q.id)) { const f = D.from(my); if (f?.hold) return { level: f.hold.level, text: f.hold.level === 'wait' ? 'Working it out…' : `Nothing to learn from. ${f.hold.text}` }; const no = !my.lacks.length && D.failed(my); if (no) return { level: 'rough', text: no }; }
  if (q.id === 'custom') return null; if (q.id === 'chart') { if (!my.lacks.length) { const u = my.up('num1'), h = u?.view !== 'custom' && u?.hold; if (h) return h.level === 'wait' ? h : { level: 'rough', text: `Nothing to draw. ${h.text}` }; if (!O.source(my)) return u?.view === 'custom' ? { level: 'rough', text: `${u.act.card.name} hasn’t given anything yet. Press Run on it.` } : { level: 'wait', text: 'Working it out…' }; return null; } return { level: 'off', text: 'Nothing is plugged in. Drag a cable from the numbers port on the right side of another module, or press the dashed port to choose.' }; }
  if (my.lacks.length) { const from = plugsOf(c).filter((p) => p.need && !my.on(p.id)).map((p) => item.from?.[p.id]).find((f) => f && f !== 'off'); return { level: 'off', text: from ? `Nothing reaches ${canvas.source(from)?.name || 'the module it’s plugged into'}, so nothing arrives here.` : `Nothing is plugged into ${my.lacks.join(' or ')}. Drag a cable to the dashed port on the left, or press it to choose.` }; }
  const recs = my.recs; for (const k of partsOf(c)) { const got = recs?.[k]; if (!S.runs.ready(got)) return { level: 'wait', text: 'Working it out…' }; if (got.error && k !== 'coupling') return { level: 'rough', text: got.error }; }
  const r = q.kind === EV || my.map === 'act' ? my.res[q.id === 'happened' ? 'ev' : q.of === E ? 'erp' : 'glm'] : null;
  if (r && (q.kind === EV || ['brain', 'slices'].includes(q.id)) && X.which(my, r) < 0) return { level: 'rough', text: `Too few “${my.ev}” events ${my.stretch ? 'in this stretch. Choose a longer one, or another kind.' : 'here. Choose another kind.'}` };
  if (r?.kept && r.kept[X.which(my, r)] < X.LEAST) return { level: 'rough', text: `Too few clean events. ${X.used(my)} Raise the limit for dropping trials under Events in the side panel, or clean the EEG first.` };
  for (const [k] of H.needs(q.id, my)) { const f = recs[partOf(k)]?.found.get(k)?.failed; if (f) return { level: 'rough', text: f }; }        // it was asked for, and Python said why not
  if (q.id === 'lfpraw') return null;
  if (!my.stretch || !recs.neu) return null; const T = my.res.neu.trials, few = (u) => (U.train(u, my).length < 20 ? { level: 'rough', text: `Only ${U.train(u, my).length} spikes from ${S.info.neu.names[u]} in this stretch, which is too few. Choose a longer one.` } : null);
  if (['response', 'tuning', 'path'].includes(q.id)) { if (!T) return { level: 'rough', text: 'Fewer than 5 trials fit inside this stretch. Choose a longer one.' }; if (q.id === 'tuning' && !my.res.neu.tuning.p) return { level: 'rough', text: 'Only one type of trial happens in this stretch, so there’s nothing to compare.' }; if (q.id === 'response' && my.cond && !T.labels.includes(my.cond)) return { level: 'rough', text: 'This stretch has too few trials of the type that’s plugged in.' }; }
  return (['response', 'tuning', 'gaps', 'rhythm', 'pair'].includes(q.id) && few(my.unit)) || (q.id === 'pair' && my.mate >= 0 && few(my.mate)) || null;
}

// ------------------------------------------------------------ data modules
// A filter: what it lets through goes out of its right side. Until it's changed, it's set like the side panel.
function filterPanel({ my, q }, body) {
  const f = FILTERS[q.id], fm = f.kind === 'fmri', [lo, hi, tick] = f.keys, box = el('div', { className: 'tool' }), said = el('p', { className: 'side-note' }), num2 = (label, k, step) => { const i = el('input', { type: 'number', step, min: 0 }); i.onchange = go; return [i, el('label', {}, label, i)]; };
  const [a, A] = num2('From (Hz)', lo, fm ? 0.005 : 0.5), [b, B] = num2('To (Hz)', hi, fm ? 0.01 : 1), c = el('input', { type: 'checkbox' }), same = el('button', { type: 'button', className: 'btn', textContent: 'Same as the side panel', onclick: () => my.act.set({ [lo]: null, [hi]: null, [tick]: null }) });
  function go() { if (!(+a.value >= 0 && +b.value > +a.value) || a.value === '' || (!fm && !(+a.value > 0))) { said.textContent = fm ? '“To” must be higher than “From”.' : '“To” must be higher than “From”, and “From” above zero.'; return; } said.textContent = ''; my.act.set({ [lo]: +a.value, [hi]: +b.value }); }
  c.onchange = () => my.act.set({ [tick]: c.checked }); box.append(el('div', { className: 'pair' }, A, B), el('label', { className: 'tick' }, c, fm ? ' Remove the whole-brain average' : ' Average reference'), said, same); body.append(box);
  return { full() { const v = my.cuts(f.kind); if (document.activeElement !== a) a.value = v[lo]; if (document.activeElement !== b) b.value = v[hi]; c.checked = v[tick]; same.hidden = !f.keys.some((k) => k in my.own); } };
}
// A stretch of time to use instead of the whole recording
function stretchPanel({ my }, body) {
  const box = el('div', { className: 'tool' }), bar = el('div', { className: 'track', ariaHidden: 'true' }, el('i')), out = [el('output'), el('output')], ends = ['From', 'To'].map((t, k) => { const i = el('input', { type: 'range', min: 0 }); i.oninput = () => show(tidy(k)); i.onchange = () => save(tidy(k)); return i; });
  // At least five seconds, and never past the end
  const tidy = (k) => { let [a, b] = ends.map((e) => +e.value); const end = S.duration; if (b >= Math.floor(end)) b = end; if (b - a < 5) { if (k) a = Math.max(0, b - 5); else b = Math.min(end, a + 5); if (b - a < 5) { a = Math.max(0, end - 5); b = end; } } return [a, b]; };
  const show = ([a, b]) => { ends[0].value = a; ends[1].value = b; [a, b].forEach((v, k) => { out[k].textContent = clock(v); ends[k].setAttribute('aria-valuetext', clock(v)); }); bar.firstChild.style.left = `${a / S.duration * 100}%`; bar.firstChild.style.width = `${(b - a) / S.duration * 100}%`; };
  const save = ([a, b]) => my.act.set({ part: a <= 0 && b >= S.duration - 0.05 ? null : [a, b] }), all = el('button', { type: 'button', className: 'btn', textContent: 'All of it', title: 'Use the whole recording', onclick: () => my.act.set({ part: null }) }), here = el('button', { type: 'button', className: 'btn', textContent: 'Around now', title: 'The 60 seconds around the time slider', onclick: () => { const L = Math.min(60, S.duration), a = Math.max(0, Math.min(S.duration - L, S.t - L / 2)); save([Math.round(a), Math.round(a) + L]); } });
  box.append(bar, ...ends.map((e, k) => el('label', {}, el('span', { textContent: k ? 'To' : 'From' }), e, out[k])), el('div', { className: 'pair' }, here, all)); body.append(box);
  return { full() { for (const e of ends) { e.max = Math.ceil(S.duration); e.step = S.duration > 60 ? 1 : 0.5; } show(my.part); all.disabled = my.whole; } };
}

// The left side shows only the controls that a card follows. A card with its own neuron doesn't need the one on the left.
const live = () => [...canvas.cards.values()].filter((c) => !S.res || !c.my.lacks.length);   // cards with everything they need plugged in
function changed(fresh) {
  const on = live(), uses = new Set(on.flatMap((c) => [...c.q.uses.filter((k) => ['group', 'fmri', 'eeg', 'evset', 'eegset', 'glmset'].includes(k)), ...takes(c).filter((k) => c.my.follows(k))])), set = (id, yes) => { $(id).hidden = !yes; }, i = S.info || {};
  if (has('brain') && i.eeg) uses.add('eeg');
  set('sel-region', i.fmri && uses.has('region')); set('set-fmri', i.fmri && uses.has('fmri')); set('sel-elec', i.eeg && uses.has('elec')); set('sel-band', i.eeg && uses.has('band')); set('set-eeg', i.eeg && uses.has('eeg')); set('sel-ev', S.res?.ev && (uses.has('ev') || uses.has('evset'))); set('set-ev', i.events && uses.has('evset')); set('ev-eeg', i.eeg && uses.has('eegset')); set('ev-fmri', i.events?.motion && uses.has('glmset'));
  set('sel-unit', i.neu && uses.has('unit') && on.some((c) => c.q.uses.includes('unit'))); set('sel-chan', i.neu?.lfp && uses.has('chan')); set('set-lab', i.lab && canvas.items.some((k) => M.isPart(k.view))); set('sel-mate', i.neu && uses.has('mate')); set('sel-group', i.neu && uses.has('group') && (i.neu.groups.length > 1 || i.neu.lines?.length)); set('sel-model', i.neu && uses.has('opt'));
  document.body.classList.toggle('plain', !$('side').querySelector(':scope > :is(section, details):not([hidden])')); showTab(); document.querySelector('.wb-time').hidden = !on.some(({ q }) => q.clock);
  const pairs = uses.has('mate'); if (pairs !== S.showMate) { S.showMate = pairs; if (S.res) canvas.of('raster').forEach((c) => c.v.full()); } if (S.res) pickMate(); if (S.res) wantRuns();
  canvas.cards.forEach(({ sec }) => { if (!sec.dataset.seen) { sec.dataset.seen = '1'; watch.observe(sec); } }); start(); gallery(); viewBar();
  if (!S.res) return; fresh.forEach((id) => canvas.cards.get(id)?.v.full()); sidebar(); want(); wantModel(); wantEeg(); wantLfp(); wantWindow(); wantLab(); wantOwn(); if (['look', 'tune', 'explain'].includes(panelKind())) syncPanel();
}
// The bottom bar: a button for each view opened for this recording, to take it off the canvas or bring it back
let known = [];
function viewBar() {
  const box = $('view-list'), at = document.activeElement?.dataset?.view; for (const c of canvas.cards.values()) if (!known.includes(c.q.id)) known.push(c.q.id);
  $('foot').hidden = !S.info || !known.length; box.replaceChildren(...known.map((id) => {
    const q = VIEWS.find((v) => v.id === id), n = canvas.of(id).length, b = el('button', { type: 'button', textContent: q.title, title: n > 1 ? `Take all ${n} off the canvas` : n ? `Take ${q.title} off the canvas` : `Put ${q.title} back on the canvas`, ariaPressed: String(!!n), onclick: () => (n ? canvas.remove(canvas.of(id).map((c) => c.id)) : canvas.add(id)) });
    if (n > 1) b.append(el('span', { className: 'x2', textContent: `×${n}` })); b.dataset.view = id; b.style.setProperty('--tone', q.color); return b; }));
  if (at) box.querySelector(`[data-view="${at}"]`)?.focus();
}

// ----------------------------------------------------------------- updating
// Views scrolled out of sight are skipped while time runs, then caught up
const seen = new Set(), stale = new Set();
const watch = new IntersectionObserver((list) => list.forEach((e) => { if (!e.isIntersecting) return seen.delete(e.target); seen.add(e.target); if (stale.delete(e.target)) [...canvas.cards.values()].find((q) => q.sec === e.target)?.v.time?.(); }));
let queued = false;
function refresh() { if (queued || !S.res) return; queued = true; requestAnimationFrame(() => { queued = false; if (!S.res) return; canvas.cards.forEach(({ v }) => v.full()); sidebar(); wantOwn(); }); }
function tick() {
  $('time').value = S.t; $('time-out').textContent = `${clock(S.t)} / ${clock(S.duration)}`; $('time').setAttribute('aria-valuetext', clock(S.t));
  canvas.cards.forEach(({ v, sec }) => { if (seen.has(sec)) v.time?.(); else stale.add(sec); }); wantEeg(); wantWindow(); if (has('clean')) want(); if (has('lfpraw')) wantLfp();
}
function latest(fn) { let busy = false, again = false; const go = async () => { if (busy) { again = true; return; } busy = true; try { await fn(); } catch (e) { console.warn(e); } busy = false; if (again) { again = false; go(); } }; return go; }
// Settings as Python wants them: only the ones that say something
const given = (s) => Object.fromEntries(Object.entries(s).filter(([, v]) => v !== null && v !== undefined));
const wantEeg = latest(async () => {
  if (!S.res?.eeg || !has('traces')) return; const on = canvas.of('traces').filter((c) => !c.my.hold);
  for (const r of new Set(on.map((c) => c.my.recs.eeg))) {
    const off = r.settings.offset || 0, W = r.win; if (W && S.t > W.start + 2 && S.t < W.start + 8) continue;
    const info = S.info, w = await engine.call('eeg_window', { start: S.t + off - 5, settings: given(r.settings) }); if (info !== S.info) return; w.start -= off; r.win = w; on.forEach((c) => { if (c.my.recs?.eeg === r) c.v.full(); });
  }
});
// Two seconds of brain waves around the time slider
const wantLfp = latest(async () => { if (!S.res?.neu || !S.info.neu.lfp || !has('lfpraw')) return; const r = S.recs.neu, W = r.lfp; if (W && S.t >= W.start + 0.4 && S.t <= W.start + 1.6) return; if (W && ((S.t < 1 && W.start < 0.01) || (S.t > S.duration - 1 && W.start + 2 > S.duration - 0.1))) return; const info = S.info, w = await engine.call('lfp_window', { start: S.t - 1, seconds: 2 }); if (info !== S.info) return; r.lfp = w; canvas.of('lfpraw').forEach((c) => c.v.full()); });
// A short window around the time slider, for cards set to show links from there
const windowed = () => live().filter((c) => c.my.conn === 'now' && ['matrix', 'strongest', 'brain'].includes(c.q.id) && c.my.on('fmri'));
const wantWindow = latest(async () => {
  if (!S.res?.fmri) return; const on = windowed().filter((c) => !c.my.hold);
  for (const [r, sec] of new Map(on.map((c) => [`${c.my.recs.fmri.key}|${c.my.tune('window')}`, [c.my.recs.fmri, c.my.tune('window')]])).values()) { const info = S.info, w = await engine.call('window_fc', { t: S.t, seconds: sec, settings: given(r.settings) }); if (info !== S.info) return; if (r.wins?.[sec]?.start === w.start) continue; (r.wins ??= {})[sec] = w; on.forEach((c) => { if (c.my.recs?.fmri === r && c.my.tune('window') === sec) c.v.full(); }); }
});
// Everything the cards need from Python, one thing at a time. Cards that need the same thing share it.
const want = latest(async () => {
  for (;;) {
    if (!S.res) return; const info = S.info, list = live().filter((c) => !c.my.hold).flatMap((c) => H.needs(c.q.id, c.my).map((n) => [...n, c.my.recs[partOf(n[0])]])).filter(([k, , , rec]) => !rec.found.has(k)), next = list.find(([k]) => /^(resp|path)/.test(k)) || list[0]; if (!next) return;
    const [k, call, args, rec] = next; let r = null; try { r = await engine.call(call, args); } catch (e) { r = { failed: e.message || 'Something went wrong.' }; } if (info !== S.info) continue;
    rec.found.set(k, r); for (const c of live()) if (c.my.recs?.[partOf(k)] === rec && (r?.failed || !c.my.hold) && H.needs(c.q.id, c.my).some(([n]) => n === k)) c.v.full(); wantOwn();
  }
});
// Results for cards with a filter or a stretch of time plugged in. Only the parts that change are worked out, once for each setting.
const wantRuns = latest(async () => {
  for (;;) {
    if (!S.res) return; const info = S.info, next = live().flatMap((c) => partsOf(c).map((k) => [k, c.my])).find(([k, my]) => !S.runs.ready(my.recs?.[k])); if (!next) break;
    const rec = await S.runs.load(next[0], next[1].settings); if (info !== S.info) return; for (const c of live()) if (c.my.recs?.[rec.part] === rec) c.v.full(); want(); wantEeg(); wantWindow();
  }
  S.runs.trim(new Set([...Object.values(S.recs), ...live().flatMap((c) => Object.values(c.my.recs || {}))].filter(Boolean))); exportMenu();
});

const MODEL = ['score', 'twin', 'both', 'volts'], KNOBS = { tau: ' ms', sigma: '', refractory: ' ms', burst: '', adapt: '' }, models = () => canvas.of(...MODEL).filter((c) => !c.my.lacks.length).map((c) => c.my);
function showModel(done) { canvas.of(...MODEL).forEach((c) => c.v.full()); if (done) exportMenu(); modelSide(); }
function wantModel() { if (S.res?.neu && has(...MODEL)) W.update((n, p) => engine.call(n, p), showModel, models).catch((e) => { console.error(e); note(e.message); }); }
function modelSide() {
  const p = S.hand || W.settings(S), mine = W.model.running === W.key(S); for (const k of ['lif', 'after', 'group']) $('m-' + k).checked = S.opt[k]; $('m-after').disabled = !S.opt.lif; $('m-group').disabled = !W.canGroup();
  $('m-note').textContent = (mine || !W.ready(S)) && W.model.busy ? W.model.busy : S.hand ? 'Using your own settings.' : ''; $('sel-model').querySelector('details').hidden = !S.opt.lif; $('m-more').hidden = !S.opt.after; $('m-fit').disabled = !S.hand;
  if (p) for (const [k, u] of Object.entries(KNOBS)) { if (document.activeElement !== $('m-' + k)) $('m-' + k).value = p[k]; $(`m-${k}-out`).textContent = +p[k].toFixed(2) + u; }
}

function sidebar() {
  const { fmri, eeg, neu } = S.info;
  if (neu && S.res.neu) { const r = S.res.neu, u = S.unit, d = neu.depth[u]; $('unit').value = u; $('mate').value = S.mate; if (neu.lfp) { $('chan').value = S.chan; const c = L.chanOf(S), um = neu.lfp.um[u][c]; $('chan-note').textContent = `${S.chan < 0 ? `${neu.lfp.names[c]}, ` : ''}${um === null ? 'the file doesn’t say how far it is from the neuron' : `${Math.round(um)} µm from the neuron${um < neu.lfp.close ? ', close enough to pick up its spikes' : ''}`}`; } { const [g, at] = (S.res.settings.group || '').split('@'), left = r.trials?.left; $('group').value = g; lines(g, at); $('line-note').textContent = left ? `${left} trial${left > 1 ? 's' : ''} without it ${left > 1 ? 'are' : 'is'} left out.` : ''; $('group-note').textContent = r.trials?.rare ? `Left out, with fewer than 5 trials: ${r.trials.rare}.` : ''; } $('unit-note').textContent = [neu.area[u], d === null ? '' : `${d.toFixed(0)} µm along the probe`, `${num(r.rate[u], 1)} spikes per second`].filter(Boolean).join(', '); }
  if (neu) modelSide();
  if (fmri) { $('region').value = S.region; const f = S.res.fmri, i = S.region, x = fmri.xyz; $('region-note').textContent = i < 0 ? '' : `${f.nets[f.net[i]]}` + (fmri.placed ? `, at ${[0, 1, 2].map((k) => num(x[i * 3 + k], 0)).join(', ')} mm` : ''); }
  if (eeg) { $('elec').value = S.elec; $('elec-note').textContent = S.info.nearest && S.region >= 0 && S.elec === S.info.nearest[S.region] ? 'Closest to the selected region. EEG mixes signals from many places.' : ''; [...$('band').children].forEach((b, i) => b.setAttribute('aria-pressed', i === S.band)); }
  if (S.res.ev) { const e = S.res.ev; if ([...$('ev').options].map((o) => o.value).join('|') !== e.labels.join('|')) $('ev').replaceChildren(...e.labels.map((l) => new Option(l, l))); $('ev').value = S.ev; const k = e.labels.indexOf(S.ev); $('ev-note').textContent = `${k < 0 ? '' : `${e.count[k]} events`}${e.rare ? `. Left out, with fewer than 5: ${e.rare}` : ''}`; }
  // On a phone the side panel opens from the bottom bar, which names what it's set to
  const shown = (id) => !$(id).hidden, [name, tone] = shown('sel-unit') ? [neu.names[S.unit], 'neu'] : shown('sel-region') ? [fmri.names[S.region], 'fmri'] : shown('sel-elec') ? [eeg.names[S.elec], 'eeg'] : shown('sel-ev') ? [S.ev, 'trial'] : ['Settings', '']; $('dock-set').hidden = document.body.classList.contains('plain'); $('dock-name').textContent = name; $('dock-set').style.setProperty('--tone', tone ? `var(--${tone})` : 'transparent');
}
const tipEl = $('tip');
function tip(html, e) { if (!html) { tipEl.hidden = true; return; } tipEl.innerHTML = html; tipEl.hidden = false; const w = tipEl.offsetWidth, h = tipEl.offsetHeight; tipEl.style.left = Math.min(innerWidth - w - 8, e.clientX + 14) + 'px'; tipEl.style.top = (e.clientY + 16 + h > innerHeight ? e.clientY - h - 10 : e.clientY + 16) + 'px'; }

// ----------------------------------------------------------------- analysis
const settings = () => ({ lo: +$('lo').value, hi: +$('hi').value, kind: $('kind').value, density: $('density').value / 100, gsr: $('gsr').checked, eeg_lo: +$('eeg_lo').value, eeg_hi: +$('eeg_hi').value, reref: $('reref').checked, offset: +$('offset').value || 0, group: $('group').value ? $('group').value + ($('line').value ? `@${$('line').value}` : '') : null, ...(S.info?.events && { ev_group: $('evgroup').value || null, ev_offset: (+$('evoff').value || 0) / 1000, ev_win: [-Math.abs(+$('evfrom').value), +$('evto').value], ev_base: $('evbase').value === 'none' ? false : $('evbase').value === 'all' ? [-Math.abs(+$('evfrom').value), 0] : [-Math.min(+$('evbase').value, Math.abs(+$('evfrom').value)), 0], ev_reject: Math.max(0, +$('evreject').value || 0), motion: $('motion').checked }) });
// Trials can start at a moment inside them, such as a go cue, if the file has any for this table
function lines(group, at) { const of = (S.info.neu?.lines || []).filter((q) => group.startsWith(`${q.table}/`)); $('line').replaceChildren(new Option('Their start', ''), ...of.map((q) => new Option(q.label[0].toUpperCase() + q.label.slice(1), q.id))); $('line').value = of.some((q) => q.id === at) ? at : ''; $('line-row').hidden = !of.length; }
let turn = 0;
async function analyse(first) {
  const p = settings(), mine = ++turn, info = S.info; note('');
  if (!(p.lo >= 0 && p.hi > p.lo && p.eeg_lo > 0 && p.eeg_hi > p.eeg_lo)) return note('Each “to” frequency must be higher than its “from” frequency.');
  document.body.classList.add('busy');
  try {
    const recs = {}; for (const k of [info.neu && 'neu', info.fmri && 'fmri', info.eeg && 'eeg', info.together && 'coupling', info.events && 'ev', info.events && info.eeg && 'erp', info.events && info.fmri && 'glm'].filter(Boolean)) { recs[k] = await S.runs.load(k, p); if (info !== S.info || mine !== turn) return; if (recs[k].error && ['neu', 'fmri', 'eeg'].includes(k)) throw new Error(recs[k].error); }
    const base = { ...p, group: recs.neu?.group ?? null }; if (recs.neu) S.runs.alias(recs.neu, base); if (recs.ev?.group) { base.ev_group = recs.ev.group; for (const k of ['ev', 'erp', 'glm']) if (recs[k]) S.runs.alias(recs[k], base); }
    S.base = base; S.recs = recs; S.res = { settings: base, fmri: recs.fmri?.data, eeg: recs.eeg?.data, neu: recs.neu?.data, coupling: recs.coupling?.data ?? undefined, coupling_error: recs.coupling?.error, ...Object.fromEntries(['ev', 'erp', 'glm'].flatMap((k) => [[k, recs[k]?.data ?? undefined], [`${k}_error`, recs[k]?.error]])) };
    if (S.res.ev && !S.res.ev.labels.includes(S.ev)) S.ev = firstEvent();
    if (S.res.eeg) S.band = Math.min(S.band, S.res.eeg.bands.length - 1);
    if (first) { if (S.res.neu) firstNeuron(); $('band').replaceChildren(...(S.res.eeg?.bands || []).map((b, i) => el('button', { type: 'button', textContent: b.name, title: `${b.lo} to ${b.hi} Hz`, onclick: () => all.band(i) }))); known = []; const lost = canvas.load(kindOf(S.info), print(S.info)); spaceMenu(); if (nowSpace().settings && Object.keys(nowSpace().settings).length) nowSpace().settings = {}; if (lost) say(`${lost === 1 ? 'One module' : `${lost} modules`} had a choice made in another recording, so ${lost === 1 ? 'it follows' : 'they follow'} the side panel again.`); }
    refresh(); tick(); want(); wantRuns(); wantModel();
  } catch (e) { note(e.message); } finally { if (mine === turn) document.body.classList.remove('busy'); }
}
const later = (() => { let t; return () => { clearTimeout(t); t = setTimeout(() => analyse(false), 250); }; })();

const kindOf = (i) => (i.lab ? 'lab' : i.neu && (i.fmri || i.eeg) ? 'mixed' : i.neu ? 'neurons' : i.fmri && i.eeg ? 'fmri+eeg' : i.fmri ? 'fmri' : 'eeg');
// Start on a neuron with something to show: the most selective one, or the busiest
function firstNeuron() { const r = S.res.neu, t = r.tuning; let b = 0, m = -1; r.rate.forEach((v, u) => { const k = t?.p && t.q[u] < 0.05 ? 1000 + t.select[u] * Math.log(v + 1) : v; if (k > m) { m = k; b = u; } }); S.unit = b; S.mate = -1; S.touched = false; S.hand = null; }
// Start on the kind of event with the most to show
function firstEvent() {
  const { ev, glm, erp } = S.res, n = ev.labels.length, score = Array(n).fill(0); for (let k = 0; k < n; k++) { if (glm) { const m = glm.q.shape[1]; for (let i = 0; i < m; i++) score[k] += (glm.q[k * m + i] < 0.05) / m; } if (erp) { const m = erp.mean.length / n; let top = 0; for (let i = k * m; i < (k + 1) * m; i++) if (erp.half[i] > 0) top = Math.max(top, Math.abs(erp.mean[i]) / erp.half[i]); score[k] += top / 1000; } }
  return ev.labels[score.indexOf(Math.max(...score))];
}
// People's own modules. The code runs in the sandbox, one at a time. An answer redraws the module and everything it feeds
S.own = O.createOwn({ cards: () => (S.res ? canvas.of('custom') : []), wrap: () => fetch(new URL('../../../python/neurobridge/custom.py', import.meta.url), { cache: 'no-cache' }).then((r) => { if (!r.ok) throw new Error('A part of this page is missing. Reload it.'); return r.text(); }),
  told(id, done) { if (!S.res || !canvas) return; canvas.of('custom').forEach((c) => { if (!id || c.id === id) c.v.full(); }); if (done) { canvas.of('chart').forEach((c) => c.v.full()); wantOwn(); } else if (!id) wantOwn(); } });
let ownSoon = 0; function wantOwn() { if (!canvas.has('custom', 'chart')) { if (S.own.results.size) S.own.look(); return; } clearTimeout(ownSoon); ownSoon = setTimeout(() => { if (S.res) { S.own.look(); canvas.of('chart').forEach((c) => c.v.full()); } }, 120); }
// The simulation lab: an empty canvas whose recorder is the open recording. Each run replaces what was recorded, and the canvas stays as it is
S.lab = M.createLab({ cards: () => [...canvas.cards.values(), canvas.source('from-neu')].filter(Boolean), name: (id) => canvas.cards.get(id)?.name || id, settings: () => ({ seconds: +$('lab_seconds').value, dt: +$('lab_dt').value, seed: +$('lab_seed').value || RUN.seed.value }),
  async load(plan, found, still) { const info = await engine.call('load_lab', { plan, found }); if (S.info?.lab && still()) await swap(info); },
  told(quiet) { if (!S.info?.lab || !S.res) return; canvas.cards.forEach((c) => { if (!quiet || c.my?.hold) c.v.full(); }); if (!quiet) { canvas.source('from-neu')?.v.full(); refresh(); } } });
const wantLab = () => { if (S.info?.lab && S.res) S.lab.go(); };
async function swap(info) {
  const was = S.info.lab.empty; S.info = info; S.base = S.recs = S.res = null; S.runs.clear(); S.duration = info.neu.duration; S.t = Math.min(S.t, S.duration); $('time').max = S.duration; lists(info); S.unit = Math.max(0, Math.min(S.unit, info.neu.names.length - 1)); if (S.mate >= info.neu.names.length) S.mate = -1; S.hand = null;
  labelData(info); await analyse(false); if (S.info !== info || !S.res) return; if (was && !info.lab.empty) firstNeuron(); canvas.source('from-neu')?.v.full(); canvas.wires.update(); changed([]);
}
async function openLab() {
  $('data-menu').open = false; sheet(); cover('Getting ready', engine ? 'Opening the simulation lab…' : 'Loading Python. The first time takes a little longer.'); try { await ready; } catch (e) { return failed(e); }
  try { S.opened = null; S.made = 'lab'; S.lab.stop(); await show(await engine.call('load_lab', {})); wantLab(); } catch (e) { console.error(e); note(e.message); } finally { $('cover').hidden = true; }
}
const opts = (names) => names.map((n, i) => new Option(n, i));
function lists(info) { $('unit').replaceChildren(...(info.neu ? opts(info.neu.names) : [])); $('mate').replaceChildren(...(info.neu ? opts(info.neu.names) : [])); $('group').replaceChildren(...(info.neu ? info.neu.groups.map((g) => new Option(g.label, g.id)) : [])); $('line').value = ''; }
function labelData(info) {
  const parts = []; if (info.fmri) parts.push(`${info.fmri.names.length} regions, ${info.fmri.volumes} scans, TR ${+info.fmri.tr.toFixed(3)} s`); if (info.eeg) parts.push(`${info.eeg.names.length} electrodes, ${clock(info.eeg.seconds)} at ${+info.eeg.fs.toFixed(1)} Hz`);
  if (info.neu && !info.lab?.empty) parts.push(`${info.neu.names.length} neuron${info.neu.names.length === 1 ? '' : 's'}, ${info.neu.ticks.length.toLocaleString()} spikes, ${clock(info.neu.duration)}`);
  $('data-label').innerHTML = `${info.simulated ? `<span class="sim">${info.lab ? 'Simulation lab' : 'Simulated sample'}.</span> ` : ''}<span>${parts.length ? `${parts.join('. ')}. ` : ''}Everything runs on this computer.</span>`;
}
async function show(info) {
  if (['look', 'tune', 'explain'].includes(panelKind())) closePanel(false); S.info = info; S.t = 0; stop(); if (canvas.big) canvas.enlarge(canvas.big); S.base = S.recs = S.res = null; S.runs.clear();
  S.duration = Math.max(info.fmri ? info.fmri.volumes * info.fmri.tr : 0, info.eeg?.seconds || 0, info.neu?.duration || 0); $('time').max = S.duration; $('time').step = S.duration > 600 ? 1 : 0.1;
  $('offset-row').hidden = !info.together;
  $('region').replaceChildren(...(info.fmri ? opts(info.fmri.names) : [])); $('elec').replaceChildren(...(info.eeg ? opts(info.eeg.names) : []));
  lists(info); if (!info.lab) S.lab.stop();
  $('evgroup').replaceChildren(...(info.events ? info.events.groups.map((g) => new Option(g.label, g.id)) : [])); S.ev = ''; $('evoff').value = 0; S.chan = -1; S.hz = 0; $('chan').replaceChildren(...(info.neu?.lfp ? [new Option('Nearest that’s clear of its spikes', -1), ...info.neu.lfp.names.map((_, c) => new Option(L.chanName(c), c))] : []));
  S.region = -1; S.elec = info.eeg ? 0 : -1;
  if (info.fmri) { const x = info.fmri.xyz; let b = 0, m = 1e9; for (let i = 0; i < x.length / 3; i++) { const d = (x[i * 3] + 25) ** 2 + (x[i * 3 + 1] + 92) ** 2 + (x[i * 3 + 2] - 12) ** 2; if (d < m) { m = d; b = i; } } S.region = b; if (info.nearest) S.elec = info.nearest[b]; }
  labelData(info);
  exportMenu(); await analyse(true);
  if (!info.simulated) shownNotes(info);
}
function shownNotes(info) { const say = [...info.notes]; if (info.neu && (info.fmri || info.eeg)) say.push('The neurons and the scan share one time slider here, but nothing links their clocks. Only compare moments if they were recorded together.'); if (say.length) { note(say); passing = true; } }
// The notes from opening a file step aside at the next click elsewhere. The recording's module keeps them. Errors stay until closed.
let passing = false;
document.addEventListener('pointerdown', (e) => { if (passing && !$('notes').contains(e.target)) { passing = false; $('notes').hidden = true; } }, true);
function note(m) { passing = false; const n = $('notes'), a = Array.isArray(m) ? m : m ? [m] : []; n.hidden = !a.length; n.replaceChildren(el('ul', {}, ...a.map((t) => el('li', { textContent: t }))), el('button', { type: 'button', className: 'btn', textContent: 'Close', onclick: () => { n.hidden = true; } })); }

// ------------------------------------------------------------------- export
function save(name, data, type) { const a = el('a', { href: URL.createObjectURL(new Blob([data], { type })), download: name }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }
function savePng(card) {
  const { q, my, v } = card, c = v.png(), about = detail(card), own = my.style?.title;
  const o = document.createElement('canvas'), g = o.getContext('2d'), k = c.width / (c.clientWidth || c.width), cs = getComputedStyle(document.documentElement), how = H.verdict(q.id, my), font = cs.getPropertyValue('--sans'), size = +cs.getPropertyValue('--text') || 1, big = `600 ${15 * k * size}px ${font}`, small = `${13 * k * size}px ${font}`, row = 16 * k * size, top = 19 * k * size;
  // Words are broken over as many lines as they need, so nothing falls off the edge, least of all that the data are simulated
  const wrap = (type, t) => { g.font = type; const out = []; let s = ''; for (const w of t.split(/\s+/)) { const n = s ? `${s} ${w}` : w; if (s && g.measureText(n).width > c.width - 24 * k) { out.push(s); s = w; } else s = n; } return [...out, s]; };
  const head = wrap(big, `${own ? `${own} (${q.title})` : q.title}${about ? `, ${about}` : ''}${S.info.simulated ? ' (simulated data)' : ''}`), lines = [my.style?.note, card.limits.join(' '), T_.words(q.id, my.own.tune).length && `Changed: ${T_.words(q.id, my.own.tune).join('; ')}.`, how && how.level !== 'wait' && `How sure? ${how.name}. ${how.say}`].filter(Boolean).flatMap((t) => wrap(small, t)), y = 15 * k + top * head.length;
  o.width = c.width; o.height = Math.round(c.height + y + (lines.length && 10 * k + row * lines.length)); // setting the size clears the font
  g.fillStyle = cs.getPropertyValue('--surface'); g.fillRect(0, 0, o.width, o.height); g.fillStyle = cs.getPropertyValue('--plot'); g.fillRect(0, y, c.width, c.height); g.drawImage(c, 0, y); g.fillStyle = cs.getPropertyValue('--ink'); g.font = big;
  head.forEach((s, i) => g.fillText(s, 12 * k, 3 * k + top * (i + 1))); g.font = small; g.fillStyle = cs.getPropertyValue('--text-2');
  lines.forEach((s, i) => g.fillText(s, 12 * k, c.height + y + row * (i + 1)));
  o.toBlob((b) => save(`neurobridge_${card.id}.png`, b, 'image/png'));
}
// The same picture as shapes and words, which stay sharp at any size and can be changed in a drawing program
function saveSvg(card) {
  const { q, my, v } = card; v.png(); const own = my.style?.title, about = detail(card), cs = getComputedStyle(document.documentElement), color = (n) => cs.getPropertyValue(n).trim(), m = document.createElement('canvas').getContext('2d'), FACE = `${cs.getPropertyValue('--sans').trim()}`; let g = null; if (v.svg) g = v.svg(svgContext); else { const c = v.png(); g = svgContext(c.clientWidth, c.clientHeight, m); g.drawImage(c, 0, 0, c.clientWidth, c.clientHeight); }
  const W = g.canvas.width, H = g.canvas.height, how = H_(q.id, my), wrap = (font, t) => { m.font = font; const out = []; let s = ''; for (const w of t.split(/\s+/)) { const n = s ? `${s} ${w}` : w; if (s && m.measureText(n).width > W - 24) { out.push(s); s = w; } else s = n; } return [...out, s]; }, big = `600 15px ${FACE}`, small = `13px ${FACE}`;
  const head = wrap(big, `${own ? `${own} (${q.title})` : q.title}${about ? `, ${about}` : ''}${S.info.simulated ? ' (simulated data)' : ''}`), lines = [my.style?.note, card.limits.join(' '), T_.words(q.id, my.own.tune).length && `Changed: ${T_.words(q.id, my.own.tune).join('; ')}.`, how && how.level !== 'wait' && `How sure? ${how.name}. ${how.say}`].filter(Boolean).flatMap((t) => wrap(small, t)), y = 15 + 19 * head.length, full = Math.round(y + H + (lines.length && 10 + 16 * lines.length)), t = (s, x, b, f, c, w) => `<text x="${x}" y="${b}" font-family="${FACE.replace(/"/g, "'")}" font-size="${f}"${w ? ' font-weight="600"' : ''} fill="${c}">${P.esc(s)}</text>`;
  const inner = g.done().replace('<svg ', `<svg x="0" y="${y}" `), text = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${full}" width="${W}" height="${full}">\n<rect width="${W}" height="${full}" fill="${color('--surface')}"/>\n<rect y="${y}" width="${W}" height="${H}" fill="${color('--plot')}"/>\n${head.map((s, i) => t(s, 12, 3 + 19 * (i + 1), 15, color('--ink'), true)).join('')}\n${inner}${lines.map((s, i) => t(s, 12, y + H + 16 * (i + 1), 13, color('--text-2'))).join('')}\n</svg>\n`;
  save(`neurobridge_${card.id}.svg`, text, 'image/svg+xml'); return text;
}
const H_ = (id, my) => H.verdict(id, my);
// ------------------------------------------------------------- other tools
// The first module that uses this kind of data says which filters, cleanup and stretch of time to carry over, or else the side panel does
const follows = (kind) => live().find((c) => !isTool(c.q.id) && c.q.kind !== LAB && !c.my.hold && plugsOf(c).some((p) => p.kind === kind && c.my.on(p.id)));
async function toTool(which) {
  const lab = S.info.lab, name = `${nowSpace()?.name || 'NeuroBridge'}`; if (which === 'brian2' || which === 'neuron') { const plan = S.lab.plan, T = S.res.neu?.trials, trials = T && lab ? Array.from(T.start, (t, i) => [t, +T.labels[T.cond[i]]]) : null, rates = S.lab.out.groups.map((g, i) => g.step.length / plan.groups[i].n / plan.seconds); return save(`neurobridge_${which}.py`, J[which]({ title: name, plan, rates, trials }), 'text/x-python'); }
  const eeg = which === 'mne', c = follows(eeg ? 'eeg' : 'fmri'), my = c?.my, s = my ? my.settings : S.base, f = await engine.call('send_files', { what: eeg ? 'eeg' : 'fmri', settings: given(s) }), ev = S.res.ev?.labels || null, line = s.mend?.line && [...S.recs.eeg.found].map(([k, v]) => (k.startsWith('ica') ? v?.line?.hz : null)).find(Boolean);
  const script = eeg ? J.mne({ title: c ? c.name : name, s, line: line || (s.mend?.line ? 50 : null), events: ev, fs: S.info.eeg.fs, simulated: S.info.simulated }) : J.nilearn({ title: c ? c.name : name, s, tr: S.info.fmri.tr, placed: S.info.fmri.placed, events: ev, motion: !!S.info.events?.motion, simulated: S.info.simulated }); save(`neurobridge_${which}.zip`, new Blob(zip([[`neurobridge_${which}.py`, script], ...f.names.map((n, i) => [n, f.files[i]])])), 'application/zip');
}
async function dataFiles() { const f = await engine.call('send_files', { what: 'neurons' }); save('neurobridge_spikes.zip', new Blob(zip(f.names.map((n, i) => [n, f.files[i]]))), 'application/zip'); }
// Every different set of results the cards use, the side panel's first: { settings, words, recs }. kinds: which parts of the settings matter.
function sets(parts) {
  const out = [{ settings: S.base, words: [], recs: S.recs }]; for (const c of live()) { if (isTool(c.q.id) || c.my.hold || !partsOf(c).some((k) => parts.includes(k))) continue; const recs = c.my.recs; if (!out.some((o) => parts.every((k) => o.recs[k] === recs[k]))) out.push({ settings: c.my.settings, words: through(c.my, parts.includes('neu') ? ['time'] : [...(parts.some((k) => ['fmri', 'glm'].includes(k)) ? ['fmri'] : []), ...(parts.some((k) => ['eeg', 'erp'].includes(k)) ? ['eeg'] : []), 'time']), recs }); }
  return out;
}
const slug = (words) => words.join('_').replace(/:/g, '.').replace(/[^\w.]+/g, '-');
// A value the way Python writes it, however deep: True, False and None, not true, false and null
function py(x) { if (x === null || x === undefined) return 'None'; if (typeof x === 'boolean') return x ? 'True' : 'False'; if (Array.isArray(x)) return `[${x.map(py).join(', ')}]`; if (typeof x === 'object') return `{${Object.entries(x).map(([k, v]) => `${JSON.stringify(k)}: ${py(v)}`).join(', ')}}`; return JSON.stringify(x); }
function script(whole = true) {
  const args = Object.entries(S.base).map(([k, x]) => `    ${k}=${py(x)},`).join('\n');
  const o = S.opened, load = S.info.lab ? `# The simulation on the canvas. Python runs it slowly: expect up to a few minutes. It gives the same spikes as the page\ns.load_lab(${py(S.lab.plan)})` : S.info.simulated ? `s.load_sample(${S.made === 'scan' ? '' : JSON.stringify(S.made)})` : `files = [${o.names.map((n) => JSON.stringify(n)).join(', ')}]   # put the right folder in front of each name\ns.open([(f, f if f.endswith(".nwb") else open(f, "rb").read()) for f in files], tr=${o.tr ?? 'None'}, fs=${o.fs ?? 'None'}, table=${py(o.table)}, together=${py(o.together)})`;
  const tables = (r, parts) => [...(parts.includes('fmri') && r.fmri?.data ? ['connectivity', 'regions', 'signals'] : []), ...(parts.includes('eeg') && r.eeg?.data ? ['eeg_power'] : []), ...(parts.includes('coupling') && r.coupling?.data ? ['coupling'] : []), ...(parts.includes('neu') && r.neu?.data ? ['neurons', ...(r.neu.data.trials ? ['tuning'] : [])] : []), ...(parts.includes('ev') && r.ev?.data ? ['events'] : []), ...(parts.includes('erp') && r.erp?.data ? ['evoked'] : []), ...(parts.includes('glm') && r.glm?.data ? ['activation'] : [])];
  if (!whole) return load;
  const own = (x) => Object.entries(x).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(S.base[k])).map(([k, v]) => `${JSON.stringify(k)}: ${py(v)}`).join(', '), more = [['fmri', 'eeg', 'coupling'], ['neu'], ['erp'], ['glm']].flatMap((parts) => sets(parts).slice(1).map((q) => ({ ...q, names: tables(q.recs, parts.filter((k) => q.recs[k] !== S.recs[k])) }))).filter((q) => q.names.length);
  return `"""Repeats this NeuroBridge analysis. Needs Python 3 and NumPy${S.info.neu && !S.info.simulated ? ' (and h5py for .nwb files)' : ''}.\nRun it from the "python" folder of https://github.com/rama-llama/Syntient"""\nfrom neurobridge import Session\n\ns = Session()\n${load}\nsettings = dict(\n${args}\n)\nr = s.analyze(**settings)\n${moduleNotes()}for name in ${JSON.stringify(tables(S.recs, ['fmri', 'eeg', 'coupling', 'neu', 'ev', 'erp', 'glm']))}:\n    with open(name + ".csv", "w") as f:\n        f.write(s.table(name)["text"])\n    print("Saved", name + ".csv")\n${more.length ? `\n# The same again for modules with a filter or a stretch of time plugged in\nfor label, change, names in [${more.map((q) => `(${JSON.stringify(slug(q.words))}, {${own(q.settings)}}, ${JSON.stringify(q.names)})`).join(',\n                             ')}]:\n    for name in names:\n        with open(f"{name}_{label}.csv", "w") as f:\n            f.write(s.table(name, {**settings, **change})["text"])\n        print("Saved", f"{name}_{label}.csv")\n` : ''}${sureScript(own)}${O.script(canvas.of('custom'), py, (my) => given(my.settings))}`;
}
// A card's name, with the usual one beside a title of its own
const called = (c) => (c.my?.style?.title ? `${c.name} (${c.plain})` : c.name);
// What each card shows, so the script says which neuron, region or electrode every picture was about
function moduleNotes() { const c = [...canvas.cards.values()]; return c.length ? `\n# Modules on the canvas, and what each one looks at:\n${c.map((k) => `#   ${called(k)}${looking(k) ? `. ${looking(k)}` : ''}`.replace(/[\r\n]+/g, ' ')).join('\n')}\n${cableNotes(c)}` : ''; }
function cableNotes(c) { const l = c.flatMap((k) => plugsOf(k).filter((p) => canvas.wires.flows(k.id, p)).map((p) => { const f = canvas.source(canvas.wires.origin(k.id, p)); return `#   ${called(f)} -> ${called(k)}: ${f.my ? carries(f, p.kind) : p.name}`.replace(/[\r\n]+/g, ' '); })); return l.length ? `#\n# Cables, from where the data comes to where it goes:\n${l.join('\n')}\n` : ''; }
// The numbers behind "How sure?" for every neuron the cards look at
function sureScript(own) {
  const o = [], add = (t) => { if (!o.includes(t)) o.push(t); }, name = (t, words) => JSON.stringify([t, ...words].join(', ')), change = (q) => `{**settings, ${own(q.settings)}}`, group = S.res.neu?.trials ? JSON.stringify(S.res.settings.group) : 'None';
  if (S.info.neu) { for (const c of live().filter((k) => !k.my.hold && takes(k).includes('unit'))) { const t = c.my.stretch, u = c.my.unit; add(`(${name(S.info.neu.names[u], t ? [spanWords(t)] : [])}, s.neuron_sure(${u}, ${t && !c.my.res.neu.trials ? 'None' : group}${t ? `, stretch=${py(t)}` : ''}${Object.keys(c.my.sends('neuron')).length ? `, tune=${py(c.my.sends('neuron'))}` : ''}))`); } if (!o.length) add(`(${name(S.info.neu.names[S.unit], [])}, s.neuron_sure(${S.unit}, ${group}))`); add('("population", s.population_sure())'); }
  for (const [part, call] of [['fmri', 'network'], ['eeg', 'eeg']]) if (S.info[part]) sets([part]).forEach((q, k) => add(`(${name(call, q.words)}, s.${call}_sure(${k ? change(q) : ''}))`));
  for (const c of live().filter((k) => k.q.kind === LFP && k.q.id !== 'lfpraw' && !k.my.hold)) for (const [, , { unit, chan, ...a }] of H.needs(c.q.id, c.my)) add(`(${name(`${S.info.neu.names[unit]} and the LFP on ${S.info.neu.lfp.names[chan]}`, [...through(c.my, ['time']), ...T_.words(c.q.id, c.my.own.tune)])}, s.spikes_and_waves(${unit}, ${chan}${Object.entries(a).map(([k, v]) => `, ${k}=${py(v)}`).join('')}))`);
  for (const c of live().filter((k) => !k.my.hold && k.q.id === 'psd' && 'least' in k.my.tuned)) add(`(${name(`eeg, ${T_.words('psd', c.my.own.tune).join(', ')}`, through(c.my, uses(c)))}, s.eeg_sure(${change({ settings: c.my.settings })}, least=${c.my.tune('least')}))`);
  // What each comparison asked
  for (const c of canvas.of('compare').filter((k) => !k.my.hold)) { const q = C.ask(c.my); if (!q) continue; const { a, b } = C.sides(c.my), plainSet = c.my.recs[q.part] === S.recs[q.part]; add(`(${name(`${C.WHAT[C.what(c.my)].t}, ${C.words(a)} against ${C.words(b)}`, through(c.my, uses(c)))}, s.compare(${Object.entries(q.args).map(([k, v]) => `${k}=${py(v)}`).join(', ')}${plainSet ? '' : `, settings=${change({ settings: c.my.settings })}`}))`); }
  // What each event view tested
  for (const c of live().filter((k) => k.q.kind === EV && k.q.id !== 'happened' && !k.my.hold)) for (const [, call, args] of H.needs(c.q.id, c.my)) { const { settings: _, ...a } = args, part = partsOf(c)[0], q = { settings: c.my.settings }; add(`(${name(`${c.q.title}, ${detail(c, false)}`, through(c.my, uses(c)))}, s.${call}(${Object.values(a).join(', ')}${c.my.recs[part] === S.recs[part] ? '' : `, ${change(q)}`}))`); }
  for (const c of live().filter((k) => ['decode', 'groups'].includes(k.q.id) && !k.my.hold)) for (const [, call, v] of H.needs(c.q.id, c.my)) add(`(${name(`${called(c)}, ${D.TITLE[call]}`, [])}, s.${call}(${Object.entries(v).map(([k, x]) => `${k}=${py(x)}`).join(', ')}))`);
  for (const c of windowed()) add(`(${name(`links in the ${c.my.tune('window')} seconds around ${S.t.toFixed(1)} s`, through(c.my, ['fmri', 'time']))}, s.window_fc(${S.t}, ${c.my.tune('window')}${c.my.recs.fmri === S.recs.fmri ? '' : `, ${change({ settings: c.my.settings })}`}))`);
  return `\n# How sure are we? Lists too long to read are left out here, but they are in the results.\nfor name, found in [${o.join(',\n                    ')}]:\n    for k, v in found.items():\n        if len(str(v)) < 400:\n            print(name, k, v)\n`;
}
function modelScript(o) {
  const p = o.p, g = o.by === null ? 'None' : JSON.stringify(o.by), q = '"""';
  return `${q}Runs the NeuroBridge model of ${S.info.neu.names[o.unit]} again. Needs Python 3 and NumPy${S.info.simulated ? '' : ' (and h5py for .nwb files)'}.
Run it from the "python" folder of https://github.com/rama-llama/Syntient
It takes a minute or two.${q}
from neurobridge import Session, model, neurons

s = Session()
${script(false)}
unit, group = ${o.unit}, ${g}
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
// Made again each time it's opened: answers that arrive after the main results, such as a comparison, belong in it too
$('export-menu').querySelector('summary').addEventListener('click', () => { if (S.res && !$('export-menu').open) exportMenu(); });
function exportMenu() {
  const m = $('export-list'); m.replaceChildren(); const add = (t, d, fn) => m.append(el('button', { type: 'button', onclick: async () => { $('export-menu').open = false; try { await fn(); } catch (e) { note(e.message); } } }, el('b', { textContent: t }), el('span', { textContent: d })));
  const i = S.info; if (!S.res) return;
  // One entry for each different set of results the cards use, named after its filter or stretch of time
  const each = (parts, t, d, w) => sets(parts).filter((q) => parts.every((k) => q.recs[k]?.data) && (w !== 'tuning' || q.recs.neu.data.trials)).forEach((q) => add(q.words.length ? `${t}, ${q.words.join(', ')}` : t, d, async () => save(`${w}${q.words.length ? `_${slug(q.words)}` : ''}.csv`, (await engine.call('table', { what: w, settings: given(q.settings) })).text, 'text/csv')));
  add('Python script', 'repeats this exact analysis', async () => save('neurobridge_analysis.py', script(), 'text/x-python'));
  add('How sure we are', 'the answer under each view on the canvas (.csv)', async () => { const on = [...canvas.cards.values()].map((c) => ({ q: c.q, my: c.my, name: called(c), on: looking(c) })); if (!on.length) throw new Error('Add a view first. This lists how sure we are of each one.'); save('how_sure.csv', H.csv(on), 'text/csv'); });
  if (i.fmri) { each(['fmri'], 'Connections', 'region by region table (.csv)', 'connectivity'); each(['fmri'], 'Regions', 'positions and network measures (.csv)', 'regions'); each(['fmri'], 'Region signals', 'filtered fMRI over time (.csv)', 'signals'); }
  if (i.eeg) each(['eeg'], 'EEG power', 'average per electrode and rhythm (.csv)', 'eeg_power');
  if (i.neu) {
    each(['neu'], 'Neurons', 'rate, quality and preference of each one (.csv)', 'neurons'); if (i.neu.groups.length) each(['neu'], 'Tuning', 'rate per condition, with intervals (.csv)', 'tuning');
    sets(['neu']).forEach((q) => add(['Possible connections', ...q.words].join(', '), 'every pair tested, with p values (.csv)', async () => save(`connections${q.words.length ? `_${slug(q.words)}` : ''}.csv`, 'from,to,change,delay_ms,change_per_spike,p,q_fdr\n' + U.linkData(q.words.length ? { res: { neu: q.recs.neu.data }, stretch: q.settings.stretch } : S).all.map((r) => [r.a, r.b].map((u) => `"${i.neu.names[u].replace(/"/g, '""')}"`).join() + `,${r.up ? 'more' : 'fewer'},${r.delay},${r.gain.toPrecision(4)},${r.p.toPrecision(4)},${r.q.toPrecision(4)}`).join('\n') + '\n', 'text/csv')));
  }
  for (const c of canvas.of('custom')) (S.own.of(c.id).out || []).forEach((o) => o.kind !== 'number' && !S.own.of(c.id).stale && add(`${called(c)}: ${o.name}`, 'Custom, not checked by us (.csv)', async () => save(`custom_${o.name}.csv`, `# Custom, not checked by us. Made by ${called(c)}\n${Z.csv(o)}`.replace(/\r/g, ''), 'text/csv')));
  for (const c of canvas.of('chart')) { const t = !c.my.hold && O.source(c.my); if (t) add(`${called(c)}: numbers`, Z.custom(c.my) ? 'Custom, not checked by us (.csv)' : 'what the chart draws (.csv)', async () => save('chart.csv', `${Z.custom(c.my) ? '# Custom, not checked by us\n' : ''}${Z.csv(t)}`, 'text/csv')); }
  const said = (k) => `Tried in ${J.CHECKED[k].join(' ')}`; if (S.info.eeg) add('For MNE-Python', `EEG, events and a script (.zip). ${said('mne')}`, () => toTool('mne')); if (S.info.fmri) add('For Nilearn', `region signals, events and a script (.zip). ${said('nilearn')}`, () => toTool('nilearn')); if (S.info.lab && S.lab.out && S.lab.plan?.groups.length) { add('For Brian2', `the simulation as a script (.py). ${said('brian2')}`, () => toTool('brian2')); if (J.forNeuron(S.lab.plan)) add('For NEURON', `its Hodgkin-Huxley neurons as a script (.py). ${said('neuron')}`, () => toTool('neuron')); }
  if (S.info.neu && !S.info.lab?.empty) add('Spikes and trials', 'as plain tables (.zip)', dataFiles);
  const pairs = canvas.of('compare').filter((c) => !c.my.hold && C.got(c.my)); for (const c of pairs) add(pairs.length > 1 ? `${called(c)}: ${C.WHAT[C.what(c.my)].t}` : `Comparison: ${C.WHAT[C.what(c.my)].t}`, `A, B and the difference, with intervals (.csv)`, async () => save(`comparison_${C.what(c.my)}.csv`, C.csv(c.my), 'text/csv'));
  // One pair for each different model on the canvas
  const done = i.neu && S.res?.neu ? [...new Set((models().length ? models() : [S]).map((my) => W.result(my)))].filter((o) => o?.p) : [];
  for (const o of done) {
    const name = i.neu.names[o.unit], what = done.filter((k) => k.unit === o.unit).length > 1 ? `${name}, ${parts({ lif: o.p.lif, after: o.p.after, group: o.p.group }).toLowerCase()}` : name;
    add('Model scorecard', `each check for ${what} (.csv)`, async () => save('model_scorecard.csv', W.scoreCsv(name, o), 'text/csv'));
    add('Model neuron in Python', `runs the model of ${what} again`, async () => save('neurobridge_model.py', modelScript(o), 'text/x-python'));
  }
  if (S.res.ev) each(['ev'], 'Event times', 'as used here, with any correction (.csv)', 'events'); if (S.res.erp) each(['erp'], 'EEG after events', 'every electrode and moment, with intervals (.csv)', 'evoked'); if (S.res.glm) each(['glm'], 'Regions that respond', 'effect, interval and p for each region (.csv)', 'activation');
  if (i.together) each(['fmri', 'eeg', 'coupling'], 'fMRI and EEG links', 'every electrode, rhythm and region (.csv)', 'coupling');
}

// --------------------------------------------------------------------- play
let raf, prev;
function stop() { playing = false; cancelAnimationFrame(raf); $('play').textContent = 'Play'; $('play').setAttribute('aria-label', 'Play'); }
function play() {
  if (playing) return stop(); if (S.t >= S.duration - 0.5) S.t = 0; playing = true; prev = performance.now(); $('play').textContent = 'Pause'; $('play').setAttribute('aria-label', 'Pause');
  const brains = S.res.fmri ? canvas.of('brain') : []; if (brains.length && !brains.some((c) => c.my.map === 'now')) canvas.choose(brains[0].id, { map: 'now' });   // so there's something to watch
  const go = (n) => { if (!playing) return; setTime(S.t + (n - prev) / 1000 * (S.res.fmri ? 8 : 1)); prev = n; if (S.t >= S.duration) return stop(); raf = requestAnimationFrame(go); }; raf = requestAnimationFrame(go);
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
  const box = $('start'), any = !!S.info; box.hidden = any && canvas.items.length > 0; $('add-btn').hidden = $('arrange-menu').hidden = $('space-menu').hidden = $('export-menu').hidden = $('dock').hidden = !any; if (box.hidden) return;
  if (!any) {
    const card = (t, d, fn) => el('button', { type: 'button', className: 'choice', onclick: fn }, el('b', { textContent: t }), el('span', { textContent: d }));
    box.replaceChildren(el('h2', { textContent: 'What would you like to look at?' }), el('div', { className: 'choices' }, card('Neurons', '48 simulated neurons watching moving stripes', () => sample('neurons')), card('fMRI and EEG', 'A simulated brain scan with EEG', () => sample('scan')), card('Your own files', 'They stay on this computer', openDialog), card('Build a simulation', 'Neurons, inputs and synapses you connect yourself', openLab)));
    return;
  }
  const sets = STARTS[S.info.lab ? 'lab' : S.info.neu ? 'neu' : 'scan'].map(([t, ids, long]) => [t, ids.filter((id) => VIEWS.find((q) => q.id === (id.view || id)).ok()), long]).filter(([, ids]) => ids.length);
  box.replaceChildren(el('h2', { textContent: 'Your canvas is empty' }), el('p', { textContent: 'Add only the views you want. You can move, resize, copy and remove them at any time.' }), el('button', { type: 'button', className: 'btn primary', textContent: 'Add a view', onclick: () => openGallery() }),
    el('p', { className: 'or', textContent: 'Or start with a few' }), el('div', { className: 'sets' }, ...sets.map(([t, ids, long]) => el('button', { type: 'button', className: 'btn', textContent: t, title: ids.map((id) => VIEWS.find((q) => q.id === (id.view || id)).title).join(', '), onclick: () => { if (S.info.lab) $('lab_seconds').value = String(long || RUN.seconds.value); canvas.add(ids); } }))));
}

// ------------------------------------------------------------------ gallery
let where = null;
function openGallery(at) { closePanel(false); if (passing) { passing = false; $('notes').hidden = true; } where = at || null; $('gallery').hidden = false; document.body.classList.add('picking'); $('find').value = ''; gallery(); $('find').focus(); }
function closeGallery() { if ($('gallery').hidden) return; $('gallery').hidden = true; document.body.classList.remove('picking'); canvas.settle(); $(phone() ? 'dock-add' : 'add-btn').focus({ preventScroll: true }); }
function gallery() {
  if ($('gallery').hidden || !S.info) return; const word = $('find').value.trim().toLowerCase(), box = $('gallery-list'), focus = document.activeElement?.dataset?.id, top = box.scrollTop; box.replaceChildren();
  for (const [k, name] of KINDS) {
    const list = VIEWS.filter((q) => q.kind === k && loaded(k) && loaded(q.of || k) && (!word || `${q.title} ${q.ask} ${q.help}`.toLowerCase().includes(word))); if (!list.length) continue;
    box.append(el('h3', { textContent: name }), el('ul', {}, ...list.map((q) => {
      const n = canvas.of(q.id).length, why = q.lack(), b = el('button', { type: 'button', disabled: !!why, title: n ? `Add another ${q.title}` : '', className: n ? 'on' : '', onclick: () => { canvas.add(q.id, where); where = null; } });
      b.dataset.id = q.id; b.style.setProperty('--tone', q.color); b.innerHTML = `<svg viewBox="0 0 40 28" aria-hidden="true">${SKETCH[q.id] || ''}</svg><span><b>${esc(q.title)}</b><small>${esc(why || q.ask)}</small></span><i>${n ? `<span class="visually-hidden">On the canvas: </span>×${n}` : why ? '' : '<span aria-hidden="true">+</span>'}</i>`; return el('li', {}, b);
    })));
  }
  if (!box.children.length) box.append(el('p', { className: 'side-note', textContent: 'Nothing matches. Try a simpler word.' })); box.scrollTop = top; if (focus) box.querySelector(`[data-id="${focus}"]`)?.focus();
}
let sayTimer; function say(t, label, fn) { const s = $('said'); s.replaceChildren(el('span', { textContent: t })); if (fn) s.append(el('button', { type: 'button', textContent: label, onclick: () => { s.classList.remove('up'); fn(); } })); s.classList.toggle('up', !!fn); clearTimeout(sayTimer); sayTimer = setTimeout(() => s.classList.remove('up'), 6000); }
const keys = createKeys();
canvas = createCanvas({ keys, root: $('views'), over: $('over'), say, views: VIEWS, make, changed, openGallery, picks, explains: (c) => { closeGallery(); whyPanel.open(c); }, looks: (c) => { closeGallery(); look.open(c); }, tunes: { has: (c) => T_.has(c.q.id) && Object.values(T_.TUNE[c.q.id]).some((t) => relevant(c, t)), open: (c) => { closeGallery(); tune.open(c); } }, picture(c) { const was = c.sharp; c.sharp = Math.max(1, was); c.v.draw(); savePng(c); c.sharp = was; c.v.draw(); }, drawing(c) { try { saveSvg(c); } catch (e) { say(e.message); } }, data, sources, carries, used: (c) => (S.res && !isTool(c.q.id) ? through(c.my, uses(c)) : []), hint: tip, mine(card) {
  const up = (port) => { const f = card.item.from?.[port]; return f && f !== 'off' ? canvas.cards.get(f)?.my || null : null; }, act = acts(card), my = choices(S, () => card.item.set, act, up, () => card.item.from, card.item.view); act.card = card; Object.defineProperty(my, 'hold', { get: () => holdOf(card) });
  return Object.defineProperty(my, 'lacks', { get: () => plugsOf({ q: card.q, my }).filter((p) => p.need && !my.on(p.id)).map((p) => p.name) });   // inputs it can't do without, and nothing reaches
},  sure: (c) => (S.res && c.q.ok() ? H.verdict(c.q.id, c.my) : null) });

// Some settings only matter for what the module shows now
function relevant(c, t) { return !t.when || (t.when === 'now' ? c.my.conn === 'now' : t.when.includes(C.what(c.my))); }
// A new theme only repaints. Nothing is worked out again.
document.fonts?.addEventListener?.('loadingdone', () => refresh());      // drawn with a standard font until these arrive
P.refreshInk(); addEventListener('themechange', () => { P.refreshInk(); refresh(); canvas.wires.update(); syncPanel(); });
const whyPanel = explainPanel({ canvas, say, phone, verdict: (c) => (c.my && S.res ? H.verdict(c.q.id, c.my) : null), title: (id) => VIEWS.find((q) => q.id === id).title, can: (id) => { const q = VIEWS.find((k) => k.id === id); return !loaded(q.kind) || !loaded(q.of || q.kind) ? 'This recording has nothing for it.' : q.lack(); }, add: (id) => { canvas.add(id); } });
const look = lookPanel({ canvas, say, reach: P.rmax }), tune = tunePanel({ canvas, relevant });
const themed = themes({ menu: document.querySelector('.theme-menu'), did: canvas.did, say, before() { sheet(); closeGallery(); }, room: () => canvas.see(), back: () => canvas.settle() });
$('unit').onchange = (e) => all.unit(+e.target.value); $('mate').onchange = (e) => all.mate(+e.target.value);
for (const k of ['lif', 'after', 'group']) $('m-' + k).onchange = (e) => { S.opt = { ...S.opt, [k]: e.target.checked, ...(k === 'lif' && !e.target.checked && { after: false }) }; S.hand = null; refresh(); wantModel(); };
for (const k of Object.keys(KNOBS)) { $('m-' + k).oninput = (e) => { $(`m-${k}-out`).textContent = +e.target.value + KNOBS[k]; }; $('m-' + k).onchange = (e) => { const p = S.hand || W.settings(S); if (!p) return; S.hand = { ...p, [k]: +e.target.value }; modelSide(); wantModel(); }; }
$('m-fit').onclick = () => { S.hand = null; modelSide(); wantModel(); };
$('ev').onchange = (e) => all.ev(e.target.value); $('chan').onchange = (e) => all.chan(+e.target.value); $('region').onchange = (e) => all.region(+e.target.value); $('elec').onchange = (e) => all.elec(+e.target.value);
$('time').oninput = (e) => { if (playing) stop(); setTime(+e.target.value); }; $('play').onclick = play;
for (const id of ['lo', 'hi', 'kind', 'gsr', 'eeg_lo', 'eeg_hi', 'reref', 'offset', 'density', 'group', 'line', 'evgroup', 'evoff', 'evfrom', 'evto', 'evbase', 'evreject', 'motion']) $(id).addEventListener('change', later);
$('density').oninput = () => { $('density-out').textContent = $('density').value + '%'; };
function openDialog() { $('data-menu').open = false; sheet(); listFiles(); $('open-dialog').showModal(); }
$('open-btn').onclick = openDialog; $('od-cancel').onclick = () => $('open-dialog').close(); $('od-go').onclick = openFiles; $('files').onchange = (e) => { addFiles(e.target.files); e.target.value = ''; };
$('s-neurons').onclick = () => sample('neurons'); $('s-scan').onclick = () => sample('scan'); $('s-messy').onclick = () => sample('messy'); $('s-lab').onclick = openLab; for (const k of ['seconds', 'dt', 'seed']) $(`lab_${k}`).onchange = () => { if (k === 'seed') $('lab_seed').value = Math.max(1, Math.min(9999, Math.round(+$('lab_seed').value) || 1)); wantLab(); }; $('lab-again').onclick = () => { $('lab_seed').value = +$('lab_seed').value % 9999 + 1; wantLab(); };
$('add-btn').onclick = () => ($('gallery').hidden ? openGallery() : closeGallery()); $('gallery-close').onclick = closeGallery; $('find').oninput = gallery;
$('tidy').onclick = () => { $('arrange-menu').open = false; sheet(); canvas.tidy(); }; $('clear').onclick = () => { $('arrange-menu').open = false; sheet(); canvas.clear(); };
for (const t of [$('drop'), document.body]) { t.addEventListener('dragover', (e) => e.preventDefault()); t.addEventListener('drop', (e) => { e.preventDefault(); e.stopPropagation(); if (!e.dataTransfer.files.length) return; if (!$('open-dialog').open) openDialog(); addFiles(e.dataTransfer.files); }); }
document.addEventListener('click', (e) => { if (!e.target.isConnected) return; document.querySelectorAll('details.menu[open]').forEach((d) => { if (!d.contains(e.target)) d.open = false; }); });     // a button that redrew its own menu is already gone
document.addEventListener('keydown', (e) => { if (e.key !== 'Escape') return; if (document.body.dataset.sheet) return sheet(); if (canvas.big) canvas.enlarge(canvas.big); else if (!$('open-dialog').open) closeGallery(); document.querySelectorAll('details.menu[open]').forEach((d) => { d.open = false; }); });

// -------------------------------------------------------------- workspaces
// Several named canvases for each kind of recording. The open one's layout is where it always was, in the canvas's own storage.
const SPACES = 'neurobridge.spaces.v1', knownViews = [...VIEWS.map((q) => q.id), 'from-neu', 'from-fmri', 'from-eeg', 'from-events'], stored = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
let spaces = Y.cleanSpaces(stored(SPACES), knownViews), panels = Y.cleanPanels(stored('neurobridge.panels')); const keepIt = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage blocked: it still works, just isn't remembered */ } };
const space = () => (canvas.kind ? (spaces[canvas.kind] ??= Y.first()) : null), nowSpace = () => { const s = space(); return s?.list.find((w) => w.id === s.now); }, saveSpaces = () => { keepIt(SPACES, spaces); spaceMenu(); };
const FIELD = { evfrom: 'evfrom', evto: 'evto' }, sideNow = () => Object.fromEntries(Object.keys(Y.SETTINGS).map((k) => { const e = $(FIELD[k] || k); return [k, e.type === 'checkbox' ? e.checked : e.tagName === 'SELECT' ? e.value : +e.value]; }));
function sideSet(v) { for (const [k, x] of Object.entries(Y.cleanSettings(v))) { const e = $(k); if (e.type === 'checkbox') e.checked = x; else e.value = x; } $('density-out').textContent = $('density').value + '%'; }
// Puts the open workspace away, then opens another
function openSpace(id) { const s = space(), was = nowSpace(), to = s.list.find((w) => w.id === id); if (!to || to === was) return; Object.assign(was, { layout: canvas.saved, settings: sideNow(), panels: { ...panels } }); s.now = id; if (Object.keys(to.settings).length) sideSet(to.settings); setPanels(to.panels); closePanel(false); closeGallery(); known = []; canvas.swap(to.layout); to.layout = null; saveSpaces(); analyse(false); say(`${to.name} is open`); }
function addSpace(name, layout, set, pan) { const s = space(); if (s.list.length >= Y.MOST) return void say(`That’s ${Y.MOST} workspaces, the most it keeps. Delete one first.`); const w = { id: Y.newId(s), name: Y.newName(s, name), layout: layout || { items: [], groups: {}, stack: [], look: null, print: null }, settings: set || sideNow(), panels: pan || { ...panels } }; s.list.push(w); openSpace(w.id); return w; }
function renameSpace() { const w = nowSpace(), box = $('space-list'), i = el('input', { type: 'text', value: w.name, maxLength: 40, ariaLabel: 'Name of this workspace' }), done = (ok) => { if (ok) { const n = Y.cleanName(i.value), s = space(); if (n && n !== w.name) { w.name = '\u0000'; w.name = Y.newName(s, n); } } saveSpaces(); $('space-menu').querySelector('summary').focus(); }; $('space-menu').open = true; box.replaceChildren(i, el('button', { type: 'button', textContent: 'Save this name', onclick: () => done(true) })); i.onkeydown = (e) => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); done(true); } else if (e.key === 'Escape') done(false); }; i.focus(); i.select(); }
function removeSpace() { const s = space(), w = nowSpace(); if (s.list.length < 2) return say('This is the only workspace, so it stays. Clear the canvas to empty it.'); const gone = { ...w, layout: canvas.saved, settings: sideNow(), panels: { ...panels } }, next = s.list[Math.max(0, s.list.indexOf(w) - 1)] === w ? s.list[1] : s.list[Math.max(0, s.list.indexOf(w) - 1)]; openSpace(next.id); s.list = s.list.filter((k) => k !== w); saveSpaces(); say(`${gone.name} deleted`, 'Undo', () => { s.list.push(gone); openSpace(gone.id); }); }
function sendSpace() { const w = nowSpace(), f = Y.toFile({ name: w.name, kind: canvas.kind, layout: canvas.saved, settings: sideNow(), panels }, S.opened?.names || []); save(`${w.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'workspace'}.neurobridge-workspace.json`, f.text, 'application/json'); say(f.left ? `Saved. ${f.left} title${f.left === 1 ? '' : 's'} or note${f.left === 1 ? '' : 's'} looked like a file name or a web address, so ${f.left === 1 ? 'it was' : 'they were'} left out.` : 'Saved. It holds the layout and settings only, nothing from your recording.'); }
const spaceFile = el('input', { type: 'file', accept: '.json,application/json', hidden: true, id: 'space-file' }); document.body.append(spaceFile);
spaceFile.onchange = async () => { const f = spaceFile.files[0]; spaceFile.value = ''; if (!f) return; try { if (f.size > 3e5) throw new Error('That file is too big to be a workspace.'); takeSpace(Y.fromFile(await f.text(), knownViews)); } catch (e) { note(e.message); } };
const codeCame = (n) => note(`${n === 1 ? 'One module' : `${n} modules`} in it ${n === 1 ? 'holds' : 'hold'} code that someone wrote. None of it has run, and none will until you read it and press Run on it.`);
function takeSpace(w) {
  if (w.kind === canvas.kind) { const n = addSpace(w.name, { ...w.layout, print: null }, w.settings, w.panels); if (n) say(`${n.name} opened: ${w.modules} module${w.modules === 1 ? '' : 's'} and ${w.cables} cable${w.cables === 1 ? '' : 's'}.`); if (n && w.code) codeCame(w.code); return; }
  const s = (spaces[w.kind] ??= Y.first()); if (s.list.length >= Y.MOST) return void say('There are too many workspaces for that kind of recording. Delete one first.'); const n = Y.newName(s, w.name); s.list.push({ id: Y.newId(s), name: n, layout: { ...w.layout, print: null }, settings: w.settings, panels: w.panels }); saveSpaces(); note(`${n} is for ${Y.KINDS[w.kind]}. It’s kept, and will be under Workspace when you open one.${w.code ? ' It holds code that someone wrote. None of it will run until you read it and press Run.' : ''}`);
}
// Where the settings and the lists sit
function setPanels(p) { panels = Y.cleanPanels(p); const C = document.body.classList; C.toggle('side-right', panels.side === 'right'); C.toggle('lists-left', panels.lists === 'left'); C.toggle('side-off', panels.hidden); C.toggle('bar-off', !panels.bar); keepIt('neurobridge.panels', panels); showTab(); }
const showTab = () => { $('side-show').hidden = !panels.hidden || document.body.classList.contains('plain'); }, movePanel = (patch) => { setPanels({ ...panels, ...patch }); spaceMenu(); };
const PANEL_ACTS = () => [['Settings on the right', panels.side === 'right', () => movePanel({ side: panels.side === 'right' ? 'left' : 'right' })], ['Lists and panels on the left', panels.lists === 'left', () => movePanel({ lists: panels.lists === 'left' ? 'right' : 'left' })], ['Hide the settings', panels.hidden, () => movePanel({ hidden: !panels.hidden })], ['Hide the bottom bar', !panels.bar, () => movePanel({ bar: !panels.bar })]];
function spaceMenu() {
  const s = space(), box = $('space-list'), menu = $('space-menu'); if (!s) return; menu.querySelector('summary').textContent = nowSpace().name === 'Main' && s.list.length === 1 ? 'Workspace' : nowSpace().name; const at = [...box.querySelectorAll('button')].indexOf(document.activeElement);
  const b = (t, d, fn, on, stay) => { const n = el('button', { type: 'button', onclick: () => { if (!stay) { menu.open = false; sheet(); } fn(); } }, el('b', { textContent: t }), ...(d ? [el('span', { textContent: d })] : [])); if (on !== undefined) n.setAttribute('aria-pressed', String(!!on)); return n; };
  box.replaceChildren(...s.list.map((w) => { const n = b(w.name, w.id === s.now ? 'open now' : `${(w.layout?.items || []).filter((i) => !i.view.startsWith('from-')).length} modules`, () => openSpace(w.id), w.id === s.now); n.dataset.space = w.id; return n; }), el('hr'), b('New workspace', 'an empty canvas', () => addSpace('Workspace')), b('Copy this one', '', () => addSpace(nowSpace().name, structuredClone(canvas.saved))), b('Rename', '', renameSpace, undefined, true), ...(s.list.length > 1 ? [b('Delete this one', '', removeSpace)] : []), b('Export', 'the layout and settings, never your data', sendSpace), b('Import', 'a workspace file from someone', () => spaceFile.click()), el('hr'), ...(phone() ? [] : PANEL_ACTS().map(([t, on, fn]) => b(t, '', fn, on, true))));
  if (at >= 0) box.querySelectorAll('button')[at]?.focus();
}
setPanels(panels); $('side-move').onclick = () => { movePanel({ side: panels.side === 'right' ? 'left' : 'right' }); $('side-move').focus(); }; $('side-hide').onclick = () => { movePanel({ hidden: true }); $('side-show').focus(); }; $('side-show').onclick = () => { movePanel({ hidden: false }); $('side-hide').focus(); };
document.querySelector('.side-head').onpointerdown = (e) => { if (e.button || e.target.closest('button')) return; const go = (m) => { const right = m.clientX > innerWidth / 2; if (right !== (panels.side === 'right') && Math.abs(m.clientX - innerWidth / 2) > 40) movePanel({ side: right ? 'right' : 'left' }); }, up = () => { removeEventListener('pointermove', go); removeEventListener('pointerup', up); removeEventListener('pointercancel', up); }; e.preventDefault(); addEventListener('pointermove', go); addEventListener('pointerup', up); addEventListener('pointercancel', up); };

// ------------------------------------------------------------- commands
const shortcuts = () => { sheet(); closeGallery(); openKeys({ keys, from: $('cmd-btn'), gone: () => canvas.settle(), did: keyWords }); };
function keyWords() { $('cmd-btn').querySelector('kbd').textContent = keys.label('commands'); $('cmd-btn').setAttribute('aria-label', `Search everything${keys.label('commands') ? ` (${keys.label('commands')})` : ''}`); canvas.relabel(); }
// Runs one of the shortcuts' actions. Gives back whether there was anything to do
const DO = { commands: () => commands.open(), add: () => S.info && ($('gallery').hidden ? openGallery() : closeGallery()), side: () => (phone() ? sheet('side') : movePanel({ hidden: !panels.hidden })), foot: () => movePanel({ bar: !panels.bar }), play: () => !document.querySelector('.wb-time').hidden && play() };
function everything() {
  const out = [], any = !!S.info && !!S.res, need = 'Open a recording first', add = (group, name, run, more = {}) => out.push({ group, name, do: run, ...more }), picked = any ? canvas.chosen() : [], cards = any ? [...canvas.cards.values()] : [];
  for (const k of KEYS) { if (k.id === 'commands') continue; const own = !!DO[k.id], few = k.group === 'Selected modules' && !picked.length; add('Actions', k.name, () => (own ? DO[k.id]() : canvas.act(k.id, picked)), { key: keys.label(k.id), top: ['add', 'undo', 'fit', 'side'].includes(k.id), off: !any && k.id !== 'side' ? need : few ? 'Select a module first' : '' }); }
  add('Actions', 'Open your files', openDialog, { top: true, words: 'data load nwb edf bids import recording' }); add('Actions', 'Open the simulated neurons', () => sample('neurons'), { words: 'data sample example spikes' }); add('Actions', 'Open the simulated messy EEG', () => sample('messy'), { words: 'data sample example blink artifact clean' }); add('Actions', 'Open the simulated fMRI and EEG', () => sample('scan'), { words: 'data sample example scan brain' });
  add('Actions', 'Clear the canvas', () => canvas.clear(), { off: any ? '' : need }); add('Actions', 'Shortcuts', shortcuts, { top: true, words: 'keyboard keys change hotkeys', about: 'See and change them' }); add('Actions', 'Show or hide cables', () => $('views').parentElement.querySelector('.float.right [aria-label="Show or hide cables"]')?.click(), { off: any && canvas.items.length ? '' : need });
  for (const [t, on, fn] of PANEL_ACTS()) add('Actions', on ? `${t}: turn off` : t, fn, { words: 'panel move side layout' });
  for (const c of cards) add('Go to a module', c.name, () => canvas.go(c.id), { about: detail(c), boost: 1 });
  if (any) for (const q of VIEWS) if (loaded(q.kind) && loaded(q.of || q.kind)) add('Add a view', q.title, () => { canvas.add(q.id); closeGallery(); }, { about: q.ask, words: q.help, off: q.lack() });
  for (const c of cards) { for (const t of Object.values(T_.TUNE[c.q.id] || {})) if (relevant(c, t)) add('Module settings', `${t.label}: ${c.name}`, () => { closeGallery(); tune.open(c); document.querySelector('.panel .find').value = t.label; document.querySelector('.panel .find').dispatchEvent(new Event('input')); }, { about: t.about, words: 'settings analysis' }); add('Module settings', `Appearance of ${c.name}`, () => { closeGallery(); look.open(c); }, { words: 'look title color colour chart style axis log bars line legend note' }); }
  for (const l of $('side').querySelectorAll('label')) { const e = l.control; if (!e || !l.textContent.trim()) continue; const name = [...l.childNodes].filter((n) => n.nodeType === 3 || n.tagName !== 'OUTPUT').map((n) => (n.nodeType === 3 ? n.textContent : ['SELECT', 'INPUT'].includes(n.tagName) ? '' : n.textContent)).join(' ').trim(), box = e.closest('details, section'), away = e.closest('[hidden]'); add('Side panel', name, () => { if (phone()) sheet('side'); else if (panels.hidden) movePanel({ hidden: false }); for (let d = e.closest('details'); d; d = d.parentElement.closest('details')) d.open = true; e.focus(); }, { about: box?.querySelector('summary, h2')?.textContent.trim() || '', off: !any ? need : away ? 'Add a view that uses it first' : '' }); }
  if (any) for (const w of space().list) add('Workspaces', w.name, () => openSpace(w.id), { words: 'workspace switch open', off: w.id === space().now ? 'Open now' : '' }); for (const [t, fn, about] of [['New workspace', () => addSpace('Workspace'), 'An empty canvas'], ['Copy this workspace', () => addSpace(nowSpace().name, structuredClone(canvas.saved))], ['Rename this workspace', renameSpace], ['Delete this workspace', removeSpace], ['Export this workspace', sendSpace, 'The layout and settings, never your data'], ['Import a workspace', () => spaceFile.click()]]) add('Workspaces', t, fn, { about, off: any ? '' : need });
  const T = globalThis.neuroTheme; for (const [k, t] of [['auto', 'Match my computer'], ['dark', 'Dark'], ['light', 'Light']]) add('Theme', t, () => T.setMode(k), { words: 'theme mode', off: T.pick === k ? 'In use' : '' }); for (const [id, t] of [...Object.entries(T.LOOKS), ...T.mine.map((m) => [m.id, m.name])]) add('Theme', t, () => T.choose(id), { words: 'theme color colour', off: T.use === id ? 'In use' : '' }); add('Theme', 'Edit this theme', () => { closeGallery(); themed.editor($('cmd-btn')); }, { words: 'colors text size fonts' });
  if (any && S.res) exportMenu();
  if (any) for (const b of $('export-list').querySelectorAll('button')) add('Export', b.querySelector('b').textContent, () => b.click(), { about: b.querySelector('span').textContent, words: 'export save download csv' });
  return out;
}
const commands = createCommands({ all: everything }); $('cmd-btn').onclick = () => { sheet(); commands.open(); };
document.addEventListener('keydown', (e) => {
  const id = keys.find(e); if (!DO[id] || e.defaultPrevented) return; if (id === 'commands') { if (document.querySelector('dialog[open]:not(.cmd), .cover:not([hidden])')) return; e.preventDefault(); closeMenu(); return commands.open(); }
  if (document.querySelector('dialog[open], .cover:not([hidden]), .pop') || e.target.closest?.('input:not([type=range]):not([type=checkbox]):not([type=color]):not([type=radio]), select, textarea') || document.activeElement?.closest?.('details[open].menu')) return; e.preventDefault(); DO[id]();
});
keyWords();

if (innerWidth <= 860) $('set-fmri').open = false;
// Phones: the side panel ("side") and the menus ("more") open as sheets at the bottom of the screen
let from; function sheet(which = '') { const was = document.body.dataset.sheet || ''; if (was === which) return; closeMenu(); document.body.dataset.sheet = which; if (which) { from = document.activeElement; $(`${which}-done`).focus(); } else if (from?.isConnected) from.focus({ preventScroll: true }); }
$('more-btn').onclick = () => sheet('more'); $('dock-set').onclick = () => sheet('side'); $('side-done').onclick = $('more-done').onclick = $('shade').onclick = () => sheet();
$('dock-add').onclick = () => openGallery(); $('dock-undo').onclick = () => canvas.undo(); document.addEventListener('canvas:undo', (e) => { $('dock-undo').disabled = !e.detail; });
// Python starts loading straight away, so it's usually ready by the time something is chosen
const cover = (t, m) => { $('cover-title').textContent = t; $('cover-text').textContent = m; $('cover').hidden = false; };
const ready = (async () => {
  const [{ engine: en, native }] = await Promise.all([startEngine((m) => { $('cover-text').textContent = m; }), loadPairs(), loadModel(), Promise.race([Promise.all(['', 'bold '].map((b) => document.fonts?.load(b + P.FONT))).catch(() => {}), new Promise((ok) => setTimeout(ok, 1500))])]);
  engine = en; S.runs = createRuns((n, a) => engine.call(n, a)); $('engine-note').textContent = native ? 'Analysis is running in Python on this computer.' : 'Analysis is running in Python inside this page.';
})();
ready.catch((e) => console.error(e));
const failed = (e) => { cover('The workbench couldn’t start', e.message); $('cover').classList.add('stopped'); };
async function sample(kind) {
  $('data-menu').open = false; sheet(); cover('Getting ready', engine ? 'Making the simulated recording…' : 'Loading Python. The first time takes a little longer.');
  try { await ready; } catch (e) { return failed(e); }
  $('cover-text').textContent = 'Making the simulated recording…';
  try { S.opened = null; S.made = kind; await show(await engine.call('load_sample', { kind })); } catch (e) { console.error(e); note(e.message); } finally { $('cover').hidden = true; }
}
start();
const asked = new URLSearchParams(location.search).get('sample'); if (['neurons', 'scan', 'messy'].includes(asked)) sample(asked); else if (asked === 'lab') openLab();
window.__wb = S;
