// Home page: a live LIF neuron. Slowed 10× so each spike is visible.
import { DEFAULTS, membraneStep, analyticRate, simulate, makeInput } from './lif.js';
import { Plot } from './plot.js';
import { lessonProgress } from './progress.js';

const p = { ...DEFAULTS };
const WINDOW = 400;        // ms of simulated time on screen
const SLOWDOWN = 10;       // real ms per simulated ms
const SPIKE_TOP = 20;      // drawn spike height, mV (LIF has no real spike shape)

const slider = document.getElementById('hero-I');
const out = document.getElementById('hero-I-out');
const rateEl = document.getElementById('hero-rate');
const theoryEl = document.getElementById('hero-theory');
const css = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();

const plot = new Plot(document.getElementById('hero-plot'), {
  height: 250,
  xLabel: 'time (ms)',
  yLabel: 'membrane voltage (mV)',
  yDomain: [-80, 25],
  ariaLabel: 'Live membrane voltage trace of a simulated neuron',
  tooltip: (x, data, nearest) => {
    const l = data.lines[0];
    const i = nearest(l.x);
    return i < 0 ? '' : `<b>t = ${l.x[i].toFixed(1)} ms</b><br>V = ${l.y[i].toFixed(1)} mV`;
  },
});

let I0 = +slider.value;
let V = p.EL, refLeft = 0, tNow = 0;
const ts = [], vs = [], spikes = [];

function readout() {
  out.textContent = `${I0.toFixed(2)} nA`;
  theoryEl.textContent = Math.round(analyticRate(p, I0));
}

function advance(simMs) {
  const steps = Math.round(simMs / p.dt);
  const refSteps = Math.round(p.tref / p.dt);
  for (let k = 0; k < steps; k++) {
    tNow += p.dt;
    if (refLeft > 0) { V = p.Vreset; refLeft--; }
    else {
      V = membraneStep(V, I0, p, p.dt);
      if (V >= p.Vth) { spikes.push(tNow); V = p.Vreset; refLeft = refSteps; }
    }
    ts.push(tNow); vs.push(V);
  }
  const cut = tNow - WINDOW;
  let drop = 0;
  while (drop < ts.length && ts[drop] < cut) drop++;
  if (drop) { ts.splice(0, drop); vs.splice(0, drop); }
  while (spikes.length && spikes[0] < tNow - 1000) spikes.shift();
}

function render(xs, ys, spk, t0) {
  plot.opts.xDomain = [t0, t0 + WINDOW];
  plot.set({
    lines: [{ x: xs, y: ys, color: css('--accent'), width: 2, label: 'V' }],
    vlines: [{ x: spk.filter((s) => s >= t0), y0: p.Vth, y1: SPIKE_TOP, color: css('--spike'), width: 2 }],
    hlines: [
      { y: p.Vth, label: 'threshold −50 mV', color: css('--plot-axis') },
      { y: p.EL, label: 'rest −65 mV', color: css('--plot-axis'), dash: [2, 5], labelBelow: true },
    ],
  });
}

// Rate from the last few inter-spike intervals, so it settles within a few spikes of a slider move.
function liveRate() {
  const n = spikes.length;
  if (n < 2) return 0;
  const isis = [];
  for (let i = Math.max(1, n - 3); i < n; i++) isis.push(spikes[i] - spikes[i - 1]);
  const mean = isis.reduce((a, b) => a + b, 0) / isis.length;
  if (tNow - spikes[n - 1] > Math.max(150, 2 * mean)) return 0; // gone silent
  return Math.round(1000 / mean);
}

const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

if (reduced) {
  // Still picture that redraws when the slider moves.
  const draw = () => {
    const I = makeInput({ kind: 'constant', I0 }, 1000, p.dt);
    const r = simulate(p, I);
    const t = Array.from(r.t).slice(-Math.round(WINDOW / p.dt));
    const v = Array.from(r.V).slice(-t.length);
    render(t, v, r.spikes, t[0]);
    rateEl.textContent = r.spikes.length;
  };
  slider.addEventListener('input', () => { I0 = +slider.value; readout(); draw(); });
  readout(); draw();
} else {
  slider.addEventListener('input', () => { I0 = +slider.value; readout(); });
  readout();
  advance(1000); // prefill one simulated second
  let last = performance.now();
  let lastRate = 0;
  function frame(now) {
    const realDt = Math.min(now - last, 100);
    last = now;
    advance(realDt / SLOWDOWN);
    render(ts, vs, spikes, tNow - WINDOW);
    if (now - lastRate > 250) {
      rateEl.textContent = liveRate();
      lastRate = now;
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

// lesson progress on the track list
const st = document.getElementById('lif-state');
function showProgress() {
  const { done, total } = lessonProgress('lif');
  st.textContent = !done ? 'Open' : done === total ? 'Completed' : `${done} of ${total} done`;
}
if (st) { showProgress(); document.addEventListener('progress-change', showProgress); }
