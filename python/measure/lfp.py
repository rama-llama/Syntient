"""How often do spikes seem to follow a brain wave when they don't, and is the measure fair to quiet neurons?

    python3 python/measure/lfp.py [how many made-up recordings]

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
from neurobridge import lfp  # noqa: E402
from events import noise, share  # noqa: E402
from settings import spikes  # noqa: E402

FS, T = 250.0, 160.0


def wave(kind, rng):
    n = int(FS * T)
    if kind == "rhythmic":          # noise with strong rhythms of its own at 8 and 40 Hz
        f = np.fft.rfftfreq(n, 1 / FS)
        r = [np.fft.irfft((rng.standard_normal(f.size) + 1j * rng.standard_normal(f.size)) * np.exp(-((f - q) / 1.0) ** 2), n) for q in (8, 40)]
        return noise("slow", rng, (1, n))[0] + sum(v / v.std() for v in r)
    return noise(kind, rng, (1, n))[0]


def beating(rng, hz, rate=15):          # a neuron with a steady rhythm of its own, unrelated to the wave
    t = np.arange(int(T * 1000)) / 1000
    s = np.flatnonzero(rng.random(t.size) < rate / 1000 * (1 + .8 * np.cos(2 * np.pi * np.cumsum(hz + .8 * np.repeat(rng.standard_normal(t.size // 500), 500)) / 1000))) / 1000
    return s[np.r_[True, np.diff(s) > .002]]


def one(job):
    what, kind, neuron, seed = job
    rng = np.random.default_rng(seed)
    x = wave(kind, rng)
    if what == "nothing":
        s = beating(rng, 8.0) if neuron == "beating" else spikes(rng, {"quiet": 1.0}.get(neuron, 12), {"quiet": "even"}.get(neuron, neuron), T)
        q = lfp.follow(s, x, FS, seed, 300)
        return q["p"].min() < .05, q["sta_p"] < .05, np.mean(q["ppc"])
    # A neuron that really follows a 25 Hz wave, weakly. rate: spikes a second
    n = len(x)
    f = np.fft.rfftfreq(n, 1 / FS)
    z = np.fft.irfft((rng.standard_normal(f.size) + 1j * rng.standard_normal(f.size)) * np.exp(-((f - 25) / 2) ** 2), n)
    z /= z.std()
    a = np.fft.fft(z)
    a[np.fft.fftfreq(n) < 0] = 0
    ph = np.angle(np.fft.ifft(a))
    s = np.flatnonzero(rng.random(n) < neuron / FS * (1 + .5 * np.cos(ph - 1.0))) / FS
    q = lfp.follow(s, 1.0 * x + 1.0 * z, FS, seed, 300)
    k = np.abs(q["f"] - 25).argmin()
    phase = np.abs(np.angle(np.exp(1j * (q["phase"][k] - 1.0))))
    plv = np.sqrt(max(q["ppc"][k] * (q["spikes"] - 1) + 1, 0) / q["spikes"])
    return q["p"][k] < .05, phase < q["turn"][k], q["ppc"][k], plv, q["lo"][k], q["hi"][k]


if __name__ == "__main__":
    n = int(sys.argv[1]) if len(sys.argv) > 1 else 200
    null = [("nothing", k, s) for k in ("even", "slow", "drift", "rhythmic") for s in ("even", "bursts", "beating")] + [("nothing", "slow", "quiet")]
    real = [("real", "slow", r) for r in (0.5, 2, 8, 30)]
    with ProcessPoolExecutor(max(1, (os.cpu_count() or 4) - 2)) as pool:
        done = list(pool.map(one, [(*c, 100 + i) for c in null + real for i in range(n)], chunksize=5))
    for i, (_, kind, neuron) in enumerate(null):
        r = done[i * n:(i + 1) * n]
        print(f"nothing there, wave {kind:9s} neuron {neuron:8s} follows a rhythm {share(sum(q[0] for q in r), n)}  wave around spikes {share(sum(q[1] for q in r), n)}  average measure {np.mean([q[2] for q in r]):+.5f}")
    truth = np.mean([q[2] for q in done[(len(null) + 3) * n:]])
    for i, (_, _, rate) in enumerate(real):
        r = done[(len(null) + i) * n:(len(null) + i + 1) * n]
        print(f"follows 25 Hz, {rate:4g} spikes/s ({rate * T:.0f} spikes): found {100 * np.mean([q[0] for q in r]):.0f}%, phase inside its interval {100 * np.mean([q[1] for q in r]):.0f}%, measure {np.mean([q[2] for q in r]):.4f} (the older one, PLV: {np.mean([q[3] for q in r]):.3f}), interval holds {100 * np.mean([q[4] <= truth <= q[5] for q in r]):.0f}%")
