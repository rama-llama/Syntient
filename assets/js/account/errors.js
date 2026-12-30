// Firebase error codes in plain words. Null means "say nothing" (they closed the window themselves).
const TEXT = {
  'auth/popup-closed-by-user': null,
  'auth/cancelled-popup-request': null,
  'auth/user-cancelled': null,
  'auth/popup-blocked': 'Your browser blocked the sign-in window. Allow pop-ups for this site, then try again.',
  'auth/account-exists-with-different-credential': 'You already have an account with this email. Sign in the way you did before, then connect this one on your account page.',
  'auth/credential-already-in-use': 'That sign-in already belongs to another NeuroBridge account.',
  'auth/email-already-in-use': 'There\'s already an account with this email. Sign in instead.',
  'auth/invalid-credential': 'That email and password don\'t match. If you usually sign in with Google or another button, use that.',
  'auth/wrong-password': 'That password isn\'t right.',
  'auth/user-mismatch': 'That\'s a different account from the one you\'re signed in to.',
  'auth/invalid-email': 'Check the email address.',
  'auth/missing-password': 'Enter your password.',
  'auth/weak-password': 'Choose a longer password, at least 8 characters.',
  'auth/password-does-not-meet-requirements': 'Choose a stronger password, at least 8 characters.',
  'auth/too-many-requests': 'Too many tries. Wait a few minutes, then try again.',
  'auth/network-request-failed': 'Couldn\'t reach the sign-in service. Check your connection.',
  'auth/requires-recent-login': 'For safety, sign out and back in, then try this again.',
  'auth/operation-not-allowed': 'This way of signing in isn\'t turned on yet.',
  'auth/unauthorized-domain': 'Sign-in isn\'t allowed from this web address yet.',
  'auth/user-disabled': 'This account has been turned off.',
};
export function explain(err) {
  if (err?.code in TEXT) return TEXT[err.code];
  console.error(err);
  return 'That didn\'t work. Try again in a moment.';
}
