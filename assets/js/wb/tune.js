// The analysis settings each module can change, in plain words. A card keeps the ones it has changed in set.tune.
// Nothing here touches the page. The panel is tune-panel.js.
//
// vals: every value on offer. usual: the one used unless someone changes it. tested: the range where the check was measured on
// made-up data and stayed honest (python/measure/settings.py and pairs.mjs). Outside it, the module shows "Rough guide".
// measured: what that showed. to: where the value goes: 'neuron' (sure.neuron), 'arg' (an argument of the module's own call),
// 'settings' (it changes a kept result), or 'page' (used in the browser). bad: what goes wrong outside the tested range.
const p = (vals, usual, tested, unit, more) => ({ vals, usual, tested, unit, ...more });
const FORM = { label: 'How strict a point must be', about: 'Points have to pass this first, and then touch each other to count as one change. Strict finds small, strong changes. Loose finds wide, weak ones. It doesn’t change how often luck passes.' };
const cutoff = (measured) => ({ ...p([0.0005, 0.001, 0.002, 0.005, 0.01, 0.02, 0.05, 0.1], 0.01, [0.001, 0.05], '', { ...FORM, to: 'arg', key: 'form', say: (v) => `p < ${v}`, measured }) });
export const TUNE = {
  response: {
    bin: p([2, 5, 10, 20, 50, 100, 200], 20, [10, 200], 'ms', { label: 'Width of each step', about: 'Spikes are counted in steps this wide. Narrow steps show fast changes but are noisy. Wide ones are smooth but blur them.', to: 'arg', key: 'step', scale: 1e-3, measured: 'The band missed the truth 5 to 7% of the time, close to the 5% it should.', bad: 'Under 10 ms the band is too narrow: it missed the truth 9 to 16% of the time.' }),
    before: p([0.05, 0.1, 0.2, 0.5, 1, 2, 5], 0.5, [0.1, 2], 's', { label: 'Time before trials to compare with', about: 'The rate during trials is compared with this much time just before them. If trials come close together, less is used.', to: 'neuron', measured: 'It raised a false alarm 2 to 6% of the time.' }),
  },
  rate: {
    smooth: p([0.25, 0.5, 1, 2, 5, 10, 20, 60], 0.5, [0.25, 20], 's', { label: 'Smoothing', about: 'How much time each point is averaged over. More hides quick changes and shows slow ones.', to: 'neuron', measured: 'The band missed the truth 3 to 6% of the time.' }),
    piece: p([2, 5, 10, 20, 30, 60], 10, [2, 20], 's', { label: 'Pieces shuffled to test for drift', about: 'To see what luck gives, the recording is cut into pieces this long and shuffled. Pieces have to be longer than the neuron’s quick ups and downs.', to: 'neuron', measured: 'It raised a false alarm 4 to 8% of the time.', bad: 'Longer pieces leave too few to shuffle in a short recording.' }),
  },
  gaps: {
    refractory: p([0.5, 1, 1.5, 2, 2.5, 3, 5], 1.5, [0.5, 5], 'ms', { label: 'Too fast for one neuron', about: 'Gaps shorter than this count as too short. Most neurons need 1 to 2 ms to recover, and some need longer.', to: 'neuron', measured: 'The interval missed the truth 3 to 8% of the time.' }),
    limit: p([0.1, 0.2, 0.5, 1, 2], 0.5, [0.1, 2], '%', { label: 'Short gaps allowed', about: 'The share of too-short gaps a clean neuron may have. There’s no agreed number. Labs use anything from 0.1 to 2%.', to: 'page', measured: 'It only moves the line. The interval stays the same.' }),
  },
  rhythm: {
    least: p([0, 1, 2, 3, 5, 10], 3, [3, 10], '%', { label: 'How far a rhythm must stand out', about: 'A peak has to beat the speeds around it by at least this much. Higher misses weak rhythms.', to: 'neuron', measured: 'It raised a false alarm up to 5% of the time.', bad: 'Below 3%, bursts are mistaken for rhythms: up to 31% false alarms.' }),
    slowest: p([3, 4, 6, 10, 20], 6, [3, 20], 'Hz', { label: 'Slowest rhythm to look for', about: 'Where the search starts.', to: 'neuron', measured: 'It raised a false alarm up to 6% of the time.' }),
    fastest: p([30, 50, 70, 100, 150], 70, [30, 100], 'Hz', { label: 'Fastest rhythm to look for', about: 'Where the search stops.', to: 'neuron', measured: 'It raised a false alarm up to 5% of the time.', bad: 'Up to 150 Hz, bursts are mistaken for a rhythm: 30% false alarms.' }),
  },
  pair: { window: p([2, 5, 10, 15, 20, 30, 50], 10, [5, 20], 'ms', { label: 'Window spikes are shuffled in', about: 'Spikes are moved at random inside windows this long. Timing finer than the window counts as real, and slower changes don’t.', to: 'page', measured: 'It raised a false alarm 4 to 8% of the time.', bad: 'In long windows, shared ups and downs start to look like timing.' }) },
  psd: {
    psd_s: p([1, 2, 4, 6, 8], 4, [2, 8], 's', { label: 'Length of each look', about: 'Longer looks tell close frequencies apart, and shorter ones give a steadier line.', to: 'settings', measured: 'It raised a false alarm under 1% of the time.' }),
    least: p([0, 2, 5, 10, 20], 5, [0, 20], '%', { label: 'How far a rhythm must stand out', about: 'A peak has to beat the frequencies around it by at least this much.', to: 'arg', key: 'least', measured: 'It raised a false alarm up to 4% of the time.' }),
  },
  spectro: { look: p([0.5, 1, 2, 4, 6], 2, [1, 4], 's', { label: 'Length of each look', about: 'Short looks show when something happened. Long ones show its frequency more exactly. You can’t have both.', to: 'settings', measured: 'It raised a false alarm under 1% of the time.' }) },
  erp: { form: cutoff('It raised a false alarm 3 to 8% of the time.') }, erpmap: { form: cutoff('It raised a false alarm 3 to 8% of the time.') },
  evpower: {
    times: p([0.3, 0.5, 0.7, 1, 1.5, 2, 3], 1, [0.5, 2], '×', { label: 'Length of each look', about: 'Each look covers 3 to 7 waves. This makes them shorter or longer. Short looks show when, and long ones show which frequency.', to: 'arg', key: 'times', measured: 'It raised a false alarm 2 to 8% of the time.' }),
    form: cutoff('It raised a false alarm 3 to 8% of the time.'),
  },
  active: { drift: p([40, 60, 100, 128, 200, 300], 128, [40, 300], 's', { label: 'Changes slower than this are drift', about: 'Slow changes are taken out before looking for responses. If the same kind of event comes less often than this, its response is taken out too.', to: 'settings', measured: 'Under 5% of made-up scans showed any false region.' }) },
  compare: {
    form: { ...cutoff('It raised a false alarm 3 to 7% of the time.'), when: ['response', 'erp', 'spectrum'] },
    smooth: p([10, 20, 40, 100, 200], 40, [10, 200], 'ms', { label: 'Smoothing', about: 'How much time each point of the response is averaged over.', to: 'arg', key: 'smooth', when: ['response'], measured: 'It raised a false alarm 2 to 8% of the time.' }),
  },
};
// How long a look at the wave is, and how far around a spike to look
const looks = { waves: p([2, 3, 4, 6, 8, 10], 6, [2, 8], 'waves', { label: 'Length of each look', about: 'Each look covers this many turns of the wave. Longer looks tell close rhythms apart, and shorter ones follow quick changes.', to: 'arg', key: 'waves', measured: 'It raised a false alarm 3 to 8% of the time with 2 to 8 waves, and up to 9.5% with 10.' }) };
TUNE.follows = looks; TUNE.phases = looks;
TUNE.around = { window: p([50, 100, 250, 500, 1000], 250, [50, 1000], 'ms', { label: 'Time around each spike', about: 'How far before and after a spike to draw, and to test.', to: 'arg', key: 'window', measured: 'It raised a false alarm 3 to 7% of the time.' }) };
TUNE.evshape = TUNE.active;
const span = p([30, 45, 60, 90, 120, 180], 60, null, 's', { label: 'Length of the window', about: 'How much of the scan the links “around the time below” come from. Short windows are very noisy.', to: 'page', measured: 'No window this short gives a sure answer, so it always shows “Rough guide”.', when: 'now' });
for (const v of ['matrix', 'strongest', 'brain']) TUNE[v] = { window: span };

export const has = (view) => Object.hasOwn(TUNE, view);
export const say = (t, v) => (t.say ? t.say(v) : t.unit === '×' ? `${v}×` : `${v}${t.unit === '%' ? '%' : t.unit ? ` ${t.unit}` : ''}`);
export const tested = (t, v) => !t.tested || (v >= t.tested[0] && v <= t.tested[1]);
const KEYS = [...new Set(Object.values(TUNE).flatMap((t) => Object.keys(t)))];
// Saved settings come from browser storage, so only values that are on offer somewhere are kept
export function cleanTune(raw) { const out = {}; if (raw && typeof raw === 'object') for (const k of KEYS) if (Object.hasOwn(raw, k) && Object.values(TUNE).some((t) => t[k]?.vals.includes(raw[k]))) out[k] = raw[k]; return Object.keys(out).length ? out : null; }
// What a card has changed: { name: value }, leaving out anything set to its usual value or not on offer in this view
export function changed(view, tune) { const out = {}; for (const [k, t] of Object.entries(TUNE[view] || {})) if (tune && Object.hasOwn(tune, k) && t.vals.includes(tune[k]) && tune[k] !== t.usual) out[k] = tune[k]; return out; }
export const value = (view, tune, k) => changed(view, tune)[k] ?? TUNE[view]?.[k]?.usual;
// The changed values that go to one place, under the names Python knows them by
export function sent(view, tune, to) { return Object.fromEntries(Object.entries(changed(view, tune)).filter(([k]) => TUNE[view][k].to === to).map(([k, v]) => [TUNE[view][k].key || k, v * (TUNE[view][k].scale || 1)])); }
export const words = (view, tune) => Object.entries(changed(view, tune)).map(([k, v]) => { const t = TUNE[view][k]; return `${t.label[0].toLowerCase()}${t.label.slice(1)} ${say(t, v)} (usually ${say(t, t.usual)})`; });
export const beyond = (view, tune) => Object.entries(changed(view, tune)).filter(([k, v]) => !tested(TUNE[view][k], v)).map(([k, v]) => ({ ...TUNE[view][k], value: v }));
