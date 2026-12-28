// Colour scales. Diverging = blue / neutral / orange-red; amount = one hue.
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const SCALES = {
  light: {
    div: ['#0e3d7e', '#257de0', '#9dc8f7', '#eceef1', '#f9b698', '#e0561f', '#7d2209'],
    amt: ['#f1effc', '#b9abf4', '#6a4ce2', '#2b1583'],
    net: ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'], none: '#aab2bd',
    base: '#dfe3e8', back: '#c9ced6',
  },
  dark: {
    div: ['#b6d5f8', '#338ced', '#1f4f87', '#39414f', '#8a4022', '#e76624', '#fbc3a6'],
    amt: ['#232b3a', '#4a3a9c', '#8d78f0', '#ddd6ff'],
    net: ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#eb6263'], none: '#6c778a',
    base: '#4b5565', back: '#3a4352',
  },
};
export const theme = { dark: false };
let lut = {};

export function setTheme(dark) {
  theme.dark = dark;
  const s = SCALES[dark ? 'dark' : 'light'];
  const build = (stops) => {
    const c = stops.map(hex), out = new Uint8Array(256 * 3);
    for (let i = 0; i < 256; i++) {
      const p = (i / 255) * (c.length - 1), k = Math.min(Math.floor(p), c.length - 2);
      for (let j = 0; j < 3; j++) out[i * 3 + j] = Math.round(c[k][j] + (c[k + 1][j] - c[k][j]) * (p - k));
    }
    return out;
  };
  lut = { div: build(s.div), amt: build(s.amt) };
  theme.net = s.net; theme.none = s.none; theme.base = hex(s.base); theme.back = hex(s.back);
}
setTheme(false);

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
export const netCss = (i, nets) => (nets && nets[i] === 'Ungrouped' ? theme.none : theme.net[i % 8]);

export function ramp(kind) {
  return Array.from({ length: 9 }, (_, i) => css(kind, kind === 'div' ? i / 4 - 1 : i / 8)).join(',');
}
