// The panel for one module's analysis settings. tune.js has the settings themselves.
import { el } from './menus.js?v=15';
import { TUNE, changed, say, tested, value } from './tune.js?v=15';
import { hint, openPanel, panelKind, row, section } from './panel.js?v=15';

export function tunePanel({ canvas, relevant }) {
  let at = null;
  function open(c) {
    const { id, q } = c, card = () => canvas.cards.get(id), now = () => card()?.item.set.tune || {}, set = (k, v) => { const t = { ...now(), [k]: v }; if (v === null || v === TUNE[q.id][k].usual) delete t[k]; canvas.choose(id, { tune: Object.keys(t).length ? t : null }); };
    const parts = Object.entries(TUNE[q.id]).filter(([, t]) => relevant(c, t)).map(([k, t]) => {
      const at_ = () => t.vals.indexOf(value(q.id, now(), k)), out = el('output'), i = el('input', { type: 'range', min: 0, max: t.vals.length - 1, step: 1 }), g = el('span', { className: 'rg' }, i, out), note = el('p', { className: 'side-note' }); i.setAttribute('aria-label', t.label);
      const show = (n) => { const v = t.vals[n], ok = tested(t, v); out.textContent = say(t, v); i.setAttribute('aria-valuetext', `${say(t, v)}${ok ? '' : ', outside the tested range'}`); note.textContent = `${t.about} ${ok ? t.measured : `Outside the tested range (${say(t, t.tested[0])} to ${say(t, t.tested[1])}), so the answer is only a rough guide. ${t.bad || ''}`}`; note.classList.toggle('warned', !ok); };
      i.oninput = () => show(+i.value); i.onchange = () => set(k, t.vals[+i.value]); g.sync = () => { i.value = at_(); show(at_()); };
      return section('', row(t.label, g, { isSet: () => k in changed(q.id, now()), reset: () => set(k, null), words: `${t.about} ${t.unit}` }), note);
    });
    openPanel({ kind: 'tune', from: c.sec.querySelector('.m'), title: () => c.name, sub: () => 'How this module works things out', parts: [...parts, hint('Settings were tested one at a time. If you try several and keep the one that looks best, luck looks real, so decide before you look, or check on new data.')], gone: () => { at = null; canvas.settle(); },
      foot: [el('button', { type: 'button', className: 'btn', textContent: 'Reset all', onclick: () => canvas.choose(id, { tune: null }) })] });
    at = id; canvas.see(id);
  }
  return { open, get at() { return panelKind() === 'tune' ? at : null; } };
}
