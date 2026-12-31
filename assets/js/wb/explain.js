// "Explain this view": puts the words of explain-text.js together with the answer "How sure?" gives. Pure: nothing here touches the page.
import { ANSWERS, LEVELS, PAPERS, VIEWS } from './explain-text.js?v=26';
export { LEVELS, PAPERS, VIEWS };
export const covered = Object.keys(VIEWS), level = (v) => (Object.hasOwn(LEVELS, v) ? v : 'new');
// Sentences, each with the part of the picture it's about: "Each row is a neuron.@y Time runs along.@x"
export const parts = (t) => [...t.matchAll(/\s*(.+?)@(plot|x|y|out|foot|sure|bar)(?=\s|$)/g)].map(([, words, at]) => ({ t: words.trim(), at }));
const both = (list, k) => list[Math.min(k, list.length - 1)];
// v: what "How sure?" said: { level, name, say, why }, or null. Gives sections: { id, title, list: [{ t, at, cite, add }] }
export function explain(view, v, how = 'new') {
  const e = VIEWS[view], n = Object.keys(LEVELS).indexOf(level(how)); if (!e) return []; const kind = v?.level || 'off', mean = e.mean[kind] || e.mean.any || e.mean.yes, sure = v ? { t: v.say, at: 'out', main: true } : null, gone = ['off', 'wait'].includes(kind) && v;
  return [
    { id: 'look', title: 'What you’re looking at', list: parts(e.look[n]) },
    // The conclusion: always the same words at every level. Only the note about what the answer means is extra, for people new to this
    { id: 'out', title: 'What stands out', list: [sure || { t: ANSWERS.off }, ...(v && n === 0 && ANSWERS[kind] ? [{ t: ANSWERS[kind], at: 'sure' }] : [])] },
    ...(gone ? [] : [{ id: 'mean', title: 'What it might mean', list: [{ t: both(mean, n === 2 ? 1 : 0) }, ...(n === 1 && mean[1] ? [{ t: mean[1] }] : [])] }]),
    { id: 'cannot', title: 'What it can’t tell you', list: e.cannot.slice(0, n + 1 + (n === 2 ? 9 : 0)).map((t) => ({ t })) },
    { id: 'next', title: 'What to try next', list: e.next.map(([t, add]) => ({ t, add })) },
    { id: 'how', title: 'How it was worked out', list: [{ t: both(e.how, n ? 1 : 0) }, ...(n === 2 && v?.why ? [{ t: v.why, at: 'sure' }] : [])], cite: n ? (e.cite || []).map((k) => PAPERS[k]) : [] },
  ];
}
