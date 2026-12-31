"""What the EEG does after an event: average responses, changes in rhythms, and a test across time and electrodes.

Each event is one trial. Every number here compares the time after an event with the moment before it, so
slow drifts that both share cancel out.
"""
import numpy as np
from .sure import t95

LEAST = 5          # fewer trials than this say nothing


def cut(x, fs, at, win):
    """x: [channels, samples]. Pieces from win[0] to win[1] seconds around each time in `at`. Returns [events, channels, samples],
    their times, and which events had a whole piece inside the recording."""
    a, n = int(round(win[0] * fs)), int(round((win[1] - win[0]) * fs)) + 1
    i = np.round(np.asarray(at) * fs).astype(int) + a
    ok = (i >= 0) & (i + n <= x.shape[1])
    k = i[ok][:, None] + np.arange(n)
    return x[:, k].transpose(1, 0, 2), (a + np.arange(n)) / fs, ok


def level(e, t, base):
    """Subtract each trial's own average over the moment before the event. base: [from, to] in seconds, or None."""
    if not base:
        return e
    k = (t >= base[0] - 1e-9) & (t <= base[1] + 1e-9)
    if not k.any():
        raise ValueError("The baseline has to be inside the time shown around each event.")
    return e - e[..., k].mean(-1, keepdims=True)


def trials(x, fs, ev, win, base, reject):
    """Clean pieces of EEG around each event. reject: a trial goes when any electrode swings by more than this many µV. 0 keeps all."""
    e, t, ok = cut(x, fs, ev["start"], win)
    swing = np.ptp(e, axis=-1) if len(e) else np.zeros((0, len(x)))
    bad = (swing > reject).any(1) if reject else np.zeros(len(e), bool)
    cond = np.asarray(ev["cond"])[ok]
    k = len(ev["labels"])
    count = lambda c: np.bincount(c, minlength=k)
    return dict(e=level(e[~bad].astype(np.float64), t, base), t=t, cond=cond[~bad], which=np.flatnonzero(ok)[~bad],
                kept=count(cond[~bad]), dropped=count(cond[bad]), outside=count(np.asarray(ev["cond"])[~ok]),
                blame=(swing[bad] > reject).mean(0) if bad.any() else np.zeros(len(x)))


def average(q, labels):
    """Mean response to each kind of event, with a 95% interval at each moment from how much trials differ."""
    k, (_, nc, nt) = len(labels), q["e"].shape
    mean, half = np.full((k, nc, nt), np.nan), np.full((k, nc, nt), np.nan)
    for i in range(k):
        x = q["e"][q["cond"] == i]
        if len(x) >= LEAST:
            mean[i] = x.mean(0)
            half[i] = t95(len(x) - 1) * x.std(0, ddof=1) / np.sqrt(len(x))
    return mean, half


# --------------------------------------------------------------- cluster test
def neighbours(unit, placed=True):
    """Pairs of electrodes that sit next to each other, from their directions on the head."""
    if not placed or len(unit) < 2:
        return np.zeros((0, 2), int)
    d = np.linalg.norm(unit[:, None] - unit[None], axis=-1) + 9 * np.eye(len(unit))
    near = d <= 1.5 * np.median(d.min(1))
    return np.argwhere(np.triu(near | (d <= d.min(1)[:, None]) | (d <= d.min(0)[None]), 1))


def clump(on, pairs):
    """Groups touching points together. on: [maps, rows, moments]. Moments next to each other touch, and so do the same moments
    in neighbouring rows. Returns the group of every point (-1 where off), and which map each group is in."""
    m, c, t = on.shape
    f = np.concatenate([on, np.zeros((m, c, 1), bool)], 2)
    begins = f.copy()
    begins[..., 1:] &= ~f[..., :-1]
    run = np.cumsum(begins.ravel()).reshape(f.shape) - 1          # stretches of neighbouring moments, counted in order
    n = int(run.max(initial=-1)) + 1
    group = np.arange(n)
    if n and len(pairs):
        a, b = [], []
        for i, j in pairs:
            both = f[:, i] & f[:, j]
            both[:, 1:] &= ~(both[:, :-1] & (run[:, i, 1:] == run[:, i, :-1]) & (run[:, j, 1:] == run[:, j, :-1]))      # each meeting once
            a.append(run[:, i][both])
            b.append(run[:, j][both])
        a, b = np.concatenate(a), np.concatenate(b)
        while len(a):
            low = np.minimum(group[a], group[b])
            was = group.copy()
            np.minimum.at(group, was[a], low)
            np.minimum.at(group, was[b], low)
            group = np.minimum(group, group[group])
            while (group != group[group]).any():
                group = group[group]
            if (group[a] == group[b]).all():
                break
    names, group = np.unique(group, return_inverse=True) if n else (np.zeros(0, int), group)
    where = np.zeros(len(names), int)
    where[group] = np.nonzero(begins)[0]
    out = np.where(on, group[np.minimum(run, max(n - 1, 0))][..., :t] if n else -1, -1)
    return out, where


def heaviest(v, cut_off, pairs):
    """The largest clump in each map, by the sum of |t| over its points. v: [maps, rows, moments]."""
    best = np.zeros(len(v))
    for sign in (1, -1):
        g, where = clump(sign * v > cut_off, pairs)
        if len(where):
            on = g >= 0
            np.maximum.at(best, where, np.bincount(g[on], np.abs(v[on]), len(where)))
    return best


def t_for(p, df):
    """The t that is passed with chance p, both sides together (bisection, so no SciPy)."""
    from .sure import t_above
    lo, hi = 0.0, 200.0
    for _ in range(60):
        mid = (lo + hi) / 2
        lo, hi = (mid, hi) if 2 * float(t_above(mid, df)) > p else (lo, mid)
    return hi


def differs_from_zero(e, pairs, reps=500, seed=0, form=0.01, tries=1):
    """Where is the average response really different from the moment before the event?

    e: [trials, rows, moments], already compared with the moment before. If nothing happened, each trial is as likely
    to go up as down, so trials are flipped at random. Points that pass p < `form` and touch each other make a clump,
    and a clump counts when it is heavier than the heaviest one in 95% of flips. That covers every electrode and moment
    at once. tries: how many kinds of event are being tested.
    """
    n, c, t = e.shape
    x = e.reshape(n, -1)
    ss = (x ** 2).sum(0)
    to_t = lambda total: total / np.sqrt(np.maximum((ss - total ** 2 / n) / (n - 1), 1e-30) * n)
    cut_off = t_for(form, n - 1)
    real = to_t(x.sum(0)).reshape(1, c, t)
    rng = np.random.default_rng(seed)
    chunk, by_chance = max(1, int(2e7 // max(x.shape[1], 1))), []
    for a in range(0, reps, chunk):
        s = rng.integers(0, 2, (min(chunk, reps - a), n)) * 2.0 - 1
        by_chance.append(heaviest(to_t(s @ x).reshape(-1, c, t), cut_off, pairs))
    return found(real, cut_off, pairs, np.concatenate(by_chance), tries)


def found(real, cut_off, pairs, by_chance, tries=1):
    """Every clump in the real map, heaviest first, with p values. Returns the map of clumps that passed (1, 2, ... or 0)."""
    out, clumps = np.zeros(real.shape[1:], np.int32), []
    for sign in (1, -1):
        g, where = clump(sign * real > cut_off, pairs)
        for k in range(len(where)):
            on = g[0] == k
            mass = np.abs(real[0][on]).sum()
            p = min(1.0, tries * (1 + (by_chance >= mass - 1e-9).sum()) / (len(by_chance) + 1))
            row, at = np.unravel_index(np.abs(np.where(on, real[0], 0)).argmax(), on.shape)
            clumps.append((mass, dict(p=float(p), up=sign > 0, row=int(row), at=int(at), first=int(np.flatnonzero(on.any(0))[0]),
                                      last=int(np.flatnonzero(on.any(0))[-1]), rows=np.flatnonzero(on.any(1))), on))
    clumps.sort(key=lambda q: -q[0])
    for i, (_, q, on) in enumerate(clumps):
        if q["p"] < 0.05:
            out[on] = i + 1
    return dict(map=out, clumps=[q for _, q, _ in clumps[:12]], p=clumps[0][1]["p"] if clumps else 1.0)


def coarser(e, t, fs, most=100.0):
    """Averages neighbouring samples, so the test runs at about 100 a second. Slower brain waves lose nothing."""
    q = max(1, int(round(fs / most)))
    n = e.shape[-1] // q
    return e[..., :n * q].reshape(*e.shape[:-1], n, q).mean(-1), t[:n * q].reshape(n, q).mean(-1)


# ------------------------------------------------------------ changes in power
def speeds(fs, win, lo=3.0, hi=45.0, n=26):
    """Frequencies to look at. The slowest has to fit two waves into the time after the event."""
    return np.geomspace(max(lo, 2.0 / max(win[1], 0.2)), min(hi, 0.4 * fs), n)


def waves_in(f, times=1.0):
    """How many waves each look covers: 3 for slow rhythms, up to 7 for fast ones. times: longer or shorter looks than usual."""
    return np.clip(f / 3, 3, 7) * times


STEP = 0.02        # seconds between looks


def power(x, fs, freqs, times=1.0):
    """Strength of each frequency through the whole recording, for one electrode, by Morlet wavelets, in decibels.
    x: [samples]. Returns [freqs, looks], one look every STEP seconds."""
    n = len(x)
    size = 1 << int(np.ceil(np.log2(n + 8 * fs)))
    spec, f = np.fft.fft(x - x.mean(), size), np.fft.fftfreq(size, 1 / fs)
    i = np.round(np.arange(int(n / fs / STEP)) * STEP * fs).astype(int)
    i = i[i < n]
    out = np.empty((len(freqs), len(i)))
    for k, q in enumerate(freqs):
        width = q / waves_in(q, times)                               # in Hz: the wavelet is a bell this wide around q
        y = np.fft.ifft(spec * np.exp(-0.5 * ((f - q) / width) ** 2) * 2)[i]
        out[k] = 10 * np.log10(np.maximum(y.real ** 2 + y.imag ** 2, 1e-12))
    return out


def around(p, at, win, base):
    """Power around each event, as a change from the moment before it. Returns [events, freqs, looks] and the times."""
    t = np.arange(int(round(win[0] / STEP)), int(round(win[1] / STEP)) + 1)
    i = np.round(np.asarray(at) / STEP).astype(int)
    i = i[(i + t[0] >= 0) & (i + t[-1] < p.shape[1])]
    return level(p[:, i[:, None] + t].transpose(1, 0, 2), t * STEP, base or [win[0], 0.0]), t * STEP


def differs_from_any_moment(p, at, win, base, reps=300, seed=0, form=0.01, tries=1):
    """Where does a rhythm really change after the event?

    Power is lopsided (it can double, but not fall below nothing), so flipping trials would be unfair. The same number of
    moments is picked at random from the whole recording instead, over and over, and clumps have to be heavier than those give.
    """
    e, t = around(p, at, win, base)
    n, after = len(e), t > 1e-9
    rows = np.c_[np.arange(len(p) - 1), np.arange(1, len(p))]
    to_t = lambda q: q.mean(0) / np.maximum(q.std(0, ddof=1), 1e-9) * np.sqrt(n)
    rng, cut_off = np.random.default_rng(seed), t_for(form, n - 1)
    maps = np.empty((reps, len(p), after.sum()), np.float32)
    for k in range(reps):
        maps[k] = to_t(around(p, rng.uniform(-win[0] + STEP, p.shape[1] * STEP - win[1] - STEP, n), win, base)[0][..., after])[:, :after.sum()]
    return found(to_t(e[..., after])[None], cut_off, rows, heaviest(maps, cut_off, rows), tries), e, t
