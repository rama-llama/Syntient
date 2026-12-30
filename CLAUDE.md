# NeuroBridge: notes for Claude Code

NeuroBridge is a free, open neuroscience site with two parts: a **Workbench** for exploring neuron, fMRI and EEG recordings, and **Learn**, lessons for students who are new to Python and math. The research tool is the focus for now. README.md has the full methods, file formats and limits, so read it before changing an analysis.

**Keep this file current.** After finishing a feature, or when a rule below changes, update "Where things stand" and "What's next" in the same commit. Keep it under 150 lines. This repo is public: no personal details, email addresses, keys or passwords.

## How to work here

- **Everything shows on the test site.** Commit finished, tested work to `main` and push. GitHub Pages publishes it at https://rama-llama.github.io/neurobridge/ in a minute or two. Check the live page afterwards.
- **Except accounts.** Sign-in work stays on the `accounts` branch and never goes on GitHub Pages, which isn't meant for handling passwords.
- **Firebase Hosting is for the final version only.** Don't publish there, or publish database rules, without a clear yes.
- **Ask before installing or downloading software**, and say what it is for.
- **Use data legally.** Check a dataset's license before using it, and credit it.
- **Secret keys** are pasted by the owner straight into Firebase. Never ask for them in chat or put them in files.
- **One repo.** No separate one for the final version.
- When a feature is done, say what it is, how to try it, and what is still unproven. Use plain, short language.
- Pick whichever language does the job best, and briefly say why.

## What makes it different

1. **Blank canvas.** The Workbench starts empty. People add only the views they want, and only the settings those views need appear. Never add a view by default.
2. **Plain questions.** Every view has a question it answers (`ask`), a **?** that explains how to read it (`help`), says why if it can't be shown (`lack`), and says how sure it is (`VERDICT` in `sure.js`).
3. **Honest numbers.** Show uncertainty, correct for multiple tests, and say what a result can't prove. Simulated data is always labelled as simulated.
4. **Private and free to run.** Files stay on the person's computer. No server does any analysis.
5. **Repeatable.** Exports include a Python script that repeats the work.

## How the code fits together

Static site, no build step, ES modules.

| Part | Where | Why this language |
|---|---|---|
| Analysis and file reading | `python/neurobridge/` | Python (NumPy, h5py): scientists can check and reuse it |
| Same engine in the browser | `assets/js/wb/engine-worker.js` | Pyodide in a worker, so the page stays smooth |
| Spike pairs, model neuron | `wasm/*.c` → `assets/js/wb/*.wasm` | C compiled to WebAssembly, for speed |
| Spikes, 3D brain | `spikes-gl.js`, `brain3d.js` | WebGL2 (GLSL), for many points at once |
| Canvas, views, page | `assets/js/wb/app.js` and others | JavaScript |

- `app.js`: the `VIEWS` list (every view), `KINDS`, `STARTS` (starter sets), side controls and exports.
- `neurons.js`, `panels.js` (fMRI and EEG), `model-views.js`: how views draw. Each has `draw(g, w, h)` and may have `hover`, `click`, `drag`.
- `model.js`: fitting, running and scoring the model neuron. `python/neurobridge/model.py` is the slow reference it's checked against.
- `sure.js`: the "How sure?" line under every view. It only puts words to numbers. The statistics are in `python/neurobridge/sure.py`, fetched when a view on the canvas needs them (`FROM`, `CALL`). Levels: `yes` clear, `no` not clear, `none` tested and nothing found, `raw` as recorded, `rough` no honest number, `wait`.
- `assets/css/theme.css`: every color, font and corner, for dark and light. Styles, canvas and WebGL drawings and saved pictures all read it (`color.js`, `refreshInk` in `panels.js`), and a test fails if a color is set anywhere else. `theme.js` picks the theme and fires `themechange`, which repaints without recalculating.
- `site.css` is shared by all pages, `workbench.css` is the Workbench's. Lesson 1's opening is `lif-parts.js`.
- `canvas.js`, `layout.js`: adding, moving, resizing and remembering cards. `sketches.js`: small drawings for the "Add a view" list.

**Adding a view:** write its drawing code, add an entry to `VIEWS` with `ask`, `help` and `uses`, add a sketch, add its answer to `VERDICT` in `sure.js` (a test fails without one), then test it and list it in the README.

**Easy to get wrong**

- Module, style and picture addresses end in `?v=7`. The number must be the same everywhere, or the browser loads a module twice and state splits. When anything in `assets/` changes, raise it in every `.html` and `.js` file at once so visitors don't get a mix of old and new.
- A new Python file must be added to `FILES` in `engine-worker.js`. A new engine call must be added to `CALLS` in `python/neurobridge/__main__.py`.
- After editing `wasm/*.c`, run `sh wasm/build.sh` (needs clang and wasm-ld) and commit the `.wasm` files.
- Colors have meanings: orange neurons, pink second neuron, yellow trials, responses and input, blue fMRI, violet EEG, pale or dark grey model. Tests check that words are readable and that these look different to colorblind people. In light mode, draw trials with `--trial-line` and write with `--trial`. Check light and dark mode, and phone width.
- One filled button per screen. Titles 38px, buttons 42px, corners 3px, dots every 20px.
- "Nothing found" must never read as proof of nothing. Say what could be missed.
- Numbers quoted in the "How sure?" text (false alarm rates, links found in the sample) were measured. If you change a method in `sure.py`, measure again and update the text and README.
- Never count fMRI samples as images or as waves kept by the filter. Use `connect.independent`, which gives a number for each pair (`neff`). Test anything new on slow (1/f) noise as well as even noise: even noise hid an 89% false alarm rate.
- Spike times are whole ticks of 0.00001 s in JavaScript, and seconds in Python.

## Run and test

```bash
cd python && python3 -m neurobridge      # opens the site, with Python running on this computer
```

From the repo folder:

```bash
python3 python/tests/test_engine.py      # numpy, scipy, scikit-learn, networkx
python3 python/tests/test_neurons.py     # numpy, scipy, h5py
python3 python/tests/test_sure.py        # numpy, scipy
node --test tests/*.test.mjs             # Node only
python3 tests/e2e/workbench_e2e.py       # playwright, Google Chrome, h5py
```

Run all five before pushing Workbench changes. Test new statistics on simulated data where the answer is known, including how often they raise a false alarm.

## Where things stand

*Updated 2026-12-30.*

**Live on `main`**
- fMRI and EEG views, linked in time and space
- Neuron recordings: 13 views, opening `.nwb` and `.csv`, on the blank canvas
- Model neuron next to a recorded one: 4 views, including the scorecard
- "How sure are we?": an answer under all 28 views, drawn intervals, and an export
- Lesson 1, the integrate-and-fire neuron. Progress is saved in the browser only.
- Patchbay step 1: the new look on every page, with dark, light and match-my-computer

**On the `accounts` branch, not merged**
- Optional sign-in, saved progress, account and privacy pages, database rules (design: `docs/accounts-design.md` on that branch)
- Tested only against a stand-in for Firebase. Real sign-in and the rules have not been tested, and the rules are not published.
- GitHub and Microsoft sign-in are off until their keys are in Firebase. ORCID is wanted too, but needs Firebase's Identity Platform upgrade, so ask first (cost).
- The privacy page still needs a contact address.
- It is well behind `main`, which has a new look since. Expect conflicts in every page, the styles and `README.md`.

**Not proven yet**
- No real recording has been analyzed, only simulated data and a tiny test `.nwb` file.
- "Possible connections" often misses weak "fewer spikes" links.
- "How sure?" was checked on simulated data only. Drift gives 6 to 8% false alarms for neurons with quick ups and downs. The rhythm check finds 7 of 11 planted rhythms.
- fMRI links were checked on made-up noise, even and slow, not on a real scan. Head movement and other sudden artifacts weren't simulated. Average-connection intervals hold the truth about 93% of the time, not 95%.
- The scorecard marks about 2.6% of checks as misses even when the model is right.

## What's next

Build these before testing on real data, in this order:

1. ~~Neuron recordings~~ done
2. ~~Model neuron next to the data~~ done
3. ~~"How sure are we?"~~ done
4. **Patchbay**, a redesign where views are modules joined by cables. One step at a time, each waiting for the owner's OK:
   - ~~1 Look and themes~~ done
   - **2a Free canvas** ← next: an id per card so a view can be opened twice, move, zoom, group, undo. Old saved layouts must still open
   - 2b Cables: drawn only where data really flows, and reconnecting changes the analysis
   - 3a Appearance settings and theme editor, 3b Analysis settings (measure "How sure?" again for each)
   - 4 Build your own modules and charts. Plan it with the owner before coding
   - Show the owner designs for zoom controls, settings panels, the command bar and the phone layout before building them
5. Compare two conditions. Reuse `sure.py` for the interval on the difference
6. "Explain this view"
7. Machine learning on any view's data

After that: a real public dataset (license first), then finishing accounts and the final version on Firebase. Still undecided: the product's new name, the support address, and a license for the code.
