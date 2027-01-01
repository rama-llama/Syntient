"""EEG and fMRI recorded at the same moment (ds002336, one person moving a hand in 20 s blocks). Does EEG power track the scan, at the true
timing and not at wrong ones? The scan is in the person's own space, so its regions here are plain blocks of the brain."""
import io, sys, warnings
from concurrent.futures import ProcessPoolExecutor
import numpy as np
sys.path.insert(0, __file__.rsplit("/", 1)[0]); warnings.filterwarnings("ignore")
from fmri import ROOT, T, Session  # noqa: E402
sys.path.insert(0, str(ROOT / "python/tests"))
from test_engine import edf  # noqa: E402
D = T / "eeg_fmri"


def files(task="motorloc"):
    import mne, nibabel as nb
    mne.set_log_level("ERROR"); f = D / f"sub-xp101_task-{task}_bold.nii.gz"; im = nb.load(f); x = im.get_fdata(dtype="f4").mean(-1); a = np.zeros(x.shape, "i2"); i, j, k = np.indices(x.shape); on = x > .35 * np.percentile(x, 98); a[on] = (1 + (i // 16) + 8 * (j // 16) + 64 * (k // 8))[on]
    v, c = np.unique(a[a > 0], return_counts=True); a[np.isin(a, v[c < 300])] = 0; b = io.BytesIO(); at = nb.Nifti1Image(a, im.affine); at.header.set_xyzt_units("mm")
    raw = mne.io.read_raw_brainvision(D / f"sub-xp101_task-{task}_eeg_pp.vhdr", preload=True); mk = [(q["onset"], q["description"]) for q in raw.annotations]; raw.drop_channels([c for c in raw.ch_names if c.upper() in ("ECG", "EKG", "EMG", "EOG")]); y = raw.get_data() * 1e6; y -= y.mean(1, keepdims=True)
    return [("bold.nii.gz", f.read_bytes()), ("atlas.nii.gz", nb.as_closest_canonical(at).to_bytes() if False else at.to_bytes()), ("r.edf", edf(y, int(raw.info["sfreq"]), raw.ch_names, lim=int(np.ceil(np.abs(y).max()))))], mk


def one(job):
    task, offs = job; f, mk = files(task); s = Session(); s.open(f, together=True); out = []
    for o in offs:
        r = s.analyze(offset=float(o)); c = r.get("coupling"); q = np.asarray(c["q"]) if c else None; out.append((o, r.get("coupling_error"), None if c is None else (q < .05).sum((1, 2)).tolist(), None if c is None else [round(float(np.asarray(c["r"])[b, s.eeg["names"].index("C3")].min()), 2) for b in range(len(q))]))
    return task, [m for m in mk[:3]], s.info()["notes"][:4], len(s.fmri["names"]), s.fmri["tr"], out


if __name__ == "__main__":
    first = files("motorloc")[1]; print(first[:4])
    jobs = [("motorloc", [11.15]), ("eegfmriNF", [None])]; at = {t: next((a for a, d in files(t)[1] if "R128" in d), 0.) for t in ("motorloc", "eegfmriNF")}; print("first scan pulse at", at)
    with ProcessPoolExecutor(4) as pool:
        for r in pool.map(one, [(t, [at[t]]) for t in at] + [(t, [at[t] + d for d in (-90, -70, 53, 71, 87, 110)]) for t in at]): print(*r[:1], r[2:5]); [print("   ", q) for q in r[5]]
