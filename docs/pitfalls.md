# Pitfalls in the analyses and file readers

Each of these went wrong once, and was measured. Read this before changing anything in `python/neurobridge/`, `pairs.js` or `model.js`.

- Numbers quoted in the "How sure?" text (false alarm rates, links found in the sample) were measured. If you change a method in `sure.py`, measure again and update the text and README.
- Random flips aren't fair to power in decibels, which is lopsided: compare with random moments instead (`differs_from_any_moment`). In the fMRI model, a region must never set its own noise weights: that gave 21% of scans a false region.
- One stretch of A and one of B can't be told from drift: never `yes`. When kinds come in runs, the run is the unit (`compare.rows`), and with under 39 orders to shuffle there is no verdict.
- After an EEG filter (`cut`), everything uses the filtered signal. Never test for a peak near a filter's edge (`passed` in `sure.spectrum`): it gave 90 to 100% false rhythms.
- Never count fMRI samples as images or as waves kept by the filter. Use `connect.independent`, which gives a number for each pair (`neff`). Test anything new on slow (1/f) noise as well as even noise: even noise hid an 89% false alarm rate.
- Spike times are whole ticks of 0.00001 s in JavaScript, and seconds in Python.
- **Real files are messy.** `finish` in `neurons.py` handles blank stop times, late clocks, coarse clocks (`step`, `grid` in JavaScript) and neurons listed twice (`twins`), and adds a plain note for each. Fine-timing bars must be a whole number of clock steps (`pairGrid`): half-millisecond bars on 1 ms spikes gave 98% false alarms.
- A grouping is `table/column`, or `table/column@moment` to line trials up with a moment inside them. Read it with `neurons.events`, never by hand. Say a condition with `kind()`, since a bare "0" means nothing.
- Shuffling labels isn't fair when trials of one kind come in runs. `runs_matter` allows for drift. Do the same in any new test on trials.
- The error behind an fMRI effect comes from a limited number of waves. `glm.fit` counts them (Satterthwaite), or far-out p values are too small.
- A setting's tested range comes from `python/measure/settings.py`. Change a method, and its settings need measuring again.
- An electrode within `lfp.NEAR` (100 µm) picks up the neuron's own spikes, which look like following a rhythm at any frequency, even 2 Hz: all 37 unlinked neurons did. Never call one clear there, or when the distance is unknown. From 50 Hz up (`lfp.FAST`), never call one clear on any channel: a trace of the spikes reached 107 µm. When a test compares with slid spikes, count the real ones among them when working out the usual size, or false alarms go from 5% to 7%.
- The local server needs a long waiting line (`request_queue_size`). With Python's usual 5 it turned away 22% of requests under load, and the page never started.
