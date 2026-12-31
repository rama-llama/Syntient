// The canvas: an empty space people add cards to, then move, resize, group and zoom as they like.
// A card is one view with its own id, place and choices, so the same view can be open twice. The rules for moving things are in layout.js.
import * as L from './layout.js?v=8';
import { QUIET, clean, untie } from './choices.js?v=8';
import { ICON, closeMenu, el, menu, menuOpen, phone } from './menus.js?v=8';

const STORE = 'neurobridge.canvas.v2', OLD = 'neurobridge.canvas.v1', SNAP = 'neurobridge.snap', STEPS = [0.2, 0.25, 0.33, 0.5, 0.67, 0.75, 0.9, 1, 1.25, 1.5, 2], EDGE = 16;
const mac = /Mac|iP/.test(navigator.platform), cmd = (k) => (mac ? `⌘${k}` : `Ctrl+${k}`), clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const read = (k) => { try { return JSON.parse(localStorage.getItem(k) || '{}') || {}; } catch { return {}; } };
const localStorageGet = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const write = (k, v) => { try { localStorage.setItem(k, v); } catch { /* storage blocked: it still works, just isn't remembered */ } };

// mine(card) gives a card its choices. make(card, body, head, sub) draws its view. changed(fresh) runs after cards or their choices change.
// sure(card): how sure we are of its answer: { level, mark, name, say, why }, or null. picks(card): the drop-downs at the top of its menu.
export function createCanvas({ root, over, say, views, mine, make, changed, openGallery, sure, picks, picture }) {
  const cards = new Map(), plane = el('div', { className: 'plane' }), byView = (v) => views.find((q) => q.id === v); root.append(plane);
  let items = [], groups = {}, stack = [], look = { x: EDGE, y: EDGE, z: 1 }, rest = null, key = null, print = null, picked = new Set(), big = null, snapping = localStorageGet(SNAP) !== 'false', busy = false, away = [];   // away: saved cards this recording can't show
  let past = [], future = [], merge = null;

  // ---------------------------------------------------------- remembering
  let timer; const save = () => { clearTimeout(timer); if (key) write(STORE, JSON.stringify({ ...read(STORE), [key]: { items: [...items, ...away], groups, stack, look, print } })); }, soon = () => { clearTimeout(timer); timer = setTimeout(save, 300); };
  addEventListener('pagehide', () => { if (key) save(); });
  const shot = () => JSON.stringify({ items, groups, stack });
  // Every step that can be undone ends here. Quick repeats of the same step, such as holding an arrow key, count as one.
  function commit(before, name) {
    ({ items, groups } = L.groupsOf(items, groups)); if (shot() === before) return save(); const now = Date.now();
    if (!(name && merge?.name === name && now - merge.at < 1200)) { past.push(before); if (past.length > 100) past.shift(); }
    merge = name ? { name, at: now } : null; future = []; lay(); inOrder(); save(); tools();
  }
  function restore(from, to, word) {
    if (!from.length) return; closeMenu(); to.push(shot()); const old = new Map(items.map((i) => [i.id, i])), s = JSON.parse(from.pop()); merge = null; groups = s.groups; stack = s.stack;
    items = s.items.map((i) => { const o = old.get(i.id); if (!o || o.view !== i.view) return i; const set = { ...i.set }; for (const k of QUIET) { delete set[k]; if (o.set[k]) set[k] = o.set[k]; } return { ...i, set }; });
    const gone = [...cards.values()].filter((c) => !items.some((i) => i.id === c.id && i.view === c.q.id)); gone.forEach(drop);
    const fresh = items.filter((i) => !cards.has(i.id)), other = items.filter((i) => cards.has(i.id) && JSON.stringify(i.set) !== JSON.stringify(old.get(i.id).set)); fresh.forEach(build);
    picked = new Set([...picked].filter((id) => cards.has(id))); lay(); inOrder(); save(); tools(); other.forEach((i) => cards.get(i.id).v.full()); changed(fresh.map((i) => i.id)); say(word);
    const moved = items.filter((i) => { const o = old.get(i.id); return !o || o.x !== i.x || o.y !== i.y; }).map((i) => i.id); if (moved.length && !moved.some(inSight)) show(moved);
  }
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
    root.classList.toggle('empty', !items.length); bar();
  }
  // Tab and the phone's stack both follow the order cards are read in
  const stacked = () => { const o = L.reading(items).map((i) => i.id), s = stack.filter((id) => o.includes(id)); return s.length ? [...s, ...o.filter((id) => !s.includes(id))] : o; };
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
    const q = byView(i.view), n = +(i.id.slice(q.id.length + 1) || 1), name = n > 1 ? `${q.title} ${n}` : q.title, card = { id: i.id, q, name, item: i, get sharp() { return this._s ?? (this._s = sharp()); }, set sharp(v) { this._s = v; } }; card.my = mine(card);
    const sub = el('span', { className: 'sub' }), mk = el('span', { className: 'mk' }), head = el('div', { className: 'vh' }), body = el('div', { className: 'vb' });
    const grip = el('button', { type: 'button', className: 'grip', innerHTML: ICON.grip, title: 'Drag to move. Arrow keys move, Shift and arrows resize.', ariaLabel: `Move or resize ${name}. Arrow keys move, Shift and arrow keys resize.` });
    head.append(grip, el('h2', { textContent: q.title }), el('span', { className: 'gap' }), sub, mk);
    const how = el('p', { className: 'how', hidden: true, textContent: q.help }), corner = el('div', { className: 'corner', title: 'Drag to resize' }), trust = el('div', { className: 'sure' }), sec = card.sec = el('section', { className: 'view', id: `v-${i.id}` }, head, how, body, trust, corner);
    sec.setAttribute('aria-label', name); sec.dataset.view = q.id; cards.set(i.id, card); card.v = make(card, body, head, sub); sureLine(card, trust, mk);
    const help = el('button', { type: 'button', title: 'How to read this', ariaLabel: `How to read ${name}`, innerHTML: ICON.help, ariaExpanded: 'false', onclick: () => { how.hidden = !how.hidden; help.ariaExpanded = String(!how.hidden); if (card.item.shut) flag([i.id], 'shut', false); } });
    const more = el('button', { type: 'button', className: 'm', title: 'More', ariaLabel: `More for ${name}`, innerHTML: ICON.more, ariaExpanded: 'false', onclick: () => menu({ at: more, title: name, items: () => cardMenu(card) }) }); more.setAttribute('aria-haspopup', 'dialog');
    head.append(el('span', { className: 'lk', title: 'Locked in place', innerHTML: ICON.lock }), el('div', { className: 'tools' }, help, more, el('button', { type: 'button', className: 'x', title: 'Remove', ariaLabel: `Remove ${name}`, innerHTML: ICON.close, onclick: () => remove([i.id]) })));
    plane.append(sec);
    sec.addEventListener('pointerdown', () => front(i.id), true); sec.addEventListener('focusin', (e) => { if (!phone() && !big && !busy && e.target.matches(':focus-visible') && !e.target.matches('.grip') && !whole(i.id)) show([i.id]); });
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
    v.full = () => { full(); v.sure(); };
  }
  function front(id) { const top = Math.max(0, ...items.map((i) => i.z)), i = items.find((k) => k.id === id); if (!i || (i.z === top && items.filter((k) => k.z === top).length === 1)) return; items = items.map((k) => (k.id === id ? { ...k, z: top + 1 } : k)); lay(); soon(); }
  function cardMenu(c) {
    const id = c.id, i = c.item, s = phone(), list = picks(c), order = stacked(), k = order.indexOf(id), swap = (d) => { const before = shot(); [order[k], order[k + d]] = [order[k + d], order[k]]; stack = order; commit(before); c.sec.scrollIntoView({ block: 'nearest' }); };
    return [...list.map((pick) => ({ pick })), ...(list.length && !s ? ['-'] : []), ...(s ? [{ row: [{ t: 'Move up', off: !k, do: () => swap(-1) }, { t: 'Move down', off: k === order.length - 1, do: () => swap(1) }] }, '-'] : []),
      { t: 'Duplicate', k: cmd('D'), do: () => copy([id]) }, { t: i.shut ? 'Open it up' : 'Collapse to its title', k: 'C', do: () => flag([id], 'shut') }, ...(s ? [] : [{ t: i.locked ? 'Unlock' : 'Lock in place', k: 'L', do: () => flag([id], 'locked') }]),
      { t: big === id ? 'Back to its size' : 'Enlarge', k: 'E', do: () => enlarge(id) }, ...(c.v.png ? [{ t: 'Save picture', off: !!i.shut && big !== id, do: () => picture(c) }] : []), '-', ...(s ? [] : [{ t: 'Bring to front', do: () => front(id) }]), { t: 'Remove', k: mac ? 'Delete' : 'Del', do: () => remove([id]) }];
  }

  // -------------------------------------------------------- what people do
  function add(list, spotAt) {
    const wanted = [].concat(list).filter(byView).slice(0, Math.max(0, L.MOST - items.length)); if (!wanted.length) return void (items.length >= L.MOST && say(`That’s ${L.MOST} modules, the most the canvas holds.`)); const before = shot(), none = !items.length, fresh = [];
    if (none && !phone()) { look = { x: EDGE, y: EDGE, z: 1 }; rest = null; pan(); } const from = rest || look, z = from.z, space = { x: Math.ceil((EDGE - from.x) / z / L.GRID) * L.GRID, y: Math.ceil((EDGE - from.y) / z / L.GRID) * L.GRID, w: room() / z };
    for (const v of wanted) { const q = byView(v), s = L.size(q.w, q.h, room()), id = L.newId(items, v), p = spotAt || L.spot([...items, ...Object.keys(groups).map((g) => L.frame(items, g))], s.w, s.h, space), i = { id, view: v, ...p, ...s, z: Math.max(0, ...items.map((k) => k.z)) + 1, set: {} }; spotAt = null; items = [...items, i]; build(i); fresh.push(id); }
    commit(before); changed(fresh); say(fresh.length === 1 ? `${cards.get(fresh[0]).name} added` : `${fresh.length} views added`);
    requestAnimationFrame(() => { if (phone()) return void cards.get(fresh[0])?.sec.scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); if (none && fresh.length > 1) { if (!fresh.every((id) => whole(id))) fit(null, false); } else { rest ||= look; last = fresh; show(fresh); } });
  }
  let last = [];
  // The list of views narrows the canvas while it's open. When it closes, go back to where the person was, unless they've moved since.
  function settle() { if (rest) { look = rest; rest = null; pan(); show(last.filter((id) => cards.has(id))); } }
  function drop(c) { if (big === c.id) enlarge(c.id); c.v.gone?.(); c.sec.remove(); cards.delete(c.id); picked.delete(c.id); }
  function remove(ids) { const all = ids.filter((id) => cards.has(id)); if (!all.length) return; const before = shot(), t = all.length === 1 ? `${cards.get(all[0]).name} removed` : `${all.length} modules removed`; all.forEach((id) => drop(cards.get(id))); items = items.filter((i) => cards.has(i.id)); commit(before); changed([]); say(t, 'Undo', undo); }
  function copy(ids) {
    const before = shot(), from = ids.filter((id) => cards.has(id)).slice(0, L.MOST - items.length), fresh = []; if (!from.length) return; let z = Math.max(0, ...items.map((k) => k.z));
    const b = area(from), side = { x: -look.x / look.z, y: -look.y / look.z, w: root.clientWidth / look.z, h: root.clientHeight / look.z }, beside = { ...b, x: b.x + b.w + L.GAP }, free = (r) => r.x + r.w <= side.x + side.w && !items.some((i) => r.x < i.x + i.w && i.x < r.x + r.w && r.y < i.y + L.tall(i) && i.y < r.y + r.h), dx = free(beside) ? b.w + L.GAP : 2 * L.GRID, dy = free(beside) ? 0 : 2 * L.GRID;
    for (const id of from) { const { locked, group, ...i } = cards.get(id).item, n = { ...i, id: L.newId(items, i.view), x: i.x + dx, y: i.y + dy, z: ++z, set: clean(i.set) }; items = [...items, n]; build(n); fresh.push(n.id); if (stack.length) { stack = stacked().filter((k) => k !== n.id); stack.splice(stack.indexOf(id) + 1, 0, n.id); } }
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
    const before = shot(), put = (i) => { const set = { ...i.set, ...patch }; for (const k of Object.keys(set)) if (set[k] === undefined || set[k] === null) delete set[k]; return { ...i, set }; }; items = items.map((i) => (i.id === id ? put(i) : i)); const c = cards.get(id); c.item = items.find((i) => i.id === id);
    if (quiet) return soon(); commit(before, `${id}:${Object.keys(patch)}`); c.v.full(); changed([]);
  }
  function enlarge(id) { big = big === id ? null : id; document.body.classList.toggle('one', !!big); cards.forEach((c, k) => { c.sec.classList.toggle('big', k === big); c.sharp = sharp(); }); closeMenu(); if (big) cards.get(big).sec.querySelector('.m').focus({ preventScroll: true }); }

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
  root.addEventListener('dblclick', (e) => { if (phone() || !key || !items.length || e.target.closest('.view, .grp button, .grp input')) return; const [x, y] = at(e); openGallery({ x: L.snap((x - look.x) / look.z), y: L.snap((y - look.y) / look.z) }); });
  root.addEventListener('wheel', (e) => {
    if (e.defaultPrevented || phone() || big || !key) return; const k = e.deltaMode ? 16 : 1;
    if (e.ctrlKey || e.metaKey) { e.preventDefault(); return zoom(look.z * Math.exp(-clamp(e.deltaY * k, -30, 30) * 0.01), at(e)); }
    for (let n = e.target; n && n !== root; n = n.parentElement) if (n.scrollHeight > n.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(n).overflowY)) return;   // a list inside a card scrolls first
    e.preventDefault(); look = { ...look, x: look.x - (e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX) * k, y: look.y - (e.shiftKey && !e.deltaX ? 0 : e.deltaY) * k }; pan(true);
  }, { passive: false });

  // ------------------------------------------------------------- keyboard
  document.addEventListener('keydown', (e) => {
    if (e.defaultPrevented || !key || menuOpen() || document.querySelector('dialog[open], .cover:not([hidden])') || e.target.closest?.('input:not([type=range]):not([type=checkbox]), select, textarea')) return;
    const on = document.activeElement, here = !on?.closest('details[open], .gallery, .wb-side'), mod = mac ? e.metaKey : e.ctrlKey, k = e.key.toLowerCase(), focus = on?.closest?.('.view')?.id.slice(2), ids = picked.size ? [...picked] : focus ? [focus] : [], act = (fn) => { e.preventDefault(); fn(); };
    if (mod && k === 'z') return act(e.shiftKey ? redo : undo); if (mod && k === 'y') return act(redo); if (!here || !items.length) return;
    if (mod && k === 'd') return ids.length && act(() => copy(ids)); if (phone()) return; if (mod && k === 'a') return act(() => { picked = new Set(items.map((i) => i.id)); lay(); say(`${picked.size} selected`); }); if (mod && k === 'g') return act(() => { const g = sameGroup(ids); if (g) ungroup(g); else if (ids.length > 1) group(ids); });
    if (mod || e.altKey) return; if (k === 'escape') { if (picked.size) { picked = new Set(); lay(); } return; }
    if (k === 'e' && ids.length) return act(() => enlarge(big || ids[0])); if (big) return;
    if (on?.tagName !== 'CANVAS') { const z = { 1: () => fit(), 2: () => ids.length && fit(ids), 0: () => zoom(1), '+': () => step(1), '=': () => step(1), '-': () => step(-1) }[k]; if (z) return act(z); if ((on === document.body || on === root) && picked.size && nudge(e, ids)) return; }
    if (!ids.length) return; const does = { c: () => flag(ids, 'shut'), l: () => flag(ids, 'locked'), delete: () => remove(ids), backspace: () => remove(ids) }[k]; if (does) act(does);
  });

  // ---------------------------------------------------- buttons on the canvas
  const button = (html, label, fn, cls = '') => { const b = el('button', { type: 'button', innerHTML: html, title: label, className: cls, onclick: fn }); b.setAttribute('aria-label', label); return b; };
  const back = button(ICON.undo, `Undo (${cmd('Z')})`, undo), again = button(ICON.redo, `Redo (${mac ? '⇧⌘Z' : 'Ctrl+Y'})`, redo), percent = button('100%', 'Zoom', () => menu({ at: percent, title: 'Zoom', wide: 220, items: () => [{ t: 'Fit everything', k: '1', do: () => fit() }, { t: 'Fit what’s selected', k: '2', off: !picked.size, do: () => fit([...picked]) }, '-', { t: '50%', do: () => zoom(0.5) }, { t: '100%', k: '0', do: () => zoom(1) }, { t: '200%', do: () => zoom(2) }] }), 'pc');
  const snaps = button('Snap', 'Snap to the dots', () => { snapping = !snapping; write(SNAP, JSON.stringify(snapping)); tools(); }), left = el('div', { className: 'float left' }, back, again), right = el('div', { className: 'float right' }, button(ICON.minus, 'Zoom out', () => step(-1)), percent, button(ICON.plus, 'Zoom in', () => step(1)), button('Fit', 'Fit everything on the screen', () => fit()), snaps);
  const sameGroup = (ids) => { const g = new Set(ids.map((id) => cards.get(id)?.item.group)); return ids.length && g.size === 1 ? [...g][0] : null; }, chosen = el('div', { className: 'float chosen', hidden: true }); chosen.setAttribute('role', 'toolbar'); chosen.setAttribute('aria-label', 'Selected modules');
  left.setAttribute('role', 'group'); left.setAttribute('aria-label', 'Undo and redo'); right.setAttribute('role', 'group'); right.setAttribute('aria-label', 'Zoom'); over.append(left, right, chosen);
  function tools() { back.disabled = !past.length; again.disabled = !future.length; snaps.setAttribute('aria-pressed', snapping); left.hidden = right.hidden = !key || (!items.length && !past.length); right.hidden ||= !items.length; document.dispatchEvent(new CustomEvent('canvas:undo', { detail: past.length })); }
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
  matchMedia('(max-width: 860px)').addEventListener('change', () => { picked = new Set(); closeMenu(); lay(); inOrder(); pan(); }); addEventListener('resize', () => bar());
  pan(); tools();

  return {
    cards, add, remove, undo, settle, choose, get items() { return items; }, get big() { return big; }, enlarge,
    of: (...ids) => [...cards.values()].filter((c) => ids.includes(c.q.id)), has: (...ids) => [...cards.values()].some((c) => ids.includes(c.q.id)),
    clear() { away = []; remove([...cards.keys()]); },
    tidy() { const before = shot(); stack = []; items = L.tidy(items, room() / look.z); commit(before); if (!phone() && !items.every((i) => whole(i.id))) { const b = area(); look = { ...look, x: EDGE - b.x * look.z, y: EDGE - b.y * look.z }; pan(true); } },
    // New data: bring back what this person last had open for this kind of recording. A card's own neuron only means something in the recording it was chosen in.
    load(kind, which) {
      [...cards.values()].forEach(drop); past = []; future = []; picked = new Set(); rest = null; key = kind; const known = views.map((v) => v.id), now = read(STORE)[kind], old = read(OLD)[kind]; let lost = 0;
      const s = now ? L.restore(now, known) : { items: L.fromGrid(old, known, (room() + 14) / 12, Math.max(84, (innerHeight - 226) / 6) + 14), groups: {}, stack: [], look: null };
      if (s.print !== which) s.items = s.items.map((i) => { const set = untie(i.set); if (Object.keys(set).length < Object.keys(i.set).length) lost++; return { ...i, set }; });
      ({ groups, stack } = s); const can = (i) => byView(i.view).ok(); items = s.items.filter(can); away = s.items.filter((i) => !can(i)); print = which; look = s.look || { x: EDGE, y: EDGE, z: 1 }; items.forEach(build); lay(); inOrder(); pan(); tools(); changed(items.map((i) => i.id)); if (items.length && !phone() && !items.some((i) => inSight(i.id))) fit(null, false); if (now || old) save(); return lost;
    },
  };
}
