// What Python has worked out, kept under the settings it rests on. Cards with the same settings share one answer, and changing
// a setting only asks for the parts that rest on it. An answer always goes into the record that asked for it, so one that
// arrives late, after a cable has moved, can't end up in the wrong card.
const EV = ['ev_group', 'ev_offset', 'offset', 'stretch'];
export const RESTS = {
  fmri: ['lo', 'hi', 'gsr', 'kind', 'density', 'stretch'], eeg: ['eeg_lo', 'eeg_hi', 'reref', 'cut', 'offset', 'stretch', 'look', 'psd_s', 'mend'],
  neu: ['group', 'stretch'], coupling: ['lo', 'hi', 'gsr', 'eeg_lo', 'eeg_hi', 'reref', 'cut', 'offset', 'stretch', 'mend'],
  ev: EV, erp: [...EV, 'ev_win', 'ev_base', 'ev_reject', 'reref', 'cut', 'eeg_lo', 'eeg_hi', 'mend'], glm: [...EV, 'motion', 'fcut', 'lo', 'hi', 'gsr', 'drift'],
};
// Without a filter, a range only changes the views it's for, so the link to fMRI and what events do don't rest on it
const used = (part, s) => Object.fromEntries(RESTS[part].filter((k) => !(['coupling', 'erp'].includes(part) && !s.cut && /^eeg_/.test(k)) && !(part === 'glm' && !s.fcut && /^(lo|hi|gsr)$/.test(k))).map((k) => [k, s[k] ?? null]));
export const keyOf = (part, s) => `${part}|${JSON.stringify(Object.values(used(part, s)))}`;

// call(name, args): asks Python. most: how many answers of each kind to hold on to when no card uses them.
export function createRuns(call, most = 6) {
  const kept = new Map(); let era = 0, count = 0;
  const get = (part, s) => kept.get(keyOf(part, s)) || null, ready = (r) => !!r && !!(r.data || r.error);
  function load(part, s) {
    const key = keyOf(part, s), had = kept.get(key); if (had) { kept.delete(key); kept.set(key, had); return ready(had) ? Promise.resolve(had) : had.busy; }
    const r = { part, key, settings: used(part, s), data: null, error: '', group: null, found: new Map() }, mine = era; kept.set(key, r);
    const sent = Object.fromEntries(Object.entries(r.settings).filter(([, v]) => v !== null));
    r.busy = call('part', { what: part, ...sent }).then((q) => { if (mine !== era) return r; r.data = q.out; r.data.v = ++count; r.group = q.group ?? null; return r; }, (e) => { if (mine === era) r.error = e.message || 'Something went wrong.'; return r; });
    return r.busy;
  }
  // The same answer under another name, such as the grouping Python chose when none was asked for
  const alias = (r, s) => { kept.set(keyOf(r.part, s), r); };
  // Let go of answers no card uses, oldest first
  function trim(inUse) { for (const part of Object.keys(RESTS)) { const idle = [...kept].filter(([, r]) => r.part === part && ready(r) && !inUse.has(r)); for (const [k] of idle.slice(0, Math.max(0, idle.length - most))) kept.delete(k); } }
  return { get, load, alias, trim, ready, clear() { era++; kept.clear(); }, get size() { return kept.size; } };
}
