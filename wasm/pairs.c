/* Spike timing between pairs of neurons. Times are integer ticks, so nothing is lost to rounding.
   Build: sh wasm/build.sh   (needs clang and wasm-ld). The built file is committed, so the site needs no build step. */
typedef int i32;
typedef unsigned u32;

/* Bins are centred on zero: bin k covers (k - half - 0.5) * step to (k - half + 0.5) * step.
   Doubling every time keeps the half-step exact. */
static inline i32 bin_of(i32 d, i32 step, i32 half) {
  i32 x = 2 * d + (2 * half + 1) * step;
  return x < 0 ? -1 : x / (2 * step);
}

/* Adds to out[2*half+1] the delays from every spike in a to every nearby spike in b. */
__attribute__((export_name("ccg")))
void ccg(const i32 *a, i32 na, const i32 *b, i32 nb, i32 step, i32 half, i32 same, i32 *out) {
  i32 bins = 2 * half + 1, reach = (bins * step) / 2 + 1, lo = 0;
  for (i32 i = 0; i < na; i++) {
    while (lo < nb && b[lo] < a[i] - reach) lo++;
    for (i32 j = lo; j < nb && b[j] <= a[i] + reach; j++) {
      if (same && i == j) continue;
      i32 k = bin_of(b[j] - a[i], step, half);
      if (k >= 0 && k < bins) out[k]++;
    }
  }
}

/* The same count after moving each spike of a to a random place inside its own short window, reps times.
   Slow changes in rate survive this; timing finer than the window doesn't. out: [reps][2*half+1]. */
__attribute__((export_name("jitter")))
void jitter(const i32 *a, i32 na, const i32 *b, i32 nb, i32 step, i32 half, i32 window, i32 reps, u32 seed, i32 *out) {
  i32 bins = 2 * half + 1, reach = (bins * step) / 2 + 1;
  u32 r = seed ? seed : 1;
  for (i32 q = 0; q < reps; q++, out += bins) {
    i32 lo = 0;
    for (i32 i = 0; i < na; i++) {
      i32 w = a[i] / window * window;
      while (lo < nb && b[lo] < w - reach) lo++;
      r ^= r << 13; r ^= r >> 17; r ^= r << 5;
      i32 t = w + (i32)(((unsigned long long)r * (u32)window) >> 32);
      i32 j = lo;
      while (j < nb && b[j] < t - reach) j++;
      for (; j < nb && b[j] <= t + reach; j++) {
        i32 k = bin_of(b[j] - t, step, half);
        if (k >= 0 && k < bins) out[k]++;
      }
    }
  }
}

/* Every pair i < j. spikes holds all neurons end to end; from[n+1] says where each starts. out: [n][n][bins], upper half filled. */
__attribute__((export_name("all_pairs")))
void all_pairs(const i32 *spikes, const i32 *from, i32 n, i32 step, i32 half, i32 *out) {
  i32 bins = 2 * half + 1;
  for (i32 i = 0; i < n; i++)
    for (i32 j = i + 1; j < n; j++)
      ccg(spikes + from[i], from[i + 1] - from[i], spikes + from[j], from[j + 1] - from[j], step, half, 0, out + (i * n + j) * bins);
}
