# Syntient

One place to explore brain data, and to learn how it works. Everything runs on your own computer.

**Live site:** https://rama-llama.github.io/Syntient/

- **Workbench** (`workbench/`): single neurons, fMRI and EEG on a blank canvas. People add only the views they want, and the views stay linked.
- **Learn** (`learn/`): lessons that teach Python, math and machine learning through working models of neurons.

## Workbench

The canvas starts empty. **Add a view** lists what the open data can show, each as a plain question. Only the settings they need appear, and the layout is remembered in the browser. The **?** on each view says how to read it. The **How sure?** line under each view says how far to trust it.

Each view is a module you can put anywhere:

- **Move** a module by its title, and resize it from its corner. Drag the background to look around, and pinch or hold Ctrl or ⌘ while scrolling to zoom.
- **Open the same view twice.** Choose **⋯ → Duplicate**, then give the copy its own neuron, region or electrode. Until you do, it follows the side panel.
- **Work on several at once.** Hold Shift and click titles, or Shift-drag a box, to line up, space out, group, lock or collapse them.
- **Search everything** with Ctrl+K or ⌘K: every action, view, module, setting, theme and export. **Shortcuts** (find it there) lists every key and lets you change it. If two clash, it says which one works.
- **Undo** with Ctrl+Z or ⌘Z. Other keys, unless you change them: `1` fits everything, `2` fits what's selected, `0` is full size, `C` collapses, `L` locks, `E` enlarges. With a module's grip focused, arrow keys move it and Shift with arrows resizes it.
- **On a phone** modules stack in one column, with settings at the bottom of the screen.

**Cables** show where each module's data comes from. An open recording is a module too, with an output for each kind of data it holds.

- **Pass a choice on.** Drag from a module's right side to another module, for example from Spike raster to Tuning curve. The second now uses the neuron chosen in the first, and is worked out again whenever that changes. Regions, electrodes, the second neuron and the model's settings travel the same way.
- **What a cable carries.** The recording's data, with any filter it came through, plus the choice made in the module it comes from. A stretch of time only applies to the modules it's plugged into. Most cables don't carry a module's results. The ones that do say so: cleaned EEG, a simulation's parts, features and models for machine learning, and the numbers that go to a Chart or to your own module.
- **Filter the data.** Add an **fMRI filter** or **EEG filter**, set its range, and plug it into a view. That view, and anything it feeds, is worked out again from what gets through. Two filters can feed two copies of a view side by side. The side panel's EEG range only changes the EEG recording view, but an EEG filter changes everything after it.
- **Clean the EEG.** Add **EEG cleanup**. It finds power line noise, bad electrodes, blinks, eye movements, muscle and heartbeat, says why it thinks so, and suggests what to do. You tick what goes. Plug it into any EEG view, or into an EEG filter. **Before and after** shows what changed and how much of each rhythm went. Your recording is never changed. To practice, open **Simulated messy EEG** under Data.
- **Use part of the recording.** Add a **Time stretch**, choose a start and an end, and plug it into another module's time input. Views that draw the whole recording along a time axis don't take one.
- **Send a type of trial.** Click a condition in Tuning curve, then run a cable to the trial type input of Response to trials or Model next to recording.
- A module that gets filtered or shortened data says so under its title, in saved pictures, in "How sure?" exports, in table names and in the Python script.
- **Unplug** by pulling a cable's end off and dropping it on empty space. The module then says what's missing, or leaves that part out. A model with no trials plugged in is fitted without them.
- **If two things can't connect**, the page says why before you let go: the wrong kind of data, a loop, two outputs, or a filter into a filter.
- **By keyboard or touch**, press a port to choose from a list. On a phone, press the line under a module's title.
- **Cables** at the bottom right shows all of them, only the selected module's, or none.
- Connections are saved with the layout and listed in the exported Python script.

| Neurons | fMRI | EEG |
|---|---|---|
| Spike raster, neuron list, firing rate, population activity | 3D brain, connection matrix, strongest links | Spectrogram, spectrum |
| Response to trials, tuning curve, population path | Region signal, every region over time | Scalp map, recording |
| Two neurons, possible connections | Network ring, scan slices | |
| Time between spikes, rhythm, spike shape, cell types | | |
| **With brain waves:** the raw waves, the wave around spikes, rhythms the spikes follow, preferred phase | | |
| Model neuron: scorecard, next to the recording, gaps, inside the model | | |
| | **After events:** regions that respond, fMRI after events, activation on the 3D brain and slices | **After events:** EEG after events, EEG map after events, rhythms after events |

Compare, machine learning, Chart, your own modules and the simulation lab are described below.

**Events.** Open a table of event times next to an EEG or fMRI recording to see what happens after each kind of event. **Event times** shows them, and passes the kind you click along a cable. Under **Events** in the side panel you can correct a time offset, choose the baseline, and set how big a swing makes a trial bad. Every EEG view says how many trials were used and how many were dropped.

**Spikes with brain waves.** If an `.nwb` file also holds local field potentials (LFP, the slow voltage around each electrode), four views link them to one neuron's spikes. Click a line in **Brain waves** to choose a channel, and a rhythm in **Rhythms it follows** to see where in the wave the spikes land. Both choices travel along the LFP cable. The usual channel is the nearest one over 100 µm from the neuron, because closer electrodes pick up its own spikes. If you choose a closer one, or the file doesn't say where the neuron is, the answer is never "Clear". Nor is anything at 50 Hz and up, where spikes themselves can look like a wave on any channel. The simulated sample has LFP to try.

**⋯ → Settings** changes how one module works things out: the width of steps, smoothing, time windows, and how strict a check is. Each setting has a plain explanation, a unit, and the range it was tested in. Changed modules say what was changed, with a **Reset** beside it, and so do exports.

- Outside the tested range the answer becomes "Rough guide", because nobody knows how often it's wrong there.
- Trying many settings and keeping the best makes luck look real. The page says so, but can't correct for it.

**Compare** asks whether B is different from A. Choose what to compare, then what A and B are: two trial types, two kinds of event, or two stretches of time. Pick them in the module, or plug in cables from Tuning curve, Event times or Time stretch. It shows A, B, both, or the difference, which is always B minus A.

- It can compare firing rates, one neuron's response to trials, connections, a region's strongest links, links or responses on the 3D brain, regions' responses to events, the EEG after events, the EEG spectrum and the scalp map.
- **What changed most?** plugs into it and lists the clearest changes first. Click one to choose it in the other views. Changes that could be chance are faint.
- Two single stretches of time can't separate a real difference from slow drift, so that is never called clear.

**Simulation lab.** Choose **Data → Simulation lab** to build neurons and networks yourself. It starts empty, or from one of five starters: one neuron, steps and a tuning curve, a balanced network, a rhythm made by inhibition, and a synapse that learns.

- Add **Neuron**, **Group of neurons**, **Input** and **Synapse** modules and join them with cables. To connect a group to itself, run a cable from it to a synapse and back. **Values** on each module lists every number, with its unit.
- Neurons can be leaky integrate-and-fire, adaptive exponential, Izhikevich or Hodgkin-Huxley. Synapses can excite, inhibit, tire, build up, or learn from spike timing.
- What the **Recorder** keeps works in the same views as a real recording, and always says it's simulated. Steps of several strengths count as trials.
- Up to 1,000 neurons and 400,000 connections. 1,000 neurons for 10 seconds took 1.4 seconds in Chrome on the laptop it was built on. The recorder keeps up to 300 neurons.
- It says when the time step is too big, and by how much. **Luck** sets the random numbers, so the same number gives the same run.

**Machine learning.** Can what happened be read out of the recording? The **Read it out** starter connects the pieces:

- **Features** turns the recording into a table, one row for each trial: every neuron's firing rate, EEG rhythms or voltage, or each region's fMRI response. Filters, cleanup and time stretches plugged into it count.
- **Labels** says what to tell apart, and **Model** what does the learning: nearest average, logistic regression, linear discriminant, ridge regression, a small neural network, or just guessing.
- **Results** shows how often it's right on trials it never saw, what it mixes up, its mistakes, which inputs matter, when in the trial it works, whether more data would help, and every step, including why a score on its own training trials means nothing. It counts how many ways you've tried.
- **Find groups** looks for trials, or neurons, that are alike, and says whether they're clearer than a cloud with no groups.

**Explain this view.** The light bulb on every module says, in plain words, what you're looking at, what stands out, what it might mean, what it can't tell you, what to try next, and how it was worked out. Choose **New to this**, **Student** or **Researcher**: the detail changes, and the conclusion never does, because it's the same sentence "How sure?" gives. **Show me** points at the part of the picture each sentence is about. The words are written by hand, not by an AI service, and sit in one file for experts to review: `assets/js/wb/explain-text.js`. They haven't been reviewed by a scientist yet. Papers were found in [PubMed](https://pubmed.ncbi.nlm.nih.gov/) and their abstracts read before they were cited.

**Send it to other tools.** Under **Export**, NeuroBridge writes the script and the data to carry on elsewhere, with your filters, cleanup, stretch of time and events:

| Tool | For | You get |
|---|---|---|
| MNE-Python | EEG | BrainVision files, BIDS events, a script |
| Nilearn | fMRI | region signals and places, BIDS events, a script |
| Brian2 | the simulation lab | a script |
| NEURON | the lab's Hodgkin-Huxley neurons | a script |

**They were run in the real tools**: MNE 1.13.2, Nilearn 0.14.1, Brian2 2.11.0 and NEURON 9.0.2, on simulated examples. Firing rates match to within chance and the size of a time step, and connections closely (correlation 0.96 to 0.99). Not every mix of settings was tried. Nilearn calls more regions responding than NeuroBridge does. On real scans with made-up events, its usual noise setting found a false region in a third of runs, and in 95% when events came in blocks, against 3 to 7% here.

**Your own modules.** Add **Your own module** and write a few lines of Python, or start from one of six examples. What goes in becomes ports on its left: spikes, trials, an fMRI or EEG signal, or numbers from another module. What comes out becomes ports on its right. NumPy and Python's own library are there. Errors say which line.

- **Chart** draws the numbers behind another module, yours or a built-in one: lines, dots, bars, how values spread, or a heat map. While a Chart is on the canvas, modules with numbers to give show a port for them. Most views have one. The ones that don't are the 3D brain and slices, population path, two neurons, possible connections, spike shape and types, raw EEG and LFP, preferred phase, and the model neuron.
- Results are marked **Custom, not checked by us**, in the module, in anything it feeds, and in exports.
- Code runs closed in: it sees only what's plugged in, and can't reach the internet, your files, your saved data or the page. It gets 5 to 60 seconds, 1 GB of memory and 200,000 rows. Stop works at once.
- A workspace someone sends you can hold code. None of it runs until you press Run on it. Read it first: it can't do harm outside its box, but its answers can be wrong.
- It needs an internet connection the first time, to fetch Python, even if you run NeuroBridge on your computer.

**Workspace** keeps several named canvases for each kind of recording, each with its modules, cables, settings and panels.

- **Export** saves one as a small file to share. It holds the layout and settings only: no recording data, file names, folders, or names of trials and events. Titles or notes that look like a file name or a web address are left out, and it tells you.
- **Import** checks every field. A file with anything unknown, or with code, HTML or a web address in it, is refused with the reason. Nothing in a file is ever run.
- The settings can sit on either side or be hidden, and so can the lists. Drag **Settings** across, or use the Workspace menu.

**Theme** (on every page) switches between dark, light and matching the computer. In the Workbench it also has eight ready-made themes: Graphite, Amber, Crimson, Ultraviolet, Silver, Copper, Magenta and Yellow. They tint the frame and never the data. Your theme follows you to every page.

**Edit this theme** opens an editor beside the canvas for colors, text size, spacing, background, corners, cables, color maps and fonts. Changing a ready-made theme makes a copy of your own.

- Dark and light keep separate colors.
- If words are hard to read, or two data colors look alike to anyone, including people with red-green color blindness, it says so and offers the closest color that works. You can keep yours.
- **Export** and **Import** share a theme as a small file. It holds colors and settings only. An imported file is checked value by value, and nothing in it is ever run.

**⋯ → Appearance** changes how one module looks: title, colors, line thickness, gridlines, legend, the ends of its axis, color map, units and a note. Each view offers only what makes sense for it, and none of it changes a result.

- **Chart style** swaps lines, dots and bars where that suits the view, and some axes can be logarithmic. The module then says so, and says that zero can't be drawn on it.
- If an axis doesn't start at zero, cuts off values, or a color map stops early, the module says so, and so do saved pictures and the "How sure?" export.
- "How sure?" can shrink to its mark, but not be hidden. Saved pictures always have the full line.
- **Copy look to** gives the same look to other modules.

By default, colors mean the same everywhere: orange neurons, pink second neuron, yellow trials and responses, blue fMRI, violet EEG, grey model.

**Files it opens**

- Neurons: `.nwb` with sorted units. Or a `.csv` of spikes (`unit`, `time` in seconds, optional `area`), with an optional `.csv` of trials (`start`, `stop`, and any columns that describe them).
- Events: a `.csv` or `.tsv` with an `onset` column in seconds (BIDS `events.tsv` files work as they are), or the notes inside EDF+ and BDF+ files.
- Head movement: a table from fMRIPrep, FSL (`.par`) or SPM (`rp_….txt`).
- fMRI and EEG: `.nii`, `.nii.gz` (cleaned 4D scan, region atlas), `.tsv` atlas labels, `.json` sidecar, `.edf`, `.bdf`, and `.csv` or `.tsv` tables.

**How sure are we?** Every view ends with one of these, a short reason, and (when clicked) what it rests on:

| Answer | Meaning |
|---|---|
| ✓ Clear | The data settle the view's question |
| ~ Not clear | There is something, but the data don't settle it |
| ○ Nothing found | It was tested and chance can explain it. That isn't proof of nothing |
| ● As recorded | Measured values, nothing estimated |
| ? Rough guide | No honest number can be given, and it says why |

Saved pictures carry the line too, and **Export → How sure we are** lists it for every view on the canvas.

**Trials.** **Group trials by** picks what to compare. Kinds with fewer than 5 trials are left out, and named. **Line trials up with** starts each trial at a moment inside it, such as a go cue or a picture appearing, when the file records one.

**Checks while opening recordings of neurons:** missing stop times, clocks that start late, spike times rounded to a coarse step, spike shapes stored in volts, neurons that look listed twice, and neurons or trials the file marks as not for use. Notes say what was found, and what was done about it.

**Checks while opening scans:** scan timing in the header against the JSON file, atlas and scan in different spaces, regions lost or without names, left-right orientation, flat channels.

**Methods**

- Neuron responses: averages with 95% intervals from resampling trials (400 times).
- Tuning: one-way ANOVA F, with p values from shuffling condition labels 500 times, adjusted for testing every neuron. Selectivity is 1 minus circular variance for directions, or (max − min) / (max + min), shown beside what shuffled labels give. When trials of one kind come in runs, slow drift can pass for a preference, so F is held to a higher bar. The bar comes from sliding the labels along the trials, which keeps the runs. On five real recordings with nothing to find, false alarms fell from as much as 26% to about 5%.
- Two neurons: correlogram against 1,000 surrogates that move each spike inside its own 10 ms window. The band holds 95% of surrogates at every delay at once. Bars are a whole number of the file's clock steps. Spikes rounded to 1 ms get 1 ms bars, because half-millisecond ones gave false alarms 98% of the time. On real spikes slid past each other, false alarms are now 4.5 to 5.5% in six recordings. Pairs sharing over a quarter of their spikes to within half a millisecond, beyond what luck explains, are flagged as possibly one neuron listed twice, and left out of possible connections.
- Model neuron: leaky integrate-and-fire with noise. It's given the neuron's average response from half the trials (shrunk toward flat by the share that noise explains), and its input is set so the average rate matches (Siegert's formula). Leak time, noise and rest after a spike are fitted to the gaps between spikes. Two optional parts: after-effects of each spike (4 ms push, 100 ms tiring) and the slow ups and downs shared by the other neurons.
- Model scorecard: 60 runs of the fitted model, and the recording against the range where 99% of runs should land. Checks: response to the trials held back, trial-to-trial variability (Fano factor), evenness of gaps (local variation), bursts (gaps under 8 ms), strongest rhythm from 16 to 72 Hz, and drift over minutes. When the recording really came from this model, 5 of 192 checks failed (2.6%). Passing means the model is enough for that check, not that the neuron works that way. Recordings over 10 minutes use the first 10.
- Possible connections: counts 1 to 4 ms after a spike against a smoothed baseline (Stark & Abeles, 2009). A link must also be stronger after than before. p values are adjusted across every pair.
- Population path: PCA of trial averages, checked by fitting half the trials and testing on the other half.
- How sure (`python/neurobridge/sure.py`): most intervals cut the recording into 20 equal stretches and use how much they differ, so neighbouring spikes or samples needn't be independent.
  - Firing rate: 95% band at each moment, widened or narrowed by how irregular the neuron's gaps are. Drift compares long stretches with shuffled 10-second pieces.
  - Rhythm: a peak from 6 to 70 Hz has to beat the frequencies a third above and below it by 3%, adjusted for every frequency tried.
  - Preferred condition: how often it comes out on top when trials are redrawn 1,000 times. 95% is called clear.
  - Shared ups and downs: average correlation against traces slid past each other 300 times.
  - Population path: the tube is the 95% range from noise, found by comparing two halves of the trials.
  - Links that would come back: two halves of the scan's slow waves are compared to see how much of each link is noise, and the spread of true strengths is worked out from that. This allows for strong links having been partly lucky. Dashed links in the ring are no clearer than chance.
  - Groups, hubs and average connection: the slow waves are redrawn up to 100 times and the network rebuilt.
  - EEG: peaks are tested like rhythms. Change over time is compared with the wobble a steady signal shows. The strongest electrode is compared with every other one.

  - Filters and stretches: every check uses only the data that got through. A filtered slope looks like a bump, so a rhythm is only checked when the frequencies beside it are clear of the filter's edges. Without that, 90 to 100% of electrodes showed a false rhythm. With it, 0 to 2.5% did. With less data, short stretches and narrow filters kept false alarms at 4 to 8% of single fMRI pairs, about 5% of EEG and fMRI links, and 4% of neuron pairs.

  Measured on made-up data: 95% intervals held the truth 94 to 98% of the time. With nothing real to find, checks raised a false alarm about 5% of the time or less, except drift, at 6 to 8% for neurons with quick ups and downs, and rhythm, at about 6% for bursty neurons. For fMRI this held in four kinds of noise, even or slow: 5% of single pairs passed p < 0.05, and 2 to 9% of scans showed any false link after adjusting (about 1% for EEG links). The share of links expected to come back was within about 5 percentage points of what a second made-up scan showed. Average-connection intervals are a little tight, holding the truth about 93% of the time (88% for partial correlation). The rhythm check finds 7 of the 11 rhythms planted in the sample.

- fMRI: linear detrend, cosine-basis band-pass, optional whole-brain average removal, Pearson or Ledoit-Wolf partial correlation.
- Intervals and p values: Fisher z. The number of independent samples is counted for each pair from how strong each slow wave is in the two signals (smoothed over neighbouring waves), so a scan dominated by its slowest waves counts for less. Short windows get their share of that number.
- Networks: strongest positive links, then degree, clustering, betweenness and Louvain communities.
- EEG: average reference, zero-phase FIR filter, Welch spectra, 2-second Hann windows for power over time.
- EEG after events: average reference, each trial minus its own baseline, and trials with a swing over 100 µV dropped. Intervals come from how much trials differ. The test flips trials at random 500 times and judges touching electrodes and moments together (cluster permutation, Maris & Oostenveld, 2007).
- Rhythms after events: Morlet wavelets, in decibels from before the event. Compared with the same number of moments picked at random from the recording, 300 times, because flipping trials gave up to 12% false alarms here.
- Regions that respond: a general linear model with the standard blood response, cosine and straight-line drift terms, and head movement if there is a file. Noisy waves count for less. How noisy each one is comes from all regions together, and each region's own noise sets its interval. p values are adjusted for every region and kind of event.
- fMRI after events: the same model with a free value at each delay, so overlapping responses are taken apart. Events at a perfectly regular pace can't be, and the page says so.

  Measured on made-up data with even noise, slow noise and drift, with kinds of event mixed or in runs (`python/measure/events.py`). With nothing planted: EEG responses raised a false alarm 4 to 7% of the time, rhythms 3 to 6%, and 4 to 6% of scans showed any false region. fMRI intervals held the truth 95% of the time. With something planted: regions responding by one standard deviation of the noise were found 85 to 97% of the time from about 25 events, and a clear drop in a rhythm 89 to 100%. A small EEG bump (0.8 of the noise) was found only about a third of the time, so small responses need more trials.
- EEG cleanup, in this order: a narrow notch at the power line's frequency and its multiples; bad electrodes rebuilt from the others with spherical splines (Perrin et al., 1989); and independent component analysis (FastICA, tanh). The split is done twice from different starts, and only parts that come back are suggested. What a part is likely to be comes from simple rules on its map, its spectrum and its rhythm in time.

  Measured on 150 made-up recordings where the brain signal underneath is known (`python/measure/cleanup.py`): the suggestions took out at least 80% of the blinks, eye movements, muscle and heartbeat in 95 to 100% of recordings, kept 97% or more of alpha, beta and theta in 95% of them, and suggested no part wrongly. A good electrode was called bad 3 to 10 times in 100 recordings. In the ordinary sample, an electrode recording five times too strongly was caught at all 31 positions. At three times 8 of 31 were missed, and at twice 21, so look for those yourself. Rebuilt electrodes were off by about 60% of the real signal, so they aren't separate evidence. Real recordings are messier than these.
- Spikes with brain waves: Morlet wavelets, 26 rhythms from 2 to 100 Hz. How strongly spikes follow a rhythm is the pairwise phase consistency (Vinck et al., 2010), which doesn't grow when there are few spikes. The test slides the spikes along the recording 500 times, and one bar covers all rhythms, or all moments around the spike, at once. Intervals leave out one twentieth of the recording at a time. LFP is read at up to 16 channels and about 1,000 samples a second.

  Measured on made-up recordings (`python/measure/lfp.py`): with no link, following a rhythm raised a false alarm 3 to 7% of the time, and the wave around spikes 3 to 7%, in even, slow, drifting and rhythmic waves. A weak link was found every time with 320 spikes or more, and a third of the time with 80. Intervals held the truth 94 to 96% of the time, or 89% with 80 spikes. In the simulated sample, all 37 neurons built to follow nothing seemed to follow something within 100 µm of their own electrode, at frequencies as low as 2 Hz. Further away, 5 of 37 still did, but only 1 below 50 Hz, so nothing at 50 Hz or above is called clear.
- Simulation lab: conductance-based networks, stepped forward with exponential Euler (plain Euler for Izhikevich). Published values are the usual ones: Brette & Gerstner (2005), Izhikevich (2007) and Hodgkin & Huxley (1952). Short-term change follows Tsodyks & Markram, and learning uses pairs of spikes. The time step is judged by running each neuron alone at that step and at one eighth of it: over 5% difference in how often it fires is too much.

  The page runs `wasm/lab.c`. `python/neurobridge/lab.py` does the same sums slowly, and the tests check that both give exactly the same spikes. It was also checked against the leaky neuron's formula, SciPy's own solution of the two adapting neurons, the squid axon's known firing rate, and the steady state of a tiring synapse. The balanced network fires irregularly (variation near 1) with almost no link between neurons (0.02). The rhythm slows from 43 to 29 Hz when inhibition lasts twice as long, and disappears without inhibition.
- Your own modules run in `workbench/sandbox.html`, a frame with no origin of its own, behind two walls. The browser's: no saved data, no page, and no network. The frame fetches Python, checks every file's SHA-256, shuts the network off, and only then makes a fresh worker for each run. Ours: while the code runs, Python's WebAssembly may only call for time, files and memory, so there's no way from Python into JavaScript. If the browser doesn't enforce the first wall, nothing starts. `tests/e2e/hostile_part.py` attacks each wall by itself: 20 ways of calling out, 15 tricks for getting from Python to the browser, forged answers, endless loops, and memory and file bombs.
- Machine learning: balanced accuracy over five blocks of time. Scaling, choosing inputs, squeezing (PCA) and tuning see training trials only, again for each block. Trials are never split, runs of one kind stay together, and training trials within one trial or 2 seconds of the test block are left out. The p value repeats all of it on shuffled labels, whole runs at a time when there are runs: 200 times, or 100 for logistic regression and 60 for the network. A neuron listed twice counts once. Under 8 trials of a kind, or 3 runs, is refused. Under 20, or 5 runs, is a rough guide.

  Measured on 200 made-up recordings each (`python/measure/learning.py`): with nothing to find, 0 to 6% false alarms over 18 combinations of noise (even, slow, drift), labels (mixed, in runs) and models. Intervals held the truth 93 to 97% of the time. With 80 trials, a difference that a perfect model would read 69% right was found 48 to 69% of the time. Filtering the whole recording first didn't raise scores or false alarms. Results match scikit-learn's.
- Find groups: k-means with 2 to 6 groups, compared with 200 sets from a smooth cloud of the same shape and 200 spread evenly, which is what slow drift looks like. False groups: 0 to 1%. Three clear groups were found 98% of the time, faint ones 24%. Against the smooth cloud alone, drift gave false groups 47% of the time.
- Compare: every difference is B minus A with a 95% interval. Numbers for each neuron, region or electrode use Welch's t, adjusted for everything compared. Curves and maps shuffle the labels 400 times and judge touching points together. When one kind of trial comes in runs, each run counts once, or whole runs are shuffled, and with too few runs the page gives no verdict. Two correlations are compared on Fisher's z, counting independent samples in each stretch, with Zou's (2007) interval for the difference.

  Measured on made-up data with nothing different (`python/measure/compare.py`): false alarms were 1 to 6% for rates, one neuron's response, EEG after events and spectra, 0 to 6% for scalp maps, links and activation. In runs they were 1 to 6%, but a real EEG difference was found only 40 to 48% of the time there, because runs leave fewer ways to shuffle. Two single stretches of a neuron that slowly drifts gave a false difference up to 100% of the time, which is why they are never called clear.
- Settings: each was measured on made-up data at every value on offer, one at a time (`python/measure/settings.py` and `pairs.mjs`). The tested ranges are those where false alarms stayed at 8% or less in every kind of noise tried, or a band held the truth at least 92% of the time. What fell outside: steps under 10 ms in Response to trials (the band missed the truth 9 to 16% of the time), a rhythm cutoff under 3% (up to 31% false alarms) and rhythms searched up to 150 Hz (30%).
- EEG and fMRI: log band power, convolved with the standard blood response, correlated with each region. p values are adjusted for false discovery rate across every rhythm, electrode and region.

**Limits**

- Spikes must already be sorted into neurons (for example with Kilosort).
- "How sure?" covers noise within this recording. It can't cover other people, other days, sorting mistakes or a badly placed atlas.
- A possible connection is a pattern in timing, not proof of a synapse. Weak suppression is often missed.

- The time an EEG change starts, and which electrodes it covers, aren't tested. Only that something changed.
- Regions are tested, not single points in the scan, and only with the standard blood response. A region that responds differently looks weaker than it is.
- Compare looks at two things in one recording. It can't compare people or recordings, and connections can only be compared between stretches of time.
- Trigger codes in plain `.bdf` files (the Status channel) aren't read as events yet.
- Trying many filters or stretches and keeping the best one makes luck look real. The page says so, but doesn't correct for it.
- If an EEG file was already filtered before you opened it, the edges of that filter can look like a rhythm in Power spectrum.
- Model views always use the whole recording, up to its first 10 minutes.
- Files often mark neurons as mixed, or trials as bad. The page tells you, but doesn't remove them.
- Averages assume the neuron was watched the whole time. A note says so if the file shows it wasn't.

- The scan should already be cleaned and aligned (for example with fMRIPrep). EEG recorded inside a scanner needs its scanner artifacts removed first.
- Cleanup was only tested on made-up EEG. Notching out the power line also removes any brain signal within 1 Hz of it. Trigger pulses, sweating, electrode pops and scanner artifacts aren't looked for.
- LFP was only tested on made-up recordings, where spikes leak into nearby electrodes in a simple way. The 100 µm rule comes from there. A real neuron may leak further. A link between spikes and waves can also come from trials that move both, or from far away.
- A simulation shows what a model does, not what a brain does. The lab's neurons are points, without branches, and it doesn't make brain waves (LFP). Learning from spike timing depends on many choices that brains may make differently.
- The sandbox was attacked in Chrome only, by us. Nobody outside has tried to break it yet.
- Reading something out of a recording doesn't show that the brain uses it. Which inputs matter isn't tested, and inputs that share information hide each other. Over time always uses nearest average or linear discriminant, to be quick.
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

### Tested on

Real EEG, fMRI and neuron recordings, against MNE, Nilearn, SciPy, scikit-learn, Brian2 and NEURON, and with scrambled events: [what was tested, and how it went](docs/real-data-tests.md).

These public recordings of neurons were opened earlier. They aren't part of this project or this site. All are CC BY 4.0, from the [DANDI Archive](https://dandiarchive.org).

- Gao et al. (2022), *A cortico-cerebellar loop for motor planning*, [000007](https://doi.org/10.48324/dandi.000007/0.220126.1903)
- Economo & Svoboda (2022), *Mouse anterior lateral motor cortex (ALM) in delay response task*, [000006](https://doi.org/10.48324/dandi.000006/0.220126.1855)
- Steinmetz et al. (2024), *Distributed coding of choice, action and engagement across the mouse brain*, [000017](https://doi.org/10.48324/dandi.000017/0.240329.1926)
- Churchland & Kaufman (2022), *MC_Maze_Small*, [000140](https://doi.org/10.48324/dandi.000140/0.220113.0408)
- Sohn & Jazayeri (2024), *DMFC_RSG*, [000130](https://doi.org/10.48324/dandi.000130/0.241017.1448)

### How it's built

```
python/neurobridge/    analysis engine (NumPy, plus h5py for .nwb)
python/tests/          checks against SciPy, scikit-learn, NetworkX and known answers
assets/js/wb/          canvas.js, layout.js and menus.js (the canvas), keys.js, commands.js and spaces.js (shortcuts, search and workspaces), cables.js (what can connect to what), wires.js (drawing and moving cables), runs.js (results kept for each set of settings), choices.js (what each module has chosen), neurons.js, panels.js and event-views.js (views),
                       sure.js (the "How sure?" line), explain-text.js, explain.js and explain-view.js (Explain this view), spikes-gl.js and brain3d.js (WebGL2), app.js, engine.js,
                       tune.js (analysis settings), compare-view.js, clean-view.js, lfp-view.js, lab.js and lab-view.js (simulations), learn.js and learn-view.js (machine learning),
                       own.js, own-view.js and sandbox.js (your own modules, kept apart in workbench/sandbox.html), tools.js (scripts for other tools), svg.js
assets/css/theme.css   every color, font and corner, for eight themes in dark and light
wasm/pairs.c           spike timing between pairs of neurons, compiled to assets/js/wb/pairs.wasm
wasm/lab.c             the simulation lab, compiled to assets/js/wb/lab.wasm (gives the same spikes as python/neurobridge/lab.py)
wasm/model.c           the model neuron, compiled to assets/js/wb/model.wasm (checked against python/neurobridge/model.py)
workbench/             the page
```

The website runs the same Python files in a background worker through [Pyodide](https://pyodide.org).

## Learn

### What's here

| Page | What it does |
|---|---|
| `index.html` | Home page with a live integrate-and-fire neuron you can drive with a slider |
| `learn/lif/` | Lesson 1: the leaky integrate-and-fire neuron |

Lesson 1 opens with the neuron in three parts (input, leaky membrane, threshold), each with its lines of Python, and then covers:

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
python3 python/tests/test_sure.py      # intervals and false alarms on known answers
python3 python/tests/test_events.py    # events, average responses, the cluster test and the fMRI model
node --test tests/*.test.mjs           # canvas layout, settings, saved layouts, cables, each module's choices, pair statistics, the model neuron, "How sure?" and themes
python3 tests/e2e/workbench_e2e.py     # clicks through the workbench (needs playwright and Chrome)
python3 python/tests/test_compare.py   # comparing two conditions
python3 python/tests/test_clean.py     # EEG cleanup on recordings with a known answer
python3 python/tests/test_lfp.py       # reading LFP, and spikes that do and don't follow it
python3 python/tests/test_lab.py       # the simulation lab against formulas, SciPy and the fast version
python3 python/tests/test_custom.py    # what wraps people's own code
python3 python/tests/test_learn.py     # machine learning against scikit-learn, for leaks, and on known answers
python3 tests/all.py                   # all of these at once, side by side
```

The lesson simulator (`assets/js/lif.js`) is checked against an independent NumPy implementation and against closed-form results.

```bash
python3 reference/lif_reference.py   # regenerates reference/expected.json
node --test tests/*.test.mjs
```

## Code layout

```
assets/js/lif.js          LIF model: input currents, Euler + exact integrators, rheobase, analytic rate, f–I, stats
assets/js/plot.js         small canvas plotter (hover tooltips, keyboard arrows, light/dark)
assets/js/progress.js     challenge progress in localStorage
assets/js/hero.js         home page live neuron
assets/js/lif-lesson.js   lesson 1 page logic (lab, f–I, Euler explorer, challenges, export)
assets/js/pylab.js        in-browser Python lab and its grader
assets/js/lif-parts.js    the three-part opening of lesson 1
assets/js/theme.js        dark or light, ready-made themes, and people's own changes, checked
assets/css/theme.css      every color, font and corner, for eight themes
assets/css/site.css       styles shared by all pages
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
- Workbench: run the exported MNE, Nilearn, Brian2 and NEURON scripts in those tools, test on real fMRI and EEG, and have a scientist review the explanations
