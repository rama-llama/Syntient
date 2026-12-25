// NeuroBridge — leaky integrate-and-fire (LIF) neuron core.
// Pure functions, no DOM. Runs in the browser and in Node (see tests/).
//
// Units used everywhere in this file:
//   time t, dt, tau, tref ...... ms
//   voltage V, EL, Vth, Vreset . mV
//   resistance R ............... MΩ
//   current I .................. nA      (MΩ × nA = mV)
//
// Model:  tau * dV/dt = -(V - EL) + R * I(t)   [+ optional voltage noise]
//         if V >= Vth: record a spike, set V = Vreset, hold for tref ms.

export const DEFAULTS = Object.freeze({
  EL: -65,      // resting (leak reversal) potential, mV
  Vth: -50,     // spike threshold, mV
  Vreset: -65,  // reset potential, mV
  tau: 10,      // membrane time constant, ms
  R: 10,        // membrane resistance, MΩ
  tref: 2,      // absolute refractory period, ms
  dt: 0.1,      // integration time step, ms
  T: 500,       // simulated duration, ms
  sigma: 0,     // voltage noise (stationary SD of the free membrane), mV
});

// ---------------------------------------------------------------- random numbers
// Seeded so every run can be reproduced exactly (same seed -> same trace).
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function gaussianSource(seed) {
  const u = mulberry32(seed);
  let spare = null;
  return function () {
    if (spare !== null) { const s = spare; spare = null; return s; }
    let a = 0;
    while (a === 0) a = u();
    const b = u();
    const r = Math.sqrt(-2 * Math.log(a));
    spare = r * Math.sin(2 * Math.PI * b);
    return r * Math.cos(2 * Math.PI * b);
  };
}

// ---------------------------------------------------------------- input currents
// kind: 'constant' | 'step' | 'sine'
//   constant: I(t) = I0
//   step:     I(t) = I0 for tOn <= t < tOff, else 0
//   sine:     I(t) = I0 + amp * sin(2π f t), f in Hz
export function makeInput({ kind = 'constant', I0 = 2, amp = 1, freq = 10, tOn = 100, tOff = 400 } = {}, T, dt) {
  const n = Math.round(T / dt) + 1;
  const I = new Float64Array(n);
  for (let k = 0; k < n; k++) {
    const t = k * dt;
    if (kind === 'step') I[k] = t >= tOn && t < tOff ? I0 : 0;
    else if (kind === 'sine') I[k] = I0 + amp * Math.sin(2 * Math.PI * freq * t / 1000);
    else I[k] = I0;
  }
  return I;
}

// ---------------------------------------------------------------- one time step
// Advances the membrane by dt. Returns the new voltage (no threshold logic here).
// method 'euler': V + dt/tau * (-(V-EL) + R I)
// method 'exact': exponential integrator, exact when I is constant over the step
export function membraneStep(V, I, p, dt, method = 'euler') {
  const Vinf = p.EL + p.R * I;
  if (method === 'exact') return Vinf + (V - Vinf) * Math.exp(-dt / p.tau);
  return V + (dt / p.tau) * (-(V - p.EL) + p.R * I);
}

// ---------------------------------------------------------------- full simulation
// Returns { t, V, spikes, I } where spikes is an array of spike times (ms).
// The voltage noise term is an Ornstein–Uhlenbeck kick: sigma * sqrt(2 dt / tau) * N(0,1),
// so sigma is the SD the membrane would show without a threshold, independent of dt.
export function simulate(params, I, { method = 'euler', seed = 1, threshold = true } = {}) {
  const p = { ...DEFAULTS, ...params };
  const n = I.length;
  const t = new Float64Array(n);
  const V = new Float64Array(n);
  const spikes = [];
  const gauss = p.sigma > 0 ? gaussianSource(seed) : null;
  const noiseScale = p.sigma > 0 ? p.sigma * Math.sqrt((2 * p.dt) / p.tau) : 0;
  const refSteps = Math.round(p.tref / p.dt);
  let refLeft = 0;
  V[0] = p.EL;
  for (let k = 0; k < n - 1; k++) {
    t[k + 1] = (k + 1) * p.dt;
    if (refLeft > 0) {
      V[k + 1] = p.Vreset;
      refLeft--;
      continue;
    }
    let v = membraneStep(V[k], I[k], p, p.dt, method);
    if (gauss) v += noiseScale * gauss();
    if (threshold && v >= p.Vth) {
      spikes.push(t[k + 1]);
      v = p.Vreset;
      refLeft = refSteps;
    }
    V[k + 1] = v;
  }
  return { t, V, spikes, I };
}

// ---------------------------------------------------------------- theory
// Rheobase: the smallest constant current that ever reaches threshold.
export function rheobase(p) {
  const q = { ...DEFAULTS, ...p };
  return (q.Vth - q.EL) / q.R;
}

// Firing rate (Hz) for constant current, from the closed-form solution:
//   period = tref + tau * ln((EL + R I - Vreset) / (EL + R I - Vth))
export function analyticRate(p, I) {
  const q = { ...DEFAULTS, ...p };
  const Vinf = q.EL + q.R * I;
  if (Vinf <= q.Vth) return 0;
  if (q.Vreset >= q.Vth) return 1000 / Math.max(q.tref, 1e-9);
  const period = q.tref + q.tau * Math.log((Vinf - q.Vreset) / (Vinf - q.Vth));
  return 1000 / period;
}

// ---------------------------------------------------------------- spike statistics
export function spikeStats(spikes, T) {
  const count = spikes.length;
  const isis = [];
  for (let i = 1; i < count; i++) isis.push(spikes[i] - spikes[i - 1]);
  const mean = isis.length ? isis.reduce((a, b) => a + b, 0) / isis.length : NaN;
  let cv = NaN;
  if (isis.length > 1) {
    const varr = isis.reduce((a, b) => a + (b - mean) ** 2, 0) / (isis.length - 1);
    cv = Math.sqrt(varr) / mean;
  }
  return {
    count,
    rateCount: (count / T) * 1000,            // spikes per second over the whole run
    rateISI: isis.length ? 1000 / mean : 0,    // 1 / mean inter-spike interval
    meanISI: mean,
    cvISI: cv,
  };
}

// Simulated f–I curve for constant input; rate from the mean ISI after the first spike.
export function fiCurve(params, currents, opts = {}) {
  const p = { ...DEFAULTS, ...params, T: opts.T ?? 1000 };
  return currents.map((I0) => {
    const I = makeInput({ kind: 'constant', I0 }, p.T, p.dt);
    const { spikes } = simulate(p, I, opts);
    const s = spikeStats(spikes, p.T);
    return { I: I0, rate: s.count >= 2 ? s.rateISI : 0 };
  });
}

// Classifies a time step for the forward-Euler method on this model.
// Euler multiplies the distance to equilibrium by (1 - dt/tau) each step.
export function eulerCheck(dt, tau) {
  const r = dt / tau;
  if (r <= 0.1) return { level: 'ok', factor: 1 - r, message: `dt is at most τ/10, so Euler tracks the true curve closely.` };
  if (r < 1) return { level: 'warn', factor: 1 - r, message: `dt is larger than τ/10: Euler is visibly off. Results depend on your step size.` };
  if (Math.abs(r - 2) < 1e-9) return { level: 'fail', factor: -1, message: `dt = 2τ: the factor is −1, so the error flips sign every step and never shrinks. Any larger step and it grows.` };
  if (r < 2) return { level: 'bad', factor: 1 - r, message: `dt ≥ τ: each step overshoots equilibrium, so the trace zig-zags around it.` };
  return { level: 'fail', factor: 1 - r, message: `dt ≥ 2τ: the error grows every step. Euler is unstable here, so the numbers are meaningless.` };
}
