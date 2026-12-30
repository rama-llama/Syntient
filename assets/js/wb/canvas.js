// The canvas: an empty space people add views to, then move and resize as they like.
import { COLS, bottom, fit, place, reading, restore, spot, tidy } from './layout.js?v=7';

const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
const icon = (d) => `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="${d}"/></svg>`;
const ICON = { grip: icon('M5.500 3.500h.01M5.500 8h.01M5.500 12.500h.01M10.500 3.500h.01M10.500 8h.01M10.500 12.500h.01'), close: icon('M4 4l8 8M12 4l-8 8'), help: icon('M6 6.200a2 2 0 1 1 2.900 1.800c-.6.300-.9.700-.9 1.400M8 12h.01') };

// make(id) -> { head, body, view } builds a view. changed(ids) runs after anything is added or removed.
// sure(q) -> how sure we are of a view's answer: { level, mark, name, say, why }, or null for nothing to say.
export function createCanvas({ grid, say, views, make, changed, openGallery, sure }) {
  let items = [], key = null, cards = new Map(), undo = null;
  const byId = (id) => views.find((v) => v.id === id), narrow = () => matchMedia('(max-width: 860px)').matches;
  const saved = () => { try { return JSON.parse(localStorage.getItem('neurobridge.canvas.v1') || '{}'); } catch { return {}; } };
  function save() { if (!key) return; try { localStorage.setItem('neurobridge.canvas.v1', JSON.stringify({ ...saved(), [key]: items })); } catch { /* storage blocked: it still works, just isn't remembered */ } }

  function lay(list = items) {
    const order = reading(list), rows = Math.max(bottom(list) + 2, 6);
    grid.style.setProperty('--rows', rows);
    order.forEach((i, k) => { const c = cards.get(i.id); if (!c) return; c.sec.style.gridColumn = `${i.x + 1} / span ${i.w}`; c.sec.style.gridRow = `${i.y + 1} / span ${i.h}`; c.sec.style.setProperty('--h', i.h); c.sec.style.order = k; });
    grid.classList.toggle('empty', !list.length);
  }
  const cell = () => { const s = getComputedStyle(grid), gap = parseFloat(s.columnGap), w = (grid.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight) + gap) / COLS, h = parseFloat(s.gridAutoRows) + gap; return { w, h, l: parseFloat(s.paddingLeft), t: parseFloat(s.paddingTop) }; };
  function cellAt(e) { const c = cell(), r = grid.getBoundingClientRect(); return { x: Math.floor((e.clientX - r.left - c.l) / c.w), y: Math.floor((e.clientY - r.top + grid.scrollTop - c.t) / c.h) }; }

  function build(id) {
    const q = byId(id), sub = el('span', { className: 'sub' }), head = el('div', { className: 'vh' }), body = el('div', { className: 'vb' });
    const grip = el('button', { type: 'button', className: 'grip', innerHTML: ICON.grip, title: 'Drag to move. Arrow keys move, Shift and arrows resize.', ariaLabel: `Move or resize ${q.title}. Arrow keys move, Shift and arrow keys resize.` });
    head.append(grip, el('h2', { textContent: q.title }), sub);
    const how = el('p', { className: 'how', hidden: true, textContent: q.help }), corner = el('div', { className: 'corner', title: 'Drag to resize' }), trust = el('div', { className: 'sure' }), sec = el('section', { className: 'view', id: 'v-' + id }, head, how, body, trust, corner);
    sec.setAttribute('aria-label', q.title);
    const v = make(q, body, head, sub); sureLine(q, v, trust); const tools = head.querySelector('.tools');
    const help = el('button', { type: 'button', title: 'How to read this', ariaLabel: `How to read ${q.title}`, innerHTML: ICON.help, ariaExpanded: 'false', onclick: () => { how.hidden = !how.hidden; help.ariaExpanded = String(!how.hidden); } });
    tools.prepend(help);
    tools.append(el('button', { type: 'button', title: 'Remove', ariaLabel: `Remove ${q.title}`, innerHTML: ICON.close, onclick: () => remove(id) }));
    grid.append(sec); cards.set(id, { q, v, sec });
    drag(head, id, 'move'); drag(corner, id, 'size');
    grip.onkeydown = (e) => {
      const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (!d) return; e.preventDefault();
      const i = items.find((k) => k.id === id); items = place(items, e.shiftKey ? { ...i, w: Math.min(i.w + d[0], COLS - i.x), h: i.h + d[1] } : { ...i, x: i.x + d[0], y: i.y + d[1] }); lay(); save();
      const n = items.find((k) => k.id === id); say(`${q.title}: column ${n.x + 1}, row ${n.y + 1}, ${n.w} wide, ${n.h} tall`); sec.scrollIntoView({ block: 'nearest' });
    };
  }

  // "How sure?" sits under every view, and opens to say what the answer rests on
  function sureLine(q, v, box) {
    const mark = el('i', { ariaHidden: 'true' }), name = el('b'), what = el('span', { className: 'what' }), why = el('p', { hidden: true }), btn = el('button', { type: 'button', ariaExpanded: 'false', onclick: () => { why.hidden = !why.hidden; btn.ariaExpanded = String(!why.hidden); } }, el('span', { className: 'line' }, el('span', { className: 'visually-hidden', textContent: 'How sure? ' }), mark, name, ' ', what));
    box.append(btn, why); const full = v.full;
    v.sure = () => { const r = sure(q); box.hidden = !r; if (!r) return; box.dataset.level = r.level; mark.textContent = r.mark; name.textContent = r.name; what.textContent = r.say; why.textContent = r.why; btn.title = `How sure are we? ${r.say} Click for the reason.`; };
    v.full = () => { full(); v.sure(); };
  }

  function drag(handle, id, kind) {
    handle.addEventListener('pointerdown', (e) => {
      if (e.button || narrow() || document.body.classList.contains('one') || (kind === 'move' && e.target.closest('button:not(.grip), select, input, label'))) return;
      const sec = cards.get(id).sec, c = cell(), from = items.find((k) => k.id === id), x0 = e.clientX, y0 = e.clientY, s0 = grid.scrollTop; let list = items, on = false;
      const move = (m) => {
        const dx = m.clientX - x0, dy = m.clientY - y0 + grid.scrollTop - s0; if (!on && Math.hypot(dx, dy) < 5) return;
        if (!on) { on = true; sec.classList.add(kind === 'move' ? 'moving' : 'sizing'); grid.classList.add('arranging'); }
        const r = grid.getBoundingClientRect(); if (m.clientY > r.bottom - 40) grid.scrollTop += 12; else if (m.clientY < r.top + 30) grid.scrollTop -= 12;
        const want = kind === 'move' ? { ...from, x: from.x + dx / c.w, y: from.y + dy / c.h } : { ...from, w: Math.min(from.w + dx / c.w, COLS - from.x), h: from.h + dy / c.h };
        list = place(items, want); lay(list);
        if (kind === 'move') { const n = fit(want); sec.style.transform = `translate(${dx - (n.x - from.x) * c.w}px, ${dy - (n.y - from.y) * c.h}px)`; }
      };
      const end = (m) => {
        removeEventListener('pointermove', move); removeEventListener('pointerup', end); removeEventListener('pointercancel', end); removeEventListener('keydown', esc);
        sec.style.transform = ''; sec.classList.remove('moving', 'sizing'); grid.classList.remove('arranging');
        if (on && m?.type === 'pointerup') { items = list; save(); } lay();
      };
      const esc = (k) => { if (k.key === 'Escape') { k.stopPropagation(); end(); } };
      addEventListener('pointermove', move); addEventListener('pointerup', end); addEventListener('pointercancel', end); addEventListener('keydown', esc);
      if (kind === 'size') e.preventDefault();
    });
  }

  // A faint "add here" tile follows the pointer over empty space
  const plus = el('button', { type: 'button', className: 'plus', tabIndex: -1, hidden: true, textContent: 'Add a view here' }); let want = null; grid.append(plus);
  grid.addEventListener('pointermove', (e) => {
    if (e.target === plus) return;
    if (e.target !== grid || e.pointerType === 'touch' || !key || !items.length || narrow() || grid.classList.contains('arranging')) { plus.hidden = true; return; }
    const p = cellAt(e), c = { id: '', x: Math.max(0, Math.min(COLS - 3, p.x - 1)), y: p.y, w: 3, h: 1 };
    if (p.y < 0 || place(items, c).some((n) => { const o = items.find((k) => k.id === n.id); return o && o.y !== n.y; })) { plus.hidden = true; return; }
    want = c; plus.hidden = false; plus.style.gridColumn = `${c.x + 1} / span 3`; plus.style.gridRow = `${c.y + 1} / span 1`;
  });
  grid.addEventListener('pointerleave', () => { plus.hidden = true; });
  plus.onclick = () => { plus.hidden = true; openGallery({ x: want.x, y: want.y }); };

  function add(ids, at) {
    const fresh = [].concat(ids).filter((id) => byId(id) && !cards.has(id)); if (!fresh.length) return;
    for (const id of fresh) { const q = byId(id), card = { id, w: q.w, h: q.h }; items = at ? place(items, { ...card, ...at }) : [...items, { ...card, ...spot(items, q.w, q.h) }]; at = null; build(id); }
    lay(); save(); changed([...cards.keys()], fresh); say(fresh.length === 1 ? `${byId(fresh[0]).title} added` : `${fresh.length} views added`);
    const last = cards.get(fresh[0]).sec; requestAnimationFrame(() => last.scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }));
  }
  function drop(id) { const c = cards.get(id); c.v.gone?.(); c.sec.remove(); cards.delete(id); }
  function remove(id) { undo = items; drop(id); items = items.filter((i) => i.id !== id); lay(); save(); changed([...cards.keys()], []); say(`${byId(id).title} removed`, 'Undo', back); }
  function clear() { if (!items.length) return; undo = items; [...cards.keys()].forEach(drop); items = []; lay(); save(); changed([], []); say('Canvas cleared', 'Undo', back); }
  function back() { if (!undo) return; const list = undo; undo = null; [...cards.keys()].forEach(drop); items = list; list.forEach((i) => build(i.id)); lay(); save(); changed([...cards.keys()], [...cards.keys()]); }

  return {
    cards, add, remove, clear, has: (id) => cards.has(id), get items() { return items; },
    tidy() { items = tidy(items); lay(); save(); },
    // New data: bring back the views this person last had open for this kind of recording
    load(kind) { [...cards.keys()].forEach(drop); undo = null; key = kind; items = restore(saved()[kind], views.filter((v) => v.ok()).map((v) => v.id)); items.forEach((i) => build(i.id)); lay(); changed([...cards.keys()], [...cards.keys()]); },
  };
}
