// What can be plugged into what, and where the cables run. Pure rules: nothing here touches the page.
//
// A module's inputs are on its left and its outputs on its right. Without a cable of its own, an input takes everything
// from the recording. A card keeps where else its data comes from in `from`: { spikes: 'raster' } means "the neuron chosen
// in the Spike raster", and 'off' means nothing is plugged in. A card passes on the one neuron, region, electrode or model it's about.
import { INS, RECORDS, isPart } from './lab.js?v=29';
import { BLANK, TAKES, portsFor } from './own.js?v=29';
import { TABLES } from './learn.js?v=29';
import { FILTERS, PORT, PORT_OF, accepts, isTool } from './choices.js?v=29';

export { PORT, accepts, isTool };
// kind: what the cable carries. tone: its color. one: how to say what a module passes on.
export const KIND = { spikes: { name: 'Spikes', tone: 'neu', one: 'neuron' }, trials: { name: 'Trials', tone: 'trial-line' }, fmri: { name: 'fMRI signals', tone: 'fmri', one: 'region' }, eeg: { name: 'EEG signals', tone: 'eeg', one: 'electrode' }, model: { name: 'Model parts', tone: 'model', one: 'model' }, type: { name: 'Trial type', tone: 'trial-line', one: 'trial type' }, time: { name: 'Stretch of time', tone: 'text-2', one: 'stretch of time' }, events: { name: 'Events', tone: 'trial-line', one: 'kind of event' }, lfp: { name: 'LFP', tone: 'eeg', one: 'channel' }, either: { name: 'Something to compare', tone: 'text-2', one: 'choice' }, versus: { name: 'Comparison', tone: 'text-2', one: 'comparison' },
  // The simulation lab's own. part: it joins two parts of a model, instead of carrying a recording's data
  current: { name: 'Input', tone: 'trial-line', one: 'input', part: true }, synapse: { name: 'Synapse', tone: 'model', one: 'synapse', part: true }, cells: { name: 'Neurons', tone: 'neu', one: 'group', part: true },
  feat: { name: 'Table', tone: 'neu', one: 'table', part: true }, label: { name: 'Kinds', tone: 'trial-line', one: 'choice of kinds', part: true }, learner: { name: 'Model', tone: 'model', one: 'model', part: true },
  // Numbers out of a module, for a chart or for someone's own module. One for each of its outputs
  ...Object.fromEntries([1, 2, 3, 4].map((k) => [`res${k}`, { name: 'Numbers', tone: 'text-2', one: 'numbers' }])) };
export const HAS = ['raster', 'cells', 'population', 'rate', 'response', 'tuning', 'gaps', 'matrix', 'strongest', 'signal', 'ring', 'carpet', 'psd', 'spectro', 'scalp', 'happened', 'erp', 'active', 'compare', 'around', 'follows', 'decode', 'groups'];          // built-in views whose numbers can go on (numbers.js)
// These come from no recording. Without a cable, this is what a card uses instead
export const FREE = { model: 'the side panel', type: 'the type the neuron prefers', time: 'the whole recording', either: 'what’s chosen in the module', current: 'nothing', synapse: 'nothing', label: 'every kind there is', learner: 'ridge regression' };
const PARTS_IN = { ...INS, decode: ['feat', 'label', 'learner'], groups: ['feat'] };
// Recordings are modules too. They only give.
export const SOURCE = { 'from-neu': ['spikes', 'trials', 'lfp'], 'from-fmri': ['fmri'], 'from-eeg': ['eeg'], 'from-events': ['events'] };
export const isSource = (i) => Object.hasOwn(SOURCE, i.view ?? i);
export const sourceOf = (kind) => Object.keys(SOURCE).find((s) => SOURCE[s].includes(kind)) || null;

// What each view passes on, whatever its settings
const NEU = ['raster', 'cells', 'response', 'tuning', 'rate', 'population', 'pair', 'links', 'gaps', 'rhythm', 'shape', 'types'], MODEL = ['score', 'twin', 'both', 'volts'], FMRI = ['matrix', 'strongest', 'signal', 'ring', 'carpet', 'slices'], EEG = ['spectro', 'scalp', 'traces', 'psd'];
export const GIVES = { ...SOURCE, path: [], brain: ['fmri', 'eeg'], ...Object.fromEntries([...NEU.map((v) => [v, ['spikes']]), ...MODEL.map((v) => [v, ['spikes', 'model']]), ...FMRI.map((v) => [v, ['fmri']]), ...EEG.map((v) => [v, ['eeg']])]), strongest: ['fmri', 'eeg'], signal: ['fmri', 'eeg'], tuning: ['spikes', 'type'], bold: ['fmri'], waves: ['eeg'], stretch: ['time'], clean: ['eeg'], lfpraw: ['spikes', 'lfp'], around: ['spikes', 'lfp'], follows: ['spikes', 'lfp'], phases: ['spikes', 'lfp'], happened: ['events'], erp: ['eeg', 'events'], erpmap: ['eeg', 'events'], evpower: ['eeg', 'events'], active: ['fmri', 'events'], evshape: ['fmri', 'events'], compare: ['versus'], changed: ['spikes', 'fmri', 'eeg'], cell: ['cells'], pop: ['cells'], input: ['current'], synapse: ['synapse'], custom: ['res1', 'res2', 'res3', 'res4'], chart: [], feats: ['feat'], labels: ['label'], learner: ['learner'], decode: [], groups: [] };
for (const v of HAS) GIVES[v] = [...GIVES[v], 'res1'];
// Which kind of cable runs from this view into this input
export const flowKind = (port, view, set) => { if (port.startsWith('num')) return `res${view === 'custom' ? set?.picks?.[port] || 1 : 1}`; const { any, kind } = PORT[port]; return (any || [kind]).find((k) => GIVES[view]?.includes(k)) || kind; };
// Views that can look at only a stretch of time. The rest draw the whole recording along a time axis, or use averages made before the file was saved.
export const TIMED = ['cells', 'response', 'tuning', 'path', 'pair', 'links', 'gaps', 'rhythm', 'brain', 'matrix', 'strongest', 'ring', 'slices', 'scalp', 'psd', 'erp', 'erpmap', 'evpower', 'active', 'evshape', 'around', 'follows', 'phases', 'feats', 'labels'];

// What a view really uses with the settings it has now. A "?" means it can do without.
// data: { trials, fmri, eeg, both }, what the open recording has (both: fMRI and EEG can be compared). set: the card's own choices.
// type, time: true when a module on the canvas can send a trial type or a stretch of time, so those inputs only show when they're of use.
// What a Compare module compares when nothing has been chosen yet
export const whatOf = (d, set) => set.what || (d.fmri ? (d.events ? 'active' : 'links') : d.eeg ? (d.events ? 'erp' : 'spectrum') : 'rate');
const firing = (d) => d.spikes ?? !(d.fmri || d.eeg);          // is there a neuron recording?
const USES = {
  response: () => ['spikes', 'trials', 'type?'], tuning: () => ['spikes', 'trials'], path: () => ['spikes', 'trials'], twin: () => ['spikes', 'trials', 'model?', 'type?'],
  raster: () => ['spikes', 'trials?'], cells: () => ['spikes', 'trials?'], rate: () => ['spikes', 'trials?'], population: () => ['spikes', 'trials?'],
  links: (d, set) => ['spikes', set.sort === 'prefers' && 'trials?'], pair: () => ['spikes', 'mate'],
  score: () => ['spikes', 'trials?', 'model?'], both: () => ['spikes', 'trials?', 'model?'], volts: () => ['spikes', 'trials?', 'model?'],
  brain: (d, set) => (d.fmri ? ['fmri', (set.elecs !== false || (d.both && set.map === 'eeg')) && 'eeg?', set.map === 'act' && 'events?'] : ['eeg']), slices: (d, set) => ['fmri', d.both && set.map === 'eeg' && 'eeg?', set.map === 'act' && 'events?'],
  strongest: (d) => ['fmri', d.both && 'eeg?'], signal: (d) => ['fmri', d.both && 'eeg?'], scalp: (d, set) => ['eeg', d.both && set.scalp === 'fmri' && 'fmri?'],
  bold: () => ['fmri'], waves: () => ['eeg'], clean: () => ['eeg'], stretch: () => [],
  compare: (d, set) => [...({ rate: ['spikes', 'trials?'], response: ['spikes', 'trials'], links: ['fmri'], strongest: ['fmri'], onbrain: ['fmri'], active: ['fmri', 'events'], actbrain: ['fmri', 'events'], spectrum: ['eeg', 'events?'], bands: ['eeg', 'events?'], erp: ['eeg', 'events'] }[whatOf(d, set)]), 'a?', 'b?'], changed: () => ['versus'],
  lfpraw: () => ['spikes', 'lfp'], around: () => ['spikes', 'lfp'], follows: () => ['spikes', 'lfp'], phases: () => ['spikes', 'lfp'],
  feats: (d, set) => TABLES[set.table?.what || (firing(d) ? 'rates' : d.eeg ? 'eeg_power' : 'fmri')].ins, labels: (d) => [firing(d) ? 'trials' : 'events'],
  happened: () => ['events'], erp: () => ['eeg', 'events'], erpmap: () => ['eeg', 'events'], evpower: () => ['eeg', 'events'], active: () => ['fmri', 'events'], evshape: () => ['fmri', 'events'],
};
export function inputs(view, data, set = {}) {
  const own = (ids, need) => ids.map((id) => ({ id, kind: PORT[id].kind, name: PORT[id].name, tone: KIND[PORT[id].kind].tone, need }));
  if (isSource(view)) return data.lab && view === 'from-neu' ? own(RECORDS, false) : []; if (isPart(view)) return own(INS[view], view === 'synapse');
  if (view === 'decode') return own(PARTS_IN.decode, false).map((p) => ({ ...p, need: p.id === 'feat' })); if (view === 'groups') return own(PARTS_IN.groups, !firing(data)); if (view === 'learner') return [];
  if (view === 'chart') return own(['num1'], true);
  if (view === 'custom') { const c = set.code || BLANK; return portsFor(c.ins).map(({ id, name }) => ({ id, kind: PORT[id].kind, name: name.replace(/_/g, ' '), tone: KIND[PORT[id].kind].tone, need: true, ...(c.ins.filter(([, t]) => TAKES[t].kind === PORT[id].kind).length > 1 && !id.startsWith('num') && { name: KIND[PORT[id].kind].name }) })); }
  const list = [...(USES[view]?.(data, set) || [FMRI.includes(view) ? 'fmri' : EEG.includes(view) ? 'eeg' : 'spikes'])];          // a copy: it's added to below
  if (TIMED.includes(view)) list.push('time?');
  return list.filter(Boolean).map((t) => { const id = t.replace('?', ''), { kind, name, tone } = PORT[id]; return { id, kind, name: name || KIND[kind].name, tone: tone || KIND[kind].tone, need: !t.endsWith('?') }; }).filter((p) => (['type', 'time'].includes(p.kind) ? data[p.kind] : p.need || data[p.kind] !== false));
}
// data.numbers: a chart or someone's own module is on the canvas, so numbers ports are of use
export const outputs = (view, data, set = {}) => GIVES[view].filter((k) => (/^res/.test(k) ? (view === 'custom' ? +k[3] <= (set.code || BLANK).outs.length : !!data.numbers) : k === 'lfp' ? data.lfp === true : KIND[k].part || ['time', 'versus'].includes(k) || (k === 'type' ? data.trials !== false : data[k] !== false)) && !(k === 'eeg' && ['strongest', 'signal'].includes(view) && !data.both));

// ------------------------------------------------------------------ links
export const link = (i, port) => i.from?.[port] ?? null;                             // null: the recording
const find = (items, id) => items.find((i) => i.id === id);
// The card a card takes something from, if it isn't the recording
export const above = (items, i, port) => { const f = link(i, port); return f && f !== 'off' ? find(items, f) || null : null; };
const portsOf = (kind) => Object.keys(PORT).filter((p) => PORT[p].kind === kind.replace(/^res\d$/, 'res1'));
// Does this kind of data already run from card `a` into card `b`, directly or through others?
function reaches(items, a, b, kind, seen = new Set()) {
  if (a === b) return true; if (seen.has(b)) return false; seen.add(b); const i = find(items, b);
  return !!i && portsOf(kind).some((p) => { const f = link(i, p); return f && f !== 'off' && reaches(items, a, f, kind, seen); });
}
// A comparison takes one kind of data in and gives another out, so a circle through one can change kind on the way
function circles(items, a, b, seen = new Set(), mixed = false) {
  const i = find(items, b); mixed ||= ['compare', 'changed'].includes(i?.view); if (a === b) return mixed; if (!i || seen.has(b)) return false; seen.add(b);
  return Object.values(i.from || {}).some((f) => f !== 'off' && circles(items, a, f, seen, mixed));
}
// These cards and every card that takes something from them
export function below(items, ids) { const out = new Set(ids); for (let n = -1; n !== out.size;) { n = out.size; for (const i of items) if (Object.values(i.from || {}).some((f) => out.has(f))) out.add(i.id); } return [...out]; }

// Plug an input into a card, the recording (null) or nothing ('off'). A card that takes its neuron from another has no neuron of its own.
// pick: which output it comes from, when that module has several
export function relink(i, port, to, pick) {
  const from = { ...i.from }, set = { ...i.set }; if (to) from[port] = to; else delete from[port];
  if (to && to !== 'off' && !isTool(to)) for (const k of Object.keys(PORT[port].keys)) delete set[k];
  if (port.startsWith('num')) { const picks = { ...set.picks }; delete picks[port]; if (to && pick > 1) picks[port] = pick; if (Object.keys(picks).length) set.picks = picks; else delete set.picks; }
  const { from: _, ...rest } = i; return { ...rest, set, ...(Object.keys(from).length && { from }) };
}
// Not every view has a place for a trial type or a stretch of time
const fits = (view, p) => (p === 'time' ? TIMED.includes(view) : p === 'type' ? ['response', 'twin'].includes(view) : ['a', 'b'].includes(p) ? view === 'compare' : p === 'versus' ? view === 'changed' : p.startsWith('num') ? view === 'custom' || (view === 'chart' && p === 'num1') : KIND[PORT[p].kind].part ? (view === 'from-neu' ? RECORDS : PARTS_IN[view] || []).includes(p) : true);
// Saved links aren't trusted, and cards come and go: drop any that lead nowhere, carry the wrong thing or make a loop
export function untangle(items, others = []) {
  const all = [...items, ...others]; let out = items.map((i) => {
    if (!i.from) return i; let k = i; for (const [p, f] of Object.entries(i.from)) { const s = f === 'off' ? null : find(all, f); if (!Object.hasOwn(PORT, p) || (isSource(i) && !RECORDS.includes(p)) || (f === 'off' ? Object.hasOwn(FREE, p) || KIND[PORT[p].kind].part : !fits(i.view, p) || !s || isSource(s) || i.view === 'clean' || (!!FILTERS[i.view] && !(i.view === 'waves' && s.view === 'clean')) || s.id === i.id || !GIVES[s.view]?.some((g) => accepts(p, g)))) k = relink(k, p, null); } return k;
  });
  for (const i of out) for (const [p, f] of Object.entries(i.from || {})) if (f !== 'off' && (reaches([...out, ...others], i.id, f, PORT[p].kind) || circles([...out, ...others], i.id, f))) out = out.map((o) => (o.id === i.id ? relink(o, p, null) : o));
  return out;
}
export const cleanFrom = (raw) => { const out = {}; if (raw && typeof raw === 'object') for (const p of Object.keys(PORT)) if (Object.hasOwn(raw, p) && typeof raw[p] === 'string' && /^[a-z]+(-\d{1,4})?$/.test(raw[p])) out[p] = raw[p]; return Object.keys(out).length ? out : null; };
// A copy of several cards keeps the cables between them
export const recopy = (from, ids) => Object.fromEntries(Object.entries(from).map(([p, f]) => [p, ids.get(f) || f]));

// ----------------------------------------------------- can these connect?
const list = (a) => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a.at(-1)}`), low = (t) => (/^(fMRI|EEG)/.test(t) ? t : t.toLowerCase());
// Why an output can't go into an input, in plain words, or '' when it can.
// from: { id, kind }. to: { id, port }. world: { items, name(id), ins(id): its inputs }
export function refuse({ items, name, ins }, from, to) {
  const a = find(items, from.id), b = find(items, to.id), all = b ? ins(b.id) : [], p = all.find((q) => q.id === to.port), what = low(KIND[from.kind].name); if (!a || !b) return 'That module isn’t on the canvas any more.';
  if (a.id === b.id) return 'A module can’t feed itself.';
  if (isSource(b) && !all.length) return 'Data starts at the recording, so nothing plugs into it.';
  if (isSource(b) && !KIND[from.kind].part) return 'The recorder takes neurons from the simulation. Plug in a Neuron or a Group of neurons.';
  if (from.kind === 'cells' && all.some((q) => q.kind === 'synapse')) return 'Neurons reach each other through a synapse. Add a Synapse, plug these neurons into it, and plug the synapse in here.';
  if (b.view === 'stretch') return 'A stretch of time is chosen here, so nothing plugs into it.';
  if (from.kind === 'time' && !TIMED.includes(b.view) && b.view !== 'compare') return `${name(b.id)} always uses the whole recording.`;
  if (from.kind === 'type' && !fits(b.view, 'type') && b.view !== 'compare') return `${name(b.id)} doesn’t look at one type of trial.`;
  if (!p || !accepts(p.id, from.kind)) { const takes = list([...new Set(all.flatMap((q) => (PORT[q.id].any || [q.kind]).map((k) => low(KIND[k].name))))]); return p && all.some((q) => accepts(q.id, from.kind)) ? `That input takes ${list((PORT[p.id].any || [p.kind]).map((k) => low(KIND[k].name)))}. This cable carries ${what}.` : `${name(b.id)} uses ${takes}. This cable carries ${what}.`; }
  if (isSource(a)) return '';
  if (b.view === 'clean') return 'Cleanup works on the recording itself, so it goes first. Plug it into a filter, not the other way round.';
  if (FILTERS[b.view] && !(b.view === 'waves' && a.view === 'clean')) return isTool(a.id) ? 'Filters don’t stack. Set the whole range in one filter.' : 'A filter works on the recording itself, so plug the recording in.';
  if (reaches(items, b.id, a.id, from.kind)) return `That would go round in a circle: ${name(a.id)} already gets its ${KIND[from.kind].one} from ${name(b.id)}.`;
  if (circles(items, b.id, a.id, new Set(), ['compare', 'changed'].includes(b.view))) return `That would go round in a circle: ${name(a.id)} already depends on ${name(b.id)}.`;
  const other = { spikes: 'mate', mate: 'spikes' }[p.id]; if (other && all.some((q) => q.id === other) && link(b, other) === a.id) return `Both inputs would get the same neuron. ${name(b.id)} compares two different ones.`;
  return '';
}
// Dropping a cable anywhere on a module uses the first input that fits, an empty one if there is one
export function landing(world, from, id) {
  const i = find(world.items, id), fit = i ? world.ins(id).filter((p) => !refuse(world, from, { id, port: p.id })) : [];
  return fit.find((p) => link(i, p.id) === 'off') || fit.find((p) => (link(i, p.id) || sourceOf(p.kind)) !== from.id) || fit[0] || null;
}

// ------------------------------------------------------- where cables run
const FIRST = 62, ROW = 93, STEP = 34, TITLE = 40;
// How far down a module's edge its k-th port of n sits. On a collapsed module they share the title bar.
export const portY = (i, k, n) => (i.shut ? Math.round(TITLE * (k + 1) / (n + 1)) : (isSource(i) ? ROW : FIRST) + STEP * k);
// Hangs a little, like a real cable. hang: how much, from 0 (not at all) to 2. When the next module is to the left, it swings out and back.
export function curve(x1, y1, x2, y2, hang = 1) {
  const gap = x2 - x1, dx = gap > 0 ? Math.max(12, gap * 0.5) : 90, sag = Math.min(34, 4 + Math.abs(gap) * 0.16) * hang, r = (v) => Math.round(v * 10) / 10;
  return `M${r(x1)} ${r(y1)}C${r(x1 + dx)} ${r(y1 + sag)} ${r(x2 - dx)} ${r(y2 + sag)} ${r(x2)} ${r(y2)}`;
}
// Cables run behind modules. One that comes out right beside another module's output would look plugged into it, so that one
// goes over the top of the module and down to its input instead. others: { x, y, w, outs: [y, ...] }. lane: which input, so two don't overlap.
export function route(x1, y1, x2, y2, others = [], lane = 0, hang = 1) {
  const gap = x2 - x1, dx = gap > 0 ? Math.max(12, gap * 0.5) : 90, sag = Math.min(34, 4 + Math.abs(gap) * 0.16) * hang, at = (t, a, b, c, d) => (1 - t) ** 3 * a + 3 * (1 - t) ** 2 * t * b + 3 * (1 - t) * t * t * c + t ** 3 * d;
  for (const o of others) {
    const edge = o.x + o.w; if (edge > x2 || x2 - edge > 90) continue; let t = 1; while (t > 0 && at(t, x1, x1 + dx, x2 - dx, x2) > edge) t -= 0.02;
    const y = at(Math.max(0, t), y1, y1 + sag, y2 + sag, y2); if (t <= 0 || !o.outs.some((v) => Math.abs(v - y) < 18)) continue;
    const r = (v) => Math.round(v * 10) / 10, g = x2 - 8 - lane * 5, top = o.y - 10, d = Math.max(12, (g - 8 - x1) * 0.5);
    return `M${r(x1)} ${r(y1)}C${r(x1 + d)} ${r(y1)} ${r(g - 8 - d)} ${r(top)} ${r(g - 8)} ${r(top)}Q${r(g)} ${r(top)} ${r(g)} ${r(top + 8)}L${r(g)} ${r(y2 - 8)}Q${r(g)} ${r(y2)} ${r(x2)} ${r(y2)}`;
  }
  return curve(x1, y1, x2, y2, hang);
}
export { PORT_OF };
