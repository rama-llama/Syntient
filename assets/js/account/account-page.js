import './header.js';
import { accountsAvailable, PROVIDERS } from './config.js';
import { explain } from './errors.js';
import { LESSONS, lessonProgress, loadCode } from '../progress.js';

const $ = (id) => document.getElementById(id);
function say(id, text, good = false) { $(id).className = 'feedback ' + (good ? 'good' : 'nope'); $(id).textContent = text || ''; }

async function main() {
  if (!accountsAvailable()) { $('v-wait').hidden = true; $('v-off').hidden = false; return; }
  let session, backend, me = null, named = false, leaving = false;
  try { ({ session, backend } = await (await import('./index.js')).start()); } catch {
    $('v-wait').textContent = 'Couldn\'t load your account. Check your connection, then reload the page.'; return;
  }

  session.subscribe((s) => {
    if (leaving) return;
    if (s.status === 'out' || s.status === 'needs-age') { location.replace('../sign-in/?next=account/'); return; }
    if (s.status !== 'in') return;
    $('v-wait').hidden = true; $('v-account').hidden = false;
    if (!named) { $('name').value = s.name; named = true; }
    if (me?.uid !== s.user.uid) { me = s.user; drawWays(); drawVerify(); }
    drawSaved(s);
  });
  document.addEventListener('progress-change', () => drawSaved(session.state));

  function drawSaved(s) {
    const parts = Object.entries(LESSONS).map(([id, l], i) => {
      const { done, total } = lessonProgress(id);
      return `Lesson ${i + 1}, ${l.title.toLowerCase()}: ${done} of ${total} challenges${loadCode(id) !== null ? ', and your Python lab code' : ''}.`;
    });
    $('saved-list').textContent = parts.join(' ') + (s.tooLong ? ' Your lab code is too long to save to your account, so it\'s only in this browser.' : '');
  }

  function drawVerify() {
    $('verify').hidden = !me.providers.includes('password') || me.emailVerified;
    $('verify-email').textContent = me.email || '';
  }

  function drawWays() {
    const all = [...PROVIDERS.filter((p) => p.on || me.providers.includes(p.id)), ...(me.email ? [{ id: 'password', name: 'Email and password' }] : [])];
    $('ways').replaceChildren(...all.map((p) => {
      const li = document.createElement('li'), has = me.providers.includes(p.id);
      li.append(p.name);
      if (has) li.append(Object.assign(document.createElement('span'), { className: 'on', textContent: '✓ Connected' }));
      if (!has || me.providers.length > 1) {
        const b = Object.assign(document.createElement('button'), { type: 'button', className: 'linkish', textContent: has ? 'Disconnect' : 'Connect', ariaLabel: `${has ? 'Disconnect' : 'Connect'} ${p.name}` });
        b.addEventListener('click', () => (has ? change(() => backend.unlink(p.id), `${p.name} is disconnected.`)
          : p.id === 'password' ? openPassword() : change(() => backend.link(p.id), `${p.name} is connected.`)));
        li.append(b);
      }
      return li;
    }));
  }
  async function change(work, done) {
    say('ways-msg', '');
    try { me = await work(); drawWays(); drawVerify(); say('ways-msg', done, true); return true; } catch (err) { say('ways-msg', explain(err)); return false; }
  }
  function openPassword() { $('pw-email').textContent = me.email; $('pw-form').hidden = false; $('new-pw').focus(); }
  $('pw-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    if ($('new-pw').value.length < 8) { say('ways-msg', 'Choose a password with at least 8 characters.'); return; }
    if (await change(() => backend.linkPassword($('new-pw').value), 'Password added.')) { $('new-pw').value = ''; $('pw-form').hidden = true; }
  });

  $('name-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try { await session.rename($('name').value); $('name').value = session.state.name; say('name-msg', 'Saved.', true); } catch (err) { say('name-msg', explain(err)); }
  });
  $('verify-again').addEventListener('click', async () => {
    try { await backend.sendVerification(); say('verify-msg', 'Sent. Check your spam folder too.', true); } catch (err) { say('verify-msg', explain(err)); }
  });
  $('download').addEventListener('click', async () => {
    try {
      const url = URL.createObjectURL(new Blob([JSON.stringify(await session.exportData(), null, 2)], { type: 'application/json' }));
      Object.assign(document.createElement('a'), { href: url, download: 'neurobridge-my-data.json' }).click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      say('data-msg', '');
    } catch (err) { say('data-msg', explain(err)); }
  });

  async function out(force) {
    say('out-msg', '');
    leaving = true;
    try {
      if (await session.signOut(force)) { location.replace('../'); return; }
      say('out-msg', 'Your latest work isn\'t in your account yet. Check your connection and try again.');
      $('sign-out-anyway').hidden = false;
    } catch (err) { say('out-msg', explain(err)); }
    leaving = false;
  }
  $('sign-out').addEventListener('click', () => out(false));
  $('sign-out-anyway').addEventListener('click', () => out(true));

  const asking = (on) => { $('del-idle').hidden = on; $('del-form').hidden = !on; $('del-pw-row').hidden = PROVIDERS.some((p) => me.providers.includes(p.id)); say('del-msg', ''); };
  $('del-ask').addEventListener('click', () => { asking(true); $('del-keep').focus(); });
  $('del-keep').addEventListener('click', () => { asking(false); $('del-ask').focus(); });
  $('del-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    $('del-go').disabled = true; leaving = true;
    try { await session.deleteAccount($('del-pw-row').hidden ? null : $('del-pw').value); location.replace('../'); } catch (err) { leaving = false; say('del-msg', explain(err)); }
    $('del-go').disabled = false;
  });
}
main();
