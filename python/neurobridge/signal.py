"""Filtering and spectra. Checked against SciPy in python/tests."""
import numpy as np


def zscore(x, axis=-1):
    x = x - x.mean(axis=axis, keepdims=True)
    s = x.std(axis=axis, keepdims=True)
    return np.divide(x, s, out=np.zeros_like(x), where=s > 1e-12)


def detrend(x):
    """Remove the mean and straight-line trend along the last axis."""
    n = x.shape[-1]
    t = np.arange(n) - (n - 1) / 2
    x = x - x.mean(-1, keepdims=True)
    return x - (x @ t / (t @ t))[..., None] * t


def dct_band(n, dt, lo, hi):
    """Cosine basis (n x K, orthonormal) for frequencies lo..hi Hz, and K."""
    k = np.arange(1, n)
    f = k / (2 * n * dt)
    k = k[(f >= lo - 1e-12) & (f <= hi + 1e-12)]
    if k.size < 8:
        raise ValueError("That frequency range leaves too little signal. Widen it.")
    b = np.sqrt(2 / n) * np.cos(np.pi * np.outer(np.arange(n) + 0.5, k) / n)
    return b, k.size


def project(x, basis):
    return (x @ basis) @ basis.T


def firwin(numtaps, lo, hi, fs):
    """Band-pass Hamming-window FIR filter with unit gain mid-band."""
    m = np.arange(numtaps) - (numtaps - 1) / 2
    l, h = 2 * lo / fs, 2 * hi / fs
    w = h * np.sinc(h * m) - l * np.sinc(l * m)
    w *= np.hamming(numtaps)
    c = 0.0 if l == 0 else (l + h) / 2
    return w / np.sum(w * np.cos(np.pi * m * c))


def slope(lo):
    """How wide the edges of the band-pass below are, in Hz. It lets half through at lo and hi, and is flat half a slope further in."""
    return max(min(lo, 2.0), 0.5)


def bandpass_fir(x, fs, lo, hi):
    """Zero-phase FIR band-pass along the last axis (odd-reflected edges)."""
    n = x.shape[-1]
    hi = min(hi, 0.45 * fs)
    taps = int(3.3 * fs / slope(lo)) | 1
    taps = min(taps, (n - 1) | 1 if n % 2 == 0 else n - 2)
    h = firwin(taps, lo, hi, fs)
    p = taps // 2
    size = 1 << int(np.ceil(np.log2(n + 4 * p + 1)))
    H = np.fft.rfft(h, size)
    out = np.empty(x.shape, np.float32)
    for i in range(x.shape[0]):   # one channel at a time keeps memory flat
        c = x[i].astype(float)
        c = np.concatenate([2 * c[0] - c[p:0:-1], c, 2 * c[-1] - c[-2:-p - 2:-1]])
        out[i] = np.fft.irfft(np.fft.rfft(c, size) * H, size)[2 * p:2 * p + n]
    return out


def welch(x, fs, seconds=4.0):
    """Power spectral density (Hann, 50% overlap). Same scaling as SciPy."""
    n = min(int(seconds * fs), x.shape[-1])
    w = 0.5 - 0.5 * np.cos(2 * np.pi * np.arange(n) / n)
    acc, count = 0.0, 0
    for s in range(0, x.shape[-1] - n + 1, n - n // 2):
        seg = x[..., s:s + n].astype(float)
        seg = seg - seg.mean(-1, keepdims=True)
        acc = acc + np.abs(np.fft.rfft(seg * w)) ** 2
        count += 1
    p = acc / count / (fs * np.sum(w ** 2))
    p[..., 1:(-1 if n % 2 == 0 else None)] *= 2
    return np.fft.rfftfreq(n, 1 / fs), p


def spectrogram(x, fs, centres, seconds=2.0, fmax=45.0):
    """PSD in a Hann window around each centre time. Returns f, [ch, time, f]."""
    n = int(round(seconds * fs))
    w = 0.5 - 0.5 * np.cos(2 * np.pi * np.arange(n) / n)
    f = np.fft.rfftfreq(n, 1 / fs)
    keep = (f > 0) & (f <= min(fmax, fs / 2))
    pad = np.pad(x, ((0, 0), (n, n)), mode="reflect")
    out = np.empty((x.shape[0], len(centres), keep.sum()), np.float32)
    for j, c in enumerate(centres):
        s = int(np.clip(round(c * fs) - n // 2, -n, x.shape[1])) + n
        seg = pad[:, s:s + n].astype(float)
        seg = seg - seg.mean(1, keepdims=True)
        out[:, j] = 2 * np.abs(np.fft.rfft(seg * w)[:, keep]) ** 2 / (fs * np.sum(w ** 2))
    return f[keep], out


def hrf(dt, length=32.0):
    """Canonical double-gamma haemodynamic response, sampled every dt seconds."""
    from math import gamma
    t = np.arange(0, length, dt)
    g = lambda a: t ** (a - 1) * np.exp(-t) / gamma(a)
    h = g(6) - g(16) / 6
    return h / h.sum()
