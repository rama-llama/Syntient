// How one module can look, apart from the theme. A card keeps its own look in set.style (see choices.js). Nothing here changes a result.
// colors: which of a drawing's inks can change, and what each one is. line: its lines can be thicker. grid: it has gridlines.
// top, low: the ends of its up-and-down axis can be set. low is for lines and dots only, since a bar has to start at zero.
// xl: the words under the axis. unit: 'rate' can read spikes/s or Hz, which are the same thing. map: its color map, 'div' (below and above zero) or 'amt' (low to high).
// form: the chart styles it can use, the usual one first. log: its up-and-down axis can be logarithmic. logx, flat: the power spectrum's own axes.
// reach: how strong a link gets the strongest color. legend: the line under it is only a key, so it can go.
const N = ['neu', 'Neuron'], REC = ['neu', 'Recording'], MODEL = ['model', 'Model'], T = ['trial', 'Line'];
export const LOOK = {
  raster: { colors: [['neu', 'Chosen neuron'], ['quiet', 'Other neurons']] }, cells: {}, score: {},
  response: { form: ['lines', 'bars'], log: 1, colors: [T], line: 1, grid: 1, top: 1, low: 1, xl: 1, unit: 'rate', legend: 1 }, tuning: { form: ['dots', 'bars'], log: 1, colors: [T], line: 1, grid: 1, top: 1, low: 1, xl: 1, unit: 'rate' },
  rate: { form: ['lines', 'bars'], log: 1, colors: [N], line: 1, grid: 1, top: 1, low: 1, unit: 'rate' }, population: { map: 'div', legend: 1 }, path: { line: 1 },
  pair: { colors: [['neu', 'Beyond chance'], ['mate', 'What chance gives']], grid: 1, top: 1, unit: 'rate' }, links: { colors: [['neu', 'More spikes'], ['fmri', 'Fewer spikes']] },
  gaps: { form: ['bars', 'lines'], log: 1, colors: [N], grid: 1, top: 1, xl: 1 }, rhythm: { form: ['bars', 'lines'], log: 1, colors: [N], grid: 1, top: 1, unit: 'rate' }, shape: { colors: [N], line: 1, grid: 1 }, types: { colors: [['neu', 'Chosen neuron']], grid: 1, xl: 1 },
  twin: { colors: [REC, MODEL], line: 1, grid: 1, top: 1, low: 1, xl: 1, unit: 'rate' }, both: { colors: [REC, MODEL], grid: 1, top: 1, xl: 1, legend: 1 }, volts: { colors: [MODEL, ['trial', 'Input']], line: 1, grid: 1 },
  brain: { map: 'div', reach: 1, legend: 1 }, matrix: { map: 'div', reach: 1, legend: 1, nets: 1, smooth: 1 }, strongest: { map: 'div', reach: 1 }, slices: { map: 'div', reach: 1 }, ring: { map: 'div', reach: 1, legend: 1 }, carpet: { map: 'div', legend: 1 },
  signal: { colors: [['fmri', 'fMRI'], ['eeg', 'EEG']], line: 1, grid: 1, legend: 1 },
  spectro: { map: 'amt' }, scalp: { map: 'both', legend: 1 }, traces: { colors: [['eeg', 'Chosen electrode']] }, psd: { logx: 1, flat: 1, colors: [['eeg', 'Chosen electrode']], line: 1, grid: 1, legend: 1 },
  bold: {}, waves: {}, stretch: {},
  clean: {}, lfpraw: { colors: [['neu', 'Spikes'], ['eeg', 'Chosen channel']] }, around: { colors: [['eeg', 'Average wave']], line: 1, grid: 1, xl: 1 }, follows: { colors: [['neu', 'Neuron']], line: 1, grid: 1 }, phases: { colors: [['neu', 'Spikes'], ['eeg', 'Wave']], grid: 1 },
  cell: { colors: [['neu', 'Voltage']], line: 1, grid: 1 }, pop: { colors: [['neu', 'Voltage']], line: 1, grid: 1 }, input: { colors: [['trial', 'Input']], line: 1, grid: 1 }, synapse: { colors: [['model', 'Synapse']], line: 1, grid: 1 },
  feats: { map: 'div' }, labels: {}, learner: {}, decode: { map: 'amt', colors: [['neu', 'Score']], line: 1, grid: 1 }, groups: {},
  custom: {}, chart: { map: 'both', colors: [['neu', 'First color'], ['fmri', 'Second'], ['trial', 'Third'], ['eeg', 'Fourth']], line: 1, grid: 1 },
  compare: { map: 'both', line: 1, grid: 1 }, changed: {},
  happened: {}, erp: { colors: [['eeg', 'Chosen kind']], line: 1, grid: 1, xl: 1 }, erpmap: { map: 'div' }, evpower: { map: 'div' }, active: {}, evshape: { form: ['lines', 'bars'], colors: [['fmri', 'Chosen kind']], line: 1, grid: 1, xl: 1 },
};
export const MAPS = { div: [['orange', 'Blue to orange', '--usual-both'], ['yellow', 'Blue to yellow', '--map-yellow'], ['violet', 'Violet to yellow', '--map-violet']], amt: [['violet', 'Violet', '--usual-one'], ['orange', 'Orange', '--ramp-orange'], ['gray', 'Gray', '--ramp-gray']] };
export const mapKind = (id, my) => (LOOK[id].map === 'both' ? (id === 'chart' ? 'div' : (id === 'compare' ? my.show !== 'diff' && my.what === 'bands' : my.scalp === 'mean') ? 'amt' : 'div') : LOOK[id].map);

const words = (n) => (v) => { const t = typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, ' ').slice(0, n) : ''; return t.trim() ? t : undefined; };
const within = (a, b) => (v) => (typeof v === 'number' && v >= a && v <= b ? v : undefined), only = (...all) => (v) => (all.includes(v) ? v : undefined), INKS = [...new Set(Object.values(LOOK).flatMap((l) => (l.colors || []).map(([k]) => k)))];
const CHECK = {
  title: words(60), note: words(280), xl: words(60), width: within(1, 6), grid: only(false), legend: only(false), top: within(1e-6, 1e6), low: within(1e-6, 1e6), reach: within(0.1, 1), unit: only('hz'), sure: only('mark'), nets: only(true), smooth: only(true), form: only('lines', 'bars', 'dots'), log: only(true), logx: only(true), flat: only(true), div: only('orange', 'yellow', 'violet'), amt: only('violet', 'orange', 'gray'),
  colors(v) { const out = {}; if (v && typeof v === 'object') for (const k of INKS) if (Object.hasOwn(v, k) && typeof v[k] === 'string' && /^#[0-9a-f]{6}$/i.test(v[k])) out[k] = v[k].toLowerCase(); return Object.keys(out).length ? out : undefined; },
};
// A saved look comes from browser storage, so only what makes sense is kept
export function cleanStyle(raw) { const out = {}; if (raw && typeof raw === 'object') for (const [k, ok] of Object.entries(CHECK)) if (Object.hasOwn(raw, k)) { const v = ok(raw[k]); if (v !== undefined) out[k] = v; } return Object.keys(out).length ? out : null; }
// The part of a look another view can use too. A title and a note belong to one module.
export function shared(style, id) { const l = LOOK[id], out = {}; for (const [k, v] of Object.entries(style || {})) { if (['title', 'note', 'xl'].includes(k)) continue; if (k === 'colors') { const c = Object.fromEntries(Object.entries(v).filter(([i]) => l.colors?.some(([q]) => q === i))); if (Object.keys(c).length) out.colors = c; } else if (k === 'sure' || (k === 'width' && l.line) || (['div', 'amt'].includes(k) && [k, 'both'].includes(l.map)) || (k === 'form' ? l.form?.includes(v) : l[k])) out[k] = v; } return Object.keys(out).length ? out : null; }
