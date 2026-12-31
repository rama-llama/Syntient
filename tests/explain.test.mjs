// "Explain this view": every view has one, the conclusion never changes, and nothing is said that shouldn't be.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as E from '../assets/js/wb/explain.js';
import { ANSWERS } from '../assets/js/wb/explain-text.js';
import { SOURCE } from '../assets/js/wb/cables.js';

const app = fs.readFileSync(new URL('../assets/js/wb/app.js', import.meta.url), 'utf8'), views = [...app.matchAll(/^  \{ id: '(\w+)', kind: (\w+)/gm)].map((m) => m[1]), all = Object.entries(E.VIEWS), KINDS = ['yes', 'no', 'none', 'raw', 'set', 'rough', 'own', 'off', 'wait'], said = (level) => ({ level, name: 'X', say: `The answer is ${level}.`, why: 'Because.' }), LV = Object.keys(E.LEVELS);
test('explain: every view and every recording has one, and nothing else does', () => { assert.deepEqual([...E.covered].sort(), [...views, ...Object.keys(SOURCE)].sort()); });
test('explain: all six parts are there, at every level and for every answer', () => {
  for (const [id, e] of all) { assert.equal(e.look.length, 3, id); assert.ok(e.cannot.length && e.next.length && e.how.length === 2, id); for (const l of LV) for (const k of KINDS) { const s = E.explain(id, said(k), l); assert.deepEqual(s.map((q) => q.id), ['off', 'wait'].includes(k) ? ['look', 'out', 'cannot', 'next', 'how'] : ['look', 'out', 'mean', 'cannot', 'next', 'how'], `${id} ${l} ${k}`); for (const q of s) { assert.ok(q.list.length, `${id} ${l} ${q.id}`); for (const p of q.list) assert.ok(p.t && !/undefined|@/.test(p.t), `${id} ${l} ${q.id}: ${p.t}`); } } }
});
test('explain: the conclusion is what “How sure?” says, word for word, at every level', () => { for (const [id] of all) for (const k of KINDS) { const words = LV.map((l) => E.explain(id, said(k), l).find((s) => s.id === 'out').list[0]); assert.ok(words.every((w) => w.t === `The answer is ${k}.` && w.main), id); if (k === 'none') assert.ok(!E.explain(id, said(k), 'new').find((s) => s.id === 'mean')?.list.some((p) => E.VIEWS[id].mean.yes?.includes(p.t) && (E.VIEWS[id].mean.none || E.VIEWS[id].mean.any)), `${id} says yes when nothing was found`); } for (const k of KINDS) assert.ok(ANSWERS[k], k); });
test('explain: sentences about the picture say which part, and every sentence is kept', () => { for (const [id, e] of all) for (const t of e.look) { const p = E.parts(t); assert.ok(p.length, id); assert.equal(p.map((q) => q.t).join('').replace(/\s/g, ''), t.replace(/@\w+/g, '').replace(/\s/g, ''), `${id}: ${t}`); for (const q of p) assert.match(q.t, /[.]$/, `${id}: ${q.t}`); } });
test('explain: more detail adds, and never takes back', () => { for (const [id] of all) { const n = LV.map((l) => E.explain(id, said('yes'), l).find((s) => s.id === 'cannot').list.map((q) => q.t)); assert.ok(n[1].length >= n[0].length && n[2].length >= n[1].length && n[0].every((t) => n[2].includes(t)), id); } });
test('explain: no causes, no health, nothing about people in general', () => {
  const words = JSON.stringify(E.VIEWS), bad = words.match(/\b(cause[sd]?|causing|because of|proves?|patients?|disease|disorder|diagnos\w*|symptom\w*|abnormal|normal brain|healthy|treatment|therap\w*|people with|men and women|everyone’s brain|humans? (are|have|do))\b/gi) || []; assert.deepEqual(bad, []);
});
test('explain: next steps lead to views that exist, and papers have an address', () => { for (const [id, e] of all) { for (const [t, v] of e.next) { assert.match(t, /\.$/); assert.ok(!v || (views.includes(v) && v !== id), `${id} to ${v}`); } for (const c of e.cite || []) assert.ok(E.PAPERS[c], `${id} cites ${c}`); } for (const [who, what, doi] of Object.values(E.PAPERS)) { assert.match(who, /\(\d{4}\)\*?$/); assert.match(doi, /^10\.\d{4,}\/\S+$/); assert.ok(what.length > 20); } });
test('explain: where a clear answer isn’t good news, the words don’t pretend it is', () => { assert.match(E.VIEWS.score.mean.yes[0], /doesn’t/); assert.ok(!E.VIEWS.gaps.mean.yes); assert.ok(!E.VIEWS.types.mean.yes); });
