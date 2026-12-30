// One session per page, shared by the header and the account pages.
import { store } from '../progress.js';
import { createSession } from './session.js';

let ready = null;
export function start() {
  ready ??= (async () => {
    const backend = await import('./backend.js');
    const session = createSession({ backend, store });
    document.addEventListener('progress-change', (e) => { if (e.detail?.source !== 'sync') session.changed(!!e.detail?.code); });
    window.addEventListener('online', () => { if (session.state.status === 'in') session.sync(); });
    document.addEventListener('visibilitychange', () => {
      if (session.state.status !== 'in') return;
      // Leaving: save now. Coming back: pick up work from another computer.
      if (document.visibilityState === 'visible' || session.state.saving !== 'saved') session.sync();
    });
    backend.onUser((u) => session.userChanged(u));
    return { session, backend };
  })();
  ready.catch(() => { ready = null; });
  return ready;
}
