"""Things that happened during an EEG or fMRI recording: reading them, sorting them, and moving them in time.

Events are kept in the same shape as a neuron recording's trials, {table: {start_time, stop_time, and any
columns that describe them}}, so they are grouped by the same rules (neurons.groupings and neurons.events).
"""
import re
import numpy as np
from . import neurons

_ONSET, _LASTS = ("onset", "start", "start_time", "time"), ("duration", "dur")
_ENDS = ("stop", "stop_time", "end", "offset")
_MOVES = re.compile(r"^(trans|rot)_[xyz]$|^(x|y|z|pitch|roll|yaw)$")


def _numbers(v):
    try:
        return np.array([float(x) if x.lower() not in ("", "n/a", "nan", "none") else np.nan for x in v])
    except ValueError:
        return None


def is_events(head):
    """Does this table list events? BIDS files have onset and duration."""
    low = {h.strip().lower() for h in head}
    return "onset" in low and not low & {"unit"}


def read_event_table(head, rows):
    """A table of events. Times are in seconds. Returns columns, and notes on what was left out."""
    cols = {h.strip(): [r[j] if j < len(r) else "" for r in rows] for j, h in enumerate(head)}
    low = {k.lower(): k for k in cols}
    at = next((low[n] for n in _ONSET if n in low), None)
    start = _numbers(cols[at]) if at else None
    if start is None:
        raise ValueError("The event table needs a number column called onset, in seconds.")
    ends, lasts = (next((low[n] for n in names if n in low), None) for names in (_ENDS, _LASTS))
    length = np.zeros(len(start))
    if lasts and _numbers(cols[lasts]) is not None:
        length = _numbers(cols[lasts])
    elif ends and _numbers(cols[ends]) is not None:
        length = _numbers(cols[ends]) - start
    length = np.where(np.isfinite(length) & (length > 0), length, 0.0)
    keep = np.isfinite(start)
    out = dict(start_time=start[keep], stop_time=(start + length)[keep])
    for k, v in cols.items():
        if k in (at, ends, lasts) or not k:
            continue
        n = _numbers(v)
        # A column of whole numbers with a few values, such as 1 and 2, names kinds of event just as well as words do
        out[k] = n[keep] if n is not None else np.array(["" if x.lower() == "n/a" else x for x in v], dtype=object)[keep]
    lost = int((~keep).sum())
    return out, [f"{lost} event{'s' if lost > 1 else ''} without a start time {'were' if lost > 1 else 'was'} left out."] if lost else []


def from_annotations(found):
    """found: list of (start, duration, text), as read from an EDF+ or BDF+ file."""
    found = sorted(found, key=lambda q: q[0])
    a, d = np.array([q[0] for q in found], float), np.array([q[1] for q in found], float)
    return dict(start_time=a, stop_time=a + d, kind=np.array([q[2] for q in found], dtype=object))


def groupings(tables):
    """Ways to sort events into kinds. The column BIDS uses for it goes first."""
    out = neurons.groupings(dict(trials=tables))
    # A list too short to use goes last, such as the one marker many EEG files start with
    few = lambda g: int(np.isfinite(tables[g["id"].split("/", 1)[0]]["start_time"]).sum()) < neurons._FEW
    first = lambda g: (few(g), g["id"].split("/", 1)[1].lower() not in ("trial_type", "kind"))
    return [dict(g, label=g["label"].replace("all together", "all events together")) for g in sorted(out, key=first)]


def shifted(tables, by):
    """The same events, `by` seconds later. A trigger sent 40 ms before the picture appeared needs +0.04."""
    return {t: {k: v + by if k in ("start_time", "stop_time") else v for k, v in c.items()} for t, c in tables.items()}


def pick(tables, group, by=0.0, span=None):
    """Events of one grouping, in order of time. span: only those that start inside [from, to].

    Kinds with fewer than 5 events in that span are left out and named, as for trials.
    """
    ids = [g["id"] for g in groupings(tables)]
    if not ids:
        raise ValueError("No events are open.")
    group = group if group in ids else ids[0]
    t = shifted(tables, by)[group.split("/", 1)[0]]
    if span:
        ok = (t["start_time"] >= span[0]) & (t["start_time"] < span[1])
        t = {k: v[ok] for k, v in t.items()}
        if ok.sum() < neurons._FEW:
            raise ValueError(f"Only {int(ok.sum())} events happen in this part of the recording. At least {neurons._FEW} are needed.")
    ev = neurons.events(dict(trials={group.split("/", 1)[0]: t}), group)
    if len(ev["start"]) < neurons._FEW:
        raise ValueError(f"Only {len(ev['start'])} events of this kind. At least {neurons._FEW} are needed.")
    if ev["labels"] == ["All trials"]:
        ev["labels"] = ["All events"]
    return dict(ev, group=group)


# ---------------------------------------------------------------- movement
def motion_columns(head):
    """Which columns hold head movement (as fMRIPrep, FSL or SPM name them), or None. Three to six are expected."""
    k = [j for j, h in enumerate(head) if _MOVES.match(h.strip().lower())]
    return k if 3 <= len(k) <= 6 and any(len(head[j].strip()) > 1 for j in k) else None      # x, y and z alone could be anything


def read_motion(head, rows, keep):
    x = [_numbers([r[j] if j < len(r) else "" for r in rows]) for j in keep]
    if any(v is None for v in x):
        raise ValueError("The head movement columns should hold numbers.")
    return dict(x=np.nan_to_num(np.array(x)), names=[head[j].strip() for j in keep])


def read_plain_motion(raw):
    """Six columns of numbers without a header, as in SPM's rp_*.txt and FSL's .par files."""
    try:
        x = np.array([[float(v) for v in line.replace(",", " ").split()] for line in raw.decode("ascii", "replace").splitlines() if line.strip()])
    except ValueError:
        return None
    return dict(x=x.T, names=[f"movement {i + 1}" for i in range(6)]) if x.ndim == 2 and x.shape[1] == 6 and len(x) >= 20 else None
