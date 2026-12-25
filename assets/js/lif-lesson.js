// Lesson 1: the leaky integrate-and-fire neuron — page logic.
import { DEFAULTS, makeInput, simulate, spikeStats, analyticRate, rheobase, fiCurve, eulerCheck } from './lif.js';
import { Plot } from './plot.js';
import { markDone, isDone, lessonProgress, resetLesson, LESSONS } from './progress.js';
import { initPythonLab } from './pylab.js';

const LESSON = 'lif';
const $ = (id) => document.getElementById(id);
const css = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
const T_LAB = 500;
const SPIKE_TOP = 20;

// ------------------------------------------------------------------ lab state
const state = {
  p: { ...DEFAULTS, T: T_LAB },
  input: { kind: 'constant', I0: 2, amp: 0.8, freq: 8 },
  seed: 1,
};

const SLIDERS = [
  // id, where, key, format
  ['c-I0', 'input', 'I0', (v) => `${v.toFixed(2)} nA`],
  ['c-amp', 'input', 'amp', (v) => `${v.toFixed(2)} nA`],
  ['c-freq', 'input', 'freq', (v) => `${v} Hz`],
  ['c-tau', 'p', 'tau', (v) => `${v} ms`],
  ['c-R', 'p', 'R', (v) => `${v} MΩ`],
  ['c-Vth', 'p', 'Vth', (v) => `${v} mV`],
  ['c-Vreset', 'p', 'Vreset', (v) => `${v} mV`],
  ['c-tref', 'p', 'tref', (v) => `${v} ms`],
  ['c-sigma', 'p', 'sigma', (v) => `${v.toFixed(1)} mV`],
];

const PRESETS = {
  defaults: { p: {}, input: { kind: 'constant', I0: 2 } },
  silent: { p: {}, input: { kind: 'constant', I0: 1.45 } },
  fast: { p: { tau: 5, tref: 1, Vreset: -60 }, input: { kind: 'constant', I0: 4 } },
  noisy: { p: { sigma: 3 }, input: { kind: 'constant', I0: 1.4 } },
};

const vPlot = new Plot($('v-plot'), {
  height: 270, xLabel: 'time (ms)', yLabel: 'voltage (mV)', yDomain: [-85, 25], xDomain: [0, T_LAB],
  ariaLabel: 'Membrane voltage over one second of simulation',
  tooltip: (x, data, nearest) => {
    const l = data.lines[0]; const i = nearest(l.x);
    return `<b>t = ${l.x[i].toFixed(1)} ms</b><br>V = ${l.y[i].toFixed(2)} mV`;
  },
});
const iPlot = new Plot($('i-plot'), {
  height: 130, xLabel: 'time (ms)', yLabel: 'current (nA)', xDomain: [0, T_LAB], yPad: 0.2,
  margin: { top: 8, right: 18, bottom: 40, left: 58 },
  ariaLabel: 'Input current over one second of simulation',
  tooltip: (x, data, nearest) => {
    const l = data.lines[0]; const i = nearest(l.x);
    return `<b>t = ${l.x[i].toFixed(1)} ms</b><br>I = ${l.y[i].toFixed(2)} nA`;
  },
});
const fiPlot = new Plot($('fi-plot'), {
  height: 280, xLabel: 'input current I (nA)', yLabel: 'firing rate (Hz)', xDomain: [0, 6], yPad: 0.05,
  ariaLabel: 'Firing rate against input current: formula and simulation',
  tooltip: (x, data, nearest) => {
    const f = data.lines[0], s = data.points[0];
    const i = nearest(f.x), j = nearest(s.x);
    return `<b>I = ${f.x[i].toFixed(2)} nA</b><br><span class="sw" style="background:${f.color}"></span>formula: ${f.y[i].toFixed(1)} Hz` +
      `<br><span class="sw" style="background:${s.color}"></span>simulator at ${s.x[j].toFixed(1)} nA: ${s.y[j].toFixed(1)} Hz`;
  },
});

// Downsample a long trace for drawing: keep min & max per pixel bucket so spikes and resets survive.
function decimate(t, v, buckets) {
  const n = t.length;
  if (n <= buckets * 2) return { x: Array.from(t), y: Array.from(v) };
  const x = [], y = [];
  const size = n / buckets;
  for (let b = 0; b < buckets; b++) {
    const a = Math.floor(b * size), z = Math.min(n, Math.floor((b + 1) * size));
    let lo = a, hi = a;
    for (let k = a; k < z; k++) { if (v[k] < v[lo]) lo = k; if (v[k] > v[hi]) hi = k; }
    const [f, s] = lo < hi ? [lo, hi] : [hi, lo];
    x.push(t[f], t[s]); y.push(v[f], v[s]);
  }
  return { x, y };
}

function fmtNum(v, d = 1) { return Number.isFinite(v) ? v.toFixed(d) : '–'; }

let fiTimer = null;
let lastRun = null;

function runLab() {
  const { p, input, seed } = state;
  const I = makeInput(input, p.T, p.dt);
  const run = simulate(p, I, { seed });
  const stats = spikeStats(run.spikes, p.T);
  lastRun = { run, stats };

  const tr = decimate(run.t, run.V, 900);
  vPlot.set({
    lines: [{ x: tr.x, y: tr.y, color: css('--accent'), width: 1.6, label: 'V' }],
    vlines: [{ x: run.spikes, y0: p.Vth, y1: SPIKE_TOP, color: css('--spike'), width: 1.5 }],
    hlines: [
      { y: p.Vth, label: `threshold ${p.Vth} mV`, color: css('--plot-axis') },
      { y: p.EL, label: `rest ${p.EL} mV`, color: css('--plot-axis'), dash: [2, 5], labelBelow: true },
    ],
  });
  const ti = decimate(run.t, I, 600);
  iPlot.set({
    lines: [{ x: ti.x, y: ti.y, color: css('--input'), width: 1.6, label: 'I' }],
    hlines: [{ y: rheobase(p), label: `rheobase ${rheobase(p).toFixed(2)} nA`, color: css('--plot-axis') }],
  });

  const constant = input.kind === 'constant';
  $('r-count').textContent = stats.count;
  $('r-rate').textContent = fmtNum(stats.rateISI);
  $('r-theory').textContent = constant ? fmtNum(analyticRate(p, input.I0)) : '–';
  $('r-isi').textContent = fmtNum(stats.meanISI);
  $('r-cv').textContent = fmtNum(stats.cvISI, 2);

  renderLabChecks(stats);
  autoChallenges(stats);
  renderExport();
  clearTimeout(fiTimer);
  fiTimer = setTimeout(renderFI, 120);
}

function check(level, html) { return `<div class="check ${level}">${html}</div>`; }

function renderLabChecks(stats) {
  const { p, input, seed } = state;
  const out = [];
  const rh = rheobase(p);
  if (p.Vreset >= p.Vth) {
    out.push(check('fail', `<span><b>Reset is at or above threshold.</b> After every spike the neuron is already over threshold, so it fires the moment each refractory period ends. The rate now only measures t_ref. A real model is never set up this way.</span>`));
  } else if (p.tref === 0 && stats.rateISI > 500) {
    out.push(check('warn', `<span><b>${Math.round(stats.rateISI)} Hz is faster than real neurons fire.</b> With no refractory period nothing limits the rate except the time step. Real neurons top out at a few hundred Hz.</span>`));
  }
  if (input.kind === 'constant' && p.sigma === 0 && input.I0 < rh && p.Vreset < p.Vth) {
    const vinf = p.EL + p.R * input.I0;
    out.push(check('ok', `<span><b>Below rheobase.</b> V settles at V<sub>∞</sub> = ${vinf.toFixed(1)} mV, under the ${p.Vth} mV threshold, so it never spikes. Rheobase for these settings is ${rh.toFixed(2)} nA.</span>`));
  }
  if (p.sigma > 0) {
    out.push(check('warn', `<span><b>Noise is on.</b> The "theory" number assumes no noise, so expect them to differ. Seed ${seed} reproduces this exact trace.</span>`));
  } else if (input.kind !== 'constant') {
    out.push(check('warn', `<span><b>The input changes over time.</b> The "theory" formula only covers constant current, so it isn't shown.</span>`));
  }
  $('lab-checks').innerHTML = out.slice(0, 2).join('');
}

function renderFI() {
  const { p, input } = state;
  const q = { ...p, sigma: 0 };
  const fx = [], fy = [];
  for (let I = 0; I <= 6.0001; I += 0.01) { fx.push(+I.toFixed(2)); fy.push(analyticRate(q, I)); }
  const currents = [];
  for (let I = 0; I <= 6.0001; I += 0.25) currents.push(+I.toFixed(2));
  const sim = fiCurve(q, currents);
  const pts = [{ x: sim.map((d) => d.I), y: sim.map((d) => d.rate), color: css('--spike'), r: 4 }];
  if (input.kind === 'constant') pts.push({ x: [input.I0], y: [analyticRate(q, input.I0)], color: css('--ink'), r: 5.5 });
  fiPlot.set({ lines: [{ x: fx, y: fy, color: css('--accent'), width: 2, label: 'formula' }], points: pts });
  const rh = rheobase(q);
  $('fi-note').textContent = `Rheobase for the lab's settings: ${rh.toFixed(2)} nA. With t_ref = ${q.tref} ms the rate can never pass ${q.tref > 0 ? Math.round(1000 / q.tref) + ' Hz' : 'any limit (t_ref is 0)'}.` +
    (input.kind === 'constant' ? '' : ' Your I₀ isn\'t marked because the lab input isn\'t constant.');
}

// ------------------------------------------------------------------ controls
function syncControls() {
  for (const [id, where, key, f] of SLIDERS) {
    const el = $(id);
    const v = state[where][key];
    el.value = v;
    $('o' + id.slice(1)).textContent = f(+v);
  }
  document.querySelectorAll('[data-kind]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.kind === state.input.kind)));
  document.querySelectorAll('[data-show="sine"]').forEach((el) => { el.hidden = state.input.kind !== 'sine'; });
  $('c-I0-label').textContent = state.input.kind === 'sine' ? 'Mean current I₀' : state.input.kind === 'step' ? 'Step current I₀ (100–400 ms)' : 'Current I₀';
  $('o-seed').textContent = state.seed;
}

let raf = null;
function schedule() { if (raf) return; raf = requestAnimationFrame(() => { raf = null; runLab(); }); }

for (const [id, where, key, f] of SLIDERS) {
  $(id).addEventListener('input', (e) => {
    state[where][key] = +e.target.value;
    $('o' + id.slice(1)).textContent = f(+e.target.value);
    schedule();
  });
}
document.querySelectorAll('[data-kind]').forEach((b) => b.addEventListener('click', () => {
  state.input.kind = b.dataset.kind; syncControls(); schedule();
}));
document.querySelectorAll('[data-preset]').forEach((b) => b.addEventListener('click', () => {
  const pr = PRESETS[b.dataset.preset];
  state.p = { ...DEFAULTS, T: T_LAB, ...pr.p };
  state.input = { kind: 'constant', I0: 2, amp: 0.8, freq: 8, ...pr.input };
  syncControls(); schedule();
}));
$('new-seed').addEventListener('click', () => { state.seed = 1 + Math.floor(Math.random() * 99999); syncControls(); schedule(); });

// ------------------------------------------------------------------ challenges
function setChallengeUI() {
  document.querySelectorAll('.challenge').forEach((c) => {
    const done = isDone(LESSON, c.dataset.item);
    c.classList.toggle('done', done);
    c.querySelector('.status').textContent = done ? '✓ Done' : 'Not done';
  });
  const { done, total } = lessonProgress(LESSON);
  $('prog-count').textContent = `${done} of ${total}`;
  $('prog-bar').style.width = `${(100 * done) / total}%`;
  document.querySelectorAll('#prog-list li').forEach((li) => li.classList.toggle('done', isDone(LESSON, li.dataset.item)));
}
document.addEventListener('progress-change', setChallengeUI);
$('prog-reset').addEventListener('click', () => { resetLesson(LESSON); });

function feedback(item, ok, msg) {
  const box = document.querySelector(`.challenge[data-item="${item}"] .feedback`);
  box.className = 'feedback ' + (ok ? 'good' : 'nope');
  box.textContent = msg;
  if (ok) markDone(LESSON, item);
}

const ANSWERS = {
  'rheobase': (v) => Math.abs(v - 1.5) <= 0.01
    ? [true, 'Correct: (−50 − (−65)) / 10 = 1.5 nA. In the lab, 1.49 nA stays silent and 1.51 nA fires, slowly.']
    : [false, v > 0 && Math.abs(v * 10 - 1.5) < 0.1 ? 'Check your units: MΩ × nA = mV, so divide the 15 mV gap by 10 MΩ.' : 'Not quite. What current makes E_L + R·I equal −50 mV?'],
  'max-rate': (v) => Math.abs(v - 200) <= 1
    ? [true, 'Correct: the climb to threshold shrinks toward zero, so T → t_ref = 5 ms, and 1 / 5 ms = 200 Hz.']
    : [false, Math.abs(v - 0.2) < 0.01 ? 'That\'s in spikes per millisecond. Convert to per second.' : 'Not quite. With infinite current, how long is one cycle?'],
  'euler-unstable': (v) => Math.abs(v - 20) <= 0.5
    ? [true, 'Correct: at Δt = 2τ = 20 ms the factor 1 − Δt/τ is −1, so the error flips sign and never shrinks. Any larger step and |factor| > 1, so it grows.']
    : [false, v >= 10 && v < 19.5 ? 'At that step Euler overshoots and zig-zags, but the zig-zags still shrink. Keep going.' : v > 20.5 ? 'That\'s unstable, but there\'s a smaller step where it starts. Look at when |1 − Δt/τ| reaches 1.' : 'Not quite. Try larger steps in the explorer.'],
};
document.querySelectorAll('[data-check]').forEach((b) => b.addEventListener('click', () => {
  const item = b.dataset.check;
  const input = b.parentElement.querySelector('input');
  const v = parseFloat(String(input.value).replace(',', '.'));
  if (!Number.isFinite(v)) { feedback(item, false, 'Enter a number first.'); return; }
  const [ok, msg] = ANSWERS[item](v);
  feedback(item, ok, msg);
}));
document.querySelectorAll('.answer input').forEach((i) => i.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') i.parentElement.querySelector('[data-check]').click();
}));

function autoChallenges(stats) {
  const { p, input } = state;
  const plain = input.kind === 'constant' && p.Vreset < p.Vth;
  // 40 Hz
  const fbT = $('fb-target');
  if (plain && p.sigma === 0) {
    const r = stats.rateISI;
    if (Math.abs(r - 40) <= 1) { fbT.className = 'feedback good'; fbT.textContent = `Hit: ${r.toFixed(1)} Hz.`; markDone(LESSON, 'target-rate'); }
    else if (!isDone(LESSON, 'target-rate')) { fbT.className = 'feedback'; fbT.textContent = `The lab is at ${r.toFixed(1)} Hz.`; }
  } else if (!isDone(LESSON, 'target-rate')) { fbT.className = 'feedback'; fbT.textContent = 'Switch the lab to constant input with no noise.'; }
  // noise-driven
  const fbN = $('fb-noise');
  const rh = rheobase(p);
  if (plain && p.sigma > 0 && input.I0 < rh) {
    if (stats.rateCount >= 5) { fbN.className = 'feedback good'; fbN.textContent = `Done: ${stats.rateCount.toFixed(0)} spikes per second with I₀ = ${input.I0.toFixed(2)} nA, below the ${rh.toFixed(2)} nA rheobase.`; markDone(LESSON, 'noise-driven'); }
    else if (!isDone(LESSON, 'noise-driven')) { fbN.className = 'feedback'; fbN.textContent = `${stats.rateCount.toFixed(0)} spikes per second so far. More noise, or a current closer to rheobase.`; }
  } else if (!isDone(LESSON, 'noise-driven')) {
    fbN.className = 'feedback';
    fbN.textContent = input.kind !== 'constant' ? 'Use constant input.' : p.sigma === 0 ? 'Turn the noise up.' : `Lower I₀ below the rheobase (${rh.toFixed(2)} nA).`;
  }
}

// ------------------------------------------------------------------ Euler explorer
const DT_STEPS = [0.1, 0.2, 0.5, 1, 1.5, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 24, 26, 28, 30];
const eDt = $('e-dt');
eDt.max = DT_STEPS.length - 1;
eDt.value = DT_STEPS.indexOf(5);
const ePlot = new Plot($('euler-plot'), {
  height: 260, xLabel: 'time (ms)', yLabel: 'voltage (mV)', xDomain: [0, 100], yDomain: [-80, -38],
  ariaLabel: 'Exact solution compared with Euler steps',
});
function runEuler() {
  const dt = DT_STEPS[+eDt.value];
  const tau = +$('e-tau').value;
  $('o-edt').textContent = `${dt} ms`;
  $('o-etau').textContent = `${tau} ms`;
  const p = { ...DEFAULTS, tau };
  const I = 1.2, vinf = p.EL + p.R * I;
  const exact = (t) => vinf + (p.EL - vinf) * Math.exp(-t / tau);
  const ex = [], ey = [];
  for (let t = 0; t <= 100.0001; t += 0.2) { ex.push(t); ey.push(exact(t)); }
  const px = [0], py = [p.EL];
  let V = p.EL, maxErr = 0, n = 0;
  for (let t = dt; t <= 100 + 1e-9; t += dt) {
    V = V + (dt / tau) * (-(V - p.EL) + p.R * I);
    n++;
    px.push(t); py.push(V);
    maxErr = Math.max(maxErr, Math.abs(V - exact(t)));
  }
  ePlot.set({
    lines: [
      { x: ex, y: ey, color: css('--accent'), width: 2, label: 'exact' },
      { x: px, y: py, color: css('--spike'), width: 1.2, label: 'Euler', dash: [3, 3] },
    ],
    points: [{ x: px, y: py, color: css('--spike'), r: dt >= 2 ? 4.5 : 2.5 }],
    hlines: [{ y: vinf, label: `V∞ = ${vinf} mV`, color: css('--plot-axis') }],
  });
  const c = eulerCheck(dt, tau);
  $('e-steps').textContent = n;
  $('e-err').textContent = maxErr > 9999 ? maxErr.toExponential(1) : maxErr.toFixed(maxErr < 1 ? 3 : 1);
  $('e-factor').textContent = c.factor.toFixed(2);
  $('euler-check').innerHTML = check(c.level, `<span>${c.message.replace(/dt/g, 'Δt')}</span>`);
}
eDt.addEventListener('input', runEuler);
$('e-tau').addEventListener('input', runEuler);

// ------------------------------------------------------------------ export
let exportTab = 'numpy';
function f(v) { return Number.isInteger(v) ? v.toFixed(1) : String(+v.toFixed(4)); }
function renderExport() {
  const { p, input, seed } = state;
  const lines = [];
  if (exportTab === 'numpy') {
    const inputCode = input.kind === 'step'
      ? `I = np.where((t >= 100) & (t < 400), ${f(input.I0)}, 0.0)   # nA, step from 100 to 400 ms`
      : input.kind === 'sine'
        ? `I = ${f(input.I0)} + ${f(input.amp)} * np.sin(2 * np.pi * ${f(input.freq)} * t / 1000)   # nA`
        : `I = np.full_like(t, ${f(input.I0)})   # nA, constant`;
    lines.push(
      `# lif_numpy.py — exported from NeuroBridge, lesson 1`,
      `# Units: ms, mV, MΩ, nA   (MΩ × nA = mV)`,
      `import numpy as np`,
      `import matplotlib.pyplot as plt`,
      ``,
      `E_L, V_th, V_reset = ${f(p.EL)}, ${f(p.Vth)}, ${f(p.Vreset)}   # mV`,
      `tau, R, t_ref = ${f(p.tau)}, ${f(p.R)}, ${f(p.tref)}          # ms, MΩ, ms`,
      `sigma = ${f(p.sigma)}                                 # voltage noise, mV`,
      `dt, T = ${f(p.dt)}, ${f(p.T)}                            # ms`,
      ``,
      `t = np.arange(int(round(T / dt)) + 1) * dt`,
      inputCode,
      `rng = np.random.default_rng(${seed})`,
      ``,
      `V = np.empty_like(t)`,
      `V[0] = E_L`,
      `spikes = []`,
      `ref_steps, ref_left = int(round(t_ref / dt)), 0`,
      `for k in range(len(t) - 1):`,
      `    if ref_left > 0:`,
      `        V[k + 1] = V_reset`,
      `        ref_left -= 1`,
      `        continue`,
      `    v = V[k] + dt / tau * (-(V[k] - E_L) + R * I[k])`,
      `    if sigma > 0:`,
      `        v += sigma * np.sqrt(2 * dt / tau) * rng.standard_normal()`,
      `    if v >= V_th:`,
      `        spikes.append(t[k + 1])`,
      `        v = V_reset`,
      `        ref_left = ref_steps`,
      `    V[k + 1] = v`,
      ``,
      `print(f"{len(spikes)} spikes in {T:.0f} ms")`,
      `plt.plot(t, V)`,
      `plt.vlines(spikes, V_th, 20, color="tab:orange")`,
      `plt.xlabel("time (ms)"); plt.ylabel("V (mV)")`,
      `plt.show()`,
    );
    if (p.sigma > 0) lines.splice(2, 0, `# Note: NumPy's random numbers differ from the lab's, so a noisy trace won't match spike for spike.`);
  } else {
    const noise = p.sigma > 0;
    const method = !noise && input.kind === 'constant' ? 'exact' : 'euler';
    const iDef = input.kind === 'step'
      ? [`stim = TimedArray(np.array([0, 1, 1, 1, 0]) * I0, dt=100*ms)   # on from 100 to 400 ms`, ``]
      : [];
    const iEq = input.kind === 'step' ? `I_in = stim(t) : amp` : input.kind === 'sine' ? `I_in = I0 + I_amp*sin(2*pi*f_in*t) : amp` : `I_in = I0 : amp`;
    lines.push(
      `# lif_brian2.py — exported from NeuroBridge, lesson 1`,
      `# Run:  pip install brian2 matplotlib   then   python lif_brian2.py`,
      `from brian2 import *`,
      `import matplotlib.pyplot as plt`,
      ``,
      `start_scope()`,
      `defaultclock.dt = ${f(p.dt)}*ms`,
      `seed(${seed})`,
      ``,
      `E_L = ${f(p.EL)}*mV`,
      `V_th = ${f(p.Vth)}*mV`,
      `V_reset = ${f(p.Vreset)}*mV`,
      `tau = ${f(p.tau)}*ms`,
      `R = ${f(p.R)}*Mohm`,
      `I0 = ${f(input.I0)}*nA`,
      ...(input.kind === 'sine' ? [`I_amp = ${f(input.amp)}*nA`, `f_in = ${f(input.freq)}*Hz`] : []),
      ...(noise ? [`sigma = ${f(p.sigma)}*mV`] : []),
      ``,
      ...iDef,
      `eqs = '''`,
      `dv/dt = (-(v - E_L) + R*I_in) / tau${noise ? ' + sigma*sqrt(2/tau)*xi' : ''} : volt (unless refractory)`,
      iEq,
      `'''`,
      ``,
      `G = NeuronGroup(1, eqs, threshold='v >= V_th', reset='v = V_reset',`,
      `                refractory=${f(p.tref)}*ms, method='${method}')`,
      `G.v = E_L`,
      `M = StateMonitor(G, 'v', record=0)`,
      `S = SpikeMonitor(G)`,
      `run(${f(p.T)}*ms)`,
      ``,
      `print(f"{S.num_spikes} spikes, rate {S.num_spikes / (${f(p.T)}*ms)}")`,
      `plt.plot(M.t/ms, M.v[0]/mV)`,
      `plt.xlabel('time (ms)'); plt.ylabel('V (mV)')`,
      `plt.show()`,
    );
  }
  $('export-code').textContent = lines.join('\n');
}
document.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => {
  exportTab = b.dataset.tab;
  document.querySelectorAll('[data-tab]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
  renderExport();
}));
$('copy-code').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText($('export-code').textContent); $('copy-code').textContent = 'Copied'; }
  catch { $('copy-code').textContent = 'Select the code to copy it'; }
  setTimeout(() => { $('copy-code').textContent = 'Copy code'; }, 1800);
});

// ------------------------------------------------------------------ table of contents highlight
const tocLinks = [...document.querySelectorAll('.toc a')];
const io = new IntersectionObserver((entries) => {
  for (const e of entries) if (e.isIntersecting) {
    tocLinks.forEach((a) => a.classList.toggle('active', a.getAttribute('href') === '#' + e.target.id));
  }
}, { rootMargin: '-20% 0px -70% 0px' });
document.querySelectorAll('.content > section').forEach((s) => io.observe(s));

// ------------------------------------------------------------------ start
syncControls();
runLab();
runEuler();
setChallengeUI();
initPythonLab({
  onPass: () => markDone(LESSON, 'python-lab'),
  reference: (params, I) => simulate(params, I),
  makeInput,
  css,
});
window.matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', () => { runLab(); runEuler(); });
void LESSONS;
