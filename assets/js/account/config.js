// Public settings. A Firebase web config isn't a secret: firestore.rules protects the data.
export const firebaseConfig = {
  apiKey: 'AIzaSyAgJCO5iD-ifcIi5MiBHgHDHSZ0RV-WgXk',
  authDomain: 'neurobridge-36c1b.firebaseapp.com',
  projectId: 'neurobridge-36c1b',
  appId: '1:379711015649:web:75005e5a03e25e156e05a0',
};

export const SDK = 'https://www.gstatic.com/firebasejs/13.5.1/';

// Turn a provider on only after its keys are saved in Firebase, or its button will fail.
export const PROVIDERS = [
  { id: 'google.com', name: 'Google', on: true, icon: 'google' },
  { id: 'microsoft.com', name: 'Microsoft', on: false, icon: 'microsoft' },
  { id: 'github.com', name: 'GitHub', on: false, icon: 'github' },
];

export const NEW_SITE = 'https://neurobridge-36c1b.web.app/';
// Set to true once the Firebase site is live. The GitHub Pages copy then forwards people there.
export const NEW_SITE_LIVE = false;

// The Firebase site, its second address, and its preview copies. Nowhere else.
export function accountsAvailable(host = location.hostname) {
  return /^neurobridge-36c1b(--[a-z0-9-]+)?\.web\.app$/.test(host) || host === 'neurobridge-36c1b.firebaseapp.com';
}
