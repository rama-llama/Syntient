// The model neuron: a noisy integrate-and-fire cell (wasm/model.c) asked to follow a recorded neuron's average
// responses, then checked against it. python/neurobridge/model.py does the same thing slowly, as a reference.
let wasm = null, NORMAL = null;
export async function loadModel(source) {
  const bytes = source || await (await fetch(new URL('./model.wasm', import.meta.url))).arrayBuffer();
  wasm = (await WebAssembly.instantiate(bytes, {})).instance.exports;
}
export const TICK = 1e-5;
export const START = { lif: true, after: false, group: false, tau: 15, sigma: 0.4, refractory: 2, burst: 0, adapt: 0 };
const BURST_TAU = 4, ADAPT_TAU = 100, PER = 5, MOST = 400000;

// 65,536 evenly spaced points of the normal curve (Acklam's inverse, plenty exact for this)
function normals() {
  if (NORMAL) return NORMAL; const a = [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716, 2.506628277459239], b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572], c = [-0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783], d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416];
  const tail = (q) => (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  NORMAL = Float32Array.from({ length: 65536 }, (_, i) => { const p = (i + 0.5) / 65536; if (p < 0.02425) return tail(Math.sqrt(-2 * Math.log(p))); if (p > 0.97575) return -tail(Math.sqrt(-2 * Math.log(1 - p))); const q = p - 0.5, r = q * q; return (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1); });
  return NORMAL;
}

// Rate (Hz) with constant input: Siegert's formula, by Simpson's rule
function erf(x) { const t = 1 / (1 + 0.5 * Math.abs(x)), y = t * Math.exp(-x * x - 1.26551223 + t * (1.00002368 + t * (0.37409196 + t * (0.09678418 + t * (-0.18628806 + t * (0.27886807 + t * (-1.13520398 + t * (1.48851587 + t * (-0.82215223 + t * 0.17087277))))))))); return x >= 0 ? 1 - y : y - 1; }
export function steadyRate(level, tau, sigma, refractory) {
  const lo = -level / (sigma * Math.SQRT2), hi = (1 - level) / (sigma * Math.SQRT2), n = 400, h = (hi - lo) / n, k = Math.sqrt(Math.PI);
  const f = (v) => (v < -4 ? 1 / (k * -v) * (1 - 1 / (2 * v * v) + 3 / (4 * v ** 4)) : Math.exp(Math.min(v * v, 600)) * (1 + erf(v)));
  let s = f(lo) + f(hi); for (let i = 1; i < n; i++) s += f(lo + i * h) * (i % 2 ? 4 : 2); return 1000 / (refractory + tau * k * s * h / 3);
}
function levels(rate, p) {
  const x = [], f = []; for (let i = 0; i < 60; i++) x.push(1 - 5 * p.sigma + 5 * p.sigma * i / 59); for (let i = 0; i < 80; i++) x.push(1.02 * (60 / 1.02) ** (i / 79)); for (const v of x) f.push(Math.log(steadyRate(v, p.tau, p.sigma, p.refractory)));
  // One lookup per rate would be slow, so make an even table first
  const N = 2048, a = Math.log(0.02), z = Math.log(1000), T = new Float32Array(N + 1); for (let i = 0, k = 0; i <= N; i++) { const q = a + (z - a) * i / N; while (k < f.length - 2 && f[k + 1] < q) k++; T[i] = x[k] + (x[k + 1] - x[k]) * Math.max(0, Math.min(1, (q - f[k]) / (f[k + 1] - f[k]))); }
  return Float32Array.from(rate, (r) => { const u = Math.max(0, Math.min(N - 1e-3, (Math.log(Math.max(r, 0.02)) - a) / (z - a) * N)), i = Math.floor(u); return T[i] + (T[i + 1] - T[i]) * (u - i); });
}

// The rate the model should follow, each millisecond. d: from Python. trials: { start, cond } or null.
export function wanted(d, trials, group) {
  const n = Math.floor(d.end * 1000), r = new Float32Array(n).fill(d.base);
  if (d.shape) { const [, nb] = d.shape.shape; trials.start.forEach((t, i) => { const a = Math.round(t * 1000), c = trials.cond[i] * nb; for (let k = 0; k < nb * 10 && a + k < n; k++) r[a + k] = d.shape[c + Math.floor(k / 10)]; }); }
  if (group && d.drift) { const m = d.drift.length; for (let i = 0; i < n; i++) { const u = Math.max(0, Math.min(m - 1.001, i / 500 - 0.5)), k = Math.floor(u); r[i] *= Math.exp(d.follow[0] + d.follow[1] * (d.drift[k] + (d.drift[k + 1] - d.drift[k]) * (u - k))); } }
  return r;
}

let room = null;
function memory(n) {
  if (!room || room.n < n) { const at = (wasm.__heap_base.value + 15) & ~15; room = { n, x: at, g: at + n * 4, o: at + n * 4 + 262144, t: at + n * 4 + 262144 + MOST * 4 }; const need = room.t + n * 4 - wasm.memory.buffer.byteLength; if (need > 0) wasm.memory.grow(Math.ceil(need / 65536)); new Float32Array(wasm.memory.buffer, room.g, 65536).set(normals()); room.has = null; }
  return room;
}
function run(input, p, seed, trace = false) {
  const m = memory(input.length); if (m.has !== input) { new Float32Array(wasm.memory.buffer, m.x, input.length).set(input); m.has = input; }
  const c = wasm.run(m.x, input.length, m.g, p.lif ? 1 : 0, PER, p.tau, p.sigma, p.refractory, p.after ? p.burst : 0, BURST_TAU, p.after ? p.adapt : 0, ADAPT_TAU, seed, m.o, MOST, trace ? m.t : 0);
  const spikes = new Int32Array(wasm.memory.buffer, m.o, c).slice(); return trace ? { spikes, volts: new Float32Array(wasm.memory.buffer, m.t, input.length).slice() } : spikes;
}
const mean = (a) => { let s = 0; for (const v of a) s += v; return s / a.length; };

// After-effects change the rate, so nudge the input until the average rate comes out right
export function prepare(rate, p, tries = 5) {
  if (!p.lif) return Object.assign(rate, { gain: 1 }); const want = mean(rate); let gain = 1, input = levels(rate, p);
  for (let i = 0; i < (p.after && (p.burst || p.adapt) ? tries : Math.min(tries, 2)); i++) { const reps = rate.length > 100000 ? 2 : 1, got = Array.from({ length: reps }, (_, k) => run(input, p, 900 + i + 50 * k).length).reduce((a, v) => a + v) / reps / (rate.length / 1000), q = Math.max(0.4, Math.min(2.5, want / Math.max(got, 0.05))); if (Math.abs(q - 1) < 0.015) break; gain = Math.max(0.02, Math.min(50, gain * q)); input = levels(rate.map((v) => v * gain), p); }
  return Object.assign(input, { gain }); // Python can repeat this
}
export const simulate = (input, p, seed) => run(input, p, seed);
// The voltage behind one run: same seed, same spikes
export const trace = (input, p, seed) => run(input, p, seed, true).volts;

// ---------------------------------------------------------------- what to compare
export const CHECKS = [
  { id: 'response', name: 'Response to trials', low: 'The model misses part of how it responds.', high: '', side: 'low', digits: 2, needs: 'trials' },
  { id: 'spread', name: 'Change from trial to trial', low: 'The real neuron is steadier than the model.', high: 'The real neuron varies more from trial to trial.', digits: 2, needs: 'trials' },
  { id: 'even', name: 'Evenness of gaps', low: 'The real neuron fires more evenly.', high: 'The real neuron fires more unevenly.', digits: 2 },
  { id: 'bursts', name: 'Bursts', low: 'The real neuron bursts less.', high: 'The real neuron fires in bursts and the model doesn’t.', digits: 1, unit: '%' },
  { id: 'rhythm', name: 'Rhythm', low: 'The model is more rhythmic than the real neuron.', high: 'The real neuron has a rhythm the model lacks.', digits: 2 },
  { id: 'drift', name: 'Slow ups and downs', low: 'The real neuron is steadier over minutes.', high: 'The real neuron drifts in a way the model doesn’t.', digits: 2 },
];
const COS = Array.from({ length: 37 }, (_, i) => { const hz = 8 + i * 2; return Float32Array.from({ length: 121 }, (_, k) => Math.cos(2 * Math.PI * hz * k / 1000) * (0.5 + 0.5 * Math.cos(Math.PI * k / 121))); });
function evenness(s) { let lv = 0; for (let i = 2; i < s.length; i++) { const g = s[i] - s[i - 1], f = s[i - 1] - s[i - 2], q = (f - g) / (f + g || 1); lv += q * q; } return 3 * lv / Math.max(s.length - 2, 1); }
const SOFT = [0.532, 0.219, 0.0152].map((v) => v / (0.532 + 2 * (0.219 + 0.0152))); // 15 ms bell in 20 ms steps, as in Python
function soften(y, k, n) { const o = new Float64Array(y.length); for (let q = 0; q < k; q++) for (let b = 0; b < n; b++) for (let e = -2; e <= 2; e++) o[q * n + b] += SOFT[Math.abs(e)] * y[q * n + Math.max(0, Math.min(n - 1, b + e))]; return o; }
function agree(x, y) { const a = mean(x), b = mean(y); let xx = 0, yy = 0, xy = 0; for (let i = 0; i < x.length; i++) { xx += (x[i] - a) ** 2; yy += (y[i] - b) ** 2; xy += (x[i] - a) * (y[i] - b); } return xy / Math.sqrt(Math.max(xx * yy, 1e-18)); }
// Numbers that describe a spike train. The same code measures the recording and every simulation.
export function describe(s, d, trials) {
  const out = {}, T = d.end; let quick = 0; for (let i = 1; i < s.length; i++) if (s[i] - s[i - 1] < 800) quick++;
  out.even = evenness(s); out.bursts = 100 * quick / Math.max(s.length - 1, 1);
  // Rhythm: the strongest bump between 8 and 80 Hz in the pattern of delays, against what shapeless delays would give
  const ac = new Float64Array(121); for (let i = 0; i < s.length; i++) for (let j = i + 1; j < s.length && s[j] - s[i] < 12050; j++) ac[Math.round((s[j] - s[i]) / 100)]++;
  let base = 0; for (let k = 10; k <= 120; k++) base += ac[k] / 111; const pw = COS.map((c) => { let q = 0; for (let k = 10; k <= 120; k++) q += (ac[k] - base) * c[k]; return q / Math.max(base, 1e-9) / 55; });
  let top = 0; for (let i = 4; i < 33; i++) top = Math.max(top, pw[i] - (pw[i - 4] + pw[i + 4]) / 2); out.rhythm = top;
  const block = Math.max(5, T / 60), nb = Math.floor(T / block), c = new Float64Array(nb); for (const t of s) { const b = Math.floor(t * TICK / block); if (b < nb) c[b]++; } const m = mean(c); out.drift = Math.sqrt(mean(c.map((v) => (v - m) ** 2))) / Math.max(m, 1e-9);
  if (trials && d.shape) {
    const [k, cells] = d.shape.shape, w = 2, bins = Math.floor(cells / w), y = [new Float64Array(k * bins), new Float64Array(k * bins)], per = [new Float64Array(k), new Float64Array(k)], sum = new Float64Array(k), sq = new Float64Array(k); let p = 0;
    const starts = trials.start; for (let i = 0; i < starts.length; i++) {
      const h = d.half[i]; if (h < 0) continue; const a = starts[i] / TICK, z = a + d.post / TICK, q = trials.cond[i]; while (p > 0 && s[p - 1] >= a) p--; while (p < s.length && s[p] < a) p++; let count = 0; per[h][q]++;
      for (let j = p; j < s.length && s[j] < z; j++) { count++; const b = Math.floor((s[j] - a) * TICK / d.step / w); if (b < bins) y[h][q * bins + b]++; } sum[q] += count; sq[q] += count * count;
    }
    for (const h of [0, 1]) for (let q = 0; q < k; q++) for (let b = 0; b < bins; b++) y[h][q * bins + b] /= Math.max(1, per[h][q]);
    out.seen = soften(y[0], k, bins); out.fresh = y[1];
    let f = 0, g = 0; for (let q = 0; q < k; q++) { const n = per[0][q] + per[1][q]; if (n > 2 && sum[q]) { const u = sum[q] / n; f += (sq[q] - n * u * u) / (n - 1); g += u; } } out.spread = f / Math.max(g, 1e-9);
  }
  return out;
}
export function gapShape(s) { const n = 48, c = new Float64Array(n); for (let i = 1; i < s.length; i++) { const x = (Math.log10((s[i] - s[i - 1]) * TICK * 1e3 + 1e-9) + 0.301) / 4.301 * n; if (x < n) c[Math.max(0, Math.floor(x))]++; } const t = Math.max(1, s.length - 1); return c.map((v) => v / t * 100); }

// Compare the recording with many repeats of the model. 99% ranges, so all six checks together rarely cry wolf.
export function score(real, sims, d, trials) {
  const me = describe(real, d, trials), them = sims.map((s) => describe(s, d, trials));
  // Response: the model learned from half the trials; how well does its average match the other half? A repeat of the
  // model is put through the same thing, learning from its own first half, so both pay the same price for noise.
  if (me.fresh) { const m = new Float64Array(me.fresh.length); for (const q of them) for (let i = 0; i < m.length; i++) m[i] += q.fresh[i] / them.length; me.response = agree(m, me.fresh); for (const q of them) q.response = agree(q.seen, q.fresh); }
  return CHECKS.filter((c) => !c.needs || (trials && d.shape)).map((c) => { const v = them.map((q) => q[c.id]), m = mean(v), sd = Math.sqrt(v.reduce((a, q) => a + (q - m) ** 2, 0) / (v.length - 1)) || 1e-6, w = 2.576 * Math.sqrt(1 + 1 / v.length) * sd; return { ...c, real: me[c.id], mean: m, lo: m - w, hi: m + w, z: (me[c.id] - m) / sd, ok: me[c.id] >= m - w && (c.side === 'low' || me[c.id] <= m + w) }; });
}

// Try settings until the gaps between spikes look like the recording's: coarse steps, then fine ones.
// Works on 40 to 100 s from the middle (about 1,500 spikes), which is plenty for gaps and keeps it quick.
export async function fit(real, rate, p, pause = async () => {}) {
  if (!p.lif) return p; const N = rate.length, len = Math.min(N, Math.max(40000, Math.min(100000, Math.round(1500 / Math.max(real.length / N, 1e-6))))), from = Math.floor((N - len) / 2), x = rate.slice(from, from + len), s = real.filter((t) => t >= from * 100 && t < (from + len) * 100), d = { end: len / 1000 };
  if (s.length < 50) return p; const target = gapShape(real).map(Math.sqrt), even = describe(real, { end: N / 1000 }, null).even, g = Float64Array.from({ length: real.length - 1 }, (_, i) => real[i + 1] - real[i]).sort(), floor = g[Math.floor(g.length * 0.005)] / 100, quick = (k) => { let n = 0; for (let i = 1; i < k.length; i++) n += k[i] - k[i - 1] < 800; return Math.sqrt(100 * n / Math.max(1, k.length - 1)); }, fast = quick(real);
  const cost = (t) => { const w = prepare(x, t, 3), sim = [11, 12, 13].map((k) => run(w, t, k)), h = sim.map(gapShape); let c = 0; for (let i = 0; i < target.length; i++) c += (target[i] - Math.sqrt((h[0][i] + h[1][i] + h[2][i]) / 3)) ** 2; return c + 80 * (mean(sim.map(evenness)) - even) ** 2 + 5 * (mean(sim.map(quick)) - fast) ** 2; };
  const knobs = [['tau', [4, 8, 15, 30, 60]], ['sigma', [0.15, 0.25, 0.4, 0.6, 0.9]], ['refractory', [1, 2, 3, Math.max(1, Math.min(8, floor))]], ...(p.after ? [['burst', [0, 0.5, 1, 1.5, 2.2]], ['adapt', [0, 0.05, 0.15, 0.4, 0.8]]] : [])];
  const top = { tau: 80, sigma: 1.2, refractory: 8, burst: 3, adapt: 1 }; let q = { ...p, tau: 15, sigma: 0.4, refractory: 2, burst: 0, adapt: 0 }, best = cost(q);
  if (p.after && even > 1.1) for (const burst of [1, 2]) { const t = { ...q, burst }, c = cost(t); if (c < best) { best = c; q = t; } }
  for (let round = 0; round < 4; round++) for (const [k, grid] of knobs) for (const v of round < 2 ? grid : [q[k] * (round < 3 ? 0.75 : 0.88), q[k] * (round < 3 ? 1.3 : 1.13)]) {
    const t = { ...q, [k]: Math.min(top[k], +v.toPrecision(2)) }; if (t[k] === q[k]) continue; const c = cost(t); if (c < best) { best = c; q = t; } await pause(); }
  return q;
}
