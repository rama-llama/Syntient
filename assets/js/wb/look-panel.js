// The panel for how one module looks: its title, colors, lines, axis and a note. styles.js says what each view can change.
import { el, menu } from './menus.js?v=23';
import { APART, DATA, LINES, apart, contrast, nearest } from './check.js?v=23';
import { LOOK, MAPS, cleanStyle, mapKind, shared } from './styles.js?v=23';
import { closePanel, color, hint, more, number, openPanel, panelKind, range, row, section, seg, text, tick } from './panel.js?v=23';

export const INK = { neu: '--neu', mate: '--mate', quiet: '--spike-quiet', trial: '--trial-line', model: '--model', fmri: '--fmri', eeg: '--eeg' };
const css = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();

// reach(my): how strong a link gets the strongest color now.
export function lookPanel({ canvas, say, reach }) {
  let at = null;       // the module it's about
  function open(c) {
    const { id, q } = c, l = LOOK[q.id], card = () => canvas.cards.get(id), st = () => card()?.item.set.style || {};
    const join = (patch) => { const s = { ...st(), ...patch }; for (const k of Object.keys(s)) if (s[k] === null || s[k] === undefined) delete s[k]; return cleanStyle(s); };
    const set = (patch) => { const k = card(); if (!k) return; k.trying = null; canvas.choose(id, { style: join(patch) }); };
    let queued = false; const try_ = (patch) => { const k = card(); if (!k) return; k.trying = join(patch) || {}; if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; if (card()?.trying) card().v.full(); }); };
    const plain = (key) => ({ isSet: () => key in st(), reset: () => set({ [key]: null }) }), inks = (patch) => { const c2 = { ...st().colors, ...patch }; for (const k of Object.keys(c2)) if (!c2[k]) delete c2[k]; return { colors: Object.keys(c2).length ? c2 : null }; };
    const rows = [row('Title', text('Title', { most: 60, hint: c.plain }, () => st().title || '', (v) => set({ title: v || null })), { ...plain('title'), words: 'name' })];
    for (const [k, n] of l.colors || []) rows.push(row(`${n} color`, color(`${n} color`, () => st().colors?.[k] || css(INK[k]), (v) => set(inks({ [k]: v })), (v) => try_(inks({ [k]: v }))), { isSet: () => !!st().colors?.[k], reset: () => set(inks({ [k]: null })), words: 'line' }));
    if (l.colors) rows.push(warning(st, l, (k, h) => set(inks({ [k]: h }))));
    if (l.line) rows.push(row('Line thickness', range('Line thickness', { min: 1, max: 6, step: 0.2, say: (v) => `${+v.toFixed(1)} px` }, () => st().width ?? 2.2, (v) => set({ width: v }), (v) => try_({ width: v })), { ...plain('width'), words: 'width bold' }));
    if (l.grid) rows.push(row('Gridlines', tick('Gridlines', () => st().grid !== false, (v) => set({ grid: v ? null : false })), plain('grid')));
    if (l.legend) rows.push(row('Legend', tick('Legend', () => st().legend !== false, (v) => set({ legend: v ? null : false })), { ...plain('legend'), words: 'key' }));
    const FORMS = { lines: 'Lines', bars: 'Bars', dots: 'Dots' }; if (l.form) rows.push(row('Chart style', seg('Chart style', l.form.map((k, i) => [i ? k : '', FORMS[k]]), () => (st().form === l.form[0] ? '' : st().form || ''), (v) => set({ form: v || null })), { ...plain('form'), words: 'bars lines dots' }));
    if (l.log) rows.push(row('Up-and-down axis', seg('Up-and-down axis', [['', 'Even'], ['y', 'Logarithmic']], () => (st().log ? 'y' : ''), (v) => set({ log: !!v || null })), { ...plain('log'), words: 'log logarithmic scale' }));
    if (l.flat) rows.push(row('Power axis', seg('Power axis', [['', 'Logarithmic'], ['y', 'Even']], () => (st().flat ? 'y' : ''), (v) => set({ flat: !!v || null })), { ...plain('flat'), words: 'log linear scale' }));
    if (l.logx) rows.push(row('Frequency axis', seg('Frequency axis', [['', 'Even'], ['y', 'Logarithmic']], () => (st().logx ? 'y' : ''), (v) => set({ logx: !!v || null })), { ...plain('logx'), words: 'log logarithmic scale hz' }));
    const end = (key, label) => row(label, number(label, { hint: 'auto' }, () => st()[key], (v, i) => { const lo = key === 'low' ? v : st().low, hi = key === 'top' ? v : st().top; if ((v !== null && !(v > 0)) || (lo && hi && lo >= hi)) { say(v !== null && !(v > 0) ? 'That has to be above zero.' : 'The highest value must be above the lowest.'); i.value = st()[key] ?? ''; return; } set({ [key]: v }); }), { ...plain(key), words: 'axis range scale limit' });
    if (l.top) rows.push(end('top', 'Highest value'));
    const parts = [section('', ...rows)];
    if (l.map) parts.push(section('Color map', maps(q.id, c, st, set), hint(`Only maps that stay readable to colorblind people${mapKind(q.id, c.my) === 'div' ? ', and that have a clear middle at zero' : ''}.`)));
    if (l.reach) parts.push(section('', row('Colors reach', range('Colors reach', { min: 0.1, max: 1, step: 0.05, say: (v) => `±${+v.toFixed(2)}` }, () => st().reach ?? reach(card()?.my || c.my), (v) => set({ reach: +v.toFixed(2) }), (v) => try_({ reach: +v.toFixed(2) })), { ...plain('reach'), words: 'range scale limit' }), hint('Links beyond this all get the strongest color. The module says so.')));
    parts.push(section('Note', row('Note', text('Note', { long: true, most: 280, hint: 'Something to remember about this view' }, () => st().note || '', (v) => set({ note: v || null })), { ...plain('note'), wide: true, words: 'comment text' }), hint('Shows under the view, and in saved pictures.')));
    const rest = [];
    if (l.xl) rest.push(['label', row('Words under the axis', text('Words under the axis', { most: 60, hint: 'as usual' }, () => st().xl || '', (v) => set({ xl: v || null })), { ...plain('xl'), words: 'label x' })]);
    if (l.unit) rest.push(['units', row('Rates in', seg('Rates in', [['', 'spikes/s'], ['hz', 'Hz']], () => st().unit || '', (v) => set({ unit: v || null })), { ...plain('unit'), words: 'units hertz' })]);
    if (l.low) rest.push(['lowest value', end('low', 'Lowest value')]);
    if (l.nets) rest.push(['network names', row('Network names', tick('Network names', () => !!st().nets, (v) => set({ nets: v || null })), { ...plain('nets'), words: 'labels' })]);
    if (l.smooth) rest.push(['squares or blur', row('Squares', seg('Squares', [['', 'Sharp'], ['y', 'Blurred']], () => (st().smooth ? 'y' : ''), (v) => set({ smooth: !!v || null })), { ...plain('smooth'), words: 'smooth blur style' })]);
    if (rest.length) parts.push(more(rest.map(([t]) => t).join(', '), section('', ...rest.map(([, r]) => r))));
    parts.push(section('How sure?', row('Show', seg('How sure? shows', [['', 'Full line'], ['mark', 'Mark only']], () => st().sure || '', (v) => set({ sure: v || null })), { ...plain('sure'), words: 'how sure' }), hint('It can shrink, but not be hidden. Saved pictures always have the full line.')));
    const sync = { sync: () => { const k = card(); if (!k) return closePanel(false); for (const o of canvas.cards.values()) o.sec.classList.toggle('styling', o === k); } };
    const copy = el('button', { type: 'button', className: 'btn', textContent: 'Copy look to…', onclick: () => menu({ at: copy, title: 'Copy look to', items: targets }) }); copy.setAttribute('aria-haspopup', 'dialog');
    function targets() {
      const mine = shared(st(), q.id); if (!mine) return [{ note: 'Nothing to copy yet. A title and a note stay with their module.' }];
      const list = [...canvas.cards.values()].filter((o) => o.id !== id).map((o) => [o, shared(st(), o.q.id)]).filter(([, s]) => s), same = list.filter(([o]) => o.q.id === q.id), give = (to) => { canvas.restyle(to.map(([o, s]) => [o.id, cleanStyle({ ...o.item.set.style, ...s })])); say(`${to.length === 1 ? to[0][0].name : `${to.length} modules`} changed`, 'Undo', canvas.undo); };
      if (!list.length) return [{ note: 'No other module here can use these.' }];
      return [...(same.length > 1 ? [{ t: `All ${same.length} other “${q.title}” modules`, do: () => give(same) }] : []), ...(list.length > 1 ? [{ t: `All ${list.length} that can use it`, do: () => give(list) }, '-'] : []), ...list.map((x) => ({ t: x[0].name, do: () => give([x]) }))];
    }
    openPanel({ kind: 'look', from: c.sec.querySelector('.m'), title: () => c.plain, sub: () => 'How this module looks', parts: [...parts, sync].map((p) => (p === sync ? Object.assign(el('span', { hidden: true }), sync) : p)), gone: () => { at = null; canvas.settle(); for (const o of canvas.cards.values()) { o.sec.classList.remove('styling'); if (o.trying) { o.trying = null; o.v.full(); } } },
      foot: [el('button', { type: 'button', className: 'btn', textContent: 'Reset this module', onclick: () => { const k = card(); if (k) { k.trying = null; canvas.choose(id, { style: null }); } } }), el('span', { className: 'g' }), copy] });
    at = id; canvas.see(id);
  }
  // Is a color hard to see here, or does it look like another kind of data?
  function warning(st, l, use) {
    const w = el('div', { className: 'warns' }); w.setAttribute('role', 'status'); w.sync = () => {
      w.replaceChildren(); const plot = css('--plot'), mine = st().colors || {};
      for (const [k] of l.colors) {
        const h = mine[k]; if (!h) continue; const others = [...DATA.filter(([v]) => v !== INK[k] && !(k === 'quiet' && v === '--neu')).map(([v, n]) => [css(v), n]), ...l.colors.filter(([o]) => o !== k && mine[o]).map(([o, n]) => [mine[o], n.toLowerCase()])], ok = (x) => contrast(x, plot) >= LINES && others.every(([o]) => apart(x, o) >= APART); if (ok(h)) continue;
        const like = others.find(([o]) => apart(h, o) < APART), fix = nearest(h, ok); w.append(el('div', { className: 'warn' }, el('p', { textContent: contrast(h, plot) < LINES ? `${h} is hard to see on this background.` : `${h} is easy to mistake for ${like[1]}.` }), ...(fix ? [el('div', { className: 'btns' }, el('button', { type: 'button', className: 'btn', textContent: `Use ${fix}`, onclick: () => use(k, fix) }))] : [])));
      }
    }; return w;
  }
  function maps(view, c, st, set) {
    const box = el('div', { className: 'maps r wide', role: 'radiogroup', ariaLabel: 'Color map' }); box.dataset.words = 'color map colour scale'; let was = '';
    box.sync = () => {
      const kind = mapKind(view, canvas.cards.get(c.id)?.my || c.my), list = [['', 'Same as the theme', kind === 'div' ? '--scale-both' : '--scale-one'], ...MAPS[kind]], key = [kind, ...list.map(([, , v]) => css(v))].join(); if (key !== was) { was = key; box.replaceChildren(...list.map(([v, t, from]) => { const i = el('input', { type: 'radio', name: 'map', value: v, onchange: () => set({ [kind]: v || null }) }), bar = el('i'); bar.style.background = `linear-gradient(90deg, ${css(from).split(/\s+/).join()})`; return el('label', {}, i, el('span', { textContent: t }), bar); })); }
      for (const i of box.querySelectorAll('input')) i.checked = i.value === (st()[kind] || '');
    }; return box;
  }
  return { open, get at() { return panelKind() === 'look' ? at : null; } };
}
