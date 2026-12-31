"""How often is each check wrong across the range of each setting people can change?

    python3 python/measure/settings.py [how many made-up recordings] [which settings]

Only one setting is changed at a time. A value counts as tested on the page when false alarms stay at 8% or less,
or an interval holds the truth at least 92% of the time, in every kind of noise tried here.
"""
import os
import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

for _k in ("OMP_NUM_THREADS", "OPENBLAS_NUM_THREADS", "MKL_NUM_THREADS", "VECLIB_MAXIMUM_THREADS"):
    os.environ[_k] = "1"
import numpy as np  # noqa: E402

sys.path[:0] = [str(Path(__file__).resolve().parents[1]), str(Path(__file__).resolve().parent)]
from neurobridge import compare, evoked, glm, lfp, neurons, signal, sure  # noqa: E402
from events import PAIRS, UNIT, noise, when  # noqa: E402

T = 300.0


def spikes(rng, rate, kind="even", secs=T):
    """A neuron with nothing to find: steady, with quick ups and downs, or firing in bursts. Never under 2 ms apart."""
    n = int(secs * 1000)
    r = np.full(n, rate / 1000)
    if kind == "quick":
        r = r * np.repeat(np.exp(0.5 * noise("even", rng, (1, n // 500))[0]), 500)[:n]
    s = np.flatnonzero(rng.random(n) < r) / 1000 + rng.random() / 1000
    if kind == "bursts":
        s = np.sort(np.r_[s, s[rng.random(len(s)) < 0.3] + rng.uniform(.003, .006)])
    return s[np.r_[True, np.diff(s) > 0.002]]


def bin_(v, rng, kind):          # the band round a response, moment by moment
    s = spikes(rng, 15, kind)
    a = np.arange(5, 290, 4.0) + rng.uniform(0, 1, 72)
    rec = dict(units=[dict(spikes=s)], trials=dict(t=dict(start_time=a, stop_time=a + 1)))
    q = neurons.response(rec, 0, "t/", v / 1000)
    truth = len(s) / T
    return 1 - np.mean((q["lo"][0] <= truth) & (truth <= q["hi"][0]))


def before(v, rng, kind):
    s = spikes(rng, 12, kind)
    a = np.arange(5, 290, 4.0) + rng.uniform(0, .5, 72)
    q = sure.change_with_trials(s, dict(start=a, stop=a + 1, cond=np.zeros(72, int)), before=v)
    return q["lo"] > 0 or q["hi"] < 0


def smooth(v, rng, kind):
    s = spikes(rng, 10, kind)
    q = sure.rate_curve(s, T, v)
    return 1 - np.mean((q["lo"] <= len(s) / T) & (len(s) / T <= q["hi"]))


def piece(v, rng, kind):
    q = sure.drift(spikes(rng, 10, kind), T, rng, 300, v)
    return q is not None and q["p"] < 0.05


def least(v, rng, kind, **k):
    q = sure.rhythm(spikes(rng, 15, kind), T, least=v / 100, **k)
    return q["p"] < 0.05


slowest = lambda v, rng, kind: least(3, rng, kind, slowest=v)
fastest = lambda v, rng, kind: least(3, rng, kind, fastest=v)


def refractory(v, rng, kind):    # is the share of short gaps, with its interval, on the wrong side of the truth?
    s = np.sort(np.concatenate([rng.uniform(0, 3000, rng.poisson(3000 * 12))]))
    true = 1 - np.exp(-12 * v / 1000)
    cut = s[s < T]
    q = sure.share(int((np.diff(cut) < v / 1000).sum()), len(cut) - 1)
    return not q["lo"] <= true <= q["hi"]


def psd(v, rng, kind, least=0.05):
    x = noise(kind, rng, (4, 125 * 240))
    q = sure.spectrum(x, 125.0, [("a", 8, 13)], v, least=least)
    return np.mean(q["peaks"][0]["p"] < 0.05)


psd_least = lambda v, rng, kind: psd(4.0, rng, kind, v / 100)


def look(v, rng, kind):
    x = noise(kind, rng, (3, 125 * 300))
    f, s = signal.spectrogram(x, 125.0, np.arange(1, 299, 1.0), v)
    return np.mean(sure.comes_and_goes(s, f, [("a", 4, 8), ("b", 8, 13), ("c", 13, 30)])["p"] < 0.05)


def _eeg(rng, kind, n=len(UNIT)):
    return noise(kind, rng, (n, 200 * 100)) + 0.7 * noise(kind, rng, (1, 200 * 100)), when(rng, 200, 2, False)


def form(v, rng, kind):
    x, ev = _eeg(rng, kind)
    e, t, _ = evoked.cut(x, 100, ev["start"][ev["cond"] == 0], (-.2, .8))
    return evoked.differs_from_zero(evoked.level(e.astype(float), t, (-.2, 0))[..., t > 0], PAIRS, 300, form=v)["p"] < 0.05


def power(v, rng, kind, form=0.01):
    x, ev = _eeg(rng, kind, 1)
    return evoked.differs_from_any_moment(evoked.power(x[0], 100, evoked.speeds(100, (-.5, 1)), v), ev["start"][ev["cond"] == 0], (-.5, 1), (-.5, 0), 200, form=form)[0]["p"] < 0.05


power_form = lambda v, rng, kind: power(1.0, rng, kind, v)


def versus(v, rng, kind):
    x, ev = _eeg(rng, kind)
    e, t, ok = evoked.cut(x, 100, ev["start"], (-.2, .8))
    return compare.maps(evoked.level(e.astype(float), t, (-.2, 0))[..., t > 0], ev["cond"][ok] == 1, PAIRS, 300, form=v)["p_all"] < 0.05


def versus_smooth(v, rng, kind):
    s, ev = spikes(rng, 12, kind), when(rng, T, 2, False, (2, 4))
    x, _ = compare.responses(s, ev["start"], ev["stop"], None, smooth=v / 1000)
    return compare.maps(x, ev["cond"] == 1, np.zeros((0, 2), int), 300)["p_all"] < 0.05


def drift(v, rng, kind):
    ev = when(rng, 480, 2, kind == "drift", (6, 12))
    r = glm.regions(1000 + 10 * noise(kind, rng, (30, 240)), 2.0, ev, drift=v)
    return np.mean([(r["q"] < 0.05).any()])


def waves(v, rng, kind):
    x = noise("slow", rng, (1, 200 * 200))[0]
    return lfp.follow(spikes(rng, 12, kind, 200.0), x, 200.0, int(rng.integers(1e6)), 200, waves=v)["p"].min() < 0.05


def window(v, rng, kind):
    x = noise("slow", rng, (1, 200 * 200))[0]
    return lfp.follow(spikes(rng, 12, kind, 200.0), x, 200.0, int(rng.integers(1e6)), 200, window=v / 1000)["sta_p"] < 0.05


SPIKE, NOISE = ("even", "quick", "bursts"), ("even", "slow", "slower", "drift")
CHECKS = dict(bin=(bin_, (2, 5, 10, 20, 50, 100, 200), ("even", "quick")), before=(before, (.1, .2, .5, 1, 2), SPIKE), smooth=(smooth, (.25, .5, 1, 2, 5, 10, 20), ("even",)),
              piece=(piece, (2, 5, 10, 20, 30), SPIKE), least=(least, (0, 1, 2, 3, 5, 10), SPIKE), slowest=(slowest, (3, 4, 6, 10, 20), SPIKE), fastest=(fastest, (30, 50, 70, 100, 150), SPIKE),
              refractory=(refractory, (.5, 1, 1.5, 2, 3, 5), ("even",)), psd_s=(psd, (1, 2, 4, 6, 8), ("even", "slow", "slower")), psd_least=(psd_least, (0, 2, 5, 10, 20), ("even", "slow", "slower")),
              look=(look, (.5, 1, 2, 4, 6), ("even", "slow", "slower")), form=(form, (.0005, .001, .01, .05, .1), NOISE), times=(power, (.3, .5, 1, 2, 3), NOISE), power_form=(power_form, (.0005, .001, .01, .05, .1), NOISE),
              versus=(versus, (.001, .01, .05, .1), ("even", "slow", "drift")), versus_smooth=(versus_smooth, (10, 20, 40, 100, 200), SPIKE), waves=(waves, (2, 3, 4, 6, 8, 10), SPIKE), window=(window, (50, 100, 250, 500, 1000), SPIKE), drift=(drift, (40, 60, 100, 128, 200, 300), NOISE))


def run(job):
    name, v, kind, n, seed = job
    rng, fn = np.random.default_rng(seed), CHECKS[name][0]
    return float(np.mean([fn(v, rng, kind) for _ in range(n)]))


if __name__ == "__main__":
    n, parts = int(sys.argv[1]) if len(sys.argv) > 1 else 200, 5
    names = sys.argv[2:] or list(CHECKS)
    jobs = [(k, v, kind, n // parts, 900 + p) for k in names for v in CHECKS[k][1] for kind in CHECKS[k][2] for p in range(parts)]
    with ProcessPoolExecutor(max(1, (os.cpu_count() or 4) - 2)) as pool:
        got = dict(zip(jobs, pool.map(run, jobs, chunksize=1)))
    for k in names:
        print(k, "(wrong, in % of tries. Columns: " + ", ".join(CHECKS[k][2]) + ")")
        for v in CHECKS[k][1]:
            print(f"   {v:<7g}" + "  ".join(f"{100 * np.mean([got[k, v, kind, n // parts, 900 + p] for p in range(parts)]):5.1f}" for kind in CHECKS[k][2]))
