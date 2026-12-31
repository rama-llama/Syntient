"""How often do the event checks raise a false alarm, and how often do they miss something real?

    python3 python/measure/events.py [how many made-up recordings] [eeg, power or fmri, to measure only that]

Nothing here is a real recording. Every one is noise, or noise with a known effect added. The rates quoted on the
page and in the README come from this file.
"""
import os
import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

for _k in ("OMP_NUM_THREADS", "OPENBLAS_NUM_THREADS", "MKL_NUM_THREADS", "VECLIB_MAXIMUM_THREADS"):
    os.environ[_k] = "1"             # one core for each job, so they don't fight over them
import numpy as np  # noqa: E402

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from neurobridge import evoked, glm, layout, sample  # noqa: E402

UNIT = np.array([layout.electrode(c)[1] for c in sample.CHANNELS])
PAIRS = evoked.neighbours(UNIT)


def slow(rng, shape, power=1.0):
    """1/f noise, all the way down to the slowest wave."""
    n = shape[-1]
    f = np.arange(n // 2 + 1, dtype=float)
    f[0] = np.inf
    x = np.fft.irfft((rng.standard_normal(shape[:-1] + (f.size,)) + 1j * rng.standard_normal(shape[:-1] + (f.size,))) / f ** (power / 2), n)
    return x / x.std(-1, keepdims=True)


def noise(kind, rng, shape):
    x = {"even": lambda: rng.standard_normal(shape), "slow": lambda: slow(rng, shape), "slower": lambda: slow(rng, shape, 1.6),
         "drift": lambda: rng.standard_normal(shape) + 4 * rng.standard_normal(shape[:-1] + (1,)) * np.linspace(-1, 1, shape[-1]) + slow(rng, shape, 2.0)}[kind]()
    return x


def when(rng, seconds, kinds, runs, gap=(4, 8)):
    """Event times, and which kind each one is: mixed up, or in runs of the same kind."""
    at = np.cumsum(rng.uniform(*gap, int(seconds / gap[0])))
    at = at[at < seconds - 4]
    c = np.repeat(rng.permuted(np.tile(np.arange(kinds), len(at) // (5 * kinds) + 1)), 5)[:len(at)] if runs else rng.integers(0, kinds, len(at))
    return dict(start=at, stop=at + 1.0, cond=c, labels=[str(i) for i in range(kinds)])


def share(hits, n):
    z, p = 1.96, hits / n
    d = 1 + z * z / n
    m, h = (p + z * z / (2 * n)) / d, z / d * np.sqrt(p * (1 - p) / n + z * z / (4 * n * n))
    return f"{100 * p:5.1f}%  ({100 * max(m - h, 0):.1f} to {100 * (m + h):.1f})"


def eeg(kind, runs, size, reps, seed=1, fs=100, seconds=200, power=False):
    """How often the cluster test finds something. size: how strong the planted bump is, in standard deviations of the noise."""
    rng, hits = np.random.default_rng(seed), 0
    for r in range(reps):
        ev = when(rng, seconds, 2, runs)
        x = noise(kind, rng, (1 if power else len(UNIT), seconds * fs)) + 0.7 * noise(kind, rng, (1, seconds * fs))
        at = ev["start"][ev["cond"] == 0]
        if power:
            time = np.arange(x.shape[1]) / fs
            on = np.zeros(x.shape[1])
            for a in at:
                on += (time > a + .2) & (time < a + .9)
            x = x + 0.8 * np.sin(2 * np.pi * 10 * time) * (1 - size * on)
            hits += evoked.differs_from_any_moment(evoked.power(x[0], fs, evoked.speeds(fs, (-.5, 1))), at, (-.5, 1), (-.5, 0), 200, seed=r)[0]["p"] < 0.05
            continue
        else:
            bump = np.exp(-0.5 * ((np.arange(-30, 31) / fs) / .05) ** 2)
            for a in at if size else []:
                i = int((a + .3) * fs)
                x[:, i - 30:i + 31] += size * np.outer(np.exp(-(np.linalg.norm(UNIT - UNIT[28], axis=1) / .5) ** 2), bump)
            e, t, _ = evoked.cut(x, fs, at, (-.2, .8))
            e, pairs = evoked.level(e.astype(float), t, (-.2, 0))[..., t > 0], PAIRS
        hits += evoked.differs_from_zero(e, pairs, 300, seed=r)["p"] < 0.05
    return hits


def fmri(kind, runs, size, reps, seed=1, regions=100, tr=2.0, images=240):
    """Share of single tests under 0.05, of scans with any region passing after adjusting, of intervals that hold the truth, and planted regions found."""
    rng = np.random.default_rng(seed)
    one, any_, hold, got, tests = 0, 0, 0, 0, 0
    for _ in range(reps):
        ev = when(rng, images * tr, 2, runs, (6, 12))
        y = 1000 + 10 * noise(kind, rng, (regions, images))
        x = glm.expected(ev["start"][ev["cond"] == 0], np.ones((ev["cond"] == 0).sum()), images, tr)
        planted = np.arange(regions) < (10 if size else 0)
        y[planted] += 10 * size * x
        r = glm.regions(y, tr, ev)
        true = np.where(planted, y.mean(1) * 0 + size, 0)
        one += (r["p"][:, ~planted] < 0.05).sum()
        tests += 2 * (~planted).sum()
        any_ += (r["q"][:, ~planted] < 0.05).any()
        hold += ((r["lo"][0] <= true * 1.0) & (true <= r["hi"][0])).mean()
        got += (r["q"][0, planted] < 0.05).mean() if size else 0
    return one / tests, any_, hold / reps, got / reps


def run(job):
    what, kind, runs, size, reps, seed = job
    return fmri(kind, runs, size, reps, seed) if what == "fmri" else eeg(kind, runs, size, reps, seed, power=what == "power")


if __name__ == "__main__":
    n, parts = int(sys.argv[1]) if len(sys.argv) > 1 else 300, 6
    each = n // parts
    cases = [(w, k, r, 0) for r in (False, True) for k in ("even", "slow", "slower", "drift") for w in ("eeg", "power", "fmri")]
    cases += [(w, k, False, .8 if w != "fmri" else 1.0) for k in ("even", "slow") for w in ("eeg", "power", "fmri")]
    cases = [c for c in cases if c[0] in (sys.argv[2:] or ("eeg", "power", "fmri"))]
    jobs = [(*c, each, 100 + p) for c in cases for p in range(parts)]
    with ProcessPoolExecutor(max(1, (os.cpu_count() or 4) - 2)) as pool:
        done = list(pool.map(run, jobs))
    for i, (what, kind, runs, size) in enumerate(cases):
        got = done[i * parts:(i + 1) * parts]
        name = f"{'planted' if size else 'nothing':8s}{kind:7s}{'in runs' if runs else 'mixed up':9s}{what:6s}"
        if what != "fmri":
            print(name, share(sum(got), each * parts))
        else:
            a, b, c, d = (np.array(v) for v in zip(*got))
            print(name, f"single tests {100 * a.mean():.1f}%, any region {share(b.sum(), each * parts)}, intervals hold the truth {100 * c.mean():.1f}%" + (f", found {100 * d.mean():.0f}%" if size else ""))
