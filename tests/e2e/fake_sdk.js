// Stands in for the three Firebase files the site loads. __srv() is the pretend server, provided by accounts_e2e.py.
const S = (op, ...a) => window.__srv(op, a).then((r) => { if (r && r.error) throw Object.assign(new Error(r.error), { code: r.error }); return r; });
const TS = '__serverTimestamp__';
let current = null; const subs = new Set();
const wrap = (u) => u && ({ ...u, providerData: u.providers.map((providerId) => ({ providerId })) });
const setUser = (u) => { current = wrap(u); u ? localStorage.setItem('fake.uid', u.uid) : localStorage.removeItem('fake.uid'); auth.currentUser = current; subs.forEach((f) => f(current)); return { user: current }; };
const auth = { currentUser: null };
export const initializeApp = (c) => { if (!c.apiKey) throw new Error('no key'); return {}; };
export const getAuth = () => auth;
export const onAuthStateChanged = (a, f) => { subs.add(f); (async () => { const id = localStorage.getItem('fake.uid'); current = wrap(id ? await S('user', id) : null); auth.currentUser = current; f(current); })(); return () => subs.delete(f); };
class P { constructor(id) { this.id = id; } setCustomParameters() {} }
export class GoogleAuthProvider extends P { constructor() { super('google.com'); } }
export class GithubAuthProvider extends P { constructor() { super('github.com'); } }
export class OAuthProvider extends P {}
export const EmailAuthProvider = { credential: (email, password) => ({ email, password }) };
export const signInWithPopup = async (a, p) => setUser(await S('popup', p.id));
export const signInWithEmailAndPassword = async (a, e, pw) => setUser(await S('login', e, pw));
export const createUserWithEmailAndPassword = async (a, e, pw) => setUser(await S('signup', e, pw));
export const sendEmailVerification = (u) => S('verify', u.uid);
export const sendPasswordResetEmail = (a, e) => S('reset', e);
export const signOut = async () => { setUser(null); };
export const deleteUser = async (u) => { await S('deluser', u.uid); setUser(null); };
export const linkWithPopup = async (u, p) => { current = wrap(await S('link', u.uid, p.id)); auth.currentUser = current; };
export const linkWithCredential = async (u) => { current = wrap(await S('link', u.uid, 'password')); auth.currentUser = current; };
export const unlink = async (u, id) => { current = wrap(await S('unlink', u.uid, id)); auth.currentUser = current; };
export const reauthenticateWithPopup = () => S('reauth', null, null);
export const reauthenticateWithCredential = (u, c) => S('reauth', c.email, c.password);
export const getFirestore = () => ({});
export const doc = (db, c, id) => ({ c, id });
export const serverTimestamp = () => TS;
const snap = (d) => ({ exists: () => !!d, data: () => d });
export const getDoc = async (r) => snap(await S('get', auth.currentUser?.uid, r.id));
export const setDoc = (r, d) => S('set', auth.currentUser?.uid, r.id, d);
export const deleteDoc = (r) => S('del', auth.currentUser?.uid, r.id);
export const runTransaction = async (db, f) => { let w = null; const out = await f({ get: getDoc, update: (r, d) => { w = [r.id, d]; } }); if (w) await S('update', auth.currentUser?.uid, ...w); return out; };
