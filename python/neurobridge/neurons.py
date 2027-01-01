"""Single-neuron recordings: reading them, describing them, and testing them.

A recording is a dict: units (a list of dicts with sorted spike times in
seconds), duration, trials (tables of start, stop and condition columns).
"""
import csv
import io
import re
import numpy as np
from . import lfp

REFRACTORY = 0.0015     # a neuron can't fire twice in 1.5 ms
_STEPS = (1e-3, 5e-4, 2e-4, 1e-4, 1 / 20000, 1 / 24000, 1 / 24414.0625, 1 / 25000, 1 / 30000, 1 / 32000)     # clocks that recordings use
_LIKELY = ("direction", "orientation", "stim", "condition", "contrast", "frequency", "image", "type", "choice")
_FEW = 5     # a kind of trial seen fewer times than this can't be compared with the others
_EXTRA = ("photo", "opto", "laser")     # done to the animal, so rarely the first question
_NOTES = ("split", "outlier", "include", "good", "valid", "bad", "held", "version", "iti", "session", "directory", "rep_num", "index")     # about the trial table itself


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
    if x.ndim == 2 and x.shape[1] == 1:
        x = x[:, 0]
    if x.dtype.kind == "b":
        return np.where(x, "yes", "no").astype(object)
    if x.dtype.kind in "iufb":
        return x.astype(float)
    return np.array([_text(v) for v in x], dtype=object)


def _place(text):
    """Some files pack a whole description into the area, such as "brain_region: ALM; cortical_layer: 5". Keep the useful part."""
    got = {k.lower(): v.strip() for k, v in re.findall(r"([A-Za-z_]+)\"?\s*:\s*\"?([^;,\"}]+)", text)}
    region = next((v for k, v in got.items() if re.search(r"region|area", k) and "sub" not in k), None)
    if not region:
        return text
    layer = next((v for k, v in got.items() if "layer" in k), "N/A")
    return region if layer.upper() in ("N/A", "NA", "") else f"{region}, layer {layer}"


def _tallest(u):
    """Files like the Allen Institute's keep one row for each neuron and electrode. This takes each neuron's tallest. [neurons, samples] or None."""
    w, end = u["waveform_mean"], u["waveform_mean_index"][()].astype(int)
    if w.ndim != 2 or not len(end) or end[-1] != len(w):
        return None
    out = np.full((len(end), w.shape[1]), np.nan)
    for k, (a, b) in enumerate(zip(np.r_[0, end[:-1]], end)):
        if b > a:
            q = w[a:b].astype(float)
            out[k] = q[np.nan_to_num(np.ptp(q, axis=1)).argmax()]
    return out if np.isfinite(out).all() else None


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
        cols = {k: _column(u[k]) for k in ("quality", "KSLabel", "ks_label", "phy_annotations", "location", "unit_name", "depth", "cluster_depths", "cluster_depth", "cluster_id", "id", "sampling_rate")
                if k in u and u[k].shape in ((n,), (n, 1))}
        area, depth = cols.get("location"), next((cols[k] for k in ("depth", "cluster_depths", "cluster_depth") if k in cols and cols[k].dtype.kind == "f"), None)
        good = next((cols[k] for k in ("quality", "KSLabel", "ks_label") if k in cols), None)
        if good is None and "phy_annotations" in cols:
            good = np.array([{0: "noise", 1: "mua", 2: "good", 3: "unsorted"}.get(int(v), "") if np.isfinite(v) else "" for v in cols["phy_annotations"]], dtype=object)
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
        probe = _column(e["group_name"])[pick] if pick is not None and len(pick) == n and "group_name" in e and pick.max() < len(e["group_name"]) else None
        name = cols.get("unit_name")
        if name is None:
            ids = cols.get("id", np.arange(n))
            name = [f"Unit {int(i)}" for i in ids] if getattr(ids, "dtype", np.dtype(object)).kind == "f" else list(ids)
        wave, sd, rate, scale = None, None, None, None
        many = _tallest(u) if "waveform_mean_index" in u and len(u["waveform_mean_index"]) == n else None
        if many is not None or "waveform_mean" in u and len(u["waveform_mean"]) == n:
            w = u["waveform_mean"] if many is None else many
            if w.ndim in (2, 3) and w.size < 5e7:
                sd = None
                if many is None:
                    sd = u["waveform_sd"][()].astype(float) if "waveform_sd" in u and u["waveform_sd"].shape == w.shape else None
                    w = w[()].astype(float)
                if w.ndim == 3:   # keep each neuron's largest channel
                    best = np.ptp(w, axis=1).argmax(1)
                    w = w[np.arange(n), :, best]
                    sd = sd[np.arange(n), :, best] if sd is not None else None
                wave = w
                # The format says volts, but many files store microvolts or no unit at all. Real spikes are tens to hundreds of microvolts.
                tall = float(np.nanmedian(np.ptp(w, axis=1)))
                if 2e-6 < tall < 0.01 and "volt" in _text(u["waveform_mean"].attrs.get("unit", "volts")).lower():
                    wave, sd, scale = w * 1e6, sd * 1e6 if sd is not None else None, "µV"
                elif 10 <= tall < 10000:
                    scale = "µV"
            r = u["waveform_mean"].attrs.get("sampling_rate")
            if r is None and "sampling_rate" in cols and cols["sampling_rate"].dtype.kind == "f" and len(set(cols["sampling_rate"])) == 1:
                r = cols["sampling_rate"][0]
            rate = float(r) if r is not None and np.isfinite(r) and r > 0 else None
        units = [dict(name=str(name[i]), spikes=np.sort(spikes[begin[i]:end[i]]),
                      area=_place(str(area[i])) if area is not None else "", depth=float(depth[i]) if depth is not None and np.isfinite(depth[i]) else None,
                      quality=_text(good[i]) if good is not None else "", wave_unit=scale,
                      row=int(pick[i]) if pick is not None and len(pick) == n else None, probe=str(probe[i]) if probe is not None else None, wave=wave[i] if wave is not None else None, wave_sd=sd[i] if sd is not None else None, wave_fs=rate)
                 for i in range(n)]
        mixed = sum(bool(re.search(r"mua|multi|noise", q["quality"].lower())) for q in units)
        if mixed:
            notes.append(f"{mixed} of {n} neurons are marked in the file as noise or as several neurons mixed together. They're still shown, so check before relying on one.")
        if "obs_intervals" in u and "obs_intervals_index" in u and n:
            o = u["obs_intervals"][:int(u["obs_intervals_index"][0])]
            seen, whole = float((o[:, 1] - o[:, 0]).sum()), float(o[:, 1].max() - o[:, 0].min()) if len(o) else 0.0
            if whole and seen < 0.95 * whole:
                notes.append(f"The neurons were only watched for {seen / whole:.0%} of the recording. Rates here are averages over all of it, so they read low.")
        trials = {}
        for k, g in (h["intervals"].items() if "intervals" in h else ()):
            if k in ("epochs", "invalid_times") or "start_time" not in g or not len(g["start_time"]):
                continue
            c = {q: _column(d) for q, d in g.items() if hasattr(d, "ndim") and d.ndim == 1 and len(d) == len(g["start_time"]) and not q.endswith("_index") and d.dtype.kind in "iufbSO" and q != "id"}
            trials[k] = c
        g = lfp.find(h)
        waves = lfp.read(g, e, notes) if g is not None else None
    rec = finish(units, trials, notes)
    if waves:
        waves["start"] -= rec["shift"]
        rec["lfp"] = waves
    return rec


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


def time_step(units):
    """The clock step spike times were stored in, in seconds, or None if they don't sit on one we know.

    It matters for fine timing: times rounded to 1 ms leave every other half-millisecond bar empty.
    """
    s = np.concatenate([u["spikes"][:2000] for u in units[:40]])
    s = s - units[0]["spikes"][0]
    for step in _STEPS:
        k = s / step
        if (np.abs(k - np.round(k)) * step < 1.1e-6).mean() > 0.995:
            return step
    return None


def _apart(a, b, um=200.0):
    """Too far from each other for one neuron to reach both: this many micrometres along a probe, or on two probes in different brain areas.

    Different groups alone prove nothing, because some files call each shank of one probe a group, and shanks can share a neuron."""
    if a.get("depth") is not None and b.get("depth") is not None and abs(a["depth"] - b["depth"]) > um:
        return True
    return bool(a.get("probe") and b.get("probe") and a["probe"] != b["probe"] and a["area"] and b["area"] and a["area"] != b["area"])


def listed_twice(units, within=0.00055, most=1500000):
    """Pairs with too many spikes at the same moment. Returns [a, b, share of the quieter one's spikes, 1 if they're far apart].

    Close together, or when the file doesn't say where they were, that's probably one neuron listed twice. Far apart it can't be: it's
    usually electrical noise that every electrode picked up. In one public recording, 97% of 1,039 such pairs were far apart.
    """
    n = len(units)
    if n < 2:
        return []
    t, who = np.concatenate([u["spikes"] for u in units]), np.repeat(np.arange(n), [len(u["spikes"]) for u in units])
    if len(t) > most:      # twenty stretches spread over the recording are plenty
        piece = np.ptp(t) / 20
        some = (t - t.min()) % piece < piece * most / len(t)
        t, who = t[some], who[some]
    o = np.argsort(t, kind="stable")
    t, who = t[o], who[o]
    both = np.zeros(n * n)
    for k in range(1, 60):
        near = np.flatnonzero(t[k:] - t[:-k] <= within)
        if not len(near):
            break
        a, b = who[near], who[near + k]
        both += np.bincount(np.minimum(a, b) * n + np.maximum(a, b), minlength=n * n)
    per = np.bincount(who, minlength=n)
    i, j = np.divmod(np.flatnonzero(both), n)
    keep = (i != j) & (np.minimum(per[i], per[j]) >= 50)
    i, j = i[keep], j[keep]
    share = both[i * n + j] / np.minimum(per[i], per[j])
    luck = 2 * within * np.maximum(per[i], per[j]) / max(np.ptp(t) * min(1, most / sum(len(u["spikes"]) for u in units)), 1e-9)
    out = [[int(a), int(b), float(min(p, 1)), int(_apart(units[a], units[b]))] for a, b, p, q in zip(i, j, share, luck) if p > 0.25 + 2 * q]
    return sorted(out, key=lambda r: -r[2])


def fill_stops(t):
    """Trials with no stop time are taken to last until the next one starts. Returns how many needed it."""
    a, z = t["start_time"], t["stop_time"]
    gap = np.isfinite(a) & ~np.isfinite(z)
    if not gap.any() or np.isfinite(a).sum() < 2:
        return 0
    s = np.unique(a[np.isfinite(a)])
    k = np.searchsorted(s, a[gap], side="right")
    z = z.copy()
    z[gap] = np.where(k < len(s), s[np.minimum(k, len(s) - 1)], a[gap] + np.median(np.diff(s)))
    t["stop_time"] = z
    return int(gap.sum())


def finish(units, trials, notes):
    """Drop what can't be used, and work out the time span."""
    trials = {k: dict(t) for k, t in trials.items()}
    for k, t in trials.items():
        m, nice = fill_stops(t), k.replace("_", " ")
        if m:
            notes.append(f"{m} of {len(t['start_time'])} rows in “{nice}” have no stop time. Each was taken to last until the next one starts.")
        for c, v in t.items():      # rows the file's authors marked as not for use
            bad = re.search(r"outlier|(^|_)bad($|_)", c.lower())
            if (bad or re.search(r"(^|_)(good|valid|included?)($|_)", c.lower())) and not c.endswith("_time"):
                no = np.isin(v.astype(str), ["yes", "1.0", "1", "True"] if bad else ["no", "0.0", "0", "False"]).sum()
                if no:
                    notes.append(f"The file marks {no} of {len(v)} rows in “{nice}” as not for use ({c.replace('_', ' ')}). They're still included here.")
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
    step, shift = time_step(units), 0.0
    first = min(u["spikes"][0] for u in units)
    last = max(u["spikes"][-1] for u in units)
    due = sum(len(u["spikes"]) for u in units) / max(last - first, 1e-9) * first     # spikes we'd have seen by then, had it been recording
    begin = min([first] + [float(np.nanmin(t["start_time"])) for t in trials.values() if np.isfinite(t["start_time"]).any()])
    if first < 0 or (first > 10 and due > 100):    # clocks that don't start near zero
        first = begin if 0 <= first - begin < 60 else first
        if step:
            first = np.floor(first / step) * step
        for u in units:
            u["spikes"] = u["spikes"] - first
        for t in trials.values():
            moments = [c for c, v in t.items() if _is_time(c, v, t)]
            for c in ("start_time", "stop_time", *moments):
                t[c] = t[c] - first
        notes.append(f"Times were shifted by {-first:+.1f} s so the recording starts at zero.")
        last, shift = last - first, first
    if step and step >= 5e-4:
        notes.append(f"Spike times in this file are rounded to {step * 1e3:g} ms, so finer timing can't be seen, and short gaps are only rough.")
    twins = listed_twice(units)
    name = lambda r: f"{units[r[0]]['name']} and {units[r[1]]['name']} ({r[2]:.0%})"
    some = lambda q: ", ".join(name(r) for r in q[:4]) + ("…" if len(q) > 4 else "") + "."
    near, far = [r for r in twins if not r[3]], [r for r in twins if r[3]]
    if near:
        notes.append(f"{len(near)} pair{'s' if len(near) > 1 else ''} share so many spikes that they may be one neuron listed twice: " + some(near))
    if far:
        notes.append(f"{len(far)} pair{'s' if len(far) > 1 else ''} fire at the same moment but sit far apart, so they can't be one neuron. That usually means electrical noise reached both, so check them before relying on them: " + some(far))
    good = {}
    for k, t in trials.items():
        ok = np.isfinite(t["start_time"]) & np.isfinite(t["stop_time"]) & (t["stop_time"] > t["start_time"])
        if ok.sum() >= 5:
            good[k] = {c: v[ok] for c, v in t.items()}
            last = max(last, float(good[k]["stop_time"].max()))
    return dict(units=units, trials=good, notes=notes, duration=float(np.ceil(last * 10) / 10), step=step, twins=twins, shift=float(shift))


def stretch(rec, a, b):
    """The same recording, from a to b seconds, with its clock starting at zero. Only trials that fit inside it are kept."""
    a, b = max(float(a), 0.0), min(float(b), rec["duration"])
    if b - a < 5:
        raise ValueError("This stretch is under 5 seconds, which is too short. Choose a longer one.")
    units = [{**u, "spikes": u["spikes"][slice(*np.searchsorted(u["spikes"], [a, b]))] - a} for u in rec["units"]]
    trials = {}
    for k, t in rec["trials"].items():
        ok = (t["start_time"] >= a) & (t["stop_time"] <= b)
        moments = ["start_time", "stop_time"] + [c for c, v in t.items() if _is_time(c, v, t)]
        trials[k] = {c: v[ok] - a if c in moments else v[ok] for c, v in t.items()}
    return {**rec, "units": units, "trials": trials, "duration": b - a}


def enough(rec, group):
    """Are there trials to work with? A stretch of time may hold only a few, or none."""
    t = rec["trials"].get(group.split("/", 1)[0])
    return t is not None and len(t["start_time"]) >= _FEW and len(events(rec, group)["start"]) >= _FEW


# ---------------------------------------------------------------- conditions
def _is_time(name, v, t):
    """Does this column hold moments inside each trial, on the recording's own clock?"""
    if name in ("start_time", "stop_time") or v.dtype.kind != "f":
        return False
    has = np.isfinite(v) & np.isfinite(t["start_time"]) & np.isfinite(t["stop_time"])
    a, z = t["start_time"][has], t["stop_time"][has]
    return bool(has.sum() >= 5 and np.ptp(a) > 5 * np.median(z - a) and ((v[has] >= a - 1e-6) & (v[has] <= z + 1e-6)).mean() > 0.95)


def lineups(rec):
    """Moments inside the trials, such as a go cue, that trials can be lined up with instead of their start."""
    out = []
    for t, c in rec["trials"].items():
        for k, v in c.items():
            if _is_time(k, v, c):
                has = np.isfinite(v)
                if (np.abs(v[has] - c["start_time"][has]) > 0.002).mean() > 0.5 and (c["stop_time"][has] - v[has] > 0.1).mean() > 0.8:
                    out.append(dict(table=t, id=k, label=re.sub(r"[_ ]times?$", "", k).replace("_", " ")))
    return out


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
                low = k.lower()
                likely = 98 if any(w in low for w in _NOTES) else 90 if any(w in low for w in _EXTRA) else next((i for i, w in enumerate(_LIKELY) if w in low), len(_LIKELY))
                out.append((likely, dict(id=f"{t}/{k}", label=f"{nice}: {k.replace('_', ' ')}", conditions=len(vals))))
        out.append((99, dict(id=f"{t}/", label=f"{nice}: all together", conditions=1)))
    return [g for _, g in sorted(out, key=lambda p: p[0])]


def events(rec, group):
    """Trials for one grouping: start, stop, cond (index), labels, and angles in degrees if the condition is a direction.

    group: "table/column", or "table/column@moment" to line trials up with a moment inside them. Each trial then starts there.
    """
    table, col = group.split("/", 1)
    t, at, left = rec["trials"][table], "", 0
    if "@" in col and col.rsplit("@", 1)[1] in t:
        col, at = col.rsplit("@", 1)
        ok = np.isfinite(t[at]) & (t["stop_time"] - np.where(np.isfinite(t[at]), t[at], 0) > 0.01) & (t[at] >= t["start_time"] - 1e-6)
        left = int((~ok).sum())
        t = {k: v[ok] for k, v in {**t, "start_time": t[at]}.items()}
    n = len(t["start_time"])
    keep, cond, labels, angle, title, rare = np.ones(n, bool), np.zeros(n, int), ["All trials"], None, "", ""
    if col:
        v, title = t[col], col.replace("_", " ")
        known = np.isfinite(v) if v.dtype.kind == "f" else np.array([bool(x) and x != "null" for x in v])
        what, of, many = np.unique(v[known] if v.dtype.kind == "f" else v[known].astype(str), return_inverse=True, return_counts=True)
        if (many >= _FEW).sum() >= 2 and (many < _FEW).any():
            seen = np.flatnonzero(known)
            drop = many[of.reshape(-1)] < _FEW
            rare = ", ".join(f"{x:g}" if v.dtype.kind == "f" else str(x) for x in what[many < _FEW][:4]) + ("…" if (many < _FEW).sum() > 4 else "")
            v = v.copy()
            v[seen[drop]] = np.nan if v.dtype.kind == "f" else ""
        if v.dtype.kind == "f":
            keep = np.isfinite(v)
            vals, c = np.unique(v[keep], return_inverse=True)
            labels = [f"{x:g}" for x in vals]
            if re.search(r"direction|orientation|angle", col.lower()) and 0 <= vals.min() and vals.max() <= 360 and len(vals) >= 4:
                angle, labels = vals, [f"{x:g}°" for x in vals]
        else:
            keep = np.array([bool(x) and x != "null" for x in v])
            vals, c = np.unique(v[keep].astype(str), return_inverse=True)
            labels = [str(x) for x in vals]
        cond = c.reshape(-1)
    start, stop = t["start_time"][keep], t["stop_time"][keep]
    order = np.argsort(start, kind="stable")
    return dict(start=start[order], stop=stop[order], cond=cond[order], labels=labels, angle=angle, title=title,
                at=re.sub(r"[_ ]times?$", "", at).replace("_", " "), left=left, rare=rare, orientation="orientation" in col.lower() or (angle is not None and angle.max() < 180))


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
    if len(s) < 3:      # only in a short stretch of time
        return dict(rate=len(s) / duration, short=np.nan, lv=np.nan, cv=np.nan, width=spike_shape(u["wave"], u["wave_fs"]))
    gaps = np.diff(s)
    both = gaps[:-1] + gaps[1:]
    local = 3 * np.mean(((gaps[:-1] - gaps[1:])[both > 0] / both[both > 0]) ** 2) if len(gaps) > 2 else np.nan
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


def in_runs(cond, per):
    """Do trials of one kind follow each other more often than a random order would give?"""
    luck = float(((per / per.sum()) ** 2).sum())
    return bool((cond[1:] == cond[:-1]).mean() > luck + 2 * np.sqrt(luck * (1 - luck) / max(len(cond) - 1, 1)))


def runs_matter(x, cond, per, rng, reps=200):
    """How much slow drift inflates F when trials of one kind come in runs. 1 means not at all.

    Sliding the labels along the trials keeps their runs but breaks their tie to the neuron. Shuffling breaks both.
    The ratio of the two says how much of F comes from drift meeting runs.
    """
    n, k = len(cond), len(per)
    if n < 20 or not in_runs(cond, per):
        return np.ones(x.shape[1])
    least = max(n // 20, 1)
    hot = lambda c: (c == np.arange(k)[:, None]).astype(float)
    turns = [np.roll(cond, s) for s in np.unique(np.linspace(least, n - least, reps).astype(int))]
    turns = [c for c in turns if (c == cond).mean() < 0.9]       # an order that repeats can slide back onto itself
    if not turns:
        return np.ones(x.shape[1])
    slid = np.mean([_f_stat(x, hot(c), per) for c in turns], axis=0)
    mixed = np.mean([_f_stat(x, hot(rng.permutation(cond)), per) for _ in range(reps)], axis=0)
    return np.maximum(slid / np.maximum(mixed, 1e-9), 1.0)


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
    drift = runs_matter(x, ev["cond"], per, np.random.default_rng(2))
    more, by_chance = np.ones(len(f)), []
    for _ in range(reps):
        h = hot[:, rng.permutation(len(x))]
        more += _f_stat(x, h, per) * drift >= f - 1e-9
        by_chance.append(sel((h @ x / per[:, None]).T))
    from .connect import fdr
    p = more / (reps + 1)
    out.update(p=p, q=fdr(p), select=sel(mean), chance=np.minimum(np.percentile(by_chance, 95, axis=0) * np.sqrt(drift), 1))
    out["runs"] = in_runs(ev["cond"], per)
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
    rec["lfp"] = lfp.make(rec["units"], phase, T)
    rec["truth"] = dict(fast=fast, tuned=tuned, pref=pref, twoway=twoway, burst=burst, dirty=dirty,
                        excite=[q[:2] for q in excite], suppress=[q[:2] for q in suppress])
    return rec
