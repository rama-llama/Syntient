// The settings panel beside the canvas: search at the top, the usual settings first and the rest under "More". On a phone it's a
// sheet at the bottom. The theme editor and each module's look are both one of these.
import { ICON, el, phone } from './menus.js?v=28';

let open = null;
export const panelKind = () => open?.kind || '';
export const closePanel = (back = true) => open?.close(back);
export const syncPanel = () => open?.sync();

// Controls. Each has sync(), which shows the value as it is now. try_: shown while it moves, before it's let go.
const named = (n, label) => { n.setAttribute('aria-label', label); return n; };
export const tick = (label, get, set) => { const i = named(el('input', { type: 'checkbox', onchange: () => set(i.checked) }), label); i.sync = () => { i.checked = get(); }; return i; };
export const pick = (label, options, get, set) => { const s = named(el('select', { onchange: () => set(s.value) }, ...options.map(([v, t]) => new Option(t, v))), label); s.sync = () => { s.value = get(); }; return s; };
export function seg(label, options, get, set) { const g = el('div', { className: 'seg', role: 'group', ariaLabel: label }, ...options.map(([v, t]) => { const b = el('button', { type: 'button', textContent: t, onclick: () => set(v) }); b.dataset.k = v; return b; })); g.sync = () => [...g.children].forEach((b) => b.setAttribute('aria-pressed', b.dataset.k === get())); return g; }
export function color(label, get, set, try_) { const i = named(el('input', { type: 'color', oninput: () => { t.textContent = i.value; try_?.(i.value); }, onchange: () => set(i.value) }), label), t = el('span'), b = el('label', { className: 'sw' }, i, t); b.sync = () => { i.value = get(); t.textContent = get(); }; return b; }
export function range(label, { min, max, step, say }, get, set, try_) { const o = el('output'), i = named(el('input', { type: 'range', min, max, step, oninput: () => { o.textContent = say(+i.value); i.setAttribute('aria-valuetext', say(+i.value)); try_?.(+i.value); }, onchange: () => set(+i.value) }), label), g = el('span', { className: 'rg' }, i, o); g.sync = () => { i.value = get(); o.textContent = say(get()); i.setAttribute('aria-valuetext', say(get())); }; return g; }
export function text(label, { long, most, hint }, get, set) { const i = named(el(long ? 'textarea' : 'input', { maxLength: most, placeholder: hint || '', onchange: () => set(i.value.trim()) }), label); if (!long) i.type = 'text'; i.sync = () => { if (document.activeElement !== i) i.value = get(); }; return i; }
export function number(label, { hint }, get, set) { const i = named(el('input', { type: 'number', min: 0, step: 'any', placeholder: hint, onchange: () => set(i.value === '' ? null : +i.value, i) }), label); i.sync = () => { if (document.activeElement !== i) i.value = get() ?? ''; }; return i; }

// One line of the panel. isSet: has it been changed? A dot and an arrow back appear when it has. words: more for the search to find.
export function row(label, control, { isSet, reset, words = '', wide } = {}) {
  const back = el('button', { type: 'button', className: 'rs', innerHTML: ICON.undo, title: 'Back to the usual', onclick: () => { reset(); control.querySelector?.('input, select, button')?.focus() ?? control.focus?.(); } }), r = el('div', { className: `r${wide ? ' wide' : ''}` }, el('span', { className: 'l', textContent: label }), control, back);
  back.setAttribute('aria-label', `${label}: back to the usual`); r.dataset.words = `${label} ${words}`.toLowerCase(); r.sync = () => { control.sync?.(); const on = !!isSet?.(); r.classList.toggle('ch', on); back.hidden = !on; }; return r;
}
export const section = (title, ...rows) => { const s = el('section', { className: 'sec' }, ...(title ? [el('h3', { textContent: title })] : []), ...rows); s.sync = () => rows.forEach((r) => r.sync?.()); return s; };
export const more = (about, ...parts) => { const d = el('details', { className: 'more' }, el('summary', {}, el('b', { textContent: 'More' }), el('small', { textContent: about }), el('span', { innerHTML: ICON.open })), ...parts); d.sync = () => parts.forEach((p) => p.sync?.()); return d; };
export const hint = (t) => el('p', { className: 'side-note', textContent: t });

// title(), sub(): read again on every sync. parts: what's in it. foot: its buttons. from: what gets the focus back. gone: runs when it closes.
export function openPanel({ kind, title, sub, parts, foot, from, gone, find = 'Search settings' }) {
  closePanel(false); const sheet = phone(), h = el('h2'), s = el('small'), done = el('button', { type: 'button', className: 'btn', textContent: 'Done', onclick: () => close(true) }), q = el('input', { type: 'search', className: 'find', placeholder: find, autocomplete: 'off', oninput: () => look(), hidden: !find }), none = el('p', { className: 'side-note', hidden: true, textContent: 'Nothing matches. Try a simpler word.' });
  const bd = el('div', { className: 'bd' }, ...parts, none), box = el('aside', { className: `panel${sheet ? ' sheet' : ''}` }, el('div', { className: 'hd' }, el('div', {}, h, s), done), q, bd, el('div', { className: 'ft' }, ...foot)), shade = el('div', { className: 'shade' }); q.setAttribute('aria-label', 'Search settings');
  function look() { const w = q.value.trim().toLowerCase(); let any = !w; for (const r of bd.querySelectorAll('.r')) { r.hidden = !!w && !w.split(/\s+/).every((k) => r.dataset.words.includes(k)); any ||= !r.hidden; } for (const n of bd.querySelectorAll('.sec')) n.hidden = !!w && !n.querySelector('.r:not([hidden])'); for (const d of bd.querySelectorAll('details.more')) { d.hidden = !!w && !d.querySelector('.r:not([hidden])'); if (w) d.open = true; } for (const p of bd.querySelectorAll('.warns')) p.hidden = !!w; none.hidden = any; }
  function sync() { h.textContent = title(); s.textContent = sub(); box.setAttribute('aria-label', `${title()}: settings`); parts.forEach((p) => p.sync?.()); }
  function close(back) { if (open?.box !== box) return; open = null; wide.removeEventListener('change', gone_); box.remove(); shade.remove(); document.body.classList.remove('picking'); gone?.(); if (back && from?.isConnected) from.focus({ preventScroll: true }); }
  const wide = matchMedia('(max-width: 860px)'), gone_ = () => close(false); wide.addEventListener('change', gone_);
  box.onkeydown = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); return close(true); }
    if (e.key === 'Tab' && sheet) { const all = [...box.querySelectorAll('button, input, select, textarea, summary')].filter((n) => !n.disabled && n.offsetParent), k = all.indexOf(document.activeElement), n = k + (e.shiftKey ? -1 : 1); if (n < 0 || n >= all.length) { e.preventDefault(); all[(n + all.length) % all.length].focus(); } }
  };
  shade.onclick = () => close(true); open = { kind, box, close, sync };
  if (sheet) { document.body.append(shade, box); box.setAttribute('role', 'dialog'); } else { document.querySelector('.wb-body').append(box); document.body.classList.add('picking'); }
  sync(); (sheet || !find ? done : q).focus({ preventScroll: true }); return open;
}
