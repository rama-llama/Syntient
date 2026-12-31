// The panel where shortcuts are changed. keys.js has the rules.
import { ICON, el } from './menus.js?v=24';
import { KEYS, combo, label, refuse, warn } from './keys.js?v=24';
import { hint, openPanel, section, syncPanel } from './panel.js?v=24';

const nameOf = (id) => KEYS.find((k) => k.id === id).name;
export function openKeys({ keys, from, gone, did }) {
  const said = el('div', { className: 'warns' }); said.setAttribute('role', 'status'); let note = '';
  said.sync = () => { const all = keys.clashes(); said.replaceChildren(...(note ? [el('p', { className: 'side-note', textContent: note })] : []), ...all.map(([c, a, b]) => el('div', { className: 'warn' }, el('p', { textContent: `${label(c)} is set for both “${nameOf(a)}” and “${nameOf(b)}”. Only “${nameOf(a)}” works.` }), el('div', { className: 'btns' }, el('button', { type: 'button', className: 'btn', textContent: `Use it for “${nameOf(b)}”`, onclick: () => change(a, keys.of(a).filter((k) => k !== c)) }), el('button', { type: 'button', className: 'btn', textContent: `Keep “${nameOf(a)}”`, onclick: () => change(b, keys.of(b).filter((k) => k !== c)) }))))); };
  function change(id, list, t = '') { keys.set(id, list); note = t; did(); syncPanel(); }
  function line({ id, name }) {
    const b = el('button', { type: 'button', className: 'keycap' }), back = el('button', { type: 'button', className: 'rs', innerHTML: ICON.undo, title: 'Back to the usual', onclick: () => { keys.reset(id); note = ''; did(); syncPanel(); b.focus(); } }), r = el('div', { className: 'r' }, el('span', { className: 'l', textContent: name }), b, back); r.dataset.words = `${name} shortcut key`.toLowerCase(); back.setAttribute('aria-label', `${name}: back to the usual`); let on = false;
    const stop = () => { on = false; b.classList.remove('on'); r.sync(); };
    b.onclick = () => { on = true; b.classList.add('on'); b.textContent = 'Press keys…'; b.setAttribute('aria-label', `${name}: press the new keys. Escape cancels, Backspace clears`); }; b.onblur = () => on && stop();
    b.onkeydown = (e) => { if (!on) return; if (e.key === 'Tab') return; e.preventDefault(); e.stopPropagation(); if (e.key === 'Escape') return stop(); if (e.key === 'Backspace' && !e.metaKey && !e.ctrlKey) { on = false; b.classList.remove('on'); return change(id, []); } const c = combo(e); if (!c) return; const no = refuse(c); if (no) { note = no; stop(); return said.sync(); } on = false; b.classList.remove('on'); change(id, [c], warn(c)); };
    r.sync = () => { if (on) return; const l = keys.of(id).map(label); b.textContent = l.length ? l.join(' or ') : 'None'; b.setAttribute('aria-label', `${name}: ${l.length ? l.join(' or ') : 'no shortcut'}. Press to change`); const ch = keys.changed(id); r.classList.toggle('ch', ch); back.hidden = !ch; }; return r;
  }
  openPanel({ kind: 'keys', from, gone, find: 'Search shortcuts', title: () => 'Shortcuts', sub: () => 'Press one to change it', parts: [said, ...[...new Set(KEYS.map((k) => k.group))].map((g) => section(g, ...KEYS.filter((k) => k.group === g).map(line))), hint('Backspace clears a shortcut and Escape leaves it as it was. Arrow keys always move modules, and Shift with arrows resizes them.')], foot: [el('button', { type: 'button', className: 'btn', textContent: 'Reset all', onclick: () => { keys.reset(); note = ''; did(); syncPanel(); } })] });
}
