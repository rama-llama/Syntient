// The only file that talks to Firebase. Loaded only when someone signs in or already has.
import { firebaseConfig, SDK, PROVIDERS } from './config.js';

const [{ initializeApp }, A, F] = await Promise.all([
  import(`${SDK}firebase-app.js`), import(`${SDK}firebase-auth.js`), import(`${SDK}firebase-firestore-lite.js`),
]);
const app = initializeApp(firebaseConfig);
const auth = A.getAuth(app);
const db = F.getFirestore(app);
const ref = (uid) => F.doc(db, 'users', uid);
const fields = ({ displayName, progress, resets, code }) => ({ displayName, progress, resets, code });

function provider(id) {
  if (id === 'google.com') { const p = new A.GoogleAuthProvider(); p.setCustomParameters({ prompt: 'select_account' }); return p; }
  if (id === 'github.com') return new A.GithubAuthProvider();
  return new A.OAuthProvider(id);
}
const describe = (u) => u && {
  uid: u.uid, email: u.email, emailVerified: u.emailVerified, providers: u.providerData.map((p) => p.providerId),
};

export const onUser = (f) => A.onAuthStateChanged(auth, (u) => f(describe(u)));
export const currentUser = () => describe(auth.currentUser);

export const signInWith = (id) => A.signInWithPopup(auth, provider(id));
export const signInWithEmail = (email, password) => A.signInWithEmailAndPassword(auth, email, password);
export async function createWithEmail(email, password) {
  const { user } = await A.createUserWithEmailAndPassword(auth, email, password);
  await A.sendEmailVerification(user).catch(() => { /* the account page can send it again */ });
}
export const sendVerification = () => A.sendEmailVerification(auth.currentUser);
export const resetPassword = (email) => A.sendPasswordResetEmail(auth, email);
export const signOut = () => A.signOut(auth);

export async function link(id) { await A.linkWithPopup(auth.currentUser, provider(id)); return currentUser(); }
export async function linkPassword(password) {
  await A.linkWithCredential(auth.currentUser, A.EmailAuthProvider.credential(auth.currentUser.email, password));
  return currentUser();
}
export async function unlink(id) { await A.unlink(auth.currentUser, id); return currentUser(); }

// Firebase wants a fresh sign-in before it deletes an account.
export async function reauthenticate(password) {
  const u = auth.currentUser;
  const via = PROVIDERS.find((p) => u.providerData.some((x) => x.providerId === p.id));
  if (password) await A.reauthenticateWithCredential(u, A.EmailAuthProvider.credential(u.email, password));
  else if (via) await A.reauthenticateWithPopup(u, provider(via.id));
  else throw Object.assign(new Error('password needed'), { code: 'auth/missing-password' });
}
export const deleteUser = () => A.deleteUser(auth.currentUser);

export async function read(uid) {
  const snap = await F.getDoc(ref(uid));
  return snap.exists() ? snap.data() : null;
}
export const create = (uid, state) => F.setDoc(ref(uid), {
  v: 1, ageConfirmed: true, ...fields(state), createdAt: F.serverTimestamp(), updatedAt: F.serverTimestamp(),
});
// Reads the account's copy, lets change() decide, and writes only if nobody else wrote in between.
// change() returns null for "nothing new". Resolves to the account's copy, or null if there isn't one.
export const update = (uid, change) => F.runTransaction(db, async (tx) => {
  const snap = await tx.get(ref(uid));
  if (!snap.exists()) return null;
  const now = snap.data();
  const next = change(now);
  if (!next) return now;
  const out = { displayName: now.displayName, ...next };
  tx.update(ref(uid), { ...fields(out), updatedAt: F.serverTimestamp() });
  return out;
});
export const deleteDoc = (uid) => F.deleteDoc(ref(uid));
