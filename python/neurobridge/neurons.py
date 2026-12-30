"""Single-neuron recordings: reading them, describing them, and testing them.

A recording is a dict: units (a list of dicts with sorted spike times in
seconds), duration, trials (tables of start, stop and condition columns).
"""
import csv
import io
import re
import numpy as np

REFRACTORY = 0.0015     # a neuron can't fire twice in 1.5 ms
_LIKELY = ("direction", "orientation", "stim", "condition", "contrast", "frequency", "image", "type", "choice")


# ------------------------------------------------------------------- reading
def _text(v):
    if isinstance(v, bytes):
        return v.decode("utf-8", "replace")
    if isinstance(v, np.ndarray) and v.size == 1:
        return _text(v.reshape(-1)[0])
    return v if isinstance(v, str) else str(v)


def _column(d):
    """A table column as a plain array: numbers stay numbers, the rest is text."""
    x = d[()]
    if x.dtype.kind in "iufb":
        return x.astype(float)
    return np.array([_text(v) for v in x], dtype=object)


def read_nwb(source):
    """source: a path, or the file's bytes. Reads spikes, unit details and trial tables only, so big files are fine."""
    try:
        import h5py
    except ImportError:
        raise ValueError("Opening .nwb files needs the h5py package. Install it with: pip install h5py")
    try:
        h = h5py.File(io.BytesIO(source) if isinstance(source, (bytes, bytearray)) else source, "r")
    except OSError:
        raise ValueError("This isn't a readable NWB file. It may be incomplete, so try copying it again.")
    with h:
        if "units" not in h or "spike_times" not in h["units"]:
            raise ValueError("This NWB file has no sorted neurons in it (no units with spike times).")
        u, notes = h["units"], []
        end = u["spike_times_index"][()].astype(int)
        spikes = u["spike_times"][()].astype(float)
        begin = np.r_[0, end[:-1]]
        n = len(end)
        cols = {k: _column(u[k]) for k in ("quality", "location", "unit_name", "depth", "cluster_id", "id") if k in u and u[k].ndim == 1 and len(u[k]) == n}
        area, depth = cols.get("location"), cols.get("depth")
        e = h.get("general/extracellular_ephys/electrodes")
        pick = None
        if e is not None and "electrodes" in u:
            row = u["electrodes"][()].astype(int)
            pick = row[np.r_[0, u["electrodes_index"][()].astype(int)[:-1]]] if "electrodes_index" in u else row
        elif e is not None and "peak_channel_id" in u and "id" in e:
            where = {int(c): i for i, c in enumerate(e["id"][()])}
            pick = np.array([where.get(int(c), 0) for c in u["peak_channel_id"][()]])
        if pick is not None and len(pick) == n:
            size = len(e["id"]) if "id" in e else int(pick.max()) + 1
            if pick.max() < size:
                if area is None and "location" in e:
                    area = _column(e["location"])[pick]
                for k in ("probe_vertical_position", "rel_y", "y"):
                    if depth is None and k in e and e[k].dtype.kind in "iuf":
                        d = e[k][()].astype(float)[pick]
                        if np.isfinite(d).all() and np.ptp(d) > 0:
                            depth = d
        name = cols.get("unit_name")
        if name is None:
            ids = cols.get("id", np.arange(n))
            name = [f"Unit {int(i)}" for i in ids] if getattr(ids, "dtype", np.dtype(object)).kind == "f" else list(ids)
        wave, sd, rate = None, None, None
        if "waveform_mean" in u and len(u["waveform_mean"]) == n:
            w = u["waveform_mean"]
            if w.ndim in (2, 3) and w.size < 5e7:
                w, sd = w[()].astype(float), u["waveform_sd"][()].astype(float) if "waveform_sd" in u and u["waveform_sd"].shape == w.shape else None
                if w.ndim == 3:   # keep each neuron's largest channel
                    best = np.ptp(w, axis=1).argmax(1)
                    w = w[np.arange(n), :, best]
                    sd = sd[np.arange(n), :, best] if sd is not None else None
                wave = w
            r = u["waveform_mean"].attrs.get("sampling_rate")
            rate = float(r) if r is not None and np.isfinite(r) else None
        units = [dict(name=str(name[i]), spikes=np.sort(spikes[begin[i]:end[i]]),
                      area=str(area[i]) if area is not None else "", depth=float(depth[i]) if depth is not None and np.isfinite(depth[i]) else None,
                      quality=_text(cols["quality"][i]) if "quality" in cols else "",
                      wave=wave[i] if wave is not None else None, wave_sd=sd[i] if sd is not None else None, wave_fs=rate)
                 for i in range(n)]
        trials = {}
        for k, g in (h["intervals"].items() if "intervals" in h else ()):
            if k in ("epochs", "invalid_times") or "start_time" not in g or not len(g["start_time"]):
                continue
            c = {q: _column(d) for q, d in g.items() if hasattr(d, "ndim") and d.ndim == 1 and len(d) == len(g["start_time"]) and not q.endswith("_index") and d.dtype.kind in "iufbSO" and q != "id"}
            trials[k] = c
    return finish(units, trials, notes)


def read_spike_table(head, rows):
    """CSV with columns unit and time (seconds)."""
    low = [h.lower() for h in head]
    iu, it = low.index("unit"), low.index("time")
    ia = low.index("area") if "area" in low else None
    d, area = {}, {}
    for r in rows:
        try:
            d.setdefault(r[iu], []).append(float(r[it]))
        except (ValueError, IndexError):
            raise ValueError("Every row needs a unit and a time in seconds.")
        if ia is not None:
            area[r[iu]] = r[ia]
    key = lambda k: [int(p) if p.isdigit() else p for p in re.split(r"(\d+)", k)]
    return finish([dict(name=k if not k.isdigit() else f"Unit {k}", spikes=np.sort(d[k]), area=area.get(k, ""), depth=None, quality="",
                        wave=None, wave_sd=None, wave_fs=None) for k in sorted(d, key=lambda k: [(isinstance(p, str), p) for p in key(k)])], {}, [])


def read_trial_table(head, rows):
    """CSV with columns start and stop (seconds), plus any that describe the trial."""
    out = {}
    for j, h in enumerate(head):
        v = [r[j] if j < len(r) else "" for r in rows]
        try:
            out[h] = np.array([float(x) if x not in ("", "n/a", "nan", "NaN") else np.nan for x in v])
        except ValueError:
            out[h] = np.array(v, dtype=object)
    low = {k.lower(): k for k in out}
    for want, names in (("start_time", ("start", "start_time", "onset")), ("stop_time", ("stop", "stop_time", "end", "offset"))):
        k = next((low[n] for n in names if n in low), None)
        if k is None or out[k].dtype.kind != "f":
            raise ValueError("The trial table needs number columns called start and stop, in seconds.")
        out[want] = out.pop(k)
    return out


def finish(units, trials, notes):
    """Drop what can't be used, and work out the time span."""
    few = [u["name"] for u in units if len(u["spikes"]) < 20]
    units = [u for u in units if len(u["spikes"]) >= 20]
    if few:
        notes.append(f"Left out {len(few)} neuron{'s' if len(few) > 1 else ''} with fewer than 20 spikes.")
    if not units:
        raise ValueError("No neuron in this file has at least 20 spikes.")
    names = [u["name"] for u in units]
    if len(set(names)) < len(names):
        for i, u in enumerate(units):
            u["name"] = f"{u['name']} ({i + 1})"
    first = min(u["spikes"][0] for u in units)
    last = max(u["spikes"][-1] for u in units)
    if first < 0 or first > 600:    # clocks that don't start near zero
        for u in units:
            u["spikes"] = u["spikes"] - first
        for t in trials.values():
            t["start_time"], t["stop_time"] = t["start_time"] - first, t["stop_time"] - first
        notes.append(f"Times were shifted by {-first:+.1f} s so the recording starts at zero.")
        last -= first
    good = {}
    for k, t in trials.items():
        ok = np.isfinite(t["start_time"]) & np.isfinite(t["stop_time"]) & (t["stop_time"] > t["start_time"])
        if ok.sum() >= 5:
            good[k] = {c: v[ok] for c, v in t.items()}
            last = max(last, float(good[k]["stop_time"].max()))
    return dict(units=units, trials=good, notes=notes, duration=float(np.ceil(last * 10) / 10))


# ---------------------------------------------------------------- conditions
def groupings(rec):
    """Ways the trials can be sorted into conditions."""
    out = []
    for t, c in rec["trials"].items():
        nice = t.replace("_presentations", "").replace("_", " ")
        for k, v in c.items():
            if k in ("start_time", "stop_time", "timeseries", "tags"):
                continue
            keep = np.isfinite(v) if v.dtype.kind == "f" else np.array([bool(x) and x != "null" for x in v])
            vals, count = np.unique(v[keep].astype(float) if v.dtype.kind == "f" else v[keep].astype(str), return_counts=True)
            if 2 <= len(vals) <= 40 and np.median(count) >= 3:
                likely = next((i for i, w in enumerate(_LIKELY) if w in k.lower()), len(_LIKELY))
                out.append((likely, dict(id=f"{t}/{k}", label=f"{nice}: {k.replace('_', ' ')}", conditions=len(vals))))
        out.append((99, dict(id=f"{t}/", label=f"{nice}: all together", conditions=1)))
    return [g for _, g in sorted(out, key=lambda p: p[0])]


def events(rec, group):
    """Trials for one grouping: start, stop, cond (index), labels, and angles in degrees if the condition is a direction."""
    table, col = group.split("/", 1)
    t = rec["trials"][table]
    n = len(t["start_time"])
    keep, cond, labels, angle, title = np.ones(n, bool), np.zeros(n, int), ["All trials"], None, ""
    if col:
        v, title = t[col], col.replace("_", " ")
        if v.dtype.kind == "f":
            keep = np.isfinite(v)
            vals, c = np.unique(v[keep], return_inverse=True)
            labels = [f"{x:g}" for x in vals]
            if re.search(r"direction|orientation|angle", col.lower()) and 0 <= vals.min() and vals.max() <= 360 and len(vals) >= 4:
                angle, labels = vals, [f"{x:g}°" for x in vals]
        else:
            keep = np.array([bool(x) and x != "null" for x in v])
            vals, c = np.unique(v[keep].astype(str), return_inverse=True)
            labels = list(vals)
        cond = c.reshape(-1)
    start, stop = t["start_time"][keep], t["stop_time"][keep]
    order = np.argsort(start, kind="stable")
    return dict(start=start[order], stop=stop[order], cond=cond[order], labels=labels, angle=angle, title=title,
                orientation="orientation" in col.lower() or (angle is not None and angle.max() < 180))


# --------------------------------------------------------------- one neuron
def spike_shape(w, fs):
    """Trough-to-peak time in ms (None if it can't be measured)."""
    if w is None or not fs or not np.isfinite(w).all():
        return None
    w = w - np.median(w[:max(3, len(w) // 10)])
    k = int(np.argmin(w))
    if -w[k] < np.ptp(w) * 0.3 or k >= len(w) - 3:
        return None
    return float(np.argmax(w[k:]) / fs * 1e3)


def metrics(u, duration):
    s = u["spikes"]
    gaps = np.diff(s)
    both = gaps[:-1] + gaps[1:]
    local = 3 * np.mean(((gaps[:-1] - gaps[1:]) / both)[both > 0] ** 2) if len(gaps) > 2 else np.nan
    return dict(rate=len(s) / duration, short=float((gaps < REFRACTORY).mean()), lv=float(local),
                cv=float(gaps.std() / gaps.mean()), width=spike_shape(u["wave"], u["wave_fs"]))


def binned(rec, bins):
    """Every neuron's rate over time (Hz), [neurons, bins]."""
    d = rec["duration"]
    return np.stack([np.histogram(u["spikes"], bins, (0, d))[0] for u in rec["units"]]).astype(np.float32) * (bins / d)


def smooth(x, sd):
    """Gaussian smoothing along the last axis, sd in samples, edges corrected."""
    if sd <= 0:
        return x
    k = np.arange(-int(4 * sd + 1), int(4 * sd + 1) + 1)
    g = np.exp(-0.5 * (k / sd) ** 2)
    n = x.shape[-1]
    f = lambda v: np.convolve(v, g)[len(k) // 2:len(k) // 2 + n]
    norm = f(np.ones(n))
    return np.apply_along_axis(f, -1, x) / norm


def counts_between(s, a, b):
    return np.searchsorted(s, b) - np.searchsorted(s, a)


def aligned(s, start, pre, post, step):
    """Spike counts around each event, [events, bins]."""
    edges = np.arange(int(round((pre + post) / step)) + 1) * step - pre
    return np.diff(np.searchsorted(s, start[:, None] + edges[None]), axis=1), edges


def bootstrap(x, rng, reps=400):
    """95% interval for the mean over rows of x, by resampling trials."""
    n = len(x)
    if n < 3:
        return None
    w = rng.multinomial(n, np.full(n, 1 / n), reps) / n
    return np.percentile(w @ x, [2.5, 97.5], axis=0)


def response(rec, unit, group, step=0.02, pre=None, post=None):
    """One neuron's average response to every condition, with intervals from resampling trials."""
    ev = events(rec, group)
    s = rec["units"][unit]["spikes"]
    length = float(np.median(ev["stop"] - ev["start"]))
    gap = np.diff(ev["start"])
    room = float(np.median(gap)) - length if len(gap) else 0.5
    pre = pre or float(np.clip(room if room > 0.05 else length * 0.3, 0.1, max(0.3 * length, 0.25)))
    post = post or min(length + max(pre, 0.1), 10.0)
    step = max(step, (pre + post) / 600)
    c, edges = aligned(s, ev["start"], pre, post, step)
    rng = np.random.default_rng(0)
    k = len(ev["labels"])
    mean = np.zeros((k, c.shape[1]))
    lo, hi = np.full_like(mean, np.nan), np.full_like(mean, np.nan)
    for i in range(k):
        x = c[ev["cond"] == i] / step
        mean[i] = x.mean(0)
        b = bootstrap(x, rng)
        if b is not None:
            lo[i], hi[i] = b
    return dict(mean=mean, lo=lo, hi=hi, times=(edges[:-1] + edges[1:]) / 2, step=step, pre=pre, post=post, length=length,
                trials=np.bincount(ev["cond"], minlength=k))


# ------------------------------------------------------------------- tuning
def _f_stat(x, onehot, per):
    """One-way ANOVA F for every column of x. onehot: [conditions, trials]."""
    m = onehot @ x / per[:, None]
    between = (per[:, None] * (m - x.mean(0)) ** 2).sum(0)
    within = ((x - x.mean(0)) ** 2).sum(0) - between
    return between / np.maximum(within, 1e-12) * (len(x) - len(per)) / max(len(per) - 1, 1)


def tuning(rec, group, reps=500):
    """Does each neuron's rate depend on the condition? Shuffles the labels to find out."""
    ev = events(rec, group)
    k = len(ev["labels"])
    length = ev["stop"] - ev["start"]
    x = np.stack([counts_between(u["spikes"], ev["start"], ev["stop"]) / length for u in rec["units"]], 1).astype(float)
    pre = np.minimum(0.5, np.maximum(np.r_[ev["start"][0], ev["start"][1:] - ev["stop"][:-1]], 0))
    ok = pre > 0.05
    base = np.stack([(counts_between(u["spikes"], ev["start"][ok] - pre[ok], ev["start"][ok]) / pre[ok]).mean() if ok.any() else np.nan
                     for u in rec["units"]])
    per = np.bincount(ev["cond"], minlength=k).astype(float)
    hot = (ev["cond"] == np.arange(k)[:, None]).astype(float)
    mean = (hot @ x / per[:, None]).T
    rng = np.random.default_rng(1)
    lo, hi = np.full_like(mean, np.nan), np.full_like(mean, np.nan)
    for i in range(k):
        b = bootstrap(x[ev["cond"] == i], rng)
        if b is not None:
            lo[:, i], hi[:, i] = b
    out = dict(mean=mean, lo=lo, hi=hi, base=base, best=mean.argmax(1), p=None, q=None, select=None, chance=None)
    if k < 2:
        return out
    pick = None
    if ev["angle"] is not None:
        turn = 2 if ev["orientation"] else 1
        pick = np.exp(1j * np.deg2rad(ev["angle"]) * turn)
        sel = lambda m: np.abs(m @ pick) / np.maximum(m.sum(1), 1e-9)
    else:
        sel = lambda m: (m.max(1) - m.min(1)) / np.maximum(m.max(1) + m.min(1), 1e-9)
    f = _f_stat(x, hot, per)
    more, by_chance = np.ones(len(f)), []
    for _ in range(reps):
        h = hot[:, rng.permutation(len(x))]
        more += _f_stat(x, h, per) >= f - 1e-9
        by_chance.append(sel((h @ x / per[:, None]).T))
    from .connect import fdr
    p = more / (reps + 1)
    out.update(p=p, q=fdr(p), select=sel(mean), chance=np.percentile(by_chance, 95, axis=0))
    return out


# --------------------------------------------------------------- population
def population_path(rec, group, step=0.02, width=0.04):
    """The whole population's average response to each condition, squeezed into three dimensions (PCA).

    Fitted on half the trials and checked on the other half, so noise can't pass as structure.
    """
    ev = events(rec, group)
    k = len(ev["labels"])
    r = response(rec, 0, group, step)
    pre, post, step = r["pre"], r["post"], r["step"]
    half = np.zeros(len(ev["cond"]), int)
    for i in range(k):
        j = np.flatnonzero(ev["cond"] == i)
        half[j[1::2]] = 1
    avg = np.zeros((2, len(rec["units"]), k, int(round((pre + post) / step))))
    for n, u in enumerate(rec["units"]):
        c, _ = aligned(u["spikes"], ev["start"], pre, post, step)
        for h in (0, 1):
            for i in range(k):
                sel = (ev["cond"] == i) & (half == h)
                if sel.any():
                    avg[h, n, i] = c[sel].mean(0) / step
    avg = smooth(avg, width / step)
    scale = 5 + np.ptp(avg.mean(0).reshape(len(avg[0]), -1), axis=1)     # so a few busy neurons don't dominate
    x = (avg / scale[None, :, None, None]).reshape(2, len(scale), -1)
    x = x - x.mean(-1, keepdims=True)
    full = x.mean(0)
    dims = min(3, len(scale))
    u_, s, _ = np.linalg.svd(full, full_matrices=False)
    path = (u_[:, :dims].T @ full)
    path *= np.sign(path[np.arange(dims), np.abs(path).argmax(1)])[:, None]
    a = np.linalg.svd(x[0], full_matrices=False)[0][:, :dims]
    pa, pb = a.T @ x[0], a.T @ x[1]
    agree = [float(np.corrcoef(p, q)[0, 1]) for p, q in zip(pa, pb)] if min(np.bincount(ev["cond"])) >= 2 else None
    # How far noise alone moves each path: half the difference between two halves of the trials
    noise = apart = None
    if agree:
        wobble = (u_[:, :dims].T @ (x[0] - x[1]) / 2).reshape(dims, k, -1)
        noise = np.sqrt((wobble ** 2).mean((0, 2)))
        on, off = int(pre / step), int((pre + r["length"]) / step) + 1
        p3 = path.reshape(dims, k, -1)[:, :, on:off]
        apart = [float(np.sqrt(((p3[:, i] - p3[:, j]) ** 2).sum(0).mean() / (dims * (noise[i] ** 2 + noise[j] ** 2) + 1e-12))) for i in range(k) for j in range(i)]
    if dims < 3:
        path = np.vstack([path, np.zeros((3 - dims, path.shape[1]))])
    return dict(path=path.reshape(3, k, -1), explained=(s ** 2 / (s ** 2).sum())[:dims], agree=agree, noise=noise, apart=apart, pre=pre, length=r["length"], step=step)


# --------------------------------------------------------------------- pairs
def correlogram(a, b, step=0.0005, half=0.025):
    """Counts of b's spikes at each delay from a's spikes. Bins are centred on zero."""
    n = int(round(half / step))
    edges = (np.arange(2 * n + 2) - n - 0.5) * step
    lo, hi = np.searchsorted(b, a + edges[0]), np.searchsorted(b, a + edges[-1])
    out = np.zeros(2 * n + 1, int)
    for shift in range(int((hi - lo).max()) if len(a) else 0):
        ok = lo + shift < hi
        d = b[lo[ok] + shift] - a[ok]
        if a is b:
            d = d[d != 0]
        out += np.histogram(d, edges)[0]
    return out, (np.arange(2 * n + 1) - n) * step


# ------------------------------------------------------------------- sample
def make_sample(seed=5, reps=20):
    """A made-up probe recording in visual cortex: 48 neurons, gratings moving in 8 directions.

    Known truths, so the analysis can be checked, are returned under "truth".
    """
    rng = np.random.default_rng(seed)
    n = 48
    depth = np.sort(rng.uniform(40, 1180, n))
    layer = np.select([depth < 330, depth < 500, depth < 760], ["Layer 2/3", "Layer 4", "Layer 5"], "Layer 6")
    fast = np.zeros(n, bool)
    fast[rng.choice(n, 11, replace=False)] = True
    angles = np.repeat(np.arange(8) * 45.0, reps)
    cond = angles[rng.permutation(len(angles))]
    gap = rng.uniform(0.6, 0.8, len(cond))
    start = 2.0 + np.cumsum(np.r_[0, 1.0 + gap[:-1]])
    stop = start + 1.0
    T = float(np.ceil(stop[-1] + 2))
    # slow shared ups and downs in excitability
    m = int(T / 0.1) + 2
    slow = smooth(rng.standard_normal(m), 12)
    slow /= slow.std()
    grid = np.arange(m) * 0.1
    tuned = ~fast & (rng.random(n) < 0.72) | fast & (rng.random(n) < 0.3)
    pref = rng.integers(0, 8, n) * 45.0
    twoway = rng.random(n) < 0.5
    trial = np.searchsorted(start, np.arange(0, T, 0.001), side="right") - 1
    clock = np.arange(0, T, 0.001)
    since = np.where(trial >= 0, clock - start[np.maximum(trial, 0)], 9.0)
    shown = np.where(trial >= 0, cond[np.maximum(trial, 0)], 0.0)
    units, wfs = [], 30000.0
    tw = (np.arange(60) - 20) / wfs * 1e3
    phase = 2 * np.pi * np.cumsum(28 + 3 * smooth(rng.standard_normal(len(clock)), 400) * 20) * 0.001
    for i in range(n):
        base = rng.uniform(5, 14) if fast[i] else rng.uniform(0.8, 5)
        gain = rng.uniform(12, 26) if fast[i] else rng.uniform(9, 30)
        d = np.deg2rad(shown - pref[i])
        bump = np.exp(2.6 * (np.cos(d) - 1)) + (0.55 * np.exp(2.6 * (-np.cos(d) - 1)) if twoway[i] else 0)
        drive = gain * (bump if tuned[i] else 0.35)
        lag = 0.045 + 0.02 * rng.random()
        rise = np.where((since > lag) & (since < 1.0 + lag), 0.55 + 0.9 * np.exp(-np.maximum(since - lag, 0) / 0.09), 0)
        rate = (base + drive * rise) * np.exp(0.22 * np.interp(clock, grid, slow))
        if fast[i]:
            rate = rate * (1 + 0.65 * np.cos(phase))
        s = clock[rng.random(len(clock)) < 1 - np.exp(-rate * 0.001)]
        units.append(s + rng.uniform(0, 0.001, len(s)))
    refractory = lambda s, r=0.0022: s[np.r_[True, np.diff(s) > r]]
    units = [refractory(np.sort(s)) for s in units]
    slowcells = np.flatnonzero(~fast)
    burst = [int(k) for k in rng.choice(slowcells, 5, replace=False)]
    for k in burst:
        s = units[k]
        extra = s[rng.random(len(s)) < 0.35]
        units[k] = refractory(np.sort(np.r_[s, extra + rng.uniform(0.003, 0.006, len(extra))]))
    # direct connections: a -> b excites, c -> d suppresses
    size = lambda k: len(units[k])
    free = [int(k) for k in slowcells if k not in burst]
    busy = sorted(free, key=size, reverse=True)
    fs_ = sorted((int(k) for k in np.flatnonzero(fast)), key=size, reverse=True)
    excite = [(busy[0], fs_[3], 0.16), (busy[1], busy[4], 0.10), (busy[2], fs_[4], 0.12)]
    suppress = [(fs_[0], busy[3], 0.75), (fs_[1], fs_[2], 0.6)]
    for a, b, p in excite:
        s = units[a][rng.random(size(a)) < p]
        units[b] = refractory(np.sort(np.r_[units[b], s + rng.normal(0.0021, 0.0003, len(s))]))
    for a, b, p in suppress:
        t = units[b]
        j = np.searchsorted(units[a], t) - 1
        d = np.where(j >= 0, t - units[a][np.maximum(j, 0)], 1.0)
        units[b] = t[~((d > 0.0012) & (d < 0.0055) & (rng.random(len(t)) < p))]
    dirty = next(k for k in free if k not in {x for q in excite + suppress for x in q[:2]})
    other = rng.uniform(0, T, int(0.6 * size(dirty)))
    units[dirty] = np.sort(np.r_[units[dirty], other])     # two neurons mistaken for one
    out = []
    for i, s in enumerate(units):
        width = rng.uniform(0.17, 0.30) if fast[i] else rng.uniform(0.5, 0.85)
        amp = rng.uniform(60, 190)
        w = -np.exp(-(tw / (0.09 if fast[i] else 0.13)) ** 2) + (0.42 if fast[i] else 0.3) * np.exp(-((tw - width) / (0.13 if fast[i] else 0.3)) ** 2)
        out.append(dict(name=f"Unit {i + 1}", spikes=s[(s > 0) & (s < T)], area=str(layer[i]), depth=float(depth[i]), quality="",
                        wave=amp * w, wave_sd=np.full(60, 9.0 + 0.06 * amp), wave_fs=wfs))
    rec = finish(out, dict(gratings=dict(start_time=start, stop_time=stop, direction=cond)), [])
    rec["duration"] = T
    rec["truth"] = dict(fast=fast, tuned=tuned, pref=pref, twoway=twoway, burst=burst, dirty=dirty,
                        excite=[q[:2] for q in excite], suppress=[q[:2] for q in suppress])
    return rec
