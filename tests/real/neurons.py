"""Neurons on real recordings, against the scientists' own labels, independent sums (h5py, SciPy, scikit-learn), and shuffled trials.
OMP_NUM_THREADS=1 python tests/real/neurons.py [part]"""
import sys
import warnings
from pathlib import Path

import h5py
import numpy as np

ROOT = Path(__file__).resolve().parents[2]
T = ROOT / "test_data"
sys.path.insert(0, str(ROOT / "python"))
warnings.filterwarnings("ignore")
from neurobridge import Session, neurons  # noqa: E402

PART = sys.argv[2] if len(sys.argv) > 2 else 0
ALLEN, HIPP, HEAD = T / "allen/sub-719828686_ses-754312389.nwb", T / "hippocampus/sub-e13-1m1_ses-e13-1m1-200220_behavior+ecephys.nwb", T / "head_direction/sub-Mouse32_ses-Mouse32-140820_behavior+ecephys.nwb"
G = "drifting_gratings_presentations/orientation"


def visual():
    """600 gratings in eight directions, 1,886 neurons on six probes."""
    from scipy.stats import kruskal
    s = Session(); s.open([("a.nwb", str(ALLEN))]); r = s.analyze(group=G)["neu"]; t, ev = r["tuning"], r["trials"]; u = s.neu["units"]; area = np.array([q["area"] for q in u])
    h = h5py.File(ALLEN); z = h["intervals/drifting_gratings_presentations"]; ori, a, b = (z[k][()] for k in ("orientation", "start_time", "stop_time")); ok = np.isfinite(ori); end = h["units/spike_times_index"][()]; begin = np.r_[0, end[:-1]]; sp = h["units/spike_times"]; ids = {f"Unit {i}": k for k, i in enumerate(h["units/id"][()])}
    some = np.random.default_rng(0).choice(np.flatnonzero(area == "VISp"), 60, False).tolist() + np.random.default_rng(1).choice(np.flatnonzero(area == "CA1"), 60, False).tolist(); rel, best, kw, corr = [], [], [], []
    levels = np.unique(ori[ok])
    for i in some:
        k = ids[u[i]["name"]]; x = np.sort(sp[begin[k]:end[k]]); rate = (np.searchsorted(x, b[ok]) - np.searchsorted(x, a[ok])) / (b - a)[ok]; m = np.array([rate[ori[ok] == v].mean() for v in levels]); rel.append(np.abs(m - t["mean"][i]).max() / max(m.max(), .1)); best.append(m.argmax() == t["mean"][i].argmax()); kw.append(kruskal(*[rate[ori[ok] == v] for v in levels]).pvalue if rate.std() else 1.); corr.append(t["p"][i])
    kw, corr = np.array(kw), np.array(corr); print("rates against sums straight from the file: largest gap", f"{max(rel):.4f}", "same favourite", np.mean(best)); print("tuned at 0.05, ours against SciPy's Kruskal-Wallis: agree in", f"{np.mean((kw < .05) == (corr < .05)):.0%}")
    for n in ("VISp", "VISl", "LGd", "CA1", "CA3", "DG"): print("  ", n, f"{(np.asarray(t['q'])[area == n] < .05).mean():.0%} of {(area == n).sum()} tuned to direction")
    # Shuffled directions: nobody should be tuned
    rng = np.random.default_rng(3); n = p5 = q5 = 0; key = "drifting_gratings_presentations"; tr = s.neu["trials"][key]; real = tr["orientation"].copy(); keep = [k for k in range(len(u)) if area[k] in ("VISp", "VISl")][:250]; rec = {**s.neu, "units": [u[k] for k in keep]}
    for rep in range(12):
        x = real.copy(); f = np.isfinite(x); x[f] = rng.permutation(x[f]); q = neurons.tuning({**rec, "trials": {key: {**tr, "orientation": x}}}, G); p5 += (np.asarray(q["p"]) < .05).sum(); q5 += (np.asarray(q["q"]) < .05).any(); n += len(keep)
    print(f"shuffled directions: {p5 / n:.1%} of neurons under 0.05, any adjusted hit in {q5} of 12 runs")


def reading():
    """Which direction was shown, read from visual cortex and from the hippocampus, against scikit-learn."""
    from sklearn.discriminant_analysis import LinearDiscriminantAnalysis
    from sklearn.model_selection import cross_val_score
    s = Session(); s.open([("a.nwb", str(ALLEN))]); area = np.array([q["area"] for q in s.neu["units"]]); whole = s.neu["units"]
    for name in ("VISp", "CA1"):
        s.neu["units"] = [q for q, a in zip(whole, area) if a == name][:200]; s.neu["twins"] = []; s._parts.clear(); src = dict(what="rates", win=None, settings=dict(group=G)); r = s.learn_score(src, None, dict(model="lda")); L = s.learn_luck(src, None, dict(model="lda")); q = s.learn_table(src); y = q["y"]
        sk = cross_val_score(LinearDiscriminantAnalysis(solver="lsqr", shrinkage="auto"), q["x"], y, cv=5, scoring="balanced_accuracy").mean(); rng = np.random.default_rng(0); print(f"{name}: right {r['score']:.0%} ({r['lo']:.0%} to {r['hi']:.0%}), chance {r['chance']:.0%}, p {L['p']:.3f}. scikit-learn {sk:.0%}")


def types():
    """Light responses, and narrow or broad spikes, as the authors sorted them."""
    s = Session(); s.open([("h.nwb", str(HIPP))]); i = s.info()["neu"]; h = h5py.File(HIPP)["units"]; print("notes", s.info()["notes"][:4]); names = [str(q.decode() if isinstance(q, bytes) else q) for q in h["unit_name"][()]]; kind = [q.decode() for q in h["putative_cell_type"][()]]; ttp = h["trough_to_peak"][()]; salt = h["opto_p_salt"][()]
    w = i["waves"]; print("groups", [g["id"] for g in i["groups"]], "waves", None if w is None else np.shape(w), i["wave_fs"], i["wave_unit"])
    g = "OptogeneticPulses/"; r = s.analyze(group=g)["neu"]; print("trials", r["trials"]["start"].shape if r.get("trials") else None)
    hit = [];
    for k in range(len(names)):
        q = s.neuron_sure(k, g); c = q.get("change"); hit.append((k, (float(np.min(c["p"])) if c and "p" in c else None), round(float(salt[k]), 4), bool(h["light_responsive"][k])))
    a = np.array([[x[1] if x[1] is not None else np.nan, x[2]] for x in hit], float); ok = np.isfinite(a).all(1); print("a change after the pulse, ours against the authors' test (SALT, both at 0.01): agree", f"{((a[ok, 0] < .01) == (a[ok, 1] < .01)).mean():.0%} of {ok.sum()}", "ours", int((a[ok, 0] < .01).sum()), "theirs", int((a[ok, 1] < .01).sum()))


def ppc(ph):
    n = len(ph); z = np.exp(1j * ph).sum(); return (abs(z) ** 2 - n) / (n * (n - 1))


def waves():
    """Do hippocampal neurons follow theta? Against SciPy's Hilbert transform, straight from the file."""
    from scipy.signal import butter, hilbert, sosfiltfilt
    s = Session(); s.open([("h.nwb", str(HIPP))]); f, i = s.neu["lfp"], s.info()["neu"]["lfp"]; print("LFP", f["x"].shape, f["fs"], f["names"], "depths", f["depth"]); got = []
    x = f["x"][0].astype(float); th = np.angle(hilbert(sosfiltfilt(butter(2, [6.5, 9.5], "bandpass", fs=f["fs"], output="sos"), x)))
    for k in np.argsort([-len(u["spikes"]) for u in s.neu["units"]])[int(PART)::3][:5]:
        q = s.spikes_and_waves(int(k), 0); j = int(np.abs(q["f"] - 8).argmin()); at = np.round((s.neu["units"][k]["spikes"] - f["start"]) * f["fs"]).astype(int); at = at[(at >= 0) & (at < len(x))]; got.append((s.neu["units"][k]["name"], q["spikes"], float(q["ppc"][j]), float(ppc(th[at])), float(q["p"][j]), float(q["f"][np.argmax(q["ppc"])])))
    a = np.array([[g[2], g[3]] for g in got]); print("theta following, ours against Hilbert: r", np.corrcoef(a.T)[0, 1].round(3)); [print("  ", *(round(v, 4) if isinstance(v, float) else v for v in g)) for g in got[:10]]; print("follow something at 0.05:", sum(g[4] < .05 for g in got), "of", len(got))


def slid():
    """How often does a neuron seem to follow a rhythm when its spikes were moved?"""
    s = Session(); s.open([("h.nwb", str(HIPP))]); f = s.neu["lfp"]
    # Spikes slid along 25 minutes of the recording, which breaks any real link
    from neurobridge import lfp
    rng, bad, sta, m, n = np.random.default_rng(0), 0, 0, 0, int(1500 * f["fs"]); y = f["x"][:, n:2 * n].astype(float)
    for k in np.argsort([-len(v["spikes"]) for v in s.neu["units"]])[4 + int(PART)::3][:4]:
        sp = s.neu["units"][k]["spikes"] - f["start"] - 1500; sp = sp[(sp > 0) & (sp < 1500)]
        for rep in range(8):
            q = lfp.follow(np.sort((sp + rng.uniform(30, 1470)) % 1500), y[rng.integers(len(y))], f["fs"], seed=rep)
            if not q.get("few"): bad += bool((q["p"] < .05).any()); sta += q["sta_p"] < .05; m += 1
    print(f"spikes slid along the recording: follows something in {bad} of {m}, a wave around spikes in {sta} of {m}")


if __name__ == "__main__": {f.__name__: f for f in (visual, reading, types, waves, slid)}[sys.argv[1]]()
