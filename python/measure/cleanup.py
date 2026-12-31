"""Does cleanup find the problems, leave the brain alone, and stay quiet when nothing is wrong?

    python3 python/measure/cleanup.py [how many made-up recordings]

Every recording is made up (neurobridge/messy.py), so the brain signal underneath is known exactly.
"""
import os
import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

for _k in ("OMP_NUM_THREADS", "OPENBLAS_NUM_THREADS", "MKL_NUM_THREADS", "VECLIB_MAXIMUM_THREADS"):
    os.environ[_k] = "1"
import numpy as np  # noqa: E402

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from neurobridge import clean, messy  # noqa: E402
from neurobridge.signal import welch  # noqa: E402

KINDS = ("blink", "eyes", "muscle", "heart")
ALL = ("blink", "eyes", "muscle", "heart", "line", "bad")


def one(job):
    seed, parts, seconds = job
    m = messy.make(seed, seconds, parts=parts)
    x, fs, names, unit = m["x"], m["fs"], m["names"], m["unit"]
    line = clean.line_noise(x, fs)
    y = clean.remove_line(x, fs, line["hz"]) if line else x
    looks = clean.check_electrodes(y, fs, unit)
    bad = [i for i, q in enumerate(looks) if q["why"]]
    y = clean.repair(y, unit, bad)
    unmix, mix, again = clean.split(y, fs)
    found, _, _ = clean.judge(unmix, mix, y, fs, unit)
    drop = [k for k, q in enumerate(found) if q["kind"] and again[k] > clean.SURE]
    z = clean.without(y, unmix, mix, drop)
    mid = lambda v: v - v.mean(1, keepdims=True)
    ok = np.array([n not in messy.BAD for n in names]) if "bad" in parts else np.ones(len(names), bool)
    err = lambda q: float(np.sqrt(((mid(q)[ok] - mid(m["brain"])[ok]) ** 2).mean()))
    s = unmix @ (y - y.mean(1, keepdims=True))
    left, false = {}, 0
    for k in KINDS:
        if k in parts:      # how much of the planted problem is still there at the electrode where it was strongest
            a = m["parts"][k]
            i = int(np.where(ok, a.std(1), 0).argmax())
            left[k] = abs(float((mid(z)[i] - mid(m["brain"])[i]) @ mid(a)[i] / (mid(a)[i] @ mid(a)[i])))
    # A problem that changes shape, such as a blink, can rightly become two parts. So each has up to two courses in time
    planted = [v for k in KINDS if k in parts for v in np.linalg.svd(m["parts"][k][:, ::5], full_matrices=False)[2][:2 if k == "blink" else 1]]
    for k in drop:      # a suggested part that has little to do with anything planted
        false += all(abs(np.corrcoef(s[k][::5], a)[0, 1]) < .3 for a in planted) if planted else 1
    # Is the brain still there? Alpha at the back, beta over the hand area, and the response to sounds
    f, b = welch(m["brain"], fs, 2.0)
    _, c = welch(z, fs, 2.0)
    band = lambda p, e, lo, hi: p[names.index(e), (f >= lo) & (f < hi)].sum()
    keep = [band(c, "O2", 8, 13) / band(b, "O2", 8, 13), band(c, "C3", 16, 25) / band(b, "C3", 16, 25), band(c, "Fz", 4, 8) / band(b, "Fz", 4, 8)]
    truth = {names.index(k) for k in messy.BAD} if "bad" in parts else set()
    gone = (np.sqrt(((mid(clean.repair(m["brain"].astype(np.float32), unit, sorted(truth))) - mid(m["brain"]))[sorted(truth)] ** 2).mean()) / m["brain"][sorted(truth)].std()) if truth else 0
    return dict(before=err(x), after=err(z), size=float(m["brain"][ok].std()), left=left, false=false, line=bool(line), missed=len(truth - set(bad)), wrong=len(set(bad) - truth), keep=keep, shaky=sum(bool(q['kind']) and again[k] <= clean.SURE for k, q in enumerate(found)), rebuilt=float(gone), drop=len(drop))


if __name__ == "__main__":
    n = int(sys.argv[1]) if len(sys.argv) > 1 else 40
    sets = [("everything", ALL, 300), ("everything, 2 minutes", ALL, 120), ("nothing wrong", (), 300), ("only blinks", ("blink",), 300), ("only a heartbeat", ("heart",), 300)]
    with ProcessPoolExecutor(max(1, (os.cpu_count() or 4) - 2)) as pool:
        jobs = [(5000 + i, parts, sec) for _, parts, sec in sets for i in range(n)]
        done = list(pool.map(one, jobs))
    for i, (name, parts, _) in enumerate(sets):
        r = done[i * n:(i + 1) * n]
        mean = lambda k: np.mean([q[k] for q in r])
        print(f"\n{name}: error {mean('before'):.1f} µV before, {mean('after'):.1f} after (the brain signal itself is {mean('size'):.1f}). Parts not suggested because they didn't come back: {mean('shaky'):.2f} per recording")
        print(f"   line noise found in {100 * mean('line'):.0f}%, bad electrodes missed {mean('missed'):.2f} and good ones called bad {mean('wrong'):.2f} per recording, parts wrongly suggested {mean('false'):.2f} per recording ({100 * np.mean([q['false'] > 0 for q in r]):.0f}% of recordings)")
        for k in r[0]["left"]:
            v = [q["left"][k] for q in r]
            print(f"   {k}: {100 * np.median(v):.0f}% left (removed by at least 80% in {100 * np.mean(np.array(v) < .2):.0f}% of recordings)")
        a, b, t = np.median([q["keep"] for q in r], 0)
        lo = np.percentile([q["keep"] for q in r], 5, axis=0)
        print(f"   brain rhythms kept: alpha {100 * a:.0f}%, beta {100 * b:.0f}%, theta {100 * t:.0f}% (worst 1 in 20: {100 * lo[0]:.0f}, {100 * lo[1]:.0f}, {100 * lo[2]:.0f}%)" + (f". Rebuilt electrodes are off by {100 * mean('rebuilt'):.0f}% of their signal" if r[0]["rebuilt"] else ""))
