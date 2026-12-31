"""The simulation lab: neurons, inputs and synapses, one small step of time after another.

This is the slow, readable version. The page runs wasm/lab.c, which does the same sums in the same order, so both give
exactly the same spikes. To keep that true: only + - * / and square roots on doubles, `exp` written out below, and random
numbers that depend on nothing but (seed, stream, neuron, step). Never change one version without the other.

Units: ms, mV, pA, nS, pF.
"""
import numpy as np

MODELS = ("lif", "adex", "izh", "hh")
# What each kind of neuron can be told, with its usual value. Order matters: it's how the numbers reach C
CELL = {
    "lif": dict(C=200.0, gL=10.0, EL=-70.0, VT=-50.0, Vr=-60.0, ref=2.0),
    # Brette & Gerstner (2005)
    "adex": dict(C=281.0, gL=30.0, EL=-70.6, VT=-50.4, Vr=-70.6, ref=0.0, DT=2.0, a=4.0, b=80.5, tw=144.0, top=20.0),
    # Izhikevich (2007), chapter 8. C v' = k (v - vr)(v - vt) - u + I, u' = a (b (v - vr) - u)
    "izh": dict(C=100.0, k=0.7, vr=-60.0, vt=-40.0, Vr=-50.0, ref=0.0, a=0.03, b=-2.0, d=100.0, top=35.0),
    # Hodgkin & Huxley (1952), for a cell of 20,000 square micrometres at 6.3 degrees, with today's sign of voltage
    "hh": dict(C=200.0, gNa=24000.0, gK=7200.0, gL=60.0, ENa=50.0, EK=-77.0, EL=-54.4, ref=0.0),
}
DRIVE = {
    "steady": dict(mean=300.0),
    "noisy": dict(mean=200.0, sd=100.0, tau=5.0),
    "spikes": dict(rate=1000.0, weight=1.0, tau=5.0, E=0.0),
    "steps": dict(base=0.0, top=400.0, levels=4.0, on=200.0, every=600.0),
    "rhythm": dict(mean=250.0, size=100.0, hz=8.0),
}
SYNAPSE = dict(p=0.1, weight=1.0, delay=1.5, tau=5.0, E=0.0,
               change=0.0,                                   # 0 none, 1 short-term, 2 learns from spike timing
               U=0.5, rec=200.0, fac=0.0,                    # Tsodyks & Markram: share used by a spike, recovery, build-up (ms)
               up=0.01, down=0.0105, tup=20.0, tdown=20.0, most=2.0)   # spike timing: steps as a share of `most` (nS), and their windows

_M = (1 << 64) - 1
_A, _B, _C = 0x9E3779B97F4A7C15, 0xBF58476D1CE4E5B9, 0x94D049BB133111EB


# ------------------------------------------------- the same numbers as in C
def _mix(z):
    z = (z ^ (z >> np.uint64(30))) * np.uint64(_B)
    z = (z ^ (z >> np.uint64(27))) * np.uint64(_C)
    return z ^ (z >> np.uint64(31))


def _bits(seed, stream, i, k):
    """64 random bits for (seed, stream, i, k): splitmix64's mixing, applied twice."""
    with np.errstate(over="ignore"):
        a = _mix(np.uint64(((int(seed) + 1) * _A + (int(stream) + 1) * _C) & _M) + np.asarray(i, np.uint64) * np.uint64(_B))
        return _mix(a + np.asarray(k, np.uint64) * np.uint64(_A))


def _uniform(b):
    return (b >> np.uint64(11)).astype(float) * 2.0**-53


def _normal(b):
    """Four 16-bit numbers added up: mean 0, SD 1, close to a bell curve. Added over many steps, it is one."""
    m = np.uint64(0xFFFF)
    s = (b & m) + ((b >> np.uint64(16)) & m) + ((b >> np.uint64(32)) & m) + (b >> np.uint64(48))
    return (s.astype(float) - 131070.0) * 2.6428743694513906e-05


_LN = (0.6931471803691238, 1.9082149292705877e-10, 1.4426950408889634)
_FACT = [1.0]
for _k in range(1, 14):
    _FACT.append(_FACT[-1] * _k)


def _exp(x):
    """e to the x. Written out so that Python and C round the same way."""
    x = np.minimum(np.maximum(np.asarray(x, float), -700.0), 700.0)
    k = np.floor(x * _LN[2] + 0.5)
    r = (x - k * _LN[0]) - k * _LN[1]
    y = np.full_like(r, 1.0 / _FACT[13])
    for f in _FACT[12::-1]:
        y = y * r + 1.0 / f
    return np.ldexp(y, k.astype(np.int64))


# -------------------------------------------------------------- checking a plan
def tidy(plan):
    """Fills in usual values and refuses anything that makes no sense. plan: see `simulate`."""
    seconds, dt, seed = float(plan.get("seconds", 10)), float(plan.get("dt", 0.1)), int(plan.get("seed", 1))
    if not (0 < dt <= 2 and 0 < seconds <= 600):
        raise ValueError("The time step has to be above 0 and at most 2 ms, and the length at most 600 seconds.")
    groups = []
    for g in plan["groups"]:
        if g["model"] not in CELL:
            raise ValueError(f"There is no kind of neuron called {g['model']}.")
        q = {**CELL[g["model"]], **{k: float(v) for k, v in g.get("set", {}).items() if k in CELL[g["model"]]}}
        if q["C"] <= 0:
            raise ValueError("Capacitance has to be above 0.")
        groups.append(dict(name=str(g.get("name", "Neurons")), model=g["model"], n=int(g["n"]), set=q, record=bool(g.get("record", True))))
    # stream: which random numbers a part uses. Given by the page, so adding one part never changes the luck of another
    drives = [dict(kind=d["kind"], to=int(d["to"]), name=str(d.get("name", "Input")), stream=int(d.get("stream", 1000 + i)), set={**DRIVE[d["kind"]], **{k: float(v) for k, v in d.get("set", {}).items() if k in DRIVE[d["kind"]]}}) for i, d in enumerate(plan.get("drives", []))]
    synapses = [dict(pre=int(s["pre"]), post=int(s["post"]), stream=int(s.get("stream", 2000 + i)), set={**SYNAPSE, **{k: float(v) for k, v in s.get("set", {}).items() if k in SYNAPSE}}) for i, s in enumerate(plan.get("synapses", []))]
    return dict(seconds=seconds, dt=dt, seed=seed, groups=groups, drives=drives, synapses=synapses)


def steps_of(d, seconds, seed, stream):
    """Input in steps of several strengths, in an order shuffled within each round: when each starts, and which strength."""
    q, out = d["set"], []
    m = max(1, int(q["levels"]))
    for k in range(int(seconds * 1000 / q["every"])):
        r, at = divmod(k, m)
        order = np.argsort(_bits(seed, stream, r, np.arange(m)) >> np.uint64(32), kind="stable")
        if (k + 1) * q["every"] <= seconds * 1000:
            out.append((k * q["every"] + 0.5 * (q["every"] - q["on"]), int(order[at])))
    return out


def level(d, i):
    m = max(1, int(d["set"]["levels"]))
    return d["set"]["base"] + (d["set"]["top"] - d["set"]["base"]) * (i + 1) / m


# ------------------------------------------------------------------- running it
def simulate(plan, trace=False):
    """Runs a plan.

    plan: seconds, dt (ms), seed, and three lists:
      groups    {name, model, n, set}
      drives    {kind, to, set}: `to` is a group's place in the list
      synapses  {pre, post, set}: both are places in the list
    Gives, for each group, spike times in steps and which neuron fired, in order of time. trace: also the first neuron's voltage.
    """
    P = tidy(plan)
    dt, steps, seed = P["dt"], int(P["seconds"] * 1000 / P["dt"] + 0.5), P["seed"]
    G = [_Group(g, dt, steps, trace) for g in P["groups"]]
    D = [_Drive(d, dt, steps, seed, d["stream"], G[d["to"]].n, P["seconds"]) for d in P["drives"]]
    S = [_Synapse(s, dt, seed, s["stream"], G[s["pre"]].n, G[s["post"]].n, s["pre"] == s["post"]) for s in P["synapses"]]
    for t in range(steps):
        for g in G:
            g.start()
        for d in D:
            d.add(G[d.to], t)
        for s in S:
            s.add(G[s.post], G[s.pre], t)
        for g in G:
            g.step(t)
        for s in S:
            s.learn(G[s.post])
    return dict(plan=P, groups=[dict(step=np.concatenate(g.when) if g.when else np.zeros(0, int), neuron=np.concatenate(g.who) if g.who else np.zeros(0, int), volts=g.volts) for g in G],
                weights=[s.W for s in S])


class _Group:
    def __init__(self, g, dt, steps, trace):
        self.n, self.q, self.model, self.dt = g["n"], g["set"], g["model"], dt
        q, n = self.q, self.n
        self.v = np.full(n, q["vr"] if self.model == "izh" else q["EL"] if self.model != "hh" else -65.0)
        self.w, self.wait = np.zeros(n), np.zeros(n, int)
        self.hold = int(q["ref"] / dt + 0.5)
        if self.model == "hh":
            self.m, self.h, self.k = np.full(n, 0.0529), np.full(n, 0.5961), np.full(n, 0.3177)
        self.when, self.who, self.fired = [], [], [np.zeros(0, int)]      # fired[t]: who fired at step t - 1
        self.volts = np.zeros(steps) if trace else None

    def start(self):
        self.I, self.g, self.gE = np.zeros(self.n), np.zeros(self.n), np.zeros(self.n)

    def step(self, t):
        q, dt, v, on = self.q, self.dt, self.v, self.wait == 0
        if self.model == "lif":
            g = q["gL"] + self.g
            to = (q["gL"] * q["EL"] + self.gE + self.I) / g
            new = to + (v - to) * _exp(-(dt * g / q["C"]))
            hit = on & (new >= q["VT"])
        elif self.model == "adex":
            g = q["gL"] + self.g
            up = q["gL"] * q["DT"] * _exp(np.minimum((v - q["VT"]) / q["DT"], 30.0))
            to = (q["gL"] * q["EL"] + self.gE + self.I + up - self.w) / g
            new = to + (v - to) * _exp(-(dt * g / q["C"]))
            self.w = self.w + dt * (q["a"] * (v - q["EL"]) - self.w) / q["tw"]
            hit = on & (new >= q["top"])
        elif self.model == "izh":
            new = v + dt * (q["k"] * (v - q["vr"]) * (v - q["vt"]) - self.w + self.I + self.gE - self.g * v) / q["C"]
            self.w = self.w + dt * q["a"] * (q["b"] * (v - q["vr"]) - self.w)
            hit = on & (new >= q["top"])
        else:
            m, h, k = self.m, self.h, self.k
            am, bm = 0.1 * _slope(v + 40.0, 10.0), 4.0 * _exp(-(v + 65.0) / 18.0)
            ah, bh = 0.07 * _exp(-(v + 65.0) / 20.0), 1.0 / (1.0 + _exp(-(v + 35.0) / 10.0))
            ak, bk = 0.01 * _slope(v + 55.0, 10.0), 0.125 * _exp(-(v + 65.0) / 80.0)
            m = am / (am + bm) + (m - am / (am + bm)) * _exp(-(dt * (am + bm)))
            h = ah / (ah + bh) + (h - ah / (ah + bh)) * _exp(-(dt * (ah + bh)))
            k = ak / (ak + bk) + (k - ak / (ak + bk)) * _exp(-(dt * (ak + bk)))
            self.m, self.h, self.k = m, h, k
            na, po = q["gNa"] * (m * m * m) * h, q["gK"] * ((k * k) * (k * k))
            g = q["gL"] + self.g + na + po
            to = (q["gL"] * q["EL"] + self.gE + self.I + na * q["ENa"] + po * q["EK"]) / g
            new = to + (v - to) * _exp(-(dt * g / q["C"]))
            hit = (v < 0.0) & (new >= 0.0)
        if self.model != "hh":
            new = np.where(on, new, q["Vr"])
            new = np.where(hit, q["Vr"], new)
            if self.model == "adex":
                self.w = np.where(hit, self.w + q["b"], self.w)
            elif self.model == "izh":
                self.w = np.where(hit, self.w + q["d"], self.w)
            self.wait = np.where(on, self.wait, self.wait - 1)
            self.wait = np.where(hit, self.hold, self.wait)
        self.v = new
        who = np.flatnonzero(hit)
        self.fired.append(who)
        if len(who):
            self.when.append(np.full(len(who), t))
            self.who.append(who)
        if self.volts is not None:
            self.volts[t] = 30.0 if hit[0] and self.model != "hh" else new[0]


def _slope(x, s):
    """x / (1 - exp(-x / s)), which is s at x = 0."""
    y = x / s
    near = np.abs(y) < 1e-6
    y = np.where(near, 1.0, y)
    return np.where(near, s + 0.5 * x, x / (1.0 - _exp(-y)))


class _Drive:
    def __init__(self, d, dt, steps, seed, stream, n, seconds):
        self.kind, self.to, self.q, self.dt, self.seed, self.stream, self.i = d["kind"], d["to"], d["set"], dt, seed, stream, np.arange(n)
        q = self.q
        if self.kind == "noisy":
            self.x, self.keep = np.zeros(n), float(_exp(-dt / q["tau"]))
            self.kick = float(np.sqrt(1.0 - self.keep * self.keep)) * q["sd"]
        if self.kind == "spikes":
            self.x, self.keep, self.lam = np.zeros(n), float(_exp(-dt / q["tau"])), q["rate"] * dt / 1000.0
            self.none = float(_exp(-self.lam))
        if self.kind == "steps":
            self.now = np.full(steps, q["base"])
            for start, k in steps_of(d, seconds, seed, stream):
                self.now[int(start / dt + 0.5):int((start + q["on"]) / dt + 0.5)] = level(d, k)
        if self.kind == "rhythm":                    # a turning arrow, so no sine is needed at every step
            a = 6.283185307179586 * q["hz"] * dt / 1000.0
            self.c, self.s, self.x, self.y = 1.0 - a * a / 2.0 + a * a * a * a / 24.0, a - a * a * a / 6.0 + a * a * a * a * a / 120.0, 1.0, 0.0

    def add(self, g, t):
        q = self.q
        if self.kind == "steady":
            g.I = g.I + q["mean"]
        elif self.kind == "noisy":
            self.x = self.x * self.keep + self.kick * _normal(_bits(self.seed, self.stream, self.i, t))
            g.I = g.I + (q["mean"] + self.x)
        elif self.kind == "spikes":
            u, p, many = _uniform(_bits(self.seed, self.stream, self.i, t)), self.none, np.zeros(len(self.i))
            total = p
            for k in range(1, 13):                   # how many arrive in this step: a Poisson number
                many = many + (u >= total)
                p = p * self.lam / k
                total = total + p
            self.x = self.x * self.keep + many * q["weight"]
            g.g, g.gE = g.g + self.x, g.gE + self.x * q["E"]
        elif self.kind == "steps":
            g.I = g.I + self.now[t]
        else:
            g.I = g.I + (q["mean"] + q["size"] * self.y)
            self.x, self.y = self.x * self.c - self.y * self.s, self.y * self.c + self.x * self.s


class _Synapse:
    def __init__(self, s, dt, seed, stream, npre, npost, same):
        self.pre, self.post, self.q, self.dt, q = s["pre"], s["post"], s["set"], dt, s["set"]
        i, j = np.arange(npre)[:, None], np.arange(npost)[None]
        self.has = _uniform(_bits(seed, stream, i, j)) < q["p"]
        if same:
            self.has &= i != j
        self.W = np.where(self.has, q["weight"], 0.0)
        self.g, self.keep, self.late = np.zeros(npost), float(_exp(-dt / q["tau"])), max(1, int(q["delay"] / dt + 0.5))
        self.u, self.x, self.last = np.full(npre, 0.0), np.ones(npre), np.full(npre, -1)
        self.tp, self.td = np.zeros(npre), np.zeros(npost)          # how recently each side fired
        self.kp, self.kd = float(_exp(-dt / q["tup"])), float(_exp(-dt / q["tdown"]))

    def add(self, post, pre, t):
        q = self.q
        self.g = self.g * self.keep
        self.tp, self.td = self.tp * self.kp, self.td * self.kd
        came = pre.fired[t + 1 - self.late] if t + 1 - self.late > 0 else ()       # fired[t] holds the step before t
        for i in came:
            amount = 1.0
            if q["change"] == 1.0:
                gap = (t - self.last[i]) * self.dt
                if self.last[i] >= 0:
                    self.u[i] = self.u[i] * float(_exp(-gap / q["fac"])) if q["fac"] > 0 else 0.0
                    self.x[i] = 1.0 + (self.x[i] - 1.0) * float(_exp(-gap / q["rec"]))
                self.u[i] = self.u[i] + q["U"] * (1.0 - self.u[i])
                amount = self.u[i] * self.x[i]
                self.x[i] = self.x[i] - amount
                self.last[i] = t
            to = self.has[i]
            self.g[to] = self.g[to] + self.W[i, to] * amount
            if q["change"] == 2.0:                                                 # arrived after the other side fired: weaker
                self.W[i, to] = np.maximum(0.0, self.W[i, to] - q["down"] * q["most"] * self.td[to])
                self.tp[i] = self.tp[i] + 1.0
        post.g, post.gE = post.g + self.g, post.gE + self.g * q["E"]

    def learn(self, post):
        q = self.q
        if q["change"] != 2.0:
            return
        for j in post.fired[-1]:                                                   # arrived before the other side fired: stronger
            to = self.has[:, j]
            self.W[to, j] = np.minimum(q["most"], self.W[to, j] + q["up"] * q["most"] * self.tp[to])
            self.td[j] = self.td[j] + 1.0


# --------------------------------------------------------- as a recording
KEEP = 300              # the most neurons a recorder keeps, so the views after it stay quick


def recording(plan, found=None):
    """A simulation as a neuron recording, for the same analysis as a real one.

    found: for each group, [steps, neurons], if it has been run already (the page runs wasm/lab.c). Otherwise it's run here.
    """
    P = tidy(plan)
    if found is None:
        found = [(g["step"], g["neuron"]) for g in simulate(plan)["groups"]]
    kept = [k for k, g in enumerate(P["groups"]) if g["record"]]
    total, units, notes, silent = sum(P["groups"][k]["n"] for k in kept), [], [], 0
    for k in kept:
        g, step, who = P["groups"][k], np.asarray(found[k][0], float), np.asarray(found[k][1], int)
        n = g["n"] if total <= KEEP else max(1, int(g["n"] * KEEP / total))
        for i in np.unique(np.linspace(0, g["n"] - 1, n).astype(int)):
            s = step[who == i] * P["dt"] / 1000.0
            if len(s) < 20:
                silent += 1
                continue
            units.append(dict(name=g["name"] if g["n"] == 1 else f"{g['name']} {i + 1}", spikes=s, area=g["name"], depth=None, quality="", wave=None, wave_sd=None, wave_fs=None))
    if total > KEEP:
        notes.append(f"{total} neurons were simulated. {KEEP} of them, spread evenly, were recorded.")
    if silent:
        notes.append(f"Left out {silent} neuron{'s' if silent > 1 else ''} with fewer than 20 spikes.")
    names = [u["name"] for u in units]
    if len(set(names)) < len(names):
        for i, u in enumerate(units):
            u["name"] = f"{u['name']} ({i + 1})"
    trials, d = {}, next((d for d in P["drives"] if d["kind"] == "steps"), None)
    if d:
        when = steps_of(d, P["seconds"], P["seed"], d["stream"])
        if len(when) >= 5:
            t = np.array([w for w, _ in when]) / 1000.0
            trials["input"] = dict(start_time=t, stop_time=t + d["set"]["on"] / 1000.0, strength_pA=np.array([level(d, k) for _, k in when]))
    empty = not units
    if empty:
        units = [dict(name="Nothing recorded yet", spikes=np.zeros(0), area="", depth=None, quality="", wave=None, wave_sd=None, wave_fs=None)]
    return dict(units=units, trials={} if empty else trials, notes=notes, duration=P["seconds"], step=None, twins=[], shift=0.0, empty=empty, silent=silent)
