// NeuroBridge: this browser's copy of someone's work. account/session.js copies it to their account when they sign in.
// Wrapped in try/catch: storage can be blocked (private mode, some school computers).

const KEY = 'neurobridge.progress.v1';
const META = 'neurobridge.account.v1';                       // { owner, resets, codeAt, previous }
const codeKey = (lesson) => `neurobridge.${lesson}.pycode.v1`;
const memory = {};

function get(key) {
  try { return localStorage.getItem(key); } catch { return memory[key] ?? null; }
}
function put(key, value) {
  memory[key] = value;
  try { if (value === null) localStorage.removeItem(key); else localStorage.setItem(key, value); } catch { /* keep in memory */ }
}
function getJson(key) {
  try { const x = JSON.parse(get(key) || '{}'); return x && typeof x === 'object' ? x : {}; } catch { return {}; }
}
const load = () => getJson(KEY);
const save = (state) => put(KEY, JSON.stringify(state));
const loadMeta = () => ({ owner: null, resets: {}, codeAt: {}, previous: {}, ...getJson(META) });
const saveMeta = (m) => put(META, JSON.stringify(m));
const tell = (detail) => document.dispatchEvent(new CustomEvent('progress-change', { detail }));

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
  tell({ lesson, item });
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
  const m = loadMeta();
  m.resets[lesson] = new Date().toISOString();               // so other computers forget it too
  saveMeta(m);
  tell({ lesson });
}

// ------------------------------------------------------------------ Python lab code
export const loadCode = (lesson) => get(codeKey(lesson));
export const previousCode = (lesson) => loadMeta().previous[lesson] ?? null;
export function saveCode(lesson, text) {
  put(codeKey(lesson), text);
  const m = loadMeta();
  m.codeAt[lesson] = new Date().toISOString();
  saveMeta(m);
  tell({ lesson, code: true });
}
export function dropPreviousCode(lesson) {
  const m = loadMeta();
  delete m.previous[lesson];
  saveMeta(m);
}

// ------------------------------------------------------------------ whole copy, used by the account code
export const store = {
  owner: () => loadMeta().owner,
  read() {
    const m = loadMeta(), code = {};
    for (const lesson of Object.keys(LESSONS)) {
      const text = get(codeKey(lesson));
      if (text === null) continue;
      code[lesson] = { text, at: m.codeAt[lesson] || new Date(0).toISOString() };
      if (typeof m.previous[lesson] === 'string') code[lesson].previous = m.previous[lesson];
    }
    return { progress: load(), resets: m.resets, code };
  },
  write(state, owner) {
    save(state.progress);
    const m = { owner, resets: state.resets, codeAt: {}, previous: {} };
    for (const [lesson, c] of Object.entries(state.code)) {
      put(codeKey(lesson), c.text);
      m.codeAt[lesson] = c.at;
      if (typeof c.previous === 'string') m.previous[lesson] = c.previous;
    }
    saveMeta(m);
    tell({ source: 'sync' });
  },
  clear() {
    put(KEY, null);
    put(META, null);
    for (const lesson of Object.keys(LESSONS)) put(codeKey(lesson), null);
    tell({ source: 'sync' });
  },
};

// Another tab changed something: refresh what this one shows.
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => { if (e.key === KEY || e.key === null) tell({ source: 'sync' }); });
}
