// Hands finished challenges from the old address to the new one, inside the link (the part after #, which browsers don't send to servers).
// Lab code is never carried or accepted here: a link must not be able to put code in someone's editor.
import { clean } from './merge.js';

export function packMove(progress) {
  const json = JSON.stringify(clean({ progress }).progress);
  return 'nbmove=' + btoa(json).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function readMove(hash) {
  const m = /^#?nbmove=([A-Za-z0-9_-]{1,8000})$/.exec(hash || '');
  if (!m) return null;
  try {
    const { progress } = clean({ progress: JSON.parse(atob(m[1].replace(/-/g, '+').replace(/_/g, '/'))) });
    return { progress, resets: {}, code: {} };
  } catch { return null; }
}
