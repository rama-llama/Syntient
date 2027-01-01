"""A real oddball experiment (OpenNeuro ds003061, 4 people): rare tones should cause a P300, largest over the back and top of the head.
Checks averages, the cluster test, Compare, cleanup and machine learning, against MNE and with shuffled labels."""
import sys
import warnings
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[2]
D = ROOT / "test_data/oddball"
sys.path[:0] = [str(ROOT / "python"), str(ROOT / "python/tests")]
warnings.filterwarnings("ignore")
from neurobridge import Session  # noqa: E402
from test_engine import edf  # noqa: E402


def files(k, shuffle=None, plain=False):
    """The recording as an EDF file, which is what NeuroBridge opens, with its own event table."""
    import mne
    import pandas as pd
    mne.set_log_level("ERROR")
    f = D / f"sub-00{k}_task-P300_run-1_eeg.set"; raw = mne.io.read_raw_eeglab(f, preload=True); raw.pick([c for c in raw.ch_names if not c.startswith(("EXG", "GSR", "Erg", "Resp", "Plet", "Temp"))]); raw.filter(0.1, None) if plain else (raw.filter(0.5, 45), raw.resample(128))
    x = raw.get_data() * 1e6; x -= x.mean(1, keepdims=True); fs = int(raw.info["sfreq"]); e = pd.read_csv(str(f).replace("_eeg.set", "_events.tsv"), sep="\t"); e = e[e.trial_type == "stimulus"]; kind = e.value.to_numpy(object)
    if shuffle is not None: kind = np.random.default_rng(shuffle).permutation(kind)
    t = "onset\tduration\ttrial_type\n" + "".join(f"{a:.4f}\t0.06\t{v}\n" for a, v in zip(e.onset, kind)); return raw, [("r.edf", edf(x, fs, raw.ch_names, lim=int(np.ceil(np.abs(x).max())))), ("events.tsv", t.encode())]


def one(k):
    import mne
    raw, f = files(k); s = Session(); s.open(f); out = {}; how = dict(ev_win=(-.2, .8), ev_base=(-.2, 0.), ev_reject=None); s.analyze(**how); ev = s.results["ev"]; lab = ev["labels"]; out["kinds"] = dict(zip(lab, ev["count"].tolist())); r, n = s.results["erp"], s.eeg["names"]
    odd, std = [next(i for i, q in enumerate(r["labels"]) if q.startswith(w)) for w in ("oddball", "standard")]; t = (r["times"] > .25) & (r["times"] < .5); d = r["mean"][odd] - r["mean"][std]; out["p300"] = {c: float(d[n.index(c)][t].mean()) for c in ("Fz", "Cz", "Pz")}
    g = s.compare("erp", ["event", lab[ev["labels"].index("standard")]], ["event", "oddball" if "oddball" in lab else [q for q in lab if q.startswith("oddball")][0]], settings=dict(s.results["settings"])); out["compare_keys"] = sorted(g); out["compare_p"] = float(min([c["p"] for c in g["clumps"]], default=1.))
    # MNE's own cluster test on the same difference
    q = raw.copy().set_eeg_reference("average"); at = np.round(ev["start"] * 128).astype(int); c = ev["cond"]; m = mne.Epochs(q, np.c_[at, 0 * at, c + 1], tmin=-.2, tmax=.8, baseline=(-.2, 0), preload=True); av = m[str(odd + 1)].average().get_data() * 1e6; w = np.linspace(-.2, .8, av.shape[1]); out["left_out"] = [c_ for c_ in q.ch_names if c_ not in n]; out["mne_corr"] = float(np.corrcoef(np.array([np.interp(r["times"], w, av[q.ch_names.index(c_)]) for c_ in n]).ravel(), r["mean"][odd].ravel())[0, 1])
    m.set_montage("standard_1020", on_missing="ignore", match_case=False); have = [i for i, ch in enumerate(m.info["chs"]) if np.isfinite(ch["loc"][:3]).all() and np.any(ch["loc"][:3])]; m.pick(have); adj, _ = mne.channels.find_ch_adjacency(m.info, "eeg"); _, _, p, _ = mne.stats.spatio_temporal_cluster_test([m[str(i + 1)].get_data()[:, :, 25:].transpose(0, 2, 1) for i in (odd, std)], n_permutations=300, adjacency=adj, seed=1); out["mne_p"] = float(p.min())
    # Cleanup: are the parts called blinks the ones MNE's own blink finder points to? Fp1 stands in for an eye electrode
    z = s.cleanup(False, []); s.analyze(**how); bad = [i for i, a in zip(n, z["electrodes"]) if a["why"]]; z = s.cleanup(False, bad); drop = [i for i, a in enumerate(z["parts"]) if a["suggest"]]; mend = dict(line=False, bad=bad, drop=drop); out["bad"], out["parts"] = bad, [z["parts"][i]["kind"] for i in drop]; ef = s.cleanup_effect(mend); out["lost"] = {b: float(np.median(v)) for b, v in zip(ef["bands"], np.asarray(ef["lost"]))}
    x0, x1 = np.asarray(s.eeg["x"], float), np.asarray(s._mended(s._mend(mend)), float); fp = n.index("Fp1"); eog = np.abs(x0[fp] - x0.mean(0)); big = eog > np.quantile(eog, .995); out["fp_before"], out["fp_after"] = float(np.sqrt(((x0[fp] - x0.mean(0))[big] ** 2).mean())), float(np.sqrt(((x1[fp] - x1.mean(0))[big] ** 2).mean()))
    ica = mne.preprocessing.ICA(20, method="fastica", random_state=1).fit(raw.copy().filter(1, None)); hit, _ = ica.find_bads_eog(raw, ch_name="Fp1"); out["mne_blinks"] = len(hit); y = ica.apply(raw.copy(), exclude=hit).get_data() * 1e6; fpr = raw.ch_names.index("Fp1"); out["mne_after"] = float(np.sqrt(((y[fpr] - y.mean(0))[big[:y.shape[1]]] ** 2).mean()))
    # Can a model tell rare from common? And with shuffled labels?
    kinds = ["standard", [q for q in lab if q.startswith("oddball")][0]]; src = dict(what="eeg_level", win=[.25, .5], settings=dict(s.results["settings"])); a = s.learn_score(src, kinds, dict(model="lda")); out["score"] = {q: a[q] for q in a if np.isscalar(a[q])}; out["luck"] = {q: v for q, v in s.learn_luck(src, kinds, dict(model="lda")).items() if np.isscalar(v)}
    out["false"] = []
    for rep in range(3):
        _, f = files(k, shuffle=100 * k + rep); s = Session(); s.open(f); s.analyze(**how); g = s.compare("erp", ["event", "standard"], ["event", kinds[1]], settings=dict(s.results["settings"])); L = s.learn_luck(src, kinds, dict(model="lda")); out["false"].append((float(min([c["p"] for c in g["clumps"]], default=1.)), L.get("p")))
    return k, out


if __name__ == "__main__":
    if len(sys.argv) > 1: print(one(int(sys.argv[1]))); sys.exit()
    with ProcessPoolExecutor(4) as pool:
        for k, o in pool.map(one, range(1, 5)): print(k); [print("  ", a, b) for a, b in o.items()]
