// Search everything: every action, view, module and setting in one list. find() is pure; the rest is the dialog.
import { el } from './menus.js?v=21';

const low = (t) => String(t).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’']/g, '');
// Every word typed has to be somewhere in an entry. Matches at the start of its name come first, then in its name, then in its description
export function find(list, typed, most = 60) {
  const words = low(typed).split(/\s+/).filter(Boolean); if (!words.length) return list.filter((c) => c.top).slice(0, most);
  const score = (c) => { const n = low(c.name), all = `${n} ${low(c.group)} ${low(c.words || '')} ${low(c.about || '')}`; let s = 0; for (const w of words) { const at = n.indexOf(w); if (at === 0) s += 6; else if (at > 0 && /\W/.test(n[at - 1])) s += 4; else if (at > 0) s += 2; else if (all.includes(w)) s += 1; else return 0; } if (n === words.join(' ')) s += 10; return s + (c.off ? -0.5 : 0) + (c.boost || 0); };
  return list.map((c, i) => [score(c), i, c]).filter(([s]) => s > 0).sort((a, b) => b[0] - a[0] || a[1] - b[1]).slice(0, most).map(([, , c]) => c);
}

// all(): every entry, made fresh each time it opens: { name, group, about, words, key, top, off, do }. off says why it can't be used now.
export function createCommands({ all }) {
  const q = el('input', { type: 'text', placeholder: 'Search actions, views, modules and settings', autocomplete: 'off', spellcheck: false }), list = el('div', { id: 'cmd-list', className: 'cmd-list' }), box = el('dialog', { className: 'cmd' }, el('div', { className: 'cmd-head' }, q, el('button', { type: 'button', className: 'btn', textContent: 'Close', onclick: () => box.close() })), list); let entries = [], shown = [], at = 0;
  box.setAttribute('aria-label', 'Search everything'); q.setAttribute('role', 'combobox'); q.setAttribute('aria-label', 'Search everything'); q.setAttribute('aria-expanded', 'true'); q.setAttribute('aria-controls', 'cmd-list'); list.setAttribute('role', 'listbox'); list.setAttribute('aria-label', 'Results'); document.body.append(box);
  function mark(k, move) { at = k; [...list.querySelectorAll('[role=option]')].forEach((b, i) => b.setAttribute('aria-selected', String(i === at))); const on = list.querySelector('[aria-selected=true]'); if (on) { q.setAttribute('aria-activedescendant', on.id); if (move) on.scrollIntoView({ block: 'nearest' }); } else q.removeAttribute('aria-activedescendant'); }
  function draw() {
    shown = find(entries, q.value); list.replaceChildren(); let g = ''; shown.forEach((c, i) => { if (c.group !== g) { g = c.group; list.append(el('small', { textContent: g })); } const b = el('button', { type: 'button', id: `cmd-${i}`, tabIndex: -1, onclick: () => run(i), onpointermove: () => at !== i && mark(i) }, el('span', { textContent: c.name }), ...(c.off || c.about ? [el('small', { textContent: c.off || c.about })] : []), ...(c.key ? [el('kbd', { textContent: c.key })] : [])); b.setAttribute('role', 'option'); if (c.off) b.setAttribute('aria-disabled', 'true'); list.append(b); });
    if (!shown.length) list.append(el('p', { className: 'side-note', textContent: 'Nothing matches. Try a simpler word.' })); list.scrollTop = 0; mark(0);
  }
  // The dialog closes first, so whatever runs can open a panel or move the focus itself
  function run(i) { const c = shown[i]; if (!c || c.off) return; box.close(); c.do(); }
  q.oninput = draw; q.onkeydown = (e) => { const n = shown.length; if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (n) mark((at + (e.key === 'ArrowDown' ? 1 : -1) + n) % n, true); } else if (e.key === 'Enter') { e.preventDefault(); run(at); } };
  box.onclick = (e) => { if (e.target === box) box.close(); };
  return { open(text = '') { if (box.open) return box.close(); entries = all(); q.value = text; box.showModal(); draw(); q.focus(); }, get isOpen() { return box.open; } };
}
