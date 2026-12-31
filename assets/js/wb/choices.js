// What each card looks at. A card keeps its own choices (card.set, saved with the layout), never in the shared state.
// A neuron, region, electrode or rhythm the card hasn't chosen follows the side panel. Anything else starts at its usual value.

import { cleanStyle } from './styles.js?v=27';
import { cleanLab } from './lab.js?v=27';
import { cleanChart, cleanOwn, cleanPicks } from './own.js?v=27';
import { TABS, cleanKinds, cleanLearner, cleanTable } from './learn.js?v=27';
import * as T from './tune.js?v=27';

// Where a module's data comes in (cables.js has the rules). keys: the choices that come with it, and what they're called where they come from.
export const PORT = { spikes: { kind: 'spikes', keys: { unit: 'unit' } }, mate: { kind: 'spikes', name: 'Second neuron', tone: 'mate', keys: { mate: 'unit' } }, trials: { kind: 'trials', keys: {} }, fmri: { kind: 'fmri', keys: { region: 'region' } }, eeg: { kind: 'eeg', keys: { elec: 'elec', band: 'band', moment: 'moment' } }, model: { kind: 'model', keys: { opt: 'opt' } }, type: { kind: 'type', keys: { cond: 'pickedType' } }, time: { kind: 'time', keys: {} }, events: { kind: 'events', keys: { ev: 'ev' } }, lfp: { kind: 'lfp', keys: { chan: 'chan', hz: 'hz' } },
  // any: this input takes several kinds of cable. A and B in Compare are each a trial type, a kind of event or a stretch of time
  a: { kind: 'either', any: ['type', 'events', 'time'], name: 'A', keys: {} }, b: { kind: 'either', any: ['type', 'events', 'time'], name: 'B', keys: {} }, versus: { kind: 'versus', keys: {} },
  // The simulation lab: what a neuron or a group takes in, where a synapse starts, and what the recorder records
  drive1: { kind: 'current', name: 'Input', keys: {} }, drive2: { kind: 'current', name: 'Second input', keys: {} }, syn1: { kind: 'synapse', name: 'Synapse', keys: {} }, syn2: { kind: 'synapse', name: 'Second synapse', keys: {} }, syn3: { kind: 'synapse', name: 'Third synapse', keys: {} }, pre: { kind: 'cells', name: 'Neurons it comes from', keys: {} }, ...Object.fromEntries([1, 2, 3, 4].map((k) => [`rec${k}`, { kind: 'cells', name: `Neurons to record${k > 1 ? ` (${k})` : ''}`, keys: {} }])),
  // Numbers into a chart, or into a module someone wrote. picks (choices): which of the other module's outputs each one takes
  ...Object.fromEntries([1, 2, 3, 4].map((k) => [`num${k}`, { kind: 'res1', any: ['res1', 'res2', 'res3', 'res4'], name: 'Numbers', keys: {} }])),
  // Machine learning: a table to learn from, what to tell apart, and which model
  feat: { kind: 'feat', name: 'Table', keys: {} }, label: { kind: 'label', name: 'Kinds', keys: {} }, learner: { kind: 'learner', name: 'Model', keys: {} } };
export const accepts = (port, kind) => (PORT[port].any || [PORT[port].kind]).includes(kind);
// Modules that change the data instead of showing it. A cable from one says nothing about which region or electrode to use.
export const FILTERS = { bold: { kind: 'fmri', keys: ['lo', 'hi', 'gsr'] }, waves: { kind: 'eeg', keys: ['eeg_lo', 'eeg_hi', 'reref'] } }, TOOLS = [...Object.keys(FILTERS), 'stretch', 'clean'];
const sideKind = (view) => (view === 'stretch' ? 'time' : view === 'tuning' ? 'type' : 'event');
export const isTool = (id) => typeof id === 'string' && TOOLS.includes(id.replace(/-\d+$/, ''));
export const PORT_OF = Object.fromEntries(Object.entries(PORT).flatMap(([p, { keys }]) => Object.keys(keys).map((k) => [k, p])));

// These can follow the side panel
// chan: an LFP channel, or -1 for the nearest that's clear of the neuron's spikes. hz: the rhythm looked at, or 0 for the one followed most. ev: a kind of event, by name. moment: seconds after an event
export const FOLLOWS = ['unit', 'mate', 'region', 'elec', 'band', 'opt', 'ev', 'moment', 'chan', 'hz'];
// These belong to the card alone
export const USUAL = { span: 10, sort: 'depth', acg: 50, respShow: 'best', map: 'links', look: 'surface', elecs: true, scalp: 'now', clear: false, conn: 'whole', evShow: 'one', what: null, show: 'diff', tab: 'elec', page: 'picture', lab: null, code: null, chart: null, picks: null, table: null, kinds: null, learner: null, seen: 'score', cut: null, turn: null, cam: null };
// style: how the card looks (styles.js)
// Turning a picture round, or moving through a scan, is remembered but isn't a step to undo
export const QUIET = ['turn', 'cam', 'cut'];
// These name something in one recording, so they mean nothing in another
const TIED = ['unit', 'mate', 'region', 'elec', 'band', 'cut', 'cond', 'part', 'ev', 'a', 'b', 'mend', 'chan', 'kinds'];

const list = (n) => (v) => Array.isArray(v) && v.length === n && v.every((x) => Number.isFinite(x) && Math.abs(x) < 1e4);
const one = (...all) => (v) => all.includes(v), index = (v) => Number.isInteger(v) && v >= 0, flag = (v) => typeof v === 'boolean', hz = (v) => Number.isFinite(v) && v >= 0 && v <= 1000;
// One side of a comparison: ['type', name], ['event', name] or ['time', from, to]
const side = (v) => Array.isArray(v) && (v[0] === 'time' ? v.length === 3 && v.slice(1).every((x) => Number.isFinite(x) && x >= 0 && x < 1e6) && v[1] < v[2] : ['type', 'event'].includes(v[0]) && v.length === 2 && typeof v[1] === 'string' && !!v[1] && v[1].length <= 80);
// What an EEG cleanup does: take out power line noise, rebuild these electrodes, remove these parts
function cleanMend(v) { if (!v || typeof v !== 'object' || !flag(v.line) || !Array.isArray(v.bad) || !Array.isArray(v.drop) || v.bad.length > 128 || v.drop.length > 256 || !v.bad.every((n) => typeof n === 'string' && /^[\w ./-]{1,24}$/.test(n)) || !v.drop.every(index)) return null; return { line: v.line, bad: [...new Set(v.bad)], drop: [...new Set(v.drop)] }; }
const VALID = {
  unit: index, mate: index, region: index, elec: index, band: index, opt: (v) => !!v && ['lif', 'after', 'group'].every((k) => flag(v[k])),
  span: one(10, 60, 'all'), sort: one('depth', 'rate', 'area', 'prefers'), acg: one(50, 500), respShow: one('best', 'all'),
  map: one('links', 'now', 'eeg', 'net', 'strength', 'hubs', 'act'), look: one('surface', 'glass'), elecs: flag, scalp: one('now', 'mean', 'fmri'), clear: flag, conn: one('whole', 'now'), evShow: one('one', 'all'), what: (v) => typeof v === 'string' && /^[a-z]{1,12}$/.test(v), show: one('a', 'b', 'both', 'diff'), a: side, b: side, tab: one('elec', 'parts', 'after'), page: one('picture', 'values'), lab: (v) => !!cleanLab(v), code: (v) => !!cleanOwn(v), chart: (v) => !!cleanChart(v), picks: (v) => !!cleanPicks(v), table: (v) => !!cleanTable(v), kinds: (v) => !!cleanKinds(v), learner: (v) => !!cleanLearner(v), seen: one(...Object.keys(TABS)), chan: index, hz: (v) => Number.isFinite(v) && v >= 0 && v <= 1000, mend: (v) => !!cleanMend(v), ev: (v) => typeof v === 'string' && !!v && v.length <= 80, moment: (v) => Number.isFinite(v) && Math.abs(v) <= 10,
  cut: (v) => !!v && index(v.region) && list(3)(v.at), turn: list(2), cam: list(3),
  style: (v) => !!cleanStyle(v), tune: (v) => !!T.cleanTune(v),
  lo: hz, hi: hz, gsr: flag, eeg_lo: hz, eeg_hi: hz, reref: flag, cond: (v) => typeof v === 'string' && !!v && v.length <= 80, part: (v) => Array.isArray(v) && v.length === 2 && v.every((x) => Number.isFinite(x) && x >= 0 && x < 1e6) && v[0] < v[1],
};
// Saved choices come from browser storage, so keep only the ones that make sense
export function clean(raw) {
  const out = {}; if (!raw || typeof raw !== 'object') return out;
  for (const k of Object.keys(VALID)) if (Object.hasOwn(raw, k) && VALID[k](raw[k])) out[k] = k === 'opt' ? { lif: raw.opt.lif, after: raw.opt.after, group: raw.opt.group } : k === 'cut' ? { region: raw.cut.region, at: [...raw.cut.at] } : ['part', 'a', 'b'].includes(k) ? [...raw[k]] : k === 'style' ? cleanStyle(raw.style) : k === 'tune' ? T.cleanTune(raw.tune) : k === 'mend' ? cleanMend(raw.mend) : k === 'lab' ? cleanLab(raw.lab) : k === 'code' ? cleanOwn(raw.code) : k === 'chart' ? cleanChart(raw.chart) : k === 'picks' ? cleanPicks(raw.picks) : k === 'table' ? cleanTable(raw.table) : k === 'kinds' ? cleanKinds(raw.kinds) : k === 'learner' ? cleanLearner(raw.learner) : raw[k];
  return out;
}
export const untie = (set) => Object.fromEntries(Object.entries(set).filter(([k]) => !TIED.includes(k)));

// Everything a card's drawing needs: shared things (the recording, results, the time) read straight through to S,
// and choices come from the card first. `get` returns the card's saved choices, `act` does things on its behalf.
// `up(port)` is the choices of the card plugged into that input, or null, and `from()` is its links (see cables.js). view: which view it is.
export function choices(S, get, act, up = () => null, from = () => null, view = '') {
  const my = Object.create(S), of = (k, read) => Object.defineProperty(my, k, { get: read, enumerable: true, configurable: true }), fixed = (k, value) => Object.defineProperty(my, k, { value });
  const via = (k) => { let u = up(PORT_OF[k]); while (u?.tool) u = u.up(PORT[PORT_OF[k]].kind); return u; }, there = (k) => PORT[PORT_OF[k]].keys[k];
  for (const k of FOLLOWS) of(k, () => { const u = via(k); const v = u ? u[there(k)] : get()[k] ?? S[k]; return S.info?.lab && ['unit', 'mate'].includes(k) && v >= S.info.neu.names.length ? (k === 'unit' ? 0 : -1) : v; });          // a simulation can lose neurons
  for (const k of Object.keys(USUAL)) of(k, () => get()[k] ?? USUAL[k]);
  of('style', () => act?.card?.trying || get().style || null);       // trying: while a slider is still moving
  // tuned: the analysis settings this card has changed. tune(k): the value it uses. mark: tells its answers from those with other settings
  of('tuned', () => T.changed(view, get().tune)); fixed('tune', (k) => T.value(view, get().tune, k)); fixed('sends', (to) => T.sent(view, get().tune, to)); of('mark', () => { const t = my.tuned; return Object.keys(t).length ? `|${JSON.stringify(t)}` : ''; });
  fixed('via', via);                                                                                      // the card this choice comes from
  fixed('follows', (k) => { const u = via(k); return u ? u.follows(there(k)) : !(k in get()); });          // is it the side panel's in the end?
  fixed('on', (port) => { if (from()?.[port] === 'off') return false; const u = up(port); if (!u) return port !== 'pre' && port !== 'feat' && !port.startsWith('num'); if (['current', 'synapse', 'cells', 'res1', 'feat', 'label', 'learner'].includes(PORT[port].kind)) return true; const k = PORT[port].any ? sideKind(u.view) : PORT[port].kind; return k === 'type' ? u.on('trials') && u.on('spikes') : k === 'time' || k === 'versus' ? true : u.on(k === 'event' ? 'events' : k); });   // does anything reach this input?  // The settings its results rest on: the side panel's, changed by any filter the data came through, for the stretch of time that's plugged in
  fixed('tool', TOOLS.includes(view)); fixed('up', up); fixed('view', view);
  // What's plugged into A or B, or null when that side is chosen in the module itself
  fixed('side', (port) => { const u = up(port); if (!u) return null; const k = sideKind(u.view); return k === 'time' ? ['time', ...u.part] : k === 'type' ? ['type', u.pickedType] : ['event', u.ev]; });
  fixed('cuts', (kind) => { const f = FILTERS[view], u = up(kind); return { ...u?.cuts?.(kind), ...(f?.kind === kind && { ...Object.fromEntries(f.keys.map((k) => [k, get()[k] ?? S.base?.[k]])), ...(kind === 'eeg' ? { cut: true } : { fcut: true }) }), ...(kind === 'eeg' && view === 'clean' && get().mend && { mend: get().mend }) }; });
  of('stretch', () => { const u = view === 'stretch' ? my : up('time'); return u ? u.whole ? null : u.part : null; });
  of('part', () => { const end = S.duration || 1, p = get().part; return p && p[0] < end ? [p[0], Math.min(p[1], end)] : [0, end]; });
  of('whole', () => { const [a, z] = my.part; return a <= 0.05 && z >= (S.duration || 1) - 0.05; });
  const changed = () => { const c = { ...my.cuts('fmri'), ...my.cuts('eeg') }, t = my.stretch; if (T.has(view)) Object.assign(c, T.sent(view, get().tune, 'settings')); return t || Object.keys(c).length ? { ...c, ...(t && { stretch: t }) } : null; };
  const above = () => (view === 'changed' ? up('versus') : view === 'decode' || view === 'groups' ? up('feat') : view === 'clean' ? { settings: S.base, recs: S.recs } : null);          // cleanup looks at the recording as it is.          // it shows the comparison it's plugged into, so it uses that one's results
  of('settings', () => above()?.settings ?? { ...S.base, ...changed() });
  of('recs', () => { const v = above(); if (v) return v.recs; const c = changed(); if (!c || !S.runs) return S.recs; const s = { ...S.base, ...c }; return Object.fromEntries(['fmri', 'eeg', 'neu', 'coupling', 'ev', 'erp', 'glm'].map((k) => [k, S.runs.get(k, s)])); });
  of('res', () => { const r = my.recs; return !r || r === S.recs ? S.res : { settings: my.settings, fmri: r.fmri?.data, eeg: r.eeg?.data, neu: r.neu?.data, coupling: r.coupling?.data, coupling_error: r.coupling?.error, ev: r.ev?.data, erp: r.erp?.data, glm: r.glm?.data }; });
  // The kind of trial to look at: chosen here or along a cable, or else the one the neuron prefers
  of('cond', () => { const u = up('type'); return u ? u.pickedType : get().cond ?? null; });
  of('pickedType', () => { const n = my.res?.neu, T = n?.trials; if (!T) return null; return T.labels.includes(my.cond) ? my.cond : T.labels[n.tuning?.best?.[my.unit] ?? 0]; });
  // EEG and fMRI can only be compared when both are open and plugged in
  const both = () => (S.res?.coupling && my.on('fmri') && my.on('eeg') ? my.res.coupling ?? null : null); of('both', both);
  of('map', () => { const m = get().map; return (m === 'eeg' && !both()) || (m === 'act' && !(S.res?.glm && my.on('events'))) ? USUAL.map : m ?? USUAL.map; }); of('scalp', () => (get().scalp === 'fmri' && !both() ? USUAL.scalp : get().scalp ?? USUAL.scalp));
  of('elecs', () => my.on('eeg') && (get().elecs ?? USUAL.elecs));
  // Model settings moved by hand were set for the neuron and parts in the side panel, so they only apply there
  of('hand', () => (my.follows('unit') && my.follows('opt') ? S.hand : null));
  of('win', () => (my.conn === 'now' ? my.recs?.fmri?.wins?.[T.value(view, get().tune, 'window')] ?? null : null));
  of('own', () => get()); of('act', () => act);
  return my;
}
// More from Python, kept with the results it belongs to, under a name that says what it's for, such as "neu|12"
export const partOf = (name) => (name === 'net' ? 'fmri' : /^(eeg|ica|mend)(\||$)/.test(name) ? 'eeg' : name.startsWith('erp') ? 'erp' : name.startsWith('shape|') ? 'glm' : /^(cmp|learn)\./.test(name) ? name.slice(name.indexOf('.') + 1, name.indexOf('|')) : 'neu');
export const result = (my, name) => my.recs?.[partOf(name)]?.found.get(name) ?? null;
// Which recording this is, so a card's own neuron is never quietly used on a different one. A number only: nothing about the file is stored.
export function print(info) {
  if (info.lab) return 1;          // a simulation is always the same recording, however it's changed
  const s = JSON.stringify([info.neu && [info.neu.names, info.neu.ticks.length, info.neu.duration], info.fmri && [info.fmri.names, info.fmri.volumes, info.fmri.tr], info.eeg && [info.eeg.names, info.eeg.seconds, info.eeg.fs]]);
  let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0;
}
