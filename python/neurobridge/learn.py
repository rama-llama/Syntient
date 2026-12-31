"""Machine learning on trials: can what happened be read out of the recording, and would new trials say the same?

Rules that keep the score honest. Everything that looks at the data (scaling, choosing inputs, squeezing them, tuning) happens on
the training trials alone, again for every fold. A trial is never split. Trials of one kind that come in a row stay together. Test
trials are a block of time, and the training trials beside it are left out. The p value repeats all of it on shuffled labels.
"""
import numpy as np

from . import compare, neurons

MODELS = ("guess", "near", "logit", "lda", "ridge", "net")
LEAST, FEW = 8, 20            # trials of each kind: fewer is refused, and under 20 is only a rough guide
FOLDS = 5
LUCK = 1.25
REPS = dict(guess=0, near=200, ridge=200, lda=200, logit=100, net=60)
STRENGTHS = np.array([0.01, 0.1, 1.0, 10.0, 100.0, 1000.0])


# ------------------------------------------------------------------- folds
def units(y, runs):
    """Which trials have to stay together: each trial by itself, or a whole run of one kind."""
    return np.cumsum(np.r_[0, y[1:] != y[:-1]]) if runs else np.arange(len(y))


def folds(start, stop, unit, k=FOLDS):
    """[train, test, left out] for each block of time. Cuts only fall between units."""
    n = len(start)
    edges = np.flatnonzero(np.r_[True, unit[1:] != unit[:-1]])
    cuts = sorted({int(edges[np.abs(edges - n * i / k).argmin()]) for i in range(1, k)} - {0})
    cuts = [0, *cuts, n]
    gap = max(2.0, float(np.median(np.diff(start))) * 1.001) if n > 1 else 0.0       # at least the trial next to it, and two seconds
    out = []
    for a, z in zip(cuts[:-1], cuts[1:]):
        test = np.zeros(n, bool)
        test[a:z] = True
        near = (stop > start[a] - gap) & (start < stop[a:z].max() + gap) & ~test
        out.append((np.flatnonzero(~test & ~near), np.flatnonzero(test), np.flatnonzero(near)))
    return out


# ------------------------------------------------------------------ models
# Each takes training inputs Z [n, m], and labels as weights: W [P, n, K] has 1 / (trials of that kind) where a trial is that kind,
# so every kind counts the same however many trials it has. P label orders are fitted together. Gives a function: inputs to scores [P, q, K]
def _hot(y, K):
    h = (y[..., None] == np.arange(K)).astype(float)
    return h / np.maximum(h.sum(-2, keepdims=True), 1)


def _means(Z, W):
    return np.swapaxes(W, 1, 2) @ Z


def near(Z, W, rng=None):
    M = _means(Z, W)
    return lambda Q: 2 * (Q @ np.swapaxes(M, 1, 2)) - (M ** 2).sum(-1)[:, None]


def shrinkage(R, w):
    """How far to pull a spread towards an even one: Ledoit and Wolf's formula. R: what's left inside each kind. w: weights that add up to 1."""
    n, m = R.shape
    S = (R * w[:, None]).T @ R
    mu = np.trace(S) / m
    d2 = ((S - mu * np.eye(m)) ** 2).sum()
    b2 = max((w @ (R ** 2).sum(1) ** 2 - (S ** 2).sum()) * (w @ w), 0.0)
    return S, mu, min(b2 / d2, 1.0) if d2 > 0 else 1.0


def lda(Z, W, rng=None):
    """Linear discriminant. The spread inside each kind is shrunk by the amount Ledoit and Wolf's formula says."""
    n, m = Z.shape
    M = _means(Z, W)
    P = len(W)
    A, b = np.empty((P, m, W.shape[2])), np.empty((P, W.shape[2]))
    w = W.sum(2)                                                       # each trial's weight. They add up to K
    for p in range(P):
        S, mu, a = shrinkage(Z - (W[p] > 0) @ M[p], w[p] / w[p].sum())
        A[p] = np.linalg.solve((1 - a) * S + (a * mu + 1e-9) * np.eye(m), M[p].T)
        b[p] = -0.5 * (M[p].T * A[p]).sum(0)
    return lambda Q: Q @ A + b[:, None]


def ridge(Z, W, rng=None):
    """Ridge regression onto the kinds. How strongly to hold back is chosen by leaving out one training trial at a time."""
    n, m = Z.shape
    K = W.shape[2]
    T = (W > 0) * 2.0 - 1.0
    w = W.sum(2) * (n / K)
    A, b = np.empty((len(W), m, K)), np.empty((len(W), K))
    for p in range(len(W)):
        s = w[p] / w[p].sum()
        zm, tm = s @ Z, s @ T[p]
        r = np.sqrt(w[p])[:, None]
        X, Y = (Z - zm) * r, (T[p] - tm) * r
        U, D, V = np.linalg.svd(X, full_matrices=False)
        UY, best = U.T @ Y, None
        for lam in STRENGTHS * n / 10:
            f = D ** 2 / (D ** 2 + lam)
            fit = U @ (f[:, None] * UY)
            h = (U ** 2) @ f + s
            left = ((Y - fit) / np.maximum(1 - h, 1e-6)[:, None])
            e = (left ** 2).sum()
            if best is None or e < best[0] * (1 - 1e-9):
                best = (e, lam)
        A[p] = V.T @ ((D / (D ** 2 + best[1]))[:, None] * UY)
        b[p] = tm - zm @ A[p]
    return lambda Q: Q @ A + b[:, None]


def logit(Z, W, rng=None, steps=60):
    """Logistic regression with a gentle hold on the weights (the usual C = 1). Steps are bounded, so none can overshoot."""
    n, m = Z.shape
    K = W.shape[2]
    X = np.c_[Z, np.ones(n)]
    w = W.sum(2) * (n / K)
    T = (W > 0).astype(float)
    hold = np.r_[np.ones(m), 1e-6]
    B = np.linalg.inv(0.5 * np.einsum("ni,pn,nj->pij", X, w, X, optimize=True) + np.diag(hold))
    A = np.zeros((len(W), m + 1, K))
    ahead, t = A, 1.0
    for _ in range(steps):
        s = X @ ahead
        s = np.exp(s - s.max(-1, keepdims=True))
        s /= s.sum(-1, keepdims=True)
        new = ahead - B @ (X.T @ ((s - T) * w[..., None]) + hold[:, None] * ahead)
        t2 = (1 + np.sqrt(1 + 4 * t * t)) / 2
        ahead, A, t = new + (t - 1) / t2 * (new - A), new, t2
    return lambda Q: np.c_[Q, np.ones(len(Q))] @ A


def net(Z, W, rng=None, hidden=16, steps=120, rate=0.03, hold=1e-2):
    """A small neural network: one layer of 16 units. Too few trials to tune it, so nothing in it is tuned."""
    rng = rng or np.random.default_rng(0)
    n, m = Z.shape
    P, _, K = W.shape
    T, w = (W > 0).astype(float), W / K
    w = w.sum(2, keepdims=True)
    Q0 = [np.broadcast_to(rng.normal(size=(m, hidden)) / np.sqrt(m), (P, m, hidden)).copy(), np.zeros((P, 1, hidden)), np.zeros((P, hidden, K)), np.zeros((P, 1, K))]
    a, b = [np.zeros_like(q) for q in Q0], [np.zeros_like(q) for q in Q0]
    for t in range(1, steps + 1):
        h = np.tanh(Z @ Q0[0] + Q0[1])
        s = h @ Q0[2] + Q0[3]
        s = np.exp(s - s.max(-1, keepdims=True))
        s /= s.sum(-1, keepdims=True)
        e = (s - T) * w
        back = (e @ np.swapaxes(Q0[2], 1, 2)) * (1 - h * h)
        g = [Z.T @ back + hold * Q0[0], back.sum(1, keepdims=True), np.swapaxes(h, 1, 2) @ e + hold * Q0[2], e.sum(1, keepdims=True)]
        for i in range(4):
            a[i] = 0.9 * a[i] + 0.1 * g[i]
            b[i] = 0.99 * b[i] + 0.01 * g[i] ** 2
            Q0[i] = Q0[i] - rate * (a[i] / (1 - 0.9 ** t)) / (np.sqrt(b[i] / (1 - 0.99 ** t)) + 1e-8)
    return lambda Q: np.tanh(Q @ Q0[0] + Q0[1]) @ Q0[2] + Q0[3]


def guess(Z, W, rng=None):
    """Always says the kind it saw most often. What any model has to beat."""
    s = (W > 0).sum(1).astype(float)
    return lambda Q: np.broadcast_to(s[:, None], (len(W), len(Q), W.shape[2]))


FIT = dict(guess=guess, near=near, logit=logit, lda=lda, ridge=ridge, net=net)


# ------------------------------------------------- one fold, start to finish
def prepare(X, train, squeeze):
    """Learns how to scale (and squeeze) from the training trials only. Gives what to do to any trials."""
    A = X[train]
    mid, sd = A.mean(0), A.std(0)
    use = sd > 1e-9 * np.maximum(np.abs(mid), 1)
    if not use.any():
        use[0] = True
    mid, sd = mid[use], np.where(sd[use] > 0, sd[use], 1)
    turn = None
    if squeeze:
        _, d, V = np.linalg.svd((A[:, use] - mid) / sd, full_matrices=False)
        k = int(np.searchsorted(np.cumsum(d ** 2) / (d ** 2).sum(), 0.9) + 1)
        turn = V[:k].T
    return lambda Q: ((Q[:, use] - mid) / sd) @ turn if turn is not None else (Q[:, use] - mid) / sd


def strongest(Z, y, K, k):
    """The k inputs that differ most between kinds in the training trials."""
    W = _hot(y, K)
    M = W.T @ Z
    inside = ((Z - M[y]) ** 2).mean(0)
    return np.argsort(-M.var(0) / np.maximum(inside, 1e-12), kind="stable")[:k]


def predict(X, Y, parts, K, model, squeeze=False, pick=0, seed=0, chunk=50):
    """What every trial is taken for when it's in the test block. Y: [P, n] label orders. Gives [P, n]."""
    out = np.zeros(Y.shape, int)
    for f, (train, test, _) in enumerate(parts):
        ready = prepare(X, train, squeeze)
        Z, Q = ready(X[train]), ready(X[test])
        for a in range(0, len(Y), chunk):
            y = Y[a:a + chunk][:, train]
            if pick and pick < Z.shape[1]:
                for p, one in enumerate(y):
                    c = strongest(Z, one, K, pick)
                    out[a + p, test] = FIT[model](Z[:, c], _hot(one[None], K), np.random.default_rng([seed, f]))(Q[:, c])[0].argmax(-1)
            else:
                got = FIT[model](Z, _hot(y, K), np.random.default_rng([seed, f]))(Q).argmax(-1)
                out[np.ix_(np.arange(a, a + len(y)), test)] = got
    return out


def balanced(Y, guesses, K):
    """Balanced accuracy: how often it's right for each kind, averaged. Guessing gives 1 / K, however uneven the kinds."""
    hit = (Y == guesses)
    return np.mean([(hit & (Y == k)).sum(-1) / np.maximum((Y == k).sum(-1), 1) for k in range(K)], axis=0)


def interval(y, hit, unit, K, reps=1000, seed=0):
    """95% interval for balanced accuracy, from drawing trials (or whole runs) again within each kind."""
    rng = np.random.default_rng(seed)
    out = np.zeros(reps)
    for k in range(K):
        u = np.unique(unit[y == k])
        good = np.array([hit[(unit == i) & (y == k)].sum() for i in u], float)
        size = np.array([((unit == i) & (y == k)).sum() for i in u], float)
        d = rng.integers(0, len(u), (reps, len(u)))
        # Wider than the draws alone. Drawing test trials again says nothing about the luck in what the model learned from: without
        # LUCK, intervals held the truth 84 to 91% of the time (python/measure/learning.py)
        wide = LUCK * np.sqrt(len(u) / max(len(u) - 1, 1))
        s = good[d].sum(1) / size[d].sum(1)
        out += (s.mean() + (s - s.mean()) * wide) / K
    lo, hi = np.percentile(out, [2.5, 97.5])
    return float(max(lo, 0)), float(min(hi, 1))


def ready(X, y, start, stop):
    """Checks there's enough, sorts by time, and works out what has to stay together."""
    o = np.argsort(start, kind="stable")
    X, y, start, stop = X[o], y[o], start[o], stop[o]
    K = int(y.max()) + 1
    per = np.bincount(y, minlength=K)
    if K < 2:
        raise ValueError("There has to be more than one kind to tell apart.")
    if per.min() < LEAST:
        raise ValueError(f"The rarest kind has {per.min()} trials. At least {LEAST} of each are needed.")
    runs = neurons.in_runs(y, per.astype(float))
    unit = units(y, runs)
    if runs and min(len(np.unique(unit[y == k])) for k in range(K)) < 3:
        raise ValueError("Each kind comes in only one or two long runs, so it can't be told from slow drift. It needs at least 3 runs of each.")
    parts = folds(start, stop, unit)
    if any(len(np.unique(y[t])) < K for t, _, _ in parts):
        raise ValueError("Some blocks of time hold every trial of one kind, so there's nothing left to learn it from.")
    return X, y, start, stop, K, per, runs, unit, parts, o


# --------------------------------------------------------------- the results
def score(X, y, start, stop, model="ridge", squeeze=False, pick=0, seed=0):
    """How well it does on trials it hasn't seen, and everything the Results module shows except the p value."""
    X, y, start, stop, K, per, runs, unit, parts, o = ready(X, y, start, stop)
    how = dict(model=model, squeeze=squeeze, pick=pick, seed=seed)
    got = predict(X, y[None], parts, K, **how)[0]
    hit = got == y
    lo, hi = interval(y, hit, unit, K)
    grid = np.zeros((K, K), np.int32)
    np.add.at(grid, (y, got), 1)
    rng = np.random.default_rng(seed + 5)
    # What you'd wrongly report by testing on the trials it learned from, with the real labels and with shuffled ones
    everything = [(np.arange(len(y)), np.arange(len(y)), np.zeros(0, int))]
    mixed = np.stack([rng.permutation(y) for _ in range(10)])
    cheat = balanced(np.r_[y[None], mixed], predict(X, np.r_[y[None], mixed], everything, K, **how), K)
    return dict(score=float(balanced(y, got, K)), lo=lo, hi=hi, chance=1.0 / K, baseline=float(balanced(y, predict(X, y[None], parts, K, "guess")[0], K)), grid=grid, truth=y.astype(np.int32), guess=got.astype(np.int32), order=o.astype(np.int32), start=start, runs=runs, units=int(len(np.unique(unit))),
                per=per.astype(np.int32), few=bool(per.min() < FEW or (runs and len(np.unique(unit)) < 5 * K)), fold=np.concatenate([np.full(len(t), i) for i, (_, t, _) in enumerate(parts)]).astype(np.int32), sizes=[[len(a), len(b), len(c)] for a, b, c in parts],
                cheat=float(cheat[0]), cheat_mixed=float(cheat[1:].mean()), inputs=int(X.shape[1]))


def luck(X, y, start, stop, model="ridge", squeeze=False, pick=0, seed=0, reps=None):
    """The whole process again on shuffled labels: how high a score chance alone gives."""
    X, y, start, stop, K, per, runs, unit, parts, _ = ready(X, y, start, stop)
    reps = REPS[model] if reps is None else reps
    if pick:
        reps = min(reps, 100)
    if not reps:
        return dict(p=None, top=None, scores=np.zeros(0), orders=0)
    Y = compare.orders(y, reps, np.random.default_rng(seed + 1), runs)
    Y = np.stack([q for q in Y if all(len(np.unique(q[t])) == K for t, _, _ in parts)] or [y])[:reps]
    if len(Y) < compare.ENOUGH:
        return dict(p=None, top=None, scores=np.zeros(0), orders=len(Y))
    how = dict(model=model, squeeze=squeeze, pick=pick, seed=seed)
    real = float(balanced(y, predict(X, y[None], parts, K, **how)[0], K))
    s = balanced(Y, predict(X, Y, parts, K, **how), K)
    return dict(p=float((1 + (s >= real - 1e-12).sum()) / (1 + len(s))), top=float(np.quantile(s, 0.95, method="higher")), scores=np.sort(s), orders=len(Y))


def matter(X, y, start, stop, model="ridge", squeeze=False, pick=0, seed=0, reps=20):
    """Which inputs the model leans on: how much the score drops when one input is mixed up among the test trials."""
    X, y, start, stop, K, _, _, _, parts, _ = ready(X, y, start, stop)
    n, m = X.shape
    rng = np.random.default_rng(seed + 2)
    hits, base = np.zeros((m, reps, n), bool), np.zeros(n, bool)
    for f, (train, test, _) in enumerate(parts):
        go = prepare(X, train, squeeze)
        Z = go(X[train])
        c = strongest(Z, y[train], K, pick) if pick and pick < Z.shape[1] else slice(None)
        tell = FIT[model](Z[:, c], _hot(y[train][None], K), np.random.default_rng([seed, f]))
        base[test] = tell(go(X[test])[:, c])[0].argmax(-1) == y[test]
        for j in range(m):
            Q = np.repeat(X[test][None], reps, 0)
            for r in range(reps):
                Q[r, :, j] = Q[r, rng.permutation(len(test)), j]
            hits[j][:, test] = (tell(go(Q.reshape(-1, m))[:, c])[0].argmax(-1).reshape(reps, -1) == y[test])
    full = np.mean([base[y == k].mean() for k in range(K)])
    drops = full - np.mean([hits[:, :, y == k].mean(-1) for k in range(K)], axis=0)
    return dict(drop=drops.mean(1), spread=drops.std(1), full=float(full))


def learning(X, y, start, stop, model="ridge", squeeze=False, pick=0, seed=0, reps=10):
    """The score with only part of the training trials. Still rising at the end means more trials would help."""
    X, y, start, stop, K, per, runs, unit, parts, _ = ready(X, y, start, stop)
    rng, share = np.random.default_rng(seed + 3), np.array([0.2, 0.4, 0.6, 0.8, 1.0])
    out = np.full((len(share), reps), np.nan)
    for i, s in enumerate(share):
        for r in range(reps if s < 1 else 1):
            thin = []
            for a, b, c in parts:
                keep = []
                for k in range(K):
                    u = np.unique(unit[a][y[a] == k])
                    keep.append(a[(y[a] == k) & np.isin(unit[a], rng.permutation(u)[:max(2 if not runs else 1, round(len(u) * s))])])
                thin.append((np.sort(np.concatenate(keep)), b, c))
            out[i, r] = balanced(y, predict(X, y[None], thin, K, model, squeeze, pick, seed)[0], K)
    out[-1] = out[-1, 0]
    trials = np.array([np.mean([len(a) for a, _, _ in parts]) * s for s in share])
    return dict(share=share, trials=trials, score=out.mean(1), spread=out.std(1))


def through(T, y, start, stop, model="ridge", seed=0, reps=100):
    """The score from each moment alone. T: [trials, inputs, moments]. The bar is for all moments at once."""
    use = "near" if model == "near" else "lda"            # it's done thousands of times, so only the quick ones
    _, y2, a, b, K, _, runs, _, parts, o = ready(T[:, :, 0], y, start, stop)
    T = T[o]
    Y = compare.orders(y2, reps, np.random.default_rng(seed + 4), runs)
    Y = np.stack([q for q in Y if all(len(np.unique(q[t])) == K for t, _, _ in parts)] or [y2])
    both = np.r_[y2[None], Y]
    s = np.stack([balanced(both, predict(T[:, :, i], both, parts, K, use, seed=seed), K) for i in range(T.shape[2])])
    enough = len(Y) >= compare.ENOUGH
    return dict(score=s[:, 0], bar=float(np.quantile(s[:, 1:].max(0), 0.95, method="higher")) if enough else None, model=use, orders=len(Y))


# --------------------------------------------------------------- find groups
def _kmeans(D, k, rng, tries=8, steps=40):
    """Many small k-means at once. D: [sets, n, d]. Gives the best split of each and how much spread is left inside it."""
    S, n, d = D.shape
    best, who = np.full(S, np.inf), np.zeros((S, n), int)
    for _ in range(tries):
        C = np.stack([D[s][rng.choice(n, k, replace=False)] for s in range(S)])
        for _ in range(steps):
            far = (D ** 2).sum(-1)[:, :, None] + (C ** 2).sum(-1)[:, None] - 2 * D @ np.swapaxes(C, 1, 2)
            at = far.argmin(-1)
            H = (at[..., None] == np.arange(k)).astype(float)
            size = H.sum(1)[..., None]
            new = np.where(size > 0, np.swapaxes(H, 1, 2) @ D / np.maximum(size, 1), C)
            if np.allclose(new, C):
                break
            C = new
        left = np.take_along_axis(far, at[..., None], -1)[..., 0].sum(1)
        win = left < best
        best[win], who[win] = left[win], at[win]
    return best, who


def groups(X, most=6, reps=200, seed=0):
    """Do the rows fall into groups? Compared with made-up rows that have none: a smooth cloud of the same shape, and rows spread
    evenly over it, which is what slow drift looks like. It has to beat both. Against the cloud alone, drift gave false groups 47% of the time."""
    X = np.asarray(X, float)
    n = len(X)
    if n < 20:
        raise ValueError(f"There are {n} rows. At least 20 are needed to look for groups.")
    sd = X.std(0)
    Z = (X[:, sd > 0] - X[:, sd > 0].mean(0)) / sd[sd > 0]
    U, d, V = np.linalg.svd(Z, full_matrices=False)
    keep = max(2, min(10, int(np.searchsorted(np.cumsum(d ** 2) / (d ** 2).sum(), 0.9) + 1), len(d)))
    D, size = U[:, :keep] * d[:keep], d[:keep] / np.sqrt(n - 1)
    rng = np.random.default_rng(seed)
    clouds = [rng.standard_normal((reps, n, keep)) * size, rng.uniform(-np.sqrt(3), np.sqrt(3), (reps, n, keep)) * size]
    clouds = [c - c.mean(1, keepdims=True) for c in clouds]
    real, made, split = [], [[], []], []
    for k in range(2, most + 1):
        if n < 5 * k:
            break
        a, who = _kmeans(D[None], k, rng, tries=20)
        real.append(a[0] / (D ** 2).sum())
        for c, m in zip(clouds, made):
            m.append(_kmeans(c, k, rng, tries=5)[0] / (c ** 2).sum((1, 2)))
        split.append(who[0])
    real, best = np.array(real), None
    for m in map(np.array, made):
        mid, wide = m.mean(1), m.std(1)
        z, zs = (mid - real) / wide, (mid[:, None] - m) / wide[:, None]
        p = float((1 + (zs.max(0) >= z.max()).sum()) / (1 + reps))
        if best is None or p > best[0] or (p == best[0] and z.max() < best[1].max()):
            best = (p, z, mid, wide)
    p, z, mid, wide = best
    k = int(z.argmax())
    names = np.argsort(np.argsort(-np.bincount(split[k], minlength=k + 2), kind="stable"))          # the biggest group is number 1
    return dict(p=p, k=k + 2, group=names[split[k]].astype(np.int32), spread=real, cloud=mid, cloud_sd=wide, across=D[:, 0], up=D[:, 1], shown=float((d[:2] ** 2).sum() / (d ** 2).sum()), n=n, inputs=int(Z.shape[1]))
