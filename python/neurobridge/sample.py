"""A made-up, seeded recording: fMRI and EEG from the same simulated person.

Known truths, so the analysis can be checked: regions in a network share a
signal; the back-of-head alpha rhythm falls when the Visual network is active;
beta over the motor strip falls when the Motor network is active.

Three kinds of event happen. Pictures and sounds have the effects listed in PLANTED. Blanks do nothing at all,
so anything found for them is a false alarm.
"""
import numpy as np
from . import glm, layout
from .signal import hrf

# When each effect peaks (s), how long it lasts (s), where, and how strong (µV)
PLANTED = dict(Picture=[(0.11, 0.022, "O1", 5.0), (0.11, 0.022, "O2", 5.0), (0.17, 0.028, "O1", -7.0), (0.17, 0.028, "O2", -7.0), (0.36, 0.07, "Pz", 7.0)],
               Sound=[(0.10, 0.025, "Cz", -8.0), (0.20, 0.035, "Cz", 6.0)], Blank=[])
LASTS = dict(Picture=1.0, Sound=0.5, Blank=1.0)
CALM = (0.3, 1.0, 0.9)         # after a picture, alpha falls by this much (as a power of e) between these times
RISE = 1.0                     # how far pictures raise Visual regions and sounds raise Temporal ones, in percent


def happenings(seconds, seed):
    """When each made-up event happens: about every 7 seconds, in a mixed order."""
    rng = np.random.default_rng(seed + 1000)
    at = np.cumsum(rng.uniform(5.5, 8.8, int(seconds / 5)))
    at = np.round(at[at < seconds - 15], 3)
    kinds = list(PLANTED)
    order = np.concatenate([rng.permutation(np.tile(np.arange(len(kinds)), 2)) for _ in range(len(at) // 6 + 1)])[:len(at)]
    return dict(start_time=at, stop_time=at + np.array([LASTS[kinds[k]] for k in order]), trial_type=np.array([kinds[k] for k in order], dtype=object))

NETS = ["Visual", "Motor", "Attention", "Control", "Default"]
CHANNELS = ("Fp1 Fp2 F7 F3 Fz F4 F8 FC5 FC1 FC2 FC6 T7 C3 Cz C4 T8 CP5 CP1 CP2 CP6 "
            "P7 P3 Pz P4 P8 PO3 POz PO4 O1 Oz O2").split()


def _net(p):
    x, y, z = abs(p[0]), p[1], p[2]
    if y < -72 or (y < -58 and z < 12):
        return 0
    if -42 < y < 4 and z > 34:
        return 1
    if (x < 16 and (y > 38 or -72 < y < -40)) or (x > 46 and -45 < y < 0 and z < 2) or (y < -45 and 20 < z < 48 and x > 38):
        return 4
    if y > 26:
        return 3
    return 2


def _place(p):
    y, z = p[1], p[2]
    if y < -72:
        return "Occipital"
    if z < 0 and y < 22:
        return "Temporal"
    if y > 4:
        return "Frontal"
    if -42 < y <= 4 and z > 34:
        return "Central"
    return "Parietal" if y < -42 else "Insular"


def pink(rng, shape, fs):
    n = shape[-1]
    f = np.fft.rfftfreq(n, 1 / fs)
    s = rng.standard_normal(shape[:-1] + (f.size,)) + 1j * rng.standard_normal(shape[:-1] + (f.size,))
    s /= np.maximum(f, 0.5) ** 0.75
    s[..., f < 0.3] = 0
    x = np.fft.irfft(s, n)
    return x / x.std(-1, keepdims=True)


def make(seed=7, nt=240, tr=2.0, fs=125, half=50):
    rng = np.random.default_rng(seed)
    right = layout.hemisphere_points(half)
    xyz = np.vstack([right * [-1, 1, 1], right])
    net = np.array([_net(p) for p in xyz])
    count, names = {}, []
    for i, p in enumerate(xyz):
        key = ("L " if i < half else "R ") + _place(p)
        count[key] = count.get(key, 0) + 1
        names.append(f"{key} {count[key]}")

    # Slow neural drive on a 0.5 s grid, with a run-up so the response settles
    dt, lead = 0.5, 40.0
    m = int((nt * tr + lead) / dt)
    f = np.fft.rfftfreq(m, dt)
    shape = np.exp(-((f - 0.03) / 0.035) ** 2) * (f > 0.004)

    def slow(k):
        s = (rng.standard_normal((k, f.size)) + 1j * rng.standard_normal((k, f.size))) * shape
        x = np.fft.irfft(s, m)
        return x / x.std(1, keepdims=True)

    drive = slow(5)
    drive[4] = 0.75 * drive[4] - 0.55 * drive[2]       # Default opposes Attention
    drive[3] = 0.85 * drive[3] + 0.35 * drive[4]
    drive /= drive.std(1, keepdims=True)
    own = slow(len(xyz))
    twin = slow(half)
    neural = 0.72 * drive[net] + 0.50 * own + 0.42 * np.vstack([twin, twin])
    h = hrf(dt)
    bold = np.array([np.convolve(v, h)[:m] for v in neural])
    at = ((lead + np.arange(nt) * tr) / dt).astype(int)
    bold = bold[:, at]
    bold /= bold.std(1, keepdims=True)
    t = np.linspace(-1, 1, nt)
    happened = happenings(nt * tr, seed)
    kind = lambda k: happened["trial_type"] == k
    rise = {k: 10 * RISE * glm.expected(happened["start_time"][kind(k)], (happened["stop_time"] - happened["start_time"])[kind(k)], nt, tr) for k in ("Picture", "Sound")}
    ears = np.array([n[2:].startswith("Temporal") for n in names])
    bold = 1000 + 9 * bold + np.outer(net == 0, rise["Picture"]) + np.outer(ears, rise["Sound"]) + 6 * rng.standard_normal(bold.shape) + 8 * rng.standard_normal((len(xyz), 1)) * t

    n = int(nt * tr * fs)
    time = np.arange(n) / fs
    grid = np.arange(m) * dt - lead
    env = lambda d, gain: np.exp(gain * np.interp(time, grid, d))
    unit = np.array([layout.electrode(c)[1] for c in CHANNELS])

    def rhythm(freq, width):
        s = np.zeros(n // 2 + 1, complex)
        fr = np.fft.rfftfreq(n, 1 / fs)
        s[:] = (rng.standard_normal(fr.size) + 1j * rng.standard_normal(fr.size)) * np.exp(-((fr - freq) / width) ** 2)
        x = np.fft.irfft(s, n)
        return x / x.std()

    def spread(name, width=0.55):
        d = np.linalg.norm(unit - layout.electrode(name)[1], axis=1)
        return np.exp(-(d / width) ** 2)

    x = 4.0 * pink(rng, (len(CHANNELS), n), fs) + 5.0 * np.outer(rng.uniform(.8, 1.1, len(CHANNELS)), pink(rng, (n,), fs))
    seen = np.zeros(n)
    for a in happened["start_time"][kind("Picture")]:
        seen += (np.tanh((time - a - CALM[0]) / 0.06) - np.tanh((time - a - CALM[1]) / 0.06)) / 2
    for name, amp in (("O1", 13), ("O2", 14)):
        x += amp * np.outer(spread(name), rhythm(10.0, 0.9) * env(drive[0], -0.45) * np.exp(-CALM[2] * seen))
    for name, amp in (("C3", 6.5), ("C4", 6.0)):
        x += amp * np.outer(spread(name, 0.42), rhythm(20.0, 2.5) * env(drive[1], -0.45))
    x += 6 * np.outer(spread("Fz", 0.5), rhythm(6.0, 0.8) * env(drive[3], 0.35))
    front = np.clip(unit[:, 1], 0, 1) ** 4 * np.clip(1 - unit[:, 2], 0, 1)
    k = np.arange(-int(.25 * fs), int(.25 * fs))
    shape = np.exp(-(k / (0.07 * fs)) ** 2)
    for s in np.cumsum(rng.uniform(4, 11, 200)):
        i = int(s * fs) + k
        if i[-1] < n and i[0] >= 0:
            x[:, i] += np.outer(front, 85 * rng.uniform(.7, 1.2) * shape)
    for what, bumps in PLANTED.items():
        for peak, width, name, size in bumps:
            wave = sum(np.exp(-0.5 * ((time - a - peak) / width) ** 2) for a in happened["start_time"][kind(what)])
            x += size * np.outer(spread(name, 0.45), wave)
    return dict(events=happened, bold=bold.astype(np.float32), tr=tr, xyz=xyz, net=net, names=names,
                eeg=x.astype(np.float32), fs=float(fs), channels=list(CHANNELS), unit=unit)
