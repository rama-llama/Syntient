// The canvas: an empty space people add cards to, then move, resize, group and zoom as they like.
// A card is one view with its own id, place and choices, so the same view can be open twice. The rules for moving things are in layout.js.
import * as L from './layout.js?v=26';
import { QUIET, clean, untie } from './choices.js?v=26';
import { ICON, closeMenu, el, menu, menuOpen, phone } from './menus.js?v=26';
import { FREE, SOURCE, below, isSource, isTool, link, recopy, relink, untangle } from './cables.js?v=26';
import { PORT, PORT_OF } from './choices.js?v=26';
import { createWires } from './wires.js?v=26';

const STORE = 'neurobridge.canvas.v2', OLD = 'neurobridge.canvas.v1', SNAP = 'neurobridge.snap', STEPS = [0.2, 0.25, 0.33, 0.5, 0.67, 0.75, 0.9, 1, 1.25, 1.5, 2], EDGE = 16;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const read = (k) => { try { return JSON.parse(localStorage.getItem(k) || '{}') || {}; } catch { return {}; } };
const localStorageGet = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const write = (k, v) => { try { localStorage.setItem(k, v); } catch { /* storage blocked: it still works, just isn't remembered */ } };

// mine(card) gives a card its choices. make(card, body, head, sub) draws its view. changed(fresh) runs after cards or their choices change.
// sources(): the open recordings, which are modules too: [{ id, title, file, rows, note, more }]. They can be moved but not removed, and don't count as views.
// data(), carries(card, kind), used(card), hint(html, e): see wires.js.
// looks(card): opens the panel for how a card looks.
// sure(card): how sure we are of its answer: { level, mark, name, say, why }, or null. picks(card): the drop-downs at the top of its menu.
export function createCanvas({ root, over, say, views, mine, make, changed, openGallery, sure, picks, picture, drawing, explains, looks, tunes, keys, sources, data, carries, used, hint }) {
  const cards = new Map(), plane = el('div', { className: 'plane' }), byView = (v) => views.find((q) => q.id === v); root.append(plane);
  let items = [], groups = {}, stack = [], look = { x: EDGE, y: EDGE, z: 1 }, rest = null, key = null, print = null, picked = new Set(), big = null, snapping = localStorageGet(SNAP) !== 'false', busy = false, away = [];   // away: saved cards this recording can't show
  let past = [], future = [], merge = null, wires = null;
  // `cards` holds every module. `shown` leaves out the recordings, for everything that is about views.
  const shown = new Map(), viewItems = () => items.filter((i) => !isSource(i)), notSource = (ids) => ids.filter((id) => cards.has(id) && !isSource(cards.get(id).item));

  // ---------------------------------------------------------- remembering
  let timer; const save = () => { clearTimeout(timer); if (key) write(STORE, JSON.stringify({ ...read(STORE), [key]: { items: [...items, ...away], groups, stack, look, print } })); }, soon = () => { clearTimeout(timer); timer = setTimeout(save, 300); };
  addEventListener('pagehide', () => { if (key) save(); });
  const shot = () => JSON.stringify({ items, groups, stack });
  // Every step that can be undone ends here. Quick repeats of the same step, such as holding an arrow key, count as one.
  function commit(before, name) {
    items = untangle(items, away); ({ items, groups } = L.groupsOf(items, groups)); if (shot() === before) return save(); const now = Date.now();
    if (!(name && merge?.name === name && now - merge.at < 1200)) { past.push(before); if (past.length > 100) past.shift(); }
    merge = name ? { name, at: now } : null; future = []; lay(); inOrder(); save(); tools(); wires.update();
  }
  function restore(from, to, word) {
    if (!from.length) return; closeMenu(); if (typeof from.at(-1) !== 'string') { const e = from.pop(); merge = null; to.push(e); (word === 'Undone' ? e.undo : e.redo)(); tools(); return say(word); }   // something other than the layout, such as the theme
    to.push(shot()); const old = new Map(items.map((i) => [i.id, i])), s = JSON.parse(from.pop()); merge = null; groups = s.groups; stack = s.stack;
    items = s.items.map((i) => { const o = old.get(i.id); if (!o || o.view !== i.view) return i; const set = { ...i.set }; for (const k of QUIET) { delete set[k]; if (o.set[k]) set[k] = o.set[k]; } return { ...i, set }; });
    const gone = [...cards.values()].filter((c) => !items.some((i) => i.id === c.id && i.view === c.q.id)); gone.forEach(drop);
    const fresh = items.filter((i) => !cards.has(i.id)), other = items.filter((i) => cards.has(i.id) && JSON.stringify([i.set, i.from]) !== JSON.stringify([old.get(i.id).set, old.get(i.id).from])).map((i) => i.id); fresh.forEach(build);
    picked = new Set([...picked].filter((id) => cards.has(id))); lay(); inOrder(); save(); tools(); redraw(other); wires.update(); changed(fresh.map((i) => i.id)); say(word);
    const moved = items.filter((i) => { const o = old.get(i.id); return !o || o.x !== i.x || o.y !== i.y; }).map((i) => i.id); if (moved.length && !moved.some(inSight)) show(moved);
  }
  // A step that isn't about the layout. Quick repeats of the same one count as one.
  function did(undo, redo, name) { const now = Date.now(), last = past.at(-1); if (name && merge?.name === name && now - merge.at < 1200 && last?.redo) last.redo = redo; else { past.push({ undo, redo }); if (past.length > 100) past.shift(); } merge = { name, at: now }; future = []; tools(); }
  // Draw these again, and every card that takes something from them
  const redraw = (ids) => below(items, ids).forEach((id) => cards.get(id)?.v.full());
  const undo = () => restore(past, future, 'Undone'), redo = () => restore(future, past, 'Done again');

  // -------------------------------------------------------------- drawing
  const frames = new Map();
  function lay() {
    for (const i of items) {
      const c = cards.get(i.id); if (!c) continue; c.item = i; const s = c.sec.style, C = c.sec.classList;
      s.setProperty('--x', `${i.x}px`); s.setProperty('--y', `${i.y}px`); s.setProperty('--w', `${i.w}px`); s.setProperty('--h', `${i.h}px`); s.zIndex = i.z + 1;
      C.toggle('shut', !!i.shut); C.toggle('locked', !!i.locked); C.toggle('sel', picked.has(i.id));
    }
    for (const [g, f] of frames) if (!groups[g]) { f.remove(); frames.delete(g); }
    for (const g of Object.keys(groups)) { const b = L.frame(items, g); if (!b) continue; if (!frames.has(g)) frames.set(g, groupFrame(g)); const f = frames.get(g); for (const k of 'xywh') f.style.setProperty(`--${k}`, `${b[k]}px`); f.firstChild.textContent = groups[g]; }
    root.classList.toggle('empty', !viewItems().length); wires.draw(); bar();
  }
  // Tab and the phone's stack both follow the order cards are read in
  const stacked = () => { const o = [...items.filter(isSource), ...L.reading(viewItems())].map((i) => i.id), s = stack.filter((id) => o.includes(id)); return s.length ? [...o.filter((id) => !s.includes(id) && isSource(cards.get(id)?.item || id)), ...s, ...o.filter((id) => !s.includes(id) && !isSource(cards.get(id)?.item || id))] : o; };
  function inOrder() {
    const want = (phone() ? stacked() : L.reading(items).map((i) => i.id)).map((id) => cards.get(id)?.sec).filter(Boolean), on = document.activeElement;
    want.forEach((s, k) => { const now = plane.querySelectorAll(':scope > .view')[k]; if (now === s) return; const lists = [...s.querySelectorAll('.links, .cells, .score')].map((n) => [n, n.scrollTop]); plane.insertBefore(s, now); lists.forEach(([n, t]) => { n.scrollTop = t; }); });
    if (on !== document.activeElement && on?.isConnected) on.focus({ preventScroll: true });
  }
  let sharpen; const sharp = () => (big || phone() ? 1 : clamp(look.z, 0.5, 2));
  function pan(by) {      // by hand: true once the person has moved the canvas themselves
    const { x, y, z } = look, dots = L.GRID * z * (z < 0.5 ? 2 : 1); plane.style.transform = `translate(${x}px, ${y}px) scale(${z})`; root.style.backgroundPosition = `${x}px ${y}px`; root.style.backgroundSize = `${dots}px ${dots}px`;
    if (by) rest = null; percent.textContent = `${Math.round(z * 100)}%`; bar(); soon(); clearTimeout(sharpen); sharpen = setTimeout(() => { for (const c of cards.values()) if (c.sharp !== sharp()) { c.sharp = sharp(); c.v.draw?.(); } }, 160);
  }
  const room = () => (phone() ? 1160 : innerWidth - (innerWidth > 1280 ? 248 : 208) - 2 * EDGE), at = (e) => { const r = root.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  function zoom(z, p = [root.clientWidth / 2, root.clientHeight / 2]) { const n = clamp(z, STEPS[0], 2), k = n / look.z; look = { z: n, x: p[0] - (p[0] - look.x) * k, y: p[1] - (p[1] - look.y) * k }; pan(true); }
  const step = (d) => zoom(d > 0 ? STEPS.find((s) => s > look.z + 0.01) ?? 2 : STEPS.findLast((s) => s < look.z - 0.01) ?? STEPS[0]);
  const area = (ids) => L.bounds(ids ? items.filter((i) => ids.includes(i.id)) : [...items, ...Object.keys(groups).map((g) => L.frame(items, g)).filter(Boolean)]);
  function fit(ids, by = true) { const b = area(ids); if (!b) return; const w = root.clientWidth, h = root.clientHeight - 48, z = clamp(Math.min(1, (w - 2 * EDGE) / b.w, (h - 2 * EDGE) / b.h), STEPS[0], 1); look = { z, x: (w - b.w * z) / 2 - b.x * z, y: (h - b.h * z) / 2 - b.y * z }; pan(by); }
  const onScreen = (b) => ({ l: b.x * look.z + look.x, t: b.y * look.z + look.y, r: (b.x + b.w) * look.z + look.x, b: (b.y + b.h) * look.z + look.y });
  const inSight = (id) => { const q = onScreen(area([id])); return q.r > 60 && q.b > 40 && q.l < root.clientWidth - 60 && q.t < root.clientHeight - 40; };
  // Moves the canvas just enough to bring cards into sight
  function show(ids, box) {
    if (phone()) return void cards.get(ids[0])?.sec.scrollIntoView({ block: 'nearest' }); const b = box || area(ids); if (!b) return; const q = onScreen(b), W = root.clientWidth, H = root.clientHeight, was = look;
    const by = (a, z, end) => (z - a > end - 2 * EDGE || a < EDGE ? EDGE - a : z > end - EDGE ? end - EDGE - z : 0); look = { ...look, x: look.x + (q.l < 0 || q.r > W ? by(q.l, q.r, W) : 0), y: look.y + (q.t < 0 || q.b > H ? by(q.t, q.b, H) : 0) }; if (look.x !== was.x || look.y !== was.y) pan();
  }

  // ---------------------------------------------------------------- cards
  function build(i) {
    if (isSource(i)) return buildSource(i); const q = byView(i.view), n = +(i.id.slice(q.id.length + 1) || 1), name = n > 1 ? `${q.title} ${n}` : q.title, card = { id: i.id, q, plain: name, get name() { return this.item.set.style?.title || name; }, item: i, get sharp() { return this._s ?? (this._s = sharp()); }, set sharp(v) { this._s = v; } }; card.my = mine(card);
    const sub = el('span', { className: 'sub' }), mk = el('span', { className: 'mk' }), head = el('div', { className: 'vh' }), body = el('div', { className: 'vb' });
    const grip = el('button', { type: 'button', className: 'grip', innerHTML: ICON.grip, title: 'Drag to move. Arrow keys move, Shift and arrows resize.', ariaLabel: `Move or resize ${name}. Arrow keys move, Shift and arrow keys resize.` });
    head.append(grip, el('h2', { textContent: card.item.set.style?.title || q.title }), el('span', { className: 'gap' }), sub, mk);
    const how = el('p', { className: 'how', hidden: true, textContent: q.help }), fed = card.fed = el('button', { type: 'button', className: 'fed', title: 'Choose where this comes from', onclick: () => connections(card, fed) }), corner = el('div', { className: 'corner', title: 'Drag to resize' }), trust = el('div', { className: 'sure' }), sec = card.sec = el('section', { className: 'view', id: `v-${i.id}` }, head, fed, how, body, trust, corner);
    sec.setAttribute('aria-label', name); sec.dataset.view = q.id; cards.set(i.id, card); shown.set(i.id, card); card.v = make(card, body, head, sub); sureLine(card, trust, mk);
    const help = el('button', { type: 'button', title: 'How to read this', ariaLabel: `How to read ${name}`, innerHTML: ICON.help, ariaExpanded: 'false', onclick: () => { how.hidden = !how.hidden; help.ariaExpanded = String(!how.hidden); if (card.item.shut) flag([i.id], 'shut', false); } });
    const more = el('button', { type: 'button', className: 'm', title: 'More', ariaLabel: `More for ${name}`, innerHTML: ICON.more, ariaExpanded: 'false', onclick: () => menu({ at: more, title: card.name, items: () => cardMenu(card) }) }); more.setAttribute('aria-haspopup', 'dialog');
    head.append(el('span', { className: 'lk', title: 'Locked in place', innerHTML: ICON.lock }), el('div', { className: 'tools' }, why(card), help, more, el('button', { type: 'button', className: 'x', title: 'Remove', ariaLabel: `Remove ${name}`, innerHTML: ICON.close, onclick: () => remove([i.id]) })));
    plane.append(sec); handle(card, head, grip, corner);
  }
  const why = (card) => el('button', { type: 'button', className: 'why', title: 'Explain this view', ariaLabel: `Explain ${card.name}`, innerHTML: ICON.why, onclick: () => explains(card) });
  // The recording itself: what's in the file, and an output for each kind of data
  function buildSource(i) {
    const q = sources().find((k) => k.id === i.view), name = q.title, card = { id: i.id, q, name, item: i, sharp: 1 }, body = el('div', { className: 'vb' }), head = el('div', { className: 'vh' }), corner = el('div', { className: 'corner', title: 'Drag to resize' }), sec = card.sec = el('section', { className: 'view source', id: `v-${i.id}` }, head, body, corner);
    const grip = el('button', { type: 'button', className: 'grip', innerHTML: ICON.grip, title: 'Drag to move. Arrow keys move, Shift and arrows resize.', ariaLabel: `Move or resize ${name}. Arrow keys move, Shift and arrow keys resize.` });
    const more = el('button', { type: 'button', className: 'm', title: 'More', ariaLabel: `More for ${name}`, innerHTML: ICON.more, ariaExpanded: 'false', onclick: () => menu({ at: more, title: name, items: () => sourceMenu(card) }) }); more.setAttribute('aria-haspopup', 'dialog');
    head.append(grip, el('h2', { textContent: name }), el('span', { className: 'gap' }), el('span', { className: 'lk', title: 'Locked in place', innerHTML: ICON.lock }), el('div', { className: 'tools' }, why(card), more)); sec.setAttribute('aria-label', name); cards.set(i.id, card);
    card.v = { full() { const s = sources().find((k) => k.id === i.view) || q; body.replaceChildren(el('p', { className: 'file', textContent: s.file, title: s.file }), ...s.rows.map((t) => el('p', { className: 'give', textContent: t })), s.more ? el('button', { type: 'button', className: 'told', textContent: s.note, onclick: s.more }) : el('p', { className: 'told', textContent: s.note })); } }; card.v.full(); plane.append(sec); handle(card, head, grip, corner);
  }
  // Moving and resizing, the same for every module
  function handle(card, head, grip, corner) {
    const { sec, name } = card, i = card.item; sec.addEventListener('pointerdown', () => front(i.id), true); sec.addEventListener('focusin', (e) => { if (!phone() && !big && !busy && e.target.matches(':focus-visible') && !e.target.matches('.grip') && !whole(i.id)) show([i.id]); });
    head.addEventListener('pointerdown', (e) => { if (!e.button && !phone() && !big && !e.target.closest('button:not(.grip), select, input, label')) dragCards(e, i.id); }); corner.addEventListener('pointerdown', (e) => { if (!e.button && !phone() && !big) dragSize(e, i.id); });
    grip.onkeydown = (e) => { if (nudge(e, picked.has(i.id) ? [...picked] : [i.id])) { const k = card.item; say(`${name}: ${k.x} across, ${k.y} down, ${k.w} wide, ${k.h} tall`); show([i.id]); } };
  }
  const whole = (id) => { const q = onScreen(area([id])); return q.l >= 0 && q.t >= 0 && q.r <= root.clientWidth && q.b <= root.clientHeight; };
  function nudge(e, ids) {
    const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (!d || e.metaKey || e.ctrlKey || phone()) return false; e.preventDefault(); const before = shot(), k = snapping !== e.altKey ? L.GRID : 1;
    if (e.shiftKey) for (const id of ids) { const i = cards.get(id).item; items = L.resize(items, id, i.w + d[0] * k, i.h + d[1] * k); } else items = L.move(items, ids, d[0] * k, d[1] * k); commit(before, `${e.shiftKey}${ids}`); return true;
  }
  // "How sure?" sits under every view, and opens to say what the answer rests on. When a card is collapsed, its mark moves up beside the title.
  function sureLine(card, box, mk) {
    const v = card.v, mark = el('i', { ariaHidden: 'true' }), name = el('b'), what = el('span', { className: 'what' }), why = el('p', { hidden: true }), btn = el('button', { type: 'button', ariaExpanded: 'false', onclick: () => { why.hidden = !why.hidden; btn.ariaExpanded = String(!why.hidden); } }, el('span', { className: 'line' }, el('span', { className: 'visually-hidden', textContent: 'How sure? ' }), mark, name, ' ', what));
    box.append(btn, why); const full = v.full;
    v.sure = () => { const r = sure(card); box.hidden = !r; mk.replaceChildren(); if (!r) return; box.dataset.level = r.level; mark.textContent = r.mark; name.textContent = r.name; what.textContent = r.say; why.textContent = r.why; btn.title = `How sure are we? ${r.say} Click for the reason.`; mk.append(el('i', { ariaHidden: 'true', textContent: r.mark }), ' ', el('b', { textContent: r.name })); mk.title = r.say; };
    v.full = () => { full(); v.sure(); named(card); soonWires(); };
  }
  // A title people gave it goes everywhere its name does
  function named(card) { const h = card.sec.querySelector('.vh h2'), t = card.item.set.style?.title || card.q.title; if (h.textContent !== t) h.textContent = h.title = t; if (card.sec.getAttribute('aria-label') === card.name) return; card.sec.setAttribute('aria-label', card.name); for (const [s, w] of [['.grip', (n) => `Move or resize ${n}. Arrow keys move, Shift and arrow keys resize.`], ['.m', (n) => `More for ${n}`], ['.x', (n) => `Remove ${n}`]]) card.sec.querySelector(s)?.setAttribute('aria-label', w(card.name)); }
  let queued = false; const soonWires = () => { if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; wires.update(); }); };
  const connections = (c, at) => menu({ at, title: `${c.name}: connections`, items: () => wires.sources(c) });
  const sourceMenu = (c) => { const i = c.item; return [{ t: i.shut ? 'Open it up' : 'Collapse to its title', k: keys.label('shut'), do: () => flag([c.id], 'shut') }, ...(phone() ? [] : [{ t: i.locked ? 'Unlock' : 'Lock in place', k: keys.label('lock'), do: () => flag([c.id], 'locked') }, { t: 'Bring to front', do: () => front(c.id) }]), '-', { note: 'This is the recording you opened. It stays while the file is open. Use “Data” to open another.' }]; };
  function front(id) { const top = Math.max(0, ...items.map((i) => i.z)), i = items.find((k) => k.id === id); if (!i || (i.z === top && items.filter((k) => k.z === top).length === 1)) return; items = items.map((k) => (k.id === id ? { ...k, z: top + 1 } : k)); lay(); soon(); }
  function cardMenu(c) {
    const id = c.id, i = c.item, s = phone(), list = picks(c), order = stacked(), k = order.indexOf(id), swap = (d) => { const before = shot(); [order[k], order[k + d]] = [order[k + d], order[k]]; stack = order; commit(before); c.sec.scrollIntoView({ block: 'nearest' }); };
    return [...list.map((pick) => ({ pick })), ...(list.length && !s ? ['-'] : []), ...(s ? [{ row: [{ t: 'Move up', off: !k, do: () => swap(-1) }, { t: 'Move down', off: k === order.length - 1, do: () => swap(1) }] }, '-'] : []),
      ...(tunes.has(c) ? [{ t: 'Settings', k: keys.label('tune'), do: () => tunes.open(c) }] : []), { t: 'Appearance', k: keys.label('look'), do: () => looks(c) }, { t: 'Connections', k: keys.label('links'), do: () => connections(c, c.sec.querySelector(s ? '.fed' : '.m')) }, { t: 'Duplicate', k: keys.label('copy'), do: () => copy([id]) }, { t: i.shut ? 'Open it up' : 'Collapse to its title', k: keys.label('shut'), do: () => flag([id], 'shut') }, ...(s ? [] : [{ t: i.locked ? 'Unlock' : 'Lock in place', k: keys.label('lock'), do: () => flag([id], 'locked') }]),
      { t: big === id ? 'Back to its size' : 'Enlarge', k: keys.label('big'), do: () => enlarge(id) }, { t: 'Explain this view', k: keys.label('explain'), do: () => explains(c) }, ...(c.v.png ? [{ t: 'Save picture', off: !!i.shut && big !== id, do: () => picture(c) }, { t: 'Save as SVG', off: !!i.shut && big !== id, do: () => drawing(c) }] : []), '-', ...(s ? [] : [{ t: 'Bring to front', do: () => front(id) }]), { t: 'Remove', k: keys.label('remove'), do: () => remove([id]) }];
  }

  // -------------------------------------------------------- what people do
  function add(list, spotAt) {
    const wanted = [].concat(list).filter((v) => byView(v.view || v)).slice(0, Math.max(0, L.MOST - viewItems().length)); if (!wanted.length) return void (viewItems().length >= L.MOST && say(`That’s ${L.MOST} modules, the most the canvas holds.`)); const before = shot(), none = !viewItems().length, fresh = [];
    if (none && !phone()) { look = { x: EDGE, y: EDGE, z: 1 }; rest = null; pan(); } const from = rest || look, z = from.z, space = { x: Math.ceil((EDGE - from.x) / z / L.GRID) * L.GRID, y: Math.ceil((EDGE - from.y) / z / L.GRID) * L.GRID, w: room() / z };
    const src = L.bounds(items.filter(isSource)), clear = src && L.snap(src.x + src.w + L.ASIDE - L.MIN_W); if (src && clear > space.x && src.x < space.x + L.ASIDE) { space.w = Math.max(space.w - (clear - space.x), Math.min(1000, room())); space.x = clear; }   // keep the recording's column free, and rows 12 columns wide
    const all = L.bounds(items); if (all && all.y > space.y && all.y < space.y + root.clientHeight / z) space.y = L.snap(all.y);   // and don't start above what's already there
    const names = {};          // a part can be { view, as, set, from }: from says which others it's plugged into, by their `as`
    for (const part of wanted) { const v = part.view || part, q = byView(v), s = L.size(q.w, q.h, room() - (phone() || !src ? 0 : L.ASIDE)), id = L.newId(items, v), p = spotAt || L.spot([...items, ...Object.keys(groups).map((g) => L.frame(items, g))], s.w, s.h, space), i = { id, view: v, ...p, ...s, z: Math.max(0, ...items.map((k) => k.z)) + 1, set: structuredClone(part.set || {}) }; if (part.as) names[part.as] = id; if (part.from) i.from = part.from; spotAt = null; items = [...items, i]; fresh.push(id); }
    items = items.map((i) => (fresh.includes(i.id) && i.from ? { ...i, from: Object.fromEntries(Object.entries(i.from).map(([p, f]) => [p, names[f] || f])) } : i)); for (const id of fresh) build(items.find((i) => i.id === id));
    commit(before); changed(fresh); say(fresh.length === 1 ? `${cards.get(fresh[0]).name} added` : `${fresh.length} views added`);
    requestAnimationFrame(() => { if (phone()) return void cards.get(fresh[0])?.sec.scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); if (none && fresh.length > 1) { if (!fresh.every((id) => whole(id))) fit(null, false); } else { rest ||= look; last = fresh; show(fresh); } });
  }
  let last = [];
  // The list of views narrows the canvas while it's open. When it closes, go back to where the person was, unless they've moved since.
  function settle() { if (rest) { look = rest; rest = null; pan(); show(last.filter((id) => cards.has(id))); } }
  function drop(c) { if (big === c.id) enlarge(c.id); c.v.gone?.(); c.sec.remove(); cards.delete(c.id); shown.delete(c.id); picked.delete(c.id); }
  function remove(ids) { const all = notSource(ids); if (!all.length) return ids.length ? say('The recording stays while its file is open.') : undefined; const before = shot(), lost = below(items, all).filter((id) => !all.includes(id)), t = all.length === 1 ? `${cards.get(all[0]).name} removed` : `${all.length} modules removed`; all.forEach((id) => drop(cards.get(id))); items = items.filter((i) => cards.has(i.id)); commit(before); redraw(lost); changed([]); say(lost.length ? `${t}. ${lost.length === 1 ? `${cards.get(lost[0]).name} gets` : `${lost.length} modules get`} their data from the recording again.`.replace(/(gets) their/, '$1 its') : t, 'Undo', undo); }
  function copy(ids) {
    const before = shot(), from = notSource(ids).slice(0, L.MOST - viewItems().length), fresh = [], names = new Map(); if (!from.length) return; let z = Math.max(0, ...items.map((k) => k.z));
    const b = area(from), side = { x: -look.x / look.z, y: -look.y / look.z, w: root.clientWidth / look.z, h: root.clientHeight / look.z }, beside = { ...b, x: b.x + b.w + L.GAP }, free = (r) => r.x + r.w <= side.x + side.w && !items.some((i) => r.x < i.x + i.w && i.x < r.x + r.w && r.y < i.y + L.tall(i) && i.y < r.y + r.h), dx = free(beside) ? b.w + L.GAP : 2 * L.GRID, dy = free(beside) ? 0 : 2 * L.GRID;
    for (const id of from) { const { locked, group, ...i } = cards.get(id).item, n = { ...i, id: L.newId(items, i.view), x: i.x + dx, y: i.y + dy, z: ++z, set: clean(i.set) }; names.set(id, n.id); items = [...items, n]; fresh.push(n.id); if (stack.length) { stack = stacked().filter((k) => k !== n.id); stack.splice(stack.indexOf(id) + 1, 0, n.id); } }
    items = items.map((i) => (fresh.includes(i.id) && i.from ? { ...i, from: recopy(i.from, names) } : i)); items.filter((i) => fresh.includes(i.id)).forEach(build);
    picked = new Set(from.length > 1 || !phone() ? fresh : []); commit(before); changed(fresh); say(fresh.length === 1 ? `${cards.get(fresh[0]).name} is a copy. Give it its own choice under ⋯.` : `${fresh.length} copies made`, 'Undo', undo); show(fresh); cards.get(fresh[0]).sec.querySelector('.m').focus({ preventScroll: true });
  }
  function flag(ids, what, on) { const all = items.filter((i) => ids.includes(i.id)), to = on ?? !all.every((i) => i[what]), before = shot(); items = items.map((i) => { if (!ids.includes(i.id)) return i; const { [what]: _, ...k } = i; return to ? { ...k, [what]: true } : k; }); commit(before); all.forEach((i) => cards.get(i.id).v.full()); }
  function group(ids) { const before = shot(), n = 1 + Math.max(0, ...Object.keys(groups).map((g) => +g.slice(1))), g = `g${n}`, used = Object.values(groups); let k = 1; while (used.includes(`Group ${k}`)) k++; items = items.map((i) => (ids.includes(i.id) ? { ...i, group: g } : i)); groups = { ...groups, [g]: `Group ${k}` }; commit(before); show(ids, L.frame(items, g)); rename(g); }
  function ungroup(g) { const before = shot(); items = items.map((i) => { if (i.group !== g) return i; const { group: _, ...k } = i; return k; }); commit(before); }
  function rename(g) {
    const tab = frames.get(g)?.firstChild; if (!tab) return; const box = el('input', { value: groups[g], maxLength: 60, ariaLabel: 'Name of this group' }); let done = false; tab.hidden = true; tab.after(box); box.focus(); box.select();
    const end = (keep) => { if (done) return; done = true; const before = shot(), t = box.value.trim(); box.remove(); tab.hidden = false; if (keep && t && t !== groups[g]) { groups = { ...groups, [g]: t }; commit(before); } }; box.onblur = () => end(true);
    box.onkeydown = (e) => { e.stopPropagation(); if (e.key === 'Enter' || e.key === 'Escape') { end(e.key === 'Enter'); tab.focus({ preventScroll: true }); } };
  }
  function groupFrame(g) {
    const tab = el('button', { type: 'button', title: 'Drag to move the group. Double-click or press Enter to rename it.' }), f = el('div', { className: 'grp' }, tab), ids = () => items.filter((i) => i.group === g).map((i) => i.id); plane.prepend(f);
    tab.onpointerdown = (e) => { if (!e.button) dragCards(e, ids()[0], ids()); }; tab.ondblclick = () => rename(g); tab.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); rename(g); } else if (!e.shiftKey) nudge(e, ids()); }; return f;
  }
  const lineUp = (how) => { const before = shot(); items = how === 'same' ? L.same(items, [...picked]) : how === 'across' ? L.spread(items, [...picked], 'x') : how === 'down' ? L.spread(items, [...picked], 'y') : L.align(items, [...picked], how); commit(before); };
  // One card's own choice. An empty value goes back to following the side panel. quiet: remembered, but not a step to undo.
  function choose(id, patch, quiet) {
    const before = shot(), my = cards.get(id).my, cut = new Set(Object.keys(patch).map((k) => PORT_OF[k]).filter((p) => link(cards.get(id).item, p) && link(cards.get(id).item, p) !== 'off' && !isTool(link(cards.get(id).item, p))));
    for (const p of cut) for (const k of Object.keys(PORT[p].keys)) if (!(k in patch)) patch = { ...patch, [k]: my[k] };   // a choice of its own takes the cable out, and leaves the rest as it looked
    const put = (i) => { for (const p of cut) i = relink(i, p, null); const set = { ...i.set, ...patch }; for (const k of Object.keys(set)) if (set[k] === undefined || set[k] === null) delete set[k]; return { ...i, set }; }; items = items.map((i) => (i.id === id ? put(i) : i)); const c = cards.get(id); c.item = items.find((i) => i.id === id);
    if (quiet) return soon(); commit(before, `${id}:${Object.keys(patch)}`); redraw([id]); changed([]);
  }
  // Reconnects inputs: each is [card, input, where from], with null for the recording and 'off' for nothing. The views and "How sure?" are worked out again.
  function plug(list) {
    const before = shot(), ids = list.map(([id]) => id); for (const [id, port, to, pick] of list) items = items.map((i) => (i.id === id ? relink(i, port, to, pick) : i)); if (shot() === before) return; commit(before); redraw(ids); changed([]);
    const [id, port, to] = list[0], c = cards.get(id), w = !to && PORT[port].kind && ['current', 'synapse', 'cells'].includes(PORT[port].kind) ? 'Unplugged' : to === 'off' ? `Unplugged. ${c.my.lacks?.length ? `${c.name} has nothing to show until it’s connected.` : `${c.name} leaves that part out.`}` : wires.effect({ from: wires.origin(id, { id: port, kind: PORT[port].kind }) || id, to: id, port }); say(`${FREE[port] && !to ? `${c.name} uses ${FREE[port]} again` : w}${list[1] && list[1][2] === 'off' ? `. That input of ${cards.get(list[1][0]).name} is empty now.` : ''}`, 'Undo', undo);
  }
  // How modules look: [[card, style or null]], as one step
  function restyle(list) { const before = shot(), to = new Map(list); items = items.map((i) => { if (!to.has(i.id)) return i; const { style: _, ...set } = i.set, s = to.get(i.id); return { ...i, set: s ? { ...set, style: s } : set }; }); commit(before); redraw([...to.keys()]); changed([]); }
  function enlarge(id) { if (id !== big && !shown.has(id)) return; big = big === id ? null : id; document.body.classList.toggle('one', !!big); cards.forEach((c, k) => { c.sec.classList.toggle('big', k === big); c.sharp = sharp(); }); closeMenu(); if (big) cards.get(big).sec.querySelector('.m').focus({ preventScroll: true }); }

  // ----------------------------------------------------- mouse and touch
  // Follows one pointer until it's let go. Escape puts things back.
  function follow(e, { start, move, end, edges }) {
    const x0 = e.clientX, y0 = e.clientY, l0 = look; let on = false, now = e, raf = 0; const id = e.pointerId;
    const run = () => { if (on) move((now.clientX - x0 - (edges ? look.x - l0.x : 0)) / look.z, (now.clientY - y0 - (edges ? look.y - l0.y : 0)) / look.z, now); };
    const slide = () => { const [x, y] = at(now), k = (v, m) => (v < 36 ? 9 : v > m - 36 ? -9 : 0), dx = k(x, root.clientWidth), dy = k(y, root.clientHeight); if (dx || dy) { look = { ...look, x: look.x + dx, y: look.y + dy }; pan(true); run(); } raf = requestAnimationFrame(slide); };
    const go = (m) => { if (m.pointerId !== id) return; now = m; if (!on) { if (Math.hypot(m.clientX - x0, m.clientY - y0) < 5) return; on = busy = true; root.classList.add('arranging'); start?.(); if (edges) raf = requestAnimationFrame(slide); } run(); };
    const stop = (ok) => { removeEventListener('pointermove', go); removeEventListener('pointerup', up); removeEventListener('pointercancel', no); removeEventListener('keydown', esc, true); cancelAnimationFrame(raf); root.classList.remove('arranging'); busy = false; follow.stop = null; end(ok, on); };
    const up = (m) => { if (m.pointerId === id) stop(true); }, no = (m) => { if (m.pointerId === id) stop(false); }, esc = (k) => { if (k.key === 'Escape') { k.stopPropagation(); stop(false); } }; follow.stop = () => stop(false);
    addEventListener('pointermove', go); addEventListener('pointerup', up); addEventListener('pointercancel', no); addEventListener('keydown', esc, true);
  }
  function dragCards(e, id, all) {
    const many = all || (picked.has(id) ? [...picked] : [id]), i = items.find((k) => k.id === id && !k.locked) || items.find((k) => many.includes(k.id) && !k.locked), from = items, before = shot(), mark = (on) => many.forEach((k) => cards.get(k)?.sec.classList.toggle('moving', on));
    follow(e, { edges: true, start: () => { if (i) mark(true); else say('It’s locked in place. Unlock it under ⋯ to move it.'); }, move(dx, dy, m) { if (!i) return; const to = snapping !== m.altKey ? L.snap : Math.round; items = L.move(from, many, to(i.x + dx) - i.x, to(i.y + dy) - i.y); lay(); },
      end(ok, on) { mark(false); if (!ok) { items = from; return lay(); } if (on) return commit(before); if (all) picked = new Set(all); else if (e.shiftKey || e.metaKey || e.ctrlKey) picked.has(id) ? picked.delete(id) : picked.add(id); else picked = new Set([id]); lay(); } });
  }
  function dragSize(e, id) {
    const i = items.find((k) => k.id === id), from = items, before = shot(), sec = cards.get(id).sec; e.preventDefault(); if (i.locked || i.shut) return;
    follow(e, { edges: true, start: () => sec.classList.add('sizing'), move(dx, dy, m) { const to = snapping !== m.altKey ? L.snap : Math.round; items = L.resize(from, id, to(i.x + i.w + dx) - i.x, to(i.y + i.h + dy) - i.y); lay(); }, end(ok, on) { sec.classList.remove('sizing'); if (!ok) { items = from; lay(); } else if (on) commit(before); } });
  }
  const lasso = el('div', { className: 'lasso', hidden: true }); root.append(lasso);
  function select(e) {
    const [x0, y0] = at(e), had = new Set(picked); let now = had;
    follow(e, { start: () => { lasso.hidden = false; }, move(dx, dy, m) { const [x, y] = at(m), l = Math.min(x, x0), t = Math.min(y, y0), r = Math.max(x, x0), b = Math.max(y, y0); lasso.style.cssText = `left:${l}px;top:${t}px;width:${r - l}px;height:${b - t}px`; now = new Set(had); for (const i of items) { const q = onScreen(area([i.id])); if (q.l < r && q.r > l && q.t < b && q.b > t) now.add(i.id); } picked = now; lay(); }, end(ok) { lasso.hidden = true; if (!ok) picked = had; lay(); if (ok && picked.size) say(`${picked.size} selected`); } });
  }
  const touches = new Map(); let pinch = null;
  root.addEventListener('mousedown', (e) => { if (e.shiftKey && !e.target.closest('input, select')) e.preventDefault(); });   // Shift picks modules here, not words
  root.addEventListener('pointerdown', (e) => {
    if (phone() || big || !key) return;
    if (e.pointerType === 'touch') { touches.set(e.pointerId, at(e)); if (touches.size === 2) { follow.stop?.(); const [a, b] = [...touches.values()]; pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), look }; return; } }
    if (e.button === 1 || (!e.button && !e.target.closest('.view, .grp button, .grp input'))) { e.preventDefault(); document.activeElement?.blur?.(); if (e.shiftKey && !e.button) return select(e); const from = look; follow(e, { start: () => root.classList.add('panning'), move: (dx, dy, m) => { look = { ...look, x: from.x + m.clientX - e.clientX, y: from.y + m.clientY - e.clientY }; pan(true); }, end(ok, on) { root.classList.remove('panning'); if (!on && picked.size) { picked = new Set(); lay(); } } }); }
  });
  addEventListener('pointermove', (e) => { if (!touches.has(e.pointerId)) return; touches.set(e.pointerId, at(e)); if (!pinch || touches.size !== 2) return; const [a, b] = [...touches.values()], z = clamp(pinch.look.z * Math.hypot(a[0] - b[0], a[1] - b[1]) / pinch.d, STEPS[0], 2), m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; pinch.mid ||= m; const p = pinch.mid, k = z / pinch.look.z; look = { z, x: m[0] - (p[0] - pinch.look.x) * k, y: m[1] - (p[1] - pinch.look.y) * k }; pan(true); });
  for (const t of ['pointerup', 'pointercancel']) addEventListener(t, (e) => { touches.delete(e.pointerId); if (touches.size < 2) pinch = null; });
  root.addEventListener('dblclick', (e) => { if (phone() || !key || !viewItems().length || e.target.closest('.view, .grp button, .grp input')) return; const [x, y] = at(e); openGallery({ x: L.snap((x - look.x) / look.z), y: L.snap((y - look.y) / look.z) }); });
  root.addEventListener('wheel', (e) => {
    if (e.defaultPrevented || phone() || big || !key) return; const k = e.deltaMode ? 16 : 1;
    if (e.ctrlKey || e.metaKey) { e.preventDefault(); return zoom(look.z * Math.exp(-clamp(e.deltaY * k, -30, 30) * 0.01), at(e)); }
    for (let n = e.target; n && n !== root; n = n.parentElement) if (n.scrollHeight > n.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(n).overflowY)) return;   // a list inside a card scrolls first
    e.preventDefault(); look = { ...look, x: look.x - (e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX) * k, y: look.y - (e.shiftKey && !e.deltaX ? 0 : e.deltaY) * k }; pan(true);
  }, { passive: false });

  // ------------------------------------------------------------- keyboard
  // What each shortcut does to some modules. false: nothing to do it to. keys.js says which keys they are, and people can change them.
  const sureOf = (ids, fn) => (ids.length ? (fn(), true) : false), ACTS = {
    undo: () => (undo(), true), redo: () => (redo(), true), copy: (ids) => sureOf(ids, () => copy(ids)), all: () => { picked = new Set(items.map((i) => i.id)); lay(); say(`${picked.size} selected`); return true; },
    group: (ids) => { const g = sameGroup(ids); if (g) ungroup(g); else if (ids.length > 1) group(ids); else return false; return true; }, big: (ids) => sureOf(big ? [big] : ids, () => enlarge(big || ids[0])), shut: (ids) => sureOf(ids, () => flag(ids, 'shut')), lock: (ids) => sureOf(ids, () => flag(ids, 'locked')), remove: (ids) => sureOf(ids, () => remove(ids)),
    fit: () => (fit(), true), fitsel: (ids) => sureOf(ids, () => fit(ids)), full: () => (zoom(1), true), in: () => (step(1), true), out: () => (step(-1), true), tidy: () => (tidy(), true),
    tune: (ids) => { const c = shown.get(ids[0]); return !!c && tunes.has(c) && (tunes.open(c), true); }, look: (ids) => { const c = shown.get(ids[0]); return !!c && (looks(c), true); }, explain: (ids) => { const c = cards.get(ids[0]); return !!c && (explains(c), true); }, links: (ids) => { const c = shown.get(ids[0]); return !!c && (connections(c, c.sec.querySelector(phone() ? '.fed' : '.m')), true); },
  };
  const DRAWING = ['fit', 'fitsel', 'full', 'in', 'out'], FLAT = [...DRAWING, 'all', 'group', 'shut', 'lock', 'remove', 'big', 'tidy'];          // DRAWING: a focused 3D brain uses those keys itself. FLAT: not on a phone
  const chosenNow = () => { const focus = document.activeElement?.closest?.('.view')?.id.slice(2); return picked.size ? [...picked] : focus ? [focus] : []; };
  document.addEventListener('keydown', (e) => {
    if (e.defaultPrevented || !key || menuOpen() || document.querySelector('dialog[open], .cover:not([hidden])') || e.target.closest?.('input:not([type=range]):not([type=checkbox]):not([type=color]):not([type=radio]), select, textarea')) return;
    const on = document.activeElement, here = !on?.closest('details[open], .gallery, .panel, .wb-side'), id = keys.find(e), ids = chosenNow(); if (['undo', 'redo'].includes(id)) { e.preventDefault(); return void ACTS[id](); } if (!here || !items.length) return;
    if (e.key === 'Escape') { if (picked.size) { picked = new Set(); lay(); } return; } if (!id || !ACTS[id]) { if (!big && on?.tagName !== 'CANVAS' && (on === document.body || on === root) && picked.size && !e.metaKey && !e.ctrlKey) nudge(e, ids); return; }
    if ((phone() && FLAT.includes(id)) || (big && id !== 'big' && FLAT.includes(id)) || (DRAWING.includes(id) && on?.tagName === 'CANVAS')) return; if (ACTS[id](ids)) e.preventDefault();
  });

  // ---------------------------------------------------- buttons on the canvas
  const button = (html, label, fn, cls = '') => { const b = el('button', { type: 'button', innerHTML: html, title: label, className: cls, onclick: fn }); b.setAttribute('aria-label', label); return b; };
  const back = button(ICON.undo, `Undo (${keys.label('undo')})`, undo), again = button(ICON.redo, `Redo (${keys.label('redo')})`, redo), percent = button('100%', 'Zoom', () => menu({ at: percent, title: 'Zoom', wide: 220, items: () => [{ t: 'Fit everything', k: keys.label('fit'), do: () => fit() }, { t: 'Fit what’s selected', k: keys.label('fitsel'), off: !picked.size, do: () => fit([...picked]) }, '-', { t: '50%', do: () => zoom(0.5) }, { t: '100%', k: keys.label('full'), do: () => zoom(1) }, { t: '200%', do: () => zoom(2) }] }), 'pc');
  const snaps = button('Snap', 'Snap to the dots', () => { snapping = !snapping; write(SNAP, JSON.stringify(snapping)); tools(); }), hides = button('Cables', 'Show or hide cables', () => wires.choose(hides)), left = el('div', { className: 'float left' }, back, again), right = el('div', { className: 'float right' }, button(ICON.minus, 'Zoom out', () => step(-1)), percent, button(ICON.plus, 'Zoom in', () => step(1)), button('Fit', 'Fit everything on the screen', () => fit()), snaps, hides);
  const sameGroup = (ids) => { const g = new Set(ids.map((id) => cards.get(id)?.item.group)); return ids.length && g.size === 1 ? [...g][0] : null; }, chosen = el('div', { className: 'float chosen', hidden: true }); chosen.setAttribute('role', 'toolbar'); chosen.setAttribute('aria-label', 'Selected modules');
  left.setAttribute('role', 'group'); left.setAttribute('aria-label', 'Undo and redo'); right.setAttribute('role', 'group'); right.setAttribute('aria-label', 'Zoom'); over.append(left, right, chosen);
  function tools() { back.disabled = !past.length; again.disabled = !future.length; snaps.setAttribute('aria-pressed', snapping); left.hidden = right.hidden = !key || (!viewItems().length && !past.length); right.hidden ||= !viewItems().length; document.dispatchEvent(new CustomEvent('canvas:undo', { detail: past.length })); }
  // The bar that appears once two or more cards are selected
  let wrote = '';
  function bar() {
    const ids = [...picked]; chosen.hidden = ids.length < 2 || phone() || !!big || busy; if (chosen.hidden) { wrote = ''; return; } const its = ids.map((id) => cards.get(id).item), g = sameGroup(ids), locked = its.every((i) => i.locked), shut = its.every((i) => i.shut), now = `${ids.length}${g}${locked}${shut}`;
    if (wrote !== now) {
      wrote = now; const k = [...chosen.children].indexOf(document.activeElement), b = (t, label, fn) => button(t, label, fn), line = (icon, label) => ({ icon, label, stay: true, do: () => lineUp(icon) });
      const al = b(`Align ${ICON.open}`, 'Align', () => menu({ at: al, title: 'Align', items: () => [{ note: 'Line up the edges' }, { cols: 3, icons: [line('left', 'Left edges'), line('middle', 'Middles, side to side'), line('right', 'Right edges'), line('top', 'Top edges'), line('centre', 'Middles, top to bottom'), line('bottom', 'Bottom edges')] }, { note: 'Equal gaps' }, { cols: 2, icons: [line('across', 'Side to side'), line('down', 'Top to bottom')] }, '-', { t: 'Same size', stay: true, do: () => lineUp('same') }] }));
      chosen.replaceChildren(el('span', { className: 'n', textContent: `${ids.length} selected` }), al, g ? b('Ungroup', 'Ungroup', () => ungroup(g)) : b('Group', 'Group', () => group([...picked])), b('Duplicate', 'Duplicate', () => copy([...picked])), b(locked ? 'Unlock' : 'Lock', locked ? 'Unlock' : 'Lock in place', () => flag([...picked], 'locked')), b(shut ? 'Open up' : 'Collapse', shut ? 'Open them up' : 'Collapse to their titles', () => flag([...picked], 'shut')), b('Remove', 'Remove', () => remove([...picked]))); if (k > 0) chosen.children[k]?.focus();
    }
    const q = onScreen(g ? L.frame(items, g) : area(ids)), w = chosen.offsetWidth, h = chosen.offsetHeight, y = q.t - h - 12; chosen.style.left = `${clamp((q.l + q.r) / 2 - w / 2, 8, Math.max(8, root.clientWidth - w - 8))}px`; chosen.style.top = `${y > 8 ? y : clamp(q.b + 12, 8, root.clientHeight - h - 70)}px`;
  }
  function tidy() { const before = shot(); stack = []; items = L.tidy(items, room() / look.z); commit(before); if (!phone() && !items.every((i) => whole(i.id))) { const b = area(); look = { ...look, x: EDGE - b.x * look.z, y: EDGE - b.y * look.z }; pan(true); } }
  matchMedia('(max-width: 860px)').addEventListener('change', () => { picked = new Set(); closeMenu(); lay(); inOrder(); pan(); wires.update(); }); addEventListener('resize', () => bar());
  wires = createWires({ plane, root, cards, get: () => items, data, carries, used, plug, follow, spot: (m) => { const [x, y] = at(m); return [(x - look.x) / look.z, (y - look.y) / look.z]; }, say, hint, picked: () => picked });
  // New data: bring back what this person last had open for this kind of recording. A card's own neuron only means something in the recording it was chosen in.
  function load(kind, which) {
    [...cards.values()].forEach(drop); past = []; future = []; picked = new Set(); rest = null; key = kind; const known = [...views.map((v) => v.id), ...Object.keys(SOURCE)], here = sources().map((q) => q.id), now = read(STORE)[kind], old = read(OLD)[kind]; let lost = 0;
    const s = now ? L.restore(now, known) : { items: L.fromGrid(old, known, (room() + 14) / 12, Math.max(84, (innerHeight - 226) / 6) + 14), groups: {}, stack: [], look: null };
    if (s.print !== which) s.items = s.items.map((i) => { const set = untie(i.set); if (Object.keys(set).length < Object.keys(i.set).length) lost++; return { ...i, set }; });
    ({ groups, stack } = s); const can = (i) => (isSource(i) ? here.includes(i.view) : byView(i.view).ok()); items = s.items.filter(can); away = s.items.filter((i) => !can(i)); print = which;
    const miss = here.filter((v) => !items.some((i) => i.view === v)).map((v) => ({ id: v, view: v, x: 0, y: 0, w: L.MIN_W, h: 60 + 60 + 34 * sources().find((q) => q.id === v).rows.length + 20, z: 0, set: {} })); if (miss.length) items = L.beside([...items, ...miss], miss); look = s.look || { x: EDGE, y: EDGE, z: 1 }; items.forEach(build); lay(); inOrder(); pan(); tools(); wires.update(); changed(viewItems().map((i) => i.id)); if (items.length && !phone() && (miss.length && viewItems().length ? !items.every((i) => whole(i.id)) : !items.some((i) => inSight(i.id)))) fit(null, false); if (now || old) save(); return lost;
  }
  pan(); tools();

  return {
    cards: shown, wires, plug, source: (id) => cards.get(id), add, remove, undo, settle, 
    // Makes room when a panel opens: brings one module into sight, or everything. settle() goes back, unless the person has moved since.
    see(id) { if (phone() || big) return; rest ||= look; last = []; requestAnimationFrame(() => { if (id ? cards.has(id) : items.length) id ? show([id]) : items.every((i) => whole(i.id)) || fit(null, false); }); }, choose, restyle, did, get items() { return viewItems(); }, get big() { return big; }, enlarge,
    of: (...ids) => [...shown.values()].filter((c) => ids.includes(c.q.id)), has: (...ids) => [...shown.values()].some((c) => ids.includes(c.q.id)),
    clear() { away = []; remove([...shown.keys()]); },
    tidy, relabel() { for (const [b, id, t] of [[back, 'undo', 'Undo'], [again, 'redo', 'Redo']]) { const k = keys.label(id); b.title = k ? `${t} (${k})` : t; b.setAttribute('aria-label', b.title); } },
    // For the command bar and workspaces. go: brings a module into sight and gives it the focus
    act: (id, ids) => ACTS[id]?.(ids || chosenNow()) || false, chosen: chosenNow, go(id) { const c = shown.get(id); if (!c) return; front(id); show([id]); if (phone()) c.sec.scrollIntoView({ block: 'nearest' }); (c.sec.querySelector(phone() ? '.m' : '.grip')).focus({ preventScroll: true }); },
    get kind() { return key; }, get saved() { return key ? { items: [...items, ...away], groups, stack, look, print } : null; },
    // Another workspace: its layout takes this one's place in storage, and is opened from there
    swap(layout) { if (!key) return 0; const kind = key, which = print; clearTimeout(timer); write(STORE, JSON.stringify({ ...read(STORE), [kind]: layout || { items: [], groups: {}, stack: [], look: null, print: which } })); return load(kind, which); },
    load,
  };
}
