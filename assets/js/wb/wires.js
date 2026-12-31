// Draws the ports and cables, and lets people reconnect them: by dragging, or by pressing a port and choosing from a list.
// The rules are in cables.js. A cable is drawn only where data really flows, so an input that nothing reaches has none.
import * as K from './cables.js?v=25';
import { BLANK } from './own.js?v=25';
import { el, menu, phone } from './menus.js?v=25';

const NS = 'http://www.w3.org/2000/svg', KEY = 'neurobridge.cables', SHOW = [['all', 'All of them'], ['picked', 'Only the selected module’s'], ['none', 'None']];
const svg = (tag, cls) => { const n = document.createElementNS(NS, tag); n.setAttribute('class', cls); return n; };
const cap = (t) => (/^fMRI/.test(t) ? t : t[0].toUpperCase() + t.slice(1));
const low = (t) => (/^(fMRI|EEG)/.test(t) ? t : t.toLowerCase());

// cards: every module, by id. get(): the items. data(): what the recording has. carries(card, kind): what a module passes on, such as "Unit 3".
// used(card): the filters and stretch of time its data came through, in words.
// plug([[id, port, to], ...]): reconnect. follow, spot: from canvas.js. hint(html, e): the note beside the pointer.
export function createWires({ plane, root, cards, get, data, carries, used, plug, follow, spot, say, hint, picked }) {
  const back = svg('svg', 'wires'), top = svg('svg', 'wires loose'), drawn = new Map(), made = new Map(); for (const s of [back, top]) { s.setAttribute('aria-hidden', 'true'); plane.append(s); }
  let show = 'all'; try { const v = localStorage.getItem(KEY); if (SHOW.some(([k]) => k === v)) show = v; } catch { /* storage blocked */ }
  const item = (id) => cards.get(id)?.item, name = (id) => cards.get(id)?.name || '', ins = (id) => { const i = item(id); return i ? K.inputs(i.view, data(), i.set) : []; }, outs = (id) => K.outputs(item(id).view, data(), item(id).set).filter((k) => K.isSource(item(id)) || K.KIND[k].part || cards.get(id).my.on(k)), world = () => ({ items: get(), name, ins });
  const outName = (i, kind) => (i.view === 'custom' ? (i.set.code || BLANK).outs[+kind[3] - 1]?.[0] : null) || K.KIND[kind].name, pick = (kind) => (/^res\d$/.test(kind) ? +kind[3] : undefined);
  // Which module an input is plugged into: a card, the recording, or null
  const origin = (id, p) => { const f = K.link(item(id), p.id); if (f === 'off') return null; if (f && cards.has(f)) return f; const s = K.sourceOf(p.kind); return s && cards.has(s) ? s : null; };
  const reached = (id, p) => (K.isSource(item(id)) ? !!K.link(item(id), p.id) : !!cards.get(id).my?.on(p.id)), flows = (id, p) => reached(id, p) && !!origin(id, p);
  const says = (id, kind) => (K.isSource(item(id)) ? name(id) : `${name(id)} (${carries(cards.get(id), kind)})`);
  const esc = (t) => String(t).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

  // ---------------------------------------------------------------- ports
  function ports(c) {
    const i = c.item, list = [...ins(c.id).map((p) => ({ ...p, side: 'in' })), ...outs(c.id).map((kind) => ({ id: kind, kind, tone: K.KIND[kind].tone, name: outName(i, kind), side: 'out' }))], key = list.map((p) => p.side + p.id).join(), was = made.get(c.id);
    if (was?.key !== key || was.sec !== c.sec) {
      const had = document.activeElement?.closest?.('.port'), again = had && c.sec.contains(had) ? [had.dataset.side, had.dataset.port] : null; was?.all.forEach((b) => b.remove());
      const all = list.map((p) => { const b = el('button', { type: 'button', className: `port ${p.side}` }); b.dataset.side = p.side; b.dataset.port = p.id; b.dataset.kind = p.kind; b.style.setProperty('--tone', `var(--${p.tone})`); b.setAttribute('aria-haspopup', 'dialog'); wire(b, c, p); return b; });
      c.sec.append(...all); made.set(c.id, { key, all, list, sec: c.sec }); if (again) all.find((b) => b.dataset.side === again[0] && b.dataset.port === again[1])?.focus({ preventScroll: true });
    }
    const { all } = made.get(c.id), n = { in: list.filter((p) => p.side === 'in').length, out: list.filter((p) => p.side === 'out').length }, k = { in: 0, out: 0 };
    list.forEach((p, q) => {
      const b = all[q], y = `${K.portY(i, k[p.side]++, n[p.side])}px`, from = p.side === 'in' && origin(c.id, p), dead = p.side === 'in' && !K.FREE[p.kind] && !flows(c.id, p);
      if (b.style.getPropertyValue('--y') !== y) b.style.setProperty('--y', y); b.classList.toggle('empty', dead);
      const t = p.side === 'out' ? `${p.name} out: ${K.isSource(i) ? 'everything in the recording' : carries(c, p.kind)}. Drag to another module, or press to choose.`
        : `${p.name} in: ${from ? (dead ? `plugged into ${name(from)}, but nothing reaches it` : `from ${says(from, kindInto(c.id, p))}`) : K.FREE[p.kind] ? `using ${K.FREE[p.kind]}` : 'nothing plugged in'}. Drag to reconnect, or press to choose.`;
      if (b.title !== t) { b.title = t; b.setAttribute('aria-label', `${c.name}. ${t}`); }
    });
  }
  // A module that has just come back has no ports until the next update, so it has no place for a cable yet either
  const kindInto = (id, p) => { const f = origin(id, p); return f ? K.flowKind(p.id, item(f).view, item(id).set) : p.kind; };       // the kind that really comes in. Some inputs take several
  const place = (id, side, port) => { const i = item(id), list = (made.get(id)?.list || []).filter((p) => p.side === side), k = list.findIndex((p) => p.id === port); return k < 0 ? null : [side === 'in' ? i.x : i.x + i.w, i.y + K.portY(i, k, list.length)]; };

  // --------------------------------------------------------------- cables
  const cable = (into, tone) => { const g = svg('g', 'wire'), shade = svg('path', 'shade'), line = svg('path', 'line'); g.style.setProperty('--tone', `var(--${tone})`); g.append(shade, line); into.append(g); return { g, d: '', set(d) { if (d === this.d) return; this.d = d; shade.setAttribute('d', d); line.setAttribute('d', d); } }; };
  let hang = 1;           // how much cables hang, from the theme
  let pulled = null;      // the cable being held, as "card:port"
  // Runs on every move, so it only touches cables that changed
  function draw() {
    if (phone()) return; const seen = new Set(), on = picked(), used = new Set(), others = [...cards.values()].filter((c) => !K.isSource(c.item)).map((c) => ({ id: c.id, x: c.item.x, y: c.item.y, w: c.item.w, outs: (made.get(c.id)?.list || []).filter((p) => p.side === 'out').map((p) => place(c.id, 'out', p.id)[1]) }));
    for (const c of cards.values()) for (const p of made.get(c.id)?.list || []) {
      if (p.side === 'out' || !flows(c.id, p)) continue; const key = `${c.id}:${p.id}`, from = origin(c.id, p), kind = kindInto(c.id, p), a = place(from, 'out', kind), b = place(c.id, 'in', p.id); if (!a || !b || key === pulled) continue;
      seen.add(key); used.add(`${from}:${kind}`); let w = drawn.get(key); if (w && w.g.dataset.kind !== kind) { w.g.remove(); w = null; } if (!w) { w = cable(back, K.PORT[p.id].any ? K.KIND[kind].tone : p.tone); w.g.dataset.kind = kind; w.g.dataset.to = c.id; w.g.dataset.port = p.id; drawn.set(key, w); } if (w.from !== from) { w.from = from; w.g.dataset.from = from; } w.set(K.route(...a, ...b, others.filter((o) => o.id !== from && o.id !== c.id), ins(c.id).findIndex((q) => q.id === p.id), hang)); w.g.classList.toggle('on', on.has(c.id) || on.has(from));
    }
    for (const [k, w] of drawn) if (!seen.has(k)) { w.g.remove(); drawn.delete(k); }
    for (const c of cards.values()) made.get(c.id)?.all.forEach((b) => { if (b.dataset.side === 'out') b.classList.toggle('idle', !used.has(`${c.id}:${b.dataset.kind}`)); });     // an output that feeds nothing is drawn small
  }
  function update() { hang = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--hang')); if (!Number.isFinite(hang)) hang = 1; root.dataset.cables = show; for (const id of made.keys()) if (!cards.has(id)) made.delete(id); for (const c of cards.values()) { ports(c); feeds(c); } draw(); }

  // --------------------------------------------------- the same, in words
  // On a phone there are no cables, so each module says where its data comes from
  function feeds(c) {
    if (!c.fed) return; const by = new Map(), none = []; for (const p of ins(c.id)) { const f = flows(c.id, p) && origin(c.id, p); if (!f) { if (!K.FREE[p.kind]) none.push(low(p.name)); continue; } by.set(f, [...(by.get(f) || []), p]); }
    const t = [...by].map(([f, list]) => (K.isSource(item(f)) ? `${list.map((p, k) => (k ? low(p.name) : p.name)).join(' and ')} from ${name(f)}` : `${list[0].kind === 'either' ? `${list.map((p) => p.name).join(' and ')}: ` : ''}${cap(carries(cards.get(f), kindInto(c.id, list[0])))} from ${name(f)}`)).concat(none.length ? [`Nothing plugged in for ${none.join(' or ')}`] : []).join('. ');
    const w = used(c), only = w.length ? `Uses only ${w.join(', ')}` : '', say = !phone() ? only : [t, w.every((q) => t.includes(q)) ? '' : only].filter(Boolean).join('. '); c.sec.classList.toggle('through', !!only); if (c.fed.textContent !== say) { c.fed.textContent = say; c.fed.title = say ? `${say}. Press to choose where this comes from.` : ''; }
  }

  // -------------------------------------------------------- choosing by list
  // Where each input gets its data. only: one input, or all of them.
  function sources(c, only) {
    const list = ins(c.id).filter((p) => !only || p.id === only), rows = [];
    for (const p of list) {
      const can = [], cant = []; for (const o of cards.values()) if (o.id !== c.id && !K.isSource(o.item) && outs(o.id).some((k) => K.accepts(p.id, k))) { const why = K.refuse(world(), { id: o.id, kind: K.flowKind(p.id, o.item.view) }, { id: c.id, port: p.id }); why ? cant.push(why) : can.push(o); }
      const src = K.sourceOf(p.kind), was = K.link(c.item, p.id), dead = was && was !== 'off' && !reached(c.id, p);
      rows.push({ pick: { label: `${p.name} from`, value: was && item(was)?.view === 'custom' && /^num/.test(p.id) ? `${was}#${c.item.set.picks?.[p.id] || 1}` : was || '', options: [['', src ? name(src) : cap(K.FREE[p.kind] || 'nothing')], ...can.flatMap((o) => (o.item.view === 'custom' && /^num/.test(p.id) ? outs(o.id).filter((k) => K.accepts(p.id, k)).map((k) => [`${o.id}#${k[3]}`, `${name(o.id)}: ${outName(o.item, k)}`]) : [[o.id, says(o.id, K.flowKind(p.id, o.item.view))]])), ...(src ? [['off', 'Nothing']] : [])], set: (v) => { const [to, k] = v.split('#'); plug([[c.id, p.id, to || null, k ? +k : undefined]]); }, note: [dead ? `Nothing reaches ${name(was)}, so nothing arrives here.` : was === 'off' ? (p.need ? 'This view has nothing to show without it.' : 'The view leaves this part out.') : '', ...cant].filter(Boolean).join(' ') } });
    }
    return rows;
  }
  // Everything an output could feed. A tick marks the ones it does.
  function targets(c, kind) {
    const w = world(), rows = [], cant = [], src = K.isSource(c.item); for (const o of cards.values()) for (const p of o.id === c.id ? [] : ins(o.id)) {
      if (!K.accepts(p.id, kind)) continue; const why = K.refuse(w, { id: c.id, kind }, { id: o.id, port: p.id }), on = origin(o.id, p) === c.id; if (why && !on) { cant.push(why); continue; }
      rows.push({ t: p.id === 'mate' ? `${o.name}, second neuron` : p.kind === 'either' ? `${o.name}, ${p.name}` : /^num/.test(p.id) ? `${o.name}, ${p.name}` : o.name, on: on && (!/^num/.test(p.id) || kindInto(o.id, p) === kind), stay: true, do: () => plug([[o.id, p.id, on && (!/^num/.test(p.id) || kindInto(o.id, p) === kind) ? (src ? 'off' : null) : src ? null : c.id, pick(kind)]]) });
    }
    return [{ note: src ? `Send ${low(K.KIND[kind].name)} to` : `Send ${carries(c, kind)} to` }, ...(rows.length ? rows : [{ note: `No ${cant.length ? 'module can take it.' : `other module here uses ${low(K.KIND[kind].name)}.`}` }]), ...cant.map((note) => ({ note }))];
  }
  const openPort = (at, c, p) => menu({ at, title: `${c.name}: ${low(p.name)}`, items: () => (p.side === 'in' ? sources(c, p.id) : targets(c, p.kind)) });

  // ------------------------------------------------------------- dragging
  function wire(b, c, p) {
    let moved = false; b.onclick = () => { if (moved) { moved = false; return; } openPort(b, c, p); };
    b.onpointerdown = (e) => { moved = false; if (e.button || phone()) return; e.stopPropagation(); drag(e, c, p, () => { moved = true; }); };
  }
  function drag(e, c, p, start) {
    // Pulling a plugged-in input takes the cable out by that end. Otherwise a new cable starts here.
    const held = p.side === 'in' ? flows(c.id, p) && origin(c.id, p) : null, from = p.side === 'out' ? { id: c.id, kind: p.kind } : held ? { id: held, kind: kindInto(c.id, p) } : null, key = held && `${c.id}:${p.id}`;
    const fixed = from ? place(from.id, 'out', from.kind) : place(c.id, 'in', p.id); let loose = null, goal = null, why = '';
    const lifted = () => (held ? { ...world(), items: get().map((i) => (i.id === c.id ? K.relink(i, p.id, 'off') : i)) } : world());      // while it's held, that input is empty
    // What dropping here would do: { from, to, port }, or a reason it can't
    const judge = (id, port) => {
      const w = lifted(), side = port?.dataset.side; if (from) { if (side === 'out' && id !== from.id) return { why: 'Both of these are outputs. A cable runs from the right side of one module to the left side of another.' }; const q = side === 'in' ? { id: port.dataset.port } : K.landing(w, from, id), no = q ? K.refuse(w, from, { id, port: q.id }) : K.refuse(w, from, { id }); return no ? { why: no } : { from: from.id, to: id, port: q.id, pick: pick(from.kind) }; }
      if (side === 'in' && id !== c.id) return { why: 'Both of these are inputs. A cable runs from the right side of one module to the left side of another.' }; if (id === c.id) return { why: 'A module can’t feed itself.' };
      const gives = side === 'out' && K.accepts(p.id, port.dataset.port) ? port.dataset.port : outs(id).find((k) => K.accepts(p.id, k)); if (!gives) return { why: `${name(id)} doesn’t pass on ${p.kind === 'either' ? 'anything that can be compared' : low(K.KIND[p.kind].name)}.` }; const no = K.refuse(w, { id, kind: gives }, { id: c.id, port: p.id }); return no ? { why: no } : { from: id, to: c.id, port: p.id, pick: pick(gives) };
    };
    const under = (m) => { const n = document.elementFromPoint(m.clientX, m.clientY), port = n?.closest?.('.port'), sec = n?.closest?.('.view'); return sec && plane.contains(sec) ? [sec.id.slice(2), port] : null; };
    const clear = () => plane.querySelectorAll('.port.goal, .view.goal').forEach((n) => n.classList.remove('goal'));
    follow(e, { edges: true,
      start() { start(); pulled = key; draw(); loose = cable(top, from ? K.KIND[from.kind].tone : p.tone); loose.g.dataset.kind = from ? from.kind : p.kind; root.classList.add('wiring'); for (const [id, { all }] of made) for (const b of all) { const ok = !!judge(id, b).to; b.classList.toggle('can', ok); if (ok) cards.get(id).sec.classList.add('can'); } made.get(from ? from.id : c.id).all.find((b) => (from ? b.dataset.side === 'out' && b.dataset.kind === from.kind : b.dataset.port === p.id && b.dataset.side === 'in'))?.classList.add('held'); hint(null); },
      move(dx, dy, m) {
        const on = under(m), home = held && on?.[0] === c.id; clear(); goal = null; why = ''; let end = spot(m);
        if (on && !(from && on[0] === from.id && !on[1])) { const r = judge(...on); why = r.why || ''; if (r.to) { goal = r; const [id, side, q] = from ? [r.to, 'in', r.port] : [r.from, 'out', r.pick ? `res${r.pick}` : K.flowKind(p.id, item(r.from).view)]; end = place(id, side, q); made.get(id).all.find((b) => b.dataset.side === side && b.dataset.port === q).classList.add('goal'); cards.get(id).sec.classList.add('goal'); } }
        loose.set(from ? K.curve(...fixed, ...end, hang) : K.curve(...end, ...fixed, hang));
        hint(goal ? esc(home && goal.port === p.id ? 'Leave it plugged in here' : effect(goal)) : why ? `<b>Can’t connect.</b> ${esc(why)}` : held ? 'Let go here to unplug it' : null, m);
      },
      end(ok, on) {
        loose?.g.remove(); clear(); root.classList.remove('wiring'); plane.querySelectorAll('.can, .held').forEach((n) => n.classList.remove('can', 'held')); hint(null); pulled = null; draw(); if (!ok || !on) return;
        const to = goal && (K.isSource(item(goal.from)) ? null : goal.from), same = goal && held && goal.to === c.id && goal.port === p.id;
        if (goal) return same && !goal.pick ? undefined : plug([[goal.to, goal.port, to, goal.pick], ...(held ? [[c.id, p.id, K.FREE[p.kind] || K.KIND[p.kind].part ? null : 'off']] : [])]);   // the end that was pulled out leaves its old input empty
        if (why) return say(why); if (held) return plug([[c.id, p.id, K.FREE[p.kind] || K.KIND[p.kind].part ? null : 'off']]); say('Drop a cable on a module to connect it.');
      } });
  }
  // What a connection will do, in a few words
  const effect = ({ from, to, port }) => { if (/^num/.test(port)) return `${name(to)} uses the numbers from ${name(from)}`; if (K.KIND[K.PORT[port].kind].part) return `${name(from)} now goes into ${name(to)}`; const q = ins(to).find((k) => k.id === port), kind = K.isSource(item(from)) ? q.kind : K.flowKind(port, item(from).view), p = { ...q, kind }; if (q.kind === 'either') return `${q.name} is now ${carries(cards.get(from), kind)}`; return K.isSource(item(from)) ? `${name(to)} gets its ${low(p.name)} from ${name(from)}` : K.isTool(from) ? `${name(to)} will use ${cards.get(from).my.whole && p.kind === 'time' ? 'the whole recording, until a shorter stretch is chosen' : `only ${carries(cards.get(from), p.kind)}`}` : `${name(to)} will use ${carries(cards.get(from), p.kind)}, as chosen in ${name(from)}`; };

  const choose = (at) => menu({ at, title: 'Cables', wide: 260, items: () => [{ note: 'Show cables' }, ...SHOW.map(([k, t]) => ({ t, on: show === k, do: () => { show = k; try { localStorage.setItem(KEY, k); } catch { /* still works, just isn't remembered */ } root.dataset.cables = k; say(k === 'all' ? 'All cables shown' : k === 'none' ? 'Cables hidden. The connections still work.' : 'Select a module to see its cables.'); } })), '-', { note: 'Drag from a port to connect. Pull a cable off to unplug it. Pressing a port lists every choice.' }] });
  return { update, draw, choose, sources: (c) => sources(c), effect, origin, flows };
}
