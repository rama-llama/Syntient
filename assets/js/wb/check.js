// Is a color easy to read, and easy to tell apart from the others? Used by the theme editor and by the tests, so both follow the same rules.
import { hex } from './color.js?v=12';

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], clip = (v) => Math.min(1, Math.max(0, v));
export const linear = (h) => hex(h).map((v) => v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
const write = (rgb) => `#${rgb.map((v) => { const c = clip(v), q = c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055; return Math.round(q * 255).toString(16).padStart(2, '0'); }).join('')}`;
export const luminance = (h) => dot([0.2126, 0.7152, 0.0722], linear(h));
// Contrast as WCAG measures it: 4.5 for words, 3 for lines and edges
export const contrast = (a, b) => { const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
// What people see with usual sight, and with the two kinds of red-green color blindness (Machado 2009)
const EYES = { most: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], protan: [[.152286, 1.052583, -.204868], [.114503, .786281, .099216], [-.003882, -.048116, 1.051998]], deutan: [[.367322, .860646, -.227968], [.280085, .672501, .047413], [-.01182, .04294, .968881]] };
export const seen = (h, eye) => write(EYES[eye].map((r) => dot(r, linear(h))));
// OKLab: lightness, green to red, blue to yellow. Equal steps look about equally different.
export function lab(h, eye = 'most') { const c = EYES[eye].map((r) => clip(dot(r, linear(h)))), q = [[.4122214708, .5363325363, .0514459929], [.2119034982, .6806995451, .1073969566], [.0883024619, .2817188376, .6299787005]].map((r) => Math.cbrt(dot(r, c))); return [[.2104542553, .793617785, -.0040720468], [1.9779984951, -2.428592205, .4505937099], [.0259040371, .7827717662, -.808675766]].map((r) => dot(r, q)); }
const back = ([L, a, b]) => { const l = (L + .3963377774 * a + .2158037573 * b) ** 3, m = (L - .1055613458 * a - .0638541728 * b) ** 3, s = (L - .0894841775 * a - 1.291485548 * b) ** 3; return [4.0767416621 * l - 3.3077115913 * m + .2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - .3413193965 * s, -.0041960863 * l - .7034186147 * m + 1.707614701 * s]; };
const gap = (a, b, eye) => 100 * Math.hypot(...lab(a, eye).map((v, i) => v - lab(b, eye)[i]));
// How different two colors look to whoever finds it hardest
export const apart = (a, b) => Math.min(...Object.keys(EYES).map((e) => gap(a, b, e)));
export const WORDS = 4.5, LINES = 3, APART = 9;

// The closest color to this one that passes, or null. A fixed grid of colors, so it's quick and always gives the same answer.
export function nearest(want, ok) {
  if (ok(want)) return want; const o = lab(want); let best = null, d = 1e9;
  for (let L = 0.1; L <= 0.99; L += 0.02) for (let a = -0.2; a <= 0.2; a += 0.02) for (let b = -0.2; b <= 0.2; b += 0.02) {
    const k = Math.hypot(L - o[0], a - o[1], b - o[2]); if (k >= d) continue; const c = back([L, a, b]); if (c.some((v) => v < 0 || v > 1)) continue; const h = write(c); if (ok(h)) { best = h; d = k; }
  }
  return best;
}
// The same color, lighter (up to 1) or darker, and two colors mixed
export const lighter = (h, by) => { const [L, a, b] = lab(h); return write(back([clip(L + by), a, b])); };
export const mix = (a, b, k) => { const p = lab(a), q = lab(b); return write(back(p.map((v, i) => v * (1 - k) + q[i] * k))); };

// ------------------------------------------------------------ a whole theme
export const DATA = [['--neu', 'Neurons'], ['--mate', 'Second neuron'], ['--trial-line', 'Trials'], ['--fmri', 'fMRI'], ['--eeg', 'EEG'], ['--model', 'Model']];
const TEXT = [['--ink', 'Text'], ['--text-2', 'Quiet text']], BEHIND = [['--surface', 'modules'], ['--bar', 'title bars'], ['--plot', 'charts'], ['--bg', 'the background']], name = Object.fromEntries([...DATA, ...TEXT]);
// Colors that follow another one, so changing a module's color doesn't leave its title bar behind. now: the colors before, by name.
export function follow(key, value, now) {
  const out = {};
  if (key === '--main') out['--on-main'] = [now['--plot'], now['--ink']].sort((a, b) => contrast(b, value) - contrast(a, value))[0];
  if (key === '--bg') out['--dots'] = lighter(value, lab(now['--dots'])[0] - lab(now['--bg'])[0]);
  if (key === '--surface') for (const k of ['--bar', '--rule']) out[k] = lighter(value, lab(now[k])[0] - lab(now[key])[0]);
  if (key === '--neu') out['--spike-quiet'] = nearest(mix(value, now['--plot'], 0.35), (h) => contrast(h, now['--plot']) >= LINES);
  if (key === '--trial-line') out['--trial'] = nearest(value, (h) => contrast(h, now['--plot']) >= WORDS);
  return Object.fromEntries(Object.entries(out).filter(([, v]) => v));
}
// Everything wrong with a set of colors, worst first: { id, title, say, fix: { name: color } or null, pair }
// mine: the names the person has changed, so the fix changes one of those where it can.
export function problems(t, mine = []) {
  const out = [], own = (k) => mine.includes(k);
  for (const [k, n] of TEXT) {
    const bad = BEHIND.filter(([b]) => contrast(t[k], t[b]) < WORDS); if (!bad.length) continue; const [b] = bad[0];
    let fix = nearest(t[k], (h) => BEHIND.every(([q]) => contrast(h, t[q]) >= WORDS)); fix = fix && { [k]: fix };
    if (!own(k) || !fix) { const h = nearest(t[b], (q) => TEXT.every(([w]) => contrast(t[w], q) >= WORDS)); if (h && (own(b) || !fix)) fix = { [b]: h }; }
    out.push({ id: `${k}|${b}|${t[k]}|${t[b]}`, title: `${n} is hard to read`, say: `On ${bad.map(([, w]) => w).join(' and ')}, it stands out ${contrast(t[k], t[b]).toFixed(1)} times. Words need ${WORDS}.`, fix, on: t[b], score: contrast(t[k], t[b]) / WORDS });
  }
  if (contrast(t['--on-main'], t['--main']) < WORDS) { const h = nearest(t['--main'], (q) => contrast(q, t['--on-main']) >= WORDS); out.push({ id: `main|${t['--main']}|${t['--on-main']}`, title: 'The main button is hard to read', say: 'Its words blend into its color.', fix: h && { '--main': h }, on: t['--main'], score: contrast(t['--on-main'], t['--main']) / WORDS }); }
  const good = (k) => (h) => contrast(h, t['--plot']) >= LINES && DATA.every(([o]) => o === k || apart(h, t[o]) >= APART);
  for (const [k, n] of DATA) if (contrast(t[k], t['--plot']) < LINES) { const h = nearest(t[k], good(k)); out.push({ id: `${k}|plot|${t[k]}|${t['--plot']}`, title: `${n} is hard to see in charts`, say: `It stands out ${contrast(t[k], t['--plot']).toFixed(1)} times from what’s behind it. Lines need ${LINES}.`, fix: h && { [k]: h }, on: t['--plot'], score: contrast(t[k], t['--plot']) / LINES }); }
  DATA.forEach(([a], i) => DATA.slice(i + 1).forEach(([b]) => {
    const d = apart(t[a], t[b]); if (d >= APART) return; const k = own(b) && !own(a) ? b : a, h = nearest(t[k], good(k)), most = gap(t[a], t[b], 'most') < APART;
    out.push({ id: `${a}|${b}|${t[a]}|${t[b]}`, title: 'Two data colors look alike', say: `${most ? '' : 'To people with red-green color blindness, '}<b>${name[a]}</b> and <b>${name[b]}</b> are hard to tell apart.`, fix: h && { [k]: h }, pair: [a, b], eye: gap(t[a], t[b], 'deutan') <= gap(t[a], t[b], 'protan') ? 'deutan' : 'protan', most, score: d / APART });
  }));
  return out.sort((a, b) => a.score - b.score);
}
