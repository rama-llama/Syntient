"""Checks the engine against SciPy, scikit-learn and NetworkX, on known answers,
and on scan and EEG files written here.   python3 -m unittest discover python/tests"""
import gzip
import json
import struct
import sys
import unittest
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from neurobridge import Session, connect, readers, signal  # noqa: E402
from neurobridge.wire import pack  # noqa: E402

rng = np.random.default_rng(3)


def nifti(data, affine, tr=2.0, code=16, dtype="<f4", slope=0.0, inter=0.0, gz=False, qform=None):
    """data [x, y, z(, t)]"""
    h = bytearray(352)
    struct.pack_into("<i", h, 0, 348)
    d = list(data.shape) + [1] * (7 - data.ndim)
    struct.pack_into("<8h", h, 40, data.ndim, *d)
    struct.pack_into("<2h", h, 70, code, np.dtype(dtype).itemsize * 8)
    vox = np.linalg.norm(affine[:3, :3], axis=0)
    struct.pack_into("<8f", h, 76, 1, *vox, tr, 0, 0, 0)
    struct.pack_into("<3f", h, 108, 352, slope, inter)
    h[123] = 2 | 8
    struct.pack_into("<2h", h, 252, 0 if qform is None else 1, 1 if qform is None else 0)
    if qform is not None:
        struct.pack_into("<6f", h, 256, *qform)
    struct.pack_into("<12f", h, 280, *affine[:3].ravel())
    h[344:348] = b"n+1\0"
    raw = bytes(h) + data.astype(dtype).tobytes(order="F")
    return gzip.compress(raw) if gz else raw


def edf(x, fs, names, lim=500.0):
    ns, sec = len(names), x.shape[1] // fs
    f = lambda v, w: str(v).ljust(w).encode()
    b = f(0, 8) + f("X", 80) + f("Y", 80) + f("01.01.26", 8) + f("00.00.00", 8) + f(256 * (ns + 1), 8) + f("", 44) + f(sec, 8) + f(1, 8) + f(ns, 4)
    for vals, w in ((names, 16), ([""] * ns, 80), (["uV"] * ns, 8), ([-lim] * ns, 8), ([lim] * ns, 8),
                    ([-32768] * ns, 8), ([32767] * ns, 8), ([""] * ns, 80), ([fs] * ns, 8), ([""] * ns, 32)):
        b += b"".join(f(v, w) for v in vals)
    dig = np.round((x + lim) / (2 * lim) * 65535 - 32768).astype("<i2")
    return b + b"".join(dig[:, i * fs:(i + 1) * fs].tobytes() for i in range(sec))


def fake_scan(nt=60, flip=False):
    """Eight-region block head; the signal in each region is known."""
    shape = (24, 28, 20)
    aff = np.array([[-6.0 if flip else 6, 0, 0, 69 if flip else -69], [0, 6, 0, -100], [0, 0, 6, -45], [0, 0, 0, 1]])
    g = np.indices(shape)
    mm = np.einsum("ij,jxyz->ixyz", aff[:3, :3], g) + aff[:3, 3][:, None, None, None]
    head = ((mm[0] / 65) ** 2 + ((mm[1] + 18) / 80) ** 2 + ((mm[2] - 12) / 55) ** 2) < 1
    atlas = np.where(head, 1 + (mm[0] > 0) + 2 * (mm[1] > -18) + 4 * (mm[2] > 12), 0) * 10
    sig = rng.standard_normal((9, nt)).cumsum(1)
    data = np.where(head[..., None], 900.0, 5.0) + np.where(head[..., None], sig[np.where(atlas, atlas // 10, 0)], 0)
    return data, atlas, aff, sig[1:], mm


class Signal(unittest.TestCase):
    def test_welch(self):
        from scipy.signal import welch
        x = rng.standard_normal((3, 4000))
        f, p = signal.welch(x, 250.0)
        f2, p2 = welch(x, 250.0, nperseg=1000)
        np.testing.assert_allclose(p, p2, rtol=1e-9)

    def test_fir(self):
        from scipy.signal import firwin
        np.testing.assert_allclose(signal.firwin(413, 1, 40, 125.0), firwin(413, [1, 40], pass_zero=False, fs=125.0), atol=1e-12)
        t = np.arange(5000) / 125
        x = np.stack([np.sin(2 * np.pi * 10 * t) + 3 * np.sin(2 * np.pi * 0.1 * t) + 5])
        y = signal.bandpass_fir(x, 125.0, 1, 40)[0]
        np.testing.assert_allclose(y[500:-500], np.sin(2 * np.pi * 10 * t)[500:-500], atol=0.02)

    def test_dct_band(self):
        from scipy.fft import dct, idct
        x = rng.standard_normal(240)
        b, k = signal.dct_band(240, 2.0, 0.01, 0.1)
        c = dct(x, norm="ortho")
        f = np.arange(240) / (2 * 240 * 2.0)
        keep = (f >= 0.01) & (f <= 0.1)
        self.assertEqual(k, keep.sum())
        np.testing.assert_allclose(signal.project(x, b), idct(np.where(keep, c, 0), norm="ortho"), atol=1e-10)

    def test_detrend_and_spectrogram(self):
        from scipy.signal import detrend
        x = rng.standard_normal((2, 101)).cumsum(1)
        np.testing.assert_allclose(signal.detrend(x), detrend(x), atol=1e-10)
        t = np.arange(12500) / 125
        f, s = signal.spectrogram(np.stack([4 * np.sin(2 * np.pi * 10 * t)]), 125.0, [20, 50])
        self.assertEqual(f[s[0, 0].argmax()], 10)
        self.assertAlmostEqual(s[0, 1].sum() * (f[1] - f[0]), 8, delta=0.05)   # power of a sine = A^2/2


class Connect(unittest.TestCase):
    def setUp(self):
        a = rng.standard_normal((20, 20))
        self.x = a @ rng.standard_normal((20, 90))

    def test_corr_and_shrinkage(self):
        from sklearn.covariance import LedoitWolf
        np.testing.assert_allclose(connect.corr(self.x), np.corrcoef(self.x), atol=1e-12)
        np.testing.assert_allclose(connect.cross_corr(self.x[:3], self.x), np.corrcoef(self.x)[:3], atol=1e-12)
        lw = LedoitWolf().fit(self.x.T)
        c, s = connect.ledoit_wolf(self.x)
        self.assertAlmostEqual(s, lw.shrinkage_, places=10)
        np.testing.assert_allclose(c, lw.covariance_, rtol=1e-9)

    def test_interval_matches_scipy(self):
        from scipy.stats import pearsonr, false_discovery_control
        r = pearsonr(self.x[0], self.x[1])
        lo, hi = connect.fisher_ci(r.statistic, 90)
        np.testing.assert_allclose([lo, hi], r.confidence_interval(0.95), atol=1e-6)
        p = rng.random((4, 30)) ** 2
        np.testing.assert_allclose(connect.fdr(p), false_discovery_control(p, axis=None).reshape(p.shape), atol=1e-12)

    def test_interval_covers_truth_in_filtered_noise(self):
        """Counting only the kept frequencies gives honest 95% intervals."""
        b, k = signal.dct_band(240, 2.0, 0.01, 0.1)
        hits = 0
        for _ in range(1500):
            c = rng.standard_normal((2, 240))
            c[1] = 0.5 * c[0] + np.sqrt(0.75) * c[1]
            lo, hi = connect.fisher_ci(connect.corr(signal.project(c, b))[0, 1], k)
            hits += lo <= 0.5 <= hi
        self.assertAlmostEqual(hits / 1500, 0.95, delta=0.02)

    def test_graph(self):
        import networkx as nx
        for dens in (0.08, 0.2):
            a = connect.threshold(np.corrcoef(rng.standard_normal((40, 60))), dens)
            g, G = connect.graph(a), nx.from_numpy_array(a)
            np.testing.assert_allclose(g["clustering"], list(nx.clustering(G).values()), atol=1e-12)
            np.testing.assert_allclose(g["betweenness"], list(nx.betweenness_centrality(G).values()), atol=1e-10)
            self.assertAlmostEqual(g["efficiency"], nx.global_efficiency(G), places=10)
            m, q = connect.communities(a)
            groups = [set(np.flatnonzero(m == c)) for c in range(m.max() + 1)]
            self.assertAlmostEqual(q, nx.community.modularity(G, groups), places=10)
            best = max(nx.community.modularity(G, nx.community.louvain_communities(G, seed=s)) for s in range(5))
            self.assertGreater(q, best - 0.05)


class Files(unittest.TestCase):
    def test_scan_with_atlas(self):
        data, atlas, aff, sig, mm = fake_scan()
        labels = ("index\tname\n" + "".join(f"{i * 10}\tArea {i}\n" for i in range(1, 9))).encode()
        s = Session()
        i = s.open([("bold.nii.gz", nifti(data, aff, gz=True)), ("atlas.nii", nifti(atlas, aff, code=4, dtype="<i2")), ("labels.tsv", labels)])
        self.assertEqual(i["fmri"]["names"], [f"Area {k}" for k in range(1, 9)])
        self.assertEqual(i["notes"], [])
        for a, b in zip(s.fmri["ts"], sig):
            self.assertGreater(np.corrcoef(a, b)[0, 1], 0.9999)
        for k in range(8):
            want = mm[:, atlas == (k + 1) * 10].mean(1)
            np.testing.assert_allclose(i["fmri"]["xyz"][k], want, atol=1e-3)
        self.assertGreater(len(pack(s.analyze(lo=0.01, hi=0.2))), 1000)


    def test_flipped_scan_gives_same_answer(self):
        """A scan stored right-to-left must still put regions on the correct side."""
        rng_state = rng.bit_generator.state
        data, atlas, aff, sig, _ = fake_scan()
        rng.bit_generator.state = rng_state
        data2, _, aff2, sig2, _ = fake_scan(flip=True)
        s = Session()
        s.open([("b.nii", nifti(data2, aff2)), ("a.nii", nifti(atlas, aff, code=4, dtype="<i2"))])
        for a, b in zip(s.fmri["ts"], sig):
            self.assertGreater(np.corrcoef(a, b)[0, 1], 0.9999)
        v = s.fmri["volume"]
        self.assertTrue((np.diag(v["affine"])[:3] > 0).all())
        x = np.argwhere(v["label"] == 1)[:, 0].mean() * v["affine"][0, 0] + v["affine"][0, 3]
        self.assertLess(x, 0)   # region 1 is on the left

    def test_scaled_integers_and_finer_atlas(self):
        data, atlas, aff, sig, _ = fake_scan()
        raw = np.round((data - 100) / 0.05)
        fine = np.repeat(np.repeat(np.repeat(atlas, 2, 0), 2, 1), 2, 2)
        aff2 = aff.astype(float)
        aff2[:3, :3] /= 2
        aff2[:3, 3] -= 1.5
        s = Session()
        s.open([("b.nii", nifti(raw, aff, code=8, dtype="<i4", slope=0.05, inter=100)), ("a.nii", nifti(fine, aff2, code=4, dtype="<i2"))])
        self.assertEqual(len(s.fmri["ts"]), 8)
        np.testing.assert_allclose(s.fmri["ts"].mean(), 900 + sig.mean(), atol=0.1)
        for a, b in zip(s.fmri["ts"], sig):
            self.assertGreater(np.corrcoef(a, b)[0, 1], 0.999)

    def test_warnings(self):
        data, atlas, aff, _, _ = fake_scan()
        a2 = atlas.copy()
        a2[0, 0, 0] = 99
        far = aff.copy()
        far[1, 3] += 90
        s = Session()
        n = s.open([("b.nii", nifti(data, aff, tr=1.0)), ("b.json", json.dumps({"RepetitionTime": 2.0}).encode()),
                    ("a.nii", nifti(atlas, far, code=4, dtype="<i2")), ("l.csv", b"index,name\n10,One\n")])["notes"]
        text = " ".join(n)
        self.assertIn("header says TR is 1 s, but the JSON file says 2 s", text)
        self.assertIn("different spaces", text)
        self.assertIn("have no name", text)
        self.assertEqual(s.fmri["tr"], 2.0)

    def test_scan_without_atlas(self):
        data, _, aff, _, _ = fake_scan()
        s = Session()
        i = s.open([("b.nii.gz", nifti(data, aff, gz=True))])
        self.assertGreater(len(i["fmri"]["names"]), 40)
        s.analyze(hi=0.2)
        left = [n.startswith("L") for n in i["fmri"]["names"]]
        self.assertTrue(((i["fmri"]["xyz"][:, 0] < 0) == left).all())

    def test_qform(self):
        aff = np.diag([3.0, 3, 3, 1])
        img = readers.Nifti(nifti(np.ones((4, 5, 6)), aff, qform=(0, 0, 1, 10, 20, 30)))   # 180 degrees about z
        np.testing.assert_allclose(img.affine, [[-3, 0, 0, 10], [0, -3, 0, 20], [0, 0, 3, 30], [0, 0, 0, 1]], atol=1e-6)

    def test_edf(self):
        fs, t = 200, np.arange(200 * 30) / 200
        x = np.stack([50 * np.sin(2 * np.pi * 10 * t), 20 * np.sin(2 * np.pi * 20 * t), 5 * np.sin(2 * np.pi * 6 * t)])
        s = Session()
        i = s.open([("r.edf", edf(x, fs, ["EEG O1-REF", "C3", "Fz."]))])
        self.assertEqual(i["eeg"]["names"], ["O1", "C3", "Fz"])
        np.testing.assert_allclose(s.eeg["x"], x, atol=0.01)
        r = s.analyze(reref=False)["eeg"]
        self.assertEqual([b["name"] for b in r["bands"]][int(r["power"][:, 0].mean(1).argmax())], "Alpha")
        self.assertAlmostEqual(float(r["power"][2, 0, 10]), 1250, delta=5)

    def test_fast_eeg_is_reduced_cleanly(self):
        t = np.arange(1000 * 20) / 1000
        x = np.stack([np.sin(2 * np.pi * 10 * t), np.sin(2 * np.pi * 240 * t), np.cos(2 * np.pi * 10 * t)])
        s = Session()
        s._set_eeg(x, 1000.0, ["O1", "O2", "Cz"], [])
        self.assertEqual(s.eeg["fs"], 250)
        np.testing.assert_allclose(s.eeg["x"][0, 100:-100], x[0, ::4][100:-100], atol=0.01)
        self.assertLess(np.abs(s.eeg["x"][1, 100:-100]).max(), 0.02)   # no aliasing

    def test_tables_and_errors(self):
        x = rng.standard_normal((100, 4)).cumsum(0)
        csv = "time,L A,R A,L B,R B\n" + "\n".join(",".join(f"{v:.5f}" for v in [i * 1.5, *row]) for i, row in enumerate(x))
        s = Session()
        i = s.open([("t.csv", csv.encode())])
        self.assertEqual(i["fmri"]["tr"], 1.5)
        self.assertTrue((i["fmri"]["xyz"][[0, 2], 0] < 0).all())
        for name, raw in (("x.nii", b"junk" * 200), ("x.edf", b"junk" * 200), ("x.pdf", b""), ("x.csv", b"a,b\n1,x\n")):
            with self.assertRaises(ValueError):
                Session().open([(name, raw)])


class Sample(unittest.TestCase):
    def test_finds_what_was_planted(self):
        s = Session()
        s.load_sample()
        r = s.analyze()
        net, ch, c = s.fmri["net"], s.eeg["names"], r["coupling"]
        mean = lambda b, e, k: c["r"][b, ch.index(e)][net == k].mean()
        self.assertLess(mean(2, "O1", 0), -0.4)     # alpha falls with Visual
        self.assertLess(mean(3, "C3", 1), -0.4)     # beta falls with Motor
        self.assertGreater(mean(1, "Fz", 3), 0.4)   # theta rises with Control
        self.assertLess((c["q"][0] < 0.05).mean(), 0.03)   # delta was left unrelated
        fc = r["fmri"]["fc"]
        same = (net[:, None] == net) & ~np.eye(len(net), dtype=bool)
        self.assertGreater(fc[same].mean(), 0.35)
        self.assertLess(abs(fc[net[:, None] != net].mean()), 0.1)
        for t in ("connectivity", "regions", "signals", "coupling", "eeg_power"):
            self.assertGreater(len(s.table(t)["text"]), 500)
        for kw in (dict(gsr=True), dict(kind="partial"), dict(offset=4.0), dict(density=0.3)):
            s.analyze(**kw)



class Parts(unittest.TestCase):
    """Results are kept for each set of settings, so filters and stretches of time can be used side by side."""

    def setUp(self):
        self.s = Session()
        self.s.load_sample()
        self.r = self.s.analyze()

    def test_same_as_a_full_analysis(self):
        r = self.s.analyze(lo=0.02, hi=0.06, eeg_lo=2, reref=False)
        t = Session()
        t.load_sample()
        for k in ("fmri", "eeg", "coupling"):
            q = t.part(k, lo=0.02, hi=0.06, eeg_lo=2, reref=False)["out"]
            for name in q:
                if isinstance(q[name], np.ndarray):
                    np.testing.assert_array_equal(q[name], r[k][name])
        self.assertIs(self.s.part("fmri", lo=0.02, hi=0.06)["out"], r["fmri"])           # not worked out again
        self.assertEqual(self.s.table("connectivity", dict(lo=0.01, hi=0.1))["text"], t.table("connectivity", {})["text"])

    def test_filtered_eeg_reaches_everything(self):
        plain, cut = self.r["eeg"], self.s.part("eeg", eeg_lo=8, eeg_hi=13, cut=True)["out"]
        self.assertEqual([round(b["left"], 2) for b in cut["bands"]], [0, 0, 1, 0, 0])
        self.assertTrue(all(b["left"] == 1 for b in plain["bands"]))
        beta = plain["f"] > 20
        self.assertLess((cut["psd"][:, beta] / plain["psd"][:, beta]).max(), 0.01)
        mid = (plain["f"] >= 9.5) & (plain["f"] <= 11.5)
        np.testing.assert_allclose(cut["psd"][:, mid], plain["psd"][:, mid], rtol=0.05)
        c = self.s.part("coupling", eeg_lo=8, eeg_hi=13, cut=True)["out"]
        self.assertTrue((c["q"][[0, 1, 3, 4]] == 1).all() and (c["r"][0] == 0).all())
        self.assertGreater((c["q"][2] < 0.05).sum(), 100)

    def test_a_stretch_is_the_same_moments(self):
        e, w = self.r["eeg"], self.s.part("eeg", stretch=[60, 180])["out"]
        self.assertEqual((w["t0"], w["spec"].shape[1]), (60, 60))
        np.testing.assert_allclose(w["spec"][:, 2:-2], e["spec"][:, 32:88], atol=1e-5)
        f = self.s.part("fmri", stretch=[60, 180])["out"]
        x = signal.detrend(self.s.fmri["ts"][:, 30:90].astype(float))
        b, _ = signal.dct_band(60, 2.0, 0.01, 0.1)
        np.testing.assert_allclose(f["ts"], signal.zscore(signal.project(x, b)), atol=1e-9)
        self.assertLess(f["neff_mid"], self.r["fmri"]["neff_mid"] / 2)                   # less data, less certain
        self.assertEqual(self.s.part("coupling", stretch=[60, 180])["out"]["volumes"], 60)
        self.assertAlmostEqual(self.s.window_fc(100, 60, dict(stretch=[60, 180]))["start"], 70)
        for bad in (dict(stretch=[0, 20]), dict(stretch=[0, 100], hi=0.04)):
            with self.assertRaisesRegex(ValueError, "longer"):
                self.s.part("fmri", **bad)
        with self.assertRaises(ValueError):
            self.s.part("everything")

    def test_opening_a_file_forgets_old_results(self):
        self.s.load_sample("neurons")
        self.assertFalse(any(k[0] == "fmri" for k in self.s._parts))
        g = "gratings/direction"
        n, w = self.s.part("neu", group=g)["out"], self.s.part("neu", group=g, stretch=[30, 150])["out"]
        a, z = w["trials"]["start"], n["trials"]["start"]
        np.testing.assert_allclose(a, z[(z >= 30) & (n["trials"]["stop"] <= 150)])           # still on the recording's clock
        s = self.s.neu["units"][4]["spikes"]
        self.assertAlmostEqual(w["rate"][4], ((s >= 30) & (s < 150)).sum() / 120)
        self.assertIsNone(self.s.part("neu", group=g, stretch=[30, 36])["out"]["trials"])
        self.assertTrue(self.s.neuron_sure(2, None, stretch=[30, 33.0 + 3])["few"])
        q = self.s.neuron_sure(4, g)
        self.assertEqual(len(q["change_by"]), 8)
        self.assertAlmostEqual(sum(c["value"] * c["trials"] for c in q["change_by"]) / 160, q["change"]["value"])


class Labels(unittest.TestCase):
    def test_names_without_a_header(self):
        """Atlas names as Schaefer's and FreeSurfer's files have them: number, name, color. Anything else isn't taken for one."""
        from neurobridge import readers
        self.assertEqual(readers.read_labels(b"1\t7Networks_LH_Vis_1\t120\t18\t131\t0\n# note\n2 7Networks_LH_Vis_2 120 18 132 0\n"), {1: "7Networks_LH_Vis_1", 2: "7Networks_LH_Vis_2"})
        for other in (b"onset\tduration\ttrial_type\n1\t2\tx\n", b"1 2 3 4 5 6\n2 3 4 5 6 7\n", b"1\tA\t300\t0\t0\t0\n", b"", b"0.1 0.2 0.3 0.4 0.5 0.6\n"):
            self.assertIsNone(readers.read_labels(other))


class LocalServer(unittest.TestCase):
    def test_many_requests_at_once(self):
        """The page asks for dozens of files at the same moment, and every one has to arrive."""
        import threading
        import urllib.request
        from concurrent.futures import ThreadPoolExecutor
        from neurobridge.__main__ import Handler, Server
        server = Server(("127.0.0.1", 0), Handler)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        url = f"http://127.0.0.1:{server.server_port}/assets/js/wb/panels.js"
        try:
            with ThreadPoolExecutor(50) as pool:
                got = list(pool.map(lambda _: len(urllib.request.urlopen(url, timeout=10).read()), range(300)))
        finally:
            server.shutdown()
            server.server_close()
        self.assertEqual(len(set(got)), 1)

    def test_tabs_never_share_a_recording(self):
        """Two tabs, two recordings: each gets answers about its own. A tab whose recording is gone is told so."""
        import http.client
        import struct
        from threading import Thread
        from neurobridge.__main__ import MOST, Handler, Server
        server = Server(("127.0.0.1", 0), Handler)
        Thread(target=server.serve_forever, daemon=True).start()

        def ask(tab, name, args, **more):
            c = http.client.HTTPConnection("127.0.0.1", server.server_port, timeout=60)
            head = json.dumps(dict(args=args)).encode()
            c.request("POST", f"/api/{name}", struct.pack("<I", len(head)) + head, {"X-NeuroBridge": "1", **({"X-NeuroBridge-Tab": tab} if tab else {}), **more})
            r = c.getresponse()
            return r.status, r.read()
        one, two = "a" * 32, "b" * 32
        try:
            self.assertEqual(ask(one, "load_sample", dict(kind="neurons"))[0], 200)
            self.assertEqual(ask(two, "load_sample", dict(kind="scan"))[0], 200)
            self.assertEqual(ask(one, "analyze", {})[0], 200)
            self.assertIn(b"Unit 1", ask(one, "table", dict(what="neurons"))[1])
            code, said = ask(two, "neuron_sure", dict(unit=0, group=None))
            self.assertNotEqual(code, 200)                                     # the scan's tab has no neurons, whatever the other one opened
            self.assertEqual(ask(None, "load_sample", dict(kind="scan"))[0], 400)
            self.assertEqual(ask("../../etc", "load_sample", dict(kind="scan"))[0], 400)
            self.assertEqual(ask("c" * 32, "analyze", {}), (400, b"This tab's recording isn't open any more. Open it again under Data."))
            self.assertEqual(ask(one, "close", {})[0], 200)
            self.assertIn(b"isn't open any more", ask(one, "analyze", {})[1])
            for k in range(MOST):
                ask(f"{k}" * 32, "load_lab", {})
            self.assertIn(b"isn't open any more", ask(two, "analyze", {})[1])      # used longest ago, so it made room
            self.assertEqual(ask("0" * 32, "analyze", {})[0], 200)
            self.assertEqual(ask(one, "load_sample", dict(kind="neurons"), Origin="http://evil.example")[0], 403)
        finally:
            server.shutdown()
            server.server_close()


if __name__ == "__main__":
    unittest.main()
