"""How sure are we? Intervals and checks behind the "How sure?" line on every view.

Most of these cut the recording into equal blocks of time and ask how much the
answer changes from block to block. That needs no assumption that spikes or
samples are independent of each other, only that far-apart blocks are.
"""
from math import erfc, sqrt
import numpy as np
from . import connect, neurons

BLOCKS = 20


# -------------------------------------------------------------- small helpers
def t95(df):
    """Two-sided 95% point of Student's t (Cornish-Fisher, within 0.5% from 4 degrees of freedom)."""
    z = 1.959964
    return z + (z ** 3 + z) / (4 * df) + (5 * z ** 5 + 16 * z ** 3 + 3 * z) / (96 * df ** 2) + (3 * z ** 7 + 19 * z ** 5 + 17 * z ** 3 - 15 * z) / (384 * df ** 3)


def t_above(t, df):
    """Chance of a Student's t at least this large. df may be one number, or one for each t."""
    a, df = np.linspace(0, 1, 2001), np.asarray(df, float)
    lo = np.arctan(np.asarray(t, float) / np.sqrt(df))[..., None]
    f = np.cos(lo + (np.pi / 2 - lo) * a) ** (df[..., None] - 1)
    g = np.cos(-np.pi / 2 + np.pi * a) ** (df[..., None] - 1)
    area = lambda y: (y.sum(-1) - (y[..., 0] + y[..., -1]) / 2) / 2000
    return area(f) * (np.pi / 2 - lo[..., 0]) / (area(g) * np.pi)


def share(k, n):
    """A proportion with its 95% interval (Wilson)."""
    if n == 0:
        return dict(value=0.0, lo=0.0, hi=1.0)
    z, p = 1.959964, k / n
    mid, half = (p + z * z / (2 * n)) / (1 + z * z / n), z / (1 + z * z / n) * np.sqrt(p * (1 - p) / n + z * z / (4 * n * n))
    return dict(value=p, lo=max(0.0, mid - half), hi=min(1.0, mid + half))


def blocks(n, most=BLOCKS, least=1):
    """Edges that cut n samples into equal blocks of at least `least` samples."""
    k = int(min(most, n // max(least, 1)))
    return np.round(np.linspace(0, n, k + 1)).astype(int) if k >= 5 else None


def per_spike(counts, size):
    """Average of counts per spike, with 95% limits from how much blocks differ. counts: [blocks, bins], size: spikes in each block."""
    b, n = len(counts), max(size.sum(), 1)
    total = counts.sum(0)
    p = total / n
    se = np.sqrt(b / (b - 1) * ((counts - p * size[:, None]) ** 2).sum(0)) / n
    se = np.maximum(se, np.sqrt(total + 1) / n)     # blocks can agree by luck when there are few spikes, or none
    return p, np.maximum(p - t95(b - 1) * se, 0), p + t95(b - 1) * se


def bump(power, f, at, ratio=1.35, least=0.05):
    """Is there a peak in a spectrum? power: [blocks, ..., f]. Compares each frequency with the ones
    a third below and above it, so a smooth slope isn't mistaken for a rhythm. The peak has to beat
    them by `least`. Returns the best frequency, its height (a ratio), and p adjusted for every frequency tried."""
    lp, lf = np.log(np.maximum(power, 1e-30)), np.log(f)

    def level(q):     # average over a tenth of an octave or so, never fewer than one point
        w = np.maximum(1 - np.abs(lf[None] - np.log(q)[:, None]) / np.maximum(0.12, (f[1] - f[0]) / q)[:, None], 0)
        return lp @ (w / w.sum(1, keepdims=True)).T
    d = level(at) - (level(at / ratio) + level(at * ratio)) / 2
    b = len(d)
    m, se = d.mean(0), d.std(0, ddof=1) / np.sqrt(b)
    p = np.minimum(t_above((m - np.log1p(least)) / np.maximum(se, 1e-12), b - 1) * len(at), 1)
    k = p.argmin(-1)
    pick = lambda a: np.take_along_axis(a, k[..., None], -1)[..., 0]
    return dict(hz=at[k], height=np.exp(pick(m)), p=pick(p))


def trigamma(x):
    """Variance of the log of a gamma variable with shape x."""
    x, out = np.array(x, float), 0.0
    for _ in range(8):
        out = out + 1 / x ** 2
        x = x + 1
    return out + 1 / x + 1 / (2 * x ** 2) + 1 / (6 * x ** 3) - 1 / (30 * x ** 5)


# ----------------------------------------------------------------- one neuron
def rates(units, duration):
    """Every neuron's average rate, low and high ends of its 95% interval."""
    e = np.linspace(0, duration, BLOCKS + 1)
    c = np.stack([np.diff(np.searchsorted(u["spikes"], e)) for u in units]) * BLOCKS / duration
    w = t95(BLOCKS - 1) * np.sqrt(np.maximum(c.var(1, ddof=1) / BLOCKS, 1 / duration ** 2))
    return np.maximum(c.mean(1) - w, 0), c.mean(1) + w


def rate_curve(s, duration, smooth=0.5):
    """The smoothed firing rate that the page draws, with 95% limits at each moment.

    Spikes in one smoothing window are treated as a random count, made wider or
    narrower by how irregular this neuron's gaps are (local variation, so slow
    changes in rate don't count as irregularity).
    """
    n = int(min(1200, max(60, round(duration / 0.25))))
    step = duration / n
    c = np.bincount(np.minimum((s / step).astype(int), n - 1), minlength=n).astype(float)
    sd = max(1.0, smooth / step)
    k = np.exp(-0.5 * (np.arange(-int(np.ceil(3 * sd)), int(np.ceil(3 * sd)) + 1) / sd) ** 2)
    r = len(k) // 2
    f = lambda x, w: np.convolve(x, w)[r:r + n]
    norm = f(np.ones(n), k)
    g = np.diff(s)
    both = g[1:] + g[:-1]
    lv = 3 * np.mean(((g[1:] - g[:-1])[both > 0] / both[both > 0]) ** 2) if len(g) > 2 else 1.0
    wide = np.clip(2 * lv / max(3 - lv, 0.1), 0.3, 6)
    y = f(c, k) / norm
    se = np.sqrt(wide * (f(c, k ** 2) + 1)) / norm
    return dict(step=step, y=y / step, lo=np.maximum(y - 1.96 * se, 0) / step, hi=(y + 1.96 * se) / step)


def drift(s, duration, rng, reps=1000, piece=10.0):
    """Does the rate change over the recording by more than its moment-to-moment noise?

    Compares long stretches with the short pieces they're made of, and shuffles the pieces to see what chance gives.
    """
    piece = max(piece, duration / 200)     # long enough that a neuron's quick ups and downs average out
    groups = int(min(duration // (5 * piece), 12))
    if groups < 3:
        return None
    each = int(duration // piece) // groups
    m = groups * each
    c = np.diff(np.searchsorted(s, np.linspace(0, duration, m + 1))) * m / duration
    x = c.reshape(groups, each)
    spread = lambda v: v.mean(-1).var(-1, ddof=1)
    seen = spread(x)
    by_chance = spread(rng.permuted(np.tile(c, (reps, 1)), axis=1).reshape(reps, groups, each))
    extra = max(seen - x.var(1, ddof=1).mean() / each, 0)
    return dict(p=float((1 + (by_chance >= seen - 1e-12).sum()) / (reps + 1)), size=float(np.sqrt(extra) / max(c.mean(), 1e-9)),
                low=float(x.mean(1).min()), high=float(x.mean(1).max()), seconds=duration / groups)


def gap_bars(s, duration, n=60, lo=np.log10(0.5), hi=4.0):
    """Limits for each bar of the "Time between spikes" view, in percent."""
    g = np.diff(s)
    k = (np.log10(np.maximum(g * 1e3, 1e-9)) - lo) / (hi - lo) * n
    b = np.minimum((s[:-1] / duration * BLOCKS).astype(int), BLOCKS - 1)
    ok = k < n
    c = np.bincount(b[ok] * n + np.maximum(k[ok], 0).astype(int), minlength=BLOCKS * n).reshape(BLOCKS, n)
    _, a, z = per_spike(c, np.bincount(b, minlength=BLOCKS))
    return dict(lo=a * 100, hi=np.minimum(z * 100, 100))


def delay_bars(s, duration, step, half):
    """Limits for each bar of the "Rhythm" view (spikes per second at each delay)."""
    b = np.minimum((s / duration * BLOCKS).astype(int), BLOCKS - 1)
    c = np.zeros(BLOCKS * (half + 1))
    for q in range(1, len(s)):
        d = s[q:] - s[:-q]
        k = np.floor(d / step + 0.5).astype(int)
        ok = k <= half
        if not ok.any():
            break
        c += np.bincount(b[:-q][ok] * (half + 1) + k[ok], minlength=len(c))
    _, a, z = per_spike(c.reshape(BLOCKS, -1), np.bincount(b, minlength=BLOCKS))
    both = lambda v: np.r_[v[:0:-1], 0, v[1:]] / step
    return dict(lo=both(a), hi=both(z))


def rhythm(s, duration, window=0.5, slowest=6.0, fastest=70.0, least=0.03):
    """Does the neuron fire in a rhythm, between 6 and 70 Hz unless told otherwise?"""
    n = int(window * 1000)
    m = int(duration / window)
    e = blocks(m, least=4)
    if e is None or len(s) < 100:
        return None
    x = np.bincount((s[s < m * window] * 1000).astype(int), minlength=m * n)[:m * n].reshape(m, n).astype(float)
    w = 0.5 - 0.5 * np.cos(2 * np.pi * np.arange(n) / n)
    p = np.abs(np.fft.rfft((x - x.mean(1, keepdims=True)) * w, axis=1)) ** 2
    f = np.fft.rfftfreq(n, 1e-3)
    keep = (f > 0) & (f <= max(100, 1.45 * fastest))
    q = np.stack([p[a:z, keep].mean(0) for a, z in zip(e[:-1], e[1:])])
    r = bump(q, f[keep], np.arange(slowest, fastest + 1, 2.0), least=least)     # stricter misses real rhythms, looser mistakes bursts for them
    return {k: float(v) for k, v in r.items()}


def change_with_trials(s, ev, only=None, before=0.5):
    """Rate during trials minus the rate just before them, trial by trial. only: one kind of trial, by number."""
    pre = np.minimum(before, np.maximum(np.r_[ev["start"][0], ev["start"][1:] - ev["stop"][:-1]], 0))
    ok = pre > 0.05
    if only is not None:
        ok = ok & (ev["cond"] == only)
    if ok.sum() < 5:
        return None
    a, z, w = ev["start"][ok], ev["stop"][ok], pre[ok]
    d = neurons.counts_between(s, a, z) / (z - a) - neurons.counts_between(s, a - w, a) / w
    half = t95(len(d) - 1) * d.std(ddof=1) / np.sqrt(len(d))
    return dict(value=float(d.mean()), lo=float(d.mean() - half), hi=float(d.mean() + half), trials=int(len(d)))


def favourite(s, ev, rng, reps=1000):
    """How often the same condition comes out on top when trials are drawn again at random."""
    k = len(ev["labels"])
    if k < 2:
        return None
    x = neurons.counts_between(s, ev["start"], ev["stop"]) / (ev["stop"] - ev["start"])
    m = np.empty((reps, k))
    top = int(np.argmax([x[ev["cond"] == i].mean() for i in range(k)]))
    for i in range(k):
        v = x[ev["cond"] == i]
        m[:, i] = rng.multinomial(len(v), np.full(len(v), 1 / len(v)), reps) @ v / len(v)
    first = m.argmax(1)
    votes = np.bincount(first, minlength=k) / reps
    votes_other = votes.copy()
    votes_other[top] = -1
    return dict(best=top, share=float(votes[top]), rival=int(votes_other.argmax()), rival_share=float(max(votes_other.max(), 0)))


def spike_width(u, rng, reps=300):
    """Trough-to-peak time, redrawn with the noise left in the average waveform. Never finer than one sample."""
    w, fs = u["wave"], u["wave_fs"]
    v = neurons.spike_shape(w, fs)
    if v is None:
        return None
    lo = hi = v
    if u["wave_sd"] is not None:
        se = u["wave_sd"] / np.sqrt(len(u["spikes"]))
        again = [neurons.spike_shape(w + se * rng.standard_normal(len(w)), fs) for _ in range(reps)]
        again = [a for a in again if a is not None]
        if len(again) > reps / 2:
            lo, hi = np.percentile(again, [2.5, 97.5])
    one = 1e3 / fs
    return dict(value=v, lo=float(max(min(lo, v) - one, 0)), hi=float(max(hi, v) + one), sample=one)


def neuron(rec, unit, group=None, tune=None):
    """Everything the page says about how sure it is of one neuron. tune: settings someone changed (see tune.js)."""
    q = {**dict(smooth=0.5, piece=10.0, slowest=6.0, fastest=70.0, least=3.0, before=0.5, refractory=1e3 * neurons.REFRACTORY), **(tune or {})}
    u, T = rec["units"][unit], rec["duration"]
    s, rng = u["spikes"], np.random.default_rng(unit)
    if len(s) < 20:       # only in a short stretch of time: files with so few are never opened
        return dict(unit=unit, spikes=len(s), few=True)
    ev = neurons.events(rec, group) if group else None
    lo, hi = rates([u], T)
    peak = None
    if u["wave"] is not None and u["wave_sd"] is not None:
        k = int(np.abs(u["wave"]).argmax())
        half = 1.96 * u["wave_sd"][k] / np.sqrt(len(s))
        peak = dict(value=float(u["wave"][k]), lo=float(u["wave"][k] - half), hi=float(u["wave"][k] + half),
                    noise=float(abs(u["wave"][k]) / max(u["wave_sd"][k], 1e-9)))
    return dict(unit=unit, spikes=len(s), rate=dict(value=len(s) / T, lo=float(lo[0]), hi=float(hi[0])), curve=rate_curve(s, T, q["smooth"]), drift=drift(s, T, rng, piece=q["piece"]),
                short=share(int((np.diff(s) < q["refractory"] / 1e3).sum()), len(s) - 1), gaps=gap_bars(s, T),
                delays={"50": delay_bars(s, T, 1e-3, 50), "500": delay_bars(s, T, 5e-3, 100)}, rhythm=rhythm(s, T, slowest=q["slowest"], fastest=q["fastest"], least=q["least"] / 100),
                change=change_with_trials(s, ev, before=q["before"]) if ev else None, change_by=[change_with_trials(s, ev, i, q["before"]) for i in range(len(ev["labels"]))] if ev else None, favourite=favourite(s, ev, rng) if ev else None, peak=peak, width=spike_width(u, rng))


def together(z, rng, reps=300):
    """Do neurons rise and fall together? z: [neurons, time], each with mean 0 and SD 1.

    The average correlation over all pairs, against the same traces slid past each other by random amounts.
    """
    n, nt = z.shape
    live = z.std(1) > 1e-6
    z, n = z[live], int(live.sum())
    if n < 2:
        return None
    mean_r = lambda total: (total.var() - n) / (n * (n - 1))
    gap, at = max(1, nt // 20), np.arange(nt)
    by_chance = np.empty(reps)
    for k in range(reps):
        by_chance[k] = mean_r(np.take_along_axis(z, (at + rng.integers(gap, nt - gap, n)[:, None]) % nt, 1).sum(0))
    r = mean_r(z.sum(0))
    return dict(r=float(r), lo=float(np.percentile(by_chance, 2.5)), hi=float(np.percentile(by_chance, 97.5)), p=float((1 + (by_chance >= r).sum()) / (reps + 1)))


# ----------------------------------------------------------------------- fMRI
def comes_back(u, noise, cut):
    """Chance that each value would beat `cut` again if everything were measured afresh. noise: one for each value.

    Values that made the cut had luck on their side, so asking how firmly they hold here is too kind to them.
    This first works out what the true values look like as a group (whatever shape fits best, by EM on a grid),
    given how much noise each was seen with, then asks how often a fresh noisy look would pass.
    """
    e = np.linspace(u.min(), u.max(), 201)
    x, g = (e[1:] + e[:-1]) / 2, np.linspace(u.min(), u.max(), 80)
    groups = [q for q in np.array_split(np.argsort(noise, kind="stable"), 8) if len(q)]      # values with similar noise go together
    size = [np.sqrt(np.mean(noise[q] ** 2)) for q in groups]
    seen = np.concatenate([np.exp(-0.5 * ((x[:, None] - g) / s) ** 2) + 1e-300 for s in size])
    h = np.concatenate([np.histogram(u[q], e)[0] for q in groups])
    w = np.full(len(g), 1 / len(g))
    for _ in range(200):
        p = seen * w
        w = h @ (p / p.sum(1, keepdims=True)) / h.sum()
    p = (seen * w).reshape(len(groups), len(x), len(g))
    out = np.empty(len(u))
    for q, s, k in zip(groups, size, p):
        passes = np.array([0.5 * erfc((cut - v) / (s * sqrt(2))) for v in g])
        out[q] = np.interp(u[q], x, (k @ passes) / k.sum(1))
    return out


def network(z, basis, kind, density, neff, net, detected, seed=0):
    """Which links, groups and hubs would survive another scan like this one?

    The filtered signal is a sum of slow waves that are close to independent. Links: the waves are split in two
    to see how well the halves agree, which gives the noise in each link. Groups, hubs and average strength:
    drawing the waves again at random gives new scans with the same connections and fresh noise.
    """
    n = len(z)
    c = z @ basis
    k = c.shape[1]
    r_of = (lambda x: connect.partial_corr(x)[0]) if kind == "partial" else connect.corr
    r = r_of(z)
    first = connect.threshold(r, density)
    reps = 100 if n <= 200 else 40 if n <= 400 else 20
    rng = np.random.default_rng(seed)
    i, j = np.triu_indices(n, 1)
    on = first[i, j] > 0
    keep, count = np.zeros((n, n)), connect.independent(c)
    if on.any() and not on.all():
        at = lambda q: np.arctanh(np.clip(q[i, j], -0.9999, 0.9999))
        u, agree = at(r), []
        for _ in range(10):
            half = np.arange(k // 2) * 2 + rng.integers(0, 2, k // 2)       # one from each pair of neighbours
            a, b = (at(r_of(c[:, q] @ basis[:, q].T)) for q in (half, half ^ 1))
            agree.append(np.corrcoef(a, b)[0, 1])
        half = np.clip(np.nan_to_num(np.mean(agree)), 0, 0.999)
        noise = np.sqrt(u.var() * (1 - 2 * half / (1 + half)))             # Spearman-Brown: from half a scan to a whole one
        each = 1 / np.sqrt(np.maximum(count[i, j] - 3, 1)) if kind != "partial" else np.ones(len(u))      # pairs with fewer samples get more of it
        keep[i, j] = keep[j, i] = comes_back(u, max(noise, 1e-4) * each / np.sqrt(np.mean(each ** 2)), (u[on].min() + u[~on].max()) / 2)
    stay, top = np.zeros(n), np.zeros(n)
    strength = np.empty((reps, n))
    mates = (net[:, None] == net[None]) & ~np.eye(n, dtype=bool)
    hubs = max(1, round(n / 10))
    for b in range(reps):
        q = r_of(c[:, rng.integers(0, k, k)] @ basis.T)
        a = connect.threshold(q, density)
        strength[b] = (q.sum(1) - 1) / (n - 1)
        top[np.argsort(-connect.graph(a)["betweenness"], kind="stable")[:hubs]] += 1
        if detected:
            com, _ = connect.communities(a)
            same = (com[:, None] == com[None]) & mates
            stay += same.sum(1) > 0.5 * mates.sum(1)
    q = None
    if neff is not None:
        q = np.zeros((n, n))
        q[i, j] = q[j, i] = connect.fdr(connect.fisher_p(r[i, j], neff[i, j]))
    m = max(float(np.median(count)), 5)
    half = t95(m - 1) * np.sqrt(m / (m - 3)) * strength.std(0, ddof=1)     # redrawing alone gives limits a little too tight
    mid = (r.sum(1) - 1) / (n - 1)
    return dict(keep=keep.astype(np.float32), steady=float(keep[i, j][on].mean()) if on.any() else 0.0,
                stay=stay / reps if detected else None, hub=top / reps, hubs=hubs, strength_lo=mid - half, strength_hi=mid + half, q=q, reps=reps)


# ------------------------------------------------------------------------ EEG
def spectrum(x, fs, bands, seconds=4.0, passed=None, least=0.05):
    """Limits for every electrode's power spectrum, and whether each rhythm stands out as a peak.

    passed: the range a filter let through. A filter makes a bump out of anything, so a frequency is only
    tested when the ones it's compared with, a third below and above, are clear of the filter's sloping edges.
    """
    from .signal import slope, welch
    e = blocks(x.shape[1], least=int(1.5 * seconds * fs))
    if e is None:
        return None
    n = int(seconds * fs)
    p = []
    for a, z in zip(e[:-1], e[1:]):
        f, q = welch(x[:, a:z], fs, n / fs)
        p.append(q)
    p = np.stack(p)
    keep = (f > 0) & (f <= min(50, fs / 2))
    f, p = f[keep], p[:, :, keep]
    m = p.mean(0)
    half = t95(len(p) - 1) * p.std(0, ddof=1) / np.sqrt(len(p)) / np.maximum(m, 1e-30)
    peaks = []
    for _, lo, hi in bands:
        at = np.arange(max(lo, 1.5), min(hi, f[-1] / 1.36) + 1e-9, 0.5)
        if passed:
            edge, reach = slope(passed[0]) / 2 + 2 / seconds, 1.35 * np.exp(0.12)       # half a slope, the blur of a short look, and how far each comparison reaches
            at = at[(at / reach >= passed[0] + edge) & (at * reach <= passed[1] - edge)]
        peaks.append(bump(p, f, at, least=least) if len(at) else None)
    tried = sum(1 for q in peaks if q)
    return dict(low=np.exp(-half), high=np.exp(half), blocks=len(p),
                peaks=[q and dict(hz=q["hz"], height=q["height"], p=np.minimum(q["p"] * tried, 1)) for q in peaks])


def comes_and_goes(spec, f, bands):
    """Does a rhythm's power really vary over time, or is it the wobble any steady signal shows?

    spec: [electrodes, time, f]. One 2-second look at steady noise already gives very uneven power, by an
    amount that follows from the window's shape. Anything beyond that is real change. Measured on a log scale,
    so a few big bursts don't drown out everything else.
    """
    e = blocks(spec.shape[1], least=4)
    if e is None:
        return None
    p_out, size = [], []
    for _, lo, hi in bands:
        x = spec[:, :, (f >= lo) & (f < hi)].astype(float)
        m = x.mean(1)
        d = np.abs(np.subtract.outer(np.arange(m.shape[1]), np.arange(m.shape[1])))
        near = np.where(d == 0, 1.0, np.where(d == 1, 4 / 9, np.where(d == 2, 1 / 36, 0.0)))    # Hann window
        steady = np.einsum("ij,jk,ik->i", m, near, m) / np.maximum(m.sum(1) ** 2, 1e-30)
        y = np.log(np.maximum(x.sum(-1), 1e-30))
        v = (y - y.mean(1, keepdims=True)) ** 2
        steady = trigamma(1 / steady)       # power of a steady signal follows a gamma curve of this shape
        b = np.stack([v[:, a:z].mean(1) for a, z in zip(e[:-1], e[1:])])
        t = (b.mean(0) - steady) / np.maximum(b.std(0, ddof=1) / np.sqrt(len(b)), 1e-12)
        p_out.append(t_above(t, len(b) - 1))
        size.append(np.sqrt(v.mean(1) / steady))
    return dict(p=np.minimum(np.stack(p_out) * len(bands), 1), size=np.stack(size))


def strongest(power):
    """Average level of a rhythm at each electrode (power: [bands, electrodes, time]), with limits, and
    which electrodes can't be told apart from the strongest one."""
    e = blocks(power.shape[2], least=4)
    if e is None:
        return None
    b = np.stack([power[:, :, a:z].mean(-1) for a, z in zip(e[:-1], e[1:])])
    k, nb, nc = b.shape
    m = b.mean(0)
    half = t95(k - 1) * b.std(0, ddof=1) / np.sqrt(k)
    top = m.argmax(1)
    d = np.take_along_axis(b, np.broadcast_to(top[None, :, None], (k, nb, 1)), 2) - b
    se = d.std(0, ddof=1) / np.sqrt(k)
    p = np.minimum(t_above(d.mean(0) / np.maximum(se, 1e-12), k - 1) * max(nc - 1, 1), 1)
    tied = p >= 0.05
    tied[np.arange(nb), top] = True
    return dict(lo=np.sqrt(np.maximum(m - half, 0)), hi=np.sqrt(m + half), top=top, tied=tied.astype(np.uint8))
