// Workspaces: several named canvases for each kind of recording, and sharing one as a file. Pure rules: nothing here touches the page.
// A workspace is where the modules are, how they're connected and set, the side panel's settings, and where the panels sit.
// A file never holds recording data, file names or folder paths, and nothing in one is ever run.
import { clean, untie } from './choices.js?v=23';
import { cleanFrom, isSource } from './cables.js?v=23';
import { RUN } from './lab.js?v=23';
import { restore } from './layout.js?v=23';

export const MOST = 20, KINDS = { neurons: 'neuron recordings', 'fmri+eeg': 'fMRI and EEG recordings', fmri: 'fMRI recordings', eeg: 'EEG recordings', mixed: 'neurons with a scan or EEG', lab: 'the simulation lab' };
const num = (a, b) => (v) => typeof v === 'number' && Number.isFinite(v) && v >= a && v <= b, flag = (v) => typeof v === 'boolean', one = (...all) => (v) => all.includes(v);
// The side panel's settings that mean the same in any recording. Groupings are left out: they hold names from the file
export const SETTINGS = { lo: num(0, 10), hi: num(0, 10), kind: one('correlation', 'partial'), density: num(2, 40), gsr: flag, eeg_lo: num(0, 1000), eeg_hi: num(0, 1000), reref: flag, evfrom: num(0.1, 5), evto: num(0.2, 10), evbase: one('0.2', '0.1', 'all', 'none'), evreject: num(0, 5000), motion: flag, lab_seconds: one(...RUN.seconds.all.map(String)), lab_dt: one(...RUN.dt.all.map(String)), lab_seed: num(...RUN.seed.all) };
export const PANELS = { side: one('left', 'right'), lists: one('left', 'right'), hidden: flag, bar: flag };
export const usualPanels = () => ({ side: 'left', lists: 'right', hidden: false, bar: true });
const only = (rules, raw) => Object.fromEntries(Object.entries(rules).filter(([k, ok]) => raw && typeof raw === 'object' && Object.hasOwn(raw, k) && ok(raw[k])).map(([k]) => [k, raw[k]]));
export const cleanSettings = (raw) => only(SETTINGS, raw), cleanPanels = (raw) => ({ ...usualPanels(), ...only(PANELS, raw) });
export const cleanName = (t) => String(t ?? '').replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, ' ').trim().slice(0, 40);

// What's wrong with some words, or ''. Files from other people are read as plain words, but these have no business in one
export function suspect(t) {
  if (/(https?|ftp|file|data|javascript|blob|mailto)\s*:|:\/\/|\bwww\.|\b[\w-]+\.(com|org|net|io|dev|edu|gov|co|ai|app|xyz|info|me|ly|uk|de)\b/i.test(t)) return 'a web address';
  if (/<\s*[a-z!/?]|&#|&[a-z]+;/i.test(t)) return 'HTML'; if (/=>|\$\{|\b(function|eval|import|require)\s*\(|\bon\w+\s*=|\{\s*\w+\s*:/i.test(t)) return 'code'; return '';
}
// Words that look like a file or a folder
export const private_ = (t, names = []) => /\.(nwb|edf|bdf|nii|gz|csv|tsv|txt|json|par|mat|h5|hdf5|py|js|html?|zip)\b/i.test(t) || /(^|[\s"'(])(~|\.{1,2})?[/\\][\w.-]|\b[a-z]:\\/i.test(t) || names.some((n) => { const b = n.split(/[/\\]/).pop().replace(/(\.\w{1,5})+$/, ''); return b.length > 2 && t.toLowerCase().includes(b.toLowerCase()); });

const ITEM = ['id', 'view', 'x', 'y', 'w', 'h', 'z', 'locked', 'shut', 'group', 'from', 'set'], TOP = ['neurobridge', 'version', 'name', 'for', 'items', 'groups', 'stack', 'settings', 'panels'], WORDS = ['title', 'note', 'xl'];
// A workspace as a file. names: what the open files are called, so they can be kept out. left: how many pieces of text were left out
export function toFile({ name, kind, layout, settings, panels }, names = []) {
  let left = 0; const keep = (t) => { if (suspect(t) || private_(t, names)) { left++; return false; } return true; };
  // Someone's own code goes along as it is, unless it names a file that's open here
  const items = layout.items.map((i) => { const set = untie(clean(i.set)); if (set.code && names.some((n) => { const b = n.split(/[/\\]/).pop().replace(/(\.\w{1,5})+$/, ''); return b.length > 2 && set.code.code.toLowerCase().includes(b.toLowerCase()); })) { left++; delete set.code; } if (set.style) { for (const k of WORDS) if (set.style[k] && !keep(set.style[k])) delete set.style[k]; if (!Object.keys(set.style).length) delete set.style; } const out = {}; for (const k of ITEM) if (k !== 'set' && i[k] !== undefined && i[k] !== null) out[k] = i[k]; return Object.keys(set).length ? { ...out, set } : out; });
  const groups = Object.fromEntries(Object.entries(layout.groups || {}).map(([g, n]) => [g, keep(n) ? n : `Group ${g.slice(1)}`])), title = cleanName(name);
  return { text: JSON.stringify({ neurobridge: 'workspace', version: 1, name: title && keep(title) ? title : 'Workspace', for: kind, items, groups, stack: layout.stack || [], settings: cleanSettings(settings), panels: cleanPanels(panels) }, null, 1), left };
}
const plain = (v) => v && typeof v === 'object' && !Array.isArray(v), equal = (a, b) => { if (a === b) return true; if (typeof a !== 'object' || typeof b !== 'object' || !a || !b || Array.isArray(a) !== Array.isArray(b)) return false; const k = Object.keys(a); return k.length === Object.keys(b).length && k.every((x) => Object.hasOwn(b, x) && equal(a[x], b[x])); };
// Reads a file someone was given. Every field has to be known and make sense, or the whole file is refused, with the reason.
export function fromFile(text, known) {
  const no = (t) => { throw new Error(t); }; if (typeof text !== 'string' || text.length > 3e5) no('That file is too big to be a workspace.'); let raw; try { raw = JSON.parse(text); } catch { no('That isn’t a workspace file.'); }
  if (!plain(raw) || raw.neurobridge !== 'workspace') no('That isn’t a NeuroBridge workspace file.'); if (raw.version !== 1) no('That workspace was made by a newer version of this page.');
  const strange = Object.keys(raw).find((k) => !TOP.includes(k)); if (strange) no(`Not opened: it has a part this page doesn’t know, “${strange.slice(0, 30)}”.`);
  const say = (t, where) => { if (typeof t !== 'string') no(`Not opened: ${where} should be words.`); const s = suspect(t); if (s) no(`Not opened: ${where} holds ${s}.`); return t; };
  say(raw.name, 'its name'); if (!Object.hasOwn(KINDS, raw.for)) no('Not opened: it doesn’t say what kind of recording it’s for.');
  if (!Array.isArray(raw.items) || raw.items.length > 64) no('Not opened: its list of modules makes no sense.');
  raw.items.forEach((i, n) => {
    const at = `module ${n + 1}`; if (!plain(i)) no(`Not opened: ${at} makes no sense.`); const odd = Object.keys(i).find((k) => !ITEM.includes(k)); if (odd) no(`Not opened: ${at} has a part this page doesn’t know, “${odd.slice(0, 30)}”.`);
    if (typeof i.view !== 'string' || !known.includes(i.view)) no(`Not opened: ${at} is a kind of module this page doesn’t have.`);
    const set = i.set ?? {}; if (!plain(set) || !equal(clean(set), set)) no(`Not opened: a setting of ${at} makes no sense.`); if (!equal(untie(set), set)) no(`Not opened: ${at} names something from a particular recording.`);
    for (const k of WORDS) if (set.style?.[k]) say(set.style[k], `the ${k === 'xl' ? 'axis label' : k} of ${at}`); if (i.from !== undefined && !equal(cleanFrom(i.from), i.from)) no(`Not opened: a cable of ${at} makes no sense.`);
  });
  if (raw.groups !== undefined && !plain(raw.groups)) no('Not opened: its groups make no sense.'); for (const n of Object.values(raw.groups || {})) say(n, 'a group’s name');
  const layout = restore({ items: raw.items.map((i) => ({ ...i, set: i.set ?? {} })), groups: raw.groups || {}, stack: raw.stack || [] }, known);
  for (const [n, i] of raw.items.entries()) { const o = layout.items[n], { set, ...rest } = i, { set: _, ...got } = o || {}; if (!o || !equal(rest, Object.fromEntries(Object.keys(rest).map((k) => [k, got[k]])))) no(`Not opened: the place, size or cables of module ${n + 1} make no sense.`); }
  if (!Array.isArray(raw.stack ?? []) || !equal(layout.stack, raw.stack ?? [])) no('Not opened: the order of its modules makes no sense.');
  for (const [part, rules, what] of [['settings', SETTINGS, 'a setting'], ['panels', PANELS, 'a panel']]) { const v = raw[part] ?? {}; if (!plain(v)) no(`Not opened: its ${part} make no sense.`); const bad = Object.entries(v).find(([k, x]) => !Object.hasOwn(rules, k) || !rules[k](x)); if (bad) no(`Not opened: ${what} makes no sense, “${bad[0].slice(0, 30)}”.`); }
  return { name: cleanName(raw.name) || 'Workspace', kind: raw.for, layout, settings: cleanSettings(raw.settings), panels: cleanPanels(raw.panels), code: layout.items.filter((i) => i.set.code).length, modules: layout.items.filter((i) => !isSource(i)).length, cables: layout.items.reduce((s, i) => s + Object.values(i.from || {}).filter((f) => f !== 'off').length, 0) };
}

// ------------------------------------------------------------ keeping them
// { kind: { now: id, list: [{ id, name, layout, settings, panels }] } }. The open one's layout is in the canvas's own storage until another is opened
export function cleanSpaces(raw, known) {
  const out = {}; if (plain(raw)) for (const k of Object.keys(KINDS)) { const s = Object.hasOwn(raw, k) ? raw[k] : null; if (!plain(s) || !Array.isArray(s.list)) continue; const list = []; for (const w of s.list.slice(0, MOST)) { if (!plain(w) || typeof w.id !== 'string' || !/^w\d{1,6}$/.test(w.id) || list.some((o) => o.id === w.id)) continue; const l = w.layout ? restore(w.layout, known) : null; list.push({ id: w.id, name: cleanName(w.name) || 'Workspace', layout: l, settings: cleanSettings(w.settings), panels: cleanPanels(w.panels) }); } if (list.length) out[k] = { now: list.some((w) => w.id === s.now) ? s.now : list[0].id, list }; }
  return out;
}
export const first = () => ({ now: 'w1', list: [{ id: 'w1', name: 'Main', layout: null, settings: {}, panels: usualPanels() }] });
export const newId = (s) => `w${1 + Math.max(0, ...s.list.map((w) => +w.id.slice(1)))}`;
export const newName = (s, t) => { let n = cleanName(t) || 'Workspace', k = 2; const all = s.list.map((w) => w.name); if (!all.includes(n)) return n; const base = n.replace(/ \d+$/, '').slice(0, 36); while (all.includes(n = `${base} ${k}`)) k++; return n; };
