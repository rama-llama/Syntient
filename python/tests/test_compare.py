"""Comparing two conditions: against SciPy, on known answers, and with nothing to find."""
import sys
import unittest
from pathlib import Path

import numpy as np

sys.path[:0] = [str(Path(__file__).resolve().parents[1]), str(Path(__file__).resolve().parents[1] / "measure")]
from neurobridge import Session, compare, glm  # noqa: E402
from neurobridge.wire import pack  # noqa: E402
import compare as measure  # noqa: E402


class Numbers(unittest.TestCase):
    def test_welch_matches_scipy(self):
        from scipy import stats
        r = np.random.default_rng(0)
        x, c = np.r_[r.normal(0, 1, (12, 5)), r.normal(.5, 3, (30, 5))], np.arange(42) >= 12
        q, s = compare.welch(x, c), stats.ttest_ind(x[c], x[~c], equal_var=False)
        np.testing.assert_allclose(q["t"], s.statistic)
        np.testing.assert_allclose(q["p"], s.pvalue, rtol=1e-3)
        ci = s.confidence_interval()
        np.testing.assert_allclose([q["lo"], q["hi"]], [ci.low, ci.high], rtol=0.01)
        flat = compare.welch(np.zeros((10, 2)), np.arange(10) > 4)            # a neuron that never fires is no difference
        self.assertTrue((flat["p"] == 1).all() and (flat["t"] == 0).all())

    def test_maps_match_shuffling_by_hand(self):
        r = np.random.default_rng(1)
        x, c = r.standard_normal((30, 4, 20)), r.permutation(np.arange(30) % 2 == 0)
        x[c, 2, 5:12] += 1.6
        q = compare.maps(x, c, np.array([[0, 1], [1, 2], [2, 3]]))
        self.assertLess(q["p_all"], 0.01)
        self.assertTrue(q["map"][2, 7:10].all() and q["clumps"][0]["row"] == 2 and q["clumps"][0]["up"])
        back = compare.maps(x, ~c, np.array([[0, 1], [1, 2], [2, 3]]))        # swapping A and B only turns it over
        np.testing.assert_allclose(back["diff"], -q["diff"])
        self.assertFalse(back["clumps"][0]["up"])

    def test_runs(self):
        c = np.repeat([False, True] * 8, 5)
        o = compare.orders(c, 200, np.random.default_rng(0), True)
        self.assertTrue(len(o) > compare.ENOUGH and (o.sum(1) == 40).all())
        few = np.repeat([False, True, False, True], 10)
        q = compare.maps(np.random.default_rng(1).standard_normal((40, 1, 5)), few, np.zeros((0, 2), int))
        self.assertIsNone(q["p_all"])                                         # too few runs to say anything
        self.assertTrue(compare.rows(np.random.default_rng(2).standard_normal((40, 3)), few)["loose"])
        self.assertFalse(compare.rows(np.random.default_rng(2).standard_normal((80, 3)), c)["loose"])

    def test_links_in_two_stretches(self):
        r = np.random.default_rng(2)
        hold = []
        for _ in range(400):
            m = np.linalg.cholesky([[1, .2], [.2, 1]]), np.linalg.cholesky([[1, .7], [.7, 1]])
            a, b = (np.corrcoef(k @ r.standard_normal((2, n))) for k, n in zip(m, (40, 60)))
            q = compare.links(a, b, np.full((2, 2), 40.0), np.full((2, 2), 60.0))
            hold.append(q["lo"][0, 1] <= 0.5 <= q["hi"][0, 1])
        self.assertAlmostEqual(np.mean(hold), 0.95, delta=0.03)

    def test_activation_difference_is_the_difference(self):
        r = np.random.default_rng(3)
        ev = measure.when(r, 480, 3, False, (5, 9))
        y = 1000 + 5 * r.standard_normal((6, 240))
        g, d = glm.regions(y, 2.0, ev), compare.activation(y, 2.0, ev, 0, 2)
        np.testing.assert_allclose(d["diff"], g["effect"][2] - g["effect"][0], atol=1e-6)
        np.testing.assert_allclose([d["a"], d["b"]], g["effect"][[0, 2]], atol=1e-6)


class FalseAlarms(unittest.TestCase):
    """Longer runs are in python/measure/compare.py."""
    def test_rates(self):
        for kind, runs in (("even", False), ("drift", True)):
            self.assertLessEqual(measure.neurons_(kind, runs, 0, 60, 5, "rates")[0], 9)
        self.assertGreater(measure.neurons_("slow", False, .4, 15, 6, "rates")[1], 13)

    def test_responses(self):
        for kind, runs in (("slow", False), ("drift", True)):
            self.assertLessEqual(measure.eeg(kind, runs, 0, 30, 7, "responses")[0], 6)

    def test_scan(self):
        for what in ("links", "activation"):
            self.assertLessEqual(measure.fmri("slow", False, 0, 40, 8, what)[0], 7)


class Sample(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.s, cls.n = Session(), Session()
        cls.s.load_sample()
        cls.r = cls.s.analyze()
        cls.n.load_sample("neurons")
        cls.g = cls.n.analyze()["settings"]["group"]

    def test_neurons(self):
        n, labels = self.n, self.n.results["neu"]["trials"]["labels"]
        t = n.results["neu"]["tuning"]
        u = int(np.argmin(t["q"] - t["select"]))
        best = labels[t["best"][u]]
        worst = labels[int(t["mean"][u].argmin())]
        q = n.compare("rate", ["type", worst], ["type", best])
        np.testing.assert_allclose(q["diff"][u], t["mean"][u].max() - t["mean"][u].min(), rtol=1e-6)
        self.assertLess(q["q"][u], 0.05)
        self.assertEqual(q["rank"]["passed"], int((q["q"] < 0.05).sum()))
        self.assertTrue((np.diff(np.abs(q["t"][q["rank"]["i"]])) <= 1e-9).all())
        w = n.compare("response", ["type", worst], ["type", best], unit=u)
        self.assertLess(w["p_all"], 0.05)
        time = n.compare("rate", ["time", 0, 100], ["time", 150, 250])
        self.assertTrue(time["one"] and not q["one"])

    def test_scan_and_eeg(self):
        s, of = self.s, lambda k: ["event", k]
        d = s.compare("active", of("Blank"), of("Picture"))
        net = s.fmri["net"]
        self.assertAlmostEqual(d["diff"][net == 0].mean(), 1.0, delta=0.25)
        self.assertGreater((d["q"][net == 0] < 0.05).mean(), 0.6)
        e = s.compare("erp", of("Blank"), of("Sound"))
        self.assertLess(e["p_all"], 0.05)
        self.assertEqual(s.eeg["names"][e["clumps"][0]["row"]], "Cz")
        self.assertEqual(e["diff"].shape, e["map"].shape[:1] + (len(e["x"]),))
        f = s.compare("spectrum", of("Blank"), of("Picture"))
        c = f["clumps"][0]
        self.assertTrue(c["p"] < 0.05 and not c["up"] and 7 < f["x"][c["at"]] < 14)
        m = s.compare("bands", of("Blank"), of("Picture"))
        self.assertEqual(m["diff"].shape, (5, 31))
        k = m["rank"]
        self.assertEqual(int(k["j"][0]), 2)                                   # alpha
        self.assertAlmostEqual(float(m["diff"][k["j"][0], k["i"][0]]), float(k["diff"][0]))
        w = s.compare("links", ["time", 0, 200], ["time", 240, 480])
        fc = s.part("fmri", stretch=[240, 480])["out"]["fc"]
        np.testing.assert_allclose(w["b"], fc)
        self.assertGreater(((w["lo"] <= w["diff"] + 1e-9) & (w["hi"] >= w["diff"] - 1e-9)).mean(), 0.999)
        for q in (d, e, f, m, w):
            pack(q)

    def test_refusals_and_warnings(self):
        s = self.s
        for a, b, words in ((["event", "Blank"], ["time", 0, 100], "same sort"), (["event", "Blank"], ["event", "Blank"], "are the same"), (["event", "x"], ["event", "Blank"], "Too few")):
            with self.assertRaisesRegex(ValueError, words):
                s.compare("erp", a, b)
        with self.assertRaisesRegex(ValueError, "two stretches of time instead"):
            s.compare("links", ["event", "Blank"], ["event", "Sound"])
        with self.assertRaisesRegex(ValueError, "Partial"):
            s.compare("links", ["time", 0, 200], ["time", 240, 480], settings=dict(kind="partial"))
        with self.assertRaisesRegex(ValueError, "too little"):
            s.compare("spectrum", ["time", 0, 10], ["time", 100, 200])
        w = " ".join(s.compare("links", ["time", 0, 100], ["time", 80, 480])["warn"])
        self.assertTrue("share 20 seconds" in w and "very uneven" in w)
        self.assertEqual(s.compare("erp", ["event", "Blank"], ["event", "Sound"])["warn"], [])


if __name__ == "__main__":
    unittest.main()
