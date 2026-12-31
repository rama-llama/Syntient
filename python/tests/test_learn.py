"""Machine learning: the same answers as scikit-learn, no leaks, and known answers."""
import sys
import unittest
import warnings
from pathlib import Path

import numpy as np
from sklearn.covariance import ledoit_wolf_shrinkage
from sklearn.discriminant_analysis import LinearDiscriminantAnalysis
from sklearn.linear_model import LogisticRegression, RidgeClassifierCV
from sklearn.metrics import balanced_accuracy_score, confusion_matrix
from sklearn.neighbors import NearestCentroid
from sklearn.preprocessing import StandardScaler

sys.path[:0] = [str(Path(__file__).resolve().parents[1]), str(Path(__file__).resolve().parents[1] / "measure")]
from neurobridge import Session, learn  # noqa: E402
from neurobridge.wire import pack  # noqa: E402
import learning as measure  # noqa: E402


def data(n=120, m=10, K=3, size=1.2, seed=0, uneven=False):
    rng = np.random.default_rng(seed)
    y = rng.permutation(np.arange(n) % K) if not uneven else rng.choice(K, n, p=np.arange(1, K + 1) / np.arange(1, K + 1).sum())
    X = rng.standard_normal((n, m)) * rng.uniform(0.5, 20, m) + 5
    X[:, :4] += rng.normal(size=(K, 4))[y] * size * X[:, :4].std(0)
    return X, y, np.arange(n) * 3.0


class SameAsScikit(unittest.TestCase):
    def test_every_model(self):
        for uneven in (False, True):
            X, y, _ = data(uneven=uneven, seed=1)
            Q = data(n=500, uneven=uneven, seed=1)[0][:500] + np.random.default_rng(3).normal(size=(500, 10))
            sc = StandardScaler().fit(X)
            Z, Q = sc.transform(X), sc.transform(Q)
            W = learn._hot(y[None], 3)
            theirs = dict(near=NearestCentroid(), logit=LogisticRegression(C=1.0, class_weight="balanced", tol=1e-8, max_iter=5000), lda=LinearDiscriminantAnalysis(solver="lsqr", shrinkage=learn.shrinkage(Z - (W[0] > 0) @ learn._means(Z, W)[0], W[0].sum(1) / 3)[2], priors=np.full(3, 1 / 3)), ridge=RidgeClassifierCV(alphas=learn.STRENGTHS * len(y) / 10, class_weight="balanced"))
            for name, m in theirs.items():
                with warnings.catch_warnings():
                    warnings.simplefilter("ignore")
                    want = m.fit(Z, y).predict(Q)
                got = learn.FIT[name](Z, W)(Q)[0].argmax(-1)
                self.assertGreater((want == got).mean(), dict(near=0.999, lda=0.999, logit=0.98, ridge=0.94)[name], (name, uneven))

    def test_shrinkage(self):
        X, y, _ = data(seed=8)
        R = X / X.std(0) - np.stack([(X / X.std(0))[y == k].mean(0) for k in range(3)])[y]
        self.assertAlmostEqual(learn.shrinkage(R, np.full(len(R), 1 / len(R)))[2], ledoit_wolf_shrinkage(R, assume_centered=True), places=9)

    def test_scores(self):
        X, y, t = data(uneven=True, seed=4)
        r = learn.score(X, y, t, t + 1, "lda")
        self.assertAlmostEqual(r["score"], balanced_accuracy_score(r["truth"], r["guess"]))
        np.testing.assert_array_equal(r["grid"], confusion_matrix(r["truth"], r["guess"]))

    def test_the_network_learns_what_a_line_cannot(self):
        rng = np.random.default_rng(0)
        X = rng.uniform(-1, 1, (400, 2))
        y = (X[:, 0] * X[:, 1] > 0).astype(int)
        t = np.arange(400) * 3.0
        self.assertLess(learn.score(X, y, t, t + 1, "logit")["score"], 0.62)
        self.assertGreater(learn.score(X, y, t, t + 1, "net")["score"], 0.75)


class NoLeaks(unittest.TestCase):
    def test_the_test_trials_never_reach_the_model(self):
        """Wrecking a test block's own numbers can't change what's learned for it: with any peeking, scaling alone would move."""
        X, y, t = data(seed=2)
        parts = learn.folds(t, t + 1, learn.units(y, False))
        for train, test, near in parts:
            for squeeze in (False, True):
                Y = X.copy()
                Y[np.r_[test, near]] = 1e6
                Q = X[:7]
                np.testing.assert_array_equal(learn.prepare(X, train, squeeze)(Q), learn.prepare(Y, train, squeeze)(Q))

    def test_choosing_inputs_happens_inside(self):
        """2,000 inputs of pure noise. Choosing the best ten on all trials first gives a high false score. Ours stays at chance."""
        rng = np.random.default_rng(5)
        X, y, t = rng.standard_normal((80, 2000)), rng.permutation(np.arange(80) % 2), np.arange(80) * 3.0
        best = learn.strongest((X - X.mean(0)) / X.std(0), y, 2, 10)
        self.assertGreater(learn.score(X[:, best], y, t, t + 1, "lda")["score"], 0.8)
        self.assertLess(learn.score(X, y, t, t + 1, "lda", pick=10)["score"], 0.65)

    def test_blocks_gaps_and_runs(self):
        t = np.arange(60) * 1.0
        y = np.repeat(np.arange(12) % 2, 5)
        unit = learn.units(y, True)
        for train, test, near in learn.folds(t, t + 0.5, unit):
            self.assertEqual(len(np.intersect1d(unit[test], unit[np.r_[train, near]])), 0)          # no run is split
            self.assertTrue((np.diff(test) == 1).all())
            for i in train:
                self.assertTrue(t[i] + 0.5 <= t[test[0]] - 2 or t[i] >= t[test[-1]] + 0.5 + 2)       # two clear seconds on each side
            self.assertEqual(len(train) + len(test) + len(near), 60)

    def test_a_copy_of_the_neighbour(self):
        """Each trial is nearly a copy of the one before. Mixed folds would find the 'answer'. Blocks of time don't."""
        rng = np.random.default_rng(1)
        hits = []
        for _ in range(12):
            y = np.repeat(rng.permutation(np.arange(24) % 2), 5)
            X = np.cumsum(rng.standard_normal((120, 8)), 0)
            hits.append(learn.score(X, y, np.arange(120) * 3.0, np.arange(120) * 3.0 + 1, "near")["score"])
        self.assertLess(np.mean(hits), 0.56)


class KnownAnswers(unittest.TestCase):
    def test_false_alarms(self):
        r = [measure.one(("nothing", k, o, "lda", 2, 900 + i)) for i in range(12) for k in ("slow", "drift") for o in ("mixed", "runs")]
        self.assertLessEqual(sum(bool(q[0]) for q in r), 7)

    def test_finds_what_is_there(self):
        r = [measure.one(("real", "mixed", m, 1.6, 120, 40 + i)) for i in range(5) for m in ("lda", "ridge")]
        self.assertGreaterEqual(sum(bool(q[0]) for q in r), 9)
        self.assertGreaterEqual(sum(bool(q[1]) for q in r), 7)

    def test_testing_on_training_data(self):
        rng = np.random.default_rng(2)
        X, y, t = rng.standard_normal((80, 40)), rng.permutation(np.arange(80) % 2), np.arange(80) * 3.0
        r = learn.score(X, y, t, t + 1, "net")
        self.assertGreater(r["cheat"], 0.98)
        self.assertGreater(r["cheat_mixed"], 0.98)
        self.assertLess(r["score"], 0.68)

    def test_which_inputs_matter(self):
        X, y, t = data(seed=6, size=1.5)
        q = learn.matter(X, y, t, t + 1, "lda")
        self.assertGreater(q["drop"][:4].max(), 0.08)
        self.assertLess(np.abs(q["drop"][4:]).max(), q["drop"][:4].max() / 2)

    def test_more_data(self):
        X, y, t = data(n=240, m=30, size=0.7, seed=3)
        q = learn.learning(X, y, t, t + 1, "lda")
        self.assertGreater(q["score"][-1], q["score"][0] + 0.05)

    def test_too_little_is_refused(self):
        X, y, t = data(n=18, K=3)
        with self.assertRaisesRegex(ValueError, "rarest kind has 6 trials"):
            learn.score(X, y, t, t + 1)
        y = np.repeat([0, 1], 30)
        with self.assertRaisesRegex(ValueError, "slow drift"):
            learn.score(np.random.default_rng(0).normal(size=(60, 4)), y, np.arange(60) * 3.0, np.arange(60) * 3.0 + 1)

    def test_groups(self):
        rng = np.random.default_rng(0)
        none = [learn.groups(rng.standard_normal((80, 6)) @ rng.normal(size=(6, 6)), seed=i, reps=60)["p"] for i in range(6)]
        self.assertLessEqual(sum(p < .05 for p in none), 1)
        where = np.arange(90) % 3
        q = learn.groups(rng.standard_normal((90, 6)) + rng.normal(size=(3, 6))[where] * 3, reps=60)
        self.assertEqual((q["k"], q["p"] < .05), (3, True))
        self.assertTrue(all(len(np.unique(where[q["group"] == g])) == 1 for g in range(3)))


class Recordings(unittest.TestCase):
    def test_neurons(self):
        s = Session()
        s.load_sample("neurons")
        st = s.analyze()["settings"]
        src = dict(what="rates", win=None, settings=st)
        q = s.learn_table(src)
        self.assertEqual(q["x"].shape, (160, 48 - len(s.neu["twins"])))
        r = s.learn_score(src, None, dict(model="lda"))
        self.assertGreater(r["lo"], 0.8)
        self.assertLess(s.learn_luck(src, None, dict(model="lda"))["p"], 0.01)
        two = s.learn_score(src, ["90", "270"] if "90" in q["labels"] else q["labels"][2:7:4], dict(model="near"))
        self.assertEqual(len(two["labels"]), 2)
        g = s.learn_through(src, None, dict(model="lda"))
        before, after = g["times"] < -0.1, (g["times"] > 0.1) & (g["times"] < 0.4)
        self.assertLess(g["score"][before].max(), g["bar"])                    # nothing can be read out before it happens
        self.assertGreater(g["score"][after].max(), g["bar"] * 2)
        for call in ("learn_matter", "learn_more"):
            pack(getattr(s, call)(src, None, dict(model="lda")))
        self.assertEqual(pack(s.learn_groups()) and s.learn_groups()["of"], "neurons")
        pack(s.learn_groups(src))

    def test_scan(self):
        s = Session()
        s.load_sample()
        st = s.analyze()["settings"]
        for what, kinds in (("eeg_power", ["Picture", "Sound"]), ("fmri", ["Picture", "Sound"])):
            src = dict(what=what, win=None, settings=st)
            r = s.learn_score(src, kinds, dict(model="lda"))
            self.assertGreater(r["lo"], 0.6, what)
            self.assertLess(s.learn_luck(src, kinds, dict(model="lda"))["p"], 0.02)
            pack(s.learn_through(src, kinds, dict(model="lda")))
        q = s.learn_table(dict(what="eeg_level", win=[0.3, 0.42], settings=st), ["Blank", "Picture"])           # a small bump was planted at Pz
        gap = [q["x"][q["y"] == k].mean(0) for k in (1, 0)]
        self.assertEqual(q["names"][int((gap[0] - gap[1]).argmax())], "Pz")
        self.assertAlmostEqual(float(q["win"][0]), 0.3)
        with self.assertRaisesRegex(ValueError, "at least two kinds"):
            s.learn_score(src, ["Picture"], dict(model="lda"))


if __name__ == "__main__":
    unittest.main()
