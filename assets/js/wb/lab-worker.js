// Runs simulations off the main thread, a slice at a time, so the page stays smooth and a newer one can take over.
import { begin, loadLab, stepNotes } from './lab.js?v=21';

const ready = loadLab(); let turn = 0;
const breathe = () => new Promise((ok) => { const c = new MessageChannel(); c.port1.onmessage = ok; c.port2.postMessage(0); });
onmessage = async ({ data: { id, plan } }) => {
  const mine = ++turn;
  try {
    await ready; const notes = stepNotes(plan), run = begin(plan), slice = Math.max(20, Math.round(run.steps / 200)); let told = performance.now();
    while (run.more(slice)) { if (performance.now() - told > 60) { told = performance.now(); postMessage({ id, done: run.done }); await breathe(); if (mine !== turn) return; } }
    const r = run.result(); postMessage({ id, notes, ...r }, [...r.groups.flatMap((g) => [g.step.buffer, g.who.buffer, g.volts.buffer]), ...r.given.map((w) => w.buffer), ...r.weights.map((w) => w.buffer)]);
  } catch (e) { if (mine === turn) postMessage({ id, error: e.message || 'The simulation stopped unexpectedly.' }); }
};
