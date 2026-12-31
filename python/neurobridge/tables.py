"""Turns a recording into a table for machine learning: one row for each trial, one column for each input. Nothing here learns anything."""
import json

import numpy as np

from . import neurons

WHAT = ("rates", "eeg_power", "eeg_level", "fmri")
LONGEST = 30.0
BANDS = [("Delta", 1, 4), ("Theta", 4, 8), ("Alpha", 8, 13), ("Beta", 13, 30), ("Gamma", 30, 45)]


def _kinds(cond, labels, kinds):
    """Which trials to keep, and what each one is. kinds: names in the order to use, or None for all of them."""
    names = [k for k in (kinds or labels) if k in labels]
    if len(names) < 2:
        raise ValueError("Choose at least two kinds to tell apart.")
    number = {labels.index(k): i for i, k in enumerate(names)}
    y = np.array([number.get(int(c), -1) for c in cond])
    return y >= 0, y, names


def _window(win, longest=LONGEST):
    a, b = float(win[0]), float(win[1])
    if not (-longest <= a < b <= longest):
        raise ValueError("The window has to start before it ends, and stay within 30 seconds of the start of each trial.")
    return a, b


def make(s, source, kinds=None):
    """s: the Session. source: what, win ([from, to] in seconds after each trial starts, or None for the usual), settings.

    Gives x [trials, inputs], names, y, labels, start, stop, notes, and `through`: [trials, inputs, moments] with their times."""
    key = ("learn", json.dumps([source, kinds], sort_keys=True))
    if key in s._parts:
        return s._parts[key]
    what, p, notes = source["what"], s._used(source.get("settings")), []
    if what not in WHAT:
        raise ValueError(f"There is no table called {what}.")
    q = dict(rates=_rates, eeg_power=_eeg, eeg_level=_eeg, fmri=_fmri)[what](s, p, source, kinds, notes)
    o = np.argsort(q["start"], kind="stable")
    for k in ("x", "y", "start", "stop", "through"):
        if q.get(k) is not None:
            q[k] = q[k][o]
    q.update(notes=notes, what=what, unit=dict(rates="spikes/s", eeg_power="dB", eeg_level="µV", fmri="SD")[what])
    for k in [k for k in s._parts if k[0] == "learn"][:-7]:
        del s._parts[k]
    s._parts[key] = q
    return q


def _rates(s, p, source, kinds, notes):
    if not s.neu:
        raise ValueError("This needs a neuron recording.")
    rec = s._part("neu", p).rec
    if not rec["trials"]:
        raise ValueError("This recording has no trials to learn from.")
    ev = neurons.events(rec, p["group"] or neurons.groupings(rec)[0]["id"])
    keep, y, labels = _kinds(ev["cond"], ev["labels"], kinds)
    start, stop = ev["start"][keep], ev["stop"][keep]
    # Two copies of one neuron aren't two pieces of evidence, so only the busier copy stays
    out = {(a if len(rec["units"][a]["spikes"]) < len(rec["units"][b]["spikes"]) else b) for a, b, *_ in rec.get("twins") or []}
    use = [i for i in range(len(rec["units"])) if i not in out]
    if out:
        notes.append(f"Left out {', '.join(rec['units'][i]['name'] for i in sorted(out))}, which may be the same neuron as another one listed.")
    typical = float(np.median(stop - start))
    a, b = _window(source["win"]) if source.get("win") else (0.0, min(typical, LONGEST))
    step = rec.get("step")
    if step and step * 20 > b - a:
        notes.append(f"This file's clock only ticks every {step * 1e3:g} ms, which is coarse for a window of {(b - a) * 1e3:g} ms.")
    count = lambda lo, hi: np.stack([np.searchsorted(rec["units"][i]["spikes"], start + hi) - np.searchsorted(rec["units"][i]["spikes"], start + lo) for i in use], 1) / (hi - lo)
    wide = 0.1
    at = np.arange(-0.2, max(min(typical + 0.3, 1.5), 0.4), 0.05)
    if step and step * 20 > wide:
        notes.append(f"Its clock is also too coarse for “Over time”, which uses steps of {wide * 1e3:g} ms.")
    through = np.stack([count(t - wide / 2, t + wide / 2) for t in at], 2).astype(float)
    return dict(x=count(a, b).astype(float), names=[rec["units"][i]["name"] for i in use], y=y[keep], labels=labels, start=start, stop=np.maximum(stop, start + b), win=(a, b), through=through, times=at, wide=wide)


def _eeg(s, p, source, kinds, notes):
    q, e = s._part("erp", p), s.eeg
    labels = q.out["labels"]
    keep, y, labels = _kinds(q.trials["cond"], labels, kinds)
    at = np.asarray(q.at)[keep]
    if p["ev_reject"] and q.out["dropped"].sum():
        notes.append(f"{int(q.out['dropped'].sum())} trials with big swings were left out, as in EEG after events.")
    t, x = q.trials["t"], q.trials["e"][keep]
    a, b = _window(source["win"]) if source.get("win") else (0.1, min(0.6, q.win[1]))
    if a < q.win[0] - 1e-9 or b > q.win[1] + 1e-9:
        raise ValueError(f"The window has to stay inside the time around each event: {q.win[0]:g} to {q.win[1]:g} seconds. You can change that under Events in the side panel.")
    k = (t >= a) & (t < b)
    if k.sum() < 4:
        raise ValueError("That window is too short for this EEG.")
    if source["what"] == "eeg_level":
        X, names = x[:, :, k].mean(-1), list(e["names"])
    else:
        z = x[:, :, k]
        n = z.shape[-1]
        f = np.fft.rfftfreq(max(n, int(e["fs"])), 1 / e["fs"])
        pw = np.abs(np.fft.rfft((z - z.mean(-1, keepdims=True)) * np.hanning(n), len(f) * 2 - 2)) ** 2
        bands = [(g, lo, hi) for g, lo, hi in BANDS if hi <= e["fs"] / 2 and lo * (b - a) >= 1.0]
        if not bands:
            raise ValueError("That window is too short to hold one turn of any rhythm. Make it longer.")
        if len(bands) < len(BANDS):
            notes.append("Rhythms slower than one turn in the window were left out.")
        X = np.concatenate([10 * np.log10(pw[:, :, (f >= lo) & (f < hi)].mean(-1) + 1e-12) for _, lo, hi in bands], 1)
        names = [f"{c} {g}" for g, _, _ in bands for c in e["names"]]
    if source.get("settings", {}).get("mend"):
        notes.append("The cleanup looked at the whole recording, though never at the kinds of trial.")
    step = max(1, len(t) // 40)
    m = len(t) // step
    through = x[:, :, :m * step].reshape(len(x), x.shape[1], m, step).mean(-1)
    return dict(x=X, names=names, y=y[keep], labels=labels, start=at, stop=at + max(b, q.win[1]), win=(a, b), through=through, times=t[:m * step].reshape(m, step).mean(-1), wide=step / e["fs"])


def _fmri(s, p, source, kinds, notes):
    if not s.fmri:
        raise ValueError("This needs an fMRI scan.")
    ev, f = s._part("ev", p).ev, s._part("fmri", p)
    keep, y, labels = _kinds(ev["cond"], ev["labels"], kinds)
    tr, ts, t0 = s.fmri["tr"], np.asarray(f.out["ts"], float), f.out["t0"]
    a, b = _window(source["win"]) if source.get("win") else (4.0, 8.0)
    start = np.asarray(ev["start"], float)
    n = ts.shape[1]
    mean = lambda lo, hi: np.stack([ts[:, slice(*np.clip(np.r_[np.ceil((t + lo - t0) / tr - 1e-9), np.ceil((t + hi - t0) / tr - 1e-9)].astype(int), 0, n))].mean(1) if (t + hi - t0) / tr <= n and (t + lo - t0) / tr >= 0 else np.full(len(ts), np.nan) for t in start])
    with np.errstate(invalid="ignore"):
        x = mean(a, max(b, a + tr * 1.01))
    ok = keep & np.isfinite(x).all(1)
    if ok.sum() < keep.sum():
        notes.append(f"{int(keep.sum() - ok.sum())} trials too close to the start or end of the scan were left out.")
    if len(start) > 1 and np.median(np.diff(np.sort(start))) < 10:
        notes.append("Trials come faster than the slow blood response fades, so each one still holds some of the one before.")
    lags = np.arange(-1, int(np.ceil(16 / tr))) * tr
    ok &= np.isfinite(mean(lags[0], lags[0] + tr * 1.01)).all(1) & np.isfinite(mean(lags[-1], lags[-1] + tr * 1.01)).all(1)
    through = np.stack([mean(t, t + tr * 1.01) for t in lags], 2)[ok]
    return dict(x=x[ok], names=list(s.fmri["names"]), y=y[ok], labels=labels, start=start[ok], stop=start[ok] + b, win=(a, b), through=through, times=lags, wide=tr)


def cells(s, p):
    """One row for each neuron: how it fires, whatever the trials."""
    r, rec = s._part("neu", p).out, s._part("neu", p).rec
    out = {b if len(rec["units"][a]["spikes"]) >= len(rec["units"][b]["spikes"]) else a for a, b, *_ in rec.get("twins") or []}
    col = {"firing rate (log)": np.log10(np.maximum(np.array(r["rate"], float), 1e-3)), "unevenness (CV)": np.array(r["cv"], float), "local unevenness (LV)": np.array(r["lv"], float), "spike width": np.array(r["width"], float)}
    use = {k: v for k, v in col.items() if np.isfinite(v).mean() > 0.8}
    ok = np.isfinite(np.stack(list(use.values()))).all(0) & ~np.isin(np.arange(len(rec["units"])), list(out))
    return np.stack([v[ok] for v in use.values()], 1), list(use), np.flatnonzero(ok)
