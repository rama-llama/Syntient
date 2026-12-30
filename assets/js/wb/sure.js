// How sure are we? One plain answer for every view. The statistics come from python/neurobridge/sure.py;
// this file turns them into words.
//   level: yes (the data settle it), no (they don't), none (looked, found nothing), raw (as recorded), rough (no number possible)
import { ci, num, pval, samples, scalp } from './panels.js?v=6';
import * as U from './neurons.js?v=6';
import * as W from './model-views.js?v=6';

export const LEVEL = { yes: ['✓', 'Clear'], no: ['~', 'Not clear'], none: ['○', 'Nothing found'], raw: ['●', 'As recorded'], rough: ['?', 'Rough guide'], wait: ['…', 'Working it out'] };
let S;
export function connect(state) { S = state; S.sure = {}; }
const answer = (level, say, why) => ({ level, say, why }), WAIT = answer('wait', '', ''), WARN = 'Finding nothing isn’t proof that nothing is there. A small effect needs more data to show up.';
const span = (q, d = 1, k = 1) => `${num(q.lo * k, d)} to ${num(q.hi * k, d)}`, pct = (x, d = 0) => `${num(x * 100, d)}%`, plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

// Which calculation each view waits for, and what makes an answer out of date
const FROM = { neu: ['raster', 'response', 'tuning', 'rate', 'gaps', 'rhythm', 'shape', 'types'], pop: ['population'], net: ['brain', 'matrix', 'strongest', 'ring', 'slices'], eeg: ['spectro', 'scalp', 'psd', 'brain'] };
const CALL = { neu: ['neuron_sure', () => ({ unit: S.unit, group: S.res.neu.trials ? S.res.settings.group : null })], pop: ['population_sure', () => ({})], net: ['network_sure', () => ({})], eeg: ['eeg_sure', () => ({})] };
const part = { neu: 'neu', pop: 'neu', net: 'fmri', eeg: 'eeg' };
const key = (k) => `${S.version}${k === 'neu' ? ',' + S.unit : ''}`;
export const got = (k) => (S.sure[k]?.key === key(k) ? S.sure[k].v : null);
// Fetches whatever the views on the canvas need, one at a time, then says which views to redraw
export async function update(call, has, show) {
  for (const k of Object.keys(FROM)) {
    if (!S.res?.[part[k]] || !has(...FROM[k]) || got(k)) continue;
    const id = key(k), info = S.info, [name, args] = CALL[k], v = await call(name, args()); if (info !== S.info) return;
    S.sure[k] = { key: id, v }; show(FROM[k]);
  }
}

// A share, with its 95% interval (Wilson)
export function share(k, n) { const z = 1.959964, p = k / n, d = 1 + z * z / n, m = (p + z * z / (2 * n)) / d, h = z / d * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)); return { value: p, lo: Math.max(0, m - h), hi: Math.min(1, m + h) }; }
// A short window holds few independent samples, so its correlations are loose
export const linkRange = (r, i, j) => ci(r, samples(i, j, S));

const me = () => S.info.neu.names[S.unit], region = () => S.info.fmri.names[S.region], rhythmName = () => S.res.eeg.bands[S.band].name, lead = () => S.info.eeg.names[S.elec];
const pairWhy = 'The p values are adjusted for testing every pair. Slow waves carry most of a scan, so it holds fewer independent samples than images. The count behind each pair comes from how strong each wave is in those two regions. On made-up scans with no real links, this showed at least one false link in 2 to 9 scans out of 100.';
const again = (n) => `New scans were made ${n} times by drawing this scan’s slow waves again at random, and the whole analysis was repeated on each. This covers noise within this scan. It says nothing about other people or other days.`;

const BACK = 'Links picked for being strong were partly lucky, and this allows for that: it compares two halves of the scan to see how much is noise. On pairs of made-up scans, the share it expected was within about 5 percentage points of what happened. This covers noise within this scan, not other people or other days.';

function coupled() {
  const c = S.res.coupling, nc = c.r.shape[1], n = c.r.shape[2], at = (S.band * nc + S.elec) * n + S.region, r = c.r[at], e = ci(r, c.neff[at]), q = c.q[at];
  return answer(q < 0.05 ? 'yes' : 'none', `${lead()} ${rhythmName().toLowerCase()} and this region: r = ${num(r)}${e ? `, 95% interval ${num(e[0])} to ${num(e[1])}` : ''}, adjusted p ${pval(q)}.`, `The p value is adjusted for every rhythm, electrode and region. The interval isn’t, so a link picked for being strong will look stronger than it is. ${q < 0.05 ? 'A link doesn’t say which causes which.' : WARN}`);
}
function net(fn) { const q = got('net'); return q ? fn(q, S.res.fmri) : WAIT; }
function linksHere(q, f) {
  const n = f.net.length; if (S.region < 0) return answer('raw', 'Choose a region.', '');
  if (!q.q) { let k = 0, all = 0; for (let j = 0; j < n; j++) if (f.adjacency[S.region * n + j]) { all++; k += q.keep[S.region * n + j]; } return answer(all && k >= 0.8 * all ? 'yes' : 'no', all ? `Of ${plural(all, 'link')} kept for ${region()}, expect about ${num(k, 0)} to be among the strongest again in another scan.` : `No link to ${region()} is among the strongest.`, `Partial correlation has no simple interval. ${BACK}`); }
  let k = 0; for (let j = 0; j < n; j++) k += j !== S.region && q.q[S.region * n + j] < 0.05;
  return answer(k ? 'yes' : 'none', `${k} of ${n - 1} links to ${region()} are clearer than chance.`, `${pairWhy} The strongest links were picked for being strong, so their true size is probably a little smaller.`);
}
function inWindow() { const e = linkRange(0.5), s = Math.round(S.win.end - S.win.start); return answer('rough', `Only ${s} seconds of data${e ? `: a correlation of 0.50 here could be anything from ${num(e[0])} to ${num(e[1])}` : ''}.`, 'Short windows are noisy, so squares change from moment to moment even when the brain’s connections don’t. Don’t read a change between two windows as real without a separate test.'); }

const VERDICT = {
  raster() { const q = got('neu'); return q ? answer('raw', `${plural(q.spikes, 'spike')} from ${me()}. Nothing here is estimated.`, `The doubt is in the sorting, which happened before this file was made. ${pct(q.short.value, 2)} of this neuron’s gaps are too short for one neuron (95% interval ${span(q.short, 2, 100)}%). Spikes that were missed can’t be seen here at all.`) : WAIT; },
  cells() {
    const r = S.res.neu, st = S.info.neu.start; let over = 0, open = 0; r.short.forEach((v, u) => { const n = st[u + 1] - st[u] - 1, q = share(Math.round(v * n), n); if (q.lo > 0.005) over++; else if (q.hi > 0.005) open++; });
    return answer(open ? 'no' : 'yes', `${over ? plural(over, 'neuron') : 'No neuron'} clearly over the 0.5% short-gap line, ${open} too close to call.`, 'The ± after each rate is a 95% interval, from how much the rate differs between 20 equal stretches of the recording. Neurons with few spikes are often too close to call. Few short gaps doesn’t prove a unit is one neuron: two quiet neurons mixed together rarely collide.');
  },
  response() {
    const q = got('neu'); if (!q) return WAIT; const c = q.change; if (!c) return answer('rough', 'No pause before trials to compare with.', 'The band covers each moment by itself. With this many moments, a few will fall outside it by luck.');
    const yes = c.lo > 0 || c.hi < 0; return answer(yes ? 'yes' : 'none', yes ? `Fires ${num(Math.abs(c.value), 1)} ${c.value > 0 ? 'more' : 'fewer'} spikes per second during trials (95% interval ${num(Math.min(Math.abs(c.lo), Math.abs(c.hi)), 1)} to ${num(Math.max(Math.abs(c.lo), Math.abs(c.hi)), 1)}).` : `No clear change during trials (95% interval ${span(c)} spikes per second).`, `Compares each of ${c.trials} trials, of every kind, with the moment just before it. A neuron that goes up for one kind of trial and down for another can average out to nothing, so check “All” too. The band in the view covers each moment by itself, so a few moments will fall outside it by luck.`);
  },
  tuning() {
    const q = got('neu'), t = S.res.neu.tuning, L = S.res.neu.trials.labels; if (!q) return WAIT; if (!(t.q[S.unit] < 0.05)) return answer('none', `No preference beyond chance (adjusted p ${pval(t.q[S.unit])}).`, `The condition labels were shuffled 500 times, and p is adjusted for testing every neuron. ${WARN}`);
    const f = q.favourite, sure = f.share >= 0.95; return answer(sure ? 'yes' : 'no', sure ? `${L[f.best]} came out on top in ${pct(f.share)} of repeats.` : `It has a preference, but which one isn’t settled: ${L[f.best]} won ${pct(f.share)} of repeats, ${L[f.rival]} ${pct(f.rival_share)}.`, 'Trials were drawn again at random 1,000 times, and this counts how often each condition had the highest rate. 95% or more is called clear. That is separate from whether there is any preference at all, which the p value answers.');
  },
  rate() {
    const q = got('neu'); if (!q) return WAIT; const d = q.drift; if (!d) return answer('rough', 'The recording is too short to check for drift.', 'At least 150 seconds are needed. The band shows the 95% interval at each moment.');
    const yes = d.p < 0.05; return answer(yes ? 'yes' : 'none', `${yes ? 'It drifts' : 'No drift beyond chance'}: ${num(d.low, 1)} to ${num(d.high, 1)} spikes per second across ${Math.round(d.seconds)}-second stretches (p ${pval(d.p)}).`, `The band is the 95% interval at each moment. For drift, 10-second pieces were shuffled 1,000 times to see how different long stretches get by luck. On made-up steady neurons with quick ups and downs, this wrongly says “drifts” about 6 to 8% of the time. Average rate: ${num(q.rate.value, 1)} (${span(q.rate)}). ${yes ? 'Drift can come from the brain or from the probe moving.' : WARN}`);
  },
  population() { const t = got('pop'); if (!t) return WAIT; const q = t.together; if (!q) return answer('rough', 'Needs at least two active neurons.', ''); const yes = q.p < 0.05; return answer(yes ? 'yes' : 'none', yes ? `They rise and fall together: average correlation ${num(q.r)}, where chance gives ${num(q.lo)} to ${num(q.hi)}.` : `No shared ups and downs beyond chance (average correlation ${num(q.r)}, p ${pval(q.p)}).`, `Each neuron’s trace was slid by a random amount 300 times to see what chance gives. ${yes ? 'If trials drive the neurons, that alone makes them move together. It doesn’t mean they’re connected.' : WARN}`); },
  path() {
    const q = S.path; if (!q || q.key !== `${S.version}`) return WAIT; if (!q.apart) return answer('rough', 'Too few trials to check.', 'Every condition needs at least two trials.');
    const a = Math.min(...q.agree), far = q.apart.filter((v) => v > 2).length, n = q.apart.length, steady = a > 0.7;
    return answer(steady && (!n || far === n) ? 'yes' : 'no', !steady ? `Two halves of the trials disagree (r as low as ${num(a)}), so the shape could be noise.` : n ? `${far} of ${n} pairs of paths are clearly apart.` : `Two halves of the trials agree (r = ${num(a)} or better).`, 'The pale tube around each path is where noise alone could move it, about 95% of the time. It comes from comparing two halves of the trials. Two paths count as apart when the distance between them is over twice what noise gives. With nothing planted, distances reached 1.9 times.');
  },
  pair() { if (S.mate < 0 || S.mate === S.unit) return null; const d = U.pair.data(), yes = d.p < 0.05; return answer(yes ? 'yes' : 'none', yes ? `This timing is unlikely to be chance (p ${pval(d.p)}).` : `Chance explains this (p = ${pval(d.p)}).`, `Spikes were moved at random within 10 ms windows. 95% of shuffles stay inside the band at every delay at once. This p value is for this pair only: if you look through many pairs, about 1 in 20 will pass by luck, so trust “Possible connections” for searching. ${yes ? 'A third neuron driving both can look the same as a direct link.' : WARN}`); },
  links() { const d = U.links.data(), n = d.found.length; return answer(n ? 'yes' : 'none', n ? `${n} of ${d.tested.toLocaleString()} pairs pass after adjusting for testing them all.` : 'No pair passes after adjusting for testing them all.', `About 5% of the links shown are expected to be false. Real links are missed too: in the simulated sample, 4 of the 5 planted links are found. Weak links, and ones that reduce spikes, are the easiest to miss. ${n ? 'A link is a pattern in timing, not proof of a synapse.' : ''}`); },
  gaps() { const q = got('neu'); if (!q) return WAIT; const s = q.short, over = s.lo > 0.005, under = s.hi < 0.005; return answer(over || under ? 'yes' : 'no', `${over ? 'Too many short gaps for one neuron' : under ? 'Few enough short gaps for one neuron' : 'Too close to call'}: ${pct(s.value, 2)}, 95% interval ${span(s, 2, 100)}%.`, 'The line is 0.5% of gaps under 1.5 ms. Shading on the bars is a 95% interval for each, from how much 20 stretches of the recording differ. Passing doesn’t prove it’s one neuron: two quiet neurons mixed together rarely collide.'); },
  rhythm() { const q = got('neu'); if (!q) return WAIT; const r = q.rhythm; if (!r) return answer('rough', 'Too little data to check for a rhythm.', 'At least 100 spikes and 10 seconds are needed.'); const yes = r.p < 0.05; return answer(yes ? 'yes' : 'none', yes ? `A rhythm near ${num(r.hz, 0)} Hz, ${pct(r.height - 1)} above its surroundings (adjusted p ${pval(r.p)}).` : 'No rhythm from 6 to 70 Hz stands out.', `Looks for a peak in how strongly the neuron repeats at each speed, and p is adjusted for every speed tried. It’s strict, so bursts aren’t mistaken for a rhythm: it finds about 6 in 10 of the rhythms planted in the simulated sample. The scorecard’s rhythm check asks a different question, so they can disagree. Shading on the bars is a 95% interval for each. ${yes ? '' : WARN}`); },
  shape() { const q = got('neu'); if (!q) return WAIT; const p = q.peak; if (!p) return answer('rough', 'This file doesn’t say how much spikes vary, so there’s no interval.', 'The average may be exact or loose. Without the spread of the spikes there’s no way to tell.'); return answer(p.noise >= 2 ? 'yes' : 'no', `Peak ${num(p.value, 1)} µV, 95% interval ${num(Math.min(p.lo, p.hi), 1)} to ${num(Math.max(p.lo, p.hi), 1)}. It stands ${num(p.noise, 1)} times above the spread between spikes.`, 'The average is usually very exact, because it uses every spike. The band in the view is something else: how much single spikes differ. A peak under 2 times the spread is hard to separate from noise and neighbours, and is called not clear here.'); },
  types() {
    const q = got('neu'); if (!q) return WAIT; const w = q.width; if (!w) return answer('rough', `${me()}’s width can’t be measured.`, ''); const side = w.hi < 0.4 ? 'narrow' : w.lo > 0.4 ? 'broad' : null, near = S.res.neu.width.filter((v) => v !== null && Math.abs(v - 0.4) <= 1.5 * w.sample).length;
    return answer(side ? 'yes' : 'no', side ? `${me()} is ${side}: ${num(w.value)} ms, 95% interval ${span(w, 2)}.` : `${me()} is too close to the 0.4 ms line to call (${span(w, 2)} ms).`, `The interval covers noise in the average spike, and is never finer than one sample of the recording (${num(w.sample, 3)} ms). ${plural(near, 'neuron')} sit${near === 1 ? 's' : ''} right by the line. Being sure of the width isn’t being sure of the cell type: some excitatory neurons have narrow spikes too.`);
  },
  score() { if (!W.ready()) return WAIT; if (W.model.out.few) return answer('rough', 'Too few spikes to say.', ''); const o = W.model.out.score, bad = o.filter((c) => !c.ok).length; return answer(bad ? 'yes' : 'none', bad ? `${bad} of ${o.length} checks miss by more than the model’s own luck allows.` : `None of the ${o.length} checks catches the model out.`, 'Even the right model misses about 2.6% of checks, so one narrow miss is weak evidence and a dot far outside its bar is strong evidence. The bars cover luck between runs of the fitted model. They don’t cover doubt about the fitted settings. Passing everything doesn’t prove the neuron works this way.'); },
  twin() { if (!W.ready()) return WAIT; if (W.model.out.few || !W.model.out.trials) return answer('rough', 'Too few spikes to say.', ''); const d = W.twin.data(), n = d.lo.length; return outside(d.real.filter((v, i) => v < d.lo[i] || v > d.hi[i]).length, n, 0.05, 'moments'); },
  both() { if (!W.ready()) return WAIT; if (W.model.out.few) return answer('rough', 'Too few spikes to say.', ''); const d = W.both.data(), n = d.lo.filter((v, i) => v > 0 || d.hi[i] > 0 || d.real[i] > 0).length; return outside(d.real.filter((v, i) => v < d.lo[i] || v > d.hi[i]).length, n, 0.066, 'bars'); },
  volts() { if (!W.ready()) return WAIT; const o = W.model.out; if (o.few) return answer('rough', 'Too few spikes to say.', ''); const c = o.sims.map((s) => s.length); return answer('rough', `This voltage is the model’s. Nobody measured it. Runs gave ${Math.min(...c).toLocaleString()} to ${Math.max(...c).toLocaleString()} spikes, the recording ${o.real.length.toLocaleString()}.`, 'One run of many is drawn, and noise makes every run different. Several different sets of settings can fit the same spikes, so don’t read the leak time or noise as measurements of the real neuron.'); },

  brain() {
    if (!S.res.fmri) return VERDICT.scalp();
    if (S.map === 'now') return answer('raw', 'The filtered signal at this moment, as recorded.', 'One moment of one scan. Bright spots come and go by chance, and head movement or breathing can cause them too.');
    if (S.map === 'eeg' && S.res.coupling) { const c = S.res.coupling, [, nc, n] = c.r.shape, o = (S.band * nc + S.elec) * n; let k = 0; for (let i = 0; i < n; i++) k += c.q[o + i] < 0.05; return answer(k ? 'yes' : 'none', `${k} of ${n} regions track ${lead()} ${rhythmName().toLowerCase()} more than chance explains.`, `The p values are adjusted for every rhythm, electrode and region. ${k ? 'Regions with pale colours are probably chance.' : WARN}`); }
    if (S.map === 'net') return net((q, f) => { if (!q.stay) return answer('rough', 'Network names come from your atlas, not from this scan.', 'They were set by other studies, so this scan can’t confirm or reject them. The Connections view shows whether regions in a network really move together here.'); const on = [...q.stay.keys()].filter((i) => f.nets[f.net[i]] !== 'Ungrouped'), k = on.filter((i) => q.stay[i] >= 0.8).length; return answer(k >= 0.8 * on.length ? 'yes' : 'no', `${k} of ${on.length} regions stay with their group when the scan is redone.`, `${again(q.reps)} A region stays when it keeps more than half its group, at least 80% of the time. The number of groups isn’t a fact about the brain: it depends on how many links are kept.`); });
    if (S.map === 'hubs') return net((q) => { const k = q.hub.filter((v) => v >= 0.8).length; return answer(k >= q.hubs / 2 ? 'yes' : 'no', `${k} of the top ${q.hubs} hubs would likely still be hubs in another scan like this one.`, `${again(q.reps)} Betweenness is a fragile measure: moving a few links can change which regions come out on top.`); });
    if (S.map === 'strength' && S.res.settings.gsr) return answer('rough', 'With the whole-brain average removed, this is forced close to zero.', 'Subtracting the average signal makes every region’s connections add up to about nothing, whatever the brain was doing. Turn off “Remove the whole-brain average” to read this map.');
    if (S.map === 'strength') return net((q, f) => { const i = Math.max(S.region, 0), a = q.strength_lo[i], b = q.strength_hi[i]; return answer(a > 0 || b < 0 ? 'yes' : 'no', `${S.info.fmri.names[i]}: average connection ${num(f.strength[i])}, 95% interval ${num(a)} to ${num(b)}.`, `${again(q.reps)} If the interval includes zero, the region may have no overall leaning.`); });
    return S.win ? inWindow() : net(linksHere);
  },
  matrix() {
    if (S.win) return inWindow(); return net((q, f) => {
      if (!q.q) return answer(q.steady >= 0.8 ? 'yes' : 'no', `Expect about ${pct(q.steady)} of the strongest links to be among the strongest again in another scan.`, `Partial correlation has no simple interval. ${BACK}`);
      const n = f.net.length; let k = 0; for (let i = 0; i < n; i++) for (let j = 0; j < i; j++) k += q.q[i * n + j] < 0.05; const all = n * (n - 1) / 2; return answer(k ? 'yes' : 'none', `${k.toLocaleString()} of ${all.toLocaleString()} pairs (${pct(k / all)}) are clearer than chance.`, `${pairWhy} Pale squares are mostly the unclear ones. “Hide uncertain links” is looser: it blanks a square when its own 95% interval includes zero, without adjusting for the number of pairs.`);
    });
  },
  strongest: () => (S.win ? inWindow() : net(linksHere)),
  signal: () => (S.res.coupling && S.region >= 0 && S.elec >= 0 ? coupled() : answer('raw', 'The filtered signal, as recorded.', 'fMRI measures blood flow, not brain activity directly, and a single wiggle can be noise. Nothing in one trace can tell them apart.')),
  ring: () => net((q, f) => {
    const n = f.net.length, again = `about ${pct(q.steady)} would be among the strongest again`, why = `${BACK} When many links are about equally strong, luck picks which ones make the cut, so real links can drop out.`; let k = 0, all = 0;
    for (let i = 0; i < n; i++) for (let j = 0; j < i; j++) if (f.adjacency[i * n + j]) { all++; k += q.q ? q.q[i * n + j] < 0.05 : 0; }
    if (!all) return answer('none', 'No links to show.', WARN);
    return answer(q.steady >= 0.8 && (!q.q || k >= 0.95 * all) ? 'yes' : 'no', q.q ? `${k.toLocaleString()} of ${plural(all, 'link')} are clearer than chance. In another scan like this one, ${again}.` : `In another scan like this one, ${again}.`, `${why} ${q.q ? 'Links no clearer than chance are dashed.' : 'Links with less than an even chance of coming back are dashed.'}`);
  }),
  carpet() { const f = S.res.fmri, [n, nt] = f.ts.shape; let v = 0; for (let t = 0; t < nt; t++) { let m = 0; for (let i = 0; i < n; i++) m += f.ts[i * nt + t]; v += (m / n) ** 2 / nt; } return answer('rough', `${pct(v)} of the signal is shared by the whole brain. By luck it would be about ${pct(1 / n)}.`, 'A shared signal can be movement, breathing or real activity, and this view can’t tell which. Check the head movement numbers from whatever program cleaned the scan.'); },
  slices() { const b = VERDICT.brain(); return b === WAIT ? b : answer(b.level, `Colours: ${b.say}`, `The grey picture is the scan as recorded. ${b.why} The outlines are only as good as the match between the atlas and this person’s brain, which isn’t checked beyond a rough overlap.`); },

  spectro() {
    const q = got('eeg'); if (!q) return WAIT; const why = 'One square rests on a single 2-second look, so it can easily be several times too high or too low. Trust patches of many squares, not single ones.'; if (!q.change) return answer('rough', 'The recording is too short to check.', why);
    const at = S.band * S.info.eeg.names.length + S.elec, p = q.change.p[at], x = q.change.size[at], yes = p < 0.05; return answer(yes ? 'yes' : 'none', yes ? `${rhythmName()} at ${lead()} really comes and goes: ${num(x, 1)} times the wobble a steady signal shows (p ${pval(p)}).` : `${rhythmName()} at ${lead()} changes no more than a steady signal would.`, `${why} Even a perfectly steady signal looks patchy here, and this check allows for that. ${yes ? 'Blinks and muscles can cause changes too.' : WARN}`);
  },
  scalp() {
    if (S.scalp === 'fmri' && S.res.coupling && S.region >= 0) return coupled(); if (S.scalp === 'now') return answer('rough', 'Each colour rests on a single 2-second look, so it can be far off.', 'Switch to “Average” to see where the rhythm is strongest over the whole recording, with a proper check. Colours between electrodes are filled in, not measured.');
    const q = got('eeg'); if (!q) return WAIT; const s = q.strongest; if (!s) return answer('rough', 'The recording is too short to check.', ''); const nc = S.info.eeg.names.length, o = S.band * nc, V = scalp.values().out, t = s.top[S.band]; let k = -1; for (let i = 0; i < nc; i++) k += s.tied[o + i];
    return answer(k ? 'no' : 'yes', k ? `Strongest at ${S.info.eeg.names[t]}, but ${plural(k, 'other electrode')} can’t be told apart from it.` : `Clearly strongest at ${S.info.eeg.names[t]}.`, `The electrodes were compared across 20 stretches of the recording, adjusting for the number of electrodes. ${lead()}: ${num(V[S.elec], 1)} µV, 95% interval ${num(s.lo[o + S.elec], 1)} to ${num(s.hi[o + S.elec], 1)}. The strongest electrode still isn’t proof of where in the brain the rhythm starts.`);
  },
  traces: () => answer('raw', 'Voltages as recorded, after filtering.', 'Nothing here is estimated, but blinks, muscles and loose electrodes are recorded too. Subtracting the average of all electrodes, if that’s on, spreads a bad electrode’s noise to the others.'),
  psd() {
    const q = got('eeg'); if (!q) return WAIT; if (!q.spectrum) return answer('rough', 'The recording is too short to check.', 'At least 30 seconds are needed.'); const b = q.spectrum.peaks[S.band]; if (!b) return answer('rough', 'This rhythm is too close to the edge of the recording’s range to check.', '');
    const p = b.p[S.elec], yes = p < 0.05; return answer(yes ? 'yes' : 'none', yes ? `${rhythmName()} stands out at ${lead()}: a peak at ${num(b.hz[S.elec], 1)} Hz, ${num(b.height[S.elec], 1)} times its surroundings (adjusted p ${pval(p)}).` : `No ${rhythmName().toLowerCase()} peak at ${lead()}. The power there is just part of the slope.`, `The band is a 95% interval at each frequency, from how much ${q.spectrum.blocks} stretches of the recording differ. A peak has to beat the frequencies a third above and below it. p is adjusted for every frequency tried, but not for looking at every electrode. ${yes ? '' : WARN}`);
  },
};
function outside(k, n, luck, what) {
  const most = luck * n + 2 * Math.sqrt(luck * (1 - luck) * n), yes = k > most;
  return answer(yes ? 'yes' : 'none', `${k} of ${n} ${what} fall outside the band. Luck alone gives about ${Math.round(luck * n)}.`, `${yes ? 'So the model and the recording really differ.' : 'So nothing here separates the model from the recording. That isn’t proof the model is right.'} The band covers luck between runs, not doubt about the model’s settings. Neighbouring ${what} move together, so treat this count as approximate.`);
}

export function verdict(id) { if (!S.res) return null; const v = VERDICT[id]?.(); return v && { ...v, mark: LEVEL[v.level][0], name: LEVEL[v.level][1] }; }
export const covered = Object.keys(VERDICT);
export function csv(views) { const q = (s) => `"${String(s).replace(/"/g, '""')}"`; return 'view,question,answer,detail,what_it_rests_on\n' + views.map((x) => [x, verdict(x.id)]).filter(([, v]) => v && v.level !== 'wait').map(([x, v]) => [x.title, x.ask, v.name, v.say, v.why].map(q).join()).join('\n') + '\n'; }
