import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import * as C from '../assets/js/wb/color.js';
import { DATA, WORDS, apart, contrast, follow, lab, luminance, nearest, problems, seen } from '../assets/js/wb/check.js';
import { MAPS } from '../assets/js/wb/styles.js';
import { program, source } from '../assets/js/lif-parts.js';

const at = (p) => new URL(`../${p}`, import.meta.url), read = (p) => fs.readFileSync(at(p), 'utf8');
const scripts = [...['', 'wb/'].flatMap((d) => fs.readdirSync(at(`assets/js/${d}`)).filter((f) => f.endsWith('.js')).map((f) => `assets/js/${d}${f}`))], pages = ['index.html', 'workbench/index.html', 'learn/lif/index.html'];

// Every theme, dark and light, as { '--name': 'value' }: graphite has every value, and the others replace some of them
const sheet = read('assets/css/theme.css').replace(/\/\*.*?\*\//gs, ''), values = (block) => Object.fromEntries([...block.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
const rules = [...sheet.matchAll(/([^{}]+)\{([^}]*)\}/g)].map((m) => [m[1].trim(), values(m[2])]), rule = (s) => rules.find(([k]) => k === s)?.[1], both = (name, mode) => rule(`[data-look="${name}"]${mode === 'light' ? '[data-theme="light"]' : ''}`);
const dark = rule(':root, [data-look="graphite"]'), onlyLight = rule(':root[data-theme="light"], [data-look="graphite"][data-theme="light"]'), tints = [...new Set([...sheet.matchAll(/\[data-look="(\w+)"\]/g)].map((m) => m[1]))].filter((n) => n !== 'graphite');
const full = (t) => Object.fromEntries(Object.entries(t).map(([k, v]) => [k, v.replace(/^var\((--[\w-]+)\)$/, (_, n) => t[n])])), themes = { dark: full(dark), light: full({ ...dark, ...onlyLight }) };
for (const n of tints) { themes[`${n} dark`] = full({ ...dark, ...both(n, 'dark') }); themes[`${n} light`] = full({ ...dark, ...onlyLight, ...both(n, 'light') }); }

test('theme: every color has a dark and a light value', () => {
  const shared = ['--sans', '--mono', '--text', '--plot-size', '--plot-font', '--cable', '--hang', '--corner', '--dot-grid', '--on-scan', '--shadow', '--cable-shadow', '--veil', '--scale-both', '--scale-one'];
  assert.deepEqual(Object.keys(dark).filter((k) => !(k in onlyLight) && !shared.includes(k)), []); assert.deepEqual(Object.keys(onlyLight).filter((k) => !(k in dark)), []);
});
test('theme: colors are set in theme.css and nowhere else', () => {
  const found = [...scripts, ...pages, 'assets/css/site.css', 'assets/css/workbench.css'].flatMap((p) => (read(p).match(/(?<![&\w("'`])#[0-9a-f]{3,8}\b|['":\s]#(?:[0-9a-f]{6}|[0-9a-f]{3})['";\s)]|\b(?:rgba?|hsla?)\(\s*\d[^)]*\)|(?:fillStyle|strokeStyle|color|background)\s*[=:]\s*['"](?:white|black|gr[ae]y|red|orange|blue)\b/gi) || []).map((m) => `${p}: ${m}`));
  assert.deepEqual(found, []);
});
test('theme: every color name used exists', () => {
  const own = new Set(['--row', '--rows', '--h', '--tone', '--x', '--y', '--w', '--map-', '--ramp-', '--side-w', '--list-w']), missing = [...scripts, ...pages, 'assets/css/site.css', 'assets/css/workbench.css'].flatMap((p) => [...read(p).matchAll(/var\((--[\w-]+)|(?:color|v|_css|get)[:(]\s*'(--[\w-]+)'/g)].map((m) => m[1] || m[2]).filter((n) => !(n in dark) && !own.has(n)).map((n) => `${p}: ${n}`));
  assert.deepEqual(missing, []);
});
test('theme: eight of them, and the ready-made ones never change what a color means', () => {
  assert.deepEqual(tints, ['amber', 'crimson', 'ultraviolet', 'silver', 'copper', 'magenta', 'yellow']); assert.equal(Object.keys(themes).length, 16);
  for (const n of tints) for (const mode of ['dark', 'light']) { const own = Object.keys(both(n, mode)); assert.ok(own.includes('--main') && own.includes('--bg'), n); assert.deepEqual(own.filter((k) => DATA.some(([d]) => d === k) || ['--trial', '--spike-quiet', '--groups', '--usual-both', '--usual-one', '--ink'].includes(k)), [], n); }
});
for (const [name, t] of Object.entries(themes)) {
  test(`theme, ${name}: words are easy to read, and lines and boxes easy to see`, () => {
    const low = []; const need = (a, b, least) => { const c = contrast(t[a], t[b]); if (c < least) low.push(`${a} on ${b}: ${c.toFixed(2)}, needs ${least}`); };
    for (const a of ['--ink', '--text-2', '--fail']) for (const b of ['--surface', '--bar', '--plot', '--bg']) if (!(a === '--fail' && b === '--bg')) need(a, b, 4.5);
    need('--on-main', '--main', 4.5); need('--surface', '--ink', 4.5); for (const a of ['--trial', '--neu', '--model']) need(a, '--plot', 4.5);   // the colored code in lesson 1
    for (const a of ['--neu', '--mate', '--trial-line', '--fmri', '--eeg', '--model', '--field-edge', '--spike-quiet', '--plot-axis']) need(a, '--plot', 3); need('--field-edge', '--surface', 3);
    assert.deepEqual(low, []); assert.deepEqual(problems(t).map((p) => p.title), []);      // what the editor would say
  });
  test(`theme, ${name}: kinds of data look different, also to colorblind people`, () => {
    const close = []; DATA.forEach(([a], i) => DATA.slice(i + 1).forEach(([b]) => { const d = apart(t[a], t[b]); if (d < 9) close.push(`${a} and ${b}: ${d.toFixed(1)}`); })); assert.deepEqual(close, []);
  });
  test(`theme, ${name}: every color map builds, runs in one direction, and has two sides anyone can tell apart`, () => {
    C.readTheme((n) => t[n]); assert.equal(C.theme.net.length, 8); assert.equal(C.theme.condition.length, 2); assert.deepEqual(C.rgb('div', NaN), C.hex(t['--group-none']));
    const hx = (c) => `#${c.map((v) => v.toString(16).padStart(2, '0')).join('')}`, way = (a) => new Set(a.slice(1).map((v, i) => Math.sign(v - a[i]))), steps = (kind, lo, hi) => Array.from({ length: 9 }, (_, i) => luminance(hx(C.rgb(kind, lo + (hi - lo) * i / 8))));
    for (const [d] of [[''], ...MAPS.div]) C.withMaps(d, '', () => { for (const s of [steps('div', 0, 1), steps('div', -1, 0)]) assert.equal(way(s).size, 1, `${d} ${s}`); for (const v of [0.25, 0.5, 0.75, 1]) assert.ok(apart(hx(C.rgb('div', v)), hx(C.rgb('div', -v))) >= 8, `${d} at ${v}: ${apart(hx(C.rgb('div', v)), hx(C.rgb('div', -v))).toFixed(1)}`); });
    for (const [a] of [[''], ...MAPS.amt]) C.withMaps('', a, () => assert.equal(way(steps('amt', 0, 1)).size, 1, a));
  });
}
test('theme: a module’s own color map lasts only while it draws, and keeps its pictures apart', () => {
  C.readTheme((n) => themes.dark[n]); const id = C.theme.id, was = C.rgb('div', 0.8); let inside; C.withMaps('yellow', '', () => { inside = [C.theme.id, C.rgb('div', 0.8)]; C.withMaps('yellow', '', () => assert.equal(C.theme.id, inside[0])); });
  assert.notEqual(inside[0], id); assert.notDeepEqual(inside[1], was); assert.equal(C.theme.id, id); assert.deepEqual(C.rgb('div', 0.8), was); assert.throws(() => C.withMaps('violet', '', () => { throw new Error('x'); })); assert.deepEqual(C.rgb('div', 0.8), was);
});
test('colors: known values, and the closest color that works', () => {
  assert.equal(+contrast('#000000', '#ffffff').toFixed(2), 21); assert.equal(+contrast('#777777', '#ffffff').toFixed(2), 4.48); assert.ok(Math.abs(lab('#ff0000')[0] - 0.628) < 0.001 && Math.abs(lab('#ff0000')[1] - 0.2249) < 0.001); assert.equal(seen('#808080', 'deutan'), '#808080');
  assert.ok(apart('#c00000', '#507000') < apart('#c00000', '#0000c0')); assert.equal(nearest('#ff8f66', () => true), '#ff8f66'); assert.equal(nearest('#ff8f66', () => false), null);
  let seed = 11; const any = () => `#${Array.from({ length: 3 }, () => { seed = (seed * 16807) % 2147483647; return (seed % 256).toString(16).padStart(2, '0'); }).join('')}`;
  // Whatever is picked, for words, backgrounds or data, following the fixes ends with nothing wrong
  for (const mode of ['dark', 'light']) for (let k = 0; k < 25; k++) {
    const key = ['--mate', '--neu', '--text-2', '--ink', '--surface', '--bg', '--main', '--plot'][k % 8], t = { ...themes[mode], [key]: any() }; Object.assign(t, follow(key, t[key], themes[mode])); const mine = [key]; let left = problems(t, mine), n = 0;
    while (left.length && n++ < 14) { assert.ok(left[0].fix, `${mode} ${key} ${t[key]}: ${left[0].title} has no fix`); Object.assign(t, left[0].fix); if (left[0].fix['--main']) Object.assign(t, follow('--main', t['--main'], t)); left = problems(t, mine); } assert.deepEqual(left.map((p) => `${p.title} ${p.say}`), [], `${mode} ${key}`);
  }
  assert.ok(contrast(follow('--main', '#ffee00', themes.light)['--on-main'], '#ffee00') >= WORDS); assert.ok(contrast(follow('--trial-line', '#a88653', themes.light)['--trial'], themes.light['--plot']) >= WORDS);
});
const load = (stored = {}, isDark = true) => {
  const kept = new Map(Object.entries(stored)), hear = {}, css = new Map(), root = { dataset: {}, style: { setProperty: (k, v) => css.set(k, v), removeProperty: (k) => css.delete(k) } }, mq = { matches: isDark, addEventListener: (_, f) => { mq.go = f; } }; let changes = 0;
  const box = { document: { documentElement: root, querySelectorAll: () => [], addEventListener: () => {} }, matchMedia: () => mq, localStorage: { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v) }, addEventListener: (n, f) => { hear[n] = f; }, dispatchEvent: () => { changes++; }, CustomEvent: class {}, structuredClone };
  vm.runInNewContext(read('assets/js/theme.js'), box); return { root, mq, kept, hear, css, T: box.neuroTheme, changes: () => changes, again: () => load(Object.fromEntries(kept), isDark) };
}, KEY = 'neurobridge.theme', MINE = 'neurobridge.looks', plain = (v) => JSON.parse(JSON.stringify(v));
test('theme: remembers a choice, follows the computer, and ignores nonsense', () => {
  const run = (stored, isDark) => load(stored === null ? {} : { [KEY]: stored }, isDark);
  assert.equal(run(null, true).root.dataset.theme, 'dark'); assert.equal(run(null, false).root.dataset.theme, 'light'); assert.equal(run('light', true).root.dataset.theme, 'light'); assert.equal(run('<b>', true).root.dataset.theme, 'dark');
  const a = run(null, true); a.mq.matches = false; a.mq.go(); assert.equal(a.root.dataset.theme, 'light'); assert.equal(a.changes(), 2);
  const b = run('dark', true); b.mq.matches = false; b.mq.go(); assert.equal(b.root.dataset.theme, 'dark');
  b.kept.set(KEY, 'light'); b.hear.storage({ key: KEY }); assert.equal(b.root.dataset.theme, 'light');
});
test('theme: changes are kept on top of a ready-made one, which stays as it was', () => {
  const a = load(); a.T.choose('copper'); assert.equal(a.root.dataset.look, 'copper'); a.T.preview({ '--neu': '#123456' }); assert.equal(a.css.get('--neu'), '#123456'); assert.equal(a.T.use, 'copper');
  a.T.change({ '--neu': '#123456', text: 'large', corner: 9 }); assert.deepEqual([a.T.use, a.T.theme.name, a.T.theme.from, a.css.get('--corner'), a.root.dataset.text], ['my1', 'My theme', 'copper', '9px', 'large']); assert.deepEqual(plain(a.T.theme.light), {});      // light has its own colors
  a.T.setMode('light'); assert.equal(a.css.has('--neu'), false); assert.equal(a.root.dataset.text, 'large'); a.T.change({ '--neu': '#654321', both: 'violet' }); a.T.setMode('dark'); assert.equal(a.css.get('--neu'), '#123456'); assert.equal(a.css.get('--scale-both'), 'var(--map-violet)');
  const b = a.again(); assert.deepEqual([b.T.use, b.css.get('--neu'), b.root.dataset.look, b.css.get('--corner')], ['my1', '#123456', 'copper', '9px']); const was = b.T.state; b.T.change({ corner: null, '--neu': null, text: 'normal' }); assert.deepEqual([b.css.has('--corner'), b.css.has('--neu'), plain(b.T.theme.set)], [false, false, { both: 'violet' }]); b.T.state = was; assert.equal(b.css.get('--neu'), '#123456');
  b.T.reset(); assert.deepEqual(plain([b.T.theme.dark, b.T.theme.set]), [{}, {}]); b.T.remove(); assert.deepEqual([b.T.use, b.T.mine.length], ['copper', 0]); b.T.choose('nope'); assert.equal(b.T.use, 'copper');
  for (let k = 0; k < 40; k++) { b.T.choose('graphite'); b.T.change({ corner: 5 }); } assert.equal(b.T.mine.length, b.T.MOST); assert.equal(b.T.theme.name === b.T.LOOKS.graphite, true); assert.equal(b.css.has('--corner'), false);
});
test('theme: a file is only ever data, and what makes no sense is left out', () => {
  const a = load(); a.T.change({ '--neu': '#abcdef', words: 'serif', name: 'Lab talk' }); const f = JSON.parse(a.T.file()); assert.deepEqual(Object.keys(f), ['neurobridge', 'version', 'name', 'from', 'dark', 'light', 'set']); assert.deepEqual([f.name, f.dark, f.set], ['Lab talk', { '--neu': '#abcdef' }, { words: 'serif' }]);
  const b = load(), got = b.T.add(f); assert.deepEqual([got.left, b.css.get('--neu'), b.root.dataset.words], [0, '#abcdef', 'serif']); assert.equal(b.T.add(f).name, 'Lab talk 2');
  const bad = { name: 'x\u0000\n<img onerror=1>'.padEnd(200, 'y'), from: '__proto__', dark: { '--neu': 'url(https://a.b/c)', '--bg': 'red', '--sans': '#ffffff', '--eeg': '#FFAA00', '--ink': '#fff;}' }, light: 'no', set: { corner: 1e9, text: 'huge', hang: NaN, words: 'constructor', thick: '3', space: 'compact', __proto__x: 1 } }, c = b.T.add(bad);
  assert.equal(c.left, 10); assert.ok(c.name.length <= 40 && !/[\u0000-\u001f]/.test(c.name)); assert.deepEqual(plain([b.T.theme.from, b.T.theme.dark, b.T.theme.light, b.T.theme.set]), ['graphite', { '--eeg': '#ffaa00' }, {}, { space: 'compact' }]);
  for (const raw of [null, 5, 'x', []]) assert.equal(b.T.add(raw), null); for (const v of ['{', '[]', '{"mine":5}', '{"use":"my9","mine":[{"id":"my9<b>"},{"id":"my1","dark":{"--neu":"javascript:1"}}]}']) { const d = load({ [MINE]: v }); assert.equal(d.root.dataset.look, 'graphite'); assert.equal(d.css.size, 0); }
});
test('versions: every page and module asks for the same one', () => {
  const seen = new Set(), bare = []; for (const p of [...scripts, ...pages]) { const s = read(p); for (const m of s.matchAll(/\?v=(\d+)/g)) seen.add(m[1]); for (const m of s.matchAll(/(?:from |import\()'(\.[^']+)'|(?:src|href)="([^"]*assets\/[^"]+\.(?:js|css|webp))"/g)) if (!/\?v=\d+$|\/(?:lif|progress)\.js$/.test(m[1] || m[2])) bare.push(`${p}: ${m[1] || m[2]}`); }
  assert.equal(seen.size, 1, [...seen].join()); assert.deepEqual(bare, []);
});
test('lesson 1: the code shown is the code that runs', () => { assert.equal(source(1.8), program(1.8).map((l) => l[1]).join('\n')); assert.match(source(1.8), /push = R \* 1\.80/); });
