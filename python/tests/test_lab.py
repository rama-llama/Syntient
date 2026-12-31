"""The simulation lab's slow reference against textbook results, and against the answers the fast version must also give."""
import hashlib
import json
import sys
import unittest
from pathlib import Path

import numpy as np
from scipy.integrate import solve_ivp

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "python"))
from neurobridge import Session, lab  # noqa: E402
from neurobridge.wire import pack  # noqa: E402

FILE = ROOT / "tests" / "lab-expected.json"
IN = dict(E=-80.0, tau=10.0)
# Every kind of neuron, input and synapse. tests/lab.test.mjs runs the same ones in C
PLANS = [dict(seconds=0.4, dt=dt, seed=3, groups=[dict(model=m, n=5)], drives=[dict(kind="noisy", to=0, set=dict(mean=I, sd=200)), dict(kind="spikes", to=0, set=dict(rate=2000, weight=2)), dict(kind="rhythm", to=0), dict(kind="steps", to=0)])
         for m, I, dt in (("lif", 300, 0.1), ("adex", 900, 0.1), ("izh", 200, 0.1), ("hh", 2000, 0.05))]
PLANS += [dict(seconds=0.6, dt=0.1, seed=5, groups=[dict(model="lif", n=40), dict(model="adex", n=10, set=dict(C=100, b=20)), dict(model="izh", n=10)],
               drives=[dict(kind="noisy", to=0, set=dict(mean=300, sd=150)), dict(kind="steady", to=1, set=dict(mean=900)), dict(kind="steps", to=2)],
               synapses=[dict(pre=0, post=0, set=dict(change=c, weight=0.8, fac=100 * (c == 1))), dict(pre=0, post=1, set=dict(p=0.4, weight=1.2, change=c)), dict(pre=1, post=0, set=dict(p=0.5, weight=4, **IN)), dict(pre=0, post=2, set=dict(p=0.3, change=c, delay=0.05))]) for c in (0, 1, 2)]


def answers(plan):
    r = lab.simulate(plan)
    text = ";".join(",".join(f"{a}:{b}" for a, b in zip(g["step"], g["neuron"])) for g in r["groups"])
    return dict(plan=r["plan"], spikes=[len(g["step"]) for g in r["groups"]], hash=hashlib.sha256(text.encode()).hexdigest(), weights=[float(w.sum()) for w in r["weights"]])


def count(model, current, seconds=1.0, dt=0.1, **q):
    r = lab.simulate(dict(seconds=seconds, dt=dt, groups=[dict(model=model, n=1, set=q)], drives=[dict(kind="steady", to=0, set=dict(mean=current))]), trace=True)["groups"][0]
    return r["step"] * dt, r["volts"]


class Neurons(unittest.TestCase):
    def test_leaky_neuron_matches_the_formula(self):
        for I in (220, 300, 500, 1000):
            t, _ = count("lif", I, dt=0.02)
            up = I / 10
            want = 2 + 20 * np.log((up - 10) / (up - 20))              # rest after a spike, then from reset to threshold
            self.assertAlmostEqual(np.diff(t).mean(), want, delta=0.03 + 0.001 * want)
        self.assertEqual(len(count("lif", 199)[0]), 0)                 # 200 pA only just reaches the threshold

    def test_squid_axon(self):
        t, v = count("hh", 0, dt=0.05, seconds=0.3)
        self.assertEqual(len(t), 0)
        self.assertAlmostEqual(v[-1], -65, delta=0.3)                  # it rests at -65
        t, v = count("hh", 2000, dt=0.05, seconds=0.5)                 # 10 microamps for each square centimetre: about 68 a second
        self.assertAlmostEqual(1000 / np.diff(t[3:]).mean(), 68, delta=2)
        self.assertTrue(35 < v.max() < 50 and -78 < v.min() < -70)

    def test_adapting_neurons_match_scipy(self):
        """The published equations, solved separately by SciPy with tiny steps: the same spikes, a little further apart each time."""
        adex = lambda t, y: [(-30 * (y[0] + 70.6) + 60 * np.exp((y[0] + 50.4) / 2) - y[1] + 900) / 281, (4 * (y[0] + 70.6) - y[1]) / 144]
        izh = lambda t, y: [(0.7 * (y[0] + 60) * (y[0] + 40) - y[1] + 200) / 100, 0.03 * (-2 * (y[0] + 60) - y[1])]
        for model, f, start, top, reset, kick, I in (("adex", adex, -70.6, 20, -70.6, 80.5, 900), ("izh", izh, -60, 35, -50, 100, 200)):
            hit = lambda t, y: y[0] - top
            hit.terminal, hit.direction = True, 1
            t, y, want = 0.0, [start, 0.0], []
            while len(want) < 8:
                r = solve_ivp(f, (t, t + 1000), y, events=hit, rtol=1e-8, atol=1e-8, max_step=1.0)
                t, y = r.t[-1], [reset, r.y[1, -1] + kick]
                want.append(t)
            got = count(model, I, dt=0.01, seconds=0.5)[0][:8]
            np.testing.assert_allclose(got, want, rtol=0.01, atol=0.1)
            self.assertGreater(got[-1] - got[-2], 1.2 * (got[1] - got[0]))
            np.testing.assert_allclose(np.diff(count(model, I, seconds=0.5)[0][:8]), np.diff(want), rtol=0.05)         # and close at the usual step

    def test_regular_cortical_neuron(self):
        """Izhikevich (2007), figure 8.12: about 100 pA is a little above where it starts, and 50 pA is below."""
        self.assertEqual(len(count("izh", 50)[0]), 0)
        self.assertGreater(len(count("izh", 100)[0]), 2)


class Inputs(unittest.TestCase):
    def volts(self, drive, n=1, seconds=3.0):
        """The voltage of a neuron that can't fire."""
        return lab.simulate(dict(seconds=seconds, groups=[dict(model="lif", n=n, set=dict(VT=50, C=20))], drives=[drive]), trace=True)["groups"][0]["volts"]

    def test_noise_has_the_size_it_says(self):
        d = lab._Drive(lab.tidy(dict(groups=[], drives=[dict(kind="noisy", to=0, set=dict(sd=80, tau=3))]))["drives"][0], 0.1, 0, 1, 7, 400, 1)
        g = lab._Group(dict(n=400, set=lab.CELL["lif"], model="lif"), 0.1, 0, False)
        out = []
        for t in range(3000):
            g.start()
            d.add(g, t)
            out.append(g.I - 200)
        x = np.array(out[300:])
        self.assertAlmostEqual(x.std(), 80, delta=2)
        self.assertAlmostEqual((x[30:] * x[:-30]).mean() / x.var(), np.exp(-1), delta=0.03)

    def test_random_spikes_add_up_to_the_right_amount(self):
        v = self.volts(dict(kind="spikes", to=0, set=dict(rate=4000, weight=0.5, tau=5)))
        g = 4000 * 0.5 * 5 / 1000                                      # average conductance: rate x size x time
        self.assertAlmostEqual(v[3000:].mean(), 10 * -70 / (10 + g), delta=1.5)

    def test_rhythm_and_steps(self):
        v = self.volts(dict(kind="rhythm", to=0, set=dict(mean=0, size=100, hz=10)), seconds=2)
        f = np.abs(np.fft.rfft(v - v.mean()))
        self.assertAlmostEqual(np.fft.rfftfreq(len(v), 1e-4)[f.argmax()], 10, delta=0.5)
        s = lab.tidy(dict(groups=[], drives=[dict(kind="steps", to=0)]))["drives"][0]
        when = lab.steps_of(s, 24, 1, 5)
        self.assertEqual(len(when), 40)
        self.assertTrue(all(sorted(k for _, k in when[i:i + 4]) == [0, 1, 2, 3] for i in range(0, 40, 4)))       # every strength once in each round
        self.assertEqual([lab.level(s, k) for k in range(4)], [100, 200, 300, 400])


class Synapses(unittest.TestCase):
    def pair(self, gaps, q, seconds=1.0):
        """One neuron made to fire at set times, onto one that can't fire. Gives how much each spike lets in."""
        s = lab._Synapse(lab.tidy(dict(groups=[], synapses=[dict(pre=0, post=1, set=dict(p=1, delay=0.1, tau=1, **q))]))["synapses"][0], 0.1, 1, 9, 1, 1, False)
        pre = lab._Group(dict(n=1, set=lab.CELL["lif"], model="lif"), 0.1, 0, False)
        post = lab._Group(dict(n=1, set=lab.CELL["lif"], model="lif"), 0.1, 0, False)
        out, at = [], set(np.cumsum(np.round(np.array(gaps) * 10).astype(int)))
        for t in range(int(seconds * 1e4)):
            post.start()
            before = s.g.copy() * s.keep
            s.add(post, pre, t)
            if (s.g - before)[0] > 1e-12:
                out.append((s.g - before)[0])
            pre.fired.append(np.array([0]) if t in at else np.zeros(0, int))
        return np.array(out)

    def test_tiring_settles_where_it_should(self):
        got = self.pair([50] * 15, dict(change=1, U=0.5, rec=200, fac=0, weight=1))
        e = np.exp(-50 / 200)
        self.assertAlmostEqual(got[0], 0.5, places=9)
        self.assertAlmostEqual(got[-1], 0.5 * (1 - e) / (1 - 0.5 * e), places=5)              # Tsodyks & Markram's steady state

    def test_building_up(self):
        got = self.pair([20] * 6, dict(change=1, U=0.1, rec=20, fac=500, weight=1))
        self.assertTrue((np.diff(got[:4]) > 0).all())

    def test_spike_timing(self):
        """Arriving 10 ms before the other side fires makes it stronger by up x exp(-10/20), and 10 ms after makes it weaker."""
        for lead, want in ((10, 0.01 * np.exp(-0.5)), (-10, -0.0105 * np.exp(-0.5))):
            s = lab._Synapse(lab.tidy(dict(groups=[], synapses=[dict(pre=0, post=1, set=dict(p=1, delay=0.1, change=2, weight=1, most=2))]))["synapses"][0], 0.1, 1, 9, 1, 1, False)
            pre, post = (lab._Group(dict(n=1, set=lab.CELL["lif"], model="lif"), 0.1, 0, False) for _ in range(2))
            for t in range(4000):
                post.start()
                s.add(post, pre, t)
                pre.fired.append(np.array([0]) if t == 1999 else np.zeros(0, int))
                post.fired.append(np.array([0]) if t == 2000 + lead * 10 else np.zeros(0, int))
                s.learn(post)
            self.assertAlmostEqual((s.W[0, 0] - 1) / 2, want, delta=abs(want) * 0.01)

    def test_connections(self):
        s = lab._Synapse(lab.tidy(dict(groups=[], synapses=[dict(pre=0, post=0, set=dict(p=0.1))]))["synapses"][0], 0.1, 1, 9, 300, 300, True)
        self.assertAlmostEqual(s.has.mean(), 0.1, delta=0.005)
        self.assertFalse(np.diag(s.has).any())


class Whole(unittest.TestCase):
    def test_same_answers_as_c(self):
        """tests/lab.test.mjs checks the C version against the same file."""
        for want, plan in zip(json.loads(FILE.read_text()), PLANS):
            got = answers(plan)
            self.assertEqual(got["hash"], want["hash"])
            self.assertEqual(got["weights"], want["weights"])

    def test_luck_stays_put(self):
        """Adding a part doesn't change what another one gets."""
        one = dict(seconds=0.5, groups=[dict(model="lif", n=5)], drives=[dict(kind="noisy", to=0, stream=11, set=dict(mean=300))])
        two = dict(one, groups=[*one["groups"], dict(model="lif", n=3)], drives=[dict(kind="noisy", to=1, stream=12), *one["drives"]])
        np.testing.assert_array_equal(lab.simulate(one)["groups"][0]["step"], lab.simulate(two)["groups"][0]["step"])

    def test_as_a_recording(self):
        s = Session()
        i = s.load_lab()
        self.assertTrue(i["simulated"] and i["lab"]["empty"])
        pack(s.analyze())
        plan = dict(seconds=6, dt=0.2, groups=[dict(name="A", model="izh", n=3), dict(name="Quiet", model="lif", n=1), dict(name="Left out", model="izh", n=2, record=False)],
                    drives=[dict(kind="steps", to=0, set=dict(top=600, levels=2, every=400)), dict(kind="steady", to=2, set=dict(mean=300))])
        i = s.load_lab(plan)
        self.assertEqual(i["neu"]["names"], ["A 1", "A 2", "A 3"])
        self.assertEqual((i["lab"]["silent"], i["neu"]["duration"]), (1, 6.0))
        r = s.analyze()["neu"]
        self.assertEqual(r["trials"]["labels"], ["300", "600"])
        # Spikes that were worked out elsewhere give the same recording
        found = [[g["step"].tolist(), g["neuron"].tolist()] for g in lab.simulate(plan)["groups"]]
        np.testing.assert_array_equal(s.load_lab(plan, found)["neu"]["ticks"], i["neu"]["ticks"])

    def test_nonsense_is_refused(self):
        for bad in (dict(dt=0), dict(dt=5), dict(seconds=0), dict(groups=[dict(model="cat", n=1)]), dict(groups=[dict(model="lif", n=1, set=dict(C=0))])):
            with self.assertRaises(ValueError):
                lab.tidy({"groups": [], **bad})


if __name__ == "__main__":
    if sys.argv[1:] == ["--write"]:
        FILE.write_text(json.dumps([answers(p) for p in PLANS], indent=1) + "\n")
    else:
        unittest.main()
