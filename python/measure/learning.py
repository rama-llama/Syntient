"""Is the machine learning honest? False alarms, intervals, missed effects, filters, and groups where there are none.

    python3 python/measure/learning.py [how many made-up recordings]

Nothing here is a real recording.
"""
import os
import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

for _k in ("OMP_NUM_THREADS", "OPENBLAS_NUM_THREADS", "MKL_NUM_THREADS", "VECLIB_MAXIMUM_THREADS"):
    os.environ[_k] = "1"
import numpy as np  # noqa: E402

sys.path[:0] = [str(Path(__file__).resolve().parents[1]), str(Path(__file__).resolve().parent)]
from neurobridge import learn, signal  # noqa: E402
from events import noise, share  # noqa: E402


def rows(kind, n, m, rng):
    """n trials by m inputs of pure noise, as they'd vary from trial to trial."""
    if kind == "even":
        return rng.standard_normal((n, m))
    if kind == "drift":
        return np.cumsum(rng.standard_normal((n, m)), 0) * 0.15 + rng.standard_normal((n, m))
    return noise("slow", rng, (m, max(n, 1024)))[:, :n].T


def labels(order, n, K, rng):
    if order == "mixed":
        return rng.permutation(np.arange(n) % K)
    size, out = 5, []                       # runs of five
    while len(out) < n:
        for k in rng.permutation(K):
            out += [k] * size
    return np.array(out[:n])


def one(job):
    what, *a, seed = job
    rng = np.random.default_rng(seed)
    if what == "nothing":
        kind, order, model, K = a
        n = 40 * K
        X, y, t = rows(kind, n, 12, rng), labels(order, n, K, rng), np.arange(n) * 3.0
        r, q = learn.score(X, y, t, t + 1, model, seed=seed), learn.luck(X, y, t, t + 1, model, seed=seed, reps=99 if model != "net" else 60)
        return q["p"] is not None and q["p"] < .05, r["lo"] > r["chance"], r["score"] - r["chance"], r["cheat"], q["p"] is None
    if what == "real":
        order, model, size, n = a
        way = np.r_[np.ones(4) * size / 2, np.zeros(8)]
        X, y, t = rng.standard_normal((n, 12)), labels(order, n, 2, rng), np.arange(n) * 3.0
        X = X + (y * 2 - 1)[:, None] * way / 2
        r, q = learn.score(X, y, t, t + 1, model, seed=seed), learn.luck(X, y, t, t + 1, model, seed=seed, reps=99)
        # The truth: the same recipe, on many new trials
        fresh, truth = [], []
        yn = rng.integers(0, 2, 4000)
        Xn = rng.standard_normal((4000, 12)) + (yn * 2 - 1)[:, None] * way / 2
        for train, _, _ in learn.ready(X, y, t, t + 1)[8]:
            go = learn.prepare(X, train, False)
            got = learn.FIT[model](go(X[train]), learn._hot(y[train][None], 2), np.random.default_rng(0))(go(Xn))[0].argmax(-1)
            truth.append(learn.balanced(yn, got, 2))
        return q["p"] < .05, r["lo"] <= np.mean(truth) <= r["hi"], r["score"], np.mean(truth)
    if what == "filter":                    # a whole recording filtered before it's cut into trials
        order, lo, hi, gap = a
        fs, n = 100.0, 80
        x = noise("slow", rng, (8, int(fs * n * 1.5)))
        x = signal.bandpass_fir(x, fs, lo, hi)
        t, y = np.arange(n) * 1.5, labels(order, n, 2, rng)
        X = np.stack([x[:, int(a_ * fs):int(a_ * fs) + 100].mean(1) for a_ in t])
        if not gap:
            learn_folds, learn.folds = learn.folds, lambda s, e, u, k=5: [(np.r_[tr, near], te, near[:0]) for tr, te, near in learn_folds(s, e, u, k)]
        try:
            return (learn.luck(X, y, t, t + 1, "lda", seed=seed, reps=99)["p"] or 1) < .05, learn.score(X, y, t, t + 1, "lda", seed=seed)["score"]
        finally:
            if not gap:
                learn.folds = learn_folds
    kind, k = a
    n, m = 90, 8
    if kind == "cloud":
        X = rng.standard_normal((n, m)) @ rng.normal(size=(m, m))
    elif kind == "uneven":                  # counts from neurons with very different rates, after a square root, as the page does it
        X = np.sqrt(rng.poisson(np.exp(rng.normal(1.5, 1, m)), (n, m)))
    elif kind == "line":                    # slow drift: a stretched cloud with no groups in it
        X = rng.standard_normal((n, m)) * .5 + np.linspace(-2, 2, n)[:, None] * rng.normal(size=m)
    else:
        X = rng.standard_normal((n, m)) + rng.normal(size=(k, m))[np.arange(n) % k] * float(kind)
    q = learn.groups(X, seed=seed)
    return q["p"] < .05, q["k"] == k


if __name__ == "__main__":
    n = int(sys.argv[1]) if len(sys.argv) > 1 else 200
    null = [("nothing", k, o, m, 2) for k in ("even", "slow", "drift") for o in ("mixed", "runs") for m in ("lda", "ridge")] + [("nothing", k, o, m, K) for k, o, m, K in (("drift", "runs", "near", 2), ("drift", "mixed", "logit", 3), ("drift", "runs", "logit", 3), ("drift", "runs", "net", 2), ("slow", "mixed", "net", 2), ("drift", "mixed", "lda", 5))]
    real = [("real", o, m, s, k) for o, m, s, k in (("mixed", "lda", .5, 80), ("mixed", "lda", 1.0, 80), ("mixed", "ridge", 1.0, 80), ("mixed", "logit", 1.0, 80), ("mixed", "lda", 1.0, 40), ("mixed", "lda", 1.0, 200), ("runs", "lda", 1.0, 80))]
    filt = [("filter", o, *b, g) for o in ("mixed", "runs") for b in ((.1, 1), (8, 12)) for g in (True, False)]
    grp = [("groups", k, c) for k, c in (("cloud", 0), ("uneven", 0), ("line", 0), ("1.0", 3), ("1.5", 3), ("2.0", 3))]
    every = null + real + filt + grp
    if len(sys.argv) > 2:
        every = [c for c in every if c[0] in sys.argv[2:]]
    with ProcessPoolExecutor(max(1, (os.cpu_count() or 4) - 2)) as pool:
        done = list(pool.map(one, [(*c, 500 + i) for c in every for i in range(n)], chunksize=8))
    for i, c in enumerate(every):
        r = done[i * n:(i + 1) * n]
        first = share(sum(bool(q[0]) for q in r), n)
        if c[0] == "nothing":
            print(f"nothing there, {c[1]:5s} noise, {c[2]:5s} labels, {c[3]:5s} {c[4]} kinds: p under 0.05 {first}  interval above chance {share(sum(bool(q[1]) for q in r), n)}  score minus chance {np.mean([q[2] for q in r]):+.3f}, tested on training {np.mean([q[3] for q in r]):.2f}" + (f", no test {np.mean([q[4] for q in r]):.0%}" if any(q[4] for q in r) else ""))
        elif c[0] == "real":
            print(f"really there, {c[1]} labels, {c[2]:5s} size {c[3]}, {c[4]:3d} trials: found {first}  interval holds the truth {100 * np.mean([q[1] for q in r]):.0f}%  score {np.mean([q[2] for q in r]):.3f}, truth {np.mean([q[3] for q in r]):.3f}")
        elif c[0] == "filter":
            print(f"filtered {c[2]} to {c[3]} Hz over the whole recording, {c[1]:5s} labels, {'with a gap' if c[4] else 'NO gap    '}: false alarms {first}  score {np.mean([q[1] for q in r]):.3f}")
        else:
            print(f"groups, {c[1]:6s} {f'{c[2]} real groups' if c[2] else 'no groups    '}: found {first}" + (f"  right number {100 * np.mean([q[1] for q in r]):.0f}%" if c[2] else ""))
