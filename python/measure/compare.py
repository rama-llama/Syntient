"""How often does Compare raise a false alarm, and how often does it miss a real difference?

    python3 python/measure/compare.py [how many made-up recordings] [which checks]

Nothing here is a real recording. A and B come from the same noise, so every difference found is false,
unless a difference was planted.
"""
import os
import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

for _k in ("OMP_NUM_THREADS", "OPENBLAS_NUM_THREADS", "MKL_NUM_THREADS", "VECLIB_MAXIMUM_THREADS"):
    os.environ[_k] = "1"
import numpy as np  # noqa: E402

sys.path[:0] = [str(Path(__file__).resolve().parents[1]), str(Path(__file__).resolve().parent)]
from neurobridge import compare, connect, evoked, signal  # noqa: E402
from events import PAIRS, UNIT, noise, share, when  # noqa: E402

KINDS = ("even", "slow", "slower", "drift")


def neurons_(kind, runs, size, reps, seed, what):
    """Spike rates that wander with each kind of noise. Returns recordings with any false difference, and planted ones found."""
    rng, hits, got = np.random.default_rng(seed), 0, 0
    for r in range(reps):
        n, secs, T = 20, 300, 100
        wander = np.exp(0.25 * noise(kind, rng, (n, secs * T // 10)) / (3 if kind == "drift" else 1))
        ev = when(rng, secs, 2, runs, (2, 4))
        rate = np.repeat(8 * wander, 10, 1)
        if size:
            for a, c in zip(ev["start"], ev["cond"]):
                if c:
                    rate[:5, int(a * T):int(a * T) + T] *= 1 + size
        spikes = [np.flatnonzero(rng.random(secs * T) < q / T) / T + rng.random() / T for q in rate]
        rec = dict(units=[dict(spikes=s) for s in spikes])
        if what == "rates":
            x, c = compare.rates_by_trial(rec, ev, 0, 1)
            q = compare.rows(x, c)["q"]
            hits += (q[5 if size else 0:] < 0.05).any()
            got += (q[:5] < 0.05).mean() if size else 0
        elif what == "rates, time":
            x, c = compare.rates_by_time(rec, [(20, 120), (160, 280)])
            hits += (compare.rows(x, c, runs=False)["q"] < 0.05).any()
        else:
            x, t = compare.responses(spikes[0], ev["start"], ev["stop"], None)
            p = compare.maps(x, ev["cond"] == 1, np.zeros((0, 2), int), 300, seed=r)["p_all"]
            hits += p is not None and p < 0.05
    return hits, got


def eeg(kind, runs, size, reps, seed, what, fs=100, seconds=240):
    rng, hits = np.random.default_rng(seed), 0
    for r in range(reps):
        x = noise(kind, rng, (len(UNIT), seconds * fs)) + 0.7 * noise(kind, rng, (1, seconds * fs))
        ev = when(rng, seconds, 2, runs)
        c = ev["cond"] == 1
        if size:
            t = np.arange(seconds * fs) / fs
            for a in ev["start"][c]:
                k = slice(int((a + .2) * fs), int((a + .9) * fs))
                x[24:, k] += size * (np.sin(2 * np.pi * 10 * t[k]) if what != "responses" else np.exp(-0.5 * ((t[k] - a - .4) / .06) ** 2))
        if what == "responses":
            e, t, ok = evoked.cut(x, fs, ev["start"], (-.2, .8))
            p = compare.maps(evoked.level(e.astype(float), t, (-.2, 0))[..., t > 0], c[ok], PAIRS, 300, seed=r)["p_all"]
        elif what == "spectra":
            p, _ = compare.spectra(x, fs, ev["start"], 1.0)
            p = compare.maps(compare.decibels(p), c[:len(p)], PAIRS, 300, seed=r)["p_all"]
        elif what == "map":
            p, f = compare.spectra(x, fs, ev["start"], 1.0)
            p = compare.rows(compare.bands(p, f, [(1.5, 4), (4, 8), (8, 13), (13, 30), (30, 45)]), c[:len(p)])["q"].min()
        else:
            q, f, c2 = compare.spectra_by_time(x, fs, [(10, 100), (120, 230)])
            p = compare.maps(compare.decibels(q), c2, PAIRS, 300, seed=r, runs=False)["p_all"]
        hits += p is not None and p < 0.05
    return hits, 0


def fmri(kind, runs, size, reps, seed, what, regions=40, tr=2.0, images=240):
    from neurobridge import glm
    rng, hits, got, hold = np.random.default_rng(seed), 0, 0, 0
    for _ in range(reps):
        if what == "links":
            shared = noise(kind, rng, (3, images))
            y = noise(kind, rng, (regions, images)) + shared[np.arange(regions) % 3]
            if size:
                y[0, 120:] += 3 * size * y[1, 120:]
            r, n = [], []
            for a, z in ((0, 110), (120, 240)):
                q = signal.detrend(y[:, a:z])
                b, _ = signal.dct_band(z - a, tr, 0.01, 0.1)
                r.append(connect.corr(signal.zscore(signal.project(q, b))))
                n.append(connect.independent(q @ b))
            q = compare.links(*r, *n)
            i, j = np.triu_indices(regions, 1)
            hits += (q["q"][i, j][(i > 1) if size else slice(None)] < 0.05).any()
            got += q["q"][0, 1] < 0.05
            hold += ((q["lo"][i, j] <= 0) & (q["hi"][i, j] >= 0)).mean()
        else:
            ev = when(rng, images * tr, 2, runs, (6, 12))
            y = 1000 + 10 * noise(kind, rng, (regions, images))
            if size:
                y[:5] += 10 * size * glm.expected(ev["start"][ev["cond"] == 1], np.ones((ev["cond"] == 1).sum()), images, tr)
            q = compare.activation(y, tr, ev, 0, 1)
            hits += (q["q"][5 if size else 0:] < 0.05).any()
            got += (q["q"][:5] < 0.05).mean() if size else 0
            hold += ((q["lo"][5:] <= 0) & (q["hi"][5:] >= 0)).mean()
    return hits, got, hold


JOBS = {"rates": neurons_, "rates, time": neurons_, "one neuron": neurons_, "responses": eeg, "spectra": eeg, "map": eeg, "spectra, time": eeg, "links": fmri, "activation": fmri}


def run(job):
    what, kind, runs, size, reps, seed = job
    return JOBS[what](kind, runs, size, reps, seed, what)


if __name__ == "__main__":
    n, parts = int(sys.argv[1]) if len(sys.argv) > 1 else 200, 5
    names = sys.argv[2:] or list(JOBS)
    # What Compare can't do is measured too: a planted difference when kinds come in runs
    no_runs = ("rates, time", "spectra, time", "links")
    cases = [(w, k, r, 0) for w in names for r in ((False,) if w in no_runs else (False, True)) for k in KINDS]
    cases += [(w, "slow", False, dict(rates=.4, responses=1.0, spectra=1.0, map=1.0, links=1.0, activation=1.0)[w]) for w in names if w in ("rates", "responses", "spectra", "map", "links", "activation")]
    cases += [(w, "slow", True, 1.0) for w in names if w in ("rates", "responses", "spectra", "map")]
    each = max(1, n // parts)
    jobs = [(*c, each, 50 + p) for c in cases for p in range(parts)]
    with ProcessPoolExecutor(max(1, (os.cpu_count() or 4) - 2)) as pool:
        done = list(pool.map(run, jobs))
    for i, (what, kind, runs, size) in enumerate(cases):
        got = [np.sum(v) for v in zip(*done[i * parts:(i + 1) * parts])]
        m = each * parts
        print(f"{'planted' if size else 'nothing':8s}{what:14s}{kind:7s}{'in runs' if runs else '':9s}{share(got[0], m)}" + (f"  found {100 * got[1] / m:.0f}%" if size and got[1] else "") + (f"  intervals hold {100 * got[2] / m:.1f}%" if len(got) > 2 else ""))
