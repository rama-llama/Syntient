// Rules for the machine learning modules: what can be chosen, and checking what was saved. Pure: nothing here touches the page.
export const TABLES = {
  rates: { t: 'Each neuron’s firing rate', of: 'neu', ins: ['spikes', 'trials'], part: 'neu', win: null, about: 'How fast every neuron fires during each trial.', one: 'neuron' },
  eeg_power: { t: 'EEG rhythms after each event', of: 'eeg', ins: ['eeg', 'events'], part: 'erp', win: [0.1, 0.6], about: 'How strong each rhythm is at each electrode, in decibels.', one: 'electrode and rhythm' },
  eeg_level: { t: 'EEG voltage after each event', of: 'eeg', ins: ['eeg', 'events'], part: 'erp', win: [0.1, 0.6], about: 'The average voltage at each electrode, compared with just before the event.', one: 'electrode' },
  fmri: { t: 'Each region’s fMRI response', of: 'fmri', ins: ['fmri', 'events'], part: 'fmri', win: [4, 8], about: 'The average signal of each region 4 to 8 seconds after the event, when the blood response peaks.', one: 'region' },
};
export const MODELS = {
  guess: { t: 'Just guess', about: 'Always says the kind it saw most often. Any real model has to beat this. It often scores a little under chance: the kind it saw most is the one there’s less of in the test trials.' },
  near: { t: 'Nearest average', about: 'Learns the average trial of each kind, and picks the nearest. Hard to fool, because it learns so little.' },
  logit: { t: 'Logistic regression', about: 'Gives each input a weight, adds them up, and turns the sum into a chance for each kind.' },
  lda: { t: 'Linear discriminant', about: 'Like the nearest average, but allows for inputs that vary together. The amount it holds back is worked out from the training trials.' },
  ridge: { t: 'Ridge regression', about: 'Weighs every input, and holds the weights back so that no single one runs away. How hard is chosen inside the training trials.' },
  net: { t: 'Small neural network', about: 'One layer of 16 units, which can find combinations a straight line can’t. With few trials it mostly learns luck.' },
};
export const USUAL = 'ridge', PICKS = [0, 5, 10, 20, 50], TABS = { score: 'Score', grid: 'What’s mixed up', wrong: 'Mistakes', matter: 'Which inputs matter', time: 'Over time', more: 'Would more data help?', steps: 'Show me the steps' };
export const usualTable = (info) => (info?.neu ? 'rates' : info?.eeg ? 'eeg_power' : 'fmri');
const plain = (v, keys) => v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).every((k) => keys.includes(k));
export function cleanTable(v) { if (!plain(v, ['what', 'win']) || (v.what !== undefined && !Object.hasOwn(TABLES, v.what)) || (v.win !== undefined && !(Array.isArray(v.win) && v.win.length === 2 && v.win.every((x) => Number.isFinite(x) && Math.abs(x) <= 30) && v.win[0] < v.win[1]))) return null; return { ...(v.what && { what: v.what }), ...(v.win && { win: [...v.win] }) }; }
export const cleanKinds = (v) => (Array.isArray(v) && v.length >= 1 && v.length <= 60 && v.every((k) => typeof k === 'string' && k && k.length <= 80) && new Set(v).size === v.length ? [...v] : null);
export function cleanLearner(v) { if (!plain(v, ['model', 'squeeze', 'pick']) || (v.model !== undefined && !Object.hasOwn(MODELS, v.model)) || (v.squeeze !== undefined && typeof v.squeeze !== 'boolean') || (v.pick !== undefined && !PICKS.includes(v.pick))) return null; return { ...v }; }
export const learnerWords = (m) => { const { model = USUAL, squeeze, pick } = m || {}; return `${MODELS[model].t}${pick ? `, best ${pick} inputs` : ''}${squeeze ? ', inputs squeezed' : ''}`; };
