"""File readers: NIfTI-1 (.nii, .nii.gz), EDF/EDF+/BDF, CSV and TSV."""
import csv
import gzip
import io
import re
import struct
import numpy as np

_TYPES = {2: "u1", 4: "i2", 8: "i4", 16: "f4", 64: "f8", 256: "i1", 512: "u2", 768: "u4"}


class Nifti:
    """data is indexed [t, z, y, x]; affine maps voxel (x, y, z) to mm."""

    def __init__(self, raw):
        if raw[:2] == b"\x1f\x8b":
            raw = gzip.decompress(raw)
        if len(raw) < 352:
            raise ValueError("This file is too short to be a brain scan.")
        end = "<" if struct.unpack("<i", raw[:4])[0] == 348 else ">"
        if struct.unpack(end + "i", raw[:4])[0] != 348:
            raise ValueError("This isn't a NIfTI-1 file. NIfTI-2 and Analyze files aren't supported yet.")
        dim = struct.unpack(end + "8h", raw[40:56])
        code = struct.unpack(end + "h", raw[70:72])[0]
        if code not in _TYPES:
            raise ValueError(f"This scan stores numbers in a format that isn't supported yet (type {code}).")
        pix = struct.unpack(end + "8f", raw[76:108])
        off, slope, inter = struct.unpack(end + "3f", raw[108:120])
        shape = [max(d, 1) for d in dim[1:5]] if dim[0] >= 4 else [max(d, 1) for d in dim[1:4]] + [1]
        for extra in dim[5:1 + max(dim[0], 0)]:
            if extra > 1:
                raise ValueError("Scans with more than four dimensions aren't supported.")
        n = int(np.prod(shape))
        dt = np.dtype(end + _TYPES[code])
        if len(raw) < int(off) + n * dt.itemsize:
            raise ValueError("This scan file is incomplete. Try downloading or copying it again.")
        self.data = np.frombuffer(raw, dt, n, int(off)).reshape(shape[::-1])
        self.slope = slope if np.isfinite(slope) and slope != 0 else 1.0
        self.inter = inter if np.isfinite(inter) and slope != 0 else 0.0
        unit = raw[123] & 0x38
        self.tr = pix[4] * {16: 1e-3, 24: 1e-6}.get(unit, 1.0)
        qcode, scode = struct.unpack(end + "2h", raw[252:256])
        q = struct.unpack(end + "6f", raw[256:280])
        self.oriented = True
        if scode > 0:
            self.affine = np.vstack([np.array(struct.unpack(end + "12f", raw[280:328])).reshape(3, 4), [0, 0, 0, 1]])
        elif qcode > 0:
            b, c, d = q[:3]
            a = np.sqrt(max(0.0, 1 - b * b - c * c - d * d))
            r = np.array([[a*a+b*b-c*c-d*d, 2*(b*c-a*d), 2*(b*d+a*c)],
                          [2*(b*c+a*d), a*a+c*c-b*b-d*d, 2*(c*d-a*b)],
                          [2*(b*d-a*c), 2*(c*d+a*b), a*a+d*d-b*b-c*c]])
            z = np.array([pix[1], pix[2], pix[3] * (-1 if pix[0] < 0 else 1)])
            self.affine = np.eye(4)
            self.affine[:3, :3], self.affine[:3, 3] = r * z, q[3:]
        else:
            self.oriented = False
            z = np.array([pix[1] or 1, pix[2] or 1, pix[3] or 1])
            self.affine = np.diag([*z, 1.0])
            self.affine[:3, 3] = -z * (np.array(shape[:3]) - 1) / 2

    @property
    def grid(self):
        return self.data.shape[:0:-1]

    def frame(self, t):
        return self.data[t].astype(np.float32) * self.slope + self.inter


def to_ras(vol, affine):
    """Flip and reorder a [z, y, x] volume so axes run left-right, back-front, down-up."""
    v = vol.transpose(2, 1, 0)
    m = affine[:3, :3] / np.linalg.norm(affine[:3, :3], axis=0)
    order, free = [0] * 3, [0, 1, 2]
    for w in np.argsort(-np.abs(m).max(0)):
        best = max(free, key=lambda r: abs(m[r, w]))
        order[best] = int(w)
        free.remove(best)
    v = v.transpose(order)
    a = affine[:, order + [3]].copy()
    for ax in range(3):
        if a[ax, ax] < 0:
            v = np.flip(v, ax)
            a[:3, 3] += a[:3, ax] * (v.shape[ax] - 1)
            a[:3, ax] *= -1
    return v, a


def _said(block):
    """The annotations in one record: [(start, duration, text)], and when the record itself began (or None).

    Each is "+start", maybe \\x15 and a duration, then texts between \\x14, ending in \\x00. The first one in a
    record has an empty text and gives the record's own start.
    """
    out, began = [], None
    for part in block.split(b"\0"):
        bits = part.split(b"\x14")
        if len(bits) < 2 or bits[0][:1] not in (b"+", b"-"):
            continue
        try:
            a, _, d = bits[0].partition(b"\x15")
            a, d = float(a), float(d) if d else 0.0
        except ValueError:
            continue
        if began is None and not bits[1]:
            began = a
        out += [(a, max(d, 0.0), t.decode("utf-8", "replace").strip()) for t in bits[1:] if t.strip()]
    return out, began


def read_edf(raw):
    """Returns x (channels x samples, file units), fs, names, units, notes, and events [(start, duration, text)]."""
    notes = []
    bdf = raw[0] == 0xFF
    txt = lambda a, b: raw[a:b].decode("latin-1").strip()
    try:
        head, nrec, dur, ns = int(txt(184, 192)), int(txt(236, 244)), float(txt(244, 252)), int(txt(252, 256))
        pos = 256
        col = {}
        for key, width in (("label", 16), ("trans", 80), ("unit", 8), ("pmin", 8), ("pmax", 8),
                           ("dmin", 8), ("dmax", 8), ("filt", 80), ("n", 8), ("res", 32)):
            col[key] = [txt(pos + i * width, pos + (i + 1) * width) for i in range(ns)]
            pos += ns * width
        n = np.array([int(v) for v in col["n"]])
    except (ValueError, IndexError):
        raise ValueError("This doesn't look like a valid EDF or BDF recording.")
    width = 3 if bdf else 2
    total = (len(raw) - head) // (width * n.sum())
    if nrec < 0 or total < nrec:
        if nrec > 0:
            notes.append("The recording is shorter than its header says, so only the complete part was read.")
        nrec = total
    gaps = txt(192, 197) in ("EDF+D", "BDF+D")
    if gaps:
        notes.append("This recording has gaps in time. The gaps were closed, so times after a gap are earlier than on the original clock. Events were moved to match.")
    keep = [i for i in range(ns) if "annotation" not in col["label"][i].lower() and col["label"][i].lower() not in ("status", "trigger")]
    if not keep or nrec < 1:
        raise ValueError("No EEG channels were found in this recording.")
    rates = [n[i] for i in keep]
    rate = max(set(rates), key=rates.count)
    other = [col["label"][i] for i in keep if n[i] != rate]
    if other:
        notes.append("Skipped channels with a different sampling rate: " + ", ".join(other[:6]) + ".")
    keep = [i for i in keep if n[i] == rate]
    start = np.concatenate([[0], np.cumsum(n)])
    body = np.frombuffer(raw, np.uint8, nrec * n.sum() * width, head).reshape(nrec, -1, width)
    events = _annotations(body, [slice(start[i], start[i + 1]) for i in range(ns) if "annotation" in col["label"][i].lower()], dur, gaps, notes)
    x = np.empty((len(keep), nrec * rate), np.float32)
    for j, i in enumerate(keep):
        b = body[:, start[i]:start[i] + rate]
        if bdf:
            v = b[..., 0].astype(np.int32) | b[..., 1].astype(np.int32) << 8 | b[..., 2].astype(np.int32) << 16
            v = np.where(v >= 1 << 23, v - (1 << 24), v)
        else:
            v = np.ascontiguousarray(b).view("<i2")[..., 0]
        p0, p1, d0, d1 = (float(col[k][i]) for k in ("pmin", "pmax", "dmin", "dmax"))
        gain = (p1 - p0) / (d1 - d0) if d1 != d0 else 1.0
        x[j] = ((v - d0) * gain + p0).ravel()
    return x, rate / dur, [col["label"][i] for i in keep], [col["unit"][i] for i in keep], notes, events


def _annotations(body, where, dur, gaps, notes):
    """Every annotation, in seconds from the first sample. Records that follow a gap were moved up to close it."""
    said, began = [], []
    for k in range(len(body) if where else 0):
        first = None
        for w in where:
            more, at = _said(body[k, w].tobytes())
            said += more
            first = at if first is None else first
        began.append(k * dur if first is None else first)
    if not said:
        return []
    began, lost, out = np.array(began), 0, []
    for a, d, text in said:
        k = int(np.searchsorted(began, a + 1e-6, side="right")) - 1
        into = a - began[max(k, 0)]
        if k < 0 or (gaps and into > dur + 1e-6):
            lost += 1
        else:
            out.append((k * dur + into if gaps else a - began[0], d, text))
    if lost:
        notes.append(f"{lost} event{'s' if lost > 1 else ''} fell outside the recorded time and {'were' if lost > 1 else 'was'} left out.")
    return sorted(out)


def read_labels(raw):
    """An atlas's names in the usual plain form, with no header: number, name, then a color (red, green, blue, and sometimes alpha). Or None."""
    out = {}
    for line in raw[:2_000_000].decode("utf-8-sig", "replace").splitlines():
        q = line.split()
        if not q or q[0].startswith("#"):
            continue
        if len(q) not in (5, 6) or not all(v.isdigit() for v in (q[0], *q[2:])) or max(map(int, q[2:])) > 255 or re.fullmatch(r"[\d.+-]+", q[1]):
            return None
        out[int(q[0])] = q[1]
    return out or None


def read_table(raw):
    """CSV or TSV. Returns (header, rows of text)."""
    text = raw.decode("utf-8-sig", "replace")
    first = text.split("\n", 1)[0]
    sep = "\t" if "\t" in first else (";" if first.count(";") > first.count(",") else ",")
    rows = [[c.strip() for c in r] for r in csv.reader(io.StringIO(text), delimiter=sep) if any(c.strip() for c in r)]
    if len(rows) < 2:
        raise ValueError("This table is empty.")
    return rows[0], rows[1:]
