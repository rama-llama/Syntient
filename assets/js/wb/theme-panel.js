// The Theme menu's tiles, and the editor for every color, size and style. What's kept, and how it's checked, is in theme.js.
import { el } from './menus.js?v=25';
import { DATA, follow, problems, seen } from './check.js?v=25';
import { MAPS } from './styles.js?v=25';
import { closePanel, color, hint, more, openPanel, panelKind, pick, range, row, section, seg, syncPanel, text } from './panel.js?v=25';

const T = globalThis.neuroTheme, css = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim(), now = () => Object.fromEntries(T.COLORS.map((k) => [k, css(k)]));
const MODES = { dark: 'dark', light: 'light' };
// did(undo, redo, name): makes a change something undo can take back. say: the message at the bottom.
// before(): closes whatever is open. room(), back(): the canvas makes room for the panel, and goes back to where it was.
export function themes({ menu, did, say, before, room, back }) {
  const fresh = () => { list(); if (panelKind() === 'theme') syncPanel(); };
  const step = (name, fn) => { const was = T.state, ok = fn(), is = T.state; if (was !== is) did(() => { T.state = was; fresh(); }, () => { T.state = is; fresh(); }, name); fresh(); return ok; };
  const change = (patch, name) => { if (step(name || Object.keys(patch).join(), () => T.change(patch)) === false) say(`That’s ${T.MOST} themes of your own, the most it keeps. Delete one first.`); };

  // ---------------------------------------------------------------- tiles
  const box = T.fill(menu), tiles = el('div', { className: 'tiles', role: 'group', ariaLabel: 'Theme' }), edit = el('button', { type: 'button', className: 'btn edit', textContent: 'Edit this theme…', onclick: () => { menu.open = false; before(); editor(menu.querySelector('summary')); } });
  box.prepend(tiles); box.append(edit);
  // Tiles are changed in place. A new button would lose the focus, and the menu would take the click for one outside it and close.
  function tile(id) {
    const p = el('span', { className: 'mini', innerHTML: '<i><i></i><svg viewBox="0 0 38 17" preserveAspectRatio="none"><path d="M2 14c5 0 5-10 9-10s5 7 9 7 6-8 10-8 4 6 6 6"/></svg></i><b></b>' }), n = el('span'), b = el('button', { type: 'button', onclick: () => step('pick', () => T.choose(id)) }, p, n); b.dataset.id = id;
    b.show = (name, t) => { n.textContent = b.title = name; p.dataset.look = t ? t.from : id; p.dataset.theme = T.mode; p.removeAttribute('style'); for (const [k, v] of Object.entries(t?.[T.mode] || {})) p.style.setProperty(k, v); b.setAttribute('aria-pressed', T.use === id); }; return b;
  }
  function list() {
    const all = [...Object.entries(T.LOOKS), ...T.mine.map((m) => [m.id, m.name, m])], have = new Map([...tiles.children].map((b) => [b.dataset.id, b])); for (const [id, b] of have) if (!all.some(([k]) => k === id)) b.remove();
    for (const [id, name, t] of all) { let b = have.get(id); if (!b) tiles.append(b = tile(id)); b.show(name, t); }
  }
  list(); addEventListener('themechange', fresh);

  // --------------------------------------------------------------- warnings
  const kept = new Set();
  function warnings() {
    const w = el('div', { className: 'warns' }); w.setAttribute('role', 'status'); let was = '';
    w.sync = () => {
      const c = now(), t = T.theme, all = problems(c, Object.keys(t[T.mode])), bad = all.filter((p) => !kept.has(p.id)), key = JSON.stringify([bad.map((p) => p.id), all.length]); if (key === was) return; was = key; const p = bad[0];
      if (!p) return w.replaceChildren(el('p', { className: 'side-note', textContent: all.length ? `You kept ${all.length === 1 ? 'a color' : `${all.length} colors`} that may be hard to read or tell apart.` : '✓ Text is easy to read, and every data color looks different.' }));
      const fix = p.fix && { ...c, ...p.fix }, chip = (...h) => el('span', { className: 'chip' }, ...h.map((q) => { const i = el('i'); i.style.background = q; return i; })), pairs = el('div', { className: 'pairs' });
      if (p.pair) { const [a, b] = p.pair; pairs.append(chip(c[a], c[b]), p.most ? 'Your colors' : 'As most people see them', ...(p.most ? [] : [chip(seen(c[a], p.eye), seen(c[b], p.eye)), 'With red-green color blindness']), ...(fix ? [chip(fix[a], fix[b]), 'The closest color that works'] : [])); }
      const say_ = el('p', { innerHTML: p.say }), [k, v] = p.fix ? Object.entries(p.fix)[0] : [];
      w.replaceChildren(el('div', { className: 'warn' }, el('h3', { textContent: p.title }), say_, ...(p.pair ? [pairs] : []), el('div', { className: 'btns' }, ...(p.fix ? [el('button', { type: 'button', className: 'btn', onclick: () => { change({ ...moved(k, v), ...p.fix }, 'fix'); w.querySelector('button')?.focus(); } }, ...(p.pair ? [] : [chip(v)]), `Use ${v}`)] : []), el('button', { type: 'button', className: 'btn', textContent: 'Keep mine', onclick: () => { kept.add(p.id); w.sync(); } })), ...(bad.length > 1 ? [hint(`${bad.length - 1} more to look at after this.`)] : [])));
    }; return w;
  }

  // ---------------------------------------------------------------- editor
  // One color. Others that go with it, such as a title bar with its module, move too unless they've been set by hand.
  // How they go together is measured in the ready-made theme, so it's the same after a reload.
  const probe = el('i', { hidden: true }); document.body.append(probe);
  const ready = () => { probe.dataset.look = T.theme.from; probe.dataset.theme = T.mode; const c = getComputedStyle(probe); return Object.fromEntries(T.COLORS.map((k) => [k, c.getPropertyValue(k).trim()])); }, own = () => T.theme[T.mode];
  function moved(key, value) {
    const c = ready(), was = own(), old = was[key] ? follow(key, was[key], c) : {}, out = { [key]: value };
    for (const [k, h] of Object.entries(value === null ? old : follow(key, value, c))) if (!(k in was) || was[k] === old[k]) out[k] = value === null ? null : h; return out;
  }
  const colorRow = (key, label, words) => row(label, color(label, () => css(key), (v) => change(moved(key, v), key), (v) => T.preview(moved(key, v))), { words: `color ${words || ''}`, isSet: () => key in own(), reset: () => change(moved(key, null), key) });
  const setting = (k) => T.shown.set[k] ?? T.usual(k), opts = (k, make, label, words) => row(label, make(label, () => String(setting(k)), (v) => change({ [k]: v })), { words, isSet: () => k in T.theme.set, reset: () => change({ [k]: null }) });
  const segs = (list) => (label, get, set) => seg(label, list, get, set), picks = (list) => (label, get, set) => pick(label, list, get, set), slide = (k, label, o, words) => row(label, range(label, o, () => setting(k), (v) => change({ [k]: v }), (v) => T.preview({ [k]: v })), { words, isSet: () => k in T.theme.set, reset: () => change({ [k]: null }) });
  function editor(from) {
    const modeNote = hint(''); modeNote.sync = () => { modeNote.textContent = `Colors here are for ${MODES[T.mode]}. ${T.mode === 'dark' ? 'Light' : 'Dark'} has its own.`; };
    const reset = el('button', { type: 'button', className: 'btn', textContent: 'Reset all', onclick: () => step('reset', T.reset) }), file = el('input', { type: 'file', accept: '.json,application/json', hidden: true, onchange: () => { take(file.files[0]); file.value = ''; } });
    const name = row('Name', text('Name', { most: 40 }, () => T.theme.name, (v) => v && change({ name: v })), { words: 'rename title' }), drop = el('button', { type: 'button', className: 'btn', textContent: 'Delete this theme', onclick: () => { const n = T.theme.name; step('delete', T.remove); say(`${n} deleted. Undo brings it back.`); } }); drop.sync = () => { drop.hidden = !!T.theme.ready; };
    openPanel({
      kind: 'theme', from, gone: back, find: 'Search settings, for example “cable”', title: () => 'Theme', sub: () => { const t = T.theme; return t.ready ? `${t.name}. Changing it makes a copy of your own` : `${t.name}, made from ${T.LOOKS[t.from]}`; },
      parts: [warnings(),
        section('Look', modeNote, colorRow('--main', 'Main button', 'accent'), colorRow('--bg', 'Background', 'canvas'), colorRow('--surface', 'Modules', 'card panel'), opts('text', segs([['small', 'Small'], ['normal', 'Normal'], ['large', 'Large']]), 'Text size', 'font bigger'), opts('space', segs([['compact', 'Compact'], ['roomy', 'Roomy']]), 'Spacing', 'padding dense')),
        section('Data colors', ...DATA.map(([k, n]) => colorRow(k, n, 'data line'))),
        more('name, charts, cables, corners, fonts',
          section('Background and corners', opts('pattern', picks([['dots', 'Dots'], ['lines', 'Lines'], ['plain', 'Plain']]), 'Pattern', 'background grid dots'), slide('corner', 'Corners', { min: 0, max: 12, step: 1, say: (v) => `${v} px` }, 'round')),
          section('Cables', slide('hang', 'Hang', { min: 0, max: 2, step: 0.25, say: (v) => (v === 0 ? 'none' : v < 1 ? 'less' : v === 1 ? 'slight' : 'more') }, 'cable curve'), slide('thick', 'Thickness', { min: 1, max: 6, step: 1, say: (v) => `${v} px` }, 'cable width'), opts('cable', picks([['shadow', 'Solid with shadow'], ['solid', 'Solid'], ['dashed', 'Dashed']]), 'Style', 'cable dashed shadow')),
          section('Charts', colorRow('--plot', 'Behind charts', 'plot background'), colorRow('--plot-grid', 'Gridlines', 'chart'), colorRow('--plot-axis', 'Axis lines', 'chart'), opts('both', picks(MAPS.div.map(([v, t]) => [v, t])), 'Below and above zero', 'color map scale'), opts('one', picks(MAPS.amt.map(([v, t]) => [v, t])), 'Low to high', 'color map scale')),
          section('Text and edges', colorRow('--ink', 'Text', 'words'), colorRow('--text-2', 'Quiet text', 'words'), colorRow('--bar', 'Title bars', 'module header'), colorRow('--rule', 'Edges', 'border line'), colorRow('--field-edge', 'Boxes and buttons', 'border edge'), colorRow('--dots', 'Dots and grid', 'background')),
          section('Fonts', opts('words', picks([['plex', 'IBM Plex Sans'], ['system', 'My computer’s font'], ['serif', 'Serif']]), 'Words', 'font'), opts('numbers', picks([['plex', 'IBM Plex Mono'], ['system', 'My computer’s font']]), 'Numbers', 'font mono')),
          section('This theme', name, drop))],
      foot: [reset, el('span', { className: 'g' }), file, el('button', { type: 'button', className: 'btn', textContent: 'Import', onclick: () => file.click() }), el('button', { type: 'button', className: 'btn', textContent: 'Export', onclick: () => { const t = T.theme, a = el('a', { href: URL.createObjectURL(new Blob([T.file()], { type: 'application/json' })), download: `${t.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'theme'}.neurobridge-theme.json` }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); } })],
    }); room();
  }
  // A theme file from someone else. It's read as data, checked value by value, and never run.
  async function take(f) {
    if (!f) return; if (f.size > 1e5) return say('That file is too big to be a theme.'); let raw; try { raw = JSON.parse(await f.text()); } catch { return say('That isn’t a theme file.'); }
    if (raw?.neurobridge !== 'theme') return say('That isn’t a NeuroBridge theme file.'); const got = step('import', () => T.add(raw)); if (!got) return say(`That’s ${T.MOST} themes of your own, the most it keeps. Delete one first.`);
    say(`${got.name} added${got.left ? `. ${got.left} setting${got.left === 1 ? '' : 's'} in the file made no sense and ${got.left === 1 ? 'was' : 'were'} left out` : ''}.`); syncPanel();
  }
  return { editor, close: () => panelKind() === 'theme' && closePanel(false) };
}

