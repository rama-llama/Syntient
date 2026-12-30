import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import * as C from '../assets/js/wb/color.js';
import { program, source } from '../assets/js/lif-parts.js';

const at = (p) => new URL(`../${p}`, import.meta.url), read = (p) => fs.readFileSync(at(p), 'utf8');
const scripts = [...['', 'wb/'].flatMap((d) => fs.readdirSync(at(`assets/js/${d}`)).filter((f) => f.endsWith('.js')).map((f) => `assets/js/${d}${f}`))], pages = ['index.html', 'workbench/index.html', 'learn/lif/index.html'];

// The two themes, as { '--name': 'value' }
const sheet = read('assets/css/theme.css').replace(/\/\*.*?\*\//gs, ''), values = (block) => Object.fromEntries([...block.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
const [dark, onlyLight] = [...sheet.matchAll(/:root[^{]*\{([^}]*)\}/g)].map((m) => values(m[1])), themes = { dark, light: { ...dark, ...onlyLight } };

// Contrast as WCAG measures it, and how far apart two colors look (OKLab, times 100) to people with and without color blindness (Machado 2009)
const lin = (h) => C.hex(h).map((v) => v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const light = (h) => dot([0.2126, 0.7152, 0.0722], lin(h)), contrast = (a, b) => { const [x, y] = [light(a), light(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const EYES = { most: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], protan: [[.152286, 1.052583, -.204868], [.114503, .786281, .099216], [-.003882, -.048116, 1.051998]], deutan: [[.367322, .860646, -.227968], [.280085, .672501, .047413], [-.01182, .04294, .968881]] };
const lab = (h, eye) => { const c = EYES[eye].map((r) => Math.min(1, Math.max(0, dot(r, lin(h))))), [l, m, s] = [[.4122214708, .5363325363, .0514459929], [.2119034982, .6806995451, .1073969566], [.0883024619, .2817188376, .6299787005]].map((r) => Math.cbrt(dot(r, c))); return [[.2104542553, .793617785, -.0040720468], [1.9779984951, -2.428592205, .4505937099], [.0259040371, .7827717662, -.808675766]].map((r) => dot(r, [l, m, s])); };
const apart = (a, b) => Math.min(...Object.keys(EYES).map((e) => 100 * Math.hypot(...lab(a, e).map((v, i) => v - lab(b, e)[i]))));

test('theme: every color has a dark and a light value', () => {
  const shared = ['--sans', '--mono', '--plot-font', '--corner', '--dot-grid', '--on-scan', '--shadow', '--cable-shadow', '--veil'];
  assert.deepEqual(Object.keys(dark).filter((k) => !(k in onlyLight) && !shared.includes(k)), []); assert.deepEqual(Object.keys(onlyLight).filter((k) => !(k in dark)), []);
});
test('theme: colors are set in theme.css and nowhere else', () => {
  const found = [...scripts, ...pages, 'assets/css/site.css', 'assets/css/workbench.css'].flatMap((p) => (read(p).match(/(?<![&\w("'`])#[0-9a-f]{3,8}\b|['":\s]#(?:[0-9a-f]{6}|[0-9a-f]{3})['";\s)]|\b(?:rgba?|hsla?)\(\s*\d[^)]*\)|(?:fillStyle|strokeStyle|color|background)\s*[=:]\s*['"](?:white|black|gr[ae]y|red|orange|blue)\b/gi) || []).map((m) => `${p}: ${m}`));
  assert.deepEqual(found, []);
});
test('theme: every color name used exists', () => {
  const own = new Set(['--row', '--rows', '--h', '--tone', '--x', '--y', '--w']), missing = [...scripts, ...pages, 'assets/css/site.css', 'assets/css/workbench.css'].flatMap((p) => [...read(p).matchAll(/var\((--[\w-]+)|(?:color|v|_css|get)[:(]\s*'(--[\w-]+)'/g)].map((m) => m[1] || m[2]).filter((n) => !(n in dark) && !own.has(n)).map((n) => `${p}: ${n}`));
  assert.deepEqual(missing, []);
});
for (const [name, t] of Object.entries(themes)) {
  test(`theme, ${name}: words are easy to read, and lines and boxes easy to see`, () => {
    const low = []; const need = (a, b, least) => { const c = contrast(t[a], t[b]); if (c < least) low.push(`${a} on ${b}: ${c.toFixed(2)}, needs ${least}`); };
    for (const a of ['--ink', '--text-2', '--fail']) for (const b of ['--surface', '--bar', '--plot', '--bg']) if (!(a === '--fail' && b === '--bg')) need(a, b, 4.5);
    need('--on-main', '--main', 4.5); need('--surface', '--ink', 4.5); for (const a of ['--trial', '--neu', '--model']) need(a, '--plot', 4.5);   // the colored code in lesson 1
    for (const a of ['--neu', '--mate', '--trial-line', '--fmri', '--eeg', '--model', '--field-edge', '--spike-quiet', '--plot-axis']) need(a, '--plot', 3); need('--field-edge', '--surface', 3);
    assert.deepEqual(low, []);
  });
  test(`theme, ${name}: kinds of data look different, also to colorblind people`, () => {
    const kinds = ['--neu', '--mate', '--trial-line', '--fmri', '--eeg', '--model'], close = [];
    kinds.forEach((a, i) => kinds.slice(i + 1).forEach((b) => { const d = apart(t[a], t[b]); if (d < 9) close.push(`${a} and ${b}: ${d.toFixed(1)}`); })); assert.deepEqual(close, []);
  });
  test(`theme, ${name}: color scales build, and run in one direction`, () => {
    C.readTheme((n) => t[n]); assert.equal(C.theme.net.length, 8); assert.equal(C.theme.condition.length, 2); assert.deepEqual(C.rgb('div', NaN), C.hex(t['--group-none']));
    const L = (c) => dot([0.2126, 0.7152, 0.0722], lin('#' + c.map((v) => v.toString(16).padStart(2, '0')).join(''))), way = (a) => new Set(a.slice(1).map((v, i) => Math.sign(v - a[i])));
    const steps = (kind, lo, hi) => Array.from({ length: 9 }, (_, i) => L(C.rgb(kind, lo + (hi - lo) * i / 8))); for (const s of [steps('amt', 0, 1), steps('div', 0, 1), steps('div', -1, 0)]) assert.equal(way(s).size, 1, s.join());
  });
}
test('theme: remembers a choice, follows the computer, and ignores nonsense', () => {
  const run = (stored, isDark) => {
    const kept = new Map(stored === null ? [] : [['neurobridge.theme', stored]]), hear = {}, root = { dataset: {} }, mq = { matches: isDark, addEventListener: (_, f) => { mq.go = f; } }; let changes = 0;
    vm.runInNewContext(read('assets/js/theme.js'), { document: { documentElement: root, querySelectorAll: () => [], addEventListener: () => {} }, matchMedia: () => mq, localStorage: { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v) }, addEventListener: (n, f) => { hear[n] = f; }, dispatchEvent: () => { changes++; }, CustomEvent: class {} });
    return { root, mq, kept, hear, changes: () => changes };
  };
  assert.equal(run(null, true).root.dataset.theme, 'dark'); assert.equal(run(null, false).root.dataset.theme, 'light'); assert.equal(run('light', true).root.dataset.theme, 'light'); assert.equal(run('<b>', true).root.dataset.theme, 'dark');
  const a = run(null, true); a.mq.matches = false; a.mq.go(); assert.equal(a.root.dataset.theme, 'light'); assert.equal(a.changes(), 2);
  const b = run('dark', true); b.mq.matches = false; b.mq.go(); assert.equal(b.root.dataset.theme, 'dark');
  b.kept.set('neurobridge.theme', 'light'); b.hear.storage({ key: 'neurobridge.theme' }); assert.equal(b.root.dataset.theme, 'light');
});
test('versions: every page and module asks for the same one', () => {
  const seen = new Set(), bare = []; for (const p of [...scripts, ...pages]) { const s = read(p); for (const m of s.matchAll(/\?v=(\d+)/g)) seen.add(m[1]); for (const m of s.matchAll(/(?:from |import\()'(\.[^']+)'|(?:src|href)="([^"]*assets\/[^"]+\.(?:js|css|webp))"/g)) if (!/\?v=\d+$|\/(?:lif|progress)\.js$/.test(m[1] || m[2])) bare.push(`${p}: ${m[1] || m[2]}`); }
  assert.equal(seen.size, 1, [...seen].join()); assert.deepEqual(bare, []);
});
test('lesson 1: the code shown is the code that runs', () => { assert.equal(source(1.8), program(1.8).map((l) => l[1]).join('\n')); assert.match(source(1.8), /push = R \* 1\.80/); });
