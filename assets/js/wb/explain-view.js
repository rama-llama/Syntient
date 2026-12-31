// The "Explain this view" panel, and "Show me", which points at the part of the picture a sentence is about.
import { el } from './menus.js?v=26';
import { openPanel, panelKind, section, seg } from './panel.js?v=26';
import { LEVELS, explain, level } from './explain.js?v=26';
import * as L from './lfp-view.js?v=26';
import * as D from './learn-view.js?v=26';

const STORE = 'neurobridge.level', read = () => { try { return level(localStorage.getItem(STORE)); } catch { return 'new'; } };
let S; export function connect(state) { S = state; }
// Where a drawing's own plot is, in its own pixels
const boxOf = (p, w, h) => { try { const b = p?.box?.(w, h) || p?.boxes?.(w, h)?.[0]; if (b && [b.l, b.r, b.t, b.b].every(Number.isFinite)) return b; } catch { /* it needs more than a size */ } return null; };
// What stands out, for the views where it's one place. Everything else points at the whole plot
const OUT = {
  tuning(p, my, w, h, b) { const T = my.res.neu.trials, k = T.labels.length, a = T.angle, n = k + (a && !T.orientation && k > 2 && Math.abs(360 - (a[k - 1] + a[1] - a[0]) - a[0]) < 1 ? 1 : 0), at = b.l + (my.res.neu.tuning.best[my.unit] + 0.5) / n * (b.r - b.l); return [at - 16, b.t, 32, b.b - b.t]; },
  gaps(p, my, w, h, b) { const lo = Math.log10(0.5), at = (Math.log10(my.tune('refractory')) - lo) / (4 - lo) * (b.r - b.l); return [b.l, b.t, Math.max(18, at), b.b - b.t]; },
  raster(p, my, w, h) { const b = p.box(w, h), n = S.info.neu.names.length; for (let y = b.t; y < b.b; y += Math.max(1, (b.b - b.t) / n / 2)) if (p.unit(y, h) === my.unit) return [b.l, y - 3, b.r - b.l, Math.max(10, (b.b - b.t) / n + 6)]; return null; },
  lfpraw(p, my, w, h) { const b = p.box(w, h), n = S.info.neu.lfp.names.length, r = (b.b - b.t) / n; return [b.l, b.t + L.chanOf(my) * r, b.r - b.l, r]; },
  decode(p, my, w) { const q = D.answer(my).score; if (!q || my.seen !== 'score') return null; const l = 20, r = w - 20; return [l + q.lo * (r - l) - 6, 12, (q.hi - q.lo) * (r - l) + 12, 9999]; },
};
// The part's place inside the module: [left, top, width, height] in the module's own pixels, or null when it isn't on the screen
export function place(card, at) {
  const sec = card.sec, inside = (n) => { if (!n || !n.offsetParent && n !== sec) return null; let x = 0, y = 0; for (let e = n; e && e !== sec; e = e.offsetParent) { x += e.offsetLeft; y += e.offsetTop; } return n.offsetWidth && n.offsetHeight ? [x, y, n.offsetWidth, n.offsetHeight] : null; };
  const body = sec.querySelector('.vb'); if (at === 'sure') return inside(sec.querySelector('.sure')); if (at === 'foot') return inside([...body.querySelectorAll('.foot')].find((n) => n.offsetHeight)) || inside(sec.querySelector('.sure')); if (at === 'bar') return inside(sec.querySelector('.vh'));
  const c = [...body.querySelectorAll('canvas')].filter((n) => n.offsetParent && n.offsetWidth).sort((a, b) => b.offsetWidth * b.offsetHeight - a.offsetWidth * a.offsetHeight)[0], whole = inside(c) || inside([...body.children].filter((n) => n.offsetHeight && !n.matches('.unplugged, .foot')).sort((a, b) => b.offsetHeight - a.offsetHeight)[0]); if (!c || !whole) return whole;
  const w = c.clientWidth, h = c.clientHeight, b = card.plot || boxOf(card.p, w, h), here = ([x, y, a, z]) => { const l = Math.max(0, x), t = Math.max(0, y); return [whole[0] + l, whole[1] + t, Math.min(w, x + a) - l, Math.min(h, y + z) - t]; }; if (at === 'out') { let o = null; try { o = OUT[card.q.id]?.(card.p, card.my, w, h, b); } catch { /* not drawn yet */ } if (o) return here(o); }
  if (!b) return whole; if (at === 'x') return here([b.l - 8, b.b, b.r - b.l + 16, h - b.b]); if (at === 'y') return here([0, b.t - 6, b.l, b.b - b.t + 12]); return here([b.l, b.t, b.r - b.l, b.b - b.t]);
}
let timer = 0; export function unshow() { clearTimeout(timer); document.querySelectorAll('.pointed').forEach((n) => n.remove()); }
function show(card, at, say) {
  unshow(); const r = place(card, at); if (!r) return void say('That part isn’t on the screen right now.'); const n = el('div', { className: 'pointed' }); n.setAttribute('aria-hidden', 'true'); Object.assign(n.style, { left: `${r[0]}px`, top: `${r[1]}px`, width: `${Math.max(8, r[2])}px`, height: `${Math.max(8, r[3])}px` }); card.sec.append(n); timer = setTimeout(unshow, 5000);
}
// canvas: the canvas. verdict(card): what "How sure?" says about it. add(view): puts a view on the canvas. can(view): '' or why it can't
export function explainPanel({ canvas, verdict, add, can, title, phone, say }) {
  let at = null;
  function open(c) {
    const card = () => canvas.source(at), box = el('div', { className: 'explain' }), how = el('div', { className: 'levels' }, seg('How much detail', Object.entries(LEVELS), read, (v) => { try { localStorage.setItem(STORE, v); } catch { /* it isn't remembered, but it works */ } how.firstChild.sync(); draw(true); })); let was = '';
    function draw(force) {
      const k = card(); if (!k) return; const v = verdict(k), list = explain(k.item.view, v, read()), now = JSON.stringify(list); if (now === was && !force) return; was = now; unshow(); const top = box.scrollTop;
      box.replaceChildren(...list.map((s) => el('section', { className: `ex ex-${s.id}` }, el('h3', { textContent: s.title }), ...s.list.map((q) => { const p = el('p', { className: q.main ? 'main' : '' }, q.t); if (q.at) p.append(' ', el('button', { type: 'button', className: 'point', textContent: 'Show me', title: 'Point at this part of the picture', onclick: () => { const c2 = card(); if (!c2) return; if (phone()) c2.sec.scrollIntoView({ block: 'center' }); show(c2, q.at, say); } })); if (q.add) { const why = can(q.add); p.append(' ', el('button', { type: 'button', className: 'point', textContent: `Add ${title(q.add)}`, disabled: !!why, title: why || `Put ${title(q.add)} on the canvas`, onclick: () => add(q.add) })); } return p; }), ...(s.cite?.length ? [el('ul', { className: 'papers' }, ...s.cite.map(([who, what, doi]) => el('li', {}, el('a', { href: `https://doi.org/${doi}`, target: '_blank', rel: 'noopener noreferrer', textContent: who }), `. ${what}.`)))] : [])))); box.scrollTop = top;
    }
    at = c.id; const words = section('', box); words.sync = () => { how.firstChild.sync(); draw(); };
    openPanel({ kind: 'explain', from: c.sec.querySelector('.why') || c.sec.querySelector('.m'), title: () => card()?.name || '', sub: () => 'Explain this view', find: '', parts: [how, words], gone: unshow, foot: [] }); canvas.see(c.id);
  }
  return { open, get at() { return panelKind() === 'explain' ? at : null; } };
}
