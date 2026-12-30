// On every page: the Sign in link, the "save your progress" box, and the first-sign-in message.
import { accountsAvailable, NEW_SITE, NEW_SITE_LIVE } from './config.js';
import { store } from '../progress.js';
import { merge } from './merge.js';
import { packMove, readMove } from './move.js';

const root = new URL('../../../', import.meta.url);
const here = location.pathname.slice(root.pathname.length);
const $ = (id) => document.getElementById(id);

if (NEW_SITE_LIVE && location.hostname === 'rama-llama.github.io') {
  location.replace(NEW_SITE + here + '#' + packMove(store.read().progress));
} else if (accountsAvailable()) {
  arrive();
  setUp();
}

// Someone came from the old address with finished challenges in the link.
function arrive() {
  const brought = readMove(location.hash);
  if (!brought) return;
  history.replaceState(null, '', location.pathname + location.search);
  if (store.owner() === null) store.write(merge(store.read(), brought, true), null);
}

async function setUp() {
  const link = $('account-link'), box = $('save-box');
  const signIn = new URL('sign-in/', root);
  if (here) signIn.searchParams.set('next', here);
  const signedOut = () => {
    if (link) { link.href = signIn; link.textContent = 'Sign in'; link.classList.remove('chip'); link.hidden = false; }
    if (box) { box.querySelector('a.btn').href = signIn; box.hidden = false; }
    if ($('save-line')) $('save-line').hidden = true;
    note('Your progress is saved in this browser only. Sign in to keep it.');
  };
  // Nobody has signed in here, so don't load Firebase at all.
  if (store.owner() === null && !document.body.dataset.account) { signedOut(); return; }

  let session;
  try { ({ session } = await (await import('./index.js')).start()); } catch { return; }   // offline: the lessons still work
  session.subscribe((s) => {
    if (s.status === 'out' || s.status === 'needs-age') { signedOut(); return; }
    if (s.status !== 'in') return;
    if (link) {
      const name = s.name || 'Account';
      link.href = new URL('account/', root);
      link.replaceChildren(Object.assign(document.createElement('span'), { className: 'avatar', textContent: name[0].toUpperCase(), ariaHidden: 'true' }), name);
      link.classList.add('chip');
      link.hidden = false;
    }
    if (box) box.hidden = true;
    const line = $('save-line');
    if (line) {
      line.hidden = false;
      line.dataset.state = s.saving;
      line.querySelector('span').textContent = s.saving === 'saved' ? 'Saved to your account' : s.saving === 'saving' ? 'Saving…' : 'Saved in this browser. We\'ll send it to your account when you\'re back online.';
    }
    note(s.saving === 'waiting' ? 'Your latest work is in this browser and will be saved to your account soon.' : 'Your progress is saved to your account.');
  });
  welcome();
}

function note(text) { const n = $('save-note'); if (n) n.textContent = text; }

// Set by the sign-in page, shown once on the page they return to.
function welcome() {
  let brought = null;
  try { brought = sessionStorage.getItem('neurobridge.welcome'); sessionStorage.removeItem('neurobridge.welcome'); } catch { return; }
  const main = $('main');
  if (brought === null || !main || document.body.dataset.account) return;
  const n = Number(brought);
  const bar = document.createElement('div');
  bar.className = 'welcome';
  bar.setAttribute('role', 'status');
  const p = document.createElement('p');
  p.append(Object.assign(document.createElement('b'), { textContent: 'You\'re signed in.' }),
    n ? ` The ${n === 1 ? 'challenge' : `${n} challenges`} you finished in this browser ${n === 1 ? 'is' : 'are'} now in your account.` : ' From here on, your progress is saved to your account.');
  const ok = Object.assign(document.createElement('button'), { type: 'button', className: 'btn', textContent: 'Got it' });
  ok.addEventListener('click', () => bar.remove());
  bar.append(p, ok);
  main.prepend(bar);
}
