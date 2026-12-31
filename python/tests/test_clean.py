"""EEG cleanup: each step against a known answer, and against SciPy and scikit-learn where they do the same thing."""
import sys
import unittest
from pathlib import Path

import numpy as np

sys.path[:0] = [str(Path(__file__).resolve().parents[1]), str(Path(__file__).resolve().parents[1] / "measure")]
from neurobridge import Session, clean, messy  # noqa: E402
from neurobridge.signal import welch  # noqa: E402
from neurobridge.wire import pack  # noqa: E402
import cleanup as measure  # noqa: E402

mid = lambda v: v - v.mean(1, keepdims=True)


class Steps(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.m = messy.make(3, 120)

    def test_line_noise(self):
        m = self.m
        for hz in (50.0, 60.0):
            q = messy.make(4, 60, line=hz, parts=("line",))
            found = clean.line_noise(q["x"], q["fs"])
            self.assertAlmostEqual(found["hz"], hz, delta=0.05)
            y = clean.remove_line(q["x"], q["fs"], found["hz"])
            before, after = (np.sqrt(((mid(v) - mid(q["brain"])) ** 2).mean()) for v in (q["x"], y))
            self.assertLess(after, 0.05 * before)
        self.assertIsNone(clean.line_noise(messy.make(4, 60, parts=())["x"], 250.0))
        f, p = welch(m["brain"], 250.0)
        _, q = welch(clean.remove_line(m["brain"].astype(np.float32), 250.0, 60.0), 250.0)
        below = (f > 1) & (f < 58)
        np.testing.assert_allclose(q[:, below], p[:, below], rtol=1e-3)       # everything else is untouched

    def test_rebuilding_an_electrode(self):
        m = messy.make(5, 30, parts=())
        n, u, t = m["names"], m["unit"], np.linspace(0, 1, 300)
        smooth = np.outer(u[:, 0] + .5 * u[:, 1] * u[:, 2], np.sin(20 * t)) + 3      # a smooth field comes back almost exactly
        bad = np.array([n.index("C3"), n.index("P4")])
        got = clean.repair(np.where(np.isin(np.arange(31), bad)[:, None], 999.0, smooth), u, bad)
        np.testing.assert_allclose(got[bad], smooth[bad], atol=0.12)
        np.testing.assert_array_equal(np.delete(got, bad, 0), np.delete(smooth, bad, 0))
        w = clean.from_neighbours(u, np.setdiff1d(np.arange(31), bad), bad)
        np.testing.assert_allclose(w.sum(1), 1, atol=1e-6)

    def test_bad_electrodes(self):
        m, n = self.m, self.m["names"]
        q = clean.check_electrodes(clean.remove_line(m["x"], 250.0, 60.0), 250.0, m["unit"])
        self.assertEqual({n[i]: e["why"] for i, e in enumerate(q) if e["why"]}, dict(T7="loose", P4="noisy"))
        x = m["x"].copy()
        x[n.index("Cz"), 5000:20000] = 3.0                                    # it came off for half the time
        self.assertEqual(clean.check_electrodes(x, 250.0, m["unit"])[n.index("Cz")]["why"], "flat")

    def test_split_finds_the_sources(self):
        """Known sources, mixed at random. The same as scikit-learn's FastICA, up to order and sign."""
        from sklearn.decomposition import FastICA
        r = np.random.default_rng(0)
        t = np.arange(20000) / 250
        s = np.stack([np.sign(np.sin(2 * np.pi * 3 * t)), r.laplace(size=t.size), (r.random(t.size) < .02) * 5.0, np.sin(2 * np.pi * 11 * t)])
        s = mid(clean.bandpass_fir(s, 250.0, 1.0, 100.0).astype(float))
        x = r.standard_normal((6, 4)) @ s
        unmix, mix, again = clean.split(x, 250.0)
        self.assertEqual(len(unmix), 4)                                       # four real signals in six electrodes
        c = np.abs(np.corrcoef(np.r_[unmix @ x, s])[:4, 4:])
        self.assertGreater(c.max(0).min(), 0.98)
        self.assertGreater(again.min(), 0.99)
        k = FastICA(4, whiten="unit-variance", algorithm="parallel", random_state=0, max_iter=500).fit_transform(x.T).T
        self.assertGreater(np.abs(np.corrcoef(np.r_[unmix @ x, k])[:4, 4:]).max(1).min(), 0.99)
        np.testing.assert_allclose(mix @ unmix @ x, x, atol=1e-6 * np.abs(x).max())
        np.testing.assert_allclose(clean.without(x, unmix, mix, []), x)

    def test_everything(self):
        """The planted problems go, the brain stays, and nothing is suggested when nothing is wrong. Longer runs: python/measure/cleanup.py."""
        q = measure.one((1003, measure.ALL, 120))
        self.assertLess(q["after"], 0.25 * q["before"])
        self.assertTrue(all(v < 0.5 for v in q["left"].values()), q["left"])
        self.assertTrue(all(0.9 < v < 1.1 for v in q["keep"]), q["keep"])
        self.assertEqual((q["missed"], q["false"]), (0, 0))

    def test_nothing_wrong(self):
        q = [measure.one((1100 + i, (), 60)) for i in range(4)]
        self.assertLessEqual(sum(v["drop"] for v in q), 1)
        self.assertFalse(any(v["line"] for v in q))


class InTheSession(unittest.TestCase):
    def test_a_wrong_gain_is_a_bad_electrode(self):
        """Same signal as its neighbours, but several times bigger. It can't pass just because it looks like them."""
        s = Session()
        s.load_sample("scan")
        s.analyze()
        e, found = s.eeg, 0
        for k in range(0, len(e["names"]), 3):
            x = np.array(e["x"], np.float32)
            x[k] *= 5
            found += bool(clean.check_electrodes(x, e["fs"], e["unit"])[k]["why"])
        self.assertEqual(found, len(range(0, len(e["names"]), 3)))

    def test_a_strong_rhythm_is_not_a_bad_electrode(self):
        """The ordinary sample has strong alpha at the back of the head, and nothing wrong with it."""
        s = Session()
        s.load_sample("scan")
        s.analyze()
        q = s.cleanup(False, [])
        loud = {n: e for n, e in zip(s.eeg["names"], q["electrodes"])}
        self.assertGreater(loud["O1"]["loud"], 2)                 # loud, but like its neighbours and with little hiss
        self.assertEqual([n for n, e in loud.items() if e["why"]], [])

    @classmethod
    def setUpClass(cls):
        cls.s = Session()
        cls.info = cls.s.load_sample("messy")
        cls.first = cls.s.cleanup(line=True, bad=["T7", "P4"])
        cls.mend = dict(line=True, bad=["P4", "T7"], drop=[k for k, q in enumerate(cls.first["parts"]) if q["suggest"]])

    def test_suggestions(self):
        c, names = self.first, self.s.eeg["names"]
        self.assertEqual({q["kind"] for q in c["parts"] if q["suggest"]} - {"electrode"}, {"blink", "eyes", "muscle", "heart"} - ({"muscle"} if any(q["kind"] == "electrode" for q in c["parts"]) and not any(q["kind"] == "muscle" for q in c["parts"]) else set()))
        self.assertEqual(sorted(names[i] for i, q in enumerate(c["electrodes"]) if q["why"]), ["P4", "T7"])
        self.assertEqual(c["maps"].shape, (len(c["parts"]), 31))
        self.assertTrue(np.allclose(np.abs(c["maps"]).max(1), 1))
        pack(c)

    def test_the_original_never_changes(self):
        s, was = self.s, self.s.eeg["x"].copy()
        plain = s.part("eeg")["out"]
        done = s.part("eeg", mend=self.mend)["out"]
        np.testing.assert_array_equal(s.eeg["x"], was)
        self.assertIsNot(plain, done)
        self.assertIs(s.part("eeg")["out"], plain)
        self.assertIs(s.part("eeg", mend=dict(self.mend, bad=["T7", "P4"], drop=self.mend["drop"][::-1]))["out"], done)      # the same cleanup, said another way
        self.assertIs(s.part("eeg", mend=dict(line=False, bad=[], drop=[]))["out"], plain)
        fp = s.eeg["names"].index("Fp1")
        self.assertLess(done["psd"][fp, 5], 0.3 * plain["psd"][fp, 5])

    def test_it_reaches_everything_after_it(self):
        s, m = self.s, self.mend
        a, b = s.part("erp")["out"], s.part("erp", mend=m)["out"]
        self.assertLess(b["dropped"].sum(), 0.5 * a["dropped"].sum())         # fewer trials are lost to blinks
        s.compare("spectrum", ["event", "Blank"], ["event", "Picture"], settings=dict(mend=m))
        s.eeg_sure(dict(mend=m))
        w = s.eeg_window(20, 5, dict(mend=m))
        self.assertLess(np.abs(w["x"]).max(), np.abs(s.eeg_window(20, 5, {})["x"]).max())
        s.analyze(mend=m)
        self.assertGreater(len(s.table("eeg_power", dict(mend=m))["text"]), 100)

    def test_before_and_after(self):
        q = self.s.cleanup_effect(self.mend, 30, 10)
        self.assertEqual(q["before"].shape, (31, 2500))
        names = self.s.eeg["names"]
        self.assertGreater(q["lost"][0, names.index("Fp1")], 0.8)             # slow waves at the front were mostly blinks
        self.assertLess(abs(q["lost"][2, names.index("O1")]), 0.15)           # alpha at the back stays
        same = self.s.cleanup_effect(None, 30, 10)
        np.testing.assert_allclose(same["before"], same["after"])
        self.assertTrue((np.abs(same["lost"]) < 1e-9).all())
        pack(q)

    def test_too_little_to_clean(self):
        s = Session()
        s._set_eeg(np.random.default_rng(0).standard_normal((4, 250 * 60)), 250.0, ["O1", "O2", "Cz", "Fz"], [])
        with self.assertRaisesRegex(ValueError, "at least 6 electrodes"):
            s.cleanup()


if __name__ == "__main__":
    unittest.main()
