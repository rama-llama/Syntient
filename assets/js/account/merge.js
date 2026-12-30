// Pure functions that combine two copies of someone's work. No browser, no network.

export const MAX_CODE = 20000;   // characters; firestore.rules has the same limit
const ID = /^[a-z0-9][a-z0-9-]{0,39}$/;
const isTime = (t) => typeof t === 'string' && t.length <= 30 && !Number.isNaN(Date.parse(t));
const obj = (x) => (x && typeof x === 'object' && !Array.isArray(x) ? x : {});

export function emptyState() { return { progress: {}, resets: {}, code: {} }; }

// Drop anything that isn't in the expected shape.
export function clean(state) {
  const out = emptyState();
  for (const [lesson, items] of Object.entries(obj(obj(state).progress))) {
    if (!ID.test(lesson)) continue;
    const kept = Object.entries(obj(items)).filter(([k, t]) => ID.test(k) && isTime(t));
    if (kept.length) out.progress[lesson] = Object.fromEntries(kept);
  }
  for (const [lesson, t] of Object.entries(obj(obj(state).resets))) if (ID.test(lesson) && isTime(t)) out.resets[lesson] = t;
  for (const [lesson, c] of Object.entries(obj(obj(state).code))) {
    if (!ID.test(lesson) || typeof obj(c).text !== 'string' || c.text.length > MAX_CODE) continue;
    out.code[lesson] = { text: c.text, at: isTime(c.at) ? c.at : new Date(0).toISOString() };
    if (typeof c.previous === 'string' && c.previous.length <= MAX_CODE) out.code[lesson].previous = c.previous;
  }
  return out;
}

const later = (a, b) => (Date.parse(a) >= Date.parse(b) ? a : b);

function mergeCode(account, local, samePerson) {
  if (!local) return account;
  if (!account) return local;
  if (account.text === local.text) return { ...account, at: later(account.at, local.at) };
  if (samePerson) return Date.parse(local.at) > Date.parse(account.at) ? local : account;
  return { ...account, previous: local.text };   // work from before signing in: keep both
}

// samePerson: this browser's copy already belongs to the account (not from before signing in).
export function merge(account, local, samePerson) {
  const a = clean(account), b = clean(local), out = emptyState();
  for (const l of new Set([...Object.keys(a.resets), ...Object.keys(b.resets)])) {
    out.resets[l] = a.resets[l] && b.resets[l] ? later(a.resets[l], b.resets[l]) : a.resets[l] || b.resets[l];
  }
  for (const l of new Set([...Object.keys(a.progress), ...Object.keys(b.progress)])) {
    const items = {};
    for (const src of [a.progress[l], b.progress[l]]) {
      for (const [k, t] of Object.entries(src || {})) {
        if (out.resets[l] && Date.parse(t) <= Date.parse(out.resets[l])) continue;
        if (!items[k] || Date.parse(t) < Date.parse(items[k])) items[k] = t;
      }
    }
    if (Object.keys(items).length) out.progress[l] = items;
  }
  for (const l of new Set([...Object.keys(a.code), ...Object.keys(b.code)])) out.code[l] = mergeCode(a.code[l], b.code[l], samePerson);
  return out;
}

const sorted = (x) => (x && typeof x === 'object' ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, sorted(x[k])])) : x);
export function same(a, b) { return JSON.stringify(sorted(clean(a))) === JSON.stringify(sorted(clean(b))); }

export function countDone(state) {
  return Object.values(clean(state).progress).reduce((n, items) => n + Object.keys(items).length, 0);
}
