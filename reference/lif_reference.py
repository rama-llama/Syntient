"""Independent NumPy reference for the NeuroBridge LIF lesson.

Run:  python3 reference/lif_reference.py
It writes reference/expected.json, which tests/lif.test.mjs compares
against the JavaScript simulator in assets/js/lif.js.

Units: ms, mV, MΩ, nA  (MΩ × nA = mV)
"""
import json
import math
from pathlib import Path

import numpy as np

DEFAULTS = dict(EL=-65.0, Vth=-50.0, Vreset=-65.0, tau=10.0, R=10.0, tref=2.0, dt=0.1, T=500.0)


def make_input(kind, T, dt, I0=2.0, amp=1.0, freq=10.0, t_on=100.0, t_off=400.0):
    n = int(round(T / dt)) + 1
    t = np.arange(n) * dt
    if kind == "step":
        return np.where((t >= t_on) & (t < t_off), I0, 0.0)
    if kind == "sine":
        return I0 + amp * np.sin(2 * np.pi * freq * t / 1000.0)
    return np.full(n, I0)


def simulate(I, EL, Vth, Vreset, tau, R, tref, dt, method="euler", **_):
    n = len(I)
    V = np.empty(n)
    V[0] = EL
    spikes = []
    ref_steps = int(round(tref / dt))
    ref_left = 0
    for k in range(n - 1):
        if ref_left > 0:
            V[k + 1] = Vreset
            ref_left -= 1
            continue
        v_inf = EL + R * I[k]
        if method == "exact":
            v = v_inf + (V[k] - v_inf) * math.exp(-dt / tau)
        else:
            v = V[k] + dt / tau * (-(V[k] - EL) + R * I[k])
        if v >= Vth:
            spikes.append((k + 1) * dt)
            v = Vreset
            ref_left = ref_steps
        V[k + 1] = v
    return V, spikes


def analytic_rate(I, EL, Vth, Vreset, tau, R, tref, **_):
    v_inf = EL + R * I
    if v_inf <= Vth:
        return 0.0
    return 1000.0 / (tref + tau * math.log((v_inf - Vreset) / (v_inf - Vth)))


CASES = [
    dict(name="defaults_constant_2nA", kind="constant", I0=2.0, method="euler"),
    dict(name="defaults_constant_2nA_exact", kind="constant", I0=2.0, method="exact"),
    dict(name="step_3nA", kind="step", I0=3.0, method="euler"),
    dict(name="sine_1.4nA", kind="sine", I0=1.4, amp=0.8, freq=8.0, method="euler"),
    dict(name="subthreshold_1.2nA", kind="constant", I0=1.2, method="euler"),
    dict(name="fast_tau5_tref4", kind="constant", I0=4.0, method="euler", tau=5.0, tref=4.0, Vreset=-70.0),
]


def main():
    out = {"cases": [], "analytic": []}
    for case in CASES:
        p = {**DEFAULTS, **{k: v for k, v in case.items() if k in DEFAULTS}}
        I = make_input(case["kind"], p["T"], p["dt"], I0=case["I0"], amp=case.get("amp", 1.0), freq=case.get("freq", 10.0))
        V, spikes = simulate(I, method=case["method"], **p)
        out["cases"].append({**case, "params": p, "spikes": spikes, "V_end": float(V[-1]), "V_max": float(V.max())})
    for I0 in [0.5, 1.5, 1.6, 2.0, 3.0, 5.0]:
        out["analytic"].append({"I": I0, "rate": analytic_rate(I0, **DEFAULTS)})
    path = Path(__file__).with_name("expected.json")
    path.write_text(json.dumps(out, indent=1))
    for c in out["cases"]:
        print(f'{c["name"]:32s} spikes={len(c["spikes"]):3d}  first={c["spikes"][:3]}')
    for a in out["analytic"]:
        print(f'analytic rate at {a["I"]} nA: {a["rate"]:.3f} Hz')


if __name__ == "__main__":
    main()
