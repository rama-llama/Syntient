// Where cards sit on the canvas, in grid cells. Pure functions: every one returns a new list.
export const COLS = 12, MIN_W = 3, MIN_H = 2;
const hit = (a, b) => a.id !== b.id && a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const bottom = (items) => items.reduce((m, i) => Math.max(m, i.y + i.h), 0);
export const reading = (items) => [...items].sort((a, b) => a.y - b.y || a.x - b.x);

export function fit(i) {
  const w = clamp(Math.round(i.w), MIN_W, COLS), h = clamp(Math.round(i.h), MIN_H, 12);
  return { ...i, w, h, x: clamp(Math.round(i.x), 0, COLS - w), y: Math.max(0, Math.round(i.y)) };
}

// Put one card where it's wanted. Cards in the way move down; everything else stays put.
export function place(items, card) {
  const out = items.filter((i) => i.id !== card.id).map((i) => ({ ...i })), mine = fit(card), queue = [mine];
  while (queue.length) { const a = queue.shift(); for (const b of out) if (b !== a && hit(a, b)) { b.y = a.y + a.h; queue.push(b); } }
  return [...out, mine];
}

// First free spot for a card this size, reading left to right, top to bottom
export function spot(items, w, h, startY = 0) {
  for (let y = startY; ; y++) for (let x = 0; x <= COLS - w; x++) { const c = { id: '', x, y, w, h }; if (!items.some((i) => hit(c, i))) return { x, y }; }
}

// Close the gaps: every card moves up as far as it can
export function tidy(items) {
  const out = [];
  for (const i of reading(items)) { let y = i.y; while (y > 0 && !out.some((o) => hit({ ...i, y: y - 1 }, o))) y--; out.push({ ...i, y }); }
  return out;
}

// Saved layouts come from browser storage, so check them
export function restore(raw, known) {
  let out = [];
  for (const i of Array.isArray(raw) ? raw : []) {
    if (!i || !known.includes(i.id) || out.some((o) => o.id === i.id) || ![i.x, i.y, i.w, i.h].every(Number.isFinite)) continue;
    const f = fit({ id: i.id, x: i.x, y: Math.min(i.y, 200), w: i.w, h: i.h });
    out = out.some((o) => hit(f, o)) ? [...out, { ...f, ...spot(out, f.w, f.h) }] : [...out, f];
  }
  return out;
}
