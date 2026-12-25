# NeuroBridge

Learn computational neuroscience by building neurons in code. NeuroBridge teaches Python, math and machine learning through working models of neurons, all running in the browser with nothing to install.

**Live site:** https://rama-llama.github.io/neurobridge/

This is **Learn mode**, the first half of NeuroBridge. **Research mode** (reproducible workflows on your own data, with the same models and checks) is in planning.

## What's here

| Page | What it does |
|---|---|
| `index.html` | Home page with a live integrate-and-fire neuron you can drive with a slider |
| `learn/lif/` | Lesson 1: the leaky integrate-and-fire neuron |

Lesson 1 covers:

1. The model equation and what each term means
2. **Neuron lab**: an interactive simulator (constant, step and sine input; membrane settings; seeded voltage noise; spike statistics)
3. Threshold and rheobase
4. The f–I curve: closed-form formula against the simulator
5. Noise-driven firing and reproducibility with random seeds
6. The forward Euler method, with an explorer showing error and instability
7. **Python lab**: students write their own simulator in real Python + NumPy (via [Pyodide](https://pyodide.org)), graded against the reference simulator
8. Export of the current lab neuron as a NumPy script and a [Brian2](https://brian2.readthedocs.io) script
9. What LIF leaves out, leading into Hodgkin–Huxley

Six challenges check the student's work. Progress is saved in the browser (localStorage) only. There are no accounts yet.

## Run it locally

No build step. Any static file server works:

```bash
python3 -m http.server 8000
# open http://localhost:8000
```

(Opening `index.html` directly as a file won't work, because browsers block JavaScript modules on `file://`.)

## Tests

The simulator core (`assets/js/lif.js`) is checked against an independent NumPy implementation and against closed-form results.

```bash
python3 reference/lif_reference.py   # regenerates reference/expected.json
node --test tests/*.test.mjs         # 14 tests
```

## Code layout

```
assets/js/lif.js          LIF model: input currents, Euler + exact integrators, rheobase, analytic rate, f–I, stats
assets/js/plot.js         small canvas plotter (hover tooltips, keyboard arrows, light/dark)
assets/js/progress.js     challenge progress in localStorage
assets/js/hero.js         home page live neuron
assets/js/lif-lesson.js   lesson 1 page logic (lab, f–I, Euler explorer, challenges, export)
assets/js/pylab.js        in-browser Python lab and its grader
assets/css/site.css       all styles
reference/                NumPy reference implementation + expected outputs
tests/                    Node tests
```

Units everywhere: ms, mV, MΩ, nA (MΩ × nA = mV).

## Validation checklist

Things to verify by hand before showing this to other students:

- [ ] Physics: defaults (E_L −65 mV, V_th −50 mV, R 10 MΩ, τ 10 ms, t_ref 2 ms) give rheobase 1.5 nA and 63.0 Hz at 2 nA
- [ ] Every equation on the lesson page matches the code
- [ ] Challenge answers: rheobase 1.5 nA; speed limit 200 Hz at t_ref 5 ms; Euler unstable at Δt = 2τ = 20 ms; 40 Hz reachable at about 1.67 nA with defaults
- [ ] The Brian2 export runs (`pip install brian2 matplotlib`) for constant, step, sine and noisy inputs, and the constant, no-noise spike count matches the lab's within a spike
- [ ] The NumPy export runs and matches the lab for no-noise input
- [ ] Python lab: starter code fails the tests with helpful messages; the solution passes; a wrong Euler step or wrong reset gets a specific message
- [ ] Works on a Chromebook, on a phone, and in dark mode
- [ ] Keyboard only: every slider, button and chart (arrow keys show values) can be reached with Tab

## Roadmap

- Lesson 2: Hodgkin–Huxley
- Accounts, saved progress across devices, leaderboards
- Python foundations track for students who've never coded
- Research mode (after reviewing existing tools such as brainlife.io, EBRAINS, Galaxy and Neuromatch Academy)
