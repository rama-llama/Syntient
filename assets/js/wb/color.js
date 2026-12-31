// Turns the theme's color values (assets/css/theme.css) into scales the drawings can use.
export const hex = (h) => { const s = h.trim(), f = s.length === 4 ? s.replace(/[^#]/g, '$&$&') : s; return [1, 3, 5].map((i) => parseInt(f.slice(i, i + 2), 16)); };
let count = 0, using = '';
export const theme = { id: 0, net: [], none: '', back: [0, 0, 0], mark: [255, 255, 255], condition: [0.7, 0.14] };
let lut = {}, sets = {};
// The other color maps a module can use, by name, and which of theme.css's values each one is
const MORE = { div: { yellow: '--map-yellow', violet: '--map-violet' }, amt: { orange: '--ramp-orange', gray: '--ramp-gray' } };

// 256 steps through a list of colors
export function scale(stops) {
  const c = stops.map(hex), out = new Uint8Array(256 * 3);
  for (let i = 0; i < 256; i++) {
    const p = (i / 255) * (c.length - 1), k = Math.min(Math.floor(p), c.length - 2);
    for (let j = 0; j < 3; j++) out[i * 3 + j] = Math.round(c[k][j] + (c[k + 1][j] - c[k][j]) * (p - k));
  }
  return out;
}

// Reads the theme again. get(name) gives the text of a value, for example get('--neu').
// theme.id changes each time, so pictures kept from before are drawn again.
export function readTheme(get) {
  const list = (n) => get(n).trim().split(/\s+/);
  lut = { div: scale(list('--scale-both')), amt: scale(list('--scale-one')) }; sets = {};
  for (const kind of ['div', 'amt']) { sets[kind] = {}; for (const [n, k] of Object.entries(MORE[kind])) sets[kind][n] = scale(list(k)); }
  sets.div.orange = scale(list('--usual-both')); sets.amt.violet = scale(list('--usual-one'));
  Object.assign(theme, { id: ++count, net: list('--groups'), none: list('--group-none')[0], back: hex(get('--brain')), mark: hex(get('--brain-mark')), condition: list('--condition').map(Number) });
}

// Uses other color maps while fn runs. theme.id changes with them, so a picture kept from one map isn't used for another.
export function withMaps(div, amt, fn) {
  const key = `${div || ''}/${amt || ''}`; if (key === '/' || key === using) return fn(); const was = lut, id = theme.id, before = using; using = key; lut = { div: sets.div[div] || lut.div, amt: sets.amt[amt] || lut.amt }; theme.id = `${id}${key}`;
  try { return fn(); } finally { lut = was; theme.id = id; using = before; }
}

// kind 'div': v in -1..1; kind 'amt': v in 0..1
export function rgb(kind, v) {
  if (!Number.isFinite(v)) return hex(theme.none);
  const u = kind === 'div' ? (v + 1) / 2 : v;
  const i = Math.max(0, Math.min(255, Math.round(u * 255))) * 3;
  const t = lut[kind];
  return [t[i], t[i + 1], t[i + 2]];
}
export const css = (kind, v) => `rgb(${rgb(kind, v).join()})`;
export const netRgb = (i, nets) => hex(netCss(i, nets));
export const netCss = (i, nets) => (nets && nets[i] === 'Ungrouped' ? theme.none : theme.net[i % theme.net.length]);

export function ramp(kind) {
  return Array.from({ length: 9 }, (_, i) => css(kind, kind === 'div' ? i / 4 - 1 : i / 8)).join(',');
}
