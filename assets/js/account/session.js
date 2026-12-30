// Keeps this browser's copy and the account's copy the same. The backend (Firebase) and the store are passed in, so tests can fake them.
import { merge, same, clean, emptyState, countDone, MAX_CODE } from './merge.js';

// status: 'loading' | 'out' | 'needs-age' | 'in'      saving: 'saved' | 'saving' | 'waiting' (offline or failed, will retry)
export function createSession({ backend, store, setTimer = setTimeout, clearTimer = clearTimeout }) {
  let state = { status: 'loading', user: null, name: '', saving: 'saved', tooLong: false };
  const listeners = new Set();
  let timer = null, dirty = false, running = null, stopped = false, retry = 5000;
  // Goes up whenever the signed-in person changes, so an answer that arrives late is dropped.
  let turn = 0;

  const set = (patch) => { state = { ...state, ...patch }; listeners.forEach((f) => f(state)); };

  // This browser's copy, if this person may have it.
  function mine(uid) {
    const owner = store.owner();
    return owner === null || owner === uid ? store.read() : emptyState();
  }

  async function syncOnce() {
    const { uid } = state.user, t = turn;
    const before = store.owner();
    const local = mine(uid);
    const result = await backend.update(uid, (doc) => {
      const next = merge(doc, local, before === uid);
      return same(next, doc) ? null : next;
    });
    if (t !== turn) return;
    if (!result) { set({ status: 'needs-age' }); return; }
    // Something may have changed here while we waited.
    const merged = merge(result, mine(uid), before === uid);
    if (!same(merged, result)) dirty = true;
    const tooLong = Object.values(local.code).some((c) => c.text.length > MAX_CODE);
    if (tooLong) keepLongCode(merged);
    if (before !== uid || !same(merged, store.read()) || tooLong) store.write(merged, uid);
    set({ status: 'in', name: result.displayName || '', tooLong });
  }

  // Code over the limit isn't sent, but it must never vanish from this browser.
  function keepLongCode(merged) {
    for (const [l, c] of Object.entries(mine(state.user.uid).code)) if (c.text.length > MAX_CODE) merged.code[l] = c;
  }

  // One sync at a time. Resolves true if everything is saved.
  function sync() {
    clearTimer(timer); timer = null;
    if (running) { dirty = true; return running; }
    if (!state.user || stopped) return Promise.resolve(true);
    const t = turn;
    running = (async () => {
      set({ saving: 'saving' });
      try {
        do { dirty = false; await syncOnce(); } while (dirty && t === turn && state.status === 'in');
        retry = 5000;
        if (t === turn) set({ saving: 'saved' });
        return true;
      } catch (err) {
        if (t === turn) {
          set({ saving: 'waiting', status: store.owner() === state.user?.uid ? 'in' : state.status });
          later(retry); retry = Math.min(retry * 2, 300000);
        }
        return false;
      } finally { running = null; }
    })();
    return running;
  }

  function later(ms) {
    if (!state.user || state.status === 'needs-age' || stopped) return;
    clearTimer(timer);
    timer = setTimer(sync, ms);
  }

  async function createProfile() {
    const { uid } = state.user, t = turn;
    const first = merge(null, mine(uid), false);
    await backend.create(uid, { displayName: '', ...first });
    if (t !== turn) return 0;
    store.write(first, uid);
    set({ status: 'in', name: '', saving: 'saved' });
    return countDone(first);
  }

  return {
    get state() { return state; },
    subscribe(f) { listeners.add(f); f(state); return () => listeners.delete(f); },

    // Called by the backend whenever someone signs in or out.
    async userChanged(user) {
      turn++;
      clearTimer(timer);
      const waitFor = running;
      if (!user) { set({ status: 'out', user: null, name: '', saving: 'saved' }); return; }
      set({ status: 'loading', user, name: '' });
      if (waitFor) await waitFor;
      if (state.user !== user) return;
      await sync();
    },

    changed(isCode) { if (state.status === 'in') { set({ saving: 'saving' }); later(isCode ? 4000 : 800); } },
    sync,
    confirmAge: createProfile,

    async declineAge() { stopped = true; try { await backend.deleteUser(); } finally { stopped = false; } },

    async rename(name) {
      const short = String(name).trim().slice(0, 40);
      const doc = await backend.update(state.user.uid, (d) => ({ ...d, displayName: short }));
      if (!doc) throw new Error('missing');
      set({ name: short });
    },

    // Returns false (and changes nothing) if the latest work couldn't be saved, unless forced.
    async signOut(force = false) {
      if (state.status === 'in' && !force && !(await sync())) return false;
      const uid = state.user?.uid;
      stopped = true;
      try {
        await backend.signOut();
        if (store.owner() === uid) store.clear();             // never wipe work that isn't in an account
      } finally { stopped = false; }
      return true;
    },

    async deleteAccount(password) {
      await backend.reauthenticate(password);
      stopped = true; clearTimer(timer);
      try {
        if (running) await running;
        await backend.deleteDoc(state.user.uid);
        await backend.deleteUser();
        store.clear();
      } finally { stopped = false; }
    },

    async exportData() {
      const doc = await backend.read(state.user.uid);
      const { uid, email, providers } = state.user;
      return { exported: new Date().toISOString(), account: { uid, email, signInWith: providers, displayName: doc?.displayName ?? '' }, ...clean(doc) };
    },
  };
}
