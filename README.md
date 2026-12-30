# NeuroBridge

One place to explore brain data, and to learn how it works. Everything runs on your own computer.

**Live site:** https://rama-llama.github.io/neurobridge/

- **Workbench** (`workbench/`): fMRI and EEG together, with linked 3D and 2D views.
- **Learn** (`learn/`): lessons that teach Python, math and machine learning through working models of neurons.

## Workbench

| View | Shows |
|---|---|
| Brain | 3D surface or network, colored by connection, signal, EEG link, network or hub score |
| Connections | Region-by-region correlation for the whole scan or a 60-second window |
| Strongest links | Closest and most opposed regions, with 95% intervals |
| Region signal | fMRI signal, and what the EEG rhythm predicts for it |
| Spectrogram, spectrum, scalp map, recording | The EEG in frequency, space and time |
| Network ring, every region over time, scan slices | The whole network, the whole scan, the original images |

**Files it opens:** `.nii`, `.nii.gz` (cleaned 4D scan, region atlas), `.tsv` atlas labels, `.json` sidecar, `.edf`, `.bdf`, and `.csv` or `.tsv` tables.

**Checks while opening:** scan timing in the header against the JSON file, atlas and scan in different spaces, regions lost or without names, left-right orientation, flat channels.

**Methods**

- fMRI: linear detrend, cosine-basis band-pass, optional whole-brain average removal, Pearson or Ledoit-Wolf partial correlation.
- Intervals: Fisher z, counting only the frequencies the filter kept. Approximate.
- Networks: strongest positive links, then degree, clustering, betweenness and Louvain communities.
- EEG: average reference, zero-phase FIR filter, Welch spectra, 2-second Hann windows for power over time.
- EEG and fMRI: log band power, convolved with the standard blood response, correlated with each region. p values are adjusted for false discovery rate across every rhythm, electrode and region.

**Limits**

- The scan should already be cleaned and aligned (for example with fMRIPrep). EEG recorded inside a scanner needs its scanner artifacts removed first.
- The nearest electrode isn't the source of a region's activity. There is no source localization yet.
- The brain surface is a drawing. Region positions are real, the folds aren't.
- The sample is simulated. This is a research tool and isn't for diagnosis.

### Run it on your computer

Needs Python 3 and NumPy. Same page, but faster and able to open larger files:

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
python/neurobridge/    analysis engine (NumPy only)
python/tests/          checks against SciPy, scikit-learn, NetworkX and known answers
assets/js/wb/          views: brain3d.js (WebGL2), panels.js (canvas), app.js, engine.js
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

Six challenges check the student's work. Progress is saved in the browser, and in an account if the student makes one.

## Accounts

Optional sign-in, so progress follows a student between computers. The design and the reasons are in [`docs/accounts-design.md`](docs/accounts-design.md).

```
assets/js/account/config.js        Firebase settings, which sign-ins are on, where accounts are offered
assets/js/account/merge.js         combines two copies of someone's work
assets/js/account/session.js       keeps the browser and the account the same
assets/js/account/backend.js       the only file that talks to Firebase
assets/js/account/header.js        Sign in link and save messages on every page
assets/js/account/move.js          carries progress from the old web address to the new one
sign-in/  account/  privacy/       the pages
firestore.rules  firebase.json     who can read what, and how the site is hosted
```

Accounts only appear on the Firebase addresses. On GitHub Pages and on your own computer the site works as it did before.

### Before launch

- [ ] Test `firestore.rules` with Firebase's own tools, then publish them (the database refuses everything until then)
- [ ] Publish a preview copy and try real Google and email sign-in on it
- [ ] Add a contact address to `privacy/index.html` and have the page checked
- [ ] Add GitHub's and Microsoft's keys in the Firebase console, then set each to `on: true` in `config.js`
- [ ] Replace the support email in Firebase
- [ ] Publish the site, check it, then set `NEW_SITE_LIVE = true` so the GitHub Pages copy forwards there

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
```

The lesson simulator (`assets/js/lif.js`) is checked against an independent NumPy implementation and against closed-form results.

```bash
python3 reference/lif_reference.py   # regenerates reference/expected.json
node --test tests/*.test.mjs         # simulator and account logic
python3 tests/e2e/accounts_e2e.py    # accounts in a real browser, with a pretend Firebase (needs playwright and Chrome)
```

## Code layout

```
assets/js/lif.js          LIF model: input currents, Euler + exact integrators, rheobase, analytic rate, f–I, stats
assets/js/plot.js         small canvas plotter (hover tooltips, keyboard arrows, light/dark)
assets/js/progress.js     this browser's copy of progress and lab code
assets/js/account/        accounts: see below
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
- ORCID sign-in, for researchers
- Leaderboards, once a server can check scores
- Python foundations track for students who've never coded
- Workbench: neuron recordings (NWB), simulations next to real data, machine learning on any view's data
