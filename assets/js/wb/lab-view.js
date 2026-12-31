// The simulation lab on the page: runs what's on the canvas in its own worker, and draws the Neuron, Group of neurons, Input
// and Synapse modules. The rules are in lab.js. What the recorder keeps goes to Python as a recording (python/neurobridge/lab.py).
import { niceTicks } from '../plot.js?v=26';
import { axes, clock, ink, line, marker, num, styled, text } from './panels.js?v=26';
import { CELL, LINK, MODULES, countOf, isPart, kindOf, numbers, planOf, shown, tooBig, valueOf } from './lab.js?v=26';

let S; export function connect(state) { S = state; }
export { isPart };
const el = (t, p = {}, ...k) => { const n = Object.assign(document.createElement(t), p); n.append(...k); return n; }, low = (t) => (/^(Hodgkin|Izhi)/.test(t) ? t : t[0].toLowerCase() + t.slice(1));
export const kindName = (my) => MODULES[my.view][kindOf(my.view, my.own.lab)].name;
export const about = (my) => (my.view === 'pop' ? `${countOf('pop', my.own.lab)}, ${low(kindName(my))}` : low(kindName(my)));
export const gives = (my) => ({ cell: 'its spikes', pop: 'its spikes', input: `a ${low(kindName(my))}`, synapse: `the ${low(kindName(my))} synapse` })[my.view];

// ---------------------------------------------------------------- running it
// cards(): the modules. load(plan, found): gives Python what was recorded. told(): something about the run changed
export function createLab({ cards, name, settings, load, told }) {
  let worker = null, turn = 0, key = null; const lab = { busy: false, done: 0, error: '', notes: [], out: null, plan: null, at: {}, from: [], fed: [] };
  const start = () => { worker = new Worker(new URL('./lab-worker.js?v=26', import.meta.url), { type: 'module' }); worker.onerror = () => { lab.busy = false; lab.error = 'The simulator could not start. Reload the page.'; told(); }; };
  const run = (id, plan) => new Promise((ok, no) => { if (!worker) start(); worker.onmessage = ({ data: m }) => { if (m.id !== turn) return; if (m.error) no(new Error(m.error)); else if (m.groups) ok(m); else { lab.done = m.done; if (lab.busy) told(true); } }; worker.postMessage({ id, plan }); });
  async function go(force) {
    const p = planOf(cards().map((c) => c.item), (i) => name(i.id), settings()), k = JSON.stringify(p.plan); if (k === key && !force) return; key = k; const mine = ++turn; Object.assign(lab, p, { done: 0 });
    const why = tooBig(p.plan); if (why) { Object.assign(lab, { busy: false, error: why, out: null, notes: [] }); return told(); }
    lab.busy = true; lab.error = ''; const slow = setTimeout(() => mine === turn && told(), 150);          // quick ones finish before anyone could read "Simulating"
    try {
      const out = p.plan.groups.length ? await run(mine, p.plan) : { groups: [], given: [], weights: [], notes: [], every: 0.5 }; if (mine !== turn) return; const full = out.groups.findIndex((g) => g.full); if (full >= 0) throw new Error(`${p.plan.groups[full].name} fires far too often to keep up with. Give it less input.`);
      await load(p.plan, out.groups.map((g) => [Array.from(g.step), Array.from(g.who)]), () => { if (mine !== turn) return false; Object.assign(lab, { out, notes: out.notes, busy: false }); return true; });
    } catch (e) { if (mine === turn) Object.assign(lab, { error: e.message, out: null, busy: false }); } finally { clearTimeout(slow); if (mine === turn) told(); }
  }
  return Object.assign(lab, { go, stop() { turn++; key = null; worker?.terminate(); worker = null; Object.assign(lab, { busy: false, error: '', notes: [], out: null, plan: null }); } });
}
const L = () => S.lab, mine = (my) => my.act.card.id;
const group = (my) => { const k = L().at[mine(my)]; return k === undefined || !L().out?.groups[k] ? null : { k, ...L().out.groups[k], n: L().plan.groups[k].n }; };
export function rates(my) { const g = group(my); if (!g) return null; const c = new Float64Array(g.n), T = L().plan.seconds; for (const u of g.who) c[u]++; return { mean: g.step.length / g.n / T, silent: c.filter((v) => !v).length, n: g.n }; }

// ------------------------------------------------------------------ pictures
const box = (w, h) => ({ l: 46, r: w - 20, t: 18, b: h - 32 }), none = (g, w, h, t) => text(g, t, w / 2, h / 2, { align: 'center', max: w - 20 });
const windowAt = () => { const T = L().plan.seconds, a = Math.max(0, Math.min(T - 1, S.t - 0.5)); return [a, Math.min(T, a + 1)]; };
// One second of something kept every `every` ms, around the time slider
function trace(g, w, h, v, every, unit, tone, lo0, hi0, marks = []) {
  const b = box(w, h), [a, z] = windowAt(), i0 = Math.floor(a * 1000 / every), i1 = Math.min(v.length, Math.ceil(z * 1000 / every)); let lo = lo0, hi = hi0; for (let i = i0; i < i1; i++) { lo = Math.min(lo, v[i]); hi = Math.max(hi, v[i]); } if (hi - lo < 1e-9) { lo -= 1; hi += 1; } const pad = (hi - lo) * 0.06; lo -= pad; hi += pad;
  const X = (t) => b.l + (t - a) / (z - a) * (b.r - b.l), Y = (x) => b.b - (x - lo) / (hi - lo) * (b.b - b.t), pts = []; const hop = Math.max(1, Math.floor((i1 - i0) / (b.r - b.l) / 2)); for (let i = i0; i < i1; i += hop) { let m = v[i]; for (let k = i; k < Math.min(i1, i + hop); k++) if (v[k] > m) m = v[k]; pts.push([X(i * every / 1000), Y(m)]); }
  axes(g, b, niceTicks(a, z, Math.max(2, w / 110)), niceTicks(lo, hi, 4), (t) => `${+t.toFixed(2)} s`, (t) => String(+t.toFixed(3)).replace('-', '−'), '', X, Y); text(g, unit, 4, 9); for (const [y] of marks) if (y > lo && y < hi) marker(g, [[b.l, Y(y)], [b.r, Y(y)]]); line(g, pts, tone, 1.5);
}
// What a run of eight spikes, 50 ms apart, does at the other end
function wave(my) {
  const q = (k) => valueOf('synapse', my.own.lab, k), change = numbers('synapse', kindOf('synapse', my.own.lab)).change.value, out = [], amounts = []; let u = 0, x = 1, g = 0; const tau = q('tau'), dt = 0.5;
  for (let t = 0; t < 500; t += dt) { g *= Math.exp(-dt / tau); const at = t - 20 - q('delay'); if (at >= 0 && at < 400 && at % 50 < dt) { let a = 1; if (change === 1) { if (at >= 50) { u = q('fac') > 0 ? u * Math.exp(-50 / q('fac')) : 0; x = 1 + (x - 1) * Math.exp(-50 / q('rec')); } u += q('U') * (1 - u); a = u * x; x -= a; } g += a * q('weight'); amounts.push(a); } out.push([t, g]); } return { out, amounts };
}
const DRAW = {
  cell(g, w, h, my) { const r = group(my); if (!r) return none(g, w, h, 'Nothing yet'); const q = (k) => valueOf(my.view, my.own.lab, k), m = kindOf(my.view, my.own.lab); trace(g, w, h, r.volts, L().out.every, 'mV', ink.neu, -80, -45, m === 'hh' ? [] : [[q(m === 'izh' ? 'vt' : 'VT')]]); },
  input(g, w, h, my) { const k = L().fed.indexOf(mine(my)), v = k < 0 ? null : L().out?.given[k]; if (!v) return none(g, w, h, 'Plug it into a neuron or a group'); const spikes = kindOf('input', my.own.lab) === 'spikes'; trace(g, w, h, v, L().out.every, spikes ? 'nS' : 'pA', ink.trial, 0, 0); },
  synapse(g, w, h, my) {
    const b = box(w, h), W = L().from.indexOf(mine(my)), all = kindOf('synapse', my.own.lab) === 'learns' && L().out?.weights[W];
    if (all?.length) {           // how strong each connection ended up
      const most = valueOf('synapse', my.own.lab, 'most'), first = valueOf('synapse', my.own.lab, 'weight'), n = 24, c = new Float64Array(n); for (const v of all) c[Math.min(n - 1, Math.floor(v / most * n))] += 100 / all.length; const top = Math.max(...c) * 1.08 || 1, X = (v) => b.l + v / most * (b.r - b.l), Y = (v) => b.b - v / top * (b.b - b.t);
      axes(g, b, niceTicks(0, most, 4), niceTicks(0, top, 3), (v) => String(+v.toFixed(3)), (v) => `${v}%`, 'nS, at the end', X, Y); text(g, 'of connections', 4, 9); g.fillStyle = ink.model; c.forEach((v, i) => g.fillRect(X(i / n * most) + 0.5, Y(v), Math.max(1, (b.r - b.l) / n - 1), b.b - Y(v))); return void marker(g, [[X(first), b.t], [X(first), b.b]]);
    }
    const { out } = wave(my), top = Math.max(...out.map(([, v]) => v)) * 1.08 || 1, X = (t) => b.l + t / 500 * (b.r - b.l), Y = (v) => b.b - v / top * (b.b - b.t); axes(g, b, niceTicks(0, 500, Math.max(2, w / 90)), niceTicks(0, top, 3), (t) => `${t}`, (v) => String(+v.toFixed(3)), 'ms', X, Y); text(g, 'nS', 4, 9); g.fillStyle = ink.t2; for (let k = 0; k < 8; k++) g.fillRect(X(20 + k * 50) - 0.6, b.t - 6, 1.4, 5); line(g, out.map(([t, v]) => [X(t), Y(v)]), ink.model, 1.75);
  },
};
DRAW.pop = DRAW.cell;
const FOOT = {
  cell(my) { const r = rates(my); return r ? `Fires ${num(r.mean, 1)} times a second.${kindOf(my.view, my.own.lab) === 'hh' ? '' : ' Dashed: its threshold.'}` : ''; },
  pop(my) { const r = rates(my); return r ? `${num(r.mean, 1)} spikes a second each, on average.${r.silent ? ` ${r.silent} never fired.` : ''} The line is its first neuron.` : ''; },
  input: (my) => (L().fed.includes(mine(my)) ? 'What its first neuron gets.' : ''),
  synapse(my) { const w = L().out?.weights[L().from.indexOf(mine(my))]; if (kindOf('synapse', my.own.lab) === 'learns' && w?.length) { let s = 0; for (const v of w) s += v; return `${w.length.toLocaleString('en')} connections, now ${num(s / w.length, 2)} nS on average. Dashed: where they started.`; } return `What eight spikes, 50 ms apart, let in.${w ? ` ${w.length.toLocaleString('en')} connections.` : ''}`; },
};

// ------------------------------------------------------------------- the card
export function labPanel(card, body, bar) {
  const { my } = card, view = card.q.id, all = MODULES[view], set = (patch) => { const now = my.own.lab || { kind: kindOf(view, null) }; my.act.set({ lab: { ...now, ...patch } }); };
  const kind = el('select', { ariaLabel: `Kind of ${card.q.title.toLowerCase()}` }, ...Object.entries(all).map(([k, q]) => new Option(q.name, k))), seg = el('div', { className: 'seg', role: 'group', ariaLabel: 'Module shows' }, ...[['picture', 'Picture'], ['values', 'Values']].map(([k, t]) => { const b = el('button', { type: 'button', textContent: t, onclick: () => my.act.set({ page: k === 'picture' ? null : k }) }); b.dataset.k = k; return b; })), said = el('p', { className: 'side-note' });
  // Another kind has other values, so the old ones go. The number of neurons stays
  kind.onchange = () => my.act.set({ lab: { kind: kind.value, ...(my.own.lab?.n && { n: my.own.lab.n }) } });
  const many = el('input', { type: 'number', min: 1, max: 1000, step: 1 }); many.onchange = () => { const n = Math.round(+many.value); if (!(n >= 1 && n <= 1000)) { said.textContent = 'Between 1 and 1,000 neurons.'; many.value = countOf('pop', my.own.lab); return; } said.textContent = ''; set({ n }); };
  const top = el('div', { className: 'lab-top' }, el('label', {}, el('span', { textContent: 'Kind' }), kind), ...(view === 'pop' ? [el('label', {}, el('span', { textContent: 'How many' }), many)] : [])), wrap = el('div', { className: 'canvas-wrap' }), c = el('canvas', { className: 'fill' }), foot = el('div', { className: 'foot' }), list = el('div', { className: 'links lab-values', hidden: true }); c.setAttribute('role', 'img'); wrap.append(c); bar.append(seg); body.append(top, said, wrap, foot, list);
  function picture() { const W = c.clientWidth, H = c.clientHeight, d = (devicePixelRatio || 1) * card.sharp; if (!W || !H) return; c.width = Math.round(W * d); c.height = Math.round(H * d); const g = c.getContext('2d'); g.setTransform(d, 0, 0, d, 0, 0); if (L()?.plan) styled(my, () => DRAW[view](g, W, H, my)); }
  let drew = ''; function values() {
    const k = kindOf(view, my.own.lab), key = JSON.stringify([k, my.own.lab?.set]); if (key === drew) return; const had = list.contains(document.activeElement) ? document.activeElement.name : ''; drew = key; const rules = numbers(view, k), mineNow = my.own.lab?.set || {};
    list.replaceChildren(el('p', { textContent: all[k].about }), ...shown(view, k).map((n) => { const q = rules[n], i = el('input', { type: 'number', name: n, step: 'any', min: q.lo, max: q.hi, value: valueOf(view, my.own.lab, n) }), no = el('small', { className: 'bad' }); i.onchange = () => { const v = +i.value; if (i.value === '' || !(v >= q.lo && v <= q.hi) || (n === 'levels' && !Number.isInteger(v))) { no.textContent = `Between ${q.lo} and ${q.hi}${n === 'levels' ? ', and whole' : ''}.`; return; } no.textContent = ''; const s = { ...mineNow, [n]: v }; if (v === q.value) delete s[n]; const { set: _, ...rest } = my.own.lab || { kind: k }; my.act.set({ lab: Object.keys(s).length ? { ...rest, set: s } : rest }); }; return el('label', { className: n in mineNow ? 'moved' : '' }, el('span', { textContent: q.label }), i, el('em', { textContent: q.unit }), ...(q.about ? [el('small', { textContent: q.about })] : []), no); }),
      el('button', { type: 'button', className: 'btn', textContent: 'Usual values', disabled: !Object.keys(mineNow).length, onclick: () => { const { set: _, ...rest } = my.own.lab; my.act.set({ lab: rest }); } })); if (had) list.querySelector(`[name="${had}"]`)?.focus({ preventScroll: true });
  }
  const size = new ResizeObserver(() => !wrap.hidden && picture()); size.observe(wrap);
  return { always() { const k = kindOf(view, my.own.lab), v = my.page === 'values'; kind.value = k; if (document.activeElement !== many) many.value = countOf('pop', my.own.lab); [...seg.children].forEach((b) => b.setAttribute('aria-pressed', b.dataset.k === my.page)); wrap.hidden = foot.hidden = v; list.hidden = !v; if (v) values(); },
    full() { c.setAttribute('aria-label', `${card.name}. ${card.q.ask} ${FOOT[view](my)}`); foot.textContent = FOOT[view](my); if (my.page !== 'values') picture(); }, draw: () => my.page !== 'values' && picture(), time: view === 'synapse' ? undefined : () => my.page !== 'values' && picture(), svg(make) { const g = make(c.clientWidth, c.clientHeight, c.getContext('2d')); styled(my, () => DRAW[view](g, c.clientWidth, c.clientHeight, my)); return g; }, png() { if (my.page === 'values') throw new Error('Open “Picture” to save a picture of it.'); return c; }, gone: () => size.disconnect() };
}
// Why a card has nothing to show, or null
export function hold(my) {
  const lab = L(); if (!lab) return null; if (lab.error) return { level: 'rough', text: lab.error }; if (lab.busy) return { level: 'wait', text: lab.done > 0.02 ? `Simulating… ${Math.round(lab.done * 100)}%` : 'Simulating…' };
  if (!isPart(my.view) && S.info.lab.empty) return { level: 'rough', text: lab.plan?.groups.length ? `Nothing to show yet. ${S.info.lab.silent ? 'Every neuron that’s recorded fires fewer than 20 times. Give them more input, or simulate for longer.' : 'Plug a group into the recorder.'}` : 'Nothing is simulated yet. Add a Neuron or a Group of neurons, and plug an Input into it.' }; return null;
}
// ------------------------------------------------------------------ in words
export function verdict(my, answer) {
  const view = my.view, k = kindOf(view, my.own.lab), what = MODULES[view][k].about, why = 'This is a model you set up. What it does follows from its rules and values, so it shows what could happen in a brain, not what does.';
  if (view === 'synapse') return answer('set', `${LINK[k].name}, ${num(valueOf(view, my.own.lab, 'weight'), 2)} nS.`, `${what} ${why}`); if (view === 'input') return answer('set', `${MODULES.input[k].name}.`, `${what} ${why}`);
  const r = rates(my), few = L().notes.find((n) => n.startsWith(`${my.act.card.name}: `)); if (!r) return answer('set', 'Not simulated yet.', why); if (few) return answer('rough', few, `The time step is under Settings, Simulation. It was checked by running this neuron alone at this step and at one eighth of it. ${why}`);
  return answer('set', r.mean ? `${CELL[k].name}, firing ${num(r.mean, 1)} times a second.` : `${CELL[k].name}. It never fired. Give it more input.`, `${what} The time step was checked by running this neuron alone at this step and at one eighth of it: how often it fires changed by under 5%. ${why}`);
}
export const windowWords = () => (L()?.plan ? windowAt().map(clock).join(' to ') : '');
