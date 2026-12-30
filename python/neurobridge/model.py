"""A model neuron to stand next to a recorded one.

What it's told: the neuron's average response to each condition (from half the
trials) and, if wanted, how the rest of the group was drifting. Everything else
about its spikes comes from the model. Voltage is scaled: rest 0, threshold 1.
"""
from math import erf, exp, pi, sqrt
import numpy as np
from . import neurons


def drive(rec, unit, group, limit=600.0):
    """The rate the model is asked to follow, in pieces the browser can put together."""
    end = min(rec["duration"], limit)
    s = rec["units"][unit]["spikes"]
    s = s[s < end]
    out = dict(end=end, step=0.01, base=len(s) / end, shape=None, half=None, post=0.0)
    if group:
        ev = neurons.events(rec, group)
        length = float(np.median(ev["stop"] - ev["start"]))
        gap = float(np.median(np.diff(ev["start"]))) if len(ev["start"]) > 1 else length + 0.3
        post = min(length + 0.3, max(gap, length), 10.0)
        use = ev["start"] + post < end
        half = np.zeros(len(use), int)
        for i in range(len(ev["labels"])):       # take turns, so both halves cover the whole session
            j = np.flatnonzero((ev["cond"] == i) & use)
            half[j[1::2]] = 1
        c, _ = neurons.aligned(s, ev["start"], 0.0, post, 0.01)
        shape = np.stack([c[use & (half == 0) & (ev["cond"] == i)].mean(0) if (use & (half == 0) & (ev["cond"] == i)).any() else np.zeros(c.shape[1])
                          for i in range(len(ev["labels"]))]) / 0.01
        # An average of a few trials is partly noise. Pull it toward flat by the share that chance alone would give.
        soft = neurons.smooth(shape, 1.5)
        n = max(int((use & (half == 0)).sum()) / len(ev["labels"]), 1)
        noise = shape.mean() / 0.01 / n / (2 * np.sqrt(np.pi) * 1.5)
        shape = soft.mean() + (soft - soft.mean()) * max(0.0, 1 - noise / max(soft.var(), 1e-9))
        inside = np.zeros(int(end / 0.01) + 1, bool)
        for t in ev["start"]:
            inside[int(t / 0.01):int((t + post) / 0.01)] = True
        away = ~inside[np.minimum((s / 0.01).astype(int), len(inside) - 1)]
        free = (~inside).sum() * 0.01
        base = away.sum() / free if free > 3 else float(shape[:, -10:].mean())
        out.update(base=float(base), shape=shape, half=np.where(use, half, -1), post=post)
    # how the rest of the group drifts, and how much this neuron goes along with it
    bins = int(end / 0.5)
    if len(rec["units"]) >= 5 and bins >= 40:
        x = np.stack([np.histogram(u["spikes"], bins, (0, bins * 0.5))[0] for i, u in enumerate(rec["units"]) if i != unit]).astype(float)
        x = neurons.smooth(x, 4.0)
        z = ((x - x.mean(1, keepdims=True)) / np.maximum(x.std(1, keepdims=True), 1e-9)).mean(0)
        z = (z - z.mean()) / max(z.std(), 1e-9)
        rate = assemble(out, None if not group else ev, follow=False)
        e = np.maximum(rate[:bins * 500].reshape(bins, 500).mean(1) * 0.5, 1e-6)
        y = np.histogram(s, bins, (0, bins * 0.5))[0]
        w = np.zeros(2)
        for _ in range(25):                       # Poisson regression: rate = e * exp(w0 + w1 z)
            m = e * np.exp(np.clip(w[0] + w[1] * z, -5, 5))
            g = np.array([(y - m).sum(), ((y - m) * z).sum()])
            h = np.array([[m.sum(), (m * z).sum()], [(m * z).sum(), (m * z * z).sum()]])
            w = w + np.linalg.solve(h + 1e-6 * np.eye(2), g)
        out.update(drift=z, follow=[float(w[0]), float(w[1])])
    else:
        out.update(drift=None, follow=[0.0, 0.0])
    return out


def assemble(d, ev, follow=True):
    """Rate for every millisecond (Hz)."""
    n = int(d["end"] * 1000)
    r = np.full(n, d["base"])
    if d["shape"] is not None:
        w = np.repeat(d["shape"], 10, axis=1)
        for t, c in zip(ev["start"], ev["cond"]):
            a = int(round(t * 1000))
            k = min(w.shape[1], n - a)
            if k > 0:
                r[a:a + k] = w[c, :k]
    if follow and d.get("drift") is not None:
        z = np.interp(np.arange(n) / 500 - 0.5, np.arange(len(d["drift"])), d["drift"])
        r = r * np.exp(d["follow"][0] + d["follow"][1] * z)
    return r


def steady_rate(level, tau, sigma, refractory):
    """Rate (Hz) of a noisy integrate-and-fire neuron with constant input (Siegert's formula). Times in ms."""
    lo, hi = -level / (sigma * sqrt(2)), (1 - level) / (sigma * sqrt(2))
    x = np.linspace(lo, hi, 401)

    def f(v):
        if v < -4:                                # e^(v^2) (1 + erf v), without overflow
            return 1 / (sqrt(pi) * -v) * (1 - 1 / (2 * v * v) + 3 / (4 * v ** 4))
        return exp(min(v * v, 600)) * (1 + erf(v))
    y = np.array([f(v) for v in x])
    area = ((x[1] - x[0]) / 3) * (y[0] + y[-1] + 4 * y[1:-1:2].sum() + 2 * y[2:-1:2].sum())
    return 1000 / (refractory + tau * sqrt(pi) * area)


def levels(rate, tau, sigma, refractory):
    """The input that gives each rate."""
    x = np.concatenate([np.linspace(1 - 5 * sigma, 1, 60), np.geomspace(1.02, 60, 80)])
    f = np.array([steady_rate(v, tau, sigma, refractory) for v in x])
    return np.interp(np.log(np.maximum(rate, 0.02)), np.log(f), x)


def simulate(level, tau, sigma, refractory, burst=0.0, adapt=0.0, burst_tau=4.0, adapt_tau=100.0, repeats=20, per=5, seed=0):
    """Runs the model repeats times. level: input per millisecond. Returns a list of spike time arrays (s).

    The browser runs the same steps in C (wasm/model.c), about a hundred times faster.
    """
    rng = np.random.default_rng(seed)
    dt = 1 / per
    kick = sigma * sqrt(2 * dt / tau)
    top, hold = 1 - 0.5826 * kick, int(refractory * per + 0.5)
    v, b, a, wait = (np.zeros(repeats) for _ in range(4))
    out = [[] for _ in range(repeats)]
    for i, x in enumerate(level):
        for k in range(per):
            b *= 1 - dt / burst_tau
            a *= 1 - dt / adapt_tau
            free = wait <= 0
            v = np.where(free, v + (x + b - a - v) * dt / tau + kick * rng.standard_normal(repeats), v)
            wait -= 1
            for j in np.flatnonzero(free & (v >= top)):
                out[j].append((i + (k + rng.random()) * dt) / 1000)
                v[j], wait[j] = 0, hold
                b[j] += burst
                a[j] += adapt
    return [np.array(q) for q in out]


def random_spikes(rate, repeats=20, seed=0):
    """Spikes at random (Poisson), following a rate given for each millisecond."""
    rng = np.random.default_rng(seed)
    out = []
    for _ in range(repeats):
        i = np.repeat(np.arange(len(rate)), rng.poisson(rate / 1000))
        out.append(np.sort((i + rng.random(len(i))) / 1000))
    return out
