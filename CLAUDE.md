# NeuroBridge: notes for Claude Code

NeuroBridge is a free, open neuroscience site with two parts: a **Workbench** for exploring neuron, fMRI and EEG recordings, and **Learn**, lessons for students who are new to Python and math. The research tool is the focus for now. README.md has the full methods, file formats and limits, so read it before changing an analysis.

**Keep this file current.** After finishing a feature, or when a rule below changes, update "Where things stand" and "What's next" in the same commit. Keep it under 150 lines. This repo is public: no personal details, email addresses, keys or passwords.

## How to work here

- **Follow `docs/build-plan.md`.** It holds the owner's rules, the checklist, decisions, and the exact next step. After any interruption, read it (the newest copy is on the item's branch), check for uncommitted work, and carry on without asking.
- **Don't stop for approval** of plans or designs. Make a sensible choice, follow the Patchbay look, and record it in the plan.
- **One item at a time, on its own branch.** Commit and push after every small edit, with the plan updated. Run the related tests between edits. Merge into `main` only when the item is finished and all five suites pass. Never weaken or skip a test to get there.
- **Everything finished shows on the test site.** GitHub Pages publishes `main` at https://rama-llama.github.io/Syntient/ in a minute or two. Check the live page afterwards.
- **Except accounts.** Sign-in work stays on the `accounts` branch and never goes on GitHub Pages, which isn't meant for handling passwords.
- **Firebase Hosting is for the final version only.** Don't publish there, or publish database rules, without a clear yes.
- **Installing:** official sources only, checked for safety first, with a license that allows commercial use. List it in `docs/third-party.md`. Never copy code without a clear license.
- **No new recordings or datasets** without the owner's yes. Test on made-up data. Leave `recordings/` alone.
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
- `neurons.js`, `panels.js` (fMRI and EEG), `model-views.js`: how views draw. Each has `draw(g, w, h)` and may have `hover`, `click`, `drag`. Every card gets its own copy, with its choices in `this.my`.
- `event-views.js`: what happens after events. The engine is `events.py` (reading and sorting, in the same shape as trials), `evoked.py` (EEG) and `glm.py` (fMRI). Session parts `ev`, `erp`, `glm`. Kinds of event travel by name (`my.ev`), never by number.
- `tune.js`: every analysis setting, with its tested range, as plain data. A card's changes are in `set.tune`. Read them with `my.tune('bin')`, and add `my.mark` to the name a result is kept under. A new setting needs measuring in `python/measure/settings.py` first (a test checks). `tune-panel.js` is its panel.
- `compare-view.js`: Compare and What changed most? (`compare.py`). An input can take several kinds of cable (`any` in `PORT`): use `accepts` and `flowKind`, never `p.kind ===`. `changed` uses the results of the module above it.
- `model.js`: fitting, running and scoring the model neuron. `python/neurobridge/model.py` is the slow reference it's checked against.
- `sure.js`: the "How sure?" line under every view. It only puts words to numbers. The statistics are in `python/neurobridge/sure.py`, fetched when a view on the canvas needs them (`needs`). Levels: `set` a filter or stretch, which is a choice, `yes` clear, `no` not clear, `none` tested and nothing found, `raw` as recorded, `rough` no honest number, `wait`.
- `assets/css/theme.css`: every color, font and corner, for dark and light. Styles, canvas and WebGL drawings and saved pictures all read it (`color.js`, `refreshInk` in `panels.js`), and a test fails if a color is set anywhere else. `theme.js` picks the theme, keeps people's own changes on top of it, and fires `themechange`, which repaints without recalculating.
- `check.js`: contrast, color blindness, and the closest color that works. The theme editor and the tests use the same rules.
- `panel.js`: the settings panel beside the canvas (a sheet on phones). `theme-panel.js` is the theme editor. `look-panel.js` is one module's look, and `styles.js` says what each view can change.
- `site.css` is shared by all pages, `workbench.css` is the Workbench's. Lesson 1's opening is `lif-parts.js`.
- `canvas.js`: cards on a plane that slides and zooms: selecting, groups, undo, keys, touch, saving. `layout.js`: its rules, as pure functions. `menus.js`: icons and the pop-up menu, a sheet on phones. `sketches.js`: small drawings for the "Add a view" list.
- `cables.js`: what can plug into what and why not, as pure functions. `wires.js` draws the cables and ports and handles dragging, menus and the phone's text line.
- `runs.js`: results kept for each part (fmri, eeg, neu, coupling) and the settings it rests on (`RESTS`, the same as `PARTS` in `session.py`). Cards share them, a change only asks for what's downstream, and late answers stay in the record that asked.
- `choices.js`: what each card has chosen, and the settings that reach it along its cables (`cuts`, `stretch`, `settings`, `res`). `S` in `app.js` holds only what's shared: the recording, the side panel's settings and results (`base`, `recs`, `res`), and the time.

**Adding a view:** write its drawing code, add an entry to `VIEWS` with `ask`, `help` and `uses`, add a sketch, list its inputs and outputs in `cables.js` (and in `TIMED` if it can use a stretch of time), add its answer to `VERDICT` in `sure.js` and its look to `LOOK` in `styles.js` (tests fail without them), then test it and list it in the README.

**Easy to get wrong**

- **Choices belong to the card.** A view reads `my.unit`, never `S.unit`, and changes things through `my.act`. Without its own value, a card follows the side panel. A test checks this.
- **Results belong to the card too.** Read `my.res`, never `S.res`, in anything that draws or judges. `S.res` is only the side panel's. Cached pictures use `my.res.fmri.v` (or `eeg`, `neu`) in their key. `holdOf` in `app.js` says why a card has nothing to show, and a held card never draws.
- **Cables must be true.** A card's links are in its `from`: `{ spikes: 'raster', trials: 'off' }`. No entry means the recording, or the side panel for `model`. A cable carries the recording's data, with any filter it came through, plus the choice made in the card it comes from, never that card's results. A stretch of time only reaches the cards it's plugged into. Filters and Time stretch (`TOOLS`) choose no region or electrode, so plugging one in keeps the card's own. Ask `my.on(port)` before using an input, and draw nothing from one that's unplugged. Cables run behind cards, so `route` steers any that would come out beside another card's output and look plugged into it.
- Recordings are cards too (`.view.source`, ids `from-neu`, `from-fmri`, `from-eeg`). Count views with `.view:not(.source)`. Never save their file names.
- The same view can be open many times. Find cards with `canvas.of('tuning')`, never by view name alone. Ids are `tuning`, `tuning-2`.
- The canvas can be zoomed: turn pointer positions back into the drawing's own pixels (see `make` in `app.js`).
- Layouts are saved in `neurobridge.canvas.v2`. The older `v1` is converted when needed and never deleted. Saved data is checked in `layout.js` and `choices.js`: add any new choice to `VALID` there.
- Module, style and picture addresses end in `?v=15`. The number must be the same everywhere, or the browser loads a module twice and state splits. When anything in `assets/` changes, raise it in every `.html` and `.js` file at once so visitors don't get a mix of old and new.
- A new Python file must be added to `FILES` in `engine-worker.js`. A new engine call must be added to `CALLS` in `python/neurobridge/__main__.py`.
- After editing `wasm/*.c`, run `sh wasm/build.sh` (needs clang and wasm-ld) and commit the `.wasm` files.
- **Looks never change a result.** A card's look is in `set.style`. `P.styled` swaps `ink`, line widths and color maps while that card draws. An up-and-down axis must use `upright`, so a cut axis is always said, in the module, pictures and exports.
- Ready-made themes change only the frame and main button, never the data colors. Anything from storage or a theme file goes through `clean` or `cleanStyle`. Colors in a panel that is still being dragged are in `T.shown` or `card.trying`.
- Text sizes are `calc(15px * var(--text))`. A plain `px` size ignores the text size setting.
- Colors have meanings: orange neurons, pink second neuron, yellow trials, responses and input, blue fMRI, violet EEG, pale or dark grey model. Tests check that words are readable and that these look different to colorblind people. In light mode, draw trials with `--trial-line` and write with `--trial`. Check light and dark mode, and phone width.
- One filled button per screen. Titles 38px, buttons 42px, corners 3px, dots every 20px.
- "Nothing found" must never read as proof of nothing. Say what could be missed.
- Numbers quoted in the "How sure?" text (false alarm rates, links found in the sample) were measured. If you change a method in `sure.py`, measure again and update the text and README.
- Random flips aren't fair to power in decibels, which is lopsided: compare with random moments instead (`differs_from_any_moment`). In the fMRI model, a region must never set its own noise weights: that gave 21% of scans a false region.
- One stretch of A and one of B can't be told from drift: never `yes`. When kinds come in runs, the run is the unit (`compare.rows`), and with under 39 orders to shuffle there is no verdict.
- If Python refuses a follow-up calculation, the reason is kept as `failed` and the card shows it. Never leave a card waiting.
- After an EEG filter (`cut`), everything uses the filtered signal. Never test for a peak near a filter's edge (`passed` in `sure.spectrum`): it gave 90 to 100% false rhythms.
- Never count fMRI samples as images or as waves kept by the filter. Use `connect.independent`, which gives a number for each pair (`neff`). Test anything new on slow (1/f) noise as well as even noise: even noise hid an 89% false alarm rate.
- Spike times are whole ticks of 0.00001 s in JavaScript, and seconds in Python.
- **Real files are messy.** `finish` in `neurons.py` handles blank stop times, late clocks, coarse clocks (`step`, `grid` in JavaScript) and neurons listed twice (`twins`), and adds a plain note for each. Fine-timing bars must be a whole number of clock steps (`pairGrid`): half-millisecond bars on 1 ms spikes gave 98% false alarms.
- A grouping is `table/column`, or `table/column@moment` to line trials up with a moment inside them. Read it with `neurons.events`, never by hand. Say a condition with `kind()`, since a bare "0" means nothing.
- Shuffling labels isn't fair when trials of one kind come in runs. `runs_matter` allows for drift. Do the same in any new test on trials.
- `recordings/` holds public recordings for testing, with sources in `SOURCES.txt`. Git ignores it and every `.nwb`. Never commit, publish or force-add one, and check the license before adding another. Copy a quirk into a small made-up file for the tests (`RealFiles` in `test_neurons.py`).

## Run and test

```bash
cd python && python3 -m neurobridge      # opens the site, with Python running on this computer
```

From the repo folder:

```bash
python3 python/tests/test_engine.py      # numpy, scipy, scikit-learn, networkx
python3 python/tests/test_neurons.py     # numpy, scipy, h5py
python3 python/tests/test_sure.py        # numpy, scipy
python3 python/tests/test_events.py      # numpy, scipy
python3 python/tests/test_compare.py     # numpy, scipy
node --test tests/*.test.mjs             # Node only
python3 tests/e2e/workbench_e2e.py       # playwright, Google Chrome, h5py. Uses the GPU on a Mac
```

`python3 tests/all.py` runs them all side by side in under a minute, and `python3 tests/all.py events` only the parts with that word in their name. Run all of them before anything reaches `main`. False alarm rates are measured with the scripts in `python/measure/`. Test new statistics on simulated data where the answer is known, including how often they raise a false alarm.

## Where things stand

*Updated 2026-12-31.*

**Live on `main`**
- fMRI and EEG views. Neuron recordings: 13 views (`.nwb`, `.csv`), checked on six real recordings. Model neuron: 4 views
- "How sure are we?" under every view, drawn intervals, and an export
- Lesson 1, the integrate-and-fire neuron. Progress is saved in the browser only.
- Patchbay step 2a: the free canvas. Move, zoom, align, group, lock, collapse, duplicate and undo, choices kept with each card, and a phone layout
- Patchbay step 3a: eight themes, a theme editor with warnings and fixes, theme files, and a look for each module.
- Plan item 1, events: 6 views, an events cable, activation on the brain. Item 2, Compare and What changed most? Item 3, settings, chart styles and log axes
- Patchbay step 2b: cables. fMRI and EEG filters, stretches of time and trial types, each with its own kept results. Recordings as modules, reconnecting that changes the analysis, plain reasons when a cable can't connect, and hiding them

**On the `accounts` branch, not merged**
- Optional sign-in, saved progress, account and privacy pages, database rules (design: `docs/accounts-design.md` on that branch)
- Tested only against a stand-in for Firebase. Real sign-in and the rules have not been tested, and the rules are not published.
- GitHub and Microsoft sign-in are off until their keys are in Firebase. ORCID is wanted too, but needs Firebase's Identity Platform upgrade, so ask first (cost).
- The privacy page still needs a contact address.
- It is well behind `main`, which has a new look since. Expect conflicts in every page, the styles and `README.md`.

**Not proven yet**
- Six real recordings were opened, all from one archive. No published result has been reproduced yet, and no scientist has checked the answers. fMRI and EEG have still only seen simulated data.
- "May be one neuron listed twice" was checked against probe depth in two files only. Two real neurons that fire together very tightly could be flagged.
- Filters have only been tried on simulated fMRI and EEG. Trying many filters or stretches isn't corrected for, only warned about. An EEG file filtered before it was opened can still show a false rhythm at that filter's edge.
- Settings were tested one at a time. Two changed together weren't.
- Compare has only seen simulated data. With kinds in runs it misses about half of clear EEG differences.
- Event views have only seen simulated EEG and fMRI. Small EEG responses are often missed with 20 trials: one 0.8 times the noise was found a third of the time.
- Themes were checked with a standard model of red-green color blindness, not with colorblind people. Blue-yellow color blindness isn't checked.
- Drift checks and the population path don't allow for trials that come in runs.
- The free canvas and cables were tested in Chrome only, with made-up touches, not on a real phone, tablet, Safari or Firefox.
- "Possible connections" often misses weak "fewer spikes" links.
- "How sure?" on real spikes with nothing to find: Two neurons 4.5 to 5.5% false alarms, tuning 3 to 5%, response 5 to 8%, rise and fall together 5 to 8%, rhythm 0%. The drift check has only been measured on made-up neurons, where it gives 6 to 8% false alarms for neurons with quick ups and downs. The rhythm check finds 7 of 11 planted rhythms.
- fMRI links were checked on made-up noise, even and slow, not on a real scan. Head movement and other sudden artifacts weren't simulated. Average-connection intervals hold the truth about 93% of the time, not 95%.
- The scorecard marks about 2.6% of checks as misses even when the model is right.

## What's next

`docs/build-plan.md`: twelve items, in order, with a checklist. The owner approved all of them on 2026-12-31.

After that: finishing accounts and the final version on Firebase. Still undecided: whether the pages take the README's new name (Syntient), the support address, and a license for the code.
