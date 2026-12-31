"""A made-up EEG recording with every common problem in it, and the clean brain signal it was made from.

Because the clean signal is known, cleanup can be checked: how much of each problem goes, and how much brain stays.
No two are alike: how strongly each electrode picks up a blink, where the muscle is, and which way the heart points all
vary, and blinks change a little from one to the next. Otherwise cleanup would only be tested on patterns it already expects.
"""
import numpy as np
from . import layout, sample

FS, SECONDS = 250.0, 300
BAD = dict(T7="loose", P4="noisy")


def make(seed=11, seconds=SECONDS, fs=FS, line=60.0, parts=("blink", "eyes", "muscle", "heart", "line", "bad")):
    """parts: which problems to add. Returns the recording, the brain signal alone, and each problem by itself."""
    rng = np.random.default_rng(seed)
    names = list(sample.CHANNELS)
    unit = np.array([layout.electrode(c)[1] for c in names])
    n, nc = int(seconds * fs), len(names)
    t = np.arange(n) / fs
    spread = lambda name, width: np.exp(-(np.linalg.norm(unit - layout.electrode(name)[1], axis=1) / width) ** 2)
    f = np.fft.rfftfreq(n, 1 / fs)

    def rhythm(hz, width):
        x = np.fft.irfft((rng.standard_normal(f.size) + 1j * rng.standard_normal(f.size)) * np.exp(-((f - hz) / width) ** 2), n)
        return x / x.std() * np.exp(0.5 * np.interp(t, np.arange(0, seconds + 5, 4.0), rng.standard_normal(int(seconds / 4) + 2)))

    # Brain: a dozen patches with 1/f activity, and three rhythms
    brain = 1.2 * sample.pink(rng, (nc, n), fs)
    for k in rng.choice(nc, 12, replace=False):
        brain += rng.uniform(3, 6) * np.outer(spread(names[k], rng.uniform(.45, .8)), sample.pink(rng, (n,), fs))
    for name, hz, width, amp in (("O1", 10.0, .9, 11), ("O2", 10.2, .9, 12), ("C3", 20.0, 2.5, 5), ("C4", 20.5, 2.5, 5), ("Fz", 6.0, .8, 6)):
        brain += amp * np.outer(spread(name, .5), rhythm(hz, width))
    what = sample.happenings(seconds, seed)
    for kind, bumps in sample.PLANTED.items():
        for peak, width, name, size in bumps:
            brain += size * np.outer(spread(name, .45), sum(np.exp(-0.5 * ((t - a - peak) / width) ** 2) for a in what["start_time"][what["trial_type"] == kind]))

    out = {}
    uneven = lambda m, by=.3: m * np.exp(by * rng.standard_normal(nc))                # electrodes and heads differ
    lean = rng.normal(0, .12, 3)
    front = np.clip(unit[:, 1] + lean[0] * unit[:, 0], 0, 1.2) ** rng.uniform(2.5, 5) * np.clip(1 - unit[:, 2], 0, 1)
    if "blink" in parts:
        s, more = np.zeros(n), np.zeros(n)
        for a in np.cumsum(rng.uniform(2, 7, int(seconds / 2))):
            if a < seconds:
                one = np.exp(-0.5 * ((t - a) / rng.uniform(.05, .09)) ** 2)
                s += rng.uniform(.6, 1.4) * one
                more += rng.normal(0, .15) * one
        size = rng.uniform(70, 160)
        out["blink"] = size * (np.outer(uneven(front, .2), s) + np.outer(uneven(front) * (1 + unit[:, 0]), more))
    if "eyes" in parts:       # the eyes jump left or right, stay, and come back
        s, at = np.zeros(n), np.cumsum(rng.uniform(.6, 4, int(seconds / .6)))
        for a, b in zip(at[::2], at[1::2]):
            s += rng.choice([-1, 1]) * rng.uniform(.5, 1) * ((t > a) & (t < b))
        k = np.exp(-0.5 * (np.arange(-20, 21) / 5) ** 2)
        out["eyes"] = rng.uniform(30, 60) * np.outer(uneven((unit[:, 0] + lean[1]) * np.clip(unit[:, 1] + rng.uniform(0, .5), 0, 1.5) * np.clip(1 - unit[:, 2], 0, 1)), np.convolve(s, k / k.sum(), "same"))
    if "muscle" in parts:     # bursts of fast activity over a temple or the neck
        w = np.fft.irfft((rng.standard_normal(f.size) + 1j * rng.standard_normal(f.size)) * (f > 18) * np.exp(-((f - 60) / 45) ** 2), n)
        on = np.convolve((np.interp(t, np.arange(0, seconds + 3, 1.5), rng.random(int(seconds / 1.5) + 2)) > .6).astype(float), np.ones(40) / 40, "same")
        out["muscle"] = rng.uniform(9, 20) * np.outer(uneven(spread(rng.choice(["F8", "F7", "T8", "P8", "P7", "FC6"]), rng.uniform(.3, .55))), w / w.std() * on)
    if "heart" in parts:
        s, a = np.zeros(n), .5
        while a < seconds:
            s += np.exp(-0.5 * ((t - a) / .012) ** 2) - .25 * np.exp(-0.5 * ((t - a - .03) / .015) ** 2) + .15 * np.exp(-0.5 * ((t - a - .25) / .04) ** 2)
            a += rng.normal(.85, .03)
        way = np.array([-.7, -.2, -.3]) + rng.normal(0, .25, 3)
        out["heart"] = rng.uniform(10, 25) * np.outer(uneven(unit @ way, .2), s)
    if "line" in parts:
        out["line"] = np.outer(rng.uniform(3, 9, nc), np.sin(2 * np.pi * line * t + .4) * (1 + .15 * np.sin(2 * np.pi * t / 47)))
    x = brain + sum(out.values()) if out else brain.copy()
    if "bad" in parts:
        loose, noisy = names.index("T7"), names.index("P4")
        was = x[[loose, noisy]].copy()
        x[loose] = 6 * sample.pink(rng, (n,), fs) + 4 * rng.standard_normal(n)                     # it only picks up its own noise
        x[noisy] += 45 * rng.standard_normal(n) * (.4 + (np.sin(2 * np.pi * t / 31) > 0))
        out["bad"] = np.zeros_like(x)
        out["bad"][[loose, noisy]] = x[[loose, noisy]] - was
    return dict(x=x.astype(np.float32), brain=brain, parts=out, fs=fs, names=names, unit=unit, events=what)
