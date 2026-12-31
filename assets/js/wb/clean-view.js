// EEG cleanup: which electrodes look bad, which parts of the signal look like blinks, eyes, muscle or heart, and what it looks
// like before and after. It only suggests. The person ticks what should go, and the recording itself never changes.
import { el } from './menus.js?v=25';
import { rgb, theme } from './color.js?v=25';
import { axes, clock, ink, line, num, scalp, text, timeTicks, esc } from './panels.js?v=25';
import { result } from './choices.js?v=25';

let S;
export function connect(state) { S = state; }
export const plan = (my) => { const m = my.own.mend || {}; return { line: !!m.line, bad: m.bad || [], drop: m.drop || [] }; };
const step = 5;          // seconds between the windows "Before and after" can show
export const looksKey = (my) => { const m = plan(my); return `ica|${JSON.stringify([m.line, m.bad])}`; }, effectKey = (my) => `mend|${JSON.stringify(plan(my))}|${Math.floor(S.t / step)}`, startOf = () => Math.floor(S.t / step) * step;
export const looks = (my) => result(my, looksKey(my)), effect = (my) => result(my, effectKey(my));
const names = () => S.info.eeg.names, n = (k, one) => `${k} ${one}${k === 1 ? '' : 's'}`;

export const BAD = { flat: ['Flat', (q) => `No signal for ${Math.round(q.flat * 100)}% of the time. It may have come off.`], noisy: ['Noisy', (q) => `${num(q.loud, 1)} times as strong as a typical electrode, with a lot of fast noise.`], loose: ['Not like its neighbours', (q) => `It hardly follows the electrodes round it (r = ${num(q.same)}), so it may not touch the head.`] };
export const PART = {
  blink: ['Blinks', () => 'Strong at the very front, in short slow swings.'], eyes: ['Eye movement', () => 'Opposite on the left and right at the front, and slow.'], muscle: ['Muscle', (q) => `Fast activity: ${num(q.fast, 1)} times as strong above 25 Hz as from 5 to 13 Hz. Brain signals fall off instead.`],
  heart: ['Heartbeat', (q) => `A sharp beat about ${Math.round(q.beat)} times a minute.`], electrode: ['One electrode', (q) => `${Math.round(q.peak * 100)}% of it is in a single electrode, so it’s probably that electrode’s own noise.`], line: ['Power line', () => 'It hums at the power line’s frequency.'],
};
export const kindOf = (q) => (q.kind ? PART[q.kind][0] : 'Maybe brain');
export const reason = (q) => (q.kind ? PART[q.kind][1](q) : 'Nothing says it isn’t brain. Keep it unless you know better.') + (q.kind && !q.suggest ? ' But it came out differently when the split was done again, so it isn’t suggested.' : '');
// What a cleanup does, in words, for the modules after it
export function words(m) { if (!m) return ''; const l = [m.line && 'power line noise out', m.bad?.length && `${m.bad.length > 3 ? n(m.bad.length, 'electrode') : m.bad.length > 1 ? `${m.bad.slice(0, -1).join(', ')} and ${m.bad.at(-1)}` : m.bad[0]} rebuilt`, m.drop?.length && `${n(m.drop.length, 'part')} removed`].filter(Boolean); return l.length ? `cleaned EEG (${l.join(', ')})` : ''; }
export function suggested(q) { return { line: !!q.line, bad: q.electrodes.map((e, i) => (e.why ? names()[i] : null)).filter(Boolean) }; }

// How much of a rhythm went at a typical electrode, leaving out the ones that were rebuilt
export function usual(q, k, bad = []) { const nc = names().length, v = [...Array(nc).keys()].filter((i) => !bad.includes(names()[i])).map((i) => q.lost[k * nc + i]).sort((a, b) => a - b); return v.length ? (v[(v.length - 1) >> 1] + v[v.length >> 1]) / 2 : 0; }
const maps = new Map();
// A small head for one part. They're kept, since there are dozens
function head(key, weights, size = 62) {
  const k = `${key},${theme.id}`; if (maps.has(k)) return maps.get(k); if (maps.size > 240) maps.clear(); const c = document.createElement('canvas'), N = 40, d = 2; c.width = c.height = size * d; const g = c.getContext('2d'); g.setTransform(d, 0, 0, d, 0, 0); const G = { cx: size / 2, cy: size / 2 + 3, r: size / 2 - 7 }, pts = names().map((_, i) => scalp.xy(i, G)), pic = Object.assign(document.createElement('canvas'), { width: N, height: N }), q = pic.getContext('2d'), im = q.createImageData(N, N);
  for (let a = 0; a < N; a++) for (let b = 0; b < N; b++) { const x = G.cx + (b / (N - 1) * 2 - 1) * G.r, y = G.cy + (a / (N - 1) * 2 - 1) * G.r; let s = 0, t = 0; for (let i = 0; i < pts.length; i++) { const w = 1 / (((pts[i][0] - x) ** 2 + (pts[i][1] - y) ** 2) / (G.r * G.r) + 0.004) ** 2; s += w * weights[i]; t += w; } const p = rgb('div', s / t), o = (a * N + b) * 4; im.data[o] = p[0]; im.data[o + 1] = p[1]; im.data[o + 2] = p[2]; im.data[o + 3] = 255; }
  q.putImageData(im, 0, 0); g.save(); g.beginPath(); g.arc(G.cx, G.cy, G.r, 0, 7); g.clip(); g.drawImage(pic, G.cx - G.r, G.cy - G.r, G.r * 2, G.r * 2); g.restore(); g.strokeStyle = ink.axis; g.lineWidth = 1; g.beginPath(); g.arc(G.cx, G.cy, G.r, 0, 7); g.moveTo(G.cx - 4, G.cy - G.r); g.lineTo(G.cx, G.cy - G.r - 5); g.lineTo(G.cx + 4, G.cy - G.r); g.stroke(); c.style.width = c.style.height = `${size}px`; maps.set(k, c); return c;
}
const copyOf = (c) => { const o = document.createElement('canvas'); o.width = c.width; o.height = c.height; o.style.width = c.style.width; o.style.height = c.style.height; o.getContext('2d').drawImage(c, 0, 0); return o; };

export function cleanPanel(card, body, bar) {
  const { my } = card, tabs = [['elec', 'Electrodes'], ['parts', 'Parts'], ['after', 'Before and after']], seg = el('div', { className: 'seg', role: 'group', ariaLabel: 'Cleanup shows' }, ...tabs.map(([k, t]) => { const b = el('button', { type: 'button', textContent: t, onclick: () => my.act.set({ tab: k }) }); b.dataset.k = k; return b; }));
  const list = el('div', { className: 'links clean' }), wrap = el('div', { className: 'canvas-wrap', hidden: true }), c = el('canvas', { className: 'fill' }), foot = el('div', { className: 'foot' }), use = el('button', { type: 'button', className: 'btn', textContent: 'Use the suggestions' }), none = el('button', { type: 'button', className: 'btn', textContent: 'Change nothing', onclick: () => my.act.set({ mend: null }) }), acts = el('div', { className: 'acts' }, use, none); c.setAttribute('role', 'img'); wrap.append(c); bar.append(seg); body.append(list, wrap, foot, acts);
  // Changing the line noise or the electrodes gives different parts, so parts chosen before no longer mean anything
  const set = (patch) => { const m = { ...plan(my), ...patch }; if ('line' in patch || 'bad' in patch) m.drop = []; my.act.set({ mend: m.line || m.bad.length || m.drop.length ? m : null }); }, flip = (all, v) => (all.includes(v) ? all.filter((x) => x !== v) : [...all, v]);
  // Suggestions come in two steps, because the parts are only known once the bad electrodes are dealt with
  let waiting = false; use.onclick = () => { const q = looks(my); if (!q) return; const s = suggested(q), m = plan(my), same = m.line === s.line && s.bad.every((b) => m.bad.includes(b)); if (same) set({ drop: q.parts.map((p, i) => (p.suggest ? i : -1)).filter((i) => i >= 0) }); else { waiting = true; set({ line: s.line, bad: [...new Set([...m.bad, ...s.bad])] }); } };
  const tick = (label, on, fn, off) => { const i = el('input', { type: 'checkbox', checked: on, disabled: !!off, onchange: fn }); return el('label', { className: 'tick' }, i, ` ${label}`); };
  function electrodes(q) {
    const m = plan(my), all = names().map((name, i) => ({ name, i, ...q.electrodes[i] })).sort((a, b) => !!b.why - !!a.why || a.i - b.i), bad = all.filter((e) => e.why).length;
    list.replaceChildren(el('p', { textContent: q.line ? `The power line hums at ${num(q.line.hz, 0)} Hz here, ${num(q.line.ratio, 0)} times as strong as the frequencies beside it.` : 'No hum from the power line.' }), tick(q.line ? `Take out ${num(q.line.hz, 0)} Hz and its multiples` : 'Nothing to take out', m.line, () => set({ line: !m.line }), !q.line), el('p', { textContent: `${bad ? n(bad, 'electrode') : 'No electrode'} look${bad === 1 || !bad ? 's' : ''} bad. Tick the ones to rebuild from their neighbours.` }), el('ul', {}, ...all.map((e) => { const li = el('li', {}, tick(e.name, m.bad.includes(e.name), () => set({ bad: flip(m.bad, e.name) })), el('b', { textContent: e.why ? BAD[e.why][0] : '' }), ...(e.why ? [el('small', { textContent: BAD[e.why][1](e) })] : [])); li.dataset.e = e.name; return li; })), el('p', { className: 'side-note', textContent: 'A rebuilt electrode is a guess made from the ones round it. In made-up recordings it was off by about 60% of the real signal, so don’t count it as separate evidence.' }));
  }
  function parts(q) {
    const m = plan(my), nc = names().length, order = [...q.parts.keys()].sort((a, b) => q.parts[b].suggest - q.parts[a].suggest || !!q.parts[b].kind - !!q.parts[a].kind || a - b), hit = q.parts.filter((p) => p.suggest).length;
    list.replaceChildren(el('p', { textContent: `The signal was split into ${q.parts.length} parts that vary separately. ${hit ? `${n(hit, 'part')} look${hit === 1 ? 's' : ''} like something other than brain.` : 'None of them clearly looks like something other than brain.'} Tick the ones to remove.` }), el('div', { className: 'parts' }, ...order.map((i) => { const p = q.parts[i], box = el('div', { className: `part${m.drop.includes(i) ? ' off' : ''}${p.kind ? '' : ' plainp'}` }, copyOf(head(`${my.recs.eeg.data.v},${looksKey(my)},${i}`, q.maps.subarray(i * nc, (i + 1) * nc))), el('div', {}, tick(`${kindOf(p)}`, m.drop.includes(i), () => set({ drop: flip(m.drop, i) })), el('small', { textContent: `${reason(p)} ${Math.max(1, Math.round(p.share * 100))}% of the signal.` }))); box.dataset.part = i; return box; })), el('p', { className: 'side-note', textContent: 'Colors show how strongly each electrode picks a part up: orange and blue have opposite signs. Any brain signal mixed into a part goes with it.' }));
  }
  function after() {
    const q = effect(my), W = c.clientWidth, H = c.clientHeight, d = (devicePixelRatio || 1) * card.sharp; if (!W || !H) return; c.width = Math.round(W * d); c.height = Math.round(H * d); const g = c.getContext('2d'); g.setTransform(d, 0, 0, d, 0, 0); if (!q?.before) return text(g, 'Working…', W / 2, H / 2, { align: 'center' });
    const [nc, ns] = q.before.shape, at = (k) => names().indexOf(k), want = [my.elec, at('Fp1'), ...plan(my).bad.slice(0, 1).map(at), at('F8'), at('O1'), at('Cz')], rows = [...new Set(want.filter((i) => i >= 0 && i < nc))].slice(0, Math.max(2, Math.min(6, Math.floor((H - 40) / 58)))), b = { l: 44, r: W - 12, t: 8, b: H - 32 }, rowH = (b.b - b.t) / rows.length, dur = ns / q.fs, X = (k) => b.l + k / ns * (b.r - b.l), rms = (i) => { let s = 0; for (let k = 0; k < ns; k++) s += q.after[i * ns + k] ** 2; return Math.sqrt(s / ns); };
    axes(g, b, timeTicks(q.start, q.start + dur - 0.4, 6), [], clock, null, '', (t) => b.l + (t - q.start) / dur * (b.r - b.l), null);
    rows.forEach((i, r) => { const y = b.t + (r + 0.5) * rowH, on = i === my.elec, scale = 9 * (rms(i) || 10), pts = (v) => { const out = []; for (let k = 0; k < ns; k += Math.max(1, Math.floor(ns / W / 2))) out.push([X(k), y - Math.max(-0.47, Math.min(0.47, v[i * ns + k] / scale)) * rowH]); return out; }; text(g, names()[i], b.l - 6, y, { align: 'right', color: on ? ink.ink : ink.t2 }); line(g, pts(q.before), ink.axis, 1); line(g, pts(q.after), ink.eeg, on ? 1.75 : 1.2); });
  }
  const size = new ResizeObserver(() => my.tab === 'after' && !wrap.hidden && after()); size.observe(wrap);
  function lost(q) {
    if (!q?.lost) return ''; const nb = q.bands.length, nc = names().length, avg = (k) => usual(q, k, plan(my).bad), pc = (v) => (v < -0.005 ? `${Math.round(-v * 100)}% more` : `${Math.round(v * 100)}%`);
    return `<table><thead><tr><th scope="col">Taken out</th>${q.bands.map((t) => `<th scope="col">${esc(t)}</th>`).join('')}</tr></thead><tbody><tr><th scope="row">Typical electrode</th>${[...Array(nb).keys()].map((k) => `<td>${pc(avg(k))}</td>`).join('')}</tr><tr><th scope="row">${esc(names()[my.elec] || '')}</th>${[...Array(nb).keys()].map((k) => `<td>${pc(q.lost[k * nc + my.elec])}</td>`).join('')}</tr></tbody></table>`;
  }
  let drew = '';
  return {
    full() {
      const q = looks(my); if (q?.failed) { wrap.hidden = acts.hidden = seg.hidden = true; return void list.replaceChildren(el('p', { textContent: q.failed })); } const tab = my.tab, m = plan(my); [...seg.children].forEach((b) => b.setAttribute('aria-pressed', b.dataset.k === tab)); if (waiting && q) { waiting = false; use.click(); return; }
      list.hidden = tab === 'after'; wrap.hidden = tab !== 'after'; none.disabled = !my.own.mend; use.disabled = !q; foot.innerHTML = tab === 'after' ? `<span class="nets"><span><i class="key" style="background:var(--plot-axis)"></i>before</span><span><i class="key" style="background:var(--eeg)"></i>after</span><span>Each row has its own scale</span></span>${lost(effect(my))}` : '';
      if (tab === 'after') return after(); const key = [looksKey(my), JSON.stringify(m), tab, !!q, theme.id, my.recs.eeg.data.v].join(); if (!q) { drew = ''; return void list.replaceChildren(el('p', { textContent: 'Checking every electrode and splitting the signal into parts. This takes a few seconds.' })); }
      if (key === drew) return; const top = list.scrollTop, had = list.contains(document.activeElement) ? [...list.querySelectorAll('input')].indexOf(document.activeElement) : -1; drew = key; (tab === 'parts' ? parts : electrodes)(q); list.scrollTop = top; if (had >= 0) list.querySelectorAll('input')[had]?.focus({ preventScroll: true });
    },
    draw() { if (my.tab === 'after') after(); }, png: () => { if (my.tab !== 'after') throw new Error('Open “Before and after” to save a picture of it.'); return c; }, gone: () => size.disconnect(),
  };
}
