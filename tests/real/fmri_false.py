"""How often do NeuroBridge and Nilearn call a region responding when the events are made up? On real film scans, single events and blocks."""
import sys, warnings
from concurrent.futures import ProcessPoolExecutor
import numpy as np
sys.path.insert(0, __file__.rsplit("/", 1)[0]); warnings.filterwarnings("ignore")
from fmri import RD, SCH, T, Session, tsv


def bh(p):
    s = p.ravel(); o = np.argsort(s); q = np.empty(len(s)); q[o] = np.minimum.accumulate((s[o] * len(s) / np.arange(1, len(s) + 1))[::-1])[::-1]; return q.reshape(p.shape)


def one(job):
    import pandas as pd
    from nilearn.glm.contrasts import compute_contrast
    from nilearn.glm.first_level import make_first_level_design_matrix as mk, run_glm
    from scipy.stats import t as T_
    k, seed = job; F = T / "movie"; b = f"sub-pixar{k}_task-pixar"; s = Session(); s.open(RD(F / f"{b}_space-MNI152NLin2009cAsym_res-2_desc-preproc_bold.nii.gz", next(SCH.glob("*2mm.nii.gz")), next(SCH.glob("*order.txt")), F / f"{b}_desc-confounds_timeseries.tsv"))
    ts, tr, rng, out = s.fmri["ts"], s.fmri["tr"], np.random.default_rng(seed), []; end = ts.shape[1] * tr
    for rep in range(25):
        for kind in ("single", "blocks"):
            if kind == "single": ev = [(f"{a:.2f}", .5, c) for a, c in zip(np.sort(rng.uniform(5, end - 20, 48)), rng.permutation(list("abcd") * 12))]
            else: at = rng.uniform(5, 14) + 36 * np.arange(8); ev = [(f"{a + 2 * j:.2f}", .5, c) for a, c in zip(at, rng.permutation(list("abcdefgh"))) for j in range(12) if a + 24 < end]
            s.open([("e.tsv", tsv(ev).encode())]); r = s.analyze(); g = r["glm"]; v = r["ev"]; e = pd.DataFrame(dict(onset=v["start"], duration=v["stop"] - v["start"], trial_type=[v["labels"][c] for c in v["cond"]])); X = mk(np.arange(ts.shape[1]) * tr, e, hrf_model="glover", drift_model="cosine", high_pass=1 / 128, add_regs=s.motion["x"].T)
            lab, est = run_glm(100 * (ts / ts.mean(1, keepdims=True) - 1).T, X.to_numpy(), noise_model="ar1"); t = np.array([compute_contrast(lab, est, (X.columns == c).astype(float), stat_type="t").stat() for c in g["labels"]]); p = 2 * T_.sf(abs(t), est[next(iter(est))].df_residuals)
            out.append((kind, (np.asarray(g["q"]) < .05).any(), (np.asarray(g["p"]) < .05).mean(), (bh(p) < .05).any(), (p < .05).mean()))
    return out


if __name__ == "__main__":
    with ProcessPoolExecutor(6) as pool: a = [q for r in pool.map(one, [(k, 10 * k + j) for k in (123, 130, 140) for j in (0, 1)]) for q in r]
    for kind in ("single", "blocks"):
        z = np.array([q[1:] for q in a if q[0] == kind], float); print(f"{kind}, {len(z)} runs. Any false region: NeuroBridge {z[:, 0].mean():.1%}, Nilearn {z[:, 2].mean():.1%}. Each region at 0.05: NeuroBridge {z[:, 1].mean():.1%}, Nilearn {z[:, 3].mean():.1%}")
