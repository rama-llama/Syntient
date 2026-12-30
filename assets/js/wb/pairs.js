// Who fires after whom? Counting is C compiled to WebAssembly (wasm/pairs.c); the statistics are here.
let wasm = null;
export async function loadPairs(source) {
  const bytes = source || await (await fetch(new URL('./pairs.wasm', import.meta.url))).arrayBuffer();
  wasm = (await WebAssembly.instantiate(bytes, {})).instance.exports;
}

// Hands out space in WebAssembly's memory, for one calculation at a time
function space(sizes) {
  let at = (wasm.__heap_base.value + 15) & ~15; const ptr = sizes.map((n) => { const p = at; at += (n * 4 + 15) & ~15; return p; });
  const need = at - wasm.memory.buffer.byteLength; if (need > 0) wasm.memory.grow(Math.ceil(need / 65536));
  return { ptr, view: (i) => new Int32Array(wasm.memory.buffer, ptr[i], sizes[i]) };
}

export function correlogram(a, b, step, half, same = false) {
  const m = space([a.length, b.length, 2 * half + 1]); m.view(0).set(a); m.view(1).set(b); m.view(2).fill(0);
  wasm.ccg(m.ptr[0], a.length, m.ptr[1], b.length, step, half, same ? 1 : 0, m.ptr[2]);
  return m.view(2).slice();
}

// Could this timing be chance? Shuffle a's spikes inside short windows many times and see what comes out.
// from, to: delays (in bins) that count towards the p value, in both directions.
export function jitterTest(a, b, step, half, window, reps, from, to, seed = 7) {
  const bins = 2 * half + 1, count = correlogram(a, b, step, half), m = space([a.length, b.length, reps * bins]);
  m.view(0).set(a); m.view(1).set(b); m.view(2).fill(0);
  wasm.jitter(m.ptr[0], a.length, m.ptr[1], b.length, step, half, window, reps, seed, m.ptr[2]);
  const x = m.view(2), mean = new Float64Array(bins), sd = new Float64Array(bins);
  for (let r = 0; r < reps; r++) for (let k = 0; k < bins; k++) mean[k] += x[r * bins + k] / reps;
  for (let r = 0; r < reps; r++) for (let k = 0; k < bins; k++) sd[k] += (x[r * bins + k] - mean[k]) ** 2 / (reps - 1);
  for (let k = 0; k < bins; k++) sd[k] = Math.max(Math.sqrt(sd[k]), 0.5);
  const tested = []; for (let q = from; q <= to; q++) { tested.push(half + q); if (q) tested.push(half - q); }
  // The band is wide enough that 95% of shuffles stay inside it at every delay at once
  const far = (get, list) => { let z = 0; for (const k of list) z = Math.max(z, Math.abs(get(k) - mean[k]) / sd[k]); return z; };
  const all = [...count.keys()], top = [], near = [];
  for (let r = 0; r < reps; r++) { const g = (k) => x[r * bins + k]; top.push(far(g, all)); near.push(far(g, tested)); }
  top.sort((p, q) => p - q);
  const width = top[Math.min(reps - 1, Math.ceil(0.95 * reps) - 1)], seen = far((k) => count[k], tested);
  let best = tested[0]; for (const k of tested) if (Math.abs(count[k] - mean[k]) / sd[k] > Math.abs(count[best] - mean[best]) / sd[best]) best = k;
  return { count, mean, lo: mean.map((v, k) => Math.max(0, v - width * sd[k])), hi: mean.map((v, k) => v + width * sd[k]),
    p: (1 + near.filter((z) => z >= seen - 1e-9).length) / (reps + 1), peak: best - half, more: count[best] > mean[best] };
}

// log of the gamma function (Lanczos), then Poisson tails
function lgamma(x) { const c = [76.18009172947146, -86.50532032941677, 24.01409824083091, -1.231739572450155, 0.1208650973866179e-2, -0.5395239384953e-5]; let y = x, s = 1.000000000190015; const t = x + 5.5 - (x + 0.5) * Math.log(x + 5.5); for (const q of c) s += q / ++y; return -t + Math.log(2.5066282746310005 * s / x); }
const pmf = (k, m) => Math.exp(k * Math.log(m) - m - lgamma(k + 1));
// Chance of a count this extreme (half of the exact match counted, which is fairer for whole numbers)
export function poissonTail(k, m, up) {
  if (m <= 0) return 1; let s = pmf(k, m) / 2;
  if (up) for (let i = k + 1, p = pmf(i, m); i < k + 1000 && (p > s * 1e-12 || i < m); i++, p *= m / i) s += p;
  else for (let i = 0; i < k; i++) s += pmf(i, m);
  return Math.min(1, s);
}
export function fdr(p) {
  const n = p.length, o = [...p.keys()].sort((a, b) => p[a] - p[b]), q = new Float64Array(n); let m = 1;
  for (let i = n - 1; i >= 0; i--) { m = Math.min(m, p[o[i]] * n / (i + 1)); q[o[i]] = m; }
  return q;
}

// Looks at every pair for a sharp change 1 to 4 ms after one neuron fires. The expected count comes from
// smoothing the correlogram while mostly ignoring its centre (Stark & Abeles, 2009). A link must also be
// stronger after than before, so shared rhythms aren't mistaken for one neuron driving another.
export function findLinks(ticks, from, tick) {
  const n = from.length - 1, step = Math.round(0.001 / tick), half = 50, bins = 101, m = space([ticks.length, n + 1, n * n * bins]);
  m.view(0).set(ticks); m.view(1).set(from); m.view(2).fill(0);
  wasm.all_pairs(m.ptr[0], m.ptr[1], n, step, half, m.ptr[2]);
  const x = m.view(2), ker = []; for (let d = -40; d <= 40; d++) ker.push(Math.exp(-0.5 * (d / 10) ** 2) * (d ? 1 : 0.4));
  const pairs = [], p = [];
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    if (i === j) continue;
    const at = (Math.min(i, j) * n + Math.max(i, j)) * bins, g = i < j ? (d) => x[at + half + d] : (d) => x[at + half - d];
    const expect = (d) => { let s = 0, w = 0; for (let q = -40; q <= 40; q++) { const e = d + q; if (e < -half || e > half) continue; s += ker[q + 40] * g(e); w += ker[q + 40]; } return s / w; };
    let best = { p: 1 }, extra = 0;
    for (let d = 1; d <= 4; d++) {
      const c = g(d), e = expect(d), up = c > e; extra += c - e;
      const before = Math.max(e, 0), rev = [-4, -3, -2, -1].map(g), limit = up ? Math.max(before, ...rev) : Math.min(before, ...rev);
      const q = Math.max(poissonTail(c, before, up), Math.min(1, poissonTail(c, Math.max(limit, 0.01), up)));
      if (q < best.p) best = { p: q, delay: d, up };
    }
    pairs.push({ a: i, b: j, delay: best.delay ?? 1, up: best.up ?? true, gain: extra / (from[i + 1] - from[i]) });
    p.push(Math.min(1, best.p * 8));
  }
  const q = fdr(p); pairs.forEach((r, k) => { r.p = p[k]; r.q = q[k]; });
  return pairs;
}
