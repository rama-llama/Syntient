// The page's side of the sandbox: makes the frame, sends it code and only the inputs that are plugged in, and checks what comes
// back. Everything that comes back is data. It's never run, and never put in the page as HTML.
const LIMIT = { seconds: 10, most: 60, rows: 200000, columns: 24, side: 1000, words: 120, text: 21000 };
export { LIMIT };
const str = (v, n) => (typeof v === 'string' ? v.slice(0, n) : ''), list = (v, n) => Array.isArray(v) && v.length <= n;
// What a run gave back, or null if any of it is odd. outs: what was promised, as [name, kind]
export function checked(raw, outs) {
  if (!list(raw?.out, outs.length) || raw.out.length !== outs.length) return null; const out = [];
  for (const [k, [name, kind]] of outs.entries()) {
    const o = raw.out[k]; if (!o || typeof o !== 'object' || o.name !== name || o.kind !== kind) return null;
    if (kind === 'number') { if (typeof o.number !== 'number') return null; out.push({ name, kind, number: o.number }); }
    else if (kind === 'grid') { if (![o.rows, o.cols].every((v) => Number.isInteger(v) && v > 0 && v <= LIMIT.side) || !(o.numbers instanceof Float64Array) || o.numbers.length !== o.rows * o.cols) return null; out.push({ name, kind, rows: o.rows, cols: o.cols, numbers: o.numbers }); }
    else { if (!list(o.columns, LIMIT.columns) || !o.columns.length) return null; const columns = []; let n = -1; for (const c of o.columns) { const v = c?.numbers instanceof Float64Array ? c.numbers : list(c?.words, LIMIT.rows) && c.words.every((w) => typeof w === 'string' && w.length <= LIMIT.words) ? c.words : null; if (!v || v.length > LIMIT.rows || (n >= 0 && v.length !== n) || typeof c.name !== 'string') return null; n = v.length; columns.push({ name: str(c.name, 60), [c.words ? 'words' : 'numbers']: v }); } out.push({ name, kind, columns }); }
  }
  return out;
}
export function createSandbox({ url, wrap, doc = document }) {
  let frame = null, port = null, ready = null, count = 0; const jobs = new Map();
  function open() {
    frame = doc.createElement('iframe'); frame.setAttribute('sandbox', 'allow-scripts'); frame.setAttribute('aria-hidden', 'true'); frame.tabIndex = -1; frame.title = 'Runs custom modules'; frame.hidden = true; frame.src = url;          // no allow-same-origin, ever
    const c = new MessageChannel(); port = c.port1; ready = new Promise((ok, no) => {
      const slow = setTimeout(() => no(new Error('The sandbox didn’t start. Check your connection.')), 90000);
      frame.onload = async () => { try { frame.contentWindow.postMessage({ open: true, wrap: await wrap() }, '*', [c.port2]); } catch (e) { no(e); } }; frame.onerror = () => no(new Error('The sandbox didn’t start.'));
      port.onmessage = ({ data: d }) => { if (!d || typeof d !== 'object') return; if (d.ready === true) { clearTimeout(slow); return ok(); } if (d.fatal) { clearTimeout(slow); return no(new Error(str(d.fatal, 200))); } const j = jobs.get(d.id); if (!j) return; if (d.started) return j.begun(); jobs.delete(d.id); if (d.why) console.info('Custom module:', str(d.why, 300)); j.done(d); };
    }); ready.catch((e) => close(e.message)); doc.body.append(frame);
  }
  // Throws the frame away with everything in it. The next run makes a new one
  function close(says) { frame?.remove(); port?.close(); frame = port = ready = null; for (const j of jobs.values()) j.done({ error: { line: null, says: says || 'The sandbox was closed.' } }); jobs.clear(); }
  return {
    get open() { return !!frame; }, close,
    // Runs some code. outs: [name, kind] for each output. Gives { out, text, ms }, or { error: { line, says }, text }, or { stopped }
    start({ code, inputs, outs, seconds = LIMIT.seconds }) {
      const id = ++count; let late = 0, over = false, begun = false, finish = null; const limit = Math.min(LIMIT.most, Math.max(1, seconds)); if (!frame) open(); const mine = ready;
      const done = new Promise((ok) => {
        finish = (d) => { clearTimeout(late); if (over) return; over = true; const text = str(d.text, LIMIT.text), ms = typeof d.ms === 'number' ? d.ms : 0; if (d.stopped) return ok({ stopped: true }); if (d.error) return ok({ error: { line: Number.isInteger(d.error.line) ? d.error.line : null, says: str(d.error.says, 500) || 'It stopped.' }, text, ms }); const out = checked(d, outs); ok(out ? { out, text, ms } : { error: { line: null, says: 'What it gave back made no sense.' }, text, ms }); };
        // The frame stops code that runs too long. If the frame itself has hung, it's thrown away
        jobs.set(id, { done: finish, begun: () => { begun = true; late = setTimeout(() => close('It had to be stopped by closing the sandbox.'), limit * 1000 + 3000); } });
        mine.then(() => port?.postMessage({ run: { id, code, inputs, outs, seconds: limit } }), (e) => { jobs.delete(id); finish({ error: { line: null, says: e.message } }); });
      });
      return { done, // Stopping answers at once. If the frame hasn't confirmed soon after, it's thrown away with everything in it
        stop() { if (over) return; const sent = begun; finish({ stopped: true }); if (!port) return; port.postMessage({ stop: id }); if (!sent) return void jobs.delete(id); const gone = setTimeout(() => close('The sandbox had to be restarted.'), 1500); jobs.set(id, { done: () => clearTimeout(gone), begun() {} }); } };
    },
  };
}
