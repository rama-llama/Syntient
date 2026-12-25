// NeuroBridge — progress saved in this browser only (no account yet).
// Wrapped in try/catch: storage can be blocked (private mode, some school Chromebooks).

const KEY = 'neurobridge.progress.v1';
let memory = {};

function load() {
  try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { return memory; }
}
function save(state) {
  memory = state;
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* keep in memory */ }
}

export const LESSONS = {
  lif: {
    title: 'The leaky integrate-and-fire neuron',
    href: 'learn/lif/',
    items: ['rheobase', 'target-rate', 'max-rate', 'noise-driven', 'euler-unstable', 'python-lab'],
  },
};

export function isDone(lesson, item) {
  return !!load()[lesson]?.[item];
}

export function markDone(lesson, item) {
  const s = load();
  s[lesson] = s[lesson] || {};
  if (s[lesson][item]) return false;
  s[lesson][item] = new Date().toISOString();
  save(s);
  document.dispatchEvent(new CustomEvent('progress-change', { detail: { lesson, item } }));
  return true;
}

export function lessonProgress(lesson) {
  const items = LESSONS[lesson]?.items || [];
  const s = load()[lesson] || {};
  const done = items.filter((i) => s[i]).length;
  return { done, total: items.length };
}

export function resetLesson(lesson) {
  const s = load();
  delete s[lesson];
  save(s);
  document.dispatchEvent(new CustomEvent('progress-change', { detail: { lesson } }));
}
