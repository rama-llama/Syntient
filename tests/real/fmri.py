"""fMRI on real scans: hand movements (Nilearn's localizer), faces and houses (Haxby, ds000105), films (ds000228), against Nilearn and with
made-up events. OMP_NUM_THREADS=2 python tests/real/fmri.py"""
import sys
import warnings
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[2]
T = ROOT / "test_data"
sys.path.insert(0, str(ROOT / "python"))
warnings.filterwarnings("ignore")
from neurobridge import Session  # noqa: E402

RD = lambda *f: [(Path(p).name, Path(p).read_bytes()) for p in f]
SCH = T / "nilearn/schaefer_2018"
tsv = lambda ev: "onset\tduration\ttrial_type\n" + "".join(f"{a}\t{d}\t{k}\n" for a, d, k in ev)


def against_nilearn(s, r, motion=False):
    """The same regions and events through Nilearn's own model, and the same links through its own measure."""
    import pandas as pd
    from nilearn.connectome import ConnectivityMeasure
    from nilearn.glm.contrasts import compute_contrast
    from nilearn.glm.first_level import make_first_level_design_matrix, run_glm
    from sklearn.covariance import EmpiricalCovariance
    ts, tr, ev, g = s.fmri["ts"], s.fmri["tr"], r["ev"], r["glm"]
    e = pd.DataFrame(dict(onset=ev["start"], duration=ev["stop"] - ev["start"], trial_type=[ev["labels"][c] for c in ev["cond"]]))
    X = make_first_level_design_matrix(np.arange(ts.shape[1]) * tr, e, hrf_model="glover", drift_model="cosine", high_pass=1 / 128, add_regs=s.motion["x"].T if motion else None)
    lab, est = run_glm(100 * (ts / ts.mean(1, keepdims=True) - 1).T, X.to_numpy(), noise_model="ar1"); t = np.array([compute_contrast(lab, est, (X.columns == k).astype(float), stat_type="t").stat() for k in g["labels"]]); m = ConnectivityMeasure(kind="correlation", cov_estimator=EmpiricalCovariance(store_precision=False), standardize=False)
    return float(np.corrcoef(t.ravel(), np.asarray(g["t"]).ravel())[0, 1]), float(np.median(np.abs(t.ravel()) / np.maximum(np.abs(np.asarray(g["t"]).ravel()), .5)))


def hands(_):
    f = next(T.glob("nilearn/localizer_first_level/*/*.nii.gz")); e = next(T.glob("nilearn/localizer_first_level/*/*events*.tsv")).read_text().splitlines()[1:]; ev = [q.split("\t") for q in e]
    s = Session(); s.open(RD(f, next(SCH.glob("*2mm.nii.gz")), next(SCH.glob("*order.txt"))) + [("events.tsv", tsv([(b, c, a) for a, b, c in ev]).encode())], tr=2.4); r = s.analyze(); g, n = r["glm"], s.fmri["names"]; k = {q: i for i, q in enumerate(g["labels"])}; som = lambda h: [i for i, q in enumerate(n) if f"{h}H_SomMot" in q]; vis = [i for i, q in enumerate(n) if "Vis" in q]; e_ = np.asarray(g["effect"]); out = dict(kinds=g["labels"], few=r.get("glm_error"), notes=s.info()["notes"][:3])
    L = [i for q, i in k.items() if "left" in q.lower()]; R = [i for q, i in k.items() if "right" in q.lower()]; d = e_[R].mean(0) - e_[L].mean(0); top = np.argsort(-np.abs(d))[:6]; out["right hand minus left hand, largest"] = [(n[i], round(float(d[i]), 2)) for i in top]
    check = [i for q, i in k.items() if "checker" in q.lower()]; out["checkerboard, largest"] = [n[i] for i in np.argsort(-e_[check].mean(0))[:5]]; out["nilearn"] = against_nilearn(s, r); return "hands", out


def haxby(run):
    H = T / "haxby"; b = f"sub-1_task-objectviewing_run-{run}"; sp = "_space-MNI152NLin2009cAsym_res-2_desc-"
    s = Session(); s.open(RD(H / f"{b}{sp}preproc_bold.nii.gz", H / f"{b}{sp}aparcaseg_dseg.nii.gz", H / "desc-aparcaseg_dseg.tsv", H / f"sub-1_task-objectviewing_run-0{run}_events.tsv", H / f"{b}_desc-confounds_timeseries.tsv")); r = s.analyze(); out = dict(notes=s.info()["notes"], regions=len(s.fmri["names"]), ev=r["ev"]["count"].tolist(), err=r.get("glm_error"))
    g, n = r["glm"], s.fmri["names"]; i = {q.lower(): j for j, q in enumerate(n)}; k = {q: j for j, q in enumerate(g["labels"])}; e = np.asarray(g["effect"]); q = np.asarray(g["q"]); para = [j for a, j in i.items() if "parahippocampal" in a and "ctx" in a]; fus = [j for a, j in i.items() if "fusiform" in a]; occ = [j for a, j in i.items() if "lateraloccipital" in a or "lingual" in a or "pericalc" in a]
    out["house minus face, parahippocampal"] = float((e[k["house"]] - e[k["face"]])[para].mean()); out["house minus face, fusiform"] = float((e[k["house"]] - e[k["face"]])[fus].mean()); out["visual regions found"] = float((q[:, occ] < .05).mean()); out["motion used"] = bool(g["motion"]); out["nilearn"] = against_nilearn(s, r, motion=bool(g["motion"])); return f"haxby {run}", out


def film(k):
    F = T / "movie"; b = f"sub-pixar{k}_task-pixar"; sp = "_space-MNI152NLin2009cAsym_res-2_desc-"; s = Session(); s.open(RD(F / f"{b}{sp}preproc_bold.nii.gz", next(SCH.glob("*2mm.nii.gz")), next(SCH.glob("*order.txt")))); r = s.analyze(); fc, n = np.asarray(r["fmri"]["fc"]), s.fmri["names"]; out = dict(notes=s.info()["notes"][:3], tr=s.fmri["tr"], regions=len(n))
    net = np.array([q.split("_")[2] for q in n]); same = net[:, None] == net[None]; off = ~np.eye(len(n), dtype=bool); out["same network"], out["other network"] = float(fc[same & off].mean()), float(fc[~same].mean()); from nilearn import signal as sg; z = sg.clean(s.fmri["ts"].T, detrend=True, standardize="zscore_sample", low_pass=.1, high_pass=.01, t_r=s.fmri["tr"], filter="cosine" if False else "butterworth"); m = np.corrcoef(z.T); u = np.triu_indices(len(n), 1); out["nilearn links r"] = float(np.corrcoef(m[u], fc[u])[0, 1])
    # Made-up events in a scan with none: how often is any region called responding?
    rng, bad, tot, T_ = np.random.default_rng(k), 0, 0, s.fmri["ts"].shape[1] * s.fmri["tr"]
    for rep in range(40):
        at = np.sort(rng.uniform(6, T_ - 20, 24)); kind = rng.permutation(["a", "b"] * 12); s.open([("e.tsv", tsv([(f"{a:.2f}", 1, c) for a, c in zip(at, kind)]).encode())]); q = s.analyze(); g = q.get("glm"); bad += bool(g is not None and (np.asarray(g["q"]) < .05).any()); tot += g is not None
    out["false alarms"] = (bad, tot); return f"film {k}", out


if __name__ == "__main__":
    with ProcessPoolExecutor(6) as pool:
        jobs = [pool.submit(hands, 0)] + [pool.submit(haxby, r) for r in range(1, 7)] + [pool.submit(film, k) for k in (123, 130, 140)]
        for j in jobs:
            try: a, o = j.result(); print("##", a); [print("  ", x, y) for x, y in o.items()]
            except Exception as e: print("## FAILED", repr(e)[:300])
