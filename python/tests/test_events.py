"""Events: reading them, average responses, the cluster test and the fMRI model, against SciPy and known answers."""
import sys
import unittest
from pathlib import Path

import numpy as np

sys.path[:0] = [str(Path(__file__).resolve().parents[1]), str(Path(__file__).resolve().parents[1] / "measure"), str(Path(__file__).resolve().parent)]
from neurobridge import Session, events, evoked, glm, readers, signal  # noqa: E402
from neurobridge.wire import pack  # noqa: E402
import events as measure  # noqa: E402
from test_engine import edf  # noqa: E402

BIDS = "onset\tduration\ttrial_type\tresponse_time\n" + "".join(f"{4 + 8 * i}\t{'n/a' if i == 3 else 1.5}\t{'face' if i % 2 else 'house'}\t{'n/a' if i % 5 else 0.4}\n" for i in range(24))


def edf_plus(x, fs, names, said, kind="EDF+C", starts=None, bdf=False, room=60):
    """An EDF+ or BDF+ file, one second to a record. said: [(start, duration or None, text)]. starts: when each record began."""
    ns, sec, w = len(names), x.shape[1] // fs, 3 if bdf else 2
    f = lambda v, n: str(v).ljust(n).encode()
    lab = ("BDF" if bdf else "EDF") + " Annotations"
    top = 2 ** (8 * w - 1)
    starts = list(range(sec)) if starts is None else starts
    h = (b"\xffBIOSEMI" if bdf else f(0, 8)) + f("X", 80) + f("Y", 80) + f("01.01.26", 8) + f("00.00.00", 8) + f(256 * (ns + 2), 8) + f(kind, 44) + f(sec, 8) + f(1, 8) + f(ns + 1, 4)
    for vals, n in ((names + [lab], 16), ([""] * (ns + 1), 80), (["uV"] * ns + [""], 8), ([-500] * ns + [-1], 8), ([500] * ns + [1], 8),
                    ([-top] * (ns + 1), 8), ([top - 1] * (ns + 1), 8), ([""] * (ns + 1), 80), ([fs] * ns + [room], 8), ([""] * (ns + 1), 32)):
        h += b"".join(f(v, n) for v in vals)
    dig = np.round((x + 500) / 1000 * (2 * top - 1) - top).astype("<i4")
    for i in range(sec):
        h += b"".join(v.tobytes()[k:k + w] for v in dig[:, i * fs:(i + 1) * fs] for k in range(0, 4 * fs, 4))
        t = f"+{starts[i]}\x14\x14\0".encode()
        for a, d, text in said:
            if starts[i] <= a < (starts[i + 1] if i + 1 < sec else starts[i] + 1):
                t += f"+{a}".encode() + (f"\x15{d}".encode() if d else b"") + b"\x14" + text.encode() + b"\x14\0"
        assert len(t) <= room * w
        h += t.ljust(room * w, b"\0")
    return h


class Reading(unittest.TestCase):
    def setUp(self):
        r = np.random.default_rng(0)
        self.x = r.standard_normal((3, 200 * 200)) * 20
        self.edf = ("r.edf", edf(self.x, 200, ["O1", "Cz", "Fz"]))

    def test_bids_table(self):
        s = Session()
        i = s.open([("sub-01_events.tsv", BIDS.encode()), self.edf])          # in either order
        self.assertEqual(i["events"]["count"], 24)
        self.assertEqual(i["events"]["groups"][0]["id"], "sub-01_events/trial_type")
        ev = s.part("ev")["out"]
        self.assertEqual((ev["labels"], list(ev["count"])), (["face", "house"], [12, 12]))
        np.testing.assert_allclose(ev["start"], 4 + 8 * np.arange(24))
        self.assertEqual(ev["stop"][3] - ev["start"][3], 0)                   # a missing duration is a moment
        np.testing.assert_allclose(s.part("ev", ev_offset=0.04)["out"]["start"], ev["start"] + 0.04)
        np.testing.assert_allclose(s.part("ev", stretch=[0, 100])["out"]["start"], ev["start"][ev["start"] < 100])

    def test_other_tables(self):
        head, rows = readers.read_table(b"onset,stop,code\n1,2,1\n5,6.5,2\n,3,1\n9,8,2\n")
        t, notes = events.read_event_table(head, rows)
        np.testing.assert_allclose(t["stop_time"] - t["start_time"], [1, 1.5, 0])      # an end before the start is no length
        self.assertIn("1 event without a start time", notes[0])
        s = Session()                                                         # start and stop columns next to an EEG file are events too
        s.open([self.edf, ("t.csv", ("start,stop,kind\n" + "".join(f"{5 * i + 3},{5 * i + 4},{'ab'[i % 2]}\n" for i in range(30))).encode())])
        self.assertEqual(s.part("ev")["out"]["labels"], ["a", "b"])
        with self.assertRaisesRegex(ValueError, "needs a recording"):
            Session().open([("e.tsv", BIDS.encode())])
        with self.assertRaisesRegex(ValueError, "onset"):
            events.read_event_table(["onset", "duration"], [["x", "1"]])

    def test_events_beside_neurons_are_trials(self):
        t = np.sort(np.random.default_rng(1).uniform(0, 200, 4000))
        s = Session()
        i = s.open([("e.tsv", BIDS.encode()), ("s.csv", ("unit,time\n" + "".join(f"{k % 2},{v:.5f}\n" for k, v in enumerate(t))).encode())])
        self.assertIsNone(i["events"])
        self.assertIn("e/trial_type", [g["id"] for g in i["neu"]["groups"]])

    def test_annotations(self):
        said = [(3.25, 0.5, "Tone"), (10.0, None, "Tone, high – é"), (3.25, None, "Again")] + [(20 + 2 * k, None, "Tone") for k in range(8)]
        for bdf in (False, True):
            x, fs, names, _, notes, got = readers.read_edf(edf_plus(self.x[:, :200 * 60], 200, ["O1", "Cz", "Fz"], said, "BDF+C" if bdf else "EDF+C", bdf=bdf))
            self.assertEqual((names, fs, notes), (["O1", "Cz", "Fz"], 200, []))
            np.testing.assert_allclose(x, self.x[:, :200 * 60], atol=0.01)
            self.assertEqual(got[:3], [(3.25, 0.0, "Again"), (3.25, 0.5, "Tone"), (10.0, 0.0, "Tone, high – é")])
        s = Session()
        i = s.open([("a.edf", edf_plus(self.x[:, :200 * 60], 200, ["O1", "Cz", "Fz"], said))])
        self.assertEqual(i["events"]["inside"], ["annotations"])
        s.open([self.edf])                                                    # another recording doesn't keep the first one's events
        self.assertEqual(s.events, {})

    def test_events_belong_to_their_recording(self):
        scan = lambda seed: ("time," + ",".join(f"r{k}" for k in range(5)) + "\n" + "\n".join(",".join(f"{v:.4f}" for v in [2 * i, *(1000 + np.random.default_rng(seed + i).standard_normal(5))]) for i in range(100))).encode()
        s, ev = Session(), ("e.tsv", BIDS.encode())
        s.open([self.edf, ev])
        s.open([("scan.csv", scan(0))])                                       # adding the scan that goes with it keeps them
        self.assertEqual(list(s.events), ["e"])
        s.open([("other.edf", self.edf[1])])                                  # another EEG recording doesn't
        self.assertEqual(s.events, {})
        s.open([ev, ("r.par", "\n".join("1 2 3 4 5 6" for _ in range(100)).encode())])
        self.assertTrue(s.events and s.motion)
        s.open([("scan2.csv", scan(500))])
        self.assertTrue(not s.events and s.motion is None)

    def test_gaps_in_time(self):
        """After a gap, the samples are moved up. Events have to move with them."""
        starts = list(range(20)) + [100 + k for k in range(20)]
        x, _, _, _, notes, got = readers.read_edf(edf_plus(self.x[:, :200 * 40], 200, ["O1", "Cz", "Fz"], [(5.5, None, "a"), (60, None, "lost"), (103.25, None, "b")], "EDF+D", starts))
        self.assertEqual(got, [(5.5, 0.0, "a"), (23.25, 0.0, "b")])
        self.assertIn("1 event fell outside", " ".join(notes))

    def test_head_movement(self):
        r, n = np.random.default_rng(2), 100
        ts = ("scan.csv", ("time," + ",".join(f"r{k}" for k in range(5)) + "\n" + "\n".join(",".join(f"{v:.4f}" for v in [2 * i, *(1000 + r.standard_normal(5))]) for i in range(n))).encode())
        move = r.standard_normal((n, 6))
        names = "trans_x trans_y trans_z rot_x rot_y rot_z".split()
        fmriprep = "csf\t" + "\t".join(names) + "\ttrans_x_derivative1\n" + "\n".join("0.1\t" + "\t".join(f"{v:.5f}" for v in m) + "\tn/a" for m in move)
        ev = ("e.tsv", BIDS.encode())
        for name, raw in (("confounds.tsv", fmriprep), ("rp_scan.txt", "\n".join("  ".join(f"{v:.5f}" for v in m) for m in move)), ("scan.par", "\n".join("  ".join(f"{v:.5f}" for v in m) for m in move))):
            s = Session()
            i = s.open([ts, ev, (name, raw.encode())])
            np.testing.assert_allclose(s.motion["x"], move.T, atol=1e-5)
            self.assertEqual(len(i["events"]["motion"]), 6)
            self.assertTrue(s.part("glm")["out"]["motion"] and not s.part("glm", motion=False)["out"]["motion"])
        s = Session()
        self.assertIn("head movement file has 90 rows", " ".join(s.open([ts, ev, ("scan.par", "\n".join(" ".join(map(str, m)) for m in move[:90]).encode())])["notes"]))
        self.assertIsNone(events.motion_columns(["x", "y", "z"]))


class TooFew(unittest.TestCase):
    def test_a_lone_marker_isnt_the_first_choice(self):
        """Many EEG files start with one marker of their own. A table with real events beside it comes first."""
        s = Session()
        s.open([("r.edf", edf(np.random.default_rng(0).standard_normal((4, 200 * 60)) * 20, 200, ["Cz", "Pz", "O1", "O2"]))])
        t = "onset\tduration\ttrial_type\n"
        s.open([("a_events.tsv", (t + "0\t1\tT0\n").encode())])
        s.open([("b_events.tsv", (t + "".join(f"{v}\t0.5\t{'xy'[v % 2]}\n" for v in range(3, 55, 3))).encode())])
        self.assertTrue(s.info()["events"]["groups"][0]["id"].startswith("b_events/"))
        self.assertEqual(s.analyze()["ev"]["labels"], ["x", "y"])


class Clusters(unittest.TestCase):
    def test_clumps_match_scipy(self):
        from scipy import ndimage
        r = np.random.default_rng(0)
        for p in (0.1, 0.35, 0.6):
            on = r.random((30, 7, 40)) < p
            g, where = evoked.clump(on, np.c_[np.arange(6), np.arange(1, 7)])
            for m in range(30):
                lab, n = ndimage.label(on[m])
                u = np.unique(g[m][g[m] >= 0])
                self.assertEqual(len(u), n)
                self.assertTrue((where[u] == m).all() and ((g[m] >= 0) == on[m]).all())
                for k in u:
                    self.assertEqual(len(np.unique(lab[g[m] == k])), 1)
        # Neighbours that aren't side by side in the list
        on = np.zeros((1, 4, 5), bool)
        on[0, 0, 1:3] = on[0, 3, 2:4] = on[0, 1, 2] = True
        g, _ = evoked.clump(on, np.array([[0, 3]]))
        self.assertTrue(g[0, 0, 1] == g[0, 3, 3] != g[0, 1, 2])
        self.assertEqual(len(evoked.clump(np.zeros((2, 3, 4), bool), np.zeros((0, 2), int))[1]), 0)

    def test_t_matches_scipy(self):
        from scipy import stats
        from neurobridge.sure import t_above
        for df in (6, 24, 300):
            self.assertAlmostEqual(evoked.t_for(0.01, df), stats.t.ppf(0.995, df), places=3)
        t, df = np.array([[0.5, 2.0], [3.0, 6.0]]), np.array([[5.0, 12.5], [40.0, 180.0]])
        np.testing.assert_allclose(t_above(t, df), stats.t.sf(t, df), rtol=1e-3)

    def test_neighbours_on_the_head(self):
        p = {(measure.sample.CHANNELS[a], measure.sample.CHANNELS[b]) for a, b in measure.PAIRS}
        self.assertTrue(("O1", "Oz") in p and ("Oz", "O2") in p and ("Fp1", "O1") not in p and ("C3", "C4") not in p)
        self.assertEqual(set(measure.PAIRS.ravel()), set(range(31)))          # nobody is alone

    def test_baseline_and_rejection(self):
        x = np.random.default_rng(1).standard_normal((3, 4000)) + np.array([[5], [0], [-3]])
        x[1, 1010:1015] += 300
        ev = dict(start=np.array([0.1, 5, 10, 15, 20, 25, 30, 39.9]), cond=np.array([0, 0, 1, 0, 0, 0, 0, 1]), labels=["a", "b"])
        q = evoked.trials(x, 100, ev, (-.2, .8), (-.2, 0), 100)
        self.assertEqual((list(q["kept"]), list(q["dropped"]), list(q["outside"])), ([5, 0], [0, 1], [1, 1]))
        self.assertEqual(int(q["blame"].argmax()), 1)
        np.testing.assert_allclose(q["e"][..., (q["t"] >= -.2) & (q["t"] <= 1e-9)].mean(-1), 0, atol=1e-12)
        mean, half = evoked.average(q, ev["labels"])
        self.assertTrue(np.isnan(mean[1]).all() and np.isfinite(mean[0]).all())
        self.assertEqual(int(evoked.trials(x, 100, ev, (-.2, .8), None, 0)["kept"].sum()), 6)

    def test_power_of_a_known_rhythm(self):
        t = np.arange(100 * 100) / 100
        f = evoked.speeds(100, (-.5, 1))
        for hz in (6, 10, 20):
            p = evoked.power(4 * np.sin(2 * np.pi * hz * t), 100, f)[:, 1000:-1000].mean(1)
            self.assertLess(abs(np.log(f[p.argmax()] / hz)), 0.07)
            at = evoked.power(4 * np.sin(2 * np.pi * hz * t), 100, np.array([hz]))[0, 1000:-1000]
            np.testing.assert_allclose(at, 10 * np.log10(16), atol=0.05)       # its height squared

    def test_false_alarms_in_responses(self):
        """With nothing planted. Longer runs are in python/measure/events.py."""
        for kind, runs in (("even", False), ("slow", True)):
            self.assertLessEqual(measure.eeg(kind, runs, 0, 60, seed=5), 9)

    def test_false_alarms_in_power(self):
        for kind, runs in (("even", False), ("slow", True)):
            self.assertLessEqual(measure.eeg(kind, runs, 0, 60, seed=6, power=True), 9)

    def test_power_changes_are_found(self):
        self.assertGreater(measure.eeg("slow", False, 0.8, 20, seed=7, power=True), 15)


class Model(unittest.TestCase):
    def test_expected_response(self):
        """One event: the blood response itself, whatever the scan's timing."""
        h = signal.hrf(0.01)
        for tr in (0.8, 2.0, 2.5):
            x = glm.expected(np.array([20.0]), np.array([4.0]), 60, tr)
            fine = np.convolve(np.ones(400), h)
            want = np.interp(np.arange(60) * tr - 20, np.arange(len(fine)) * 0.01, fine / fine.max(), left=0, right=0)
            np.testing.assert_allclose(x, want, atol=0.03)
            self.assertAlmostEqual(glm.expected(np.array([20.0, 20.0]), np.array([4.0, 4.0]), 60, tr).max(), 2 * x.max(), places=6)

    def test_fit_is_weighted_least_squares(self):
        r = np.random.default_rng(3)
        x, y = r.standard_normal((3, 120)), r.standard_normal((4, 120))
        b = glm.waves(120, 2.0)
        beta, se, df = glm.fit(y, x, b)
        self.assertEqual(beta.shape, (4, 3))
        plain = np.linalg.lstsq((x @ b[0]).T, (y @ b[0]).T, rcond=None)[0].T
        self.assertLess(np.abs(beta - plain).max(), 0.6 * se.max())           # even noise: weights change little
        np.testing.assert_allclose(glm.fit(y * 7, x, b)[1], se * 7)
        one = glm.fit(y[:1], x, b, y)
        np.testing.assert_allclose((one[0][0], one[1][0]), (beta[0], se[0]))  # one region gives the same answer alone
        with self.assertRaisesRegex(ValueError, "always happen together"):
            glm.fit(y, np.stack([x[0], x[0]]), b)
        self.assertTrue((b[0].T @ b[0] - np.eye(len(b[1])) < 1e-9).all())
        self.assertGreater(b[1][0] / (2 * 240), 1 / glm.DRIFT)

    def test_errors_are_honest(self):
        for kind, runs in (("even", False), ("slow", True), ("drift", True)):
            one, any_, hold, _ = measure.fmri(kind, runs, 0, 60, seed=8)
            self.assertLess(one, 0.062)
            self.assertLessEqual(any_, 9)
            self.assertAlmostEqual(hold, 0.95, delta=0.015)
        self.assertGreater(measure.fmri("slow", False, 1.0, 20, seed=9)[3], 0.85)

    def test_any_shape(self):
        """An unusual response, twice as slow, comes back with overlap taken apart."""
        r = np.random.default_rng(4)
        at = np.cumsum(r.uniform(4, 12, 70))
        t = np.arange(300) * 2.0
        bump = lambda d: np.where(d > 0, np.exp(-0.5 * ((d - 10) / 3) ** 2), 0)
        y = 1000 + 20 * np.stack([sum(bump(t - a) for a in at)] * 3) + r.standard_normal((3, 300))
        ev = dict(start=at, stop=at + 1, cond=np.zeros(70, int), labels=["a"])
        f = glm.shape(y, 2.0, ev, 0)
        ok = (f["times"] >= 0) & (f["times"] <= 18)
        got, want = f["mean"][0, ok], 20 * bump(f["times"][ok]) * 100 / y[0].mean()
        self.assertGreater(np.corrcoef(got, want)[0, 1], 0.995)
        self.assertLess(np.abs((got - got.mean()) - (want - want.mean())).max(), 0.25)

    def test_a_regular_pace_is_refused(self):
        at = 4 + 8.0 * np.arange(24)
        ev = dict(start=at, stop=at + 1, cond=np.arange(24) % 2, labels=["a", "b"])
        y = 1000 + np.random.default_rng(6).standard_normal((3, 110))
        with self.assertRaisesRegex(ValueError, "too regular a pace"):
            glm.shape(y, 2.0, ev, 0)
        self.assertEqual(glm.regions(y, 2.0, ev)["effect"].shape, (2, 3))

    def test_movement_is_taken_out(self):
        r = np.random.default_rng(5)
        ev = measure.when(r, 480, 1, False)
        move = r.standard_normal((6, 240)) * 0.1          # jerks, which the drift terms can't follow
        y = 1000 + 3 * r.standard_normal((20, 240)) + 40 * move[0] + 10 * glm.expected(ev["start"], np.ones(len(ev["start"])), 240, 2.0)
        a, b = glm.regions(y, 2.0, ev), glm.regions(y, 2.0, ev, move)
        self.assertLess((b["hi"] - b["lo"]).mean(), 0.7 * (a["hi"] - a["lo"]).mean())
        self.assertAlmostEqual(b["effect"].mean(), 1000 / y.mean(), delta=0.1)


class Sample(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.s = Session()
        cls.s.load_sample()
        cls.r = cls.s.analyze()

    def test_eeg_finds_what_was_planted(self):
        s, e = self.s, self.r["erp"]
        ch, of = s.eeg["names"], e["labels"].index
        self.assertEqual(int((e["kept"] + e["dropped"] + e["outside"]).sum()), len(self.r["ev"]["start"]))
        at = lambda k, c, t: e["mean"][of(k), ch.index(c), np.abs(e["times"] - t).argmin()]
        self.assertGreater(at("Picture", "Pz", 0.36), 3)
        self.assertLess(at("Sound", "Cz", 0.10), -4)
        pic, sound, none = (s.erp_sure(of(k)) for k in ("Picture", "Sound", "Blank"))
        self.assertLess(pic["p"], 0.05)
        self.assertLess(sound["p"], 0.05)
        self.assertGreater(none["p"], 0.05)
        self.assertFalse(none["map"].any())
        self.assertEqual(ch[sound["clumps"][0]["row"]], "Cz")
        w = s.erp_power(ch.index("O1"), of("Picture"))
        first = w["clumps"][0]
        self.assertTrue(first["p"] < 0.05 and not first["up"] and 7 < w["f"][first["row"]] < 14)      # alpha falls
        self.assertGreater(s.erp_power(ch.index("O1"), of("Blank"))["p"], 0.05)

    def test_fmri_finds_what_was_planted(self):
        s, g = self.s, self.r["glm"]
        net, ears, of = s.fmri["net"], np.array(["Temporal" in n for n in s.fmri["names"]]), g["labels"].index
        self.assertEqual(g["unit"], "%")
        self.assertAlmostEqual(g["effect"][of("Picture"), net == 0].mean(), 1.0, delta=0.2)
        self.assertGreater((g["q"][of("Picture"), net == 0] < 0.05).mean(), 0.8)
        self.assertAlmostEqual(g["effect"][of("Sound"), ears].mean(), 1.0, delta=0.25)
        self.assertLessEqual((g["q"][of("Blank")] < 0.05).sum(), 2)
        f = s.glm_shape(int(np.flatnonzero(net == 0)[0]))
        self.assertTrue(4 <= f["times"][f["mean"][of("Picture")].argmax()] <= 8)

    def test_settings_matter(self):
        s = self.s
        a = s.part("erp")["out"]
        self.assertIs(s.part("erp")["out"], a)
        self.assertGreater(s.part("erp", ev_reject=60)["out"]["dropped"].sum(), a["dropped"].sum())
        self.assertEqual(s.part("erp", ev_reject=0)["out"]["dropped"].sum(), 0)
        cut = s.part("erp", cut=True, eeg_lo=1, eeg_hi=8)["out"]
        self.assertLess(np.nanstd(np.diff(cut["mean"])), 0.6 * np.nanstd(np.diff(a["mean"])))
        self.assertLess(s.part("glm", stretch=[0, 240])["out"]["images"], 240)
        self.assertLess(s.part("glm", fcut=True, lo=0.01, hi=0.1)["out"]["waves"], self.r["glm"]["waves"])
        self.assertEqual(s.part("glm", lo=0.02, hi=0.05)["out"]["waves"], self.r["glm"]["waves"])      # the side panel's range isn't a filter
        for bad in (dict(ev_win=[0, 1]), dict(ev_base=[-2, 0]), dict(ev_base=[-0.1, 0.5]), dict(stretch=[0, 20])):
            with self.assertRaises(ValueError):
                s.part("erp", **bad)

    def test_the_two_clocks(self):
        """Events inside an EEG file run on the EEG's clock. A scan that started 10 s into the EEG sees them 10 s earlier."""
        s = Session()
        s.load_sample()
        a = s.part("erp")["out"]["mean"]
        t = {k: v + 10 if k.endswith("_time") else v for k, v in s.events["events"].items()}
        s.events, s.from_eeg = dict(annotations=t), {"annotations"}
        s.eeg["x"] = np.concatenate([np.random.default_rng(0).standard_normal((31, 1250)).astype(np.float32), s.eeg["x"]], 1)
        s._parts.clear()
        np.testing.assert_allclose(s.part("ev", offset=10)["out"]["start"], self.r["ev"]["start"])
        np.testing.assert_allclose(s.part("erp", offset=10)["out"]["mean"], a, atol=1e-3)

    def test_tables(self):
        for what, rows in (("events", 63), ("activation", 300), ("evoked", 3 * 31 * len(self.r["erp"]["times"]))):
            self.assertEqual(len(self.s.table(what)["text"].splitlines()), rows + 1)
        for call in (lambda: self.r, lambda: self.s.erp_sure(0), lambda: self.s.erp_power(0, 0), lambda: self.s.glm_shape(0), self.s.info):
            pack(call())


if __name__ == "__main__":
    unittest.main()
