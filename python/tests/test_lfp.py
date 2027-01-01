"""Spikes and brain waves: reading LFP from NWB, and the measures against known answers."""
import io
import sys
import unittest
from pathlib import Path

import h5py
import numpy as np

sys.path[:0] = [str(Path(__file__).resolve().parents[1]), str(Path(__file__).resolve().parents[1] / "measure"), str(Path(__file__).resolve().parent)]
from neurobridge import Session, lfp, neurons  # noqa: E402
from neurobridge.wire import pack  # noqa: E402
from test_neurons import nwb, trains  # noqa: E402
import lfp as measure  # noqa: E402


def with_lfp(raw, x, fs, where="processing/ecephys/LFP/ElectricalSeries", start=0.0, conversion=1e-6, timestamps=False, rows=None):
    """Adds an LFP to a made-up NWB file. x: [samples, channels] as stored."""
    buf = io.BytesIO(raw)
    with h5py.File(buf, "r+") as h:
        g = h.create_group(where)
        g.attrs["neurodata_type"] = "ElectricalSeries"
        d = g.create_dataset("data", data=x, chunks=(min(len(x), 4096), x.shape[1]) if x.ndim == 2 else None)
        d.attrs["conversion"] = conversion
        g["electrodes"] = np.arange(x.shape[1]) if rows is None else rows
        if timestamps:
            g["timestamps"] = start + np.arange(len(x)) / fs
        else:
            g["starting_time"] = start
            g["starting_time"].attrs["rate"] = fs
    return buf.getvalue()


class Reading(unittest.TestCase):
    def test_reads_and_reduces(self):
        fs, t = 2500.0, np.arange(int(2500 * 60)) / 2500
        x = np.stack([100 * np.sin(2 * np.pi * 10 * t + k) for k in range(4)], 1) + 80 * np.sin(2 * np.pi * 900 * t)[:, None]     # 900 Hz must not fold back
        for kw in (dict(), dict(where="acquisition/probe_lfp"), dict(timestamps=True)):
            s = Session()
            i = s.open([("a.nwb", with_lfp(nwb(trains(3, 60)), x.astype(np.float32), fs, **kw))])["neu"]["lfp"]
            f = s.neu["lfp"]
            self.assertEqual((round(f["fs"], 6), len(i["names"])), (1250.0, 4))
            want = np.stack([100 * np.sin(2 * np.pi * 10 * np.arange(f["x"].shape[1]) / 1250 + k) for k in range(4)])
            np.testing.assert_allclose(f["x"][:, 50:-50], want[:, 50:-50], atol=1.0)
            self.assertEqual(i["um"][1][1], 0.0)                              # its own electrode
            self.assertEqual(i["depth"], [0, 20, 40, 60])

    def test_pieces_join_without_seams(self):
        x = np.random.default_rng(0).standard_normal((120000, 3)).cumsum(0) * 5
        whole = with_lfp(nwb(trains(2, 60)), x.astype(np.float32), 2000.0)
        a = neurons.read_nwb(whole)["lfp"]["x"]
        most, lfp.read.__globals__["MOST"] = lfp.MOST, lfp.MOST
        q, taps = 2, 41
        m = np.arange(taps) - taps // 2
        low = np.sinc(0.8 * m / q) * np.hamming(taps)
        want = np.stack([np.convolve(np.pad(v, 20, mode="edge"), low / low.sum(), "valid")[::2] for v in x.T.astype(np.float32)])
        np.testing.assert_allclose(a, want, rtol=1e-3, atol=0.05)

    def test_many_channels_units_and_clocks(self):
        r = np.random.default_rng(1)
        x = (r.standard_normal((40000, 64)) * 1e-4).astype(np.float32)        # stored in volts
        raw = with_lfp(nwb([t + 500 for t in trains(3, 60, 20)]), x, 500.0, conversion=1.0, start=500.0, rows=np.arange(64) % 4)
        s = Session()
        i = s.open([("a.nwb", raw)])
        self.assertEqual(len(i["neu"]["lfp"]["names"]), 16)
        self.assertIn("The LFP has 64 channels. 16 of them", " ".join(i["notes"]))
        self.assertAlmostEqual(float(s.neu["lfp"]["x"].std()), 100, delta=2)  # microvolts
        self.assertLess(abs(s.neu["lfp"]["start"]), 1.0)                      # moved with the spikes
        s.open([("t.csv", ("start,stop,kind\n" + "".join(f"{3 * k + 1},{3 * k + 2},{'ab'[k % 2]}\n" for k in range(15))).encode())])
        self.assertIsNotNone(s.neu.get("lfp"))                                # a trial table added later doesn't lose it
        self.assertIsNone(Session().open([("a.nwb", nwb(trains(2, 60)))])["neu"]["lfp"])

    def test_raw_spike_bands_are_not_lfp(self):
        x = np.zeros((300000, 2), np.float32)
        self.assertIsNone(neurons.read_nwb(with_lfp(nwb(trains(2, 20)), x, 30000.0, where="acquisition/raw")).get("lfp"))


class LongRecordings(unittest.TestCase):
    """Shortcuts for long recordings have to give the same numbers as the plain way."""

    def test_reading_big_blocks(self):
        x = np.random.default_rng(1).normal(size=(90000, 20)).cumsum(0).astype("f4")
        got = []
        for chunks in (None, (1000, 7), (70000, 16)):
            with h5py.File(io.BytesIO(), "w") as h:
                g = h.create_group("l")
                g.create_dataset("data", data=x, chunks=chunks)
                g.create_dataset("starting_time", data=0.0).attrs["rate"] = 2500.0
                got.append(lfp.read(g, None, [])["x"])
        for q in got[1:]:
            np.testing.assert_array_equal(q, got[0])

    def test_waves_in_pieces(self):
        x, fs = np.random.default_rng(2).normal(size=3 * lfp.PIECE + 777).cumsum(), 1000.0
        x -= x.mean()
        keep = lfp.PIECE
        for f in (2.0, 9.0, 80.0):
            a = lfp.looks(x, fs, f, 6.0)
            lfp.PIECE = 1 << 30                 # so it's done all at once
            b = lfp.looks(x, fs, f, 6.0)
            lfp.PIECE = keep
            self.assertLess(np.abs(a - b).max(), 1e-6 * np.abs(b).max())

    def test_sliding(self):
        rng = np.random.default_rng(3)
        z, i, slide = np.exp(1j * rng.uniform(0, 7, 5000)), np.sort(rng.integers(0, 5000, 300)), rng.integers(1, 5000, 40)
        want = [z[(i + s) % 5000].sum() for s in slide]
        train = np.conj(np.fft.fft(np.bincount(i, minlength=5000).astype(float)))
        np.testing.assert_allclose(lfp._slid(z, i, slide, train), want, atol=1e-8)
        np.testing.assert_allclose(np.fft.ifft(np.fft.fft(z) * train)[slide], want, atol=1e-8)


class Measures(unittest.TestCase):
    def test_matches_a_slow_count_of_every_pair(self):
        r = np.random.default_rng(2)
        x = r.standard_normal(20000).cumsum()
        x -= np.convolve(x, np.ones(500) / 500, "same")
        s = np.sort(r.uniform(5, 95, 120))
        q = lfp.follow(s, x, 200.0, reps=50)
        k = 12
        z = lfp.looks(x, 200.0, q["f"][k], 6.0)
        at = np.angle(z[np.round(s * 200).astype(int)])
        i, j = np.triu_indices(len(at), 1)
        self.assertAlmostEqual(q["ppc"][k], np.cos(at[i] - at[j]).mean(), places=9)
        lag = np.argmin(np.abs(q["lag"] - 0.05))
        self.assertAlmostEqual(q["sta"][lag], (x - x.mean())[np.round(s * 200).astype(int) + 10].mean(), places=6)

    def test_phase_convention(self):
        """0 is the top of the wave, and 180 degrees the bottom."""
        t = np.arange(100000) / 500
        for at, want in ((0.0, 0.0), (0.05, np.pi), (0.025, np.pi / 2)):
            q = lfp.follow(np.arange(1, 195, 0.3) // 0.1 * 0.1 + at, np.cos(2 * np.pi * 10 * t), 500.0, reps=30)
            k = np.abs(q["f"] - 10).argmin()
            self.assertLess(abs(np.angle(np.exp(1j * (q["phase"][k] - want)))), 0.1)
            self.assertGreater(q["ppc"][k], 0.95)

    def test_not_fooled_by_few_spikes(self):
        few, many = ([measure.one(("real", "slow", rate, 300 + i)) for i in range(24)] for rate in (2, 30))
        self.assertAlmostEqual(np.mean([q[2] for q in few]), np.mean([q[2] for q in many]), delta=0.012)
        self.assertGreater(np.mean([q[0] for q in few]), 0.9)

    def test_false_alarms(self):
        r = [measure.one(("nothing", k, n, 500 + i)) for i in range(15) for k in ("slow", "rhythmic") for n in ("bursts", "beating")]
        self.assertLessEqual(sum(q[0] for q in r), 8)
        self.assertLessEqual(sum(q[1] for q in r), 8)

    def test_few_spikes(self):
        self.assertTrue(lfp.follow(np.arange(10.0), np.random.default_rng(0).standard_normal(50000), 500.0)["few"])


class Sample(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.s = Session()
        cls.info = cls.s.load_sample("neurons")

    def test_who_follows(self):
        s, f = self.s, self.info["neu"]["lfp"]
        fast = s.neu["truth"]["fast"]
        mid = [u for u in range(48) if 200 < s.neu["units"][u]["depth"] < 800]
        for u in [q for q in mid if fast[q]][:3]:
            q = s.spikes_and_waves(u, f["clear"][u])
            k = np.abs(q["f"] - 28).argmin()
            self.assertLess(q["p"][k], 0.05)
            self.assertLess(abs(np.angle(np.exp(1j * (q["phase"][k] - lfp.SHIFT)))), 0.4)
            self.assertGreaterEqual(q["apart"], lfp.NEAR)
            pack(q)
        slow = [q for q in mid if not fast[q] and len(s.neu["units"][q]["spikes"]) > 500][:6]
        def hit(u):                                                           # under 50 Hz: the page calls nothing above that clear
            q = s.spikes_and_waves(u, f["clear"][u])
            return (q["p"][q["f"] < f["fast"]] < 0.05).any()
        self.assertLessEqual(sum(map(hit, slow)), 1)

    def test_its_own_spikes_leak_in(self):
        s, f = self.s, self.info["neu"]["lfp"]
        u = next(u for u in range(48) if not s.neu["truth"]["fast"][u] and f["um"][u][f["near"][u]] < 25 and len(s.neu["units"][u]["spikes"]) > 800)
        q = s.spikes_and_waves(u, f["near"][u])
        self.assertLess(q["p"].min(), 0.05)                                  # it seems to follow waves, which are its own spikes
        self.assertLess(q["p"][q["f"] < 50].min(), 0.05)                      # slow ones too, so the page can't trust any frequency this close
        self.assertLess(q["apart"], f["close"])
        self.assertTrue(all(f["um"][v][c] >= f["close"] for v, c in enumerate(f["clear"])))     # the usual channel is never that close

    def test_windows_and_stretches(self):
        s, f = self.s, self.info["neu"]["lfp"]
        w = s.lfp_window(100, 2)
        self.assertEqual((w["x"].shape, w["start"]), ((16, 2000), 100))
        a, b = s.spikes_and_waves(4, f["clear"][4], stretch=[20, 120]), s.spikes_and_waves(4, f["clear"][4])
        sp = s.neu["units"][4]["spikes"]
        self.assertEqual(a["spikes"], int(((sp >= 20) & (sp < 119.9995)).sum()))
        self.assertGreater(b["spikes"], a["spikes"])
        with self.assertRaisesRegex(ValueError, "under 20 seconds"):
            s.spikes_and_waves(4, 0, stretch=[0, 10])


if __name__ == "__main__":
    unittest.main()
