"""Do spikes follow the brain's slower waves? Reading the local field potential (LFP), and comparing spikes with it.

Every test slides the spikes along the recording by a random time, keeping the gaps between them. That keeps everything
about the neuron and everything about the wave, and breaks only the link between the two.
"""
import re
import numpy as np

# Micrometres: an electrode this close can pick up the neuron's own spikes. In the sample, every neuron that follows nothing seemed to
# follow something this close, at frequencies as low as 2 Hz, so no frequency is safe there. Further away it was 3 to 11%
NEAR = 100.0
# Hz: from here up, a wave can be made of spikes at any distance: traces of the neuron's own, or those of others that fire with it
FAST = 50.0
MOST = 40_000_000    # numbers to keep in memory
TOP = 1000.0         # samples per second to keep


# ------------------------------------------------------------------- reading
def find(h):
    """The LFP in an open NWB file, or None: the group that holds it."""
    found = []

    def look(name, g):
        if hasattr(g, "keys") and "data" in g and hasattr(g["data"], "ndim") and g["data"].ndim in (1, 2) and g["data"].dtype.kind in "iuf":
            kind = g.attrs.get("neurodata_type", b"")
            kind = kind.decode() if isinstance(kind, bytes) else str(kind)
            rate = _rate(g)
            if kind == "ElectricalSeries" and rate and 150 <= rate <= 6000 and len(g["data"]) > 10 * rate:
                found.append((0 if re.search("lfp|local", name.lower()) else 1, name))
    for top in ("processing", "acquisition"):
        if top in h:
            h[top].visititems(lambda n, g, top=top: look(f"{top}/{n}", g))
    return h[min(found)[1]] if found else None


def _rate(g):
    if "starting_time" in g and "rate" in g["starting_time"].attrs:
        return float(g["starting_time"].attrs["rate"])
    if "timestamps" in g and len(g["timestamps"]) > 100:
        d = np.diff(g["timestamps"][:2000])
        return float(1 / np.median(d)) if np.median(d) > 0 else None
    return None


def read(g, electrodes, notes):
    """Up to 16 channels spread over the probe, at 1,000 samples a second or less. Read in pieces, so big files fit."""
    d, fs = g["data"], _rate(g)
    n, nc = d.shape[0], d.shape[1] if d.ndim == 2 else 1
    row = g["electrodes"][()].astype(int) if "electrodes" in g and len(g["electrodes"]) == nc else np.arange(nc)
    y = None
    if electrodes is not None:
        for k in ("probe_vertical_position", "rel_y", "y"):
            if k in electrodes and electrodes[k].dtype.kind in "iuf" and row.max() < len(electrodes[k]):
                v = electrodes[k][()].astype(float)[row]
                if np.isfinite(v).all() and (nc == 1 or np.ptp(v) > 0):
                    y = v
                    break
    q = max(1, int(fs // TOP))
    most = int(np.clip(MOST // (n // q), 1, 16))
    order = np.argsort(y, kind="stable") if y is not None else np.arange(nc)
    use = np.sort(order[np.unique(np.linspace(0, nc - 1, min(most, nc)).round().astype(int))])
    keep = min(n, MOST * q)
    if keep < n:
        notes.append(f"Only the first {keep / fs / 60:.0f} minutes of the LFP were read, because the rest doesn't fit in memory.")
    if len(use) < nc:
        notes.append(f"The LFP has {nc} channels. {len(use)} of them, spread along the probe, are used here.")
    taps = 20 * q + 1
    m = np.arange(taps) - taps // 2
    low = np.sinc(0.8 * m / q) * np.hamming(taps)
    low /= low.sum()
    out, half = [], taps // 2 if q > 1 else 0
    # Whole compressed blocks at a time, each unpacked once, and only those that hold a channel in use. Files with blocks of a million
    # samples took minutes otherwise, because every small read unpacked a whole block again
    rows, cols = d.chunks if d.ndim == 2 and d.chunks else (d.chunks[0] if d.chunks else 1, nc)
    piece = max(int(4e6 // nc), 4 * taps)
    piece = min(max(1, piece // rows) * rows, max(piece, int(2e8 // nc)))
    parts = [use[use // cols == c] for c in np.unique(use // cols)]
    tail, at = None, 0                                        # the samples the filter still needs, and where they start
    for a in range(0, keep, piece):
        b = min(a + piece, keep)
        x = d[a:b][:, None] if d.ndim == 1 else np.concatenate([d[a:b, c[0]:c[-1] + 1][:, c - c[0]] for c in parts], 1)
        x = np.nan_to_num(np.asarray(x, np.float32).T)
        if q > 1:
            x = np.pad(x, ((0, 0), (half, 0)), mode="edge") if tail is None else np.concatenate([tail, x], 1)
            at = -half if tail is None else at
            if b == keep:
                x = np.pad(x, ((0, 0), (0, half)), mode="edge")
            first = -(at + half) % q                          # the first sample out that lands on the new, slower clock
            tail, at, y_ = x[:, -2 * half:].copy(), at + x.shape[1] - 2 * half, x
            x = np.stack([np.convolve(v, low, "valid") for v in y_])[:, first::q]
        out.append(x.astype(np.float32))
    x = np.concatenate(out, 1)
    scale = float(d.attrs.get("conversion", 1.0)) * 1e6
    if not 0.5 < np.median(x.std(1)) * scale < 20000:         # the file's unit makes no sense for an LFP, so leave the numbers alone
        notes.append("The LFP's unit in this file doesn't fit a real recording, so its size is shown as stored.")
        scale = 1.0
    start = float(g["starting_time"][()]) if "starting_time" in g else float(g["timestamps"][0])
    return dict(x=x * np.float32(scale), fs=fs / q, start=start, row=row[use], depth=y[use] if y is not None else None, names=[f"Channel {int(r) + 1}" for r in row[use]])


def places(rec):
    """For each neuron: the LFP channel nearest to it, how far that is (or None), the nearest one clear of its own spikes."""
    f, out = rec["lfp"], []
    for u in rec["units"]:
        if f["depth"] is not None and u["depth"] is not None:
            d = np.abs(f["depth"] - u["depth"])
        elif u.get("row") is not None:
            d = np.where(f["row"] == u["row"], 0.0, np.inf)
        else:
            out.append(dict(near=0, um=None, clear=0))
            continue
        far = np.where(d > NEAR, d, np.inf)
        out.append(dict(near=int(d.argmin()), um=float(d.min()) if np.isfinite(d.min()) else None, clear=int(far.argmin()) if np.isfinite(far.min()) else int(d.argmax())))
    return out


# -------------------------------------------------------------- spikes and waves
def speeds(fs, seconds, n=26):
    return np.geomspace(max(2.0, 12.0 / seconds), min(100.0, .4 * fs), n)


PIECE = 1 << 17


def looks(x, fs, f, waves, kept=None):
    """The wave at one frequency: how strong, and where in its cycle, at every moment (complex Morlet wavelet).

    Long recordings are done in overlapping pieces, which gives the same numbers much sooner. kept: a dict that keeps the pieces'
    spectra from one frequency to the next. Everything below 2 Hz would need longer pieces, and speeds() never asks for it there."""
    n, reach = len(x), int(np.ceil(6 * fs * waves / (2 * np.pi * f)))          # the wavelet has faded to a hundred-millionth by here
    bell = lambda size: np.exp(-0.5 * ((np.fft.fftfreq(size, 1 / fs) - f) / (f / waves)) ** 2) * 2
    if n < 2 * PIECE or 4 * reach > PIECE:
        size = 1 << int(np.ceil(np.log2(n + 8 * fs * waves / f)))
        return np.fft.ifft(np.fft.fft(x - x.mean(), size) * bell(size))[:n]
    kept = {} if kept is None else kept
    if "pad" not in kept or kept["pad"] < reach:
        pad = reach
        step = PIECE - 2 * pad
        y = np.pad(x - x.mean(), (pad, pad + step))
        kept.update(pad=pad, parts=[np.fft.fft(y[a:a + PIECE]) for a in range(0, n, step)])
    pad, g, out = kept["pad"], bell(PIECE), np.empty(n, complex)
    step = PIECE - 2 * pad
    for a, q in zip(range(0, n, step), kept["parts"]):
        out[a:a + step] = np.fft.ifft(q * g)[pad:pad + min(step, n - a)]
    return out


def _slid(z, i, slide, train):
    """The sum of z at every spike, with all spikes moved along by each slide. By looking them up, or with one big transform if there are many."""
    n = len(z)
    if len(i) * len(slide) < 6 * n * np.log2(n):
        out = np.empty(len(slide), complex)
        for k, s in enumerate(slide):
            cut = np.searchsorted(i, n - s)                   # i is in order, so these wrap round to the start
            out[k] = z[i[:cut] + s].sum() + z[i[cut:] + s - n].sum()
        return out
    return np.fft.ifft(np.fft.fft(z) * train)[slide]


def follow(spikes, x, fs, seed=0, reps=500, waves=6.0, window=0.25, blocks=20):
    """How a neuron's spikes line up with an LFP channel. spikes: seconds on the LFP's own clock.

    ppc: pairwise phase consistency (Vinck et al., 2010): how alike the phases of two spikes are, on average. Unlike the
    older phase-locking value, it doesn't get bigger just because there are few spikes. 0 is no link, 1 is every spike at
    the same phase. sta: the average wave around a spike.
    """
    n = x.size
    i = np.round(spikes * fs).astype(int)
    i = i[(i >= 0) & (i < n)]
    m = len(i)
    if m < 50:
        return dict(few=True, spikes=m)
    f = speeds(fs, n / fs)
    rng = np.random.default_rng(seed)
    apart = int(min(2 * fs, n / 8))
    slide = rng.integers(apart, n - apart, reps)
    n -= n % 1000                                               # a length that divides well is much faster. Sliding wraps round, so it has to be exact
    x, i = x[:n], i[i < n]
    m, slide = len(i), slide % n
    train = np.conj(np.fft.fft(np.bincount(i, minlength=n).astype(float)))
    block = np.minimum(i * blocks // n, blocks - 1)
    per = np.bincount(block, minlength=blocks)
    ppc, null, phase, lo, hi, turn = np.empty(len(f)), np.empty((reps, len(f))), np.empty(len(f)), np.empty(len(f)), np.empty(len(f)), np.empty(len(f))
    bins = np.empty((len(f), 18), int)
    pair = lambda s, k: (np.abs(s) ** 2 - k) / np.maximum(k * (k - 1), 1)
    kept, i = {}, np.sort(i)
    block = np.minimum(i * blocks // n, blocks - 1)
    for k, q in enumerate(f):
        z = looks(x, fs, q, waves, kept)
        z = z / np.maximum(np.abs(z), 1e-12)
        at = z[i]
        ppc[k], phase[k] = pair(at.sum(), m), np.angle(at.sum())
        null[:, k] = pair(_slid(z, i, slide, train), m)
        # Leave out one twentieth of the recording at a time, to see how much the answer moves
        part = np.bincount(block, at.real, blocks) + 1j * np.bincount(block, at.imag, blocks)
        left = pair(at.sum() - part, m - per)
        se = np.sqrt((blocks - 1) / blocks * ((left - left.mean()) ** 2).sum())
        lo[k], hi[k] = ppc[k] - 2.09 * se, ppc[k] + 2.09 * se
        again = part[rng.integers(0, blocks, (400, blocks))].sum(1)
        turn[k] = min(np.pi, 1.15 * np.percentile(np.abs(np.angle(again * np.exp(-1j * phase[k]))), 95))      # twenty pieces alone give limits a little too tight
        bins[k] = np.histogram(np.angle(at), 18, (-np.pi, np.pi))[0]
    # The real spikes count as one of the slides when the usual size is worked out. Leaving them out gave 7% false alarms, not 5%
    every = np.vstack([null, ppc])
    mid, sd = every.mean(0), np.maximum(every.std(0), 1e-12)
    top = ((null - mid) / sd).max(1)                                          # one bar for every frequency at once
    p = (1 + (top[:, None] >= (ppc - mid) / sd - 1e-9).sum(0)) / (reps + 1)
    # The average wave around a spike, and the same for slid spikes
    w = int(round(window * fs))
    c = np.fft.ifft(np.fft.fft(x - x.mean()) * train).real / m
    lag = np.arange(-w, w + 1)
    sta, by_chance = c[lag % n], c[(slide[:, None] + lag) % n]
    every = np.vstack([by_chance, sta])
    m0, s0 = every.mean(0), np.maximum(every.std(0), 1e-12)
    far = np.abs((by_chance - m0) / s0).max(1)
    cut = float(np.percentile(far, 95))
    return dict(spikes=m, f=f, ppc=ppc, lo=lo, hi=hi, chance=mid + np.percentile(top, 95) * sd, p=p, phase=phase, turn=turn, bins=bins,
                lag=lag / fs, sta=sta, sta_lo=m0 - cut * s0, sta_hi=m0 + cut * s0, sta_p=float((1 + (far >= np.abs((sta - m0) / s0).max() - 1e-9).sum()) / (reps + 1)))


# -------------------------------------------------------------------- sample
SHIFT = 2.6          # radians: where in the made-up rhythm the neurons that follow it like to fire


def make(units, phase, duration, seed=77, fs=1000.0, channels=16):
    """LFP for the simulated probe. The fast neurons follow its 28 Hz rhythm. Nobody follows its 5 Hz one.
    Each neuron's spikes leak into the electrodes beside it, as they do in a real recording."""
    rng = np.random.default_rng(seed)
    n = int(duration * fs)
    depth = np.linspace(40, 1180, channels)
    f = np.fft.rfftfreq(n, 1 / fs)

    def slow(shape):
        s = (rng.standard_normal(shape + (f.size,)) + 1j * rng.standard_normal(shape + (f.size,))) / np.maximum(f, .7) ** .9
        s[..., f < .3] = 0
        x = np.fft.irfft(s, n)
        return x / x.std(-1, keepdims=True)
    shared = slow((3,))
    place = np.exp(-0.5 * ((depth[:, None] - np.array([200, 600, 1000])) / 260) ** 2)
    x = 45 * place @ shared + 18 * slow((channels,))
    k = np.fft.irfft((rng.standard_normal(f.size) + 1j * rng.standard_normal(f.size)) * np.exp(-((f - 5) / .7) ** 2), n)
    x += 30 * np.outer(np.exp(-0.5 * ((depth - 700) / 350) ** 2), k / k.std())
    beat = np.interp(np.arange(n) / fs, np.arange(len(phase)) * 1e-3, phase)
    x += 16 * np.outer(np.exp(-0.5 * ((depth - 450) / 300) ** 2), np.cos(beat + SHIFT))
    t = np.arange(-4, 9)
    shape = -np.exp(-0.5 * (t / 1.1) ** 2) + .35 * np.exp(-0.5 * ((t - 3) / 1.8) ** 2)
    for u in units:
        i = np.round(u["spikes"] * fs).astype(int)
        hit = np.convolve(np.bincount(i[(i > 5) & (i < n - 10)], minlength=n).astype(float), shape)[4:n + 4]
        near = np.exp(-np.abs(depth - u["depth"]) / 28)
        for c in np.flatnonzero(near > .02):
            x[c] += .55 * np.ptp(u["wave"]) * near[c] * hit
    return dict(x=x.astype(np.float32), fs=fs, start=0.0, row=np.arange(channels), depth=depth, names=[f"Channel {c + 1}" for c in range(channels)])
