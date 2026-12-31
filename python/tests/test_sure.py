"""Checks "How sure are we?" on made-up data where the answer is known: do 95% intervals hold the
truth about 95% of the time, and how often do the checks raise a false alarm?"""
import sys
import unittest
from pathlib import Path

import numpy as np
from scipy import special, stats

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from neurobridge import Session, connect, neurons, signal, sure  # noqa: E402
from neurobridge.wire import pack  # noqa: E402

FS, SECONDS = 125.0, 300
BANDS = [("Delta", 1, 4), ("Theta", 4, 8), ("Alpha", 8, 13), ("Beta", 13, 30), ("Gamma", 30, 45)]


def steady(rng, rate, T):
    return np.sort(rng.uniform(0, T, rng.poisson(rate * T)))


def restless(rng, T, base=12.0):
    """A neuron whose rate goes up and down every second or two, with a pause after each spike."""
    t, m = np.arange(0, T, 0.001), int(T / 0.1) + 2
    slow = neurons.smooth(rng.standard_normal(m), 12)
    s = t[rng.random(len(t)) < base * np.exp(0.25 * np.interp(t, np.arange(m) * 0.1, slow / slow.std())) * 0.001]
    return s[np.r_[True, np.diff(s) > 0.0022]]


def bursty(rng, rate, T):
    s = steady(rng, rate, T)
    extra = s[rng.random(len(s)) < 0.35]
    s = np.sort(np.r_[s, extra + rng.uniform(0.003, 0.006, len(extra))])
    return s[(s < T) & np.r_[True, np.diff(s) > 0.002]]


def pink(rng, channels, slope):
    n = int(SECONDS * FS)
    f = np.fft.rfftfreq(n, 1 / FS)
    f[0] = f[1]
    x = np.fft.irfft((rng.standard_normal((channels, len(f))) + 1j * rng.standard_normal((channels, len(f)))) * f ** (-slope / 2), n)
    return x / x.std()


class Helpers(unittest.TestCase):
    def test_against_scipy(self):
        for df in (4, 9, 19, 200):
            self.assertLess(abs(sure.t95(df) / stats.t.ppf(0.975, df) - 1), 0.005)
            np.testing.assert_allclose(sure.t_above(np.array([-3.0, 0, 1, 4]), df), stats.t.sf([-3, 0, 1, 4], df), atol=1e-5)
        np.testing.assert_allclose(sure.trigamma([0.5, 1, 7]), special.polygamma(1, [0.5, 1, 7]), rtol=1e-6)
        for k, n in ((0, 30), (7, 900), (30, 30)):
            q, w = sure.share(k, n), stats.binomtest(k, n).proportion_ci(method="wilson")
            np.testing.assert_allclose([q["lo"], q["hi"]], [w.low, w.high], atol=1e-6)


def scans(rng, kind, n, nt=240, tr=2.0):
    """Noise like a scan's. slow: 1/f power. blood: slow activity through the blood response, plus even noise. mixed: every region differs."""
    f = np.fft.rfftfreq(2 * nt, tr)
    f[0] = f[1]
    a = dict(even=lambda: np.ones((1, len(f))), slow=lambda: f[None] ** -0.5, mixed=lambda: f[None] ** -rng.uniform(0, 1, n)[:, None],
             blood=lambda: np.sqrt((np.abs(np.fft.rfft(signal.hrf(tr), 2 * nt)) * np.exp(-((f - 0.03) / 0.035) ** 2)) ** 2 + 0.02)[None])[kind]()
    return np.fft.irfft((rng.standard_normal((n, len(f))) + 1j * rng.standard_normal((n, len(f)))) * a, 2 * nt)[:, :nt]


class OneNeuron(unittest.TestCase):
    def setUp(self):
        self.rng = np.random.default_rng(21)

    def test_intervals_hold_the_truth(self):
        rate, curve, bars, delays = [], [], [], []
        edge = 10 ** (np.log10(0.5) + np.arange(61) / 60 * (4 - np.log10(0.5))) / 1e3
        edge[0] = 0
        for _ in range(100):
            s = steady(self.rng, 10, 200)
            lo, hi = sure.rates([dict(spikes=s)], 200.0)
            rate.append(lo[0] <= 10 <= hi[0])
        for _ in range(25):
            s = steady(self.rng, 10, 200)
            c, b, d = sure.rate_curve(s, 200.0), sure.gap_bars(s, 200.0), sure.delay_bars(s, 200.0, 1e-3, 50)
            curve.append(((c["lo"] <= 10) & (c["hi"] >= 10)).mean())
            want = 100 * np.diff(1 - np.exp(-10 * edge))
            bars.append(((b["lo"] <= want) & (b["hi"] >= want)).mean())
            delays.append(np.delete((d["lo"] <= 10) & (d["hi"] >= 10), 50).mean())
        for name, got in dict(rate=rate, curve=curve, bars=bars, delays=delays).items():
            self.assertGreater(np.mean(got), 0.9, name)
            self.assertLess(np.mean(curve), 0.99)

    def test_drift(self):
        alarm = lambda make: np.mean([sure.drift(make(), 280.0, self.rng, 300)["p"] < 0.05 for _ in range(120)])
        self.assertLess(alarm(lambda: steady(self.rng, 10, 280)), 0.11)
        self.assertLess(alarm(lambda: restless(self.rng, 280)), 0.14)

        def fading():
            s = steady(self.rng, 12, 280)
            return s[self.rng.random(len(s)) < np.linspace(1, 0.6, len(s))]
        self.assertGreater(alarm(fading), 0.95)
        self.assertIsNone(sure.drift(steady(self.rng, 10, 100), 100.0, self.rng))

    def test_rhythm(self):
        found = lambda make, T, n: [sure.rhythm(make(), float(T)) for _ in range(n)]
        share = lambda q: np.mean([r["p"] < 0.05 for r in q])
        self.assertLessEqual(share(found(lambda: steady(self.rng, 10, 280), 280, 60)), 0.05)
        self.assertLessEqual(share(found(lambda: bursty(self.rng, 10, 900), 900, 30)), 0.17)     # bursts aren't a rhythm

        def beat():
            t = np.arange(0, 600, 0.001)
            return t[self.rng.random(len(t)) < 0.02 * (1 + 0.6 * np.cos(2 * np.pi * 30 * t))]
        q = found(beat, 600, 10)
        self.assertEqual(share(q), 1)
        self.assertTrue(all(abs(r["hz"] - 30) <= 4 for r in q))

    def test_sample(self):
        s = Session()
        s.load_sample("neurons")
        r = s.analyze()["neu"]
        t, g = s.neu["truth"], "gratings/direction"
        q = [s.neuron_sure(i, g) for i in range(48)]
        beat = np.array([x["rhythm"]["p"] < 0.05 for x in q])
        self.assertGreaterEqual(beat[t["fast"]].sum(), 6)
        self.assertLessEqual(beat[~t["fast"]].sum(), 1)
        self.assertGreater(np.mean([q[i]["favourite"]["share"] > 0.95 for i in np.flatnonzero(t["tuned"])]), 0.85)
        self.assertGreater(q[t["dirty"]]["short"]["hi"], 0.005)
        self.assertTrue((r["rate_lo"] < np.array(r["rate"])).all() and (r["rate_hi"] > np.array(r["rate"])).all())
        self.assertTrue(all((x["width"]["hi"] < 0.4) == f for x, f in zip(q, t["fast"])))
        self.assertLess(s.population_sure()["together"]["p"], 0.01)
        self.assertIn("rate_low_95", s.table("neurons")["text"])
        pack(q[0]), pack(s.neuron_sure(0))


class Group(unittest.TestCase):
    def test_together(self):
        rng = np.random.default_rng(5)
        make = lambda shared: signal.zscore(np.stack([neurons.smooth(rng.standard_normal(400), 2) for _ in range(15)]) + shared * neurons.smooth(rng.standard_normal(400), 2))
        self.assertLess(np.mean([sure.together(make(0), rng, 100)["p"] < 0.05 for _ in range(80)]), 0.13)
        self.assertLess(sure.together(make(0.6), rng)["p"], 0.01)

    def test_paths_that_are_only_noise(self):
        rng = np.random.default_rng(3)
        t0 = np.arange(1, 240, 1.5)
        u = [dict(name=str(i), spikes=steady(rng, 8, 242), area="", depth=None, quality="", wave=None, wave_sd=None, wave_fs=None) for i in range(30)]
        p = neurons.population_path(neurons.finish(u, dict(t=dict(start_time=t0, stop_time=t0 + 1, kind=np.tile(np.arange(4.0), 40))), []), "t/kind")
        self.assertLess(max(p["agree"]), 0.5)
        self.assertLess(max(p["apart"]), 2.2)
        s = Session()
        s.load_sample("neurons")
        self.assertGreater(np.median(s.population_path("gratings/direction")["apart"]), 4)


class Network(unittest.TestCase):
    def test_short_stretches_of_slow_noise(self):
        rng, i = np.random.default_rng(21), np.triu_indices(80, 1)
        for seconds, lo, hi in ((120, 0.01, 0.1), (180, 0.01, 0.04)):
            basis, _ = signal.dct_band(seconds // 2, 2.0, lo, hi)
            passed = []
            for kind in ("even", "slow", "blood"):
                for _ in range(20):
                    c = signal.detrend(scans(rng, kind, 80)[:, 60:60 + seconds // 2]) @ basis
                    passed.append((connect.fisher_p(connect.corr(c @ basis.T)[i], connect.independent(c)[i]) < 0.05).mean())
            self.assertLess(np.mean(passed), 0.065)

    def test_slow_noise_is_not_mistaken_for_links(self):
        """The old count (one sample per wave) let 11 to 16% through here instead of 5%, and nearly every scan showed a false link."""
        rng = np.random.default_rng(12)
        basis, k = signal.dct_band(240, 2.0, 0.01, 0.1)
        i = np.triu_indices(80, 1)
        for kind in ("even", "slow", "mixed", "blood"):
            passed, false, covered = [], [], []
            for _ in range(60):
                x = scans(rng, kind, 80)
                c = signal.detrend(x) @ basis
                p = connect.fisher_p(connect.corr(c @ basis.T)[i], connect.independent(c)[i])
                passed.append((p < 0.05).mean())
                false.append((connect.fdr(p) < 0.05).any())
                if kind != "mixed":
                    c = signal.detrend(np.r_[x[:40], 0.6 * x[:40] + 0.8 * x[40:]]) @ basis
                    j = (np.arange(40), np.arange(40, 80))
                    lo, hi = connect.fisher_ci(connect.corr(c @ basis.T)[j], connect.independent(c)[j])
                    covered.append(((lo <= 0.6) & (hi >= 0.6)).mean())
            self.assertAlmostEqual(np.mean(passed), 0.05, delta=0.008, msg=kind)
            self.assertLess(np.mean(false), 0.16, kind)
            if covered:
                self.assertAlmostEqual(np.mean(covered), 0.95, delta=0.02, msg=kind)

    def test_eeg_links_in_slow_noise(self):
        rng, s = np.random.default_rng(4), Session()
        s.load_sample()
        one, any_ = [], []
        for _ in range(25):
            s.fmri["ts"] = scans(rng, "slow", 100) + 1000
            s._parts.clear()          # results are kept until a file is opened
            c = s.analyze()["coupling"]
            one.append((connect.fisher_p(c["r"], c["neff"]) < 0.05).mean())
            any_.append((c["q"] < 0.05).any())
        self.assertAlmostEqual(np.mean(one), 0.05, delta=0.015)
        self.assertLess(np.mean(any_), 0.25)

    def test_links_said_to_come_back_do(self):
        rng = np.random.default_rng(6)
        basis, k = signal.dct_band(240, 2.0, 0.01, 0.1)
        group, i = np.repeat(np.arange(6), 12), np.triu_indices(72, 1)
        for shared, kind in ((0, "blood"), (0.6, "even"), (1.2, "blood")):
            said, came = [], []
            for _ in range(25):
                gain = shared * rng.uniform(0.4, 1.6, (72, 1))
                a, b = (signal.zscore(signal.project(signal.detrend(scans(rng, kind, 72) + gain * scans(rng, kind, 6)[group]), basis)) for _ in range(2))
                q = sure.network(a, basis, "correlation", 0.1, None, group, False)
                on = connect.threshold(connect.corr(a), 0.1)[i] > 0
                said.append(q["keep"][i][on])
                came.append(connect.threshold(connect.corr(b), 0.1)[i][on])
            said, came = np.concatenate(said), np.concatenate(came)
            self.assertAlmostEqual(said.mean(), came.mean(), delta=0.06)
            if shared:
                self.assertGreater(came[said >= 0.8].mean(), 0.78)
            else:
                self.assertLess((said >= 0.8).mean(), 0.01)

    def test_links_and_groups(self):
        rng = np.random.default_rng(9)
        basis, k = signal.dct_band(240, 2.0, 0.01, 0.1)
        group = np.repeat(np.arange(6), 12)

        def scan(shared, density=0.1):
            z = signal.zscore((rng.standard_normal((72, k)) + shared * rng.standard_normal((6, k))[group]) @ basis.T)
            com, _ = connect.communities(connect.threshold(connect.corr(z), density))
            return sure.network(z, basis, "correlation", density, np.full((72, 72), k), com, True)
        none, some = scan(0), scan(1, 0.15)       # 15% is how many links are real: keep fewer, and luck picks which
        self.assertLess(none["steady"], 0.2)         # 10% by luck alone
        self.assertLess((none["stay"] >= 0.8).mean(), 0.1)
        self.assertLess((none["q"][np.triu_indices(72, 1)] < 0.05).mean(), 0.01)
        self.assertGreater(((none["strength_lo"] <= 0) & (none["strength_hi"] >= 0)).mean(), 0.8)
        self.assertGreater(some["steady"], 0.8)
        self.assertGreater((some["stay"] >= 0.8).mean(), 0.9)
        same = (group[:, None] == group[None]) & ~np.eye(72, dtype=bool)
        self.assertGreater((some["q"][same] < 0.05).mean(), 0.9)

    def test_every_setting(self):
        s = Session()
        s.load_sample()
        for kind in ("correlation", "partial"):
            s.analyze(kind=kind)
            q = s.network_sure()
            self.assertEqual(q["q"] is None, kind == "partial")
            pack(q)


class Eeg(unittest.TestCase):
    def test_a_filter_does_not_make_rhythms(self):
        """A filtered slope looks like a bump. Without allowing for the filter's edges, nearly every electrode showed a false peak."""
        rng, bad, plain = np.random.default_rng(8), [], []
        for slope in (0.0, 1.0, 2.0):
            for lo, hi in ((1, 40), (4, 30)):
                x = signal.bandpass_fir(pink(rng, 30, slope), FS, lo, hi)
                for passed, out in (((lo, hi), bad), (None, plain)):
                    p = [q["p"] for q in sure.spectrum(x, FS, BANDS, passed=passed)["peaks"] if q]
                    out.append((np.min(p, 0) < 0.05).mean())
        self.assertLess(np.mean(bad), 0.05)
        self.assertGreater(np.mean(plain), 0.5)
        s = Session()
        s.load_sample()
        o = s.eeg["names"].index("O1")
        q = s.eeg_sure(dict(eeg_lo=4, eeg_hi=30, cut=True))["spectrum"]["peaks"]
        self.assertLess(q[2]["p"][o], 0.01)                                  # the alpha that's really there is still found
        self.assertIsNone(s.eeg_sure(dict(eeg_lo=8, eeg_hi=13, cut=True))["spectrum"]["peaks"][2])

    def test_false_alarms_and_intervals(self):
        for slope in (0.0, 1.0, 2.0):
            rng = np.random.default_rng(int(slope))
            x = pink(rng, 60, slope)
            q = sure.spectrum(x, FS, BANDS)
            f, p = signal.welch(x, FS)
            p = p[:, (f > 0) & (f <= 50)]
            self.assertGreater(((p * q["low"] <= p.mean(0)) & (p * q["high"] >= p.mean(0))).mean(), 0.92)
            for b in q["peaks"]:
                self.assertLess((b["p"] < 0.05).mean(), 0.06)
            sf, spec = signal.spectrogram(x, FS, np.arange(1.0, SECONDS - 1))
            c = sure.comes_and_goes(spec, sf, BANDS)
            self.assertLess((c["p"] < 0.05).mean(1).max(), 0.1)
            power = np.stack([spec[:, :, (sf >= lo) & (sf < hi)].sum(-1) for _, lo, hi in BANDS])
            self.assertGreater(sure.strongest(power)["tied"].mean(), 0.9)      # all the same, so none should win clearly

    def test_finds_what_is_planted(self):
        rng = np.random.default_rng(8)
        x, t = pink(rng, 12, 1.0), np.arange(int(SECONDS * FS)) / FS
        alpha = signal.bandpass_fir(rng.standard_normal(x.shape), FS, 9, 11)
        alpha /= alpha.std()
        q = sure.spectrum(x + 0.7 * alpha, FS, BANDS)["peaks"]
        self.assertTrue((q[2]["p"] < 0.05).all() and (np.abs(q[2]["hz"] - 10) <= 1).all())
        self.assertLess((q[4]["p"] < 0.05).mean(), 0.2)
        sf, spec = signal.spectrogram(x + 0.7 * alpha, FS, np.arange(1.0, SECONDS - 1))      # there, but steady
        self.assertLess((sure.comes_and_goes(spec, sf, BANDS)["p"] < 0.05).mean(), 0.1)
        gain = np.where(np.arange(12) == 4, 1.4, 0.7)[:, None]
        sf, spec = signal.spectrogram(x + gain * alpha * (np.sin(2 * np.pi * t / 40) > 0), FS, np.arange(1.0, SECONDS - 1))
        self.assertGreater((sure.comes_and_goes(spec, sf, BANDS)["p"][2] < 0.05).mean(), 0.8)
        s = sure.strongest(np.stack([spec[:, :, (sf >= 8) & (sf < 13)].sum(-1)]))
        self.assertEqual((int(s["top"][0]), int(s["tied"].sum())), (4, 1))

    def test_short_recordings_say_so(self):
        x = pink(np.random.default_rng(1), 4, 1.0)[:, :int(12 * FS)]
        self.assertIsNone(sure.spectrum(x, FS, BANDS))
        sf, spec = signal.spectrogram(x, FS, np.arange(1.0, 11))
        self.assertIsNone(sure.comes_and_goes(spec, sf, BANDS))


if __name__ == "__main__":
    unittest.main()
