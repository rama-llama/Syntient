import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as K from '../assets/js/wb/cables.js';
import { INS } from '../assets/js/wb/lab.js';
import * as L from '../assets/js/wb/layout.js';
import { choices } from '../assets/js/wb/choices.js';
import { createRuns, keyOf } from '../assets/js/wb/runs.js';

const NEU = { trials: true, fmri: false, eeg: false, both: false }, SCAN = { trials: false, fmri: true, eeg: true, both: true };
const card = (id, from, set = {}) => ({ id, view: id.replace(/-\d+$/, ''), x: 0, y: 0, w: 300, h: 200, z: 0, set, ...(from && { from }) });
const world = (items, data = NEU) => ({ items, name: (id) => `<${id}>`, ins: (id) => { const i = items.find((k) => k.id === id); return K.inputs(i.view, data, i.set); } });
const ids = (l) => l.map((p) => p.id + (p.need ? '' : '?')).join(' ');

test('cables: a view has inputs only for what it uses with the settings it has', () => {
  for (const [v, d, set, want] of [['raster', NEU, {}, 'spikes trials?'], ['raster', { ...NEU, trials: false }, {}, 'spikes'], ['gaps', NEU, {}, 'spikes'], ['pair', NEU, {}, 'spikes mate'], ['response', NEU, {}, 'spikes trials'], ['score', NEU, {}, 'spikes trials? model?'],
    ['links', NEU, {}, 'spikes'], ['links', NEU, { sort: 'prefers' }, 'spikes trials?'], ['matrix', SCAN, {}, 'fmri'], ['signal', SCAN, {}, 'fmri eeg?'], ['signal', { ...SCAN, both: false }, {}, 'fmri'], ['scalp', SCAN, {}, 'eeg'], ['scalp', SCAN, { scalp: 'fmri' }, 'eeg fmri?'],
    ['brain', SCAN, {}, 'fmri eeg?'], ['brain', SCAN, { elecs: false }, 'fmri'], ['brain', SCAN, { elecs: false, map: 'eeg' }, 'fmri eeg?'], ['brain', { ...SCAN, fmri: false, both: false }, {}, 'eeg'], ['from-neu', NEU, {}, '']]) assert.equal(ids(K.inputs(v, d, set)), want, v);
  assert.deepEqual(K.outputs('from-neu', { ...NEU, trials: false }), ['spikes']); assert.deepEqual(K.outputs('path', NEU), []); assert.deepEqual(K.outputs('signal', { ...SCAN, both: false }), ['fmri']);
});
test('cables: every view on the canvas has rules', () => {
  const app = fs.readFileSync(new URL('../assets/js/wb/app.js', import.meta.url), 'utf8'), views = [...app.matchAll(/^  \{ id: '(\w+)', kind: (\w+)/gm)]; assert.ok(views.length >= 28);
  for (const [, v, kind] of views) { assert.ok(K.GIVES[v], `${v} has no outputs listed`); if (v === 'stretch') { assert.deepEqual(K.inputs(v, SCAN), []); continue; } if (kind === 'LEARN') { assert.deepEqual(K.inputs(v, NEU).map((p) => p.id), { feats: ['spikes', 'trials'], labels: ['trials'], learner: [], decode: ['feat', 'label', 'learner'], groups: ['feat'] }[v]); continue; } if (kind === 'OWN') { assert.deepEqual(K.inputs(v, NEU).map((p) => p.id), v === 'chart' ? ['num1'] : []); continue; } if (kind === 'LAB') { assert.deepEqual(K.inputs(v, NEU).map((p) => p.id), INS[v]); continue; } const first = K.inputs(v, ['NEU', 'MOD', 'LFP'].includes(kind) ? NEU : SCAN)[0]; assert.equal(first.kind, { NEU: 'spikes', LFP: 'spikes', MOD: 'spikes', F: 'fmri', E: 'eeg', BOTH: 'fmri', TOOL: { bold: 'fmri', waves: 'eeg', clean: 'eeg' }[v], EV: { happened: 'events', erp: 'eeg', erpmap: 'eeg', evpower: 'eeg', active: 'fmri', evshape: 'fmri' }[v], VS: { compare: 'fmri', changed: 'versus' }[v] }[kind], v); if (kind === 'EV') assert.ok(K.inputs(v, SCAN).some((p) => p.id === 'events' && p.need), v); assert.ok(first.need); }
});
test('cables: asking twice gives the same inputs', () => { const app = fs.readFileSync(new URL('../assets/js/wb/app.js', import.meta.url), 'utf8'); for (const [, v] of app.matchAll(/^  \{ id: '(\w+)', kind: (\w+)/gm)) for (const d of [{ ...NEU, time: true, type: true }, { ...SCAN, time: true }]) { const a = K.inputs(v, d), b = K.inputs(v, d); assert.deepEqual(a, b, v); assert.equal(new Set(a.map((p) => p.id)).size, a.length, v); } });
test('cables: the parts of a simulation', () => {
  const lab = { ...NEU, lab: true }, items = [card('from-neu', { rec1: 'pop' }), card('pop', { drive1: 'input', syn1: 'synapse' }), card('input'), card('synapse', { pre: 'pop' }), card('raster')], w = { items, name: (id) => `<${id}>`, ins: (id) => K.inputs(id, lab) }, no = (f, k, t, p) => K.refuse(w, { id: f, kind: k }, { id: t, port: p });
  assert.equal(no('synapse', 'synapse', 'pop', 'syn2'), ''); assert.equal(no('pop', 'cells', 'synapse', 'pre'), ''); assert.equal(no('pop', 'cells', 'from-neu', 'rec2'), '');          // a group can reach itself, through a synapse
  assert.match(no('pop', 'cells', 'pop', 'syn1'), /can’t feed itself/); assert.match(no('raster', 'spikes', 'from-neu', 'rec1'), /recorder takes neurons/); assert.match(no('input', 'current', 'pop', 'syn1'), /takes synapse/); assert.match(no('input', 'current', 'raster', 'spikes'), /uses spikes/);
  const two = { ...w, items: [...items, card('pop-2')], ins: (id) => K.inputs(id.replace('-2', ''), lab) }; assert.match(K.refuse(two, { id: 'pop', kind: 'cells' }, { id: 'pop-2', port: 'syn1' }), /through a synapse/);
  assert.deepEqual(K.untangle(items).map((i) => i.from), items.map((i) => i.from)); const bad = [card('raster', { drive1: 'input' }), card('input', { pre: 'pop' }), card('pop'), card('from-neu', { spikes: 'raster', rec1: 'raster' })]; assert.ok(K.untangle(bad).every((i) => !i.from));
  assert.deepEqual(K.inputs('from-neu', NEU), []);
});
test('cables: what can’t connect says why, in plain words', () => {
  const items = [card('from-neu'), card('raster'), card('tuning', { spikes: 'raster' }), card('gaps', { spikes: 'tuning' }), card('pair', { spikes: 'raster' }), card('score')], w = world(items), no = (f, k, t, p) => K.refuse(w, { id: f, kind: k }, { id: t, port: p });
  assert.equal(no('raster', 'spikes', 'score', 'spikes'), ''); assert.equal(no('from-neu', 'trials', 'raster', 'trials'), ''); assert.equal(no('gaps', 'spikes', 'pair', 'mate'), '');
  assert.match(no('raster', 'spikes', 'raster', 'spikes'), /can’t feed itself/); assert.match(no('raster', 'spikes', 'from-neu', 'spikes'), /starts at the recording/); assert.match(no('gaps', 'spikes', 'raster', 'spikes'), /round in a circle: <gaps> already gets its neuron from <raster>/);
  assert.match(no('raster', 'spikes', 'tuning', 'trials'), /That input takes trials. This cable carries spikes/); assert.match(no('from-neu', 'trials', 'gaps', 'spikes'), /<gaps> uses spikes. This cable carries trials/); assert.match(no('raster', 'spikes', 'pair', 'mate'), /same neuron/);
  assert.match(no('gone', 'spikes', 'raster', 'spikes'), /isn’t on the canvas/); assert.equal(K.landing(w, { id: 'gaps', kind: 'spikes' }, 'pair').id, 'spikes'); assert.equal(K.landing(w, { id: 'raster', kind: 'spikes' }, 'pair').id, 'spikes'); assert.equal(K.landing(w, { id: 'gaps', kind: 'spikes' }, 'raster'), null);
  const off = world([card('raster'), card('pair', { mate: 'off' })]); assert.equal(K.landing(off, { id: 'raster', kind: 'spikes' }, 'pair').id, 'mate');      // an empty input first
});
test('cables: plugging in replaces a card’s own neuron, and nothing else', () => {
  const i = card('tuning', null, { unit: 4, span: 60 }), a = K.relink(i, 'spikes', 'raster'); assert.deepEqual([a.from, a.set], [{ spikes: 'raster' }, { span: 60 }]); assert.deepEqual(i.set, { unit: 4, span: 60 });
  const off = K.relink(i, 'spikes', 'off'); assert.deepEqual([off.from, off.set.unit], [{ spikes: 'off' }, 4]); assert.ok(!('from' in K.relink(off, 'spikes', null)));
  assert.deepEqual(K.below([card('a'), card('b', { spikes: 'a' }), card('c', { mate: 'b' }), card('d')], ['a']), ['a', 'b', 'c']); assert.deepEqual(K.recopy({ spikes: 'raster', trials: 'off' }, new Map([['raster', 'raster-2']])), { spikes: 'raster-2', trials: 'off' });
});
test('cables: saved links are checked, and loops can’t get in', () => {
  const known = ['raster', 'tuning', 'gaps', 'psd', 'path', 'from-neu'], get = (list) => Object.fromEntries(L.restore({ items: list }, known).items.map((i) => [i.id, i.from]));
  assert.deepEqual(get([card('from-neu', { spikes: 'raster' }), card('raster', { spikes: 'gone' }), card('tuning', { spikes: 'raster', trials: 'off', other: 'raster' }), card('gaps', { spikes: '<img>' }), card('gaps-2', { spikes: 'psd' }), card('gaps-3', { spikes: 'path' }), card('gaps-4', { spikes: 'from-neu' }), card('gaps-5', { spikes: 'gaps-5' }), card('psd')]), { 'from-neu': undefined, raster: undefined, tuning: { spikes: 'raster', trials: 'off' }, gaps: undefined, 'gaps-2': undefined, 'gaps-3': undefined, 'gaps-4': undefined, 'gaps-5': undefined, psd: undefined });
  let seed = 7; const rnd = (n) => { seed = (seed * 16807) % 2147483647; return seed % n; };
  for (let k = 0; k < 200; k++) {
    const n = 3 + rnd(6), all = Array.from({ length: n }, (_, i) => card(i ? `gaps-${i + 1}` : 'gaps', { spikes: `gaps-${2 + rnd(n)}`, mate: `gaps-${2 + rnd(n)}` })), out = L.restore({ items: all }, ['gaps']).items;
    for (const s of out) { let seen = [s.id], next = [s]; for (let d = 0; d < 12 && next.length; d++) { next = next.flatMap((i) => ['spikes', 'mate'].map((p) => K.above(out, i, p)).filter(Boolean)); assert.ok(!next.some((i) => i.id === s.id), `${seen}`); } assert.equal(next.length, 0); }
  }
  assert.equal(L.restore({ items: [card('from-neu'), card('from-neu'), card('raster')] }, known).items.length, 2);      // one module for each recording
});
test('cables: a linked card really uses the other card’s choice, and an unplugged one gets nothing', () => {
  const S = { unit: 2, mate: 5, region: 1, elec: 0, band: 2, opt: {}, hand: { tau: 9 }, res: { coupling: {} } }; let items = [card('raster', null, { unit: 7 }), card('tuning', { spikes: 'raster' }), card('pair', { mate: 'tuning' }), card('signal')]; const cards = {};
  for (const { id } of items) { const me = () => items.find((i) => i.id === id); cards[id] = choices(S, () => me().set, id, (p) => cards[K.above(items, me(), p)?.id] || null, () => me().from); }
  const { raster, tuning, pair, signal } = cards; assert.deepEqual([tuning.unit, pair.unit, pair.mate, tuning.hand, tuning.follows('unit'), pair.follows('unit')], [7, 2, 7, null, false, true]); assert.equal(tuning.via('unit').act, 'raster');
  items = items.map((i) => (i.id === 'raster' ? { ...i, set: {} } : i)); assert.deepEqual([raster.unit, tuning.unit, tuning.follows('unit'), tuning.hand.tau], [2, 2, true, 9]);
  items = items.map((i) => (i.id === 'raster' ? K.relink(i, 'spikes', 'off') : i.id === 'signal' ? K.relink(i, 'eeg', 'off') : i)); assert.deepEqual([raster.on('spikes'), tuning.on('spikes'), pair.on('mate'), pair.on('spikes'), raster.on('trials'), !!signal.both], [false, false, false, true, true, false]);
});
test('cables: one that would come out beside another output goes round it', () => {
  const card = { x: 200, y: 0, w: 200, outs: [62] }, plain = K.curve(100, 62, 420, 62); assert.equal(K.route(100, 62, 420, 62), plain);
  const p = K.route(100, 62, 420, 62, [card]); assert.notEqual(p, plain); assert.ok(p.startsWith('M100 62') && p.endsWith('420 62')); assert.ok(p.includes(' -10Q'), p);     // over the top, in the gap
  for (const o of [{ ...card, outs: [] }, { ...card, outs: [200] }, { ...card, x: 0, w: 50 }, { ...card, x: 420 }]) assert.equal(K.route(100, 62, 420, 62, [o]), plain);
});

test('cables: curves start and end at the ports, and hang', () => {
  const p = K.curve(100, 50, 300, 90).match(/-?[\d.]+/g).map(Number); assert.deepEqual([p[0], p[1], p[6], p[7]], [100, 50, 300, 90]); assert.ok(p[3] > 50 && p[5] > 90 && p[3] - 50 <= 34); assert.ok(K.curve(300, 0, 100, 0).startsWith('M300 0C390'));
  assert.ok(K.portY({ view: 'pair', shut: true }, 1, 2) < 40); assert.equal(K.portY({ view: 'pair' }, 1, 2) - K.portY({ view: 'pair' }, 0, 2), 34);
});
test('cables: tidying puts recordings in a column on the left, clear of everything', () => {
  const src = { ...card('from-neu'), w: 240 }, l = L.tidy([card('raster'), { ...card('gaps'), x: 50 }, { ...src, x: 700, y: 90 }, { ...card('psd'), x: 9 }], 1200), s = l.find((i) => i.id === 'from-neu'), rest = l.filter((i) => i !== s);
  assert.equal(l.length, 4); assert.ok(rest.every((i) => i.x >= s.x + s.w + 40)); assert.equal(s.y, Math.min(...rest.map((i) => i.y)));
});

const ALL = { ...SCAN, trials: true, type: true, time: true };
test('cables: trial types and stretches of time only show where they are of use', () => {
  assert.equal(ids(K.inputs('response', { ...NEU, type: true, time: true })), 'spikes trials type? time?'); assert.equal(ids(K.inputs('raster', ALL)), 'spikes trials?'); assert.equal(ids(K.inputs('matrix', ALL)), 'fmri time?'); assert.equal(ids(K.inputs('twin', { ...NEU, type: true })), 'spikes trials model? type?');
  assert.deepEqual(K.outputs('tuning', NEU), ['spikes', 'type']); assert.deepEqual(K.outputs('stretch', NEU), ['time']); assert.deepEqual(K.outputs('bold', SCAN), ['fmri']);
  const w = world([card('from-fmri'), card('bold'), card('bold-2'), card('matrix'), card('signal'), card('stretch'), card('tuning'), card('raster')], ALL), no = (f, k, t, p) => K.refuse(w, { id: f, kind: k }, { id: t, port: p });
  for (const a of [['bold', 'fmri', 'matrix', 'fmri'], ['from-fmri', 'fmri', 'bold', 'fmri'], ['stretch', 'time', 'matrix', 'time']]) assert.equal(no(...a), '', a);
  assert.match(no('bold', 'fmri', 'bold-2', 'fmri'), /don’t stack/); assert.match(no('matrix', 'fmri', 'bold', 'fmri'), /works on the recording itself/); assert.match(no('stretch', 'time', 'raster', undefined), /always uses the whole recording/); assert.match(no('tuning', 'type', 'raster', undefined), /doesn’t look at one type/); assert.match(no('matrix', 'fmri', 'stretch', undefined), /nothing plugs into it/);
});
test('cables: plugging in a filter keeps a card’s own region, and saved links to the wrong place are dropped', () => {
  const m = card('matrix', null, { region: 4 }); assert.deepEqual(K.relink(m, 'fmri', 'bold').set, { region: 4 }); assert.deepEqual(K.relink(m, 'fmri', 'signal').set, {});
  const known = ['matrix', 'bold', 'stretch', 'raster', 'signal', 'tuning', 'response'], got = Object.fromEntries(L.restore({ items: [card('bold', { fmri: 'matrix' }), card('matrix', { fmri: 'bold', time: 'stretch' }), card('stretch'), card('raster', { time: 'stretch' }), card('response', { type: 'tuning', time: 'off' }), card('tuning')] }, known).items.map((i) => [i.id, i.from]));
  assert.deepEqual(got, { bold: undefined, matrix: { fmri: 'bold', time: 'stretch' }, stretch: undefined, raster: undefined, response: { type: 'tuning' }, tuning: undefined });
});
test('cables: settings travel along the cables, and only through them', () => {
  const kept = new Map(), base = { lo: 0.01, hi: 0.1, gsr: false, kind: 'correlation', density: 0.1, eeg_lo: 1, eeg_hi: 40, reref: true, offset: 0, group: 'g/x' };
  const S = { unit: 0, region: 1, elec: 0, band: 2, opt: {}, duration: 100, base, recs: { fmri: { data: 'plain' } }, res: { fmri: 'plain', coupling: {} }, runs: { get: (k, s) => { const v = { data: `${k} ${s.lo}-${s.hi} ${s.stretch || ''}` }; kept.set(k, v); return v; } } };
  let items = [card('bold', null, { hi: 0.05 }), card('matrix', { fmri: 'bold' }, { region: 7 }), card('signal', { fmri: 'matrix' }), card('ring'), card('stretch', null, { part: [20, 60] }), card('strongest', { fmri: 'bold', time: 'stretch' }), card('waves')]; const cards = {};
  for (const { id, view } of items) { const me = () => items.find((i) => i.id === id); cards[id] = choices(S, () => me().set, id, (p) => cards[K.above(items, me(), p)?.id] || null, () => me().from, view); }
  const { bold, matrix, signal, ring, strongest, stretch, waves } = cards;
  assert.deepEqual([bold.settings.hi, matrix.settings.hi, signal.settings.hi, ring.settings.hi], [0.05, 0.05, 0.05, 0.1]); assert.equal(ring.res, S.res); assert.equal(matrix.res.fmri, 'fmri 0.01-0.05 ');
  assert.deepEqual([matrix.region, signal.region, strongest.region, signal.via('region').act, strongest.via('region')], [7, 7, 1, 'matrix', null]);        // a filter doesn't choose a region, and what's behind it does
  assert.deepEqual(strongest.stretch, [20, 60]); assert.equal(strongest.res.fmri, 'fmri 0.01-0.05 20,60'); assert.equal(matrix.stretch, null); assert.equal(waves.settings.cut, true); assert.equal(bold.settings.cut, undefined);
  items = items.map((i) => (i.id === 'stretch' ? { ...i, set: {} } : i)); assert.equal(stretch.whole, true); assert.equal(strongest.stretch, null); items = items.map((i) => (i.id === 'bold' ? K.relink(i, 'fmri', 'off') : i)); assert.deepEqual([matrix.on('fmri'), signal.on('fmri'), ring.on('fmri')], [false, false, true]);
});
test('cables: A and B in Compare each take a trial type, a kind of event or a stretch of time', () => {
  const E = { ...ALL, spikes: true, events: true }, w = world([card('compare', null, { what: 'rate' }), card('tuning'), card('stretch'), card('happened'), card('changed', { versus: 'compare' }), card('raster'), card('from-neu')], E), no = (f, k, t, p) => K.refuse(w, { id: f, kind: k }, { id: t, port: p });
  assert.equal(ids(K.inputs('compare', E, { what: 'rate' })), 'spikes trials? a? b?'); assert.equal(ids(K.inputs('compare', E, { what: 'links' })), 'fmri a? b?'); assert.equal(ids(K.inputs('changed', E)), 'versus'); assert.deepEqual(K.outputs('compare', E), ['versus']);
  for (const [f, k] of [['tuning', 'type'], ['stretch', 'time'], ['happened', 'events']]) { assert.equal(no(f, k, 'compare', 'a'), ''); assert.equal(K.flowKind('a', f), k); assert.equal(K.landing(w, { id: f, kind: k }, 'compare').id, 'a'); }
  assert.match(no('raster', 'spikes', 'compare', 'a'), /That input takes trial type, events and stretch of time/); assert.match(no('compare', 'versus', 'raster', 'spikes'), /This cable carries comparison/); assert.equal(no('compare', 'versus', 'changed', 'versus'), '');
  assert.match(no('changed', 'spikes', 'compare', 'spikes'), /round in a circle/);          // a circle that changes kind on the way
  const known = ['compare', 'changed', 'raster', 'tuning', 'stretch', 'gaps'], get = (list) => Object.fromEntries(L.restore({ items: list }, known).items.map((i) => [i.id, i.from]));
  assert.deepEqual(get([card('compare', { a: 'tuning', b: 'raster', spikes: 'raster' }), card('tuning'), card('raster', { a: 'tuning' }), card('changed', { versus: 'compare' }), card('gaps', { versus: 'compare' })]), { compare: { a: 'tuning', spikes: 'raster' }, tuning: undefined, raster: undefined, changed: { versus: 'compare' }, gaps: undefined });
  const loop = get([card('compare', { spikes: 'raster' }), card('changed', { versus: 'compare' }), card('raster', { spikes: 'changed' })]); assert.ok(Object.values(loop).filter(Boolean).length < 3);
});
test('comparing: what is plugged in wins, and the ranked list uses the comparison’s own results', () => {
  const S = { unit: 0, duration: 100, base: { group: 'g' }, recs: { neu: 'plain' }, res: { neu: { trials: { labels: ['x', 'y'] }, tuning: { best: [1] } } }, runs: { get: (k, s) => `${k} ${s.stretch || ''}` }, opt: {} };
  let items = [card('tuning', null, { cond: 'x' }), card('stretch', null, { part: [5, 50] }), card('compare', { a: 'tuning', b: 'stretch' }, { a: ['type', 'y'] }), card('changed', { versus: 'compare' })]; const cards = {};
  for (const { id, view } of items) { const me = () => items.find((i) => i.id === id); cards[id] = choices(S, () => me().set, id, (p) => cards[K.above(items, me(), p)?.id] || null, () => me().from, view); }
  assert.deepEqual(cards.compare.side('a'), ['type', 'x']); assert.deepEqual(cards.compare.side('b'), ['time', 5, 50]); assert.equal(cards.compare.stretch, null); assert.equal(cards.changed.recs, cards.compare.recs);
  items = items.map((i) => (i.id === 'compare' ? K.relink(i, 'a', null) : i)); assert.equal(cards.compare.side('a'), null); assert.deepEqual(cards.compare.own.a, ['type', 'y']);
});
test('cleanup: goes before a filter, never after one, and its choices travel down the cable', () => {
  const w = world([card('from-eeg'), card('clean'), card('waves', { eeg: 'clean' }), card('psd', { eeg: 'waves' }), card('bold'), card('stretch')], ALL), no = (f, k, t, p) => K.refuse(w, { id: f, kind: k }, { id: t, port: p }); assert.equal(no('clean', 'eeg', 'waves', 'eeg'), ''); assert.equal(no('from-eeg', 'eeg', 'clean', 'eeg'), ''); assert.match(no('waves', 'eeg', 'clean', 'eeg'), /so it goes first/); assert.match(no('psd', 'eeg', 'clean', 'eeg'), /so it goes first/);
  const got = Object.fromEntries(L.restore({ items: [card('clean', { eeg: 'waves' }), card('waves', { eeg: 'clean' }), card('waves-2', { eeg: 'psd' }), card('psd', { eeg: 'waves' })] }, ['clean', 'waves', 'psd']).items.map((i) => [i.id, i.from])); assert.deepEqual(got, { clean: undefined, waves: { eeg: 'clean' }, 'waves-2': undefined, psd: { eeg: 'waves' } });
  const S = { unit: 0, elec: 3, band: 2, duration: 100, base: { eeg_lo: 1, eeg_hi: 40, reref: true }, recs: 'plain', res: {}, runs: { get: () => ({}) }, opt: {} }, mend = { line: true, bad: ['T7'], drop: [2] }; let items = [card('clean', null, { mend }), card('waves', { eeg: 'clean' }, { eeg_hi: 30 }), card('psd', { eeg: 'waves' })]; const c = {};
  for (const { id, view } of items) { const me = () => items.find((i) => i.id === id); c[id] = choices(S, () => me().set, id, (p) => c[K.above(items, me(), p)?.id] || null, () => me().from, view); }
  assert.deepEqual([c.psd.settings.mend, c.psd.settings.eeg_hi, c.psd.settings.cut, c.clean.recs, c.psd.via('elec')], [mend, 30, true, 'plain', null]); items = items.map((i) => (i.id === 'clean' ? { ...i, set: {} } : i)); assert.equal(c.psd.settings.mend, undefined);
});
test('cleanup: saved choices are checked', async () => {
  const { clean } = await import('../assets/js/wb/choices.js'), m = { line: true, bad: ['T7', 'EEG C3-REF'], drop: [0, 3] }; assert.deepEqual(clean({ mend: m }), { mend: m }); for (const bad of [5, { line: 1, bad: [], drop: [] }, { line: true, bad: ['<img>'], drop: [] }, { line: true, bad: [], drop: [-1] }, { line: true, bad: [], drop: ['x'] }, { line: true }]) assert.deepEqual(clean({ mend: bad }), {});
});
test('results: kept per setting, shared, and late ones never land in the wrong place', async () => {
  const calls = [], wait = []; const R = createRuns((name, a) => { calls.push(a); return new Promise((ok, no) => wait.push({ a, ok, no })); }, 2), s = { lo: 0.01, hi: 0.1, kind: 'correlation', group: 'g', offset: 0 }, t = { ...s, hi: 0.05 };
  const a = R.load('fmri', s), b = R.load('fmri', t), again = R.load('fmri', { ...s, group: 'other', eeg_lo: 5 }); assert.equal(calls.length, 2); assert.equal(again, a);      // what a part doesn't rest on doesn't matter
  wait[1].ok({ out: { n: 'narrow' } }); await b; assert.equal(R.get('fmri', s).data, null); assert.equal(R.get('fmri', t).data.n, 'narrow'); wait[0].ok({ out: { n: 'wide' } }); assert.equal((await a).data.n, 'wide'); assert.notEqual(R.get('fmri', s).data.v, R.get('fmri', t).data.v);
  assert.equal(await R.load('fmri', t), R.get('fmri', t)); assert.equal(calls.length, 2); assert.notEqual(keyOf('neu', s), keyOf('neu', { ...s, stretch: [1, 9] })); assert.equal(keyOf('coupling', { ...s, eeg_lo: 1 }), keyOf('coupling', { ...s, eeg_lo: 2 })); assert.notEqual(keyOf('coupling', { ...s, cut: true, eeg_lo: 1 }), keyOf('coupling', { ...s, cut: true, eeg_lo: 2 }));
  const bad = R.load('eeg', s); wait[2].no(new Error('too short')); assert.equal((await bad).error, 'too short'); const late = R.load('neu', s); R.clear(); wait[3].ok({ out: { n: 1 } }); await late; assert.equal(R.get('neu', s), null); assert.equal((await late).data, null);   // a new recording was opened meanwhile
  for (let k = 0; k < 6; k++) { const p = R.load('fmri', { ...s, lo: k }); wait.at(-1).ok({ out: {} }); await p; } R.trim(new Set([R.get('fmri', { ...s, lo: 0 })])); assert.equal(R.size, 3); assert.ok(R.get('fmri', { ...s, lo: 0 }) && R.get('fmri', { ...s, lo: 5 }) && !R.get('fmri', { ...s, lo: 2 }));
});
