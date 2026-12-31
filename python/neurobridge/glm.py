"""Which regions respond to events? A general linear model for each region.

The signal is split into cosine waves, from slow to fast. The slowest ones are dropped as scanner drift. fMRI noise is
stronger in slow waves, so noisy waves count for less. How noisy each wave is comes from all regions together, and each
region's own noise then sets how wide its intervals are.
"""
import numpy as np
from . import connect, signal
from .signal import hrf
from .sure import t95, t_above

DRIFT = 128.0         # waves slower than this many seconds are treated as drift
WIDE = 10.0           # how many neighbouring waves share one guess of the noise. Fewer among the slowest, where noise changes fast


def expected(start, length, images, tr):
    """The blood response these events should give, one value per image. It is 1 at the peak of a single typical event."""
    q = max(1, int(np.ceil(tr / 0.1)))
    dt, n = tr / q, images * q
    drive = lambda a, d, size: _boxes(a, d, size, dt)
    h = hrf(dt)
    one = np.convolve(drive(np.zeros(1), np.array([np.median(length)]), n), h)
    return np.convolve(drive(start, length, n), h)[:n][::q] / one.max()


def _boxes(start, length, n, dt):
    """On while an event lasts, in steps of dt. Edges that fall inside a step count for their share of it. A moment counts as 0.1 s."""
    edge = np.arange(n + 1) * dt
    ramp = lambda a: np.maximum(edge[None] - a[:, None], 0)
    out = np.zeros(n)
    length = np.maximum(length, 0.1)
    for i in range(0, len(start), 256):
        a, d = np.asarray(start[i:i + 256], float), np.asarray(length[i:i + 256], float)
        out += np.diff(np.minimum(ramp(a), d[:, None]), axis=1).sum(0) / dt
    return out


def tents(start, images, tr, lags):
    """One column for each delay after an event, so the response can take any shape. Events between images are shared between two."""
    x = np.zeros((len(lags), images))
    for k, lag in enumerate(lags):
        p = start / tr + lag
        i = np.floor(p).astype(int)
        for j, w in ((i, 1 - (p - i)), (i + 1, p - i)):
            ok = (j >= 0) & (j < images)
            np.add.at(x[k], j[ok], w[ok])
    return x


def waves(images, tr, lo=0.0, hi=np.inf, drift=DRIFT):
    """Cosine waves kept after dropping the average and the slow ones: [images, waves], and each one's place in the whole set.
    lo, hi: a filter's range in Hz, if the scan came through one."""
    k = np.arange(1, images)
    f = k / (2 * images * tr)
    k = k[(f > 1 / drift) & (f >= lo - 1e-12) & (f <= hi + 1e-12)]
    if len(k) < 15:
        raise ValueError("Too little of the scan is left to look for responses. Widen the filter, or use a longer stretch.")
    return np.sqrt(2 / images) * np.cos(np.pi * np.outer(np.arange(images) + 0.5, k) / images), k


def fit(y, x, kept, all_y=None, wide=WIDE):
    """y: [regions, images], x: [columns, images], kept: from waves(). all_y: every region, when y is only some of them.

    Returns effects, their standard errors, and how many independent waves stand behind each error (degrees of freedom),
    all [regions, columns]. The weights are shared by all regions. If each region set its own from its own noise, effects
    would look surer than they are. Fitting also takes away some noise where the events have their own energy, so that
    share is put back.
    """
    b, k = kept
    y, x = y @ b, x @ b
    every = y if all_y is None else all_y @ b
    n, p = y.shape[1], x.shape[0]
    if n - p < 10:
        raise ValueError("There are too few images for this many kinds of event.")
    if np.linalg.matrix_rank(x) < p:
        raise ValueError("Two kinds of event always happen together, so their effects can’t be separated.")
    near = np.exp(-0.5 * ((k[:, None] - k) / np.clip(0.35 * k, 2.5, wide)[:, None]) ** 2)
    near /= near.sum(1, keepdims=True)
    w = np.ones(n)
    for turn in range(3):
        a = np.linalg.solve((x * w) @ x.T, x * w)                         # effects = a @ signal
        lever = np.clip((a * x).sum(0), 0, 0.95)                          # how much of each wave the fit could take away
        if turn < 2:
            left = (every - (every @ a.T) @ x) ** 2 / (1 - lever)
            w = 1 / (near @ (left / np.maximum(left.mean(1, keepdims=True), 1e-30)).mean(0))
    beta = y @ a.T
    left = (y - beta @ x) ** 2 / (1 - lever)
    part = (a ** 2 @ near)[None] * left[:, None]                          # what each wave's noise adds to each effect's error
    total = part.sum(-1)
    return beta, np.sqrt(total), np.clip(total ** 2 / np.maximum((part ** 2).sum(-1), 1e-60) * 3, 4, n - p)      # Satterthwaite. 3: squares of single noise values vary that much more than their average


def units(ts):
    """What an effect is measured in: percent of a region's average, or its spread when the average means nothing."""
    m, s = np.abs(ts.mean(1)), ts.std(1)
    return (100 / m, "%") if (m > 5 * s).all() else (1 / np.maximum(s, 1e-12), "SD")


def regions(ts, tr, ev, move=None, first=0, last=None, lo=0.0, hi=np.inf, gsr=False, drift=DRIFT):
    """The response of every region to every kind of event. first, last: which images to use. lo, hi, gsr: a filter's settings."""
    images = ts.shape[1]
    last = last or images
    k = len(ev["labels"])
    x = [expected(ev["start"][ev["cond"] == i], (ev["stop"] - ev["start"])[ev["cond"] == i], images, tr)[first:last] for i in range(k)]
    x = np.array(x + _extra(last - first, move, first, ts if gsr else None))
    b = waves(last - first, tr, lo, hi, drift)
    scale, unit = units(ts[:, first:last])
    beta, se, df = fit(ts[:, first:last].astype(float) * scale[:, None], x, b)
    beta, se, df = beta[:, :k].T, se[:, :k].T, df[:, :k].T
    t = beta / np.maximum(se, 1e-30)
    p = np.minimum(2 * t_above(np.abs(t), df), 1)
    half = t95(df) * se
    return dict(effect=beta, lo=beta - half, hi=beta + half, t=t, p=p, q=connect.fdr(p), unit=unit, df=float(np.median(df)), waves=len(b[1]),
                expected=x[:k], images=int(last - first))


def versus(ts, tr, ev, a, b, move=None, first=0, last=None, lo=0.0, hi=np.inf, gsr=False, drift=DRIFT):
    """Response to kind b minus kind a, for every region. The other kinds stay in the model."""
    images = ts.shape[1]
    last = last or images
    k = len(ev["labels"])
    x = [expected(ev["start"][ev["cond"] == i], (ev["stop"] - ev["start"])[ev["cond"] == i], images, tr)[first:last] for i in range(k)]
    rest = [x[i] for i in range(k) if i not in (a, b)]
    x = np.array([(x[b] - x[a]) / 2, x[a] + x[b]] + rest + _extra(last - first, move, first, ts if gsr else None))      # the first one's effect is b - a
    scale, unit = units(ts[:, first:last])
    beta, se, df = fit(ts[:, first:last].astype(float) * scale[:, None], x, waves(last - first, tr, lo, hi, drift))
    d, se, df, both = beta[:, 0], se[:, 0], df[:, 0], beta[:, 1]
    t = d / np.maximum(se, 1e-30)
    half = t95(df) * se
    return dict(a=both - d / 2, b=both + d / 2, diff=d, lo=d - half, hi=d + half, t=t, q=connect.fdr(np.minimum(2 * t_above(np.abs(t), df), 1)), unit=unit)


def _extra(n, move, first, ts=None):
    """What else could move the signal: a straight-line drift, which slow waves alone can't follow at the ends, and head movement."""
    out = [np.linspace(-1, 1, n)]
    if move is not None:
        m = move[:, first:first + n] - move[:, first:first + n].mean(1, keepdims=True)
        out += [v / v.std() for v in m if v.std() > 1e-9]
    if ts is not None:
        g = signal.detrend(ts[:, first:first + n].astype(float).mean(0)[None])[0]
        out.append(g / max(g.std(), 1e-12))
    return out


def shape(ts, tr, ev, region, move=None, first=0, last=None, lo=0.0, hi=np.inf, gsr=False, seconds=20.0, drift=DRIFT):
    """One region's average response to each kind of event, in any shape. Overlap between events is taken apart by the fit."""
    images = ts.shape[1]
    last = last or images
    lags, k = np.arange(-1, int(np.ceil(seconds / tr)) + 1), len(ev["labels"])
    n = last - first
    while len(lags) * k > n / 3 and len(lags) > 5:
        lags = lags[:-1]
    x = np.concatenate([tents(ev["start"][ev["cond"] == i], images, tr, lags)[:, first:last] for i in range(k)])
    x = np.concatenate([x, _extra(n, move, first, ts if gsr else None)])
    kept = waves(n, tr, lo, hi, drift)
    if np.linalg.matrix_rank(x @ kept[0]) < len(x):
        raise ValueError("These events come at too regular a pace to pull their overlapping responses apart, so the shape can’t be drawn. “Regions that respond” can still be used.")
    scale, unit = units(ts[[region], first:last])
    whole = signal.detrend(ts[:, first:last].astype(float))
    beta, se, df = fit(ts[[region], first:last].astype(float) * scale[:, None], x, kept, whole)
    m = len(lags) * k
    mean, half = beta[0, :m].reshape(k, -1), (t95(df[0, :m]) * se[0, :m]).reshape(k, -1)
    # What the standard response would look like with the strength found for this region
    one = [expected(np.array([tr]), np.array([np.median((ev["stop"] - ev["start"])[ev["cond"] == i])]), len(lags) + 1, tr)[:len(lags)] for i in range(k)]
    return dict(times=lags * tr, mean=mean, lo=mean - half, hi=mean + half, unit=unit, one=np.array(one))
