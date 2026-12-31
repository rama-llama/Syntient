// Keyboard shortcuts: which there are, what they're set to, and whether two clash. Nothing here touches the page.
// A combination is written "mod+shift+z". mod is ⌘ on a Mac and Ctrl elsewhere.
export const mac = /Mac|iP/.test(globalThis.navigator?.platform || '');
const STORE = 'neurobridge.keys';
// first: works while the canvas is empty too. Anything without a key can be given one
export const KEYS = [
  ['commands', 'Search everything', 'Anywhere', ['mod+k']], ['add', 'Add a view', 'Anywhere', ['a']], ['side', 'Show or hide the settings panel', 'Anywhere', ['mod+b']], ['foot', 'Show or hide the bottom bar', 'Anywhere', []], ['play', 'Play or pause', 'Anywhere', ['p']],
  ['undo', 'Undo', 'Anywhere', ['mod+z']], ['redo', 'Redo', 'Anywhere', ['mod+shift+z', 'mod+y']],
  ['all', 'Select every module', 'On the canvas', ['mod+a']], ['copy', 'Duplicate', 'Selected modules', ['mod+d']], ['group', 'Group or ungroup', 'Selected modules', ['mod+g']], ['shut', 'Collapse or open up', 'Selected modules', ['c']], ['lock', 'Lock or unlock', 'Selected modules', ['l']], ['big', 'Enlarge, or back to its size', 'Selected modules', ['e']], ['remove', 'Remove', 'Selected modules', ['delete', 'backspace']],
  ['tune', 'Settings of a module', 'Selected modules', ['s']], ['look', 'Appearance of a module', 'Selected modules', []], ['links', 'Connections of a module', 'Selected modules', []], ['explain', 'Explain a module', 'Selected modules', ['x']],
  ['fit', 'Fit everything', 'On the canvas', ['1']], ['fitsel', 'Fit what’s selected', 'On the canvas', ['2']], ['full', 'Full size', 'On the canvas', ['0']], ['in', 'Zoom in', 'On the canvas', ['+', '=']], ['out', 'Zoom out', 'On the canvas', ['-']], ['tidy', 'Tidy up', 'On the canvas', []],
].map(([id, name, group, usual]) => ({ id, name, group, usual }));
const ids = KEYS.map((k) => k.id), NAMED = { ' ': 'space', arrowleft: 'left', arrowright: 'right', arrowup: 'up', arrowdown: 'down', esc: 'escape', del: 'delete' };
// These do something else: they move modules, leave things, or step through the page
const FIXED = ['escape', 'tab', 'shift+tab', 'enter', 'space', 'left', 'right', 'up', 'down', 'shift+left', 'shift+right', 'shift+up', 'shift+down'];
// Browsers keep these for themselves, so a page may never hear them
const BROWSER = ['c', 'v', 'x', 'w', 't', 'n', 'q', 'r', 'l', 'p', 's', 'f', 'h', 'm', ',', ...'123456789'].map((k) => `mod+${k}`).concat(['mod+shift+t', 'mod+shift+n', 'mod+shift+w', 'mod+shift+r']);
const FORM = /^(mod\+)?(ctrl\+)?(alt\+)?(shift\+)?([a-z0-9]|[^\sa-z0-9A-Z]|space|escape|tab|enter|delete|backspace|home|end|pageup|pagedown|left|right|up|down|f\d{1,2})$/;

// The combination someone pressed, or '' for a Shift or Ctrl by itself
export function combo(e) {
  let k = (e.key || '').toLowerCase(); if (['shift', 'control', 'alt', 'meta', 'dead', 'process', 'unidentified', ''].includes(k)) return ''; if (e.altKey && /^(Key|Digit)/.test(e.code || '')) k = e.code.replace(/^(Key|Digit)/, '').toLowerCase(); k = NAMED[k] || k;
  const plain = k.length > 1 || /[a-z0-9]/.test(k), mod = mac ? e.metaKey : e.ctrlKey, other = mac ? e.ctrlKey : e.metaKey; const c = `${mod ? 'mod+' : ''}${other ? 'ctrl+' : ''}${e.altKey ? 'alt+' : ''}${e.shiftKey && plain ? 'shift+' : ''}${k}`; return FORM.test(c) ? c : '';
}
const SIGNS = { mod: mac ? '⌘' : 'Ctrl', ctrl: mac ? '⌃' : 'Win', alt: mac ? '⌥' : 'Alt', shift: mac ? '⇧' : 'Shift', delete: 'Del', backspace: mac ? 'Delete' : 'Backspace', left: '←', right: '→', up: '↑', down: '↓' };
export const label = (c) => { if (!c) return ''; const last = c.endsWith('+') ? '+' : c.split('+').pop(), before = c.slice(0, c.length - last.length).split('+').filter(Boolean), t = SIGNS[last] || (last.length === 1 ? last.toUpperCase() : last[0].toUpperCase() + last.slice(1)); return [...before.map((k) => SIGNS[k]), t].join(mac ? '' : '+'); };

// Saved shortcuts are never trusted: only known actions with combinations that make sense, two for each at most
export function cleanKeys(raw) { const out = {}; if (raw && typeof raw === 'object' && !Array.isArray(raw)) for (const id of ids) if (Object.hasOwn(raw, id) && Array.isArray(raw[id])) out[id] = [...new Set(raw[id].filter((c) => typeof c === 'string' && FORM.test(c) && !FIXED.includes(c)))].slice(0, 2); return out; }
const same = (a, b) => a.length === b.length && a.every((c) => b.includes(c));
export function createKeys(get = () => { try { return JSON.parse(localStorage.getItem(STORE)); } catch { return null; } }, put = (v) => { try { localStorage.setItem(STORE, JSON.stringify(v)); } catch { /* it still works, just isn't remembered */ } }) {
  let mine = cleanKeys(get()); const of = (id) => mine[id] ?? KEYS.find((k) => k.id === id)?.usual ?? [];
  return {
    of, label: (id) => label(of(id)[0]), find: (e) => { const c = combo(e); return c ? ids.find((id) => of(id).includes(c)) || '' : ''; },      // when two clash, the first in the list wins
    changed: (id) => !!mine[id], reset(id) { if (id) delete mine[id]; else mine = {}; put(mine); },
    set(id, list) { const c = cleanKeys({ [id]: list })[id]; if (!c) return; const u = KEYS.find((k) => k.id === id).usual; if (same(c, u)) delete mine[id]; else mine[id] = c; put(mine); },
    // Every combination two actions share: [combination, the one that works, the one that doesn't]
    clashes() { const seen = new Map(), out = []; for (const id of ids) for (const c of of(id)) { if (seen.has(c)) out.push([c, seen.get(c), id]); else seen.set(c, id); } return out; },
  };
}
// Why a combination can't be used, or might not work
export const refuse = (c) => (!c ? 'That key can’t be used by itself.' : FIXED.includes(c) ? `${label(c)} already moves things or steps through the page, so it can’t be changed.` : ''), warn = (c) => (BROWSER.includes(c) ? `Your browser may keep ${label(c)} for itself, so it might not work here.` : '');
