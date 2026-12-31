"""EEG on real recordings: EEG Motor Movement/Imagery (PhysioNet, 12 people). Known answers, MNE-Python, and scrambled events.
~/.local/share/neurobridge-tools/bin/python tests/real/eeg.py. Needs test_data/ (see get.py there) and MNE."""
import sys
import warnings
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[2]
D = ROOT / "test_data/eegmmidb"
sys.path.insert(0, str(ROOT / "python"))
warnings.filterwarnings("ignore")
from neurobridge import Session, evoked  # noqa: E402

BACK, C3, C4 = ("O1", "Oz", "O2"), "C3", "C4"


def opened(*names):
    s = Session()
    s.open([(n, (D / n).read_bytes()) for n in names])
    return s


def one(k):
    import mne
    mne.set_log_level("ERROR")
    out, p = {}, f"S{k:03d}"
    # 1. Eyes closed against open: alpha at the back of the head should rise
    psd = {}
    for r in ("01", "02"):
        s = opened(f"{p}R{r}.edf"); q = s.analyze(eeg_lo=1., eeg_hi=40., reref=True)["eeg"]; n = s.eeg["names"]; f = q["f"]; psd[r] = q["psd"]; back = [n.index(c) for c in BACK]
        # 2. The same spectrum from MNE, same pieces, same reference
        raw = mne.io.read_raw_edf(D / f"{p}R{r}.edf", preload=True); raw.rename_channels(lambda c: c.strip(".")); up = {c.upper(): c for c in raw.ch_names}; raw.pick([up[c.upper()] for c in n]); raw.reorder_channels([up[c.upper()] for c in n]); raw.set_eeg_reference("average")
        sp = raw.compute_psd(method="welch", fmin=2, fmax=35, n_fft=int(4 * 160), n_overlap=int(2 * 160), window="hann"); m, mf = sp.get_data() * 1e12, sp.freqs
        ours = np.array([np.interp(mf, f, 10 * np.log10(v) if v.min() > 0 else v) for v in q["psd"]]); theirs = 10 * np.log10(m); out.setdefault("psd_corr", []).append(float(np.corrcoef(ours.ravel(), theirs.ravel())[0, 1])); out.setdefault("psd_gap", []).append(float(np.median(np.abs((ours - np.median(ours)) - (theirs - np.median(theirs))))))
    a = (f >= 8) & (f <= 12); lin = lambda v: v[back][:, a].mean(); v1, v2 = lin(psd["01"]), lin(psd["02"]); out["alpha"] = float(v2 - v1) if psd["01"].min() <= 0 else float(10 * np.log10(v2 / v1))
    # 3. Moving one fist: the rhythm over the motor cortex should fall, more on the opposite side. T1 left, T2 right, T0 rest
    runs = []
    for r in ("03", "07", "11"):
        s = opened(f"{p}R{r}.edf"); s.analyze(ev_win=(-1., 3.), ev_base=(-1., 0.), ev_reject=None); lab = s.results["erp"]["labels"]; ch = {}
        for e in (C3, C4):
            for kind in ("T1", "T2"):
                z = s.erp_power(s.eeg["names"].index(e), lab.index(kind)); ff, t = z["f"], z["all_times"]; ch[e, kind] = float(z["change"][(ff >= 8) & (ff <= 28)][:, (t > .5) & (t < 2.5)].mean())
        runs.append(ch)
    ch = {k: np.mean([r[k] for r in runs]) for k in runs[0]}; out["fall"] = float(np.mean(list(ch.values()))); out["opposite"] = float((ch[C3, "T2"] - ch[C4, "T2"]) - (ch[C3, "T1"] - ch[C4, "T1"]))
    # 4. The average after an event, against MNE's
    r = s.results["erp"]; x = s.eeg["x"]; info = mne.create_info(s.eeg["names"], s.eeg["fs"], "eeg"); raw = mne.io.RawArray(np.asarray(x, float) * 1e-6, info); raw.set_eeg_reference("average"); ev = s.results["ev"]; c = lab.index("T1"); at = np.round(ev["start"][ev["cond"] == ev["labels"].index("T1")] * s.eeg["fs"]).astype(int)
    q = mne.Epochs(raw, np.c_[at, 0 * at, 0 * at + 1], tmin=-1, tmax=3, baseline=(-1, 0), preload=True).average().get_data() * 1e6; w = np.linspace(-1, 3, q.shape[1]); m = np.array([np.interp(r["times"], w, v) for v in q]); out["evoked_corr"] = float(np.corrcoef(m.ravel(), r["mean"][c].ravel())[0, 1])
    # 5. Scrambled: events at random moments in the resting run. Nothing should be found
    s = opened(f"{p}R01.edf"); rng = np.random.default_rng(k); hits = pw = n = 0; nb = evoked.neighbours(s.eeg["unit"], s.eeg["placed"])
    for rep in range(6):
        at = np.sort(rng.uniform(2, 57, 18)); s.open([("e_events.tsv", ("onset\tduration\ttrial_type\n" + "".join(f"{v:.3f}\t0.5\tx\n" for v in at)).encode())]); s.analyze(ev_reject=None)
        g = s.erp_sure(0); hits += bool(np.asarray(g.get("p", [1])).size and np.min(g.get("p", [1])) < .05); z = s.erp_power(int(rng.integers(len(s.eeg["names"]))), 0); pw += bool(np.asarray(z.get("p", [1])).size and np.min(z.get("p", [1])) < .05); n += 1
    out["false"] = (hits, pw, n); out["keys"] = sorted(g)
    return p, out


if __name__ == "__main__":
    if len(sys.argv) > 1:
        print(one(int(sys.argv[1]))); sys.exit()
    with ProcessPoolExecutor(8) as pool: done = dict(pool.map(one, range(1, 13)))
    v = lambda k: np.array([o[k] for o in done.values()], float)
    print("alpha, closed minus open (dB):", v("alpha").round(1), "rises in", int((v("alpha") > 0).sum()), "of 12")
    print("spectrum against MNE: correlation", v("psd_corr").min().round(4), "to", v("psd_corr").max().round(4), "median gap dB", np.median(v("psd_gap")).round(2))
    print("rhythm over motor cortex when moving (dB):", v("fall").round(1), "falls in", int((v("fall") < 0).sum())); print("opposite side falls more (below 0):", v("opposite").round(1), int((v("opposite") < 0).sum()))
    from scipy.stats import ttest_1samp; print("  over people: t %.1f, p %.3f" % tuple(ttest_1samp(v("opposite"), 0)))
    print("average against MNE:", v("evoked_corr").round(4)); f = np.array([o["false"] for o in done.values()]).sum(0); print(f"false alarms at random moments: responses {f[0]}/{f[2]}, rhythms {f[1]}/{f[2]}")
