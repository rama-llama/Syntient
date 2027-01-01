"""One workspace: loaded recordings, settings, and results."""
import json
import re
from types import SimpleNamespace
import numpy as np
from . import clean, compare as versus, connect, events, evoked, glm, lab, layout, learn, lfp, messy, model, neurons, readers, sample, send, signal, sure, tables

BANDS = [("Delta", 1, 4), ("Theta", 4, 8), ("Alpha", 8, 13), ("Beta", 13, 30), ("Gamma", 30, 45)]
DEFAULTS = dict(lo=0.01, hi=0.1, gsr=False, kind="correlation", density=0.1,
                eeg_lo=1.0, eeg_hi=40.0, reref=True, offset=0.0, group=None, cut=False, stretch=None,
                ev_group=None, ev_offset=0.0, ev_win=(-0.5, 1.0), ev_base=(-0.2, 0.0), ev_reject=100.0, motion=True, fcut=False,
                look=2.0, psd_s=4.0, drift=128.0, mend=None)
# Which settings each part of the analysis rests on. A part is worked out once for each set of them, and kept.
# cut: everything uses the filtered EEG, not only the recording view. fcut: the scan came through a filter, which only matters to the event model.
# mend: what cleanup does to the EEG first: dict(line=True, bad=[electrode names], drop=[numbers of parts]). The recording itself never changes.
# stretch: [from, to] in seconds, or None for all of it. ev_offset: how many seconds later than written the events really happened.
_EV = ("ev_group", "ev_offset", "offset", "stretch")
PARTS = dict(fmri=("lo", "hi", "gsr", "kind", "density", "stretch"), eeg=("eeg_lo", "eeg_hi", "reref", "cut", "offset", "stretch", "look", "psd_s", "mend"),
             neu=("group", "stretch"), coupling=("lo", "hi", "gsr", "eeg_lo", "eeg_hi", "reref", "cut", "offset", "stretch", "mend"),
             ev=_EV, erp=_EV + ("ev_win", "ev_base", "ev_reject", "reref", "cut", "eeg_lo", "eeg_hi", "mend"), glm=_EV + ("motion", "fcut", "lo", "hi", "gsr", "drift"))
PAIRS = ("stretch", "ev_win", "ev_base")
KEEP = 5         # how many of each part to hold on to
LEFT = 0.5       # a rhythm counts as filtered out when less than this share of its range is left
TICK = 1e-5     # spike times are sent as whole numbers of this many seconds
_YEO = {"vis": "Visual", "sommot": "Motor", "dorsattn": "Dorsal attention", "salventattn": "Salience",
        "limbic": "Limbic", "cont": "Control", "default": "Default"}


x_end = lambda x, fs: x.shape[1] / fs


def _rank(r):
    """Rows of a comparison, the clearest change first."""
    o = np.argsort(-np.abs(r["t"]), kind="stable")
    return dict(i=o, j=np.full(len(o), -1), tested=len(o), passed=int((r["q"] < 0.05).sum()), **{k: r[k][o] for k in ("a", "b", "diff", "lo", "hi", "q")})


def _peaks(r):
    """For a map: where each row differs most, and the p value of the clump that point is in (1 if it is in none)."""
    at = np.abs(r["t"]).argmax(1)
    row = np.arange(len(at))
    o = np.argsort(-np.abs(r["t"][row, at]), kind="stable")
    row, at = row[o], at[o]
    p = np.array([r["clumps"][k - 1]["p"] if k else 1.0 for k in r["map"][row, at]])
    return dict(i=row, j=at, tested=len(o), passed=int((p < 0.05).sum()), q=p, **{k: r[k][row, at] for k in ("a", "b", "diff", "lo", "hi")})


class Session:
    def __init__(self):
        self.fmri = self.eeg = self.neu = self.scan = self.atlas = self.labels = self.sidecar_tr = None
        self.simulated = self.together = False
        self.notes = []
        self.results = {}
        self._parts = {}
        self._waiting = None      # a trial table that arrived before its spikes
        self.events, self.from_eeg = {}, set()       # tables of events, and which of them came inside an EEG file and so run on its clock
        self.motion = None

    # ---------------------------------------------------------------- loading
    def load_sample(self, kind="scan"):
        """kind: "scan" for fMRI and EEG, "neurons" for a probe recording, "messy" for an EEG with every common problem in it."""
        self.__init__()
        if kind == "neurons":
            self.neu, self.simulated = neurons.make_sample(), True
            return self.info()
        if kind == "messy":
            m = messy.make()
            self._set_eeg(m["x"], m["fs"], m["names"], [])
            self.events, self.simulated = dict(events=m["events"]), True
            return self.info()
        s = sample.make()
        self.fmri = dict(ts=s["bold"], tr=s["tr"], xyz=s["xyz"], names=s["names"], net=s["net"],
                         nets=list(sample.NETS), placed=True, source="simulated", volume=None)
        self._set_eeg(s["eeg"], s["fs"], s["channels"], [])
        self.events = dict(events=s["events"])
        self.simulated = self.together = True
        return self.info()

    def load_lab(self, plan=None, found=None):
        """A simulation from the simulation lab, as if it had been recorded. See lab.simulate for what's in a plan."""
        self.__init__()
        self.neu, self.simulated = lab.recording(plan or dict(groups=[]), found), True
        self.notes = list(self.neu["notes"])
        return self.info()

    def open(self, files, tr=None, fs=None, table="fmri", together=False):
        """files: list of (name, bytes). Works out what each file is."""
        if self.simulated:
            self.__init__()
        self.notes, self._waiting = [], None
        self._parts.clear()
        rebuilt, self._found = False, {}
        eeg, scan, move = self.eeg, self.scan or self.fmri, self.motion
        for name, raw in files:
            low = name.lower()
            if low.endswith(".nwb"):    # may be a path, so big files needn't fit in memory
                self._set_neurons(neurons.read_nwb(raw))
                continue
            raw = bytes(raw)
            if low.endswith((".nii", ".nii.gz")):
                img = readers.Nifti(raw)
                if img.data.shape[0] > 1:
                    self.scan, self.scan_name = img, name
                else:
                    self.atlas, self.atlas_name = img, name
                rebuilt = True
            elif low.endswith(".json"):
                v = json.loads(raw).get("RepetitionTime")
                if v:
                    self.sidecar_tr, rebuilt = float(v), True
            elif low.endswith((".edf", ".bdf")):
                x, rate, names, units, notes, said = readers.read_edf(raw)
                self.notes += notes
                self._found.pop("annotations", None)
                if said:
                    self._found["annotations"] = events.from_annotations(said)
                scale = np.array([{"mv": 1e3, "v": 1e6, "nv": 1e-3}.get(u.lower(), 1) for u in units], np.float32)
                self._set_eeg(x * scale[:, None], rate, names, units)
            elif low.endswith(".par") or (low.endswith(".txt") and events.read_plain_motion(raw)):
                self.motion = events.read_plain_motion(raw)
                if not self.motion:
                    raise ValueError(f"{name}: a head movement file should have six columns of numbers.")
            elif low.endswith((".csv", ".tsv", ".txt")):
                rebuilt |= self._table(name, raw, tr, fs, table)
            else:
                raise ValueError(f"{name}: this file type isn't supported. Use .nwb, .nii, .nii.gz, .edf, .bdf, .csv, .tsv or .json.")
        if rebuilt:
            if self.scan is not None:
                self._regions(tr)
            elif self.atlas is not None and self.fmri is None:
                raise ValueError("That scan has only one image, so it was treated as a region atlas. Add the 4D fMRI scan too.")
        self.together = bool(together and self.fmri and self.eeg)
        # Events and head movement belong to the recording they came with. A new one of the same kind lets go of them
        if (eeg and self.eeg is not eeg) or (scan and (self.scan or self.fmri) is not scan):
            self.events, self.from_eeg = {}, set()
        if scan and (self.scan or self.fmri) is not scan and self.motion is move:
            self.motion = None
        self._place_events()
        if self._waiting:
            raise ValueError("The trial table needs a recording to go with it. Add the spikes (unit and time columns) or an .nwb file too.")
        return self.info()

    def _place_events(self):
        """Event tables go with a scan or EEG. With only neurons open, they are trials."""
        found, self._found = self._found, {}
        if found and not (self.fmri or self.eeg):
            if not self.neu:
                raise ValueError("The event table needs a recording to go with it. Add the EEG or fMRI file too.")
            self.neu = self._more_trials(found)
        elif found:
            self.events.update(found)
            self.from_eeg |= {"annotations"} & set(found)
        if self._waiting and not self.neu and (self.fmri or self.eeg):
            self.events.update(self._waiting)
            self._waiting = None
        n = self.fmri["ts"].shape[1] if self.fmri else 0
        if self.motion and n and self.motion["x"].shape[1] != n:
            self.notes.append(f"The head movement file has {self.motion['x'].shape[1]} rows and the scan has {n} images, so it wasn't used.")
            self.motion = None

    def _more_trials(self, tables, rec=None):
        """The same neurons with more trial tables. Their LFP stays with them, on the same clock."""
        rec = rec or self.neu
        out = neurons.finish(rec["units"], {**rec["trials"], **tables}, rec["notes"] if rec is not self.neu else [])
        if rec.get("lfp"):
            out["lfp"] = dict(rec["lfp"], start=rec["lfp"]["start"] - out["shift"])
        return out

    def _set_neurons(self, rec):
        waiting, self._waiting = self._waiting, None
        if waiting:
            rec = self._more_trials(waiting, rec)
        self.notes += rec["notes"]
        if rec["duration"] > 2 ** 31 * TICK * 0.99:
            raise ValueError("Recordings longer than about 5.9 hours aren't supported yet.")
        self.neu = rec

    def _table(self, name, raw, tr, fs, table):
        plain = readers.read_labels(raw)
        if plain:
            self.labels = plain
            return True
        head, rows = readers.read_table(raw)
        low = [h.lower() for h in head]
        if "index" in low and "name" in low:
            i, j = low.index("index"), low.index("name")
            self.labels = {int(float(r[i])): r[j] for r in rows if len(r) > max(i, j)}
            return True
        if "unit" in low and "time" in low:
            self._set_neurons(neurons.read_spike_table(head, rows))
            return False
        moves = events.motion_columns(head)
        if moves:
            self.motion = events.read_motion(head, rows, moves)
            return False
        if events.is_events(head):
            t, notes = events.read_event_table(head, rows)
            self._found[re.sub(r"\.\w+$", "", name)] = t
            self.notes += notes
            return False
        if {"start", "start_time", "onset"} & set(low) and {"stop", "stop_time", "end", "offset"} & set(low):
            t = {re.sub(r"\.\w+$", "", name): neurons.read_trial_table(head, rows)}
            if self.neu:
                self.neu = self._more_trials(t)
            else:
                self._waiting = {**(self._waiting or {}), **t}
            return False
        try:
            x = np.array([[float(c) if c not in ("", "n/a", "NaN", "nan") else np.nan for c in r] for r in rows], float).T
        except ValueError:
            raise ValueError(f"{name}: every column under the header should hold numbers.")
        if len(x) != len(head):
            raise ValueError(f"{name}: some rows have a different number of columns than the header.")
        if low[0] in ("time", "t", "seconds", "time_s"):
            step = float(np.median(np.diff(x[0])))
            x, head = x[1:], head[1:]
            if table == "eeg" and not fs:
                fs = 1 / step
            if table == "fmri" and not tr:
                tr = step
        bad = np.isnan(x).any(1)
        if bad.any():
            self.notes.append("Left out columns with missing values: " + ", ".join(np.array(head)[bad][:6]) + ".")
            x, head = x[~bad], [h for h, b in zip(head, bad) if not b]
        if len(x) < 2:
            raise ValueError(f"{name}: at least two complete columns are needed.")
        if table == "eeg":
            if not fs:
                raise ValueError("Enter the EEG sampling rate for this table.")
            self._set_eeg(x.astype(np.float32), float(fs), head, [])
            return False
        if not tr:
            raise ValueError("Enter the time between scans (TR) for this table.")
        n = len(x)
        left = [bool(re.match(r"^(l|lh|left)[ _.\-]", h.lower()) or "_lh_" in h.lower()) for h in head]
        right = [bool(re.match(r"^(r|rh|right)[ _.\-]", h.lower()) or "_rh_" in h.lower()) for h in head]
        side = np.array([-1 if a else 1 if b else (-1 if i % 2 else 1) for i, (a, b) in enumerate(zip(left, right))])
        xyz = np.zeros((n, 3))
        for s in (-1, 1):
            k = np.flatnonzero(side == s)
            if k.size:
                xyz[k] = layout.hemisphere_points(k.size) * [s, 1, 1]
        self.notes.append("A table has no brain positions, so regions are spread evenly on the brain. Their places aren't anatomical.")
        self.scan = None
        self.fmri = dict(ts=x.astype(np.float32), tr=float(tr), xyz=xyz, names=head, net=None, nets=None,
                         placed=False, source=name, volume=None)
        self._name_nets()
        return False

    def _set_eeg(self, x, fs, names, units):
        x = np.asarray(x, np.float32)
        if x.shape[1] < 4 * fs:
            raise ValueError("The EEG recording needs to be at least 4 seconds long.")
        if fs > 300:   # keep long recordings light
            q = int(fs // 250)
            taps = 20 * q + 1
            m = np.arange(taps) - taps // 2
            h = np.sinc(0.8 * m / q) * np.hamming(taps)
            h /= h.sum()
            y = np.empty((x.shape[0], len(range(0, x.shape[1], q))), np.float32)
            for i in range(len(x)):
                y[i] = np.convolve(np.pad(x[i], taps // 2, mode="reflect"), h, "valid")[::q]
            self.notes.append(f"EEG was reduced from {fs:g} to {fs / q:g} samples per second after low-pass filtering.")
            x, fs = y, fs / q
        found = [layout.electrode(n) for n in names]
        placed = [i for i, f in enumerate(found) if f]
        if len(placed) >= 3:
            lost = [names[i] for i, f in enumerate(found) if not f]
            if lost:
                self.notes.append("Left out channels without a known scalp position: " + ", ".join(lost[:8]) + ("…" if len(lost) > 8 else "") + ".")
            seen, idx = set(), []
            for i in placed:
                if found[i][0] not in seen:
                    seen.add(found[i][0])
                    idx.append(i)
            x, names = x[idx], [found[i][0] for i in idx]
            unit, ok = np.array([found[i][1] for i in idx]), True
        else:
            n = len(names)
            a = 2 * np.pi * np.arange(n) / n
            unit, ok = np.c_[np.cos(a) * .9, np.sin(a) * .9, np.full(n, .43)], False
            self.notes.append("Channel names aren't standard electrode names, so the scalp map shows them in a ring.")
        flat = x.std(1) < 1e-6
        if flat.all():
            raise ValueError("Every EEG channel is flat.")
        if flat.any():
            self.notes.append("Left out flat channels: " + ", ".join(np.array(names)[flat][:8]) + ".")
            x, unit, names = x[~flat], unit[~flat], [n for n, f in zip(names, flat) if not f]
        self.eeg = dict(x=x, fs=float(fs), names=list(names), unit=unit, placed=ok)

    def _regions(self, tr):
        """Average the scan inside each region, checking that things line up."""
        s, note = self.scan, self.notes.append
        nt = s.data.shape[0]
        if nt < 20:
            raise ValueError("The scan needs at least 20 time points.")
        if not s.oriented:
            note("The scan header has no orientation, so left and right can't be trusted.")
        head = s.tr if s.tr and s.tr > 0.05 else None
        use = tr or self.sidecar_tr or head
        if not use:
            raise ValueError("The scan doesn't say how long each volume took (TR). Enter it and load again.")
        if head and abs(head - use) > 0.01:
            note(f"The scan header says TR is {head:g} s, but {'you entered' if tr else 'the JSON file says'} {use:g} s. Using {use:g} s.")
        mean = np.zeros(s.data.shape[1:], np.float32)
        for t in range(nt):
            mean += s.frame(t)
        mean /= nt
        gx, gy, gz = s.grid
        lab = np.zeros(mean.size, np.int32)
        strong = mean.ravel() > 0.25 * np.percentile(mean, 98)
        mm = lambda idx: (np.c_[idx % gx, idx // gx % gy, idx // (gx * gy), np.ones(idx.size)] @ s.affine.T)[:, :3]
        if self.atlas is not None:
            at = self.atlas
            vals = np.rint(at.frame(0)).astype(np.int32)
            everything = np.arange(mean.size)
            ijk = np.rint(np.c_[mm(everything), np.ones(mean.size)] @ np.linalg.inv(at.affine).T).astype(int)[:, :3]
            ax, ay, az = at.grid
            ok = ((ijk >= 0) & (ijk < [ax, ay, az])).all(1)
            lab[ok] = vals[ijk[ok, 2], ijk[ok, 1], ijk[ok, 0]]
            lab[lab < 0] = 0
            want = np.unique(vals[vals > 0])
            inside = float(strong[lab > 0].mean()) if (lab > 0).any() else 0.0
            if inside < 0.6:
                note(f"Only {inside:.0%} of the atlas falls on brain signal. The scan and atlas may be in different spaces.")
            lab[~(mean.ravel() > 0)] = 0
            have = np.unique(lab[lab > 0])
            gone = np.setdiff1d(want, have)
            title = lambda v: (self.labels or {}).get(int(v), f"Region {int(v)}")
            if gone.size:
                note(f"{gone.size} atlas region{'s' if gone.size > 1 else ''} had no signal and were left out: " + ", ".join(title(v) for v in gone[:5]) + ("…" if gone.size > 5 else "") + ".")
            if self.labels:
                extra = [v for v in have if int(v) not in self.labels]
                if extra:
                    note(f"{len(extra)} region numbers have no name in the label file: " + ", ".join(str(v) for v in extra[:6]) + ".")
            if have.size < 3 or have.size > 1000:
                raise ValueError(f"The atlas gives {have.size} regions. Between 3 and 1,000 are supported.")
            names, source = [title(v) for v in have], self.atlas_name
        else:
            idx = np.flatnonzero(strong)
            if idx.size < 500:
                raise ValueError("Couldn't find the brain in this scan.")
            p = mm(idx)
            mid = 0.0 if s.oriented else np.median(p[:, 0])
            out, base, names = np.zeros(idx.size, np.int32), 0, []
            rng = np.random.default_rng(0)
            for side, tag in ((p[:, 0] < mid, "L"), (p[:, 0] >= mid, "R")):
                q = p[side]
                k = min(50, max(1, len(q) // 40))
                if not len(q):
                    continue
                fit = q[rng.choice(len(q), min(len(q), 12000), replace=False)]
                c = fit[np.linspace(0, len(fit) - 1, k).astype(int)]
                near = lambda a: np.concatenate([np.argmin(((a[i:i + 4000, None] - c) ** 2).sum(-1), 1) for i in range(0, len(a), 4000)])
                for _ in range(10):
                    g = near(fit)
                    c = np.array([fit[g == j].mean(0) if (g == j).any() else c[j] for j in range(k)])
                out[side] = near(q) + 1 + base
                names += [f"{tag} block {j + 1}" for j in range(k)]
                base += k
            lab[idx] = out
            have = np.unique(out)
            names, source = [names[v - 1] for v in have], "even blocks"
            note("No atlas was loaded, so the brain was split into even blocks. Add an atlas file to get anatomical regions.")
        vox = np.flatnonzero(lab)
        group = np.searchsorted(have, lab[vox])
        size = np.bincount(group)
        ts = np.empty((have.size, nt), np.float32)
        for t in range(nt):
            ts[:, t] = np.bincount(group, weights=s.data[t].ravel()[vox].astype(float)) / size * s.slope + s.inter
        pos = mm(vox)
        xyz = np.stack([np.bincount(group, weights=pos[:, a]) / size for a in range(3)], 1)
        still = ts.std(1) < 1e-9
        if still.any():
            note(f"{int(still.sum())} regions have a flat signal and were left out.")
            keep = np.flatnonzero(~still)
            remap = np.full(have.size, -1)
            remap[keep] = np.arange(keep.size)
            ts, xyz, names = ts[keep], xyz[keep], [names[i] for i in keep]
            group = remap[group]
        code = np.zeros(mean.size, np.int16)
        code[vox] = group + 1
        img, aff = readers.to_ras(mean, s.affine)
        lb, _ = readers.to_ras(code.reshape(mean.shape), s.affine)
        top = np.percentile(mean, 99.5) or 1
        vol = dict(image=(np.clip(img / top, 0, 1) * 255).astype(np.uint8), label=lb.astype(np.int16), affine=aff)
        self.fmri = dict(ts=ts, tr=float(use), xyz=xyz, names=names, net=None, nets=None,
                         placed=True, source=source, volume=vol)
        self._name_nets()

    def _name_nets(self):
        """Read network names out of Schaefer/Yeo style region names, if present."""
        tags = []
        for n in self.fmri["names"]:
            m = re.search(r"networks?_[lr]h_([a-z]+)", n.lower())
            tags.append(_YEO.get(m.group(1), m.group(1).title()) if m else None)
        if all(tags):
            nets = sorted(set(tags), key=tags.index)
            self.fmri["net"], self.fmri["nets"] = np.array([nets.index(t) for t in tags]), nets

    # --------------------------------------------------------------- describe
    def info(self):
        out = dict(simulated=self.simulated, together=self.together, notes=list(self.notes), fmri=None, eeg=None, neu=None, events=None)
        if self.events and (self.fmri or self.eeg):
            out["events"] = dict(groups=events.groupings(self.events), count=sum(len(t["start_time"]) for t in self.events.values()),
                                 tables=list(self.events), inside=sorted(self.from_eeg), motion=self.motion["names"] if self.motion else None)
        if self.fmri:
            f = self.fmri
            out["fmri"] = dict(names=f["names"], xyz=f["xyz"], tr=f["tr"], volumes=f["ts"].shape[1], placed=f["placed"],
                               source=f["source"], volume=f["volume"])
        if self.eeg:
            e = self.eeg
            out["eeg"] = dict(names=e["names"], unit=e["unit"], mm=layout.scalp_mm(e["unit"]), fs=e["fs"],
                              seconds=e["x"].shape[1] / e["fs"], placed=e["placed"])
        if self.neu:
            u = self.neu["units"]
            t = [np.rint(q["spikes"] / TICK).astype(np.int32) for q in u]
            waves = [q["wave"] for q in u]
            same = all(w is not None and len(w) == len(waves[0]) for w in waves)
            sds = [q["wave_sd"] for q in u]
            out["neu"] = dict(names=[q["name"] for q in u], area=[q["area"] for q in u], quality=[q["quality"] for q in u],
                              depth=[q["depth"] for q in u], ticks=np.concatenate(t), start=np.cumsum([0] + [len(q) for q in t]), tick=TICK,
                              duration=self.neu["duration"], groups=neurons.groupings(self.neu), lines=neurons.lineups(self.neu),
                              grid=self.neu.get("step"), twins=self.neu.get("twins") or [], wave_unit=u[0].get("wave_unit", "µV"),
                              waves=np.stack(waves) if same else None, wave_sd=np.stack(sds) if same and all(q is not None for q in sds) else None,
                              wave_fs=u[0]["wave_fs"] if same else None, lfp=None)
            if self.neu.get("lfp"):
                f, at = self.neu["lfp"], lfp.places(self.neu)
                out["neu"]["lfp"] = dict(names=f["names"], depth=[None if f["depth"] is None else float(v) for v in (f["depth"] if f["depth"] is not None else f["names"])], fs=f["fs"], near=[q["near"] for q in at],
                                         clear=[q["clear"] for q in at], um=[[self._apart(u_, f, c) for c in range(len(f["names"]))] for u_ in u], close=lfp.NEAR, fast=lfp.FAST)
        if self.neu and "empty" in self.neu:
            out["lab"] = dict(empty=self.neu["empty"], silent=self.neu["silent"])
        if self.fmri and self.eeg:
            out["nearest"] = layout.nearest_electrode(self.fmri["xyz"], self.eeg["unit"])
        return out

    # ---------------------------------------------------------------- analyse
    def analyze(self, **settings):
        """Everything the recording allows, with one set of settings."""
        self.results = self._all({**DEFAULTS, **settings})
        return self.results

    def _all(self, p):
        out = dict(settings=p)
        if self.fmri:
            out["fmri"] = self._part("fmri", p).out
        if self.eeg:
            out["eeg"] = self._part("eeg", p).out
        if self.neu:
            n = self._part("neu", p)
            out["neu"], p["group"] = n.out, n.group
        if self.events and (self.fmri or self.eeg):
            for k in ["ev"] + ["erp"] * bool(self.eeg) + ["glm"] * bool(self.fmri):
                try:
                    q = self._part(k, p)
                    out[k] = q.out
                    p["ev_group"] = q.group if k == "ev" else p["ev_group"]
                except ValueError as e:
                    out[k + "_error"] = str(e)
        if self.together:
            try:
                out["coupling"] = self._part("coupling", p).out
            except ValueError as e:
                out["coupling_error"] = str(e)
        return out

    def part(self, what, **settings):
        """One part of the analysis: fmri, eeg, neu, coupling, or for events ev, erp or glm. The page asks for only the parts a change affects."""
        if what not in PARTS:
            raise ValueError("Unknown part.")
        q = self._part(what, {**DEFAULTS, **settings})
        return dict(out=q.out, group=getattr(q, "group", None))

    def _part(self, what, p):
        p = {**p, **{k: tuple(float(v) for v in p[k]) if p.get(k) else None for k in PAIRS}, "mend": self._mend(p.get("mend"))}
        key = (what,) + tuple(p[k] for k in PARTS[what])
        q = self._parts.pop(key, None) or SimpleNamespace(**getattr(self, "_" + what)(p))
        self._parts[key] = q                                     # the latest used go last, and the oldest are let go
        for k in [k for k in self._parts if k[0] == what][:-KEEP]:
            del self._parts[k]
        return q

    def _used(self, settings):
        return {**DEFAULTS, **(settings if settings is not None else self.results["settings"])}

    def _images(self, stretch, least=20):
        """First and last image of a stretch of time."""
        n, tr = self.fmri["ts"].shape[1], self.fmri["tr"]
        if not stretch:
            return 0, n
        a, b = (int(np.clip(round(v / tr), 0, n)) for v in stretch)
        if b - a < least:
            raise ValueError(f"This stretch holds only {max(b - a, 0)} images, which is too few. Choose a longer one.")
        return a, b

    def _band(self, n, tr, p):
        try:
            return signal.dct_band(n, tr, p["lo"], min(p["hi"], 0.5 / tr))
        except ValueError:
            if p["stretch"]:
                raise ValueError("That frequency range leaves too little signal in this stretch. Widen the range, or choose a longer stretch.")
            raise

    def _fmri(self, p):
        f = self.fmri
        first, last = self._images(p["stretch"])
        x = signal.detrend(f["ts"][:, first:last].astype(float))
        dof_lost = 0
        if p["gsr"]:
            g = x.mean(0)
            x = x - np.outer(x @ g / (g @ g), g)
            dof_lost = 1
        basis, k = self._band(x.shape[1], f["tr"], p)
        z = signal.zscore(signal.project(x, basis))
        neff = connect.independent(x @ basis) - dof_lost
        shrink = None
        if p["kind"] == "partial":
            r, shrink = connect.partial_corr(z)
        else:
            r = connect.corr(z)
        a = connect.threshold(r, p["density"])
        g = connect.graph(a)
        com, q = connect.communities(a)
        net, nets = f["net"], f["nets"]
        if net is None:
            used = np.bincount(com)
            big = np.flatnonzero(used >= 3)[:7]
            net = np.array([int(np.flatnonzero(big == c)[0]) if c in big else len(big) for c in com])
            nets = [f"Group {i + 1}" for i in range(len(big))] + (["Ungrouped"] if (net == len(big)).any() else [])
        order = np.lexsort((f["xyz"][:, 1], f["xyz"][:, 0] > 0, net))
        out = dict(ts=z, tr=f["tr"], t0=first * f["tr"], fc=r, shrink=shrink, waves=k, all_waves=x.shape[1] - 1, neff=neff.astype(np.float32) if p["kind"] != "partial" else None,
                   neff_mid=float(np.median(neff)) if p["kind"] != "partial" else None,
                   adjacency=a.astype(np.uint8), net=net, nets=nets, detected=f["net"] is None, order=order,
                   strength=(np.where(np.eye(len(r)), 0, r)).sum(1) / (len(r) - 1),
                   degree=g["degree"], clustering=g["clustering"], betweenness=g["betweenness"],
                   efficiency=g["efficiency"], modularity=q, communities=int(com.max() + 1))
        return dict(out=out, basis=basis, bold=z)

    def _eeg(self, p):
        e = self.eeg
        fs, x = e["fs"], self._mended(p["mend"])
        x = x - x.mean(0) if p["reref"] else x
        clean = signal.bandpass_fir(x, fs, p["eeg_lo"], p["eeg_hi"])
        if p["cut"]:
            x = clean
        begin, t0, images = p["offset"] if self.together else 0.0, 0.0, None
        if self.together:
            first, last = self._images(p["stretch"])
            images, t0 = last - first, first * self.fmri["tr"]
        elif p["stretch"]:
            t0 = p["stretch"][0]
        if p["stretch"]:            # the filter runs over the whole recording first, so its edges stay outside the stretch
            a, z = begin + t0, begin + (t0 + images * self.fmri["tr"] if self.together else min(p["stretch"][1], x.shape[1] / fs))
            i, j = (int(np.clip(round(v * fs), 0, x.shape[1])) for v in (a, z))
            if j - i < 8 * fs:
                raise ValueError("This stretch holds under 8 seconds of EEG, which is too little. Choose a longer one.")
            x, begin = x[:, i:j], a - i / fs
        f, psd = signal.welch(x, fs, p["psd_s"])
        keep = (f > 0) & (f <= min(50, fs / 2))
        dur = x.shape[1] / fs
        if self.together:
            step, start = self.fmri["tr"], begin
            n = min(images, int((dur - start) / step) + 1)
        else:
            step, start = max(1.0, dur / 1200), 0.0
            n = int(dur / step)
        times = start + np.arange(max(n, 1)) * step
        sf, spec = signal.spectrogram(x, fs, times, p["look"])
        df = sf[1] - sf[0]
        bands = [b for b in BANDS if b[1] < fs / 2 - 1]
        power = np.stack([spec[:, :, (sf >= lo) & (sf < hi)].sum(-1) * df for _, lo, hi in bands])
        left = [max(0.0, min(hi, p["eeg_hi"]) - max(lo, p["eeg_lo"])) / (hi - lo) if p["cut"] else 1.0 for _, lo, hi in bands]     # how much of each rhythm the filter lets through
        out = dict(f=f[keep], psd=psd[:, keep], sf=sf, spec=np.log10(np.maximum(spec, 1e-8)), times=np.arange(len(times)) * step, t0=t0,
                   step=step, bands=[dict(name=b[0], lo=b[1], hi=b[2], left=q) for b, q in zip(bands, left)], power=power)
        return dict(out=out, ref=x, clean=clean, spec=spec, sf=sf, power=power)

    # --------------------------------------------------------------- cleanup
    def _mend(self, m):
        """A cleanup, written one way only, so the same one is worked out once. None when it changes nothing."""
        if not m or not self.eeg:
            return None
        if isinstance(m, tuple):
            return m
        bad = tuple(n for n in self.eeg["names"] if n in set(m.get("bad") or []))
        drop = tuple(sorted({int(k) for k in m.get("drop") or []}))
        return (bool(m.get("line")), bad, drop) if m.get("line") or bad or drop else None

    def _kept(self, key, make, most=4):
        """Results that belong to this EEG recording and take a while."""
        if self.eeg.get("kept") is None:
            self.eeg["kept"] = {}
        kept = self.eeg["kept"]
        if key not in kept:
            kept[key] = make()
            for k in [k for k in kept if k[0] == key[0]][:-most]:
                del kept[k]
        return kept[key]

    def _line(self):
        return self._kept(("line",), lambda: clean.line_noise(self.eeg["x"], self.eeg["fs"]))

    def _repaired(self, line, bad):
        """The first two steps: power line noise out, then bad electrodes rebuilt."""
        def make():
            e, x = self.eeg, self.eeg["x"]
            if line and self._line():
                x = clean.remove_line(x, e["fs"], self._line()["hz"])
            return clean.repair(x, e["unit"], np.array([e["names"].index(n) for n in bad], int))
        return self._kept(("repaired", line, bad), make)

    def _split(self, line, bad):
        def make():
            e, x = self.eeg, self._repaired(line, bad)
            unmix, mix, again = clean.split(x, e["fs"])
            found, p, f = clean.judge(unmix, mix, x, e["fs"], e["unit"], e["placed"])
            return dict(unmix=unmix, mix=mix, again=again, found=found, p=p, f=f)
        return self._kept(("split", line, bad), make)

    def _mended(self, mend):
        if not mend:
            return self.eeg["x"]
        line, bad, drop = mend

        def make():
            x = self._repaired(line, bad)
            if not drop:
                return x
            q = self._split(line, bad)
            return clean.without(x, q["unmix"], q["mix"], [k for k in drop if k < len(q["unmix"])])
        return self._kept(("mended", mend), make)

    def cleanup(self, line=False, bad=()):
        """What looks wrong with the EEG, and the parts it can be split into. Nothing is changed. line, bad: what has been chosen so far."""
        e = self.eeg
        if len(e["names"]) < 6:
            raise ValueError("Cleanup needs at least 6 electrodes, so it can compare each one with its neighbours.")
        if e["x"].shape[1] < 30 * e["fs"]:
            raise ValueError("Cleanup needs at least 30 seconds of EEG.")
        line, bad, _ = self._mend(dict(line=line, bad=bad)) or (False, (), ())
        looks = self._kept(("looks", line), lambda: clean.check_electrodes(self._repaired(line, ()), e["fs"], e["unit"], e["placed"]))
        q = self._split(line, bad)
        keep = (q["f"] >= 1) & (q["f"] <= min(70, .45 * e["fs"]))
        big = np.abs(q["mix"]).max(0)
        return dict(line=self._line(), electrodes=looks, parts=[dict(f, again=float(a), suggest=bool(f["kind"] and a > clean.SURE)) for f, a in zip(q["found"], q["again"])],
                    maps=(q["mix"] / big).T, f=q["f"][keep], psd=q["p"][:, keep])

    def cleanup_effect(self, mend, start=0.0, seconds=10.0):
        """The same moment before and after, and how much of each rhythm went."""
        e, m = self.eeg, self._mend(mend)
        fs, show = e["fs"], lambda x, a, z: signal.bandpass_fir(x[:, max(a - int(3 * fs), 0):z + int(3 * fs)], fs, 1.0, min(70.0, .45 * fs))[:, a - max(a - int(3 * fs), 0):][:, :z - a]
        n = int(min(seconds * fs, e["x"].shape[1]))
        a = int(np.clip(start * fs, 0, e["x"].shape[1] - n))
        bands = [b for b in BANDS if b[1] < fs / 2 - 1]
        after = self._mended(m)

        def effect():
            f, p = signal.welch(e["x"], fs, 2.0)
            _, q = signal.welch(after, fs, 2.0)
            keep = (f >= 1) & (f <= min(70, .45 * fs))
            return dict(lost=clean.lost(e["x"], after, fs, [(lo, hi) for _, lo, hi in bands]), bands=[b[0] for b in bands], f=f[keep], before_psd=p[:, keep], after_psd=q[:, keep])
        return dict(self._kept(("effect", m), effect), start=a / fs, fs=fs, before=show(e["x"], a, a + n), after=show(after, a, a + n))

    def _coupling(self, p):
        """Does EEG power, delayed by the blood response, track fMRI?"""
        tr = self.fmri["tr"]
        eeg = self._part("eeg", p)
        n = eeg.power.shape[2]
        if n < 40:
            raise ValueError("The recordings overlap for fewer than 40 volumes, which is too short to compare them.")
        first, _ = self._images(p["stretch"])
        logp = signal.zscore(np.log(np.maximum(eeg.power, 1e-12)))
        h = signal.hrf(tr)
        nb, nc, _ = logp.shape
        flat = logp.reshape(nb * nc, n)
        lead = np.repeat(flat[:, :1] * 0, len(h), 1)
        pred = np.stack([np.convolve(v, h)[len(lead[0]):len(lead[0]) + n] for v in np.hstack([lead, flat])])
        x = signal.detrend(self.fmri["ts"][:, first:first + n].astype(float))
        lost = 0
        basis, k = self._band(n, tr, p)
        if p["gsr"]:
            g = x.mean(0)
            x = x - np.outer(x @ g / (g @ g), g)
            lost = 1
        waves, pred = x @ basis, signal.detrend(pred) @ basis
        neff = connect.independent(pred, waves) - lost
        bold, pred = waves @ basis.T, pred @ basis.T
        r = connect.cross_corr(pred, bold)
        shape = (nb, nc, len(bold))
        r, neff = r.reshape(shape), neff.reshape(shape)
        q = np.ones(shape)
        kept = [i for i, b in enumerate(eeg.out["bands"]) if b["left"] >= LEFT]       # a rhythm the filter took out can't be compared with anything
        if kept:
            q[kept] = connect.fdr(connect.fisher_p(r[kept], neff[kept]))
        for i in set(range(nb)) - set(kept):
            r[i], neff[i] = 0, np.nan
        out = dict(r=r, q=q, neff=neff.astype(np.float32),
                   predicted=signal.zscore(pred).reshape(nb, nc, n), volumes=n)
        return dict(out=out)

    def _neu(self, p):
        whole = self.neu
        ids = [g["id"] for g in neurons.groupings(whole)]
        table, _, at = (p["group"] or "").partition("@")
        group = p["group"]
        if table not in ids:
            group, at = ids[0] if ids else None, ""
        if at and not any(q["id"] == at and group.startswith(q["table"] + "/") for q in neurons.lineups(whole)):
            group = table
        rec, t0 = whole, 0.0
        if p["stretch"]:
            rec, t0 = neurons.stretch(whole, *p["stretch"]), p["stretch"][0]
        m = [neurons.metrics(u, rec["duration"]) for u in rec["units"]]
        bins = int(np.clip(rec["duration"] / 0.25, 50, 1500))
        rate = neurons.smooth(neurons.binned(rec, bins), 2.0)
        sd = rate.std(1, keepdims=True)
        lo, hi = sure.rates(rec["units"], rec["duration"])
        out = dict(pop=((rate - rate.mean(1, keepdims=True)) / np.maximum(sd, 1e-9)).astype(np.float32), step=rec["duration"] / bins, t0=t0, duration=rec["duration"],
                   **{k: [q[k] for q in m] for k in ("rate", "short", "cv", "lv", "width")}, rate_lo=lo, rate_hi=hi, trials=None, tuning=None)
        if group and neurons.enough(rec, group):
            out["trials"] = neurons.events(rec, group)
            out["tuning"] = neurons.tuning(rec, group)
            if t0:
                out["trials"] = {**out["trials"], "start": out["trials"]["start"] + t0, "stop": out["trials"]["stop"] + t0}      # on the recording's own clock again
        return dict(out=out, rec=rec, group=group)

    # ---------------------------------------------------------------- events
    def _ev(self, p):
        """Events of the chosen grouping, on the page's clock (the scan's, when EEG was recorded in the scanner)."""
        tables = {k: events.shifted({k: t}, -p["offset"])[k] if self.together and k in self.from_eeg else t for k, t in self.events.items()}
        ev = events.pick(tables, p["ev_group"], p["ev_offset"], p["stretch"])
        k = len(ev["labels"])
        out = dict(start=ev["start"], stop=ev["stop"], cond=ev["cond"], labels=ev["labels"], title=ev["title"], rare=ev["rare"], count=np.bincount(ev["cond"], minlength=k),
                   runs=k > 1 and neurons.in_runs(ev["cond"], np.bincount(ev["cond"], minlength=k).astype(float)))
        return dict(out=out, group=ev["group"], ev=ev)

    def _erp(self, p):
        """Average EEG response to each kind of event."""
        if not self.eeg:
            raise ValueError("This needs an EEG recording.")
        (a, z), base = p["ev_win"] or DEFAULTS["ev_win"], p["ev_base"]
        if not (-5 <= a < 0 < z <= 10):
            raise ValueError("The time around each event has to start before it and end after it, and last 10 seconds at most.")
        if base and not (a - 1e-9 <= base[0] < base[1] <= 0.05):
            raise ValueError("The baseline has to be a stretch before the event, inside the time shown.")
        ev, e = self._part("ev", p), self.eeg
        x = self._mended(p["mend"])
        x = x - x.mean(0) if p["reref"] else x
        if p["cut"]:
            x = signal.bandpass_fir(x, e["fs"], p["eeg_lo"], p["eeg_hi"])
        by = p["offset"] if self.together else 0.0
        q = evoked.trials(x, e["fs"], dict(ev.ev, start=ev.ev["start"] + by), (a, z), base, p["ev_reject"])
        mean, half = evoked.average(q, ev.ev["labels"])
        out = dict(times=q["t"], mean=mean, half=half, kept=q["kept"], dropped=q["dropped"], outside=q["outside"], blame=q["blame"], labels=ev.ev["labels"])
        return dict(out=out, group=ev.group, trials=q, x=x, at=(ev.ev["start"] + by)[q["which"]], win=(a, z), base=base, looks={})

    def _glm(self, p):
        """How strongly each region responds to each kind of event."""
        if not self.fmri:
            raise ValueError("This needs an fMRI scan.")
        f = self.fmri
        first, last = self._images(p["stretch"], 40)
        # Events before a stretch still echo in its first images, so all of them go into the model
        ev = self._part("ev", p)
        every = self._everything(p, ev)
        how = dict(move=self.motion["x"] if self.motion and p["motion"] else None, first=first, last=last, drift=p["drift"], **(dict(lo=p["lo"], hi=p["hi"], gsr=p["gsr"]) if p["fcut"] else {}))
        r = glm.regions(f["ts"], f["tr"], every, **how)
        return dict(out=dict(r, labels=every["labels"], count=ev.out["count"], motion=how["move"] is not None), group=ev.group, ev=every, how=how)

    def _everything(self, p, ev):
        """The kinds of event in this stretch, with every time they happened in the whole recording."""
        if not p["stretch"]:
            return ev.ev
        whole = self._part("ev", {**p, "ev_group": ev.group, "stretch": None}).ev
        keep = np.isin(np.array(whole["labels"], dtype=object)[whole["cond"]].astype(str), ev.ev["labels"])
        at = {s: i for i, s in enumerate(ev.ev["labels"])}
        return dict(ev.ev, start=whole["start"][keep], stop=whole["stop"][keep], cond=np.array([at[whole["labels"][c]] for c in whole["cond"][keep]], int))

    # ------------------------------------------------------------- on request
    def erp_sure(self, cond, settings=None, form=0.01):
        """Where and when does the response to one kind of event really differ from the moment before it?"""
        q = self._part("erp", self._used(settings))
        e = q.trials["e"][q.trials["cond"] == cond]
        if len(e) < evoked.LEAST:
            return dict(few=True, trials=len(e))
        e, t = evoked.coarser(e, q.trials["t"], self.eeg["fs"])
        after = t > 0
        tries = int((q.trials["kept"] >= evoked.LEAST).sum())
        r = evoked.differs_from_zero(e[..., after], evoked.neighbours(self.eeg["unit"], self.eeg["placed"]), tries=tries, form=form)
        return dict(r, times=t[after], trials=len(e), tries=tries, base=q.base is not None)

    def erp_power(self, elec, cond, settings=None, form=0.01, times=1.0):
        """How each rhythm at one electrode changes after one kind of event."""
        q, fs = self._part("erp", self._used(settings)), self.eeg["fs"]
        at = q.at[q.trials["cond"] == cond]
        f = evoked.speeds(fs, q.win)
        if (elec, times) not in q.looks:
            q.looks[elec, times] = evoked.power(q.x[elec], fs, f, times)
        base = (q.win[0], min(q.base[1], 0.0) if q.base else 0.0)
        if len(at) < evoked.LEAST:
            return dict(few=True, trials=len(at))
        tries = int((q.trials["kept"] >= evoked.LEAST).sum())
        r, e, t = evoked.differs_from_any_moment(q.looks[elec, times], at, q.win, base, tries=tries, form=form)
        return dict(r, change=e.mean(0), f=f, all_times=t, times=t[t > 1e-9], trials=len(e), tries=tries, base=base)

    def glm_shape(self, region, settings=None):
        q = self._part("glm", self._used(settings))
        r = glm.shape(self.fmri["ts"], self.fmri["tr"], q.ev, region, **q.how)
        return dict(r, model=r.pop("one") * q.out["effect"][:, [region]])

    def _rec(self, group, stretch):
        return self._part("neu", {**DEFAULTS, "group": group, "stretch": stretch}).rec if stretch else self.neu

    def neuron_response(self, unit, group, step=0.02, stretch=None):
        return neurons.response(self._rec(group, stretch), unit, group, step)

    @staticmethod
    def _apart(u, f, c):
        """Micrometres between a neuron and an LFP channel. 0 on the same electrode, None when the file doesn't say."""
        if f["depth"] is not None and u["depth"] is not None:
            return float(abs(f["depth"][c] - u["depth"]))
        return 0.0 if u.get("row") is not None and int(f["row"][c]) == u["row"] else None

    def lfp_window(self, start, seconds=2.0):
        f = self.neu["lfp"]
        n = int(min(seconds * f["fs"], f["x"].shape[1]))
        i = int(np.clip((start - f["start"]) * f["fs"], 0, f["x"].shape[1] - n))
        return dict(start=i / f["fs"] + f["start"], fs=f["fs"], x=f["x"][:, i:i + n])

    def spikes_and_waves(self, unit, chan, stretch=None, waves=6.0, window=250.0):
        """Does this neuron follow the waves on this LFP channel? See lfp.follow. window: milliseconds each side of a spike."""
        f = self.neu.get("lfp")
        if not f:
            raise ValueError("This recording has no LFP in it.")
        s, x, fs = self.neu["units"][unit]["spikes"] - f["start"], f["x"][chan], f["fs"]
        if stretch:
            a, b = (int(np.clip((v - f["start"]) * fs, 0, len(x))) for v in stretch)
            if b - a < 20 * fs:
                raise ValueError("This stretch holds under 20 seconds of LFP, which is too little. Choose a longer one.")
            s, x = s - a / fs, x[a:b]
        return dict(lfp.follow(s, x.astype(float), fs, seed=unit, waves=waves, window=window / 1e3), apart=self._apart(self.neu["units"][unit], f, chan), trials=bool(self.neu["trials"]))

    def model_drive(self, unit, group):
        return model.drive(self.neu, unit, group)

    def population_path(self, group, stretch=None):
        return neurons.population_path(self._rec(group, stretch), group)

    # How sure are we? See sure.py. settings: which set of results it's about. Left out, it's the last analysis.
    def neuron_sure(self, unit, group=None, stretch=None, tune=None):
        return sure.neuron(self._rec(group, stretch), unit, group, tune)

    def population_sure(self, settings=None):
        return dict(together=sure.together(self._part("neu", self._used(settings)).out["pop"], np.random.default_rng(0)))

    def network_sure(self, settings=None):
        p = self._used(settings)
        q = self._part("fmri", p)
        return sure.network(q.bold, q.basis, p["kind"], p["density"], q.out["neff"], q.out["net"], q.out["detected"])

    def eeg_sure(self, settings=None, least=5.0):
        p = self._used(settings)
        q = self._part("eeg", p)
        bands = [(b["name"], b["lo"], b["hi"]) for b in q.out["bands"]]
        return dict(spectrum=sure.spectrum(q.ref, self.eeg["fs"], bands, p["psd_s"], least=least / 100, passed=(p["eeg_lo"], p["eeg_hi"]) if p["cut"] else None),
                    change=sure.comes_and_goes(q.spec, q.sf, bands), strongest=sure.strongest(q.power))

    def eeg_window(self, start, seconds=10.0, settings=None):
        e, clean = self.eeg, self._part("eeg", self._used(settings)).clean
        n = int(seconds * e["fs"])
        i = int(np.clip(start * e["fs"], 0, max(clean.shape[1] - n, 0)))
        return dict(start=i / e["fs"], fs=e["fs"], x=clean[:, i:i + n])

    # -------------------------------------------------------------- other tools
    def send_files(self, what, settings=None):
        """Files for another tool. what: "eeg", "fmri" or "neurons". Text, or bytes for the EEG's own data."""
        out = dict(eeg=send.eeg, fmri=send.fmri, neurons=lambda s: {**send.spikes(s), **send.trials(s)})[what](self)
        if what != "neurons" and self.events:
            out.update(send.events(self, settings, what))
        return dict(names=list(out), files=list(out.values()))

    # --------------------------------------------------------- machine learning
    def learn_table(self, source, kinds=None):
        """The table a model would learn from: trials by inputs. See tables.make."""
        q = tables.make(self, source, kinds)
        x = q["x"]
        sd = x.std(0)
        return dict(x=((x - x.mean(0)) / np.where(sd > 0, sd, 1)).astype(np.float32), names=q["names"], y=q["y"].astype(np.int32), labels=q["labels"], start=q["start"], notes=q["notes"], win=q["win"], unit=q["unit"], count=np.bincount(q["y"], minlength=len(q["labels"])).astype(np.int32))

    def _learn(self, source, kinds, model):
        q = tables.make(self, source, kinds)
        return q, (q["x"], q["y"], q["start"], q["stop"]), dict(model=model.get("model", "ridge"), squeeze=bool(model.get("squeeze")), pick=int(model.get("pick") or 0), seed=int(model.get("seed") or 0))

    def learn_score(self, source, kinds, model):
        """How well a model does on trials it hasn't seen. See learn.score."""
        q, data, how = self._learn(source, kinds, model)
        return dict(learn.score(*data, **how), labels=q["labels"], notes=q["notes"], win=q["win"])

    def learn_luck(self, source, kinds, model):
        _, data, how = self._learn(source, kinds, model)
        return learn.luck(*data, **how)

    def learn_matter(self, source, kinds, model):
        q, data, how = self._learn(source, kinds, model)
        if len(q["names"]) > 400:
            raise ValueError(f"There are {len(q['names'])} inputs, too many to test one by one. Choose fewer.")
        return dict(learn.matter(*data, **how), names=q["names"])

    def learn_more(self, source, kinds, model):
        _, data, how = self._learn(source, kinds, model)
        return learn.learning(*data, **how)

    def learn_through(self, source, kinds, model):
        q, (_, y, a, b), how = self._learn(source, kinds, model)
        return dict(learn.through(q["through"], y, a, b, model=how["model"], seed=how["seed"]), times=q["times"], wide=q["wide"])

    def learn_groups(self, source=None, kinds=None, settings=None, seed=0):
        """Do trials fall into groups, or neurons when there's no source? See learn.groups."""
        if source is None:
            x, names, at = tables.cells(self, self._used(settings))
            return dict(learn.groups(x, seed=seed), names=names, rows=at.astype(np.int32), of="neurons")
        q = tables.make(self, source, kinds)
        x = np.sqrt(np.maximum(q["x"], 0)) if q["what"] == "rates" else q["x"]
        return dict(learn.groups(x, seed=seed), names=q["names"], y=q["y"].astype(np.int32), labels=q["labels"], start=q["start"], of="trials")

    def series(self, elec, settings=None):
        """One electrode, all the way through, with any filter, cleanup or stretch of time. For people's own modules."""
        x = self._part("eeg", self._used(settings)).clean[elec]
        if len(x) > 4_000_000:
            raise ValueError("This EEG is too long to hand over whole. Plug in a Time stretch first.")
        return dict(fs=self.eeg["fs"], x=x)

    def window_fc(self, t, seconds=60.0, settings=None):
        """Connectivity in a short window around time t."""
        q, tr = self._part("fmri", self._used(settings)), self.fmri["tr"]
        z, t0 = q.bold, q.out["t0"]
        w = max(int(round(seconds / tr)), 8)
        i = int(np.clip(round((t - t0) / tr) - w // 2, 0, max(z.shape[1] - w, 0)))
        return dict(fc=connect.corr(z[:, i:i + w]), start=t0 + i * tr, end=t0 + min(i + w, z.shape[1]) * tr)

    # --------------------------------------------------------------- compare
    def compare(self, what, a, b, unit=0, ev=None, settings=None, form=0.01, smooth=40.0):
        """Is B different from A? a, b: ["type", a kind of trial], ["event", a kind of event] or ["time", from, to].

        what: rate (every neuron), response (one neuron), links (fMRI connections), active (fMRI response to events),
        spectrum or bands (EEG rhythms), or erp (EEG after events). Every difference is B minus A.
        """
        p, kind = self._used(settings), a[0]
        if kind != b[0]:
            raise ValueError("A and B have to be the same sort of thing: two trial types, two kinds of event, or two stretches of time.")
        if list(a) == list(b):
            raise ValueError("A and B are the same, so there is nothing to compare.")
        p["stretch"] = None
        spans = [(float(s[1]), float(s[2])) for s in (a, b)] if kind == "time" else None
        can = dict(rate=("type", "time"), response=("type", "time"), links=("time",), active=("event",), spectrum=("event", "time"), bands=("event", "time"), erp=("event", "time"))
        if kind not in can[what]:
            words = dict(type="two trial types", event="two kinds of event", time="two stretches of time")
            raise ValueError(f"This can’t be compared between {words[kind]}. Use {' or '.join(words[k] for k in can[what])} instead.")
        out = getattr(self, "_versus_" + ("eeg" if what in ("spectrum", "bands") else what))(p, a, b, spans, what=what, unit=unit, ev=ev, form=form, smooth=smooth / 1e3)
        n = out.pop("n")
        q = dict(out, what=what, kind=kind, n=n, one=kind == "time", warn=versus.warnings(*n, out.pop("of", "trials"), spans))
        q.pop("of", None)
        return q

    def _sides(self, ev, a, b):
        for s in (a, b):
            if s[1] not in ev["labels"]:
                raise ValueError(f"Too few “{s[1]}” to compare. At least 5 are needed.")
        return ev["labels"].index(a[1]), ev["labels"].index(b[1])

    def _versus_rate(self, p, a, b, spans, **_):
        if spans:
            x, c = versus.rates_by_time(self.neu, spans)
        else:
            ev = neurons.events(self.neu, p["group"])
            x, c = versus.rates_by_trial(self.neu, ev, *self._sides(ev, a, b))
        r = versus.rows(x, c, runs=False if spans else None)
        return dict(r, rank=_rank(r), n=(int((~c).sum()), int(c.sum())))

    def _versus_response(self, p, a, b, spans, unit=0, form=0.01, smooth=0.04, **_):
        ev, s = neurons.events(self.neu, p["group"]), self.neu["units"][unit]["spikes"]
        if spans:
            k = [(ev["start"] >= q[0]) & (ev["stop"] <= q[1]) for q in spans]
            keep, c = k[0] ^ k[1], k[1]
        else:
            i, j = self._sides(ev, a, b)
            keep, c = np.isin(ev["cond"], (i, j)), ev["cond"] == j
        c = c[keep]
        if min(c.sum(), (~c).sum()) < versus.LEAST:
            raise ValueError("Fewer than 5 trials on one side. Choose longer stretches.")
        x, t = versus.responses(s, ev["start"][keep], ev["stop"][keep], c, smooth=smooth)
        r = versus.maps(x, c, np.zeros((0, 2), int), form=form, runs=False if spans else None)
        return dict(r, x=t, rank=None, n=(int((~c).sum()), int(c.sum())))

    def _versus_links(self, p, a, b, spans, **_):
        if p["kind"] == "partial":
            raise ValueError("Partial correlation has no simple interval, so two stretches can’t be compared with it. Switch the measure to Correlation.")
        q = [self._part("fmri", {**p, "stretch": s}).out for s in spans]
        r = versus.links(q[0]["fc"], q[1]["fc"], q[0]["neff"].astype(float), q[1]["neff"].astype(float))
        i, j = np.triu_indices(len(r["a"]), 1)
        o = np.argsort(-np.abs(r["t"][i, j]), kind="stable")[:2000]
        i, j = i[o], j[o]
        rank = dict(i=i, j=j, tested=len(r["a"]) * (len(r["a"]) - 1) // 2, passed=int((r["q"][np.triu_indices(len(r["a"]), 1)] < 0.05).sum()), **{k: r[k][i, j] for k in ("a", "b", "diff", "lo", "hi", "q")})
        return dict(r, rank=rank, order=q[0]["order"], n=tuple(int(round((s[1] - s[0]) / self.fmri["tr"])) for s in spans), of="images")

    def _versus_active(self, p, a, b, spans, **_):
        q = self._part("glm", p)
        i, j = self._sides(q.ev, a, b)
        r = versus.activation(self.fmri["ts"], self.fmri["tr"], q.ev, i, j, **q.how)
        return dict(r, rank=_rank(r), n=(int(q.out["count"][i]), int(q.out["count"][j])), of="events")

    def _versus_eeg(self, p, a, b, spans, what, form=0.01, **_):
        fs, by = self.eeg["fs"], p["offset"] if self.together else 0.0
        if spans:
            x = self._mended(self._mend(p["mend"]))
            x = x - x.mean(0) if p["reref"] else x
            if p["cut"]:
                x = signal.bandpass_fir(x, fs, p["eeg_lo"], p["eeg_hi"])
            pw, f, c = versus.spectra_by_time(x, fs, [(s[0] + by, s[1] + by) for s in spans])
            of = "blocks"
        else:
            q = self._part("erp", p)
            i, j = self._sides(dict(labels=q.out["labels"]), a, b)
            keep = np.isin(q.trials["cond"], (i, j))
            at, c = q.at[keep], (q.trials["cond"] == j)[keep]
            ok = at + 1.0 <= x_end(q.x, fs)
            pw, f = versus.spectra(q.x, fs, at[ok], 1.0)
            c, of = c[ok], "events"
        if min(c.sum(), (~c).sum()) < versus.LEAST:
            raise ValueError("Fewer than 5 clean events on one side.")
        n = (int((~c).sum()), int(c.sum()))
        runs = False if spans else None
        if what == "bands":
            every = [q for q in BANDS if q[1] < fs / 2 - 1]
            r = versus.rows(versus.bands(pw, f, [(lo, hi) for _, lo, hi in every]), c, runs)
            nc = len(self.eeg["names"])
            rank = _rank(r)
            rank.update(i=rank["i"] % nc, j=rank["i"] // nc)
            shape = lambda v: v.reshape(len(every), nc) if isinstance(v, np.ndarray) and v.size == nc * len(every) else v
            return dict({k: shape(v) for k, v in r.items()}, rank=rank, n=n, of=of)
        r = versus.maps(versus.decibels(pw), c, evoked.neighbours(self.eeg["unit"], self.eeg["placed"]), form=form, runs=runs)
        return dict(r, x=f, rank=_peaks(r), n=n, of=of)

    def _versus_erp(self, p, a, b, spans, ev=None, form=0.01, **_):
        q = self._part("erp", p)
        cond = q.trials["cond"]
        if spans:
            i = q.out["labels"].index(ev) if ev in q.out["labels"] else 0
            at = q.at - (p["offset"] if self.together else 0.0)
            k = [(cond == i) & (at >= s[0]) & (at < s[1]) for s in spans]
            keep, c = k[0] ^ k[1], k[1]
        else:
            i, j = self._sides(dict(labels=q.out["labels"]), a, b)
            keep, c = np.isin(cond, (i, j)), cond == j
        c = c[keep]
        if min(c.sum(), (~c).sum()) < versus.LEAST:
            raise ValueError("Fewer than 5 clean events on one side.")
        e, t = evoked.coarser(q.trials["e"][keep], q.trials["t"], self.eeg["fs"])
        after = t > 0
        r = versus.maps(e[..., after], c, evoked.neighbours(self.eeg["unit"], self.eeg["placed"]), form=form, runs=False if spans else None)
        rank = _peaks(r)
        whole = versus.welch(e.reshape(len(e), -1), c)
        r.update({k: v.reshape(e.shape[1:]) for k, v in whole.items()})
        return dict(r, x=t, first=int(np.flatnonzero(after)[0]), rank=rank, n=(int((~c).sum()), int(c.sum())), of="events")

    # ----------------------------------------------------------------- export
    def table(self, what, settings=None):
        import csv
        import io
        r, out = self.results if settings is None else self._all(self._used(settings)), io.StringIO()
        w = csv.writer(out, lineterminator="\n")
        fmt = lambda v: f"{v:.6g}"
        if what == "connectivity":
            names = self.fmri["names"]
            w.writerow(["region"] + names)
            for n, row in zip(names, r["fmri"]["fc"]):
                w.writerow([n] + [fmt(v) for v in row])
        elif what == "regions":
            f = r["fmri"]
            w.writerow("region x_mm y_mm z_mm network mean_correlation degree clustering betweenness".split())
            for i, n in enumerate(self.fmri["names"]):
                w.writerow([n] + [fmt(v) for v in self.fmri["xyz"][i]] + [f["nets"][f["net"][i]]] +
                           [fmt(f[k][i]) for k in ("strength", "degree", "clustering", "betweenness")])
        elif what == "signals":
            f = r["fmri"]
            w.writerow(["time"] + self.fmri["names"])
            for i, row in enumerate(f["ts"].T):
                w.writerow([fmt(f["t0"] + i * f["tr"])] + [fmt(v) for v in row])
        elif what == "coupling":
            c = r["coupling"]
            w.writerow(["band", "electrode", "region", "r", "q_fdr"])
            for b, band in enumerate(r["eeg"]["bands"]):
                for e, en in enumerate(self.eeg["names"]):
                    for i, rn in enumerate(self.fmri["names"]):
                        w.writerow([band["name"], en, rn, fmt(c["r"][b, e, i]), fmt(c["q"][b, e, i])])
        elif what == "events":
            q = r["ev"]
            w.writerow(["onset", "duration", "trial_type"])
            for a, z, c in zip(q["start"], q["stop"], q["cond"]):
                w.writerow([fmt(a), fmt(z - a), q["labels"][c]])
        elif what == "evoked":
            q = r["erp"]
            w.writerow("event trials electrode time_s mean_uV low_95 high_95".split())
            for i, label in enumerate(q["labels"]):
                for e, name in enumerate(self.eeg["names"]):
                    for t, m, h in zip(q["times"], q["mean"][i, e], q["half"][i, e]):
                        if np.isfinite(m):
                            w.writerow([label, int(q["kept"][i]), name, f"{t:.4f}", fmt(m), fmt(m - h), fmt(m + h)])
        elif what == "activation":
            q = r["glm"]
            w.writerow(["event", "region", "effect_" + ("percent" if q["unit"] == "%" else "sd"), "low_95", "high_95", "t", "p", "q_fdr"])
            for i, label in enumerate(q["labels"]):
                for j, name in enumerate(self.fmri["names"]):
                    w.writerow([label, name] + [fmt(q[k][i, j]) for k in ("effect", "lo", "hi", "t", "p", "q")])
        elif what == "neurons":
            q, t = r["neu"], r["neu"]["tuning"]
            best = t is not None and t["p"] is not None
            w.writerow("neuron area depth rate_hz rate_low_95 rate_high_95 gaps_under_1.5ms cv local_variation trough_to_peak_ms".split() +
                       ("prefers p q_fdr selectivity selectivity_by_chance".split() if best else []))
            opt = lambda v: "" if v is None or not np.isfinite(v) else fmt(v)
            for i, u in enumerate(self.neu["units"]):
                w.writerow([u["name"], u["area"], opt(u["depth"])] + [opt(q[k][i]) for k in ("rate", "rate_lo", "rate_hi", "short", "cv", "lv", "width")] +
                           ([q["trials"]["labels"][t["best"][i]]] + [fmt(t[k][i]) for k in ("p", "q", "select", "chance")] if best else []))
        elif what == "tuning":
            q, t = r["neu"]["trials"], r["neu"]["tuning"]
            w.writerow("neuron condition rate_hz low_95 high_95".split())
            for i, u in enumerate(self.neu["units"]):
                for k, label in enumerate(q["labels"]):
                    w.writerow([u["name"], label] + [fmt(t[c][i, k]) for c in ("mean", "lo", "hi")])
        elif what == "eeg_power":
            e = r["eeg"]
            w.writerow(["electrode"] + [b["name"] + "_uV2" for b in e["bands"]])
            for i, n in enumerate(self.eeg["names"]):
                w.writerow([n] + [fmt(v) for v in e["power"][:, i].mean(1)])
        else:
            raise ValueError("Unknown table.")
        return dict(text=out.getvalue())
