// Modules people write themselves, and the chart builder. Their code only ever runs in the sandbox (sandbox.js), and only after
// someone on this computer has pressed Run on exactly that code. What comes back is data: it's drawn, and written as plain text.
import { niceTicks } from '../plot.js?v=25';
import { axes, esc, ink, line, num, styled, text } from './panels.js?v=25';
import { rgb } from './color.js?v=25';
import { createSandbox } from './sandbox.js?v=25';
import { BLANK, EXAMPLES, FORMS, MAKES, MOST, TAKES, cleanOwn, mark, nameOk, portOf } from './own.js?v=25';
import { custom, numbersOf } from './numbers.js?v=25';
import { train } from './neurons.js?v=25';
import { result } from './choices.js?v=25';

let S; export function connect(state) { S = state; }
const el = (t, p = {}, ...k) => { const n = Object.assign(document.createElement(t), p); n.append(...k); return n; }, plural = (k, one) => `${k.toLocaleString('en')} ${one}${k === 1 ? '' : 's'}`;
export const codeOf = (my) => my.own.code || BLANK;
export const eegKey = (my) => `eeg|one|${my.elec}`;

// ------------------------------------------------------------ what goes in
// Only what's plugged in, copied. Gives { values, print } or { why } when something is missing or not ready
function gather(my) {
  const own = codeOf(my), values = {}, print = [];
  for (const [name, t] of own.ins) {
    const port = portOf(own.ins, name); if (!my.on(port)) return { why: `Nothing is plugged into “${name}”.` };
    if (t === 'numbers') { const u = my.up(port), v = u && numbersOf(u, my.own.picks?.[port] || 1); if (!v) return { why: u ? `“${name}” has nothing to give yet.` : `Nothing is plugged into “${name}”.`, wait: !!u }; if (v.kind === 'grid') values[name] = { $grid: [v.rows, v.cols], numbers: v.numbers }; else values[name] = Object.fromEntries(v.columns.map((c) => [c.name, c.numbers || c.words])); print.push(printOf(v)); continue; }
    if (t === 'spikes') { const s = train(my.unit, my); values[name] = Float64Array.from(s, (v) => v * S.info.neu.tick); print.push(['s', my.unit, s.length, s[0], s.at?.(-1), my.stretch]); }
    else if (t === 'trains') { values[name] = S.info.neu.names.map((_, u) => Float64Array.from(train(u, my), (v) => v * S.info.neu.tick)); print.push(['a', S.info.neu.ticks.length, S.info.neu.ticks[7], S.info.neu.ticks.at(-1), my.stretch]); }
    else if (t === 'trials') { const T = my.res?.neu?.trials; if (!T) return { why: `This recording has no trials for “${name}”.` }; values[name] = { start: Float64Array.from(T.start), stop: Float64Array.from(T.stop), kind: Array.from(T.cond, (c) => T.labels[c]), names: [...T.labels] }; print.push(['t', T.start.length, T.start[1], T.labels, my.stretch]); }
    else if (t === 'fmri') { const f = my.res?.fmri; if (!f) return { wait: true, why: 'Working…' }; const m = f.ts.shape[1]; values[name] = { signal: Float64Array.from(f.ts.subarray(my.region * m, (my.region + 1) * m)), step: f.tr }; print.push(['f', my.region, my.recs.fmri.key]); }
    else { const e = result(my, eegKey(my)); if (!e) return { wait: true, why: 'Working…' }; if (e.failed) return { why: e.failed }; values[name] = { signal: Float64Array.from(e.x), rate: e.fs }; print.push(['e', my.elec, my.recs.eeg.key]); }
  }
  return { values, print: JSON.stringify(print) };
}
const prints = new WeakMap(); let printed = 0; const printOf = (v) => { const k = v.columns || v.numbers; if (v.own) return v.own; if (!prints.has(k)) { let h = 0; const add = (a) => { const s = Math.max(1, Math.floor(a.length / 5000)); for (let i = 0; i < a.length; i += s) { const x = typeof a[i] === 'string' ? a[i].length * 7 + a[i].charCodeAt(0) : a[i] || 0; h = (h * 31 + x * 1e3) % 1e15; } h += a.length; }; v.kind === 'grid' ? add(v.numbers) : v.columns.forEach((c) => { add(c.numbers || c.words); h += c.name.length; }); prints.set(k, h); } return prints.get(k); };
export const wants = (my) => codeOf(my).ins.some(([, t]) => t === 'eeg') && my.on('eeg') && my.elec >= 0;

// ------------------------------------------------------------- running it
const TRUST = 'neurobridge.approved.v1';
export function createOwn({ cards, told, wrap }) {
  const results = new Map(), marks = new Map(); let box = null, busy = null, queue = [], ok = new Set(); try { const v = JSON.parse(localStorage.getItem(TRUST)); if (Array.isArray(v)) ok = new Set(v.filter((x) => typeof x === 'string' && /^[0-9a-f]{64}$/.test(x)).slice(-300)); } catch { /* none yet */ }
  const key = (own) => JSON.stringify([own.code, own.ins, own.outs]), of = (id) => { let r = results.get(id); if (!r) results.set(id, r = { state: 'new', out: null, text: '', error: null, print: null, ms: 0 }); return r; };
  // Has exactly this code been run here before? Worked out once for each version
  function known(own) { const k = key(own); if (!marks.has(k)) { marks.set(k, null); mark(own).then((h) => { marks.set(k, h); told(); }); } const h = marks.get(k); return h ? ok.has(h) : null; }
  async function next() {
    if (busy || !queue.length) return; const { id, own, values, print } = queue.shift(), r = of(id); box ??= createSandbox({ url: new URL('../../../workbench/sandbox.html?v=25', import.meta.url).href, wrap });
    const job = box.start({ code: own.code, inputs: values, outs: own.outs, seconds: own.seconds || 10 }); busy = { id, job, print }; r.state = 'running'; told(id); const d = await job.done; busy = null; Object.assign(r, { print, ms: d.ms || 0, text: d.text || '', stale: false, out: d.out || null, error: d.error || null, state: d.stopped ? 'stopped' : d.error ? 'error' : 'done' }); told(id, true); next();
  }
  return {
    results, of, known,
    // After any change: work out again what's been approved and whose inputs moved. Nothing else ever starts by itself
    look() {
      const here = new Set(); for (const c of cards()) { const { id } = c, my = c.my, own = codeOf(my), r = of(id); here.add(id); if (!my.own.code || known(own) !== true) { if (r.code !== key(own)) { Object.assign(r, { code: key(own), state: 'new', out: null, text: '', error: null, print: null }); told(id); } continue; }
        const g = gather(my); r.why = g.why || ''; if (!g.values) { if (!g.wait && r.out) Object.assign(r, { out: null, state: 'new' }); r.stale = true; continue; } const print = `${key(own)}|${g.print}`; if (r.print === print || (busy?.id === id && busy.print === print) || queue.some((q) => q.id === id && q.print === print)) continue; if (r.state === 'stopped' && r.held === print) continue;
        r.code = key(own); r.stale = true; queue = queue.filter((q) => q.id !== id); if (busy?.id === id) busy.job.stop(); queue.push({ id, own, values: g.values, print }); r.state = 'waiting'; r.held = print; r.began = r.pressed ? -1e9 : performance.now(); r.pressed = false; }
      for (const id of [...results.keys()]) if (!here.has(id)) { if (busy?.id === id) busy.job.stop(); queue = queue.filter((q) => q.id !== id); results.delete(id); } next();
    },
    // Pressing Run is what approves code, and only exactly this code
    async run(id, own) { const h = await mark(own); marks.set(key(own), h); ok.add(h); try { localStorage.setItem(TRUST, JSON.stringify([...ok].slice(-300))); } catch { /* it's asked again next time */ } const r = of(id); r.print = r.held = null; r.state = 'waiting'; r.pressed = true; r.began = -1e9; },
    stop(id) { const r = of(id); queue = queue.filter((q) => q.id !== id); if (busy?.id === id) busy.job.stop(); else r.state = 'stopped'; told(id); },
    why: (my) => gather(my).why || '',
  };
}

// --------------------------------------------------------------- the editor
export function customPanel(card, body, bar) {
  const { my } = card, { id } = card, seg = el('div', { className: 'seg', role: 'group', ariaLabel: 'Module shows' }, ...[['picture', 'Code'], ['values', 'Result']].map(([k, t]) => { const b = el('button', { type: 'button', textContent: t, onclick: () => my.act.set({ page: k === 'picture' ? null : k }) }); b.dataset.k = k; return b; }));
  const gutter = el('pre', { className: 'lines', ariaHidden: 'true' }), area = el('textarea', { className: 'code', spellcheck: false, autocapitalize: 'off', autocomplete: 'off', wrap: 'off', maxLength: MOST.code, ariaLabel: `Python code of ${card.name}. Tab makes a space. Press Escape, then Tab, to leave.` }), warn = el('p', { className: 'unread', hidden: true }), said = el('div', { className: 'told', role: 'status' }), go = el('button', { type: 'button', className: 'btn run', textContent: 'Run' }), pick = el('select', { ariaLabel: 'Examples' }), time = el('select', { ariaLabel: 'Stop it after' }, ...[5, 10, 30, 60].map((s) => new Option(`${s} s`, s)));
  const lists = el('details', { className: 'puts' }), sum = el('summary'), ins = el('div', { className: 'put' }), outs = el('div', { className: 'put' }); lists.append(sum, el('h3', { textContent: 'What goes in' }), ins, el('h3', { textContent: 'What comes out' }), outs);
  const editor = el('div', { className: 'editor' }, gutter, area), write = el('div', { className: 'own-code' }, el('div', { className: 'acts' }, go, el('label', {}, 'Stop after ', time), pick), warn, lists, editor, said)          /* Run is at the top, so nothing above it can appear and push it out from under a press */, show = el('div', { className: 'links own-result', hidden: true }); bar.append(seg); body.append(write, show);
  let draft = null, asked = false;          // asked: they've typed in it here, so it's theirs
  const now = () => ({ ...codeOf(my), ...(draft !== null && { code: draft }) }), changed = () => JSON.stringify(now()) !== JSON.stringify(codeOf(my)), save = (patch = {}) => { const v = cleanOwn({ ...now(), ...patch }); draft = null; if (v) my.act.set({ code: v }); return v; };
  const number = () => { const n = area.value.split('\n').length, bad = S.own.of(id).error?.line; gutter.replaceChildren(...Array.from({ length: n }, (_, k) => el('span', { textContent: `${k + 1}\n`, className: k + 1 === bad && !changed() ? 'bad' : '' }))); gutter.scrollTop = area.scrollTop; };
  let leave = false; area.onkeydown = (e) => { e.stopPropagation(); if (e.key === 'Escape') { leave = true; return; } if (e.key === 'Tab' && !leave && !e.shiftKey) { e.preventDefault(); area.setRangeText('    ', area.selectionStart, area.selectionEnd, 'end'); area.oninput(); } else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); go.click(); } else if (e.key === 'Enter') { const at = area.value.slice(0, area.selectionStart), l = at.slice(at.lastIndexOf('\n') + 1), pad = l.match(/^ */)[0] + (/:\s*(#.*)?$/.test(l) ? '    ' : ''); if (pad) { e.preventDefault(); area.setRangeText(`\n${pad}`, area.selectionStart, area.selectionEnd, 'end'); area.oninput(); } } leave = false; };
  area.oninput = () => { draft = area.value; asked = true; number(); status(); }; area.onscroll = () => { gutter.scrollTop = area.scrollTop; }; area.onchange = () => { if (changed()) save(); };
  // Approved code can start by itself, so a press in the first moment was meant for Run, not Stop
  go.onclick = async () => { const r = S.own.of(id); if (['running', 'waiting'].includes(r.state)) return performance.now() - r.began < 900 ? undefined : S.own.stop(id); if (r.state !== 'running') { const v = changed() || !my.own.code ? cleanOwn(now()) : codeOf(my); if (!v) return; await S.own.run(id, v); draft = null; if (JSON.stringify(my.own.code) !== JSON.stringify(v)) my.act.set({ code: v }); S.own.look(); status(); } };
  time.onchange = () => save({ seconds: +time.value });
  pick.onchange = () => { const e = EXAMPLES[+pick.value]; pick.value = ''; if (!e) return; draft = null; my.act.set({ code: cleanOwn({ ...e.own, ...(codeOf(my).seconds && { seconds: codeOf(my).seconds }) }) }); };
  function rows(box, which, kinds, most) {
    const own = now(), list = own[which], other = own[which === 'ins' ? 'outs' : 'ins'], put = (l) => save({ [which]: l });
    box.replaceChildren(...list.map(([name, kind], k) => { const i = el('input', { type: 'text', value: name, maxLength: 30, ariaLabel: `Name of ${which === 'ins' ? 'input' : 'output'} ${k + 1}` }), t = el('select', { ariaLabel: 'Kind' }, ...Object.entries(kinds).map(([v, q]) => new Option(q.t, v))), no = el('small', { className: 'bad' }); t.value = kind; i.onkeydown = (e) => e.stopPropagation();
      i.onchange = () => { const v = i.value.trim(); if (!nameOk(v)) no.textContent = 'Use letters, numbers and _, starting with a letter.'; else if ([...list.filter((_, j) => j !== k), ...other].some(([m]) => m === v)) no.textContent = 'That name is taken.'; else put(list.map((p, j) => (j === k ? [v, kind] : p))); };
      t.onchange = () => { const l = list.map((p, j) => (j === k ? [name, t.value] : p)); if (!cleanOwn({ ...own, [which]: l })) { no.textContent = 'There’s already an input of that kind.'; t.value = kind; return; } put(l); }; return el('div', {}, i, t, el('button', { type: 'button', textContent: '×', title: `Remove ${name}`, ariaLabel: `Remove ${name}`, disabled: which === 'outs' && list.length < 2, onclick: () => put(list.filter((_, j) => j !== k)) }), el('small', { textContent: kinds[kind].as }), no); }),
    ...(list.length < most ? [el('button', { type: 'button', className: 'btn', textContent: which === 'ins' ? 'Add an input' : 'Add an output', onclick: () => { const all = [...list, ...other].map(([m]) => m), n = (b) => { let v = b, q = 2; while (all.includes(v)) v = `${b}${q++}`; return v; }, free = which === 'ins' ? ['numbers'].concat(Object.keys(TAKES)).find((t) => cleanOwn({ ...own, ins: [...list, [n('data'), t]] })) : 'columns'; if (free) put([...list, [n(which === 'ins' ? 'data' : 'result'), free]]); } })] : []));
  }
  function status() {
    const r = S.own.of(id), own = codeOf(my), run = ['running', 'waiting'].includes(r.state), is = S.own.known(now()), need = S.own.why(my); go.textContent = run ? 'Stop' : 'Run'; go.disabled = !run && !!need; const strange = !!my.own.code && is === false && !changed() && !asked;
    warn.hidden = !strange; warn.textContent = 'This code hasn’t run on this computer yet. If someone gave it to you, read it before you press Run. It runs closed in: it sees only what’s plugged in, and can’t reach the internet, your files or this page. But its answers could still be wrong.';
    said.classList.toggle('bad', !run && !!r.error && !changed()); said.textContent = run ? (r.state === 'waiting' ? 'Starting…' : 'Running…') : need ? `${need} It can’t run without it.` : changed() ? 'Changed since it last ran.' : r.state === 'stopped' ? 'Stopped.' : r.error ? `${r.error.line ? `Line ${r.error.line}: ` : ''}${r.error.says}` : r.state === 'done' ? `Done in ${r.ms < 1000 ? `${Math.round(r.ms)} ms` : `${num(r.ms / 1000, 1)} s`}. Gave ${r.out.map((o) => o.name).join(', ')}.` : is ? 'Ready.' : 'Not run yet.';
    if (r.text && !run) said.append(el('pre', { textContent: r.text, tabIndex: 0 })); number(); void own;
  }
  function table(o) {
    if (o.kind === 'number') return [el('p', { className: 'big', textContent: String(+o.number.toPrecision(6)) })]; if (o.kind === 'grid') return [el('p', { textContent: `${o.rows.toLocaleString('en')} rows and ${o.cols.toLocaleString('en')} columns. Plug it into a Chart to see it.` })];
    const m = (o.columns[0].numbers || o.columns[0].words).length, few = Math.min(m, 12), t = el('table', {}, el('thead', {}, el('tr', {}, ...o.columns.slice(0, 6).map((c) => el('th', { scope: 'col', textContent: c.name })))), el('tbody', {}, ...Array.from({ length: few }, (_, k) => el('tr', {}, ...o.columns.slice(0, 6).map((c) => { const v = (c.numbers || c.words)[k]; return el('td', { textContent: typeof v === 'number' ? (Number.isFinite(v) ? String(+v.toPrecision(5)) : '–') : v }); })))));
    return [el('div', { className: 'scroll' }, t), el('p', { className: 'side-note', textContent: `${plural(m, 'row')}${m > few ? `, the first ${few} shown` : ''}${o.columns.length > 6 ? `, and ${o.columns.length} columns` : ''}.` })];
  }
  return {
    always() {
      const own = codeOf(my), v = my.page === 'values', r = S.own.of(id); [...seg.children].forEach((b) => b.setAttribute('aria-pressed', b.dataset.k === my.page)); write.hidden = v; show.hidden = !v; if (draft === null && area.value !== own.code) area.value = own.code; time.value = own.seconds || 10; sum.textContent = `In: ${own.ins.map(([n]) => n).join(', ') || 'nothing'}. Out: ${own.outs.map(([n]) => n).join(', ')}`;
      if (!lists.contains(document.activeElement) || document.activeElement.tagName !== 'INPUT') { rows(ins, 'ins', TAKES, MOST.ins); rows(outs, 'outs', MAKES, MOST.outs); } const D = S.res || {}; pick.replaceChildren(new Option('Examples…', ''), ...EXAMPLES.map((e, k) => { const o = new Option(e.name, k); o.title = e.about; o.disabled = e.needs === 'spikes' ? !D.neu : e.needs === 'trials' ? !D.neu?.trials : e.needs === 'eeg' ? !D.eeg : e.needs === 'fmri' ? !D.fmri : false; return o; })); status();
      if (v) show.replaceChildren(...(r.out && !r.stale ? r.out.flatMap((o) => [el('h3', { textContent: o.name }), ...table(o)]) : [el('p', { textContent: r.error ? said.textContent : 'Nothing yet. Press Run on the Code side.' })]));
    }, full() {}, draw: null, png() { throw new Error('Plug it into a Chart, and save a picture of that.'); }, gone() {},
  };
}

// --------------------------------------------------------- the chart builder
export const source = (my) => { const u = my.up('num1'); return u ? numbersOf(u, my.own.picks?.num1 || 1) : null; };
const isNum = (c) => !!c?.numbers, inOrder = (a) => { let down = 0; for (let i = 1; i < a.length; i++) down += a[i] < a[i - 1]; return down <= a.length / 20; };          // a line through values that jump about is only a tangle
// What it draws: the chosen columns, or sensible ones when nothing has been chosen
export function plan(my) {
  const t = source(my); if (!t) return null; const c = my.own.chart || {}; if (t.kind === 'grid') return { t, form: 'heat' }; const named = (n) => t.columns.find((k) => k.name === n), nums = t.columns.filter(isNum), form = c.form && c.form !== 'heat' ? c.form : t.columns.length === 1 ? 'hist' : isNum(t.columns[0]) ? (inOrder(t.columns[0].numbers) ? 'line' : 'dots') : 'bars', y = isNum(named(c.y)) ? named(c.y) : form === 'hist' ? nums[0] : nums.find((k) => k !== t.columns[0]) || nums[0], x = form === 'hist' ? null : named(c.x) || (t.columns[0] !== y ? t.columns[0] : null), by = named(c.by) || null;
  return { t, form, x, y, by: by && [...new Set(by.words || Array.from(by.numbers.slice(0, 2000), String))].length <= 8 ? by : null, many: by && !by.words };
}
const TONES = () => [ink.neu, ink.fmri, ink.trial, ink.eeg, ink.model, ink.mate, ink.ink, ink.t2];
function bounds(list) { let lo = Infinity, hi = -Infinity; for (const v of list) if (Number.isFinite(v)) { if (v < lo) lo = v; if (v > hi) hi = v; } return lo > hi ? [0, 1] : lo === hi ? [lo - 0.5, hi + 0.5] : [lo, hi]; }
const short = (v) => (Math.abs(v) >= 1e5 || (v && Math.abs(v) < 1e-3) ? v.toExponential(1) : String(+v.toPrecision(4))).replace('-', '−');
export const chart = {
  box: (w, h) => ({ l: 54, r: w - 16, t: 20, b: h - 34 }),
  draw(g, w, h) {
    const p = plan(this.my), b = this.box(w, h); if (!p) return text(g, 'Plug some numbers in', w / 2, h / 2, { align: 'center' }); this.at = [];
    if (p.form === 'heat') {
      const { rows, cols, numbers } = p.t, [lo, hi] = bounds(numbers), two = lo < 0 && hi > 0, most = Math.max(-lo, hi), pic = document.createElement('canvas'); pic.width = cols; pic.height = rows; const q = pic.getContext('2d'), im = q.createImageData(cols, rows); for (let k = 0; k < numbers.length; k++) { const v = numbers[k], c = Number.isFinite(v) ? (two ? rgb('div', v / most) : rgb('amt', (v - lo) / (hi - lo))) : [0, 0, 0]; im.data.set([c[0], c[1], c[2], Number.isFinite(v) ? 255 : 0], k * 4); } q.putImageData(im, 0, 0);
      g.imageSmoothingEnabled = false; g.drawImage(pic, b.l, b.t, b.r - b.l, b.b - b.t); axes(g, b, niceTicks(0, cols, 5), niceTicks(0, rows, 5), short, short, 'column', (v) => b.l + v / cols * (b.r - b.l), (v) => b.t + v / rows * (b.b - b.t)); text(g, `row. ${short(two ? -most : lo)} to ${short(two ? most : hi)}`, 4, 9); return;
    }
    if (!p.y) return text(g, 'There are no numbers here to draw', w / 2, h / 2, { align: 'center' }); const Y0 = p.y.numbers, tones = TONES(), names = p.by ? [...new Set(p.by.words || Array.from(p.by.numbers, String))] : [''], of = (i) => (p.by ? names.indexOf(String((p.by.words || p.by.numbers)[i])) : 0);
    if (p.form === 'hist') {
      const [lo, hi] = bounds(Y0), n = Math.max(5, Math.min(60, Math.round(Math.sqrt(Y0.length) * 1.2))), c = names.map(() => new Float64Array(n)); Y0.forEach((v, i) => { if (Number.isFinite(v)) c[of(i)][Math.min(n - 1, Math.floor((v - lo) / (hi - lo) * n))]++; }); const top = Math.max(...c.map((k) => Math.max(...k))) * 1.05 || 1, X = (v) => b.l + (v - lo) / (hi - lo) * (b.r - b.l), Y = (v) => b.b - v / top * (b.b - b.t); axes(g, b, niceTicks(lo, hi, Math.max(3, w / 90)), niceTicks(0, top, 4), short, short, p.y.name, X, Y); text(g, 'how many', 4, 9);
      c.forEach((k, j) => { g.fillStyle = tones[j]; g.globalAlpha = names.length > 1 ? 0.55 : 1; k.forEach((v, i) => g.fillRect(X(lo + (hi - lo) * i / n) + 0.5, Y(v), Math.max(1, (b.r - b.l) / n - 1), b.b - Y(v))); }); g.globalAlpha = 1; return;
    }
    const wordy = p.x?.words, places = wordy ? [...new Set(p.x.words)] : null, XV = wordy ? Float64Array.from(p.x.words, (v) => places.indexOf(v)) : p.x ? p.x.numbers : Float64Array.from(Y0, (_, i) => i); let [x0, x1] = wordy || p.form === 'bars' && !p.x ? [-0.5, (places?.length || Y0.length) - 0.5] : bounds(XV), [y0, y1] = bounds(Y0); if (p.form === 'bars') { y0 = Math.min(0, y0); y1 = Math.max(0, y1); if (!wordy) { const s = (x1 - x0) / Math.max(1, XV.length - 1) / 2; x0 -= s; x1 += s; } } const pad = (y1 - y0) * 0.05; if (!(p.form === 'bars' && y0 === 0)) y0 -= pad; y1 += pad;
    const X = (v) => b.l + (v - x0) / (x1 - x0) * (b.r - b.l), Y = (v) => b.b - (v - y0) / (y1 - y0) * (b.b - b.t), skip = wordy ? Math.ceil(places.length * 60 / (b.r - b.l)) : 1; axes(g, b, wordy ? places.map((_, i) => i).filter((i) => i % skip === 0) : niceTicks(x0, x1, Math.max(3, w / 90)), niceTicks(y0, y1, 4), wordy ? (i) => places[i].slice(0, 12) : short, short, wordy ? '' : p.x?.name || 'row', X, Y); text(g, p.y.name, 4, 9, { max: w - 20 });
    const wide = Math.max(1, (b.r - b.l) / (wordy ? places.length : XV.length) / names.length * 0.8);
    names.forEach((_, j) => { const pts = []; Y0.forEach((v, i) => { if (of(i) === j) pts.push(Number.isFinite(v) && Number.isFinite(XV[i]) ? [X(XV[i]), Y(v), i] : null); }); g.fillStyle = tones[j]; if (p.form === 'line') { let run = []; for (const q of [...pts, null]) { if (q) run.push(q); else { if (run.length > 1) line(g, run, tones[j]); else if (run.length) g.fillRect(run[0][0] - 1.5, run[0][1] - 1.5, 3, 3); run = []; } } } else if (p.form === 'dots') { g.globalAlpha = pts.length > 600 ? 0.4 : 0.85; for (const q of pts) if (q) { g.beginPath(); g.arc(q[0], q[1], pts.length > 2000 ? 1.4 : 2.6, 0, 7); g.fill(); } g.globalAlpha = 1; } else for (const q of pts) if (q) g.fillRect(q[0] - wide * names.length / 2 + j * wide, Math.min(q[1], Y(0)), wide, Math.abs(Y(0) - q[1])); for (const q of pts) if (q && this.at.length < 20000) this.at.push(q); });
  },
  hover(x, y) { const p = plan(this.my); if (!p || !this.at?.length) return null; let b = null, d = 400; for (const q of this.at) { const e = (q[0] - x) ** 2 + (q[1] - y) ** 2; if (e < d) { d = e; b = q; } } if (!b) return null; const v = (c) => { const k = (c.numbers || c.words)[b[2]]; return esc(typeof k === 'number' ? short(k) : k); }; return [p.x, p.y, p.by].filter(Boolean).map((c) => `${esc(c.name)}: <b>${v(c)}</b>`).join('<br>'); },
};
export function chartBar(my) {
  const box = el('div', { className: 'bar-in chart-bar' }), sel = (label) => { const s = el('select', { ariaLabel: label, title: label }); return s; }, form = sel('Chart style'), x = sel('Across'), y = sel('Up'), by = sel('Color by'); box.append(form, x, y, by); const put = (k, v) => { const c = { ...my.own.chart }; if (v) c[k] = v; else delete c[k]; my.act.set({ chart: Object.keys(c).length ? c : null }); }; for (const [k, s] of [['form', form], ['x', x], ['y', y], ['by', by]]) s.onchange = () => put(k, s.value);
  box.sync = () => { const p = plan(my), c = my.own.chart || {}, fill = (s, list, v) => { s.replaceChildren(...list.map(([t, k]) => new Option(t, k))); s.value = v ?? ''; }; const cols = p?.t.columns || []; box.hidden = !p || p.form === 'heat'; if (box.hidden) return; fill(form, Object.entries(FORMS).filter(([k]) => k !== 'heat').map(([k, t]) => [t, k]), p.form); x.hidden = p.form === 'hist'; fill(x, [['Across: usual', ''], ...cols.map((k) => [`Across: ${k.name}`, k.name])], cols.some((k) => k.name === c.x) ? c.x : ''); fill(y, [[p.form === 'hist' ? 'Of: usual' : 'Up: usual', ''], ...cols.filter(isNum).map((k) => [`${p.form === 'hist' ? 'Of' : 'Up'}: ${k.name}`, k.name])], cols.some((k) => k.name === c.y) ? c.y : ''); fill(by, [['One color', ''], ...cols.map((k) => [`Color: ${k.name}`, k.name])], cols.some((k) => k.name === c.by) ? c.by : ''); };
  return box;
}
export function chartFoot(my) { const p = plan(my), box = el('span', { className: 'nets' }); if (!p) return ''; const u = my.up('num1'); if (p.by) { const tones = TONES(); [...new Set(p.by.words || Array.from(p.by.numbers, String))].forEach((n, i) => box.append(el('span', {}, Object.assign(el('i', { className: 'key' }), { style: `background:${tones[i]}` }), n))); } else box.append(el('span', { textContent: p.t.kind === 'grid' ? `${p.t.rows} by ${p.t.cols}` : plural((p.t.columns[0].numbers || p.t.columns[0].words).length, 'row') })); if (custom(u) && my.style?.sure === 'mark') box.append(el('b', { className: 'unchecked', textContent: 'Custom, not checked by us' })); return box; }

// ------------------------------------------------------------------ in words
const NOTE = 'Someone wrote this code themselves, so nobody here has checked what it does, how sure it is, or how often it’s wrong. ';
export function verdict(id, my, answer) {
  if (id === 'custom') { const r = S.own.of(my.act.card.id); return answer('own', r.state === 'done' ? `It gave ${r.out.map((o) => o.name).join(', ')}.` : r.error ? 'It stopped with an error.' : 'It hasn’t given anything yet.', `${NOTE}It ran closed in, with only what’s plugged into it.`); }
  const u = my.up('num1'), p = plan(my); if (!p) return answer('off', 'Nothing to draw yet.', 'Plug the numbers side of another module into it.'); if (custom(u)) return answer('own', 'It draws numbers from someone’s own code.', `${NOTE}The chart only draws them.`); return answer('raw', `The numbers from ${u.act.card.name}, drawn as they are.`, 'A chart adds no test of its own. For how sure they are, see the module they come from. Choosing columns until something looks good makes luck look real.');
}
// The same in Python, for the exported script. It's switched off: running someone's code outside the sandbox gives it the whole computer
export function script(cards, py, own) {
  if (!cards.length) return ''; const order = [], visit = (c) => { if (order.includes(c)) return; for (const [n] of codeOf(c.my).ins) { const u = c.my.up(portOf(codeOf(c.my).ins, n)); if (u?.view === 'custom' && cards.includes(u.act.card)) visit(u.act.card); } order.push(c); }; cards.forEach(visit); const v = (c) => `made_${c.id.replace('-', '_')}`;
  const give = (c, name, t) => { const my = c.my, cut = my.stretch, times = (u) => `spike_times(${u}${cut ? `, ${cut[0]}, ${cut[1]}` : ''})`; if (t === 'spikes') return times(my.unit); if (t === 'trains') return `[${times('u')} for u in range(${S.info.neu.names.length})]`; if (t === 'eeg') return `(lambda q: {"signal": np.asarray(q["x"], float), "rate": q["fs"]})(s.series(${my.elec}, ${py(own(my))}))`; if (t === 'fmri') return `{"signal": np.asarray(s.analyze(**${py(own(my))})["fmri"]["ts"][${my.region}], float), "step": r["fmri"]["tr"]}`; if (t === 'trials') return `(lambda t: {"start": t["start"], "stop": t["stop"], "kind": [t["labels"][k] for k in t["cond"]], "names": t["labels"]})(s.analyze(**${py(own(my))})["neu"]["trials"])`;
    const port = portOf(codeOf(my).ins, name), u = my.up(port), k = (my.own.picks?.[port] || 1) - 1; if (u?.view === 'custom') return `as_input(${v(u.act.card)}, ${k})`; const q = u && numbersOf(u, 1); if (!q) return 'None'; const list = (a) => `np.array([${Array.from(a, (x) => (Number.isFinite(x) ? +x.toPrecision(12) : 'np.nan')).join(', ')}])`; return q.kind === 'grid' ? (q.numbers.length > 20000 ? 'None   # too big to write here' : `${list(q.numbers)}.reshape(${q.rows}, ${q.cols})`) : `{${q.columns.map((x) => `${py(x.name)}: ${x.numbers ? list(x.numbers) : py(x.words)}`).join(', ')}}`; };
  return `\n# ------------------------------------------------------------- modules people wrote themselves. Custom, not checked by us.\n# On the page this code runs closed in. Here it would run with everything your account can do, so it's switched off.\n# Read it first. Then change False to True to run it.\nRUN_CUSTOM = False\nif RUN_CUSTOM:\n    import numpy as np\n    from neurobridge import custom\n\n    def spike_times(u, a=0.0, b=1e12):\n        t = np.rint(s.neu["units"][u]["spikes"] / 1e-5) * 1e-5\n        return t[(t >= a) & (t < b)]\n\n    def as_input(made, k):\n        o = made["out"][k]\n        if o["kind"] == "grid":\n            return o["numbers"].reshape(o["rows"], o["cols"])\n        return {o["name"]: np.array([o["number"]])} if o["kind"] == "number" else {c["name"]: c.get("numbers", c.get("words")) for c in o["columns"]}\n\n${order.map((c) => { const o = codeOf(c.my); return `    # ${c.name.replace(/[\r\n]+/g, ' ')}\n    ${v(c)} = custom.run(${py(o.code)}, {${o.ins.map(([n, t]) => `${py(n)}: ${give(c, n, t)}`).join(', ')}}, ${py(o.outs)})\n    print(${py(c.name)}, ${v(c)}["text"] or ${v(c)}["error"] or "done")\n`; }).join('\n')}`;
}
export const colsText = (o) => (o.kind === 'grid' ? 'grid' : o.columns.map((c) => c.name).join(', '));
