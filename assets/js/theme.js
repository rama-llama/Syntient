// The site's look: dark or light, a ready-made theme, and any changes people made to it. Loaded in <head> before anything
// is drawn, so the page never flashes. The values themselves are in assets/css/theme.css, and changes go on top of them.
// Pages hear about a change through the "themechange" event. The Workbench's editor uses globalThis.neuroTheme.
(() => {
  const KEY = 'neurobridge.theme', LOOKS_KEY = 'neurobridge.looks', CHOICES = [['auto', 'Match my computer'], ['dark', 'Dark'], ['light', 'Light']];
  const LOOKS = { graphite: 'Graphite', amber: 'Amber', crimson: 'Crimson', ultraviolet: 'Ultraviolet', silver: 'Silver', copper: 'Copper', magenta: 'Magenta', yellow: 'Yellow' };
  // The colors people may change, one set for dark and one for light
  const COLORS = ['bg', 'dots', 'surface', 'bar', 'plot', 'rule', 'field-edge', 'ink', 'text-2', 'fail', 'neu', 'mate', 'trial', 'trial-line', 'fmri', 'eeg', 'model', 'main', 'on-main', 'plot-grid', 'plot-axis', 'spike-quiet'].map((k) => `--${k}`);
  const between = (a, b) => (v) => typeof v === 'number' && v >= a && v <= b;
  // Everything else: what's allowed, with the usual value first
  const SETTINGS = { text: ['normal', 'small', 'large'], space: ['roomy', 'compact'], pattern: ['dots', 'lines', 'plain'], cable: ['shadow', 'solid', 'dashed'], words: ['plex', 'system', 'serif'], numbers: ['plex', 'system'], both: ['orange', 'yellow', 'violet'], one: ['violet', 'orange', 'gray'], corner: [3, between(0, 12)], hang: [1, between(0, 2)], thick: [4, between(1, 6)] };
  const usual = (k) => SETTINGS[k][0], fine = (k, v) => (typeof SETTINGS[k][1] === 'function' ? SETTINGS[k][1](v) : SETTINGS[k].includes(v)), MOST = 24;
  const root = document.documentElement, dark = matchMedia('(prefers-color-scheme: dark)');
  const words = (t, n) => String(t).replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, ' ').trim().slice(0, n);

  // A theme from storage or a file is never trusted: only known names with sensible values are kept. left: how many weren't.
  function clean(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null; let left = 0;
    const out = { name: words(typeof raw.name === 'string' ? raw.name : '', 40) || 'My theme', from: Object.hasOwn(LOOKS, raw.from) ? raw.from : 'graphite', dark: {}, light: {}, set: {} };
    for (const mode of ['dark', 'light']) for (const [k, v] of Object.entries(raw[mode] && typeof raw[mode] === 'object' ? raw[mode] : {})) { if (COLORS.includes(k) && typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v)) out[mode][k] = v.toLowerCase(); else left++; }
    for (const [k, v] of Object.entries(raw.set && typeof raw.set === 'object' ? raw.set : {})) { if (Object.hasOwn(SETTINGS, k) && fine(k, v)) { if (v !== usual(k)) out.set[k] = v; } else left++; }
    return { theme: out, left };
  }
  const get = (k) => { try { return localStorage.getItem(k); } catch { return null; /* storage blocked */ } }, put = (k, v) => { try { localStorage.setItem(k, v); } catch { /* it still works, just isn't remembered */ } };
  const readMode = () => { const v = get(KEY); return CHOICES.some(([k]) => k === v) ? v : 'auto'; };
  // use: a ready-made theme's name, or the id of one of the person's own
  function readLooks(text = get(LOOKS_KEY)) {
    let raw; try { raw = JSON.parse(text); } catch { /* not ours */ } const mine = [];
    for (const m of Array.isArray(raw?.mine) ? raw.mine.slice(0, MOST) : []) { const c = clean(m); if (c && /^my\d{1,6}$/.test(m.id) && !mine.some((o) => o.id === m.id)) mine.push({ id: m.id, ...c.theme }); }
    return { use: Object.hasOwn(LOOKS, raw?.use) || mine.some((m) => m.id === raw?.use) ? raw.use : 'graphite', mine };
  }
  let pick = readMode(), looks = readLooks(), trying = null, wrote = '';
  const theme = () => looks.mine.find((m) => m.id === looks.use) || { id: looks.use, name: LOOKS[looks.use], from: looks.use, dark: {}, light: {}, set: {}, ready: true };
  const mode = () => (pick === 'auto' ? (dark.matches ? 'dark' : 'light') : pick);

  function apply() {
    const now = mode(), t = trying || theme(), set = (k) => t.set[k] ?? usual(k), css = { ...t[now] };
    if (set('both') !== 'orange') css['--scale-both'] = `var(--map-${set('both')})`; if (set('one') !== 'violet') css['--scale-one'] = `var(--ramp-${set('one')})`;
    if ('corner' in t.set) css['--corner'] = `${t.set.corner}px`; if ('hang' in t.set) css['--hang'] = String(t.set.hang); if ('thick' in t.set) css['--cable'] = `${t.set.thick}px`;
    document.querySelectorAll('.theme-menu input[name=theme]').forEach((i) => { i.checked = i.value === pick; });
    const all = JSON.stringify([now, t.from, css, ['text', 'space', 'pattern', 'cable', 'words', 'numbers'].map(set)]); if (all === wrote) return; wrote = all;
    root.dataset.theme = now; root.dataset.look = t.from; for (const k of ['text', 'space', 'pattern', 'cable', 'words', 'numbers']) root.dataset[k] = set(k);
    for (const k of [...COLORS, '--scale-both', '--scale-one', '--corner', '--hang', '--cable']) if (k in css) root.style.setProperty(k, css[k]); else root.style.removeProperty(k);
    dispatchEvent(new CustomEvent('themechange'));
  }
  const save = () => { put(LOOKS_KEY, JSON.stringify(looks)); trying = null; apply(); };
  const newId = () => `my${1 + Math.max(0, ...looks.mine.map((m) => +m.id.slice(2)))}`, newName = (t) => { let n = t, k = 2; while (looks.mine.some((m) => m.name === n)) n = `${t} ${k++}`; return n; };
  // The current theme with a change made to it. patch: { '--neu': '#...', text: 'large', name: '...' }, where null means back to the usual.
  function changed(patch) {
    const t = structuredClone(theme()); for (const [k, v] of Object.entries(patch)) { if (k === 'name') { t.name = words(v, 40) || t.name; continue; } const box = COLORS.includes(k) ? t[mode()] : t.set; if (v === null || v === undefined || (box === t.set && v === usual(k))) delete box[k]; else box[k] = v; }
    const c = clean(t).theme; return { ...c, id: t.id, ready: t.ready };
  }
  globalThis.neuroTheme = {
    LOOKS, COLORS, SETTINGS, MOST, clean, usual,
    get mode() { return mode(); }, get pick() { return pick; }, get theme() { return theme(); },
    // What's on screen now: the theme, with whatever is still being tried
    get shown() { return trying || theme(); }, get mine() { return looks.mine; }, get use() { return looks.use; },
    setMode(v) { if (!CHOICES.some(([k]) => k === v)) return; pick = v; put(KEY, v); apply(); },
    choose(id) { if (!Object.hasOwn(LOOKS, id) && !looks.mine.some((m) => m.id === id)) return; looks = { ...looks, use: id }; save(); },
    // Shown but not kept, while a color or slider is still being moved
    preview(patch) { trying = changed(patch); apply(); },
    // Changing a ready-made theme starts one of the person's own, so the original is always there to go back to
    change(patch) { const { ready, ...t } = changed(patch); if (ready) { if (looks.mine.length >= MOST) { trying = null; apply(); return false; } const n = { ...t, id: newId(), name: patch.name ? t.name : newName('My theme') }; looks = { use: n.id, mine: [...looks.mine, n] }; } else looks = { ...looks, mine: looks.mine.map((m) => (m.id === t.id ? t : m)) }; save(); return true; },
    add(raw) { const c = clean(raw); if (!c || looks.mine.length >= MOST) return null; const n = { id: newId(), ...c.theme, name: newName(c.theme.name) }; looks = { use: n.id, mine: [...looks.mine, n] }; save(); return { name: n.name, left: c.left }; },
    reset() { const t = theme(); if (t.ready) return; looks = { ...looks, mine: looks.mine.map((m) => (m.id === t.id ? { ...m, dark: {}, light: {}, set: {} } : m)) }; save(); },
    remove() { const t = theme(); if (t.ready) return; looks = { use: t.from, mine: looks.mine.filter((m) => m.id !== t.id) }; save(); },
    // For undo
    get state() { return JSON.stringify(looks); }, set state(v) { looks = readLooks(v); save(); },
    // A theme as a file: colors and settings only, nothing about the person or their recordings
    file() { const { name, from, dark: d, light: l, set } = theme(); return JSON.stringify({ neurobridge: 'theme', version: 1, name, from, dark: d, light: l, set }, null, 2); },
  };
  apply();
  dark.addEventListener('change', apply);
  addEventListener('storage', (e) => { if (e.key === KEY || e.key === LOOKS_KEY || e.key === null) { pick = readMode(); looks = readLooks(); apply(); } });   // changed in another tab

  // What's in a Theme menu: dark, light or the same as the computer. The Workbench adds the themes themselves (wb/theme-panel.js).
  function fill(menu) {
    const had = menu.querySelector('.menu-body'); if (had) return had;
    const box = Object.assign(document.createElement('div'), { className: 'menu-body' }), set = Object.assign(document.createElement('fieldset'), { className: 'modes' });
    set.append(Object.assign(document.createElement('legend'), { className: 'visually-hidden', textContent: 'Theme' }));
    for (const [value, name] of CHOICES) {
      const label = Object.assign(document.createElement('label'), { className: 'tick' }), input = Object.assign(document.createElement('input'), { type: 'radio', name: 'theme', value, checked: value === pick });
      input.addEventListener('change', () => globalThis.neuroTheme.setMode(value));
      label.append(input, ` ${name}`); set.append(label);
    }
    box.append(set); menu.append(box);
    document.addEventListener('click', (e) => { if (!menu.contains(e.target)) menu.open = false; });
    menu.addEventListener('keydown', (e) => { if (e.key === 'Escape' && menu.open) { e.stopPropagation(); menu.open = false; menu.querySelector('summary').focus(); } });
    return box;
  }
  globalThis.neuroTheme.fill = fill;
  document.addEventListener('DOMContentLoaded', () => document.querySelectorAll('.theme-menu').forEach(fill));
})();
