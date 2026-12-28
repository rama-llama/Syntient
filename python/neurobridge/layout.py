"""Where things sit: EEG electrode positions and simple brain geometry."""
import numpy as np

# inclination from the top of the head, azimuth from the right ear (degrees)
_A = """Fpz 92 90|Fz 46 90|FCz 23 90|Cz 0 0|CPz 23 -90|Pz 46 -90|POz 69 -90|Oz 92 -90|AFz 69 90|Iz 115 -90
Fp2 92 72|AF8 92 54|AF4 74 65|F2 50 68|F4 60 51|F6 74 41|F8 92 36|FT8 92 18|FC2 32 45|FC4 50 28|FC6 72 21
C2 23 0|C4 46 0|C6 69 0|T8 92 0|CP2 32 -45|CP4 50 -28|CP6 72 -21|TP8 92 -18|P2 50 -68|P4 60 -51|P6 74 -41|P8 92 -36
PO4 74 -65|PO8 92 -54|O2 92 -72|FT10 115 18|TP10 115 -18"""
ELECTRODES = {}
for _e in _A.replace("\n", "|").split("|"):
    _n, _t, _p = _e.split()
    _t, _p = np.deg2rad(float(_t)), np.deg2rad(float(_p))
    _v = np.array([np.sin(_t) * np.cos(_p), np.sin(_t) * np.sin(_p), np.cos(_t)])
    ELECTRODES[_n.upper()] = (_n, _v)
    _d = "".join(c for c in _n if c.isdigit())
    if _d:
        _l = _n[:-len(_d)] + str(int(_d) - 1)
        ELECTRODES[_l.upper()] = (_l, _v * [-1, 1, 1])
for _old, _new in dict(T3="T7", T4="T8", T5="P7", T6="P8").items():
    ELECTRODES[_old] = ELECTRODES[_new.upper()]

CENTRE = np.array([0, -18, 12.0])
HEAD = np.array([73, 95, 77.0])


def electrode(name):
    """Match names like 'EEG Fp1-REF' or 'FP1.' to a standard position."""
    s = name.upper().replace("EEG", "").strip(" .")
    for part in (s, s.split("-")[0].strip(" ."), s.split(" ")[0].strip(" .")):
        if part in ELECTRODES:
            return ELECTRODES[part]
    return None


def scalp_mm(unit):
    return CENTRE + unit * HEAD


def nearest_electrode(xyz, unit):
    """Index of the electrode in the closest direction from the head centre."""
    d = (xyz - CENTRE) / HEAD
    d = d / np.maximum(np.linalg.norm(d, axis=1, keepdims=True), 1e-9)
    return np.argmax(d @ unit.T, axis=1)


def hemisphere_points(n):
    """n evenly spread cortical points on the right hemisphere, in mm."""
    m, pts = n * 2, []
    while True:
        i = np.arange(m) + 0.5
        z = 1 - 2 * i / m
        a = np.pi * (1 + 5 ** 0.5) * i
        r = np.sqrt(1 - z * z)
        u = np.c_[r * np.cos(a), r * np.sin(a), z]
        keep = (u[:, 0] > -0.12) & (u[:, 2] > -0.80)
        if keep.sum() >= n:
            pts = u[keep][:n] if keep.sum() == n else u[keep][np.linspace(0, keep.sum() - 1, n).astype(int)]
            break
        m += 1
    x = np.where(pts[:, 0] > 0, 10 + 54 * pts[:, 0], 10 + 8 * pts[:, 0])
    return np.c_[x, -18 + 84 * pts[:, 1], 14 + np.where(pts[:, 2] > 0, 58, 46) * pts[:, 2]]
