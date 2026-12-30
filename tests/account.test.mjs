import test from 'node:test';
import assert from 'node:assert/strict';
import { merge, clean, same, countDone, MAX_CODE } from '../assets/js/account/merge.js';
import { packMove, readMove } from '../assets/js/account/move.js';
import { createSession } from '../assets/js/account/session.js';
import { accountsAvailable } from '../assets/js/account/config.js';

const t = (n) => new Date(Date.UTC(2026, 11, 30, 0, n)).toISOString();
const st = (progress = {}, resets = {}, code = {}) => ({ progress, resets, code });

test('merge: finished challenges are combined, earliest time kept', () => {
  const m = merge(st({ lif: { rheobase: t(5) } }), st({ lif: { rheobase: t(2), 'max-rate': t(3) } }), true);
  assert.deepEqual(m.progress, { lif: { rheobase: t(2), 'max-rate': t(3) } });
});

test('merge: a reset beats older work but not newer work', () => {
  const m = merge(st({ lif: { rheobase: t(1), 'max-rate': t(1) } }), st({ lif: { rheobase: t(9) } }, { lif: t(5) }), true);
  assert.deepEqual(m.progress, { lif: { rheobase: t(9) } });
  assert.equal(m.resets.lif, t(5));
});

test('merge: newest code wins for the same person', () => {
  const a = st({}, {}, { lif: { text: 'old', at: t(1) } }), b = st({}, {}, { lif: { text: 'new', at: t(2) } });
  assert.equal(merge(a, b, true).code.lif.text, 'new');
  assert.equal(merge(b, a, true).code.lif.text, 'new');
});

test('merge: code from before signing in never replaces the account\'s, and is kept', () => {
  const m = merge(st({}, {}, { lif: { text: 'account', at: t(1) } }), st({}, {}, { lif: { text: 'browser', at: t(9) } }), false);
  assert.deepEqual(m.code.lif, { text: 'account', at: t(1), previous: 'browser' });
});

test('merge: repeating it changes nothing', () => {
  const a = st({ lif: { rheobase: t(1) } }, { lif: t(0) }, { lif: { text: 'a', at: t(1) } });
  const b = st({ lif: { 'max-rate': t(2) } }, {}, { lif: { text: 'b', at: t(2) } });
  for (const who of [true, false]) { const once = merge(a, b, who); assert.ok(same(merge(once, b, who), once)); }
});

test('clean: drops junk, bad names and long code', () => {
  const c = clean(JSON.parse(`{"progress":{"lif":{"rheobase":"nope","max-rate":"${t(1)}","<b>":"${t(1)}"},"__proto__":{"x":"${t(1)}"}},"resets":[1],"code":{"lif":{"text":"${'x'.repeat(MAX_CODE + 1)}"}}}`));
  assert.deepEqual(c, st({ lif: { 'max-rate': t(1) } }));
  assert.deepEqual(clean(null), st());
});

test('move link: carries challenges, never code, survives tampering', () => {
  const p = { lif: { rheobase: t(1) } };
  assert.deepEqual(readMove('#' + packMove(p)), st(p));
  assert.equal(readMove('#nbmove=!!!'), null);
  assert.equal(readMove(''), null);
  const evil = 'nbmove=' + btoa(JSON.stringify({ lif: { rheobase: '<script>' }, code: { lif: 'x' } })).replace(/=+$/, '');
  assert.deepEqual(readMove(evil), st());
});

test('accounts are only offered on the Firebase addresses', () => {
  for (const h of ['neurobridge-36c1b.web.app', 'neurobridge-36c1b--test-ab12.web.app', 'neurobridge-36c1b.firebaseapp.com']) assert.ok(accountsAvailable(h), h);
  for (const h of ['rama-llama.github.io', 'localhost', 'evil.web.app', 'neurobridge-36c1b.web.app.evil.com', 'xneurobridge-36c1b.web.app']) assert.ok(!accountsAvailable(h), h);
});

// ------------------------------------------------------------------ session, with a pretend server and browser
function browser(start = st(), owner = null) {
  let s = structuredClone(start), o = owner;
  return {
    owner: () => o, read: () => structuredClone(s),
    write: (x, who) => { s = structuredClone(x); o = who; }, clear: () => { s = st(); o = null; },
    edit: (f) => f(s),
  };
}
function world(docs = {}) {
  const w = { docs, online: true, writes: 0, gate: null, user: null, session: null, log: [] };
  const net = async () => { if (w.gate) await w.gate; if (!w.online) throw new Error('offline'); };
  w.backend = {
    async read(u) { await net(); return structuredClone(w.docs[u] ?? null); },
    async create(u, d) { await net(); w.docs[u] = structuredClone(d); w.writes++; },
    async update(u, f) { await net(); const d = w.docs[u]; if (!d) return null; const n = f(structuredClone(d)); if (!n) return structuredClone(d); w.writes++; w.docs[u] = structuredClone({ displayName: d.displayName, ...n }); return structuredClone(w.docs[u]); },
    async deleteDoc(u) { await net(); delete w.docs[u]; w.log.push('doc'); },
    async deleteUser() { w.log.push('user'); await w.session.userChanged(null); },
    async signOut() { await w.session.userChanged(null); },
    async reauthenticate(p) { if (p === 'wrong') throw new Error('wrong'); w.log.push('reauth'); },
  };
  w.use = (store) => { w.timers = []; w.session = createSession({ backend: w.backend, store, setTimer: (f, ms) => { w.timers.push([f, ms]); return w.timers.length; }, clearTimer: () => { w.timers = []; } }); return w.session; };
  return w;
}
const A = { uid: 'a', email: 'a@x.org', providers: ['google.com'] }, B = { uid: 'b', email: 'b@x.org', providers: ['password'] };
const doc = (s = st(), displayName = '') => ({ displayName, ...s });

test('new person: nothing is stored until they confirm their age', async () => {
  const w = world(), b = browser(st({ lif: { rheobase: t(1), 'max-rate': t(2) } })), s = w.use(b);
  await s.userChanged(A);
  assert.equal(s.state.status, 'needs-age');
  assert.deepEqual(w.docs, {});
  assert.equal(await s.confirmAge(), 2);
  assert.equal(countDone(w.docs.a), 2);
  assert.equal(b.owner(), 'a');
  assert.equal(s.state.status, 'in');
});

test('under 13: sign-in is deleted and the browser keeps its progress', async () => {
  const w = world(), b = browser(st({ lif: { rheobase: t(1) } })), s = w.use(b);
  await s.userChanged(A);
  await s.declineAge();
  assert.deepEqual(w.docs, {});
  assert.deepEqual(w.log, ['user']);
  assert.equal(countDone(b.read()), 1);
});

test('second computer: account and browser work are combined on both sides', async () => {
  const w = world({ a: doc(st({ lif: { rheobase: t(1) } }), 'Sam') }), b = browser(st({ lif: { 'max-rate': t(2) } })), s = w.use(b);
  await s.userChanged(A);
  assert.equal(s.state.name, 'Sam');
  assert.equal(countDone(w.docs.a), 2);
  assert.equal(countDone(b.read()), 2);
  assert.equal(w.docs.a.displayName, 'Sam');
});

test('nothing new means no write', async () => {
  const p = st({ lif: { rheobase: t(1) } }), w = world({ a: doc(p) }), s = w.use(browser(p, 'a'));
  await s.userChanged(A);
  assert.equal(w.writes, 0);
});

test('shared computer: one person\'s leftovers never reach another\'s account', async () => {
  const w = world({ b: doc() }), b = browser(st({ lif: { rheobase: t(1) } }, {}, { lif: { text: 'a code', at: t(1) } }), 'a'), s = w.use(b);
  await s.userChanged(B);
  assert.equal(countDone(w.docs.b), 0);
  assert.deepEqual(w.docs.b.code, {});
  assert.equal(countDone(b.read()), 0);
  assert.equal(b.owner(), 'b');
});

test('work done while a save is in flight is saved too', async () => {
  const w = world({ a: doc() }), b = browser(st(), 'a'), s = w.use(b);
  await s.userChanged(A);
  b.edit((x) => { x.progress.lif = { rheobase: t(1) }; });
  let open; w.gate = new Promise((r) => { open = r; });
  const p = s.sync();
  b.edit((x) => { x.progress.lif['max-rate'] = t(2); });
  open(); w.gate = null;
  await p;
  assert.equal(countDone(w.docs.a), 2);
  assert.equal(countDone(b.read()), 2);
});

test('offline: work waits, retries, and is saved later', async () => {
  const w = world({ a: doc() }), b = browser(st(), 'a'), s = w.use(b);
  await s.userChanged(A);
  b.edit((x) => { x.progress.lif = { rheobase: t(1) }; });
  w.online = false;
  assert.equal(await s.sync(), false);
  assert.equal(s.state.saving, 'waiting');
  assert.equal(w.timers.length, 1);
  assert.equal(countDone(b.read()), 1);
  w.online = true;
  await w.timers[0][0]();
  assert.equal(countDone(w.docs.a), 1);
  assert.equal(s.state.saving, 'saved');
});

test('signing out saves first, clears the browser, and refuses if it can\'t save', async () => {
  const w = world({ a: doc() }), b = browser(st(), 'a'), s = w.use(b);
  await s.userChanged(A);
  b.edit((x) => { x.progress.lif = { rheobase: t(1) }; });
  w.online = false;
  assert.equal(await s.signOut(), false);
  assert.equal(countDone(b.read()), 1);
  w.online = true;
  assert.equal(await s.signOut(), true);
  assert.equal(countDone(w.docs.a), 1);
  assert.equal(countDone(b.read()), 0);
  assert.equal(b.owner(), null);
});

test('signing out before confirming age keeps the browser\'s progress', async () => {
  const w = world(), b = browser(st({ lif: { rheobase: t(1) } })), s = w.use(b);
  await s.userChanged(A);
  await s.signOut();
  assert.equal(countDone(b.read()), 1);
});

test('switching people mid-save drops the late answer', async () => {
  const w = world({ a: doc(st({ lif: { rheobase: t(1) } }), 'Ann'), b: doc(st(), 'Bo') }), b = browser(), s = w.use(b);
  let open; w.gate = new Promise((r) => { open = r; });
  const first = s.userChanged(A), second = s.userChanged(B);
  open(); w.gate = null;
  await Promise.all([first, second]);
  assert.equal(s.state.name, 'Bo');
  assert.equal(b.owner(), 'b');
  assert.equal(countDone(w.docs.b), 0);
});

test('deleting: asks who you are first, then removes the data and the sign-in', async () => {
  const w = world({ a: doc(st({ lif: { rheobase: t(1) } })) }), b = browser(st(), 'a'), s = w.use(b);
  await s.userChanged(A);
  await assert.rejects(s.deleteAccount('wrong'));
  assert.ok(w.docs.a);
  await s.deleteAccount();
  assert.deepEqual(w.log, ['reauth', 'doc', 'user']);
  assert.deepEqual(w.docs, {});
  assert.equal(countDone(b.read()), 0);
});

test('code over the limit stays in the browser and isn\'t sent', async () => {
  const long = 'x'.repeat(MAX_CODE + 1);
  const w = world({ a: doc(st({}, {}, { lif: { text: 'short', at: t(1) } })) }), b = browser(st({}, {}, { lif: { text: long, at: t(2) } }), 'a'), s = w.use(b);
  await s.userChanged(A);
  assert.equal(w.docs.a.code.lif.text, 'short');
  assert.equal(b.read().code.lif.text, long);
  assert.equal(s.state.tooLong, true);
});

test('renaming keeps progress and trims the name', async () => {
  const w = world({ a: doc(st({ lif: { rheobase: t(1) } })) }), s = w.use(browser(st(), 'a'));
  await s.userChanged(A);
  await s.rename('  Neo  ');
  assert.equal(w.docs.a.displayName, 'Neo');
  assert.equal(countDone(w.docs.a), 1);
});
