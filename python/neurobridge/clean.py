"""Finding and removing what isn't brain in an EEG recording. The recording itself is never changed.

In order: power line noise is taken out, bad electrodes are rebuilt from their neighbours, and independent component
analysis (ICA) splits what's left into parts that vary separately. A person decides which parts go. This file only suggests.
"""
import numpy as np
from .signal import bandpass_fir, welch

LINES = (50.0, 60.0)
SURE = .9            # a part has to come back this closely when the split is redone before it is suggested
WINDOW = 4.0         # seconds: how long each look at an electrode is


# ------------------------------------------------------------- power line noise
def line_noise(x, fs):
    """The mains frequency, and how far it stands above the frequencies beside it at a typical electrode, or None."""
    best = None
    f, p = welch(x[:, :int(min(x.shape[1], 300 * fs))], fs, 4.0)
    for hz in LINES:
        if hz + 4 > fs / 2:
            continue
        at, beside = np.abs(f - hz) <= .5, (np.abs(f - hz) > 1.5) & (np.abs(f - hz) < 4)
        ratio = float(np.median(p[:, at].max(1) / np.maximum(np.median(p[:, beside], 1), 1e-12)))
        if ratio > 4 and (best is None or ratio > best["ratio"]):
            fine = np.fft.rfftfreq(x.shape[1], 1 / fs)
            near = np.flatnonzero(np.abs(fine - hz) <= .5)
            power = sum(np.abs(np.fft.rfft(v - v.mean())[near]) ** 2 for v in x[:: max(1, len(x) // 8)])
            best = dict(hz=float(fine[near[power.argmax()]]), ratio=ratio)
    return best


def remove_line(x, fs, hz, wide=1.0):
    """Take out a narrow band round the mains frequency and its multiples. Inside the band, brain signal goes too, and it says so on the page."""
    n = x.shape[1]
    f = np.fft.rfftfreq(n, 1 / fs)
    keep = np.ones(len(f))
    for h in np.arange(hz, fs / 2, hz):
        d = np.abs(f - h)
        keep *= np.clip((d - wide / 2) / (wide / 2), 0, 1)
    m = x.mean(1, keepdims=True)
    return np.stack([np.fft.irfft(np.fft.rfft(v) * keep, n) for v in x - m]).astype(x.dtype) + m.astype(x.dtype)


# --------------------------------------------------------------- bad electrodes
def from_neighbours(unit, good, want, stiff=4):
    """Weights that rebuild electrodes `want` from electrodes `good`: spherical splines (Perrin et al., 1989)."""
    u = unit / np.linalg.norm(unit, axis=1, keepdims=True)
    k = np.arange(1, 51)

    def g(c):
        c = np.clip(c, -1, 1)
        p0, p1, total = np.ones_like(c), c, np.zeros_like(c)
        for i in k:
            total += (2 * i + 1) / (i * (i + 1)) ** stiff * p1
            p0, p1 = p1, ((2 * i + 1) * c * p1 - i * p0) / (i + 1)
        return total / (4 * np.pi)
    m = len(good)
    a = np.block([[g(u[good] @ u[good].T) + 1e-7 * np.eye(m), np.ones((m, 1))], [np.ones((1, m)), np.zeros((1, 1))]])
    return np.hstack([g(u[want] @ u[good].T), np.ones((len(want), 1))]) @ np.linalg.pinv(a)[:, :m]


def repair(x, unit, bad):
    good = np.setdiff1d(np.arange(len(x)), bad)
    if len(good) < 4 or not len(bad):
        return x
    out = x.copy()
    out[bad] = (from_neighbours(unit, good, bad) @ x[good]).astype(x.dtype)
    return out


def check_electrodes(x, fs, unit, placed=True):
    """Which electrodes look bad, and why. Works on 4-second looks, so one bad minute doesn't condemn an electrode."""
    y = bandpass_fir(x, fs, 1.0, min(45.0, .45 * fs)).astype(np.float64)
    n = int(WINDOW * fs)
    k = max(1, y.shape[1] // n)
    w = y[:, :k * n].reshape(len(y), k, n)
    raw = x[:, :k * n].reshape(len(x), k, n)
    flat = (raw.std(-1) < .2).mean(1)                                      # share of looks with next to no signal
    size = np.log(np.maximum(w.std(-1), 1e-6))
    level = np.median(size, 1)
    spread = lambda v: np.maximum(1.4826 * np.median(np.abs(v - np.median(v))), .12)
    loud = (level - np.median(level)) / spread(level)
    fast = np.log(np.maximum(bandpass_fir(x, fs, 25.0, min(45.0, .45 * fs)).std(1), 1e-6)) - np.log(np.maximum(y.std(1), 1e-6))
    hiss = (fast - np.median(fast)) / spread(fast)
    same = np.ones(len(x))
    beside = np.ones(len(x))          # how many times louder than the three nearest electrodes
    if placed and len(x) >= 8:         # does its signal look like what its neighbours say it should be?
        near = np.zeros((len(x), k))
        for i in range(len(x)):
            others = np.setdiff1d(np.arange(len(x)), i)
            others = others[np.argsort(np.linalg.norm(unit[others] - unit[i], axis=1))[:8]]
            others = others[np.argsort(np.abs(loud[others]))[:6]]                # leave out the two strangest
            guess = np.median(w[others], 0)
            a, b = w[i] - w[i].mean(-1, keepdims=True), guess - guess.mean(-1, keepdims=True)
            near[i] = (a * b).sum(-1) / np.maximum(np.sqrt((a ** 2).sum(-1) * (b ** 2).sum(-1)), 1e-9)
        same = np.median(near, 1)
        beside = np.array([np.exp(level[i] - np.median(level[np.argsort(np.linalg.norm(unit - unit[i], axis=1))[1:4]])) for i in range(len(x))])
    out = []
    for i in range(len(x)):
        # Loud isn't bad by itself: a strong rhythm is loud too. It also has to hiss, look unlike its neighbours, or be much louder than the
        # nearest three (a wrong gain). Without that, the three electrodes with the strongest alpha were called bad in the ordinary sample
        strange = hiss[i] > 1 or same[i] < .6 or beside[i] > 1.8 or not placed
        why = ("flat" if flat[i] > .2 else "noisy" if (hiss[i] > 4 and loud[i] > 1.5) or (loud[i] > 5 and strange) or (same[i] < .3 and loud[i] > 2.5) else "loose" if same[i] < .25 and np.median(same) > .45 else "")
        out.append(dict(why=why, flat=float(flat[i]), loud=float(np.exp(level[i] - np.median(level))), hiss=float(hiss[i]), same=float(same[i])))
    return out


# ------------------------------------------------- independent component analysis
def split(x, fs, seed=0, most=30000, rounds=80):
    """FastICA (Hyvarinen, 1999), all parts at once, with tanh. x: [electrodes, samples], cleaned of bad electrodes first.

    Fitted on data above 1 Hz, because slow drift breaks the split. It is done twice from different starts. again: how closely
    each part came back, from 0 to 1. Parts that look like plain noise can be mixed in endless ways, so they don't come back.
    Returns unmix [parts, electrodes], mix [electrodes, parts] and again. Parts come strongest first.
    """
    y = bandpass_fir(x, fs, 1.0, min(100.0, .45 * fs)).astype(np.float64)
    y = y[:, np.linspace(0, y.shape[1] - 1, min(most, y.shape[1])).astype(int)]
    y -= y.mean(1, keepdims=True)
    val, vec = np.linalg.eigh(y @ y.T / y.shape[1])
    keep = val > 1e-6 * val.max()                                           # rebuilt electrodes and an average reference leave fewer real signals
    val, vec = val[keep][::-1], vec[:, keep][:, ::-1]
    white = (vec / np.sqrt(val)).T
    z = white @ y

    def apart(w):
        s, u = np.linalg.eigh(w @ w.T)
        return (u / np.sqrt(np.maximum(s, 1e-12))) @ u.T @ w

    def once(start):
        w = apart(np.random.default_rng(start).standard_normal((len(z), len(z))))
        for _ in range(rounds):
            g = np.tanh(w @ z)
            w = apart(g @ z.T / z.shape[1] - (1 - (g ** 2).mean(1))[:, None] * w)
        return w
    w, other = once(seed), once(seed + 1)
    again = np.abs(w @ other.T).max(1)
    unmix = w @ white
    mix = np.linalg.pinv(unmix)
    o = np.argsort(-(mix ** 2).sum(0))
    return unmix[o], mix[:, o], again[o]


def without(x, unmix, mix, drop):
    """The recording with some parts taken out."""
    if not len(drop):
        return x
    drop = np.asarray(drop, int)
    return (x - mix[:, drop] @ (unmix[drop] @ (x - x.mean(1, keepdims=True)))).astype(x.dtype)


def judge(unmix, mix, x, fs, unit, placed=True):
    """What is each part most likely to be? Simple rules on its map, its spectrum and its rhythm in time, with the numbers they rest on.

    kind: blink, eyes, muscle, heart, electrode, line, or '' for everything else, which may be brain or a mix of things.
    """
    s = unmix @ bandpass_fir(x, fs, 1.0, min(100.0, .45 * fs)).astype(np.float64)
    s /= np.maximum(s.std(1, keepdims=True), 1e-12)
    f, p = welch(s, fs, 2.0)
    share = (mix ** 2).sum(0) / (mix ** 2).sum()
    part = lambda lo, hi: p[:, (f >= lo) & (f < hi)].mean(1)
    slow = p[:, (f >= 1) & (f < 5)].sum(1) / np.maximum(p[:, (f >= 1) & (f < 45)].sum(1), 1e-12)
    fast = part(25, 45) / np.maximum(part(5, 13), 1e-12)
    a, y, z = unit[:, 0], unit[:, 1], unit[:, 2]
    eye, side = np.clip(y, 0, 1) ** 4 * np.clip(1 - z, 0, 1), a * np.clip(y + .3, 0, 1.3) * np.clip(1 - z, 0, 1)
    like = lambda m, q: float(abs((m - 0) @ q) / np.maximum(np.linalg.norm(m) * np.linalg.norm(q), 1e-12))
    out = []
    for k in range(len(s)):
        m = mix[:, k]
        peak = (m ** 2).max() / (m ** 2).sum()
        sharp = float((s[k] ** 4).mean() - 3)
        beat, steady = heartbeat(s[k], fs)
        kind, why = "", dict(front=like(m, eye), side=like(m, side), slow=float(slow[k]), fast=float(fast[k]), peak=float(peak), sharp=sharp, beat=beat, steady=steady)
        lines = [float(p[k, np.abs(f - hz) <= .5].max() / np.maximum(np.median(p[k, (np.abs(f - hz) > 1.5) & (np.abs(f - hz) < 5)]), 1e-12)) for hz in LINES if hz + 5 < fs / 2]
        if lines and max(lines) > 60:
            kind = "line"
        elif placed and why["front"] > .8 and why["slow"] > .4 and sharp > 2:
            kind = "blink"
        elif placed and why["side"] > .8 and why["slow"] > .45:
            kind = "eyes"
        elif steady > .5 and sharp > 1.5:
            kind = "heart"
        elif fast[k] > .5:            # brain parts measured 0.14 at most
            kind = "electrode" if peak > .7 else "muscle"
        elif peak > .8:
            kind = "electrode"
        out.append(dict(kind=kind, share=float(share[k]), **why))
    return out, p, f


def heartbeat(s, fs):
    """Beats per minute if this looks like a pulse, and how steady it is (0 to 1)."""
    y = np.abs(bandpass_fir(s[None], fs, 5.0, min(30.0, .45 * fs))[0])
    k = max(1, int(.04 * fs))
    y = np.convolve(y, np.ones(k) / k, "same")
    y = np.minimum(y - y.mean(), 6 * y.std())
    n = len(y)
    size = 1 << int(np.ceil(np.log2(2 * n)))
    ac = np.fft.irfft(np.abs(np.fft.rfft(y - y.mean(), size)) ** 2)[:int(2.2 * fs)]
    ac /= max(ac[0], 1e-12)
    lo, hi = int(.45 * fs), int(1.4 * fs)
    at = lo + int(ac[lo:hi].argmax())
    twice = ac[int(1.9 * at):int(2.1 * at) + 1].max(initial=0) if 2.1 * at < len(ac) else 0
    between = np.median(ac[int(.3 * at):int(.7 * at)])
    return 60 * fs / at, float(np.clip(2 * (min(ac[at], twice * 1.5) - between), 0, 1))


def lost(before, after, fs, bands):
    """How much of each rhythm was taken out, at every electrode. 0 is nothing, 1 is all of it. Below zero means it grew."""
    f, p = welch(before, fs, 2.0)
    _, q = welch(after, fs, 2.0)
    return np.stack([1 - q[:, (f >= lo) & (f < hi)].sum(1) / np.maximum(p[:, (f >= lo) & (f < hi)].sum(1), 1e-12) for lo, hi in bands])
