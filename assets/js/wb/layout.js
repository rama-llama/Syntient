// Where cards sit on the canvas, in pixels at 100% zoom. Pure functions: every one returns a new list.
// A card is { id, view, x, y, w, h, z, set } and may be locked, shut (only its title shows) or in a group.
import { clean } from './choices.js?v=10';
import { cleanFrom, isSource, untangle } from './cables.js?v=10';

export const GRID = 20, GAP = 20, MIN_W = 240, MIN_H = 160, TITLE = 40, MOST = 60, ASIDE = 300;   // ASIDE: a recording's width, and room for its cables
const FAR = 20000, clamp = (v, a, b) => Math.max(a, Math.min(b, v)), up = (v) => Math.ceil(v / GRID) * GRID;
export const snap = (v) => Math.round(v / GRID) * GRID;
export const tall = (i) => (i.shut ? TITLE : i.h);          // how much height a card really takes up
const box = (i) => ({ x: i.x, y: i.y, w: i.w, h: tall(i) });
const near = (a, b, gap) => a.x < b.x + b.w + gap && b.x < a.x + a.w + gap && a.y < b.y + b.h + gap && b.y < a.y + a.h + gap;
export function bounds(items) {
  if (!items.length) return null; const x = Math.min(...items.map((i) => i.x)), y = Math.min(...items.map((i) => i.y));
  return { x, y, w: Math.max(...items.map((i) => i.x + i.w)) - x, h: Math.max(...items.map((i) => i.y + tall(i))) - y };
}
// Row by row. Cards that start at nearly the same height count as one row.
export function reading(items) {
  const rows = []; for (const i of [...items].sort((a, b) => a.y - b.y || a.x - b.x)) { const r = rows.at(-1); if (r && i.y - r[0].y < 60) r.push(i); else rows.push([i]); }
  return rows.flatMap((r) => r.sort((a, b) => a.x - b.x || a.y - b.y));
}
const change = (items, ids, fn) => { const on = new Set(ids); return items.map((i) => (on.has(i.id) && !i.locked ? { ...i, ...fn(i) } : i)); };
export const move = (items, ids, dx, dy) => change(items, ids, (i) => ({ x: clamp(i.x + dx, -FAR, FAR), y: clamp(i.y + dy, -FAR, FAR) }));
export const resize = (items, id, w, h) => change(items, [id], () => ({ w: clamp(Math.round(w), MIN_W, 4000), h: clamp(Math.round(h), MIN_H, 4000) }));
// The size of a view that's c columns wide and r rows tall, when 12 columns fill the space
export const size = (c, r, room) => { const col = clamp((room + GAP) / 12, 84, 130); return { w: Math.max(MIN_W, Math.floor(c * col / GRID) * GRID - GAP), h: Math.max(MIN_H, r * 120 - GAP) }; };

// First free place for a card this size inside an area, top to bottom then left to right. It may run past the bottom.
export function spot(items, w, h, area) {
  const all = items.map(box), xs = new Set([area.x]), ys = new Set([area.y]);
  for (const b of all) { xs.add(up(b.x + b.w + GAP)); ys.add(up(b.y + b.h + GAP)); ys.add(b.y); }
  const right = Math.max(area.x + area.w, area.x + w), X = [...xs].filter((x) => x >= area.x && x + w <= right).sort((a, b) => a - b), Y = [...ys].filter((y) => y >= area.y).sort((a, b) => a - b);
  for (const y of Y) for (const x of X) { const c = { x, y, w, h }; if (!all.some((b) => near(c, b, GAP - 0.5))) return { x, y }; }
  return { x: area.x, y: up(Math.max(area.y, ...all.map((b) => b.y + b.h + GAP))) };
}

// Recordings go in a column on the left, before the cards that use them
export function beside(items, list) {
  const b = bounds(items.filter((i) => !list.includes(i))), x = b ? snap(b.x) - ASIDE : 0; let y = b ? snap(b.y) : 0; const at = new Map(); for (const i of list) { at.set(i.id, { x, y }); y = up(y + tall(i) + GAP); }
  return items.map((i) => (at.has(i.id) ? { ...i, ...at.get(i.id) } : i));
}
// Pack everything close together, with recordings on the left. Locked cards don't move, and groups stay as they are inside.
export function tidy(items, width) {
  const free = (i) => isSource(i) && !i.locked && !i.group, first = items.filter(free), all = items; if (first.length) { items = items.filter((i) => !free(i)); width -= ASIDE; }
  const packs = new Map(); for (const i of reading(items.filter((k) => !k.locked))) { const k = i.group || i.id; packs.set(k, [...(packs.get(k) || []), i]); }
  const start = bounds(items) || { x: 0, y: 0 }, out = items.filter((i) => i.locked), x0 = snap(start.x), y0 = snap(start.y);
  for (const p of packs.values()) {
    const b = bounds(p), pad = p[0].group ? FRAME : { l: 0, t: 0, r: 0, b: 0 }, W = b.w + pad.l + pad.r, H = b.h + pad.t + pad.b, s = spot(out.concat(frames(out, p)), W, H, { x: x0, y: y0, w: Math.max(width, W) });
    out.push(...p.map((i) => ({ ...i, x: i.x - b.x + s.x + pad.l, y: i.y - b.y + s.y + pad.t })));
  }
  return first.length ? beside(all.map((i) => out.find((o) => o.id === i.id) || i), first) : items.map((i) => out.find((o) => o.id === i.id));
}
// The frame drawn round a group: space at the top for its name
export const FRAME = { l: 20, t: 60, r: 20, b: 20 };
export const frame = (items, group) => { const b = bounds(items.filter((i) => i.group === group)); return b && { x: b.x - FRAME.l, y: b.y - FRAME.t + 16, w: b.w + FRAME.l + FRAME.r, h: b.h + FRAME.t - 16 + FRAME.b }; };
const frames = (out, but) => [...new Set(out.map((i) => i.group))].filter((g) => g && g !== but[0].group).map((g) => frame(out, g));

// how: left, middle, right, top, centre or bottom
export function align(items, ids, how) {
  const on = new Set(ids), b = bounds(items.filter((i) => on.has(i.id))); if (!b) return items;
  return change(items, ids, (i) => ({ left: { x: b.x }, middle: { x: Math.round(b.x + (b.w - i.w) / 2) }, right: { x: b.x + b.w - i.w }, top: { y: b.y }, centre: { y: Math.round(b.y + (b.h - tall(i)) / 2) }, bottom: { y: b.y + b.h - tall(i) } })[how]);
}
// The same space between neighbours. The first and last stay put, unless the cards don't fit between them: then they're set one grid step apart.
export function spread(items, ids, axis) {
  const on = new Set(ids), len = (i) => (axis === 'x' ? i.w : tall(i)), list = items.filter((i) => on.has(i.id)).sort((a, b) => a[axis] - b[axis] || len(a) - len(b)); if (list.length < 2) return items;
  const from = list[0][axis], to = Math.max(...list.map((i) => i[axis] + len(i))), free = to - from - list.reduce((s, i) => s + len(i), 0), gap = list.length > 2 && free >= 0 ? free / (list.length - 1) : Math.max(GAP, free), at = new Map(); let p = from;
  for (const i of list) { at.set(i.id, Math.round(p)); p += len(i) + gap; }
  return change(items, ids, (i) => ({ [axis]: at.get(i.id) }));
}
export function same(items, ids) { const f = items.find((i) => i.id === ids[0]); return f ? change(items, ids, () => ({ w: f.w, h: f.h })) : items; }

export function newId(items, view) { let n = 1; const id = () => (n === 1 ? view : `${view}-${n}`); while (items.some((i) => i.id === id())) n++; return id(); }
// Groups with fewer than two cards aren't groups
export function groupsOf(items, groups) { const out = {}; for (const [g, name] of Object.entries(groups)) if (items.filter((i) => i.group === g).length > 1) out[g] = name; return { items: items.map((i) => (i.group && !out[i.group] ? { ...i, group: undefined } : i)), groups: out }; }

// ------------------------------------------------------------ saved layouts
// Both kinds come from browser storage, so nothing in them is trusted.
const text = (s) => String(s).slice(0, 60);
export function restore(raw, known) {
  const empty = { items: [], groups: {}, stack: [], look: null, print: null }; if (!raw || typeof raw !== 'object' || !Array.isArray(raw.items)) return empty;
  const items = [], names = raw.groups && typeof raw.groups === 'object' ? raw.groups : {}, groups = {};
  for (const [g, name] of Object.entries(names).slice(0, MOST)) if (/^g\d{1,6}$/.test(g) && typeof name === 'string') groups[g] = text(name);
  for (const i of raw.items) {
    if (!i || (!isSource(i) && items.filter((o) => !isSource(o)).length >= MOST) || !known.includes(i.view) || (isSource(i) && items.some((o) => o.view === i.view)) || ![i.x, i.y, i.w, i.h].every(Number.isFinite)) continue;
    const from = isSource(i) ? null : cleanFrom(i.from), id = typeof i.id === 'string' && (i.id === i.view || (i.id.startsWith(`${i.view}-`) && /^\d{1,4}$/.test(i.id.slice(i.view.length + 1)))) && !items.some((o) => o.id === i.id) ? i.id : newId(items, i.view);
    items.push({ id, view: i.view, x: clamp(Math.round(i.x), -FAR, FAR), y: clamp(Math.round(i.y), -FAR, FAR), w: clamp(Math.round(i.w), MIN_W, 4000), h: clamp(Math.round(i.h), MIN_H, 4000), z: Number.isFinite(i.z) ? clamp(Math.round(i.z), 0, 1e6) : 0, set: clean(i.set), ...(from && { from }), ...(i.locked === true && { locked: true }), ...(i.shut === true && { shut: true }), ...(Object.hasOwn(groups, i.group) && { group: i.group }) });
  }
  const v = raw.look, look = v && [v.x, v.y, v.z].every(Number.isFinite) ? { x: clamp(v.x, -FAR * 2, FAR * 2), y: clamp(v.y, -FAR * 2, FAR * 2), z: clamp(v.z, 0.2, 2) } : null;
  return { ...groupsOf(untangle(items), groups), stack: Array.isArray(raw.stack) ? raw.stack.filter((s) => typeof s === 'string').slice(0, MOST) : [], look, print: Number.isFinite(raw.print) ? raw.print : null };
}
// Before cards could be moved freely, a layout was a list of { id, x, y, w, h } in cells of a 12-column grid.
// Edges are rounded to the dots, so cards that touched still have one even gap, and none overlap.
export function fromGrid(raw, known, col, row) {
  const items = [], hit = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h, cells = [];
  for (const i of Array.isArray(raw) ? raw : []) {
    if (!i || !known.includes(i.id) || items.some((o) => o.id === i.id) || ![i.x, i.y, i.w, i.h].every(Number.isFinite)) continue;
    const w = clamp(Math.round(i.w), 3, 12), h = clamp(Math.round(i.h), 2, 12), c = { w, h, x: clamp(Math.round(i.x), 0, 12 - w), y: clamp(Math.round(i.y), 0, 200) };
    while (cells.some((o) => hit(c, o))) c.y++; cells.push(c);
    const x = snap(c.x * col), y = snap(c.y * row); items.push({ id: i.id, view: i.id, x, y, w: Math.max(MIN_W, snap((c.x + w) * col) - GAP - x), h: Math.max(MIN_H, snap((c.y + h) * row) - GAP - y), z: 0, set: {} });
  }
  return items;
}
