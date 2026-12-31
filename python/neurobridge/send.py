"""Data in formats other tools read: BrainVision for EEG, BIDS-style tables for events and regions, and plain tables for spikes."""
import numpy as np

BIG = 400_000_000


def _table(head, rows):
    return "\t".join(head) + "\n" + "".join("\t".join(str(v) for v in r) + "\n" for r in rows)


def _n(v):
    return "n/a" if v is None or not np.isfinite(v) else repr(round(float(v), 6))


def _name(t):
    return str(t).replace("\t", " ").replace("\n", " ").replace("\r", " ")


def eeg(s):
    """The recording as it was opened, with nothing filtered, in microvolts. Three files that belong together."""
    e = s.eeg
    x = np.asarray(e["x"], np.float32)
    if x.nbytes > BIG:
        raise ValueError("This EEG is too big to pass on from here. Use your own file, and the script on its own.")
    stem = "neurobridge_eeg"
    head = ["Brain Vision Data Exchange Header File Version 1.0", "; Written by NeuroBridge", "", "[Common Infos]", "Codepage=UTF-8", f"DataFile={stem}.eeg", f"MarkerFile={stem}.vmrk", "DataFormat=BINARY", "DataOrientation=MULTIPLEXED",
            f"NumberOfChannels={len(x)}", f"SamplingInterval={1e6 / e['fs']:.10g}", "", "[Binary Infos]", "BinaryFormat=IEEE_FLOAT_32", "", "[Channel Infos]"]
    head += [f"Ch{i + 1}={_name(c).replace(',', chr(92) + '1')},,1,µV" for i, c in enumerate(e["names"])]
    mark = ["Brain Vision Data Exchange Marker File, Version 1.0", "", "[Common Infos]", "Codepage=UTF-8", f"DataFile={stem}.eeg", "", "[Marker Infos]", "Mk1=New Segment,,1,1,0"]
    return {f"{stem}.vhdr": "\n".join(head) + "\n", f"{stem}.vmrk": "\n".join(mark) + "\n", f"{stem}.eeg": np.frombuffer(x.T.tobytes(), np.uint8)}


def events(s, settings, clock):
    """The chosen kinds of event, as BIDS writes them. clock: "eeg" or "fmri", since they can start at different moments."""
    p = s._used(settings)
    ev = s._part("ev", p).ev
    by = p["offset"] if clock == "eeg" and s.together else 0.0
    return {"events.tsv": _table(["onset", "duration", "trial_type"], [(_n(a + by), _n(b - a), _name(ev["labels"][c])) for a, b, c in zip(ev["start"], ev["stop"], ev["cond"])])}


def fmri(s):
    """Each region's average signal, one row for each image, before any filtering. And where each region is."""
    f = s.fmri
    names = [_name(n) for n in f["names"]]
    xyz = np.asarray(f["xyz"], float).reshape(-1, 3)
    return {"region_signals.tsv": _table(names, [[_n(v) for v in row] for row in np.asarray(f["ts"], float).T]), "regions.tsv": _table(["name", "x", "y", "z"], [(n, *map(_n, q)) for n, q in zip(names, xyz)])}


def spikes(s):
    """unit,time in seconds. NeuroBridge opens this too."""
    out = ["unit,time,area"]
    for u in s.neu["units"]:
        name, area = (str(u[k]).replace('"', "'") for k in ("name", "area"))
        out += [f'"{name}",{t:.6f},"{area}"' for t in u["spikes"]]
    return {"spikes.csv": "\n".join(out) + "\n"}


def trials(s):
    """Every table of trials in the recording, as it came."""
    out = {}
    for k, t in s.neu["trials"].items():
        cols = [c for c in t if np.ndim(t[c]) == 1]
        n = len(t["start_time"])
        out[f"trials_{''.join(c if c.isalnum() else '_' for c in k)}.tsv"] = _table([_name(c) for c in cols], [[_n(t[c][i]) if t[c].dtype.kind == "f" else _name(t[c][i]) for c in cols] for i in range(n)])
    return out
