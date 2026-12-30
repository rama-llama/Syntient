# NeuroBridge

One place to explore brain data, and to learn how it works. Everything runs on your own computer.

**Live site:** https://rama-llama.github.io/neurobridge/

- **Workbench** (`workbench/`): single neurons, fMRI and EEG on a blank canvas. People add only the views they want, and the views stay linked.
- **Learn** (`learn/`): lessons that teach Python, math and machine learning through working models of neurons.

## Workbench

The canvas starts empty. **Add a view** lists what the open data can show, each as a plain question. Views can be dragged, resized and removed, only the settings they need appear, and the layout is remembered in the browser. The **?** on each view says how to read it.

| Neurons | fMRI | EEG |
|---|---|---|
| Spike raster, neuron list, firing rate, population activity | 3D brain, connection matrix, strongest links | Spectrogram, spectrum |
| Response to trials, tuning curve, population path | Region signal, every region over time | Scalp map, recording |
| Two neurons, possible connections | Network ring, scan slices | |
| Time between spikes, rhythm, spike shape, cell types | | |

**Files it opens**

- Neurons: `.nwb` with sorted units. Or a `.csv` of spikes (`unit`, `time` in seconds, optional `area`), with an optional `.csv` of trials (`start`, `stop`, and any columns that describe them).
- fMRI and EEG: `.nii`, `.nii.gz` (cleaned 4D scan, region atlas), `.tsv` atlas labels, `.json` sidecar, `.edf`, `.bdf`, and `.csv` or `.tsv` tables.

**Checks while opening:** scan timing in the header against the JSON file, atlas and scan in different spaces, regions lost or without names, left-right orientation, flat channels.

**Methods**

- Neuron responses: averages with 95% intervals from resampling trials (400 times).
- Tuning: one-way ANOVA F, with p values from shuffling condition labels 500 times, adjusted for testing every neuron. Selectivity is 1 minus circular variance for directions, or (max − min) / (max + min), shown beside what shuffled labels give.
- Two neurons: correlogram against 1,000 surrogates that move each spike inside its own 10 ms window. The band holds 95% of surrogates at every delay at once.
- Possible connections: counts 1 to 4 ms after a spike against a smoothed baseline (Stark & Abeles, 2009). A link must also be stronger after than before. p values are adjusted across every pair.
- Population path: PCA of trial averages, checked by fitting half the trials and testing on the other half.

- fMRI: linear detrend, cosine-basis band-pass, optional whole-brain average removal, Pearson or Ledoit-Wolf partial correlation.
- Intervals: Fisher z, counting only the frequencies the filter kept. Approximate.
- Networks: strongest positive links, then degree, clustering, betweenness and Louvain communities.
- EEG: average reference, zero-phase FIR filter, Welch spectra, 2-second Hann windows for power over time.
- EEG and fMRI: log band power, convolved with the standard blood response, correlated with each region. p values are adjusted for false discovery rate across every rhythm, electrode and region.

**Limits**

- Spikes must already be sorted into neurons (for example with Kilosort).
- A possible connection is a pattern in timing, not proof of a synapse. Weak suppression is often missed.

- The scan should already be cleaned and aligned (for example with fMRIPrep). EEG recorded inside a scanner needs its scanner artifacts removed first.
- The nearest electrode isn't the source of a region's activity. There is no source localization yet.
- The brain surface is a drawing. Region positions are real, the folds aren't.
- The sample is simulated. This is a research tool and isn't for diagnosis.

### Run it on your computer

Needs Python 3 and NumPy (and h5py for `.nwb` files). Same page, but faster and able to open larger files:

```bash
cd python
python3 -m neurobridge
```

It listens on your computer only. The engine also works on its own:

```python
from neurobridge import Session
s = Session()
s.open([("bold.nii.gz", open("bold.nii.gz", "rb").read())])
result = s.analyze(lo=0.01, hi=0.1)
```

### How it's built

```
python/neurobridge/    analysis engine (NumPy, plus h5py for .nwb)
python/tests/          checks against SciPy, scikit-learn, NetworkX and known answers
assets/js/wb/          canvas.js and layout.js (the blank canvas), neurons.js and panels.js (views),
                       spikes-gl.js and brain3d.js (WebGL2), app.js, engine.js
wasm/pairs.c           spike timing between pairs of neurons, compiled to assets/js/wb/pairs.wasm
workbench/             the page
```

The website runs the same Python files in a background worker through [Pyodide](https://pyodide.org).

## Learn

### What's here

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

```bash
python3 python/tests/test_engine.py    # needs numpy, scipy, scikit-learn, networkx
python3 python/tests/test_neurons.py   # needs h5py and scipy too
node --test tests/*.test.mjs           # canvas layout and pair statistics
python3 tests/e2e/workbench_e2e.py     # clicks through the workbench (needs playwright and Chrome)
```

The lesson simulator (`assets/js/lif.js`) is checked against an independent NumPy implementation and against closed-form results.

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
- Workbench: simulations next to real data, comparing two conditions, machine learning on any view's data
