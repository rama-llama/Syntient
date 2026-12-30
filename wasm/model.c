/* A leaky integrate-and-fire neuron with noise, run fast enough to repeat an experiment a hundred times.
   Voltage is scaled so rest is 0 and threshold is 1. The input is what the voltage would settle at.
   Build: sh wasm/build.sh */
typedef int i32;
typedef unsigned u32;
typedef unsigned long long u64;

static u64 s0, s1;
static inline u64 next(void) { u64 a = s0, b = s1; s0 = b; a ^= a << 23; s1 = a ^ b ^ (a >> 17) ^ (b >> 26); return s1 + b; }
static void seed_with(u32 seed) { s0 = 0x9E3779B97F4A7C15ull * (seed + 1ull); s1 = 0xBF58476D1CE4E5B9ull ^ ((u64)seed << 21); for (i32 i = 0; i < 20; i++) next(); }

/* input: one value per millisecond. normal: 65536 values of a standard normal, in order.
   per: steps per millisecond. burst and adapt are pushes after each spike, fading with their own time constants (ms).
   mode 0 is a random (Poisson) neuron: input is then its rate in Hz.
   Writes spike times in ticks of 1e-5 s, and the voltage each millisecond if trace isn't 0. Returns how many spikes. */
__attribute__((export_name("run")))
i32 run(const float *input, i32 n, const float *normal, i32 mode, i32 per, float tau, float sigma, float refractory,
        float burst, float burst_tau, float adapt, float adapt_tau, u32 seed, i32 *out, i32 most, float *trace) {
  seed_with(seed);
  const float dt = 1.f / per, leak = dt / tau, kick = sigma * __builtin_sqrtf(2.f * leak), fb = 1.f - dt / burst_tau, fa = 1.f - dt / adapt_tau;
  const float top = 1.f - 0.5826f * kick;       /* corrects for only checking the threshold once per step */
  const i32 hold = (i32)(refractory * per + 0.5f), tick = 100 / per;
  float v = 0, b = 0, a = 0;
  i32 count = 0, wait = 0;
  for (i32 i = 0; i < n; i++) {
    const float x = input[i];
    for (i32 k = 0; k < per; k++) {
      const u64 r = next();
      i32 fired = 0;
      b *= fb; a *= fa;
      if (wait) wait--;
      else if (mode == 0) { const float p = x * dt * 1e-3f; fired = (float)(r >> 40) * 0x1p-24f < p - p * p * 0.5f; }
      else { v += (x + b - a - v) * leak + kick * normal[r >> 48]; fired = v >= top; }
      if (fired) {
        if (count < most) out[count] = i * 100 + k * tick + (i32)((r >> 8) & 1023) * tick / 1024;
        count++; v = 0; b += burst; a += adapt; wait = mode ? hold : 0;
      }
    }
    if (trace) trace[i] = v;
  }
  return count < most ? count : most;
}
