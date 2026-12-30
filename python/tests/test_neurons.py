"""Checks the neuron analysis on known answers, against SciPy, and on files written here."""
import io
import sys
import unittest
from pathlib import Path

import h5py
import numpy as np
from scipy import stats

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from neurobridge import model, Session, neurons  # noqa: E402
from neurobridge.wire import pack  # noqa: E402

rng = np.random.default_rng(4)


def nwb(spikes, extra=None, trials=None, electrodes=True):
    buf = io.BytesIO()
    with h5py.File(buf, "w") as h:
        u = h.create_group("units")
        u["id"] = np.arange(len(spikes)) + 100
        u["spike_times"] = np.concatenate(spikes)
        u["spike_times_index"] = np.cumsum([len(s) for s in spikes])
        if electrodes:
            e = h.create_group("general/extracellular_ephys/electrodes")
            e["id"] = np.arange(4)
            e["location"] = np.array([b"VISp", b"VISp", b"CA1", b"CA1"])
            e["rel_y"] = np.array([0.0, 20, 40, 60])
            u["electrodes"] = np.arange(len(spikes))
            u["electrodes_index"] = np.arange(len(spikes)) + 1
        for k, v in (extra or {}).items():
            u[k] = v
        for t, cols in (trials or {}).items():
            g = h.create_group(f"intervals/{t}")
            for k, v in cols.items():
                g[k] = v
    return buf.getvalue()


def trains(n=3, T=200.0, rate=10.0):
    return [np.sort(rng.uniform(0, T, rng.poisson(rate * T))) for _ in range(n)]


class Files(unittest.TestCase):
    def test_nwb(self):
        sp = trains()
        wave = np.zeros((3, 40, 2))
        wave[:, 10, 1], wave[:, 22, 1] = -50, 20
        t0 = np.arange(5, 185, 3.0)
        cond = np.tile([b"face", b"house", b""], 20)
        raw = nwb(sp, dict(waveform_mean=wave, quality=np.array([b"good", b"noise", b"good"])),
                  dict(trials=dict(start_time=t0, stop_time=t0 + 1, image=cond, contrast=np.tile([.1, .5, np.nan, .9], 15))))
        s = Session()
        i = s.open([("a.nwb", raw)])["neu"]
        self.assertEqual(i["names"], ["Unit 100", "Unit 101", "Unit 102"])
        self.assertEqual(i["area"], ["VISp", "VISp", "CA1"])
        self.assertEqual(i["depth"], [0, 20, 40])
        self.assertEqual(i["quality"], ["good", "noise", "good"])
        self.assertEqual(i["waves"].shape, (3, 40))
        self.assertEqual(i["waves"][0].min(), -50)
        np.testing.assert_allclose(i["ticks"][i["start"][1]:i["start"][2]] * i["tick"], sp[1], atol=1e-5)
        self.assertEqual([g["id"] for g in i["groups"]], ["trials/contrast", "trials/image", "trials/"])
        r = s.analyze(group="trials/image")["neu"]
        self.assertEqual(r["trials"]["labels"], ["face", "house"])
        self.assertEqual(len(r["trials"]["start"]), 40)
        for t in ("neurons", "tuning"):
            self.assertGreater(len(s.table(t)["text"].splitlines()), 3)
        pack(s.info()), pack(r)

    def test_nwb_from_disk_without_trials(self):
        import tempfile
        with tempfile.NamedTemporaryFile(suffix=".nwb") as f:
            f.write(nwb(trains(2), electrodes=False))
            f.flush()
            s = Session()
            i = s.open([("a.nwb", f.name)])["neu"]
        self.assertEqual(i["groups"], [])
        self.assertIsNone(s.analyze()["neu"]["tuning"])

    def test_late_clock_is_shifted_with_its_trials(self):
        sp = [s + 5000 for s in trains(2)]
        t0 = np.arange(5010.0, 5150, 5)
        s = Session()
        s.open([("a.nwb", nwb(sp, trials=dict(trials=dict(start_time=t0, stop_time=t0 + 1)), electrodes=False))])
        shift = min(x[0] for x in sp)
        np.testing.assert_allclose(s.neu["trials"]["trials"]["start_time"], t0 - shift)
        self.assertLess(s.neu["duration"], 202)
        self.assertTrue(any("shifted" in n for n in s.notes))

    def test_tables(self):
        sp = trains(2)
        a = "unit,time,area\n" + "".join(f"{k + 1},{t:.5f},V1\n" for k in (0, 1) for t in sp[k])
        b = "start,stop,side\n" + "".join(f"{t},{t + 1},{'LR'[t % 2]}\n" for t in range(5, 100, 5))
        for order in ((0, 1), (1, 0)):
            files = [("spikes.csv", a.encode()), ("trials.csv", b.encode())]
            s = Session()
            i = s.open([files[k] for k in order])["neu"]
            self.assertEqual((i["names"], i["area"]), (["Unit 1", "Unit 2"], ["V1", "V1"]))
            self.assertEqual(i["groups"][0]["id"], "trials/side")
        s = Session()
        s.open([("spikes.csv", a.encode())])
        self.assertEqual(s.open([("trials.csv", b.encode())])["neu"]["groups"][0]["conditions"], 2)

    def test_errors_are_plain(self):
        empty = io.BytesIO()
        h5py.File(empty, "w").close()
        for name, raw in (("x.nwb", b"junk" * 99), ("x.nwb", empty.getvalue()), ("t.csv", b"start,stop\n1,2\n2,3\n"),
                          ("s.csv", b"unit,time\n1,abc\n"), ("s.csv", b"unit,time\n1,0.5\n")):
            with self.assertRaises(ValueError):
                Session().open([(name, raw)])


class Numbers(unittest.TestCase):
    def test_metrics(self):
        u = dict(spikes=np.arange(0, 100, 0.1), wave=None, wave_fs=None)
        m = neurons.metrics(u, 100.0)
        self.assertAlmostEqual(m["rate"], 10)
        self.assertAlmostEqual(m["cv"], 0, places=6)
        m = neurons.metrics(dict(u, spikes=np.cumsum(rng.exponential(0.1, 40000))), 4000.0)
        self.assertAlmostEqual(m["cv"], 1, delta=0.03)
        self.assertAlmostEqual(m["lv"], 1, delta=0.03)
        self.assertAlmostEqual(m["short"], 1 - np.exp(-0.015), delta=0.003)

    def test_correlogram_matches_every_pair(self):
        a, b = trains(2, 30, 30)
        for x, y in ((a, b), (a, a)):
            c, lag = neurons.correlogram(x, y, 0.001, 0.02)
            d = (y[None] - x[:, None]).ravel()
            d = d[d != 0] if x is y else d
            np.testing.assert_array_equal(c, np.histogram(d, (np.arange(42) - 20.5) * 0.001)[0])
            self.assertEqual(lag[20], 0)

    def test_f_matches_scipy_and_shuffles_are_fair(self):
        x = rng.standard_normal((60, 3)) + 5
        c = np.repeat(np.arange(4), 15)
        hot = (c == np.arange(4)[:, None]).astype(float)
        f = neurons._f_stat(x, hot, hot.sum(1))
        for j in range(3):
            self.assertAlmostEqual(f[j], stats.f_oneway(*[x[c == i, j] for i in range(4)]).statistic, places=8)
        t0 = np.arange(1, 181, 1.5)
        rec = neurons.finish([dict(name=str(k), spikes=s, area="", depth=None, quality="", wave=None, wave_sd=None, wave_fs=None)
                              for k, s in enumerate(trains(300, 185, 8))], dict(t=dict(start_time=t0, stop_time=t0 + 1, direction=np.tile(np.arange(8) * 45.0, 15))), [])
        q = neurons.tuning(rec, "t/direction", 300)
        self.assertLess(abs((q["p"] < 0.05).mean() - 0.05), 0.04)          # no tuning planted: 5% by chance
        self.assertLess(abs((q["select"] > q["chance"]).mean() - 0.05), 0.04)
        self.assertLessEqual((q["q"] < 0.05).sum(), 2)
        inside = (q["lo"] <= 8) & (q["hi"] >= 8)
        self.assertGreater(inside.mean(), 0.88)                            # 95% intervals, 15 trials each

    def test_response_and_smoothing(self):
        t0 = np.arange(2, 100, 2.0)
        s = np.sort(np.r_[(t0[:, None] + 0.105 + np.arange(5) * 0.02).ravel(), rng.uniform(0, 102, 50)])
        rec = neurons.finish([dict(name="a", spikes=s, area="", depth=None, quality="", wave=None, wave_sd=None, wave_fs=None)], dict(t=dict(start_time=t0, stop_time=t0 + 1)), [])
        r = neurons.response(rec, 0, "t/", 0.02)
        k = np.flatnonzero((r["times"] > 0.1) & (r["times"] < 0.2))
        np.testing.assert_allclose(r["mean"][0, k], 50, atol=3)
        self.assertTrue((r["lo"] <= r["mean"] + 1e-9).all() and (r["hi"] >= r["mean"] - 1e-9).all())
        np.testing.assert_allclose(neurons.smooth(np.full((2, 50), 3.0), 4), 3.0)


class Planted(unittest.TestCase):
    def test_sample(self):
        s = Session()
        i = s.load_sample("neurons")
        t, r = s.neu["truth"], s.analyze()["neu"]
        found = r["tuning"]["q"] < 0.05
        self.assertGreater(found[t["tuned"]].mean(), 0.95)
        self.assertLessEqual(found[~t["tuned"]].sum(), 2)
        np.testing.assert_array_equal(r["tuning"]["best"][t["tuned"]] * 45.0, t["pref"][t["tuned"]])
        w = np.array(r["width"])
        self.assertTrue((w[t["fast"]] < 0.4).all() and (w[~t["fast"]] > 0.4).all())
        self.assertEqual(int(np.argmax(r["short"])), t["dirty"])
        p = s.population_path("gratings/direction")
        self.assertGreater(min(p["agree"]), 0.8)
        pack(i), pack(r), pack(p), pack(s.neuron_response(0, "gratings/direction"))



class Model(unittest.TestCase):
    def test_rate_matches_theory(self):
        for level, tau, sigma, rest in ((0.8, 10, 0.3, 2), (1.3, 20, 0.2, 2)):
            want = model.steady_rate(level, tau, sigma, rest)
            np.testing.assert_allclose(model.steady_rate(model.levels([want], tau, sigma, rest)[0], tau, sigma, rest), want, rtol=0.03)
            got = np.mean([len(s) for s in model.simulate(np.full(4000, level), tau, sigma, rest, repeats=60)]) / 4
            self.assertLess(abs(got / want - 1), 0.05)

    def test_drive(self):
        s = Session()
        s.load_sample("neurons")
        g, n = "gratings/direction", len(s.neu["units"][5]["spikes"])
        d = s.model_drive(5, g)
        self.assertEqual(sorted(set(d["half"].tolist())), [0, 1])
        ev = neurons.events(s.neu, g)
        for follow in (False, True):
            self.assertLess(abs(model.assemble(d, ev, follow).mean() * d["end"] / n - 1), 0.08)
        self.assertLess(abs(np.mean([len(q) for q in model.random_spikes(np.full(20000, 15.0))]) / 300 - 1), 0.05)
        self.assertIsNone(s.model_drive(5, None)["shape"])
        pack(d)

    def test_flat_neuron_gets_a_flat_drive(self):
        """Noise in the average shouldn't be passed on as if it were a response."""
        t0 = np.arange(1, 240, 1.5)
        u = [dict(name=str(i), spikes=np.sort(rng.uniform(0, 240, 2400)), area="", depth=None, quality="", wave=None, wave_sd=None, wave_fs=None) for i in range(20)]
        rec = neurons.finish(u, dict(t=dict(start_time=t0, stop_time=t0 + 1, side=np.tile(["a", "b"], len(t0))[:len(t0)])), [])
        self.assertLess(np.median([model.drive(rec, i, "t/side")["shape"].std() for i in range(20)]), 1.0)


if __name__ == "__main__":
    unittest.main()
