"""One workspace: loaded recordings, settings, and results."""
import json
import re
import numpy as np
from . import connect, layout, model, neurons, readers, sample, signal, sure

BANDS = [("Delta", 1, 4), ("Theta", 4, 8), ("Alpha", 8, 13), ("Beta", 13, 30), ("Gamma", 30, 45)]
DEFAULTS = dict(lo=0.01, hi=0.1, gsr=False, kind="correlation", density=0.1,
                eeg_lo=1.0, eeg_hi=40.0, reref=True, offset=0.0, group=None)
TICK = 1e-5     # spike times are sent as whole numbers of this many seconds
_YEO = {"vis": "Visual", "sommot": "Motor", "dorsattn": "Dorsal attention", "salventattn": "Salience",
        "limbic": "Limbic", "cont": "Control", "default": "Default"}


class Session:
    def __init__(self):
        self.fmri = self.eeg = self.neu = self.scan = self.atlas = self.labels = self.sidecar_tr = None
        self.simulated = self.together = False
        self.notes = []
        self.results = {}
        self._waiting = None      # a trial table that arrived before its spikes

    # ---------------------------------------------------------------- loading
    def load_sample(self, kind="scan"):
        """kind: "scan" for fMRI and EEG, "neurons" for a probe recording."""
        self.__init__()
        if kind == "neurons":
            self.neu, self.simulated = neurons.make_sample(), True
            return self.info()
        s = sample.make()
        self.fmri = dict(ts=s["bold"], tr=s["tr"], xyz=s["xyz"], names=s["names"], net=s["net"],
                         nets=list(sample.NETS), placed=True, source="simulated", volume=None)
        self._set_eeg(s["eeg"], s["fs"], s["channels"], [])
        self.simulated = self.together = True
        return self.info()

    def open(self, files, tr=None, fs=None, table="fmri", together=False):
        """files: list of (name, bytes). Works out what each file is."""
        if self.simulated:
            self.__init__()
        self.notes, self._waiting = [], None
        rebuilt = False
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
                x, rate, names, units, notes = readers.read_edf(raw)
                self.notes += notes
                scale = np.array([{"mv": 1e3, "v": 1e6, "nv": 1e-3}.get(u.lower(), 1) for u in units], np.float32)
                self._set_eeg(x * scale[:, None], rate, names, units)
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
        if self._waiting:
            raise ValueError("The trial table needs a recording to go with it. Add the spikes (unit and time columns) or an .nwb file too.")
        return self.info()

    def _set_neurons(self, rec):
        waiting, self._waiting = self._waiting, None
        if waiting:
            rec = neurons.finish(rec["units"], {**rec["trials"], **waiting}, rec["notes"])
        self.notes += rec["notes"]
        if rec["duration"] > 2 ** 31 * TICK * 0.99:
            raise ValueError("Recordings longer than about 5.9 hours aren't supported yet.")
        self.neu = rec

    def _table(self, name, raw, tr, fs, table):
        head, rows = readers.read_table(raw)
        low = [h.lower() for h in head]
        if "index" in low and "name" in low:
            i, j = low.index("index"), low.index("name")
            self.labels = {int(float(r[i])): r[j] for r in rows if len(r) > max(i, j)}
            return True
        if "unit" in low and "time" in low:
            self._set_neurons(neurons.read_spike_table(head, rows))
            return False
        if {"start", "start_time", "onset"} & set(low) and {"stop", "stop_time", "end", "offset"} & set(low):
            t = {re.sub(r"\.\w+$", "", name): neurons.read_trial_table(head, rows)}
            if self.neu:
                self.neu = neurons.finish(self.neu["units"], {**self.neu["trials"], **t}, [])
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
        out = dict(simulated=self.simulated, together=self.together, notes=list(self.notes), fmri=None, eeg=None, neu=None)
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
                              wave_fs=u[0]["wave_fs"] if same else None)
        if self.fmri and self.eeg:
            out["nearest"] = layout.nearest_electrode(self.fmri["xyz"], self.eeg["unit"])
        return out

    # ---------------------------------------------------------------- analyse
    def analyze(self, **settings):
        p = {**DEFAULTS, **settings}
        out = dict(settings=p)
        if self.fmri:
            out["fmri"] = self._fmri(p)
        if self.eeg:
            out["eeg"] = self._eeg(p)
        if self.neu:
            out["neu"] = self._neurons(p)
        if self.together:
            try:
                out["coupling"] = self._couple(p)
            except ValueError as e:
                out["coupling_error"] = str(e)
        self.results = out
        return out

    def _fmri(self, p):
        f = self.fmri
        x = signal.detrend(f["ts"].astype(float))
        dof_lost = 0
        if p["gsr"]:
            g = x.mean(0)
            x = x - np.outer(x @ g / (g @ g), g)
            dof_lost = 1
        self._basis, k = signal.dct_band(x.shape[1], f["tr"], p["lo"], min(p["hi"], 0.5 / f["tr"]))
        z = signal.zscore(signal.project(x, self._basis))
        self._bold = z
        neff = connect.independent(x @ self._basis) - dof_lost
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
        return dict(ts=z, tr=f["tr"], fc=r, shrink=shrink, waves=k, neff=neff.astype(np.float32) if p["kind"] != "partial" else None,
                    neff_mid=float(np.median(neff)) if p["kind"] != "partial" else None,
                    adjacency=a.astype(np.uint8), net=net, nets=nets, detected=f["net"] is None, order=order,
                    strength=(np.where(np.eye(len(r)), 0, r)).sum(1) / (len(r) - 1),
                    degree=g["degree"], clustering=g["clustering"], betweenness=g["betweenness"],
                    efficiency=g["efficiency"], modularity=q, communities=int(com.max() + 1))

    def _eeg(self, p):
        e = self.eeg
        x = e["x"] - e["x"].mean(0) if p["reref"] else e["x"]
        self._ref = x
        self._clean = signal.bandpass_fir(x, e["fs"], p["eeg_lo"], p["eeg_hi"])
        f, psd = signal.welch(x, e["fs"])
        keep = (f > 0) & (f <= min(50, e["fs"] / 2))
        dur = x.shape[1] / e["fs"]
        if self.together:
            step, start = self.fmri["tr"], p["offset"]
            n = min(self.fmri["ts"].shape[1], int((dur - start) / step) + 1)
        else:
            step, start = max(1.0, dur / 1200), 0.0
            n = int(dur / step)
        times = start + np.arange(max(n, 1)) * step
        sf, spec = signal.spectrogram(x, e["fs"], times)
        self._spec, self._sf = spec, sf
        df = sf[1] - sf[0]
        bands = [b for b in BANDS if b[1] < e["fs"] / 2 - 1]
        power = np.stack([spec[:, :, (sf >= lo) & (sf < hi)].sum(-1) * df for _, lo, hi in bands])
        self._power = power
        return dict(f=f[keep], psd=psd[:, keep], sf=sf, spec=np.log10(np.maximum(spec, 1e-8)), times=np.arange(len(times)) * step,
                    step=step, bands=[dict(name=b[0], lo=b[1], hi=b[2]) for b in bands], power=power)

    def _couple(self, p):
        """Does EEG power, delayed by the blood response, track fMRI?"""
        tr = self.fmri["tr"]
        n = self._power.shape[2]
        if n < 40:
            raise ValueError("The recordings overlap for fewer than 40 volumes, which is too short to compare them.")
        logp = signal.zscore(np.log(np.maximum(self._power, 1e-12)))
        h = signal.hrf(tr)
        nb, nc, _ = logp.shape
        flat = logp.reshape(nb * nc, n)
        lead = np.repeat(flat[:, :1] * 0, len(h), 1)
        pred = np.stack([np.convolve(v, h)[len(lead[0]):len(lead[0]) + n] for v in np.hstack([lead, flat])])
        x = signal.detrend(self.fmri["ts"][:, :n].astype(float))
        lost = 0
        basis, k = signal.dct_band(n, tr, p["lo"], min(p["hi"], 0.5 / tr))
        if p["gsr"]:
            g = x.mean(0)
            x = x - np.outer(x @ g / (g @ g), g)
            lost = 1
        waves, pred = x @ basis, signal.detrend(pred) @ basis
        neff = connect.independent(pred, waves) - lost
        bold, pred = waves @ basis.T, pred @ basis.T
        r = connect.cross_corr(pred, bold)
        q = connect.fdr(connect.fisher_p(r, neff))
        shape = (nb, nc, len(bold))
        return dict(r=r.reshape(shape), q=q.reshape(shape), neff=neff.reshape(shape).astype(np.float32),
                    predicted=signal.zscore(pred).reshape(nb, nc, n), volumes=n)

    def _neurons(self, p):
        rec = self.neu
        ids = [g["id"] for g in neurons.groupings(rec)]
        table, _, at = (p["group"] or "").partition("@")
        if table not in ids:
            p["group"], at = ids[0] if ids else None, ""
        if at and not any(q["id"] == at and p["group"].startswith(q["table"] + "/") for q in neurons.lineups(rec)):
            p["group"] = table
        m = [neurons.metrics(u, rec["duration"]) for u in rec["units"]]
        bins = int(np.clip(rec["duration"] / 0.25, 50, 1500))
        rate = neurons.smooth(neurons.binned(rec, bins), 2.0)
        sd = rate.std(1, keepdims=True)
        lo, hi = sure.rates(rec["units"], rec["duration"])
        out = dict(pop=((rate - rate.mean(1, keepdims=True)) / np.maximum(sd, 1e-9)).astype(np.float32), step=rec["duration"] / bins,
                   **{k: [q[k] for q in m] for k in ("rate", "short", "cv", "lv", "width")}, rate_lo=lo, rate_hi=hi, trials=None, tuning=None)
        if p["group"]:
            out["trials"] = neurons.events(rec, p["group"])
            out["tuning"] = neurons.tuning(rec, p["group"])
        return out

    # ------------------------------------------------------------- on request
    def neuron_response(self, unit, group, step=0.02):
        return neurons.response(self.neu, unit, group, step)

    def model_drive(self, unit, group):
        return model.drive(self.neu, unit, group)

    def population_path(self, group):
        return neurons.population_path(self.neu, group)

    # How sure are we? See sure.py
    def neuron_sure(self, unit, group=None):
        return sure.neuron(self.neu, unit, group)

    def population_sure(self):
        return dict(together=sure.together(self.results["neu"]["pop"], np.random.default_rng(0)))

    def network_sure(self):
        f, p = self.results["fmri"], self.results["settings"]
        return sure.network(self._bold, self._basis, p["kind"], p["density"], f["neff"], f["net"], f["detected"])

    def eeg_sure(self):
        bands = [(b["name"], b["lo"], b["hi"]) for b in self.results["eeg"]["bands"]]
        return dict(spectrum=sure.spectrum(self._ref, self.eeg["fs"], bands), change=sure.comes_and_goes(self._spec, self._sf, bands),
                    strongest=sure.strongest(self._power))

    def eeg_window(self, start, seconds=10.0):
        e = self.eeg
        n = int(seconds * e["fs"])
        i = int(np.clip(start * e["fs"], 0, max(self._clean.shape[1] - n, 0)))
        return dict(start=i / e["fs"], fs=e["fs"], x=self._clean[:, i:i + n])

    def window_fc(self, t, seconds=60.0):
        """Connectivity in a short window around time t."""
        z, tr = self._bold, self.fmri["tr"]
        w = max(int(round(seconds / tr)), 8)
        i = int(np.clip(round(t / tr) - w // 2, 0, max(z.shape[1] - w, 0)))
        return dict(fc=connect.corr(z[:, i:i + w]), start=i * tr, end=min(i + w, z.shape[1]) * tr)

    # ----------------------------------------------------------------- export
    def table(self, what):
        import csv
        import io
        r, out = self.results, io.StringIO()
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
                w.writerow([fmt(i * f["tr"])] + [fmt(v) for v in row])
        elif what == "coupling":
            c = r["coupling"]
            w.writerow(["band", "electrode", "region", "r", "q_fdr"])
            for b, band in enumerate(r["eeg"]["bands"]):
                for e, en in enumerate(self.eeg["names"]):
                    for i, rn in enumerate(self.fmri["names"]):
                        w.writerow([band["name"], en, rn, fmt(c["r"][b, e, i]), fmt(c["q"][b, e, i])])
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
