import { accountsAvailable, PROVIDERS, SDK } from './config.js';
import { explain } from './errors.js';

const $ = (id) => document.getElementById(id);
const PAGES = ['', 'learn/lif/', 'workbench/', 'privacy/', 'account/'];   // only ever go back to our own pages
const asked = new URLSearchParams(location.search).get('next');
const next = new URL('../' + (PAGES.includes(asked) ? asked : 'account/'), location.href);

const views = ['v-wait', 'v-form', 'v-age', 'v-young'];
function show(id) { views.forEach((v) => { $(v).hidden = v !== id; }); }
function say(text, good = false) { $('msg').className = 'feedback ' + (good ? 'good' : 'nope'); $('msg').textContent = text || ''; }

let creating = true, busy = false, declined = false, leaving = false, finishing = false;

function setMode(create) {
  creating = create;
  $('form-h').textContent = create ? 'Create your account' : 'Sign in';
  $('go').textContent = create ? 'Create account' : 'Sign in';
  $('switch').textContent = create ? 'I already have an account' : 'Create an account instead';
  $('age-row').hidden = !create;
  $('pw-hint').hidden = !create;
  $('forgot').hidden = create;
  $('password').autocomplete = create ? 'new-password' : 'current-password';
  say('');
}

function leave(brought = 0) {
  if (leaving) return;
  leaving = true;
  try { sessionStorage.setItem('neurobridge.welcome', String(brought)); } catch { /* no message, that's fine */ }
  location.replace(next);
}

async function main() {
  if (!accountsAvailable()) { $('about').hidden = $('card').hidden = true; $('v-off').hidden = false; return; }
  $('skip-account').href = next.pathname.endsWith('/account/') ? '../' : next.href;
  let session, backend;
  try { ({ session, backend } = await (await import('./index.js')).start()); } catch {
    show('v-wait'); $('v-wait').textContent = '';
    say('Couldn\'t load sign-in. Check your connection, or whether your school network blocks gstatic.com, then reload the page.');
    return;
  }

  async function finish() {
    if (finishing) return;
    finishing = true;
    try { leave(await session.confirmAge()); } catch (err) { finishing = false; show('v-age'); say(explain(err) || 'That didn\'t save. Try again.'); }
  }

  session.subscribe((s) => {
    if (leaving || declined || finishing) return;
    if (s.status === 'in') leave();
    else if (s.status === 'needs-age') { if (creating && $('age').checked) finish(); else show('v-age'); }
    else if (s.status === 'out') show('v-form');
    else if (s.saving === 'waiting') { show('v-wait'); $('v-wait').textContent = 'Couldn\'t reach your account. Trying again…'; }
    else { show('v-wait'); $('v-wait').textContent = 'Loading…'; }
  });

  // Runs one sign-in at a time and turns failures into words.
  async function attempt(work) {
    if (busy) return;
    if (creating && !$('age').checked) { say('Tick the box to confirm you\'re 13 or older.'); $('age').focus(); return; }
    busy = true; say('');
    document.querySelectorAll('#providers button, #go').forEach((b) => { b.disabled = true; });
    try { await work(); } catch (err) { say(explain(err)); } finally {
      busy = false;
      document.querySelectorAll('#providers button, #go').forEach((b) => { b.disabled = false; });
    }
  }

  for (const p of PROVIDERS.filter((x) => x.on)) {
    const b = Object.assign(document.createElement('button'), { type: 'button' });
    const i = Object.assign(document.createElement('i'), { className: p.icon });
    const img = Object.assign(document.createElement('img'), { alt: '', src: `${SDK.replace(/[^/]+\/$/, '')}ui/2.0.0/images/auth/${p.icon}.svg` });
    img.addEventListener('error', () => i.remove());
    i.append(img);
    b.append(i, `Continue with ${p.name}`);
    b.addEventListener('click', () => attempt(() => backend.signInWith(p.id)));
    $('providers').append(b);
  }

  $('switch').addEventListener('click', () => setMode(!creating));
  $('email-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const email = $('email').value.trim(), password = $('password').value;
    if (!email) { say('Enter your email.'); $('email').focus(); return; }
    if (creating && password.length < 8) { say('Choose a password with at least 8 characters.'); $('password').focus(); return; }
    attempt(() => (creating ? backend.createWithEmail(email, password) : backend.signInWithEmail(email, password)));
  });
  $('forgot').addEventListener('click', async () => {
    const email = $('email').value.trim();
    if (!email) { say('Type your email above first, then choose "Forgot password?" again.'); $('email').focus(); return; }
    // The same answer whether or not the account exists, so nobody can check who has one.
    const sent = 'If that email has an account, a reset link is on its way.';
    try { await backend.resetPassword(email); say(sent, true); } catch (err) { if (err?.code === 'auth/user-not-found') say(sent, true); else say(explain(err)); }
  });
  $('age-yes').addEventListener('click', finish);
  $('age-no').addEventListener('click', async () => {
    declined = true;
    try { await session.declineAge(); say(''); show('v-young'); } catch (err) { declined = false; say(explain(err) || 'That didn\'t work. Try again.'); }
  });
}
main();
