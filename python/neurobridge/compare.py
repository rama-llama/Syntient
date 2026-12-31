"""Is B different from A? For trial types, kinds of event, or two stretches of time in one recording.

Every difference is B minus A. Trials (or, for stretches of time, equal blocks) are the units: the noise in a difference
comes from how much they differ among themselves. Two single stretches also differ in when they happened, so whatever is
found for them could be drift. The page never calls that clear.
"""
import numpy as np
from . import connect, evoked, glm, neurons
from .sure import t95, t_above

LEAST = evoked.LEAST
BLOCKS = 12


def welch(x, c, wide=None):
    """x: [units, ...], c: True for B. Mean of A and B, B minus A with a 95% interval, t and p. wide: how much to widen the error by."""
    a, b = x[~c], x[c]
    va, vb = a.var(0, ddof=1) / len(a), b.var(0, ddof=1) / len(b)
    v = np.maximum(va + vb, 1e-30)
    df = np.clip(v ** 2 / np.maximum(va ** 2 / (len(a) - 1) + vb ** 2 / (len(b) - 1), 1e-60), 2, len(x) - 2)
    se, d = np.sqrt(v) * (1 if wide is None else wide), b.mean(0) - a.mean(0)
    t = d / se
    flat = v <= 1e-29           # nothing ever happened in either, so there is nothing to test
    p = np.where(flat, 1.0, np.minimum(2 * t_above(np.abs(t), df), 1))
    half = t95(np.maximum(df, 4)) * se
    return dict(a=a.mean(0), b=b.mean(0), a_half=t95(max(len(a) - 1, 4)) * np.sqrt(va), b_half=t95(max(len(b) - 1, 4)) * np.sqrt(vb),
                diff=d, lo=d - half, hi=d + half, t=np.where(flat, 0, t), p=p)


def in_a_row(c):
    return neurons.in_runs(c.astype(int), np.bincount(c.astype(int), minlength=2).astype(float))


def orders(c, reps, rng, runs):
    """Other orders the labels could have come in. When kinds come in runs, whole runs are shuffled, so slow drift
    meets the labels as often as it does in the recording."""
    if not runs:
        return np.stack([rng.permutation(c) for _ in range(reps)])
    edge = np.r_[0, np.flatnonzero(c[1:] != c[:-1]) + 1, len(c)]
    pieces = [c[a:z] for a, z in zip(edge[:-1], edge[1:])]
    out = np.stack([np.concatenate([pieces[i] for i in rng.permutation(len(pieces))]) for _ in range(4 * reps)])
    return np.unique(out, axis=0)[rng.permutation(len(np.unique(out, axis=0)))[:reps]]


ENOUGH = 39       # fewer orders than this can never reach 1 in 20


def maps(x, c, pairs, reps=400, seed=0, form=0.01, runs=None):
    """Where in a map (rows by moments, or rows by speeds) do A and B differ? Shuffles which trial is which, and judges touching
    points together, so the whole map is covered at once. x: [trials, rows, moments].
    runs: whether trials of one kind come in a row, if that is already known. p_all is None when there are too few runs to test."""
    n, r, m = x.shape
    flat, runs = x.reshape(n, -1), in_a_row(c) if runs is None else runs
    out = welch(flat, c)
    turns = orders(c, reps, np.random.default_rng(seed), runs)
    cut_off = evoked.t_for(form, n - 2)
    out = {k: (v.reshape(r, m) if np.shape(v) == (r * m,) else v) for k, v in out.items()}
    if len(turns) < ENOUGH:
        return dict(out, map=np.zeros((r, m), np.int32), clumps=[], p_all=None, runs=runs)
    total, squares, best = flat.sum(0), (flat ** 2).sum(0), []
    chunk = max(1, int(2e7 // max(flat.shape[1], 1)))
    for k in range(0, len(turns), chunk):
        w = turns[k:k + chunk].astype(float)
        nb = w.sum(1, keepdims=True)
        na = n - nb
        sb, qb = w @ flat, w @ flat ** 2
        sa, qa = total - sb, squares - qb
        v = (qa / na - (sa / na) ** 2) / (na - 1) + (qb / nb - (sb / nb) ** 2) / (nb - 1)
        best.append(evoked.heaviest(((sb / nb - sa / na) / np.sqrt(np.maximum(v, 1e-30))).reshape(-1, r, m), cut_off, pairs))
    f = evoked.found(out["t"][None], cut_off, pairs, np.concatenate(best))
    return dict(out, map=f["map"], clumps=f["clumps"], p_all=f["p"], runs=runs)


def rows(x, c, runs=None):
    """One number for each neuron, electrode or region in every trial. x: [trials, rows]. p is adjusted for every row.

    Trials in one run share whatever slow drift was going on, so when kinds come in runs, each run counts once: its trials are
    averaged first. loose: there are too few runs for that, so the errors are only widened and the answer is a rough guide.
    """
    runs, wide, loose = in_a_row(c) if runs is None else runs, None, False
    if runs:
        which = np.r_[0, np.cumsum(c[1:] != c[:-1])]
        size = np.bincount(which)
        side = np.array([c[which == k][0] for k in range(len(size))])
        if min(side.sum(), (~side).sum()) >= LEAST:
            x, c = np.stack([np.bincount(which, v) for v in x.T], 1) / size[:, None], side
        else:
            per = np.bincount(c.astype(int), minlength=2).astype(float)
            wide, loose = np.sqrt(neurons.runs_matter(x, c.astype(int), per, np.random.default_rng(3))), True
    r = welch(x, c, wide)
    return dict(r, q=connect.fdr(r["p"]), runs=runs, loose=loose)


def halves(span, block, least=LEAST):
    """Cut a stretch into equal blocks of at least `block` seconds, BLOCKS at most. Returns their edges."""
    k = int(min(BLOCKS, (span[1] - span[0]) // block))
    if k < least:
        raise ValueError(f"A stretch holds only {span[1] - span[0]:.0f} seconds, which is too little to compare. Use at least {least * block:.0f}.")
    return np.linspace(span[0], span[1], k + 1)


def warnings(na, nb, what, spans=None):
    """What the person should know before trusting the comparison."""
    out = []
    if spans:
        both = min(spans[0][1], spans[1][1]) - max(spans[0][0], spans[1][0])
        if both > 0.5:
            out.append(f"A and B share {both:.0f} seconds. What they share can’t differ, so a real difference looks smaller.")
        la, lb = (s[1] - s[0] for s in spans)
        if max(la, lb) > 2 * min(la, lb):
            out.append(f"The stretches are very uneven: {la:.0f} and {lb:.0f} seconds. The shorter one sets how sure this can be.")
    else:
        if min(na, nb) < 10:
            out.append(f"Only {min(na, nb)} {what} on one side. Small differences will be missed.")
        if max(na, nb) > 3 * min(na, nb):
            out.append(f"The two sides are very uneven: {na} and {nb} {what}. The smaller one sets how sure this can be.")
    return out


# ---------------------------------------------------------------- neurons
def rates_by_trial(rec, ev, a, b):
    k = np.isin(ev["cond"], (a, b))
    s, z = ev["start"][k], ev["stop"][k]
    x = np.stack([neurons.counts_between(u["spikes"], s, z) / (z - s) for u in rec["units"]], 1).astype(float)
    return x, ev["cond"][k] == b


def rates_by_time(rec, spans):
    e = [halves(s, 2.0) for s in spans]
    x = [np.stack([np.diff(np.searchsorted(u["spikes"], q)) / np.diff(q) for u in rec["units"]], 1) for q in e]
    return np.concatenate(x).astype(float), np.repeat([False, True], [len(v) for v in x])


def responses(s, start, stop, c, step=0.02, smooth=0.04):
    """One neuron's rate around each trial, smoothed over about 40 ms unless told otherwise."""
    step = min(step, smooth)
    length = float(np.median(stop - start))
    pre, post = float(np.clip(0.3 * length, 0.1, 0.5)), min(length * 1.2, 5.0)
    step = max(step, (pre + post) / 300)
    n, _ = neurons.aligned(s, start, pre, post, step)
    return neurons.smooth(n / step, smooth / step)[:, None], (np.arange(n.shape[1]) + 0.5) * step - pre


# --------------------------------------------------------------------- EEG
def spectra(x, fs, at, seconds):
    """Power at each speed in a window that starts at each time, in decibels. Returns [windows, electrodes, speeds] and the speeds."""
    n = int(round(seconds * fs))
    i = np.round(np.asarray(at) * fs).astype(int)
    i = i[(i >= 0) & (i + n <= x.shape[1])]
    w = 0.5 - 0.5 * np.cos(2 * np.pi * np.arange(n) / n)
    f = np.fft.rfftfreq(n, 1 / fs)
    keep = (f >= 1.5) & (f <= min(45, 0.45 * fs))
    seg = x[:, i[:, None] + np.arange(n)].astype(float)
    p = np.abs(np.fft.rfft((seg - seg.mean(-1, keepdims=True)) * w)[..., keep]) ** 2 * 2 / (fs * np.sum(w ** 2))
    return p.transpose(1, 0, 2), f[keep]


def spectra_by_time(x, fs, spans, seconds=2.0):
    """The same for two stretches: 2-second looks, averaged inside equal blocks."""
    out, side = [], []
    for k, s in enumerate(spans):
        e = halves(s, 2 * seconds)
        for a, z in zip(e[:-1], e[1:]):
            p, f = spectra(x, fs, np.arange(a, z - seconds + 1e-6, seconds / 2), seconds)
            if len(p):
                out.append(p.mean(0))
                side.append(k == 1)
    return np.stack(out), f, np.array(side)


decibels = lambda p: 10 * np.log10(np.maximum(p, 1e-12))


def bands(p, f, ranges):
    """Average power inside each rhythm. p: [trials, electrodes, speeds]. Returns [trials, rhythms * electrodes] in decibels."""
    return np.concatenate([decibels(p[..., (f >= lo) & (f < hi)].mean(-1)) for lo, hi in ranges], 1)


# -------------------------------------------------------------------- fMRI
def links(ra, rb, na, nb):
    """Correlations in two stretches, with how many independent samples each rests on."""
    z = lambda r: np.arctanh(np.clip(r, -0.999, 0.999))
    se = np.sqrt(1 / np.maximum(na - 3, 1) + 1 / np.maximum(nb - 3, 1))
    d = z(rb) - z(ra)
    from math import erfc, sqrt
    i, j = np.triu_indices(len(ra), 1)
    t = d / se
    p = np.vectorize(lambda v: erfc(v / sqrt(2)), otypes=[float])(np.abs(t[i, j]))
    q = np.ones_like(ra)
    q[i, j] = q[j, i] = connect.fdr(p)
    # The interval is worked out on the stretched scale, then turned into a difference between two correlations
    # (Zou, 2007): it leans on each correlation's own interval, so it stays inside what is possible.
    lim = lambda r, n: connect.fisher_ci(r, n)
    (la, ua), (lb, ub) = lim(ra, na), lim(rb, nb)
    diff = rb - ra
    lo, hi = diff - np.sqrt((rb - lb) ** 2 + (ua - ra) ** 2), diff + np.sqrt((ub - rb) ** 2 + (ra - la) ** 2)
    np.fill_diagonal(t, 0)
    return dict(a=ra, b=rb, diff=diff, lo=lo, hi=hi, t=t, q=q)


def activation(ts, tr, ev, a, b, **how):
    """How much more does each region respond to B than to A? Fitted as one number, so its interval allows for overlap between the two."""
    return glm.versus(ts, tr, ev, a, b, **how)
