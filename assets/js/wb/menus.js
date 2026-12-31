// Icons, and the pop-up menu every "⋯" and drop-down button shares. On a phone it's a sheet at the bottom of the screen.
export const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
const icon = (d) => `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="${d}"/></svg>`;
export const ICON = Object.fromEntries(Object.entries({
  why: 'M6 11.500h4M6.500 13.500h3M8 2.500a4.200 4.200 0 0 0-2.500 7.500c.4.400.6.900.6 1.500h3.800c0-.6.2-1.100.6-1.500A4.200 4.200 0 0 0 8 2.500z', grip: 'M5.500 3.500h.01M5.500 8h.01M5.500 12.500h.01M10.500 3.500h.01M10.500 8h.01M10.500 12.500h.01', close: 'M4 4l8 8M12 4l-8 8', help: 'M6 6.200a2 2 0 1 1 2.900 1.800c-.6.300-.9.700-.9 1.400M8 12h.01',
  more: 'M3.500 8h.01M8 8h.01M12.500 8h.01', lock: 'M4.500 7.500h7v5.500h-7zM6 7.500V5.200a2 2 0 0 1 4 0v2.300', undo: 'M6 3 3 6l3 3M3 6h6.500a3.200 3.200 0 0 1 0 6.400H6', redo: 'M10 3l3 3-3 3M13 6H6.500a3.200 3.200 0 0 0 0 6.400H10',
  minus: 'M3.500 8h9', plus: 'M8 3.500v9M3.500 8h9', open: 'M4 6l4 4 4-4', tick: 'M3.500 8.500l3 3 6-7',
  left: 'M2.500 2v12M5 4.500h8M5 9.500h5', middle: 'M8 2v12M3.500 4.500h9M5.500 9.500h5', right: 'M13.500 2v12M3 4.500h8M6 9.500h5', top: 'M2 2.500h12M4.500 5v8M9.500 5v5', centre: 'M2 8h12M4.500 3.500v9M9.500 5.500v5', bottom: 'M2 13.500h12M4.500 3v8M9.500 6v5',
  across: 'M2.500 3v10M13.500 3v10M6.500 5h3v6h-3z', down: 'M3 2.500h10M3 13.500h10M5 6.500h6v3H5z',
}).map(([k, d]) => [k, icon(d)]));
export const phone = () => matchMedia('(max-width: 860px)').matches;

let open = null;
export const closeMenu = (back) => open?.(back);
export const menuOpen = () => !!open;
// at: the button it belongs to. items() gives the rows, and runs again after a choice so notes stay right:
//   '-' a line, { note }, { t, k, do, off, on } a button with its key or a tick when it's on, { pick } a drop-down, { row } buttons side by side, { icons, cols }
export function menu({ at, title, items, wide }) {
  const again = open?.at === at; closeMenu(); if (again) return;
  const sheet = phone(), box = el('div', { className: `pop${sheet ? ' sheet' : ''}` }), shade = el('div', { className: 'shade' }); box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', title); if (wide) box.style.setProperty('--w', `${wide}px`);
  const press = (i, body) => { const b = el('button', { type: 'button', disabled: !!i.off, onclick: () => { if (!i.stay) close(true); i.do(); if (i.stay) draw(); } }); b.append(...body); if (i.label) { b.title = i.label; b.setAttribute('aria-label', i.label); } return b; };
  const row = (i) => {
    if (i === '-') return el('hr');
    if (i.note) return el('small', { textContent: i.note });
    if (i.pick) { const p = i.pick, s = el('select', { onchange: () => { p.set(s.value); draw(); } }, ...p.options.map(([v, t]) => new Option(t, v))); s.value = p.value; return el('label', { className: 'field' }, el('b', { textContent: p.label }), s, ...(p.note ? [el('small', { textContent: p.note })] : [])); }
    if (i.row) return el('div', { className: 'two' }, ...i.row.map((k) => press(k, [k.t])));
    if (i.icons) { const g = el('div', { className: 'al' }, ...i.icons.map((k) => { const b = press(k, []); b.innerHTML = ICON[k.icon]; return b; })); g.style.gridTemplateColumns = `repeat(${i.cols}, 1fr)`; return g; }
    const key = i.k && !sheet ? [el('kbd', { textContent: i.k })] : i.on ? [el('span', { innerHTML: ICON.tick })] : [], b = press(i, [el('span', { textContent: i.t }), ...key]); if ('on' in i) b.setAttribute('aria-pressed', !!i.on); return b;
  };
  const controls = () => [...box.querySelectorAll('button:not(:disabled), select')];
  function draw() {
    const k = controls().indexOf(document.activeElement); box.replaceChildren(...items().map(row));
    if (sheet) box.prepend(el('div', { className: 'sheet-head' }, el('h2', { textContent: title }), el('button', { type: 'button', className: 'btn', textContent: 'Done', onclick: () => close(true) })));
    controls()[k]?.focus();
  }
  function place() { if (sheet) return; const r = at.getBoundingClientRect(), w = box.offsetWidth, h = box.offsetHeight, y = r.bottom + 6 + h > innerHeight - 8 ? r.top - 6 - h : r.bottom + 6; box.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, r.right - w))}px`; box.style.top = `${Math.max(8, Math.min(innerHeight - h - 8, y))}px`; }
  function close(back) { removeEventListener('pointerdown', out, true); removeEventListener('resize', off); box.remove(); shade.remove(); at.setAttribute('aria-expanded', 'false'); open = null; if (back && at.isConnected) at.focus({ preventScroll: true }); }
  const off = () => close(), out = (e) => { if (!box.contains(e.target) && !at.contains(e.target)) { if (e.target === shade) e.preventDefault(); close(); } };
  box.onkeydown = (e) => {
    const all = controls(), k = all.indexOf(document.activeElement), go = (n) => { e.preventDefault(); all[(n + all.length) % all.length].focus(); };
    if (e.key === 'Escape') { e.preventDefault(); close(true); } else if (e.key === 'Tab') go(k + (e.shiftKey ? -1 : 1)); else if (document.activeElement.tagName !== 'SELECT' && e.key === 'ArrowDown') go(k + 1); else if (document.activeElement.tagName !== 'SELECT' && e.key === 'ArrowUp') go(k - 1);
    e.stopPropagation();
  };
  if (sheet) document.body.append(shade); document.body.append(box); draw(); place(); at.setAttribute('aria-expanded', 'true');
  open = close; open.at = at; addEventListener('pointerdown', out, true); addEventListener('resize', off); controls()[sheet ? 1 : 0]?.focus({ preventScroll: true });
}
