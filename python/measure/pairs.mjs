// How often does "Two neurons" raise a false alarm, for each width of the window that spikes are moved in?
//   node python/measure/pairs.mjs [how many made-up pairs]
// Nothing here is a real recording. The two neurons never time their spikes together. In "shared", both speed up and slow down
// at the same moments, over 40 ms or 200 ms, which isn't fine timing either.
import fs from 'node:fs';
import { jitterTest, loadPairs } from '../../assets/js/wb/pairs.js';

await loadPairs(fs.readFileSync(new URL('../../assets/js/wb/pairs.wasm', import.meta.url)));
const n = +process.argv[2] || 400, T = 200; let seed = 5; const rnd = () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647; };
function two(shared) {          // ticks of 0.01 ms
  const a = [], b = [], ms = shared || 50, m = Array.from({ length: Math.ceil(T * 1000 / ms) }, () => (shared ? 0.3 + 1.4 * rnd() : 1));
  for (const [out, hz] of [[a, 20], [b, 15]]) for (let t = 0; t < T * 1000; t++) if (rnd() < hz / 1000 * m[Math.floor(t / ms)]) out.push(t * 100 + Math.floor(rnd() * 100)); return [Int32Array.from(a), Int32Array.from(b)];
}
console.log('window (ms)   alone   shared over 200 ms   shared over 40 ms');
for (const w of [2, 5, 10, 15, 20, 30, 50]) console.log(String(w).padEnd(12), ...[0, 200, 40].map((shared) => { let hit = 0; for (let i = 0; i < n; i++) { const [a, b] = two(shared); hit += jitterTest(a, b, 50, 50, w * 100, 200, 1, 10, i + 1).p < 0.05; } return `${(100 * hit / n).toFixed(1)}%`.padEnd(18); }));
