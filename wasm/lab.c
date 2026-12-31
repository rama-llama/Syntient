/* The simulation lab: neurons, inputs and synapses, one small step of time after another.
   python/neurobridge/lab.py does the same sums in the same order and must give exactly the same spikes, so never change
   one without the other. Doubles throughout, only + - * / and square roots, and `ex` below for e to the x.
   Build: sh wasm/build.sh */
typedef int i32;
typedef unsigned u32;
typedef unsigned long long u64;
typedef long long i64;
typedef unsigned char u8;
#define EXPORT(n) __attribute__((export_name(n)))
#define MOST_GROUPS 32
#define MOST_LINKS 96

extern u8 __heap_base;
static u32 top_;
static i32 failed;
EXPORT("reset") void reset(void) { top_ = ((u32)&__heap_base + 15) & ~15u; failed = 0; }
/* Room for n bytes, all zero */
EXPORT("room") void *room(u32 n) {
  u32 at = top_, end = (at + n + 15) & ~15u, have = (u32)__builtin_wasm_memory_size(0) << 16;
  if (end < at || (end > have && __builtin_wasm_memory_grow(0, (end - have + 65535) >> 16) == (__SIZE_TYPE__)-1)) { failed = 1; return 0; }
  top_ = end; __builtin_memset((void *)at, 0, end - at); return (void *)at;
}

/* ------------------------------------------ random numbers from (seed, stream, i, k) */
#define A 0x9E3779B97F4A7C15ull
#define B 0xBF58476D1CE4E5B9ull
#define C 0x94D049BB133111EBull
static inline u64 mix(u64 z) { z = (z ^ (z >> 30)) * B; z = (z ^ (z >> 27)) * C; return z ^ (z >> 31); }
static inline u64 key(u32 seed, u32 stream) { return ((u64)seed + 1) * A + ((u64)stream + 1) * C; }
static inline u64 bits(u64 key, u64 i, u64 k) { return mix(mix(key + i * B) + k * A); }
static inline double uniform(u64 b) { return (double)(b >> 11) * 0x1p-53; }
static inline double normal(u64 b) { return ((double)((b & 0xFFFF) + ((b >> 16) & 0xFFFF) + ((b >> 32) & 0xFFFF) + (b >> 48)) - 131070.0) * 2.6428743694513906e-05; }

static double fact[14];
static inline double ex(double x) {
  x = x > -700.0 ? x : -700.0; x = x < 700.0 ? x : 700.0;
  const double k = __builtin_floor(x * 1.4426950408889634 + 0.5), r = (x - k * 0.6931471803691238) - k * 1.9082149292705877e-10;
  double y = fact[13];
  for (i32 i = 12; i >= 0; i--) y = y * r + fact[i];
  const union { u64 u; double d; } s = { (u64)((i64)k + 1023) << 52 };
  return y * s.d;
}
static inline double slope(double x, double s) { const double y = x / s; return __builtin_fabs(y) < 1e-6 ? s + 0.5 * x : x / (1.0 - ex(-y)); }

/* -------------------------------------------------------------- the parts */
enum { LIF, ADEX, IZH, HH };
typedef struct {
  i32 model, n, hold, spikes, most;
  double q[16];
  double *v, *w, *m, *h, *k, *I, *g, *gE;
  i32 *wait, *fired, *count;            /* who fired in the last step, and how many */
  i32 *step, *who;                      /* every spike */
  float *trace; i32 every;
} Group;
typedef struct { i32 kind, to; u64 key; double q[8], keep, kick, lam, none, c, s, X, Y; double *x; const double *now; float *trace; i32 every; } Drive;
typedef struct {
  i32 pre, post, late, change, ring, links;
  double q[16], keep, kp, kd;
  i32 *start, *to, *last;               /* links of neuron i: start[i] to start[i + 1] */
  i32 *back, *from, *slot;              /* the same links, by the neuron they arrive at */
  double *W, *g, *u, *x, *tp, *td;
  i32 *late_n, *late_who;               /* spikes on their way */
} Synapse;
static Group G[MOST_GROUPS]; static Drive D[MOST_LINKS]; static Synapse S[MOST_LINKS];
static i32 ng, nd, ns, now_; static double dt; static u32 seed;
static double *doubles(i32 n) { return room((u32)n * 8); }
static i32 *ints(i32 n) { return room((u32)n * 4); }

EXPORT("begin") void begin(double step, u32 s) { ng = nd = ns = now_ = 0; dt = step; seed = s; double f = 1.0; fact[0] = 1.0; for (i32 i = 1; i < 14; i++) { f *= i; fact[i] = 1.0 / f; } }

/* q: the numbers in lab.py's CELL, in that order. most: room for this many spikes. every: keep the first neuron's voltage each `every` steps, 0 for no */
EXPORT("group") i32 group(i32 model, i32 n, const double *q, i32 nq, i32 most, i32 every, i32 kept) {
  if (ng == MOST_GROUPS) return -1;
  Group *g = &G[ng]; *g = (Group){ .model = model, .n = n, .most = most, .every = every };
  for (i32 i = 0; i < nq; i++) g->q[i] = q[i];
  g->v = doubles(n); g->w = doubles(n); g->I = doubles(n); g->g = doubles(n); g->gE = doubles(n); g->wait = ints(n); g->fired = ints(n); g->count = ints(1);
  g->step = ints(most); g->who = ints(most); if (every) g->trace = room((u32)kept * 4);
  if (model == HH) { g->m = doubles(n); g->h = doubles(n); g->k = doubles(n); }
  if (failed) return -1;
  g->hold = (i32)(q[model == HH ? 7 : 5] / dt + 0.5);
  for (i32 i = 0; i < n; i++) { g->v[i] = model == HH ? -65.0 : model == IZH ? q[2] : q[2]; if (model == HH) { g->m[i] = 0.0529; g->h[i] = 0.5961; g->k[i] = 0.3177; } }
  return ng++;
}
/* now: for steps, the current at every step. every, kept: as for a group, what the first neuron is given */
EXPORT("drive") i32 drive(i32 kind, i32 to, u32 stream, const double *q, i32 nq, const double *now, i32 every, i32 kept) {
  if (nd == MOST_LINKS) return -1;
  Drive *d = &D[nd]; *d = (Drive){ .kind = kind, .to = to, .key = key(seed, stream), .now = now, .every = every };
  if (every) { d->trace = room((u32)kept * 4); if (failed) return -1; }
  for (i32 i = 0; i < nq; i++) d->q[i] = q[i];
  if (kind == 1 || kind == 2) { d->x = doubles(G[to].n); if (failed) return -1; d->keep = ex(-dt / q[2]); }
  if (kind == 1) d->kick = __builtin_sqrt(1.0 - d->keep * d->keep) * q[1];
  if (kind == 2) { d->lam = q[0] * dt / 1000.0; d->none = ex(-d->lam); }
  if (kind == 4) { const double a = 6.283185307179586 * q[2] * dt / 1000.0; d->c = 1.0 - a * a / 2.0 + a * a * a * a / 24.0; d->s = a - a * a * a / 6.0 + a * a * a * a * a / 120.0; d->X = 1.0; }
  return nd++;
}
/* q: p, weight, delay, tau, E, change, U, rec, fac, up, down, tup, tdown, most */
EXPORT("synapse") i32 synapse(i32 pre, i32 post, u32 stream, const double *q, i32 nq) {
  if (ns == MOST_LINKS) return -1;
  Synapse *s = &S[ns]; *s = (Synapse){ .pre = pre, .post = post, .change = (i32)q[5] };
  for (i32 i = 0; i < nq; i++) s->q[i] = q[i];
  const i32 a = G[pre].n, b = G[post].n; const u64 k = key(seed, stream);
  s->late = (i32)(q[2] / dt + 0.5); if (s->late < 1) s->late = 1; s->ring = s->late;
  s->keep = ex(-dt / q[3]); s->kp = ex(-dt / q[11]); s->kd = ex(-dt / q[12]);
  s->start = ints(a + 1); s->last = ints(a); s->g = doubles(b); s->u = doubles(a); s->x = doubles(a); s->tp = doubles(a); s->td = doubles(b);
  s->late_n = ints(s->ring); s->late_who = ints(s->ring * a); if (failed) return -1;
  for (i32 pass = 0; pass < 2; pass++) {
    i32 c = 0;
    for (i32 i = 0; i < a; i++) { s->start[i] = c; for (i32 j = 0; j < b; j++) if (uniform(bits(k, (u64)i, (u64)j)) < q[0] && !(pre == post && i == j)) { if (pass) s->to[c] = j; c++; } }
    s->start[a] = c; if (!pass) { s->links = c; s->to = ints(c + 1); s->W = doubles(c + 1); if (failed) return -1; }
  }
  for (i32 c = 0; c < s->links; c++) s->W[c] = q[1];
  for (i32 i = 0; i < a; i++) { s->x[i] = 1.0; s->last[i] = -1; }
  if (s->change == 2) {
    s->back = ints(b + 2); s->from = ints(s->links + 1); s->slot = ints(s->links + 1); if (failed) return -1;
    for (i32 c = 0; c < s->links; c++) s->back[s->to[c] + 2]++;
    for (i32 j = 0; j < b; j++) s->back[j + 2] += s->back[j + 1];
    for (i32 i = 0; i < a; i++) for (i32 c = s->start[i]; c < s->start[i + 1]; c++) { const i32 at = s->back[s->to[c] + 1]++; s->from[at] = i; s->slot[at] = c; }
  }
  return ns++;
}

/* -------------------------------------------------------------- one step */
static void feed(Drive *d, i32 t) {
  Group *g = &G[d->to]; const i32 n = g->n; const double *q = d->q;
  if (d->kind == 0) for (i32 i = 0; i < n; i++) g->I[i] += q[0];
  else if (d->kind == 1) for (i32 i = 0; i < n; i++) { d->x[i] = d->x[i] * d->keep + d->kick * normal(bits(d->key, (u64)i, (u64)t)); g->I[i] += q[0] + d->x[i]; }
  else if (d->kind == 2) for (i32 i = 0; i < n; i++) {
    const double u = uniform(bits(d->key, (u64)i, (u64)t)); double p = d->none, total = p, many = 0.0;
    for (i32 k = 1; k < 13 && u >= total; k++) { many += 1.0; p = p * d->lam / k; total += p; }
    d->x[i] = d->x[i] * d->keep + many * q[1]; g->g[i] += d->x[i]; g->gE[i] += d->x[i] * q[3];
  }
  else if (d->kind == 3) for (i32 i = 0; i < n; i++) g->I[i] += d->now[t];
  else { const double x = q[0] + q[1] * d->Y, X = d->X, Y = d->Y; for (i32 i = 0; i < n; i++) g->I[i] += x; d->X = X * d->c - Y * d->s; d->Y = Y * d->c + X * d->s; }
}
static float given(const Drive *d, i32 t) { return (float)(d->kind == 0 ? d->q[0] : d->kind == 1 ? d->q[0] + d->x[0] : d->kind == 2 ? d->x[0] : d->kind == 3 ? d->now[t] : d->q[0] + d->q[1] * d->Y); }
static void pass(Synapse *s, i32 t) {
  const double *q = s->q; Group *post = &G[s->post]; const i32 a = G[s->pre].n, b = post->n;
  for (i32 j = 0; j < b; j++) s->g[j] *= s->keep;
  if (s->change == 2) { for (i32 i = 0; i < a; i++) s->tp[i] *= s->kp; for (i32 j = 0; j < b; j++) s->td[j] *= s->kd; }
  const i32 spot = t % s->ring, came = s->late_n[spot], *who = s->late_who + spot * a;      /* fired `late` steps ago */
  for (i32 c = 0; c < came; c++) {
    const i32 i = who[c]; double amount = 1.0;
    if (s->change == 1) {
      if (s->last[i] >= 0) { const double gap = (double)(t - s->last[i]) * dt; s->u[i] = q[8] > 0.0 ? s->u[i] * ex(-gap / q[8]) : 0.0; s->x[i] = 1.0 + (s->x[i] - 1.0) * ex(-gap / q[7]); }
      s->u[i] += q[6] * (1.0 - s->u[i]); amount = s->u[i] * s->x[i]; s->x[i] -= amount; s->last[i] = t;
    }
    for (i32 k = s->start[i]; k < s->start[i + 1]; k++) s->g[s->to[k]] += s->W[k] * amount;
    if (s->change == 2) {
      const double less = q[10] * q[13];
      for (i32 k = s->start[i]; k < s->start[i + 1]; k++) { const double w = s->W[k] - less * s->td[s->to[k]]; s->W[k] = w > 0.0 ? w : 0.0; }
      s->tp[i] += 1.0;
    }
  }
  s->late_n[spot] = 0;
  for (i32 j = 0; j < b; j++) { post->g[j] += s->g[j]; post->gE[j] += s->g[j] * q[4]; }
}
static void send(Synapse *s, i32 t) {
  const Group *pre = &G[s->pre], *post = &G[s->post]; const double *q = s->q; const i32 spot = (t + s->late) % s->ring;
  s->late_n[spot] = *pre->count; __builtin_memcpy(s->late_who + spot * pre->n, pre->fired, (u32)*pre->count * 4);
  if (s->change != 2) return;
  const double more = q[9] * q[13];
  for (i32 c = 0; c < *post->count; c++) {
    const i32 j = post->fired[c];
    for (i32 k = s->back[j]; k < s->back[j + 1]; k++) { const double w = s->W[s->slot[k]] + more * s->tp[s->from[k]]; s->W[s->slot[k]] = w < q[13] ? w : q[13]; }
    s->td[j] += 1.0;
  }
}
static void move(Group *p, i32 t) {
  const i32 n = p->n; const double *q = p->q, cap = q[0]; i32 fired = 0; double shown = 0;
  for (i32 i = 0; i < n; i++) {
    const double v = p->v[i], I = p->I[i], gs = p->g[i], gE = p->gE[i]; const i32 on = p->wait[i] == 0; i32 hit; double to;
    p->I[i] = p->g[i] = p->gE[i] = 0.0;
    if (p->model == LIF) {
      const double g = q[1] + gs, end = (q[1] * q[2] + gE + I) / g; to = end + (v - end) * ex(-(dt * g / cap)); hit = on && to >= q[3];
    } else if (p->model == ADEX) {
      const double g = q[1] + gs; double z = (v - q[3]) / q[6]; z = z < 30.0 ? z : 30.0;
      const double up = q[1] * q[6] * ex(z), end = (q[1] * q[2] + gE + I + up - p->w[i]) / g;
      to = end + (v - end) * ex(-(dt * g / cap)); p->w[i] = p->w[i] + dt * (q[7] * (v - q[2]) - p->w[i]) / q[9]; hit = on && to >= q[10];
    } else if (p->model == IZH) {
      to = v + dt * (q[1] * (v - q[2]) * (v - q[3]) - p->w[i] + I + gE - gs * v) / cap; p->w[i] = p->w[i] + dt * q[6] * (q[7] * (v - q[2]) - p->w[i]); hit = on && to >= q[9];
    } else {
      double m = p->m[i], h = p->h[i], k = p->k[i];
      const double am = 0.1 * slope(v + 40.0, 10.0), bm = 4.0 * ex(-(v + 65.0) / 18.0), ah = 0.07 * ex(-(v + 65.0) / 20.0), bh = 1.0 / (1.0 + ex(-(v + 35.0) / 10.0)), ak = 0.01 * slope(v + 55.0, 10.0), bk = 0.125 * ex(-(v + 65.0) / 80.0);
      m = am / (am + bm) + (m - am / (am + bm)) * ex(-(dt * (am + bm))); h = ah / (ah + bh) + (h - ah / (ah + bh)) * ex(-(dt * (ah + bh))); k = ak / (ak + bk) + (k - ak / (ak + bk)) * ex(-(dt * (ak + bk)));
      p->m[i] = m; p->h[i] = h; p->k[i] = k;
      const double na = q[1] * (m * m * m) * h, po = q[2] * ((k * k) * (k * k)), g = q[3] + gs + na + po, end = (q[3] * q[6] + gE + I + na * q[4] + po * q[5]) / g;
      to = end + (v - end) * ex(-(dt * g / cap)); hit = v < 0.0 && to >= 0.0;
    }
    if (p->model != HH) {
      if (!on) { to = q[4]; p->wait[i]--; }
      if (hit) { to = q[4]; p->wait[i] = p->hold; if (p->model == ADEX) p->w[i] += q[8]; else if (p->model == IZH) p->w[i] += q[8]; }
    }
    p->v[i] = to; if (i == 0) shown = hit && p->model != HH ? 30.0 : to;
    if (hit) { p->fired[fired++] = i; if (p->spikes < p->most) { p->step[p->spikes] = t; p->who[p->spikes] = i; } p->spikes++; }
  }
  *p->count = fired;
  if (p->every) { float *k = &p->trace[t / p->every]; if (t % p->every == 0 || (float)shown > *k) *k = (float)shown; }     /* the highest in each stretch, so no spike is missed */
}
/* Runs this many more steps. Gives the time reached, in steps. */
EXPORT("run") i32 run(i32 steps) {
  for (const i32 end = now_ + steps; now_ < end; now_++) {
    for (i32 k = 0; k < nd; k++) { feed(&D[k], now_); if (D[k].every && now_ % D[k].every == 0) D[k].trace[now_ / D[k].every] = given(&D[k], now_); }
    for (i32 k = 0; k < ns; k++) pass(&S[k], now_);
    for (i32 k = 0; k < ng; k++) move(&G[k], now_);
    for (i32 k = 0; k < ns; k++) send(&S[k], now_);
  }
  return now_;
}
EXPORT("spikes") i32 spikes(i32 g) { return G[g].spikes; }
EXPORT("steps") i32 *steps_(i32 g) { return G[g].step; }
EXPORT("who") i32 *who(i32 g) { return G[g].who; }
EXPORT("volts") float *volts(i32 g) { return G[g].trace; }
EXPORT("given") float *given_(i32 d) { return D[d].trace; }
EXPORT("links") i32 links(i32 s) { return S[s].links; }
EXPORT("weights") double *weights(i32 s) { return S[s].W; }
EXPORT("random") double random_(u32 stream, i32 i, i32 k) { return (double)(bits(key(seed, stream), (u64)i, (u64)k) >> 32); }
