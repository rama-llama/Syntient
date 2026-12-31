# Build plan

The plan for items 1 to 12, agreed with the owner on 2026-12-31. It replaces all earlier plans.

**After any interruption:** read this file, run `git status` and `git branch -a`, check out the branch named under "Where I am" (its copy of this file is newer than the one on `main`), and carry on from the next step without asking.

## Where I am

- **Branch:** none. All twelve items are on `main`, live
- **Done:** setup, and items 1 to 12
- **Half finished:** nothing
- **Next step:** the owner's testing round, and the items under "Waiting for approval"
- **Tests:** `python3 tests/all.py` runs every suite side by side (about 35 s)

## Checklist

- [x] 1. Brain responses to events
- [x] 2. Compare two conditions
- [x] 3. Analysis settings and chart styles
- [x] 4. Commands and workspaces
- [x] 5. EEG cleanup
- [x] 6. Spikes with brain waves
- [x] 7. Simulation lab
- [x] 8. Build your own modules
- [x] 9. Machine learning
- [x] 10. Send to other tools
- [x] 11. Explain this view
- [x] 12. Final pass

## Agreed with the owner before starting

These change or add to the message below. Where they differ, these win.

- **Installing:** libraries and tools may be installed without asking again, from official sources only, after checking they are safe. **No recordings or datasets**, for any reason, without approval.
- **This computer:** work only inside the owner's own account. No Homebrew (it belongs to another account), no `sudo`, no passwords, and nothing else on the disk is changed. New tools go in `~/.local`.
- **Licenses:** anything installed, reused or copied must have a clear license that allows commercial use. Record it in `docs/third-party.md` with its source and what it asks for. Never copy code that has no clear license.
- **False alarms:** up to 8% measured is accepted where the cutoff is 0.05. Above that, fix the method or show "Rough guide".
- **Real recordings:** leave `recordings/` alone. The owner will test with them.
- **MNE, Nilearn, Brian2 and NEURON:** not installed for now. Their exported scripts are marked "not yet run".
- **Testing for now:** made-up data only. The five suites still have to pass before anything reaches `main`. Wider checking comes after everything is built.
- **Branches:** unfinished work goes to the item's branch only. `main` always passes.
- **Workspaces and custom code:** a workspace file refuses code everywhere except one marked field for custom modules (item 8). That code is shown, and never runs until the person agrees.
- **Cables:** they may now carry a module's results (cleanup, simulation, features, custom modules), as long as each says what it carries.
- **fMRI activation** is worked out for each region, not each voxel, because the Workbench averages scans into regions.
- **Memory limit for custom modules:** a browser can't set an exact one. Python's memory is capped and the module stopped. The test is that the page survives.
- **CLAUDE.md** stays under 150 lines, so details go in `docs/`.

## Decisions

Added as they are made, newest last.

- 2026-12-31: The WebAssembly linker (`lld` 23.1.5) comes from LLVM's own release. Its checksum and build signature were checked, and only the linker was kept, in `~/.local/share/llvm-lld-23.1.5`. Rebuilding both C files with it passes every page test.
- 2026-12-31: Events are stored in the same shape as a neuron recording's trials, so both follow the same grouping rules. A BIDS events file opened with only neurons becomes their trials.
- 2026-12-31: EEG responses are tested by flipping trials. Power changes are tested against random moments in the same recording, because flipping gave up to 12% false alarms there.
- 2026-12-31: The fMRI model shares its noise weights across regions. Letting each region set its own gave up to 21% of scans a false region. Now it is 4 to 6%.
- 2026-12-31: Tests across kinds of event are adjusted for how many kinds there are.
- 2026-12-31: Events and head movement are dropped when their recording is replaced by another of the same kind.
- 2026-12-31: Installing on this computer never uses other accounts. If a GitHub step fails, it isn't retried: the owner gets the command to run, and building goes on.
- 2026-12-31: Fonts load in the background. Before, a stalled font server stopped the whole Workbench from starting.
- 2026-12-31: Compare is one module that shows ten measures itself, rather than a switch on ten other views. The difference is always B minus A. Connections can only be compared between stretches of time, because a few seconds after each event is too little to work out a connection.
- 2026-12-31: Settings belong to each module, under ⋯, Settings. Each offers a fixed list of values, so every one inside the tested range was measured or lies between two that were. Values outside it are allowed and show "Rough guide". The 0.05 cutoff itself can't be changed.
- 2026-12-31: A workspace file leaves out every choice that names something in a recording (neuron, region, trial type, event). Imported workspaces always open as a new one, never over an old one.
- 2026-12-31: Cleanup never starts by itself. It suggests in two steps, because the parts can only be worked out once bad electrodes are dealt with.
- 2026-12-31: A messy simulated EEG was added as a third sample, so the usual sample and every number measured on it stay the same.
- 2026-12-31: The usual LFP channel is the nearest one over 100 micrometres from the neuron. Closer than that, no rhythm is ever called clear, because every neuron built to follow nothing seemed to follow something there.
- 2026-12-31: LFP is kept at up to 16 channels, spread along the probe, and about 1,000 samples a second, to keep the page quick.
- 2026-12-31: The simulation lab has its own canvas. Its recorder takes the place of a recording, so a simulation can't be compared side by side with a real one yet.
- 2026-12-31: Networks stop at 1,000 neurons and 400,000 connections, and the recorder keeps 300 neurons. That was measured: 1.4 seconds for every answer, no frame over 33 ms.
- 2026-12-31: Custom code runs behind two walls that were attacked separately (see the README). The first version let a flood of messages crash the page. Shutting Python off from JavaScript completely closed that, and every other way we found.
- 2026-12-31: Pressing Run approves exactly that code, with those inputs, on that computer. Approved code runs again by itself when its inputs change. Any change to it needs a new press.
- 2026-12-31: Custom results can only go into a Chart or another custom module, never into a built-in analysis, so they can't make a checked answer wrong.
- 2026-12-31: Sharing code in workspace files is on, because every hostile test passes.
- 2026-12-31: Machine learning tests on blocks of time, not on randomly chosen trials, because neighbours are alike. Intervals are widened by a quarter: without that they held the truth only 84 to 91% of the time.
- 2026-12-31: Find groups has to beat two kinds of cloud, not one. It misses more faint groups, but drift no longer makes false ones.
- 2026-12-31: Scripts for other tools were checked against the official source, read but never installed or run, as the plan asks. The source was only looked at outside the repo.
- 2026-12-31: The conclusion in an explanation is the "How sure?" sentence itself, so the two can't disagree. A paper on spike sorting was left out, because its abstract isn't in PubMed and it couldn't be checked.
- 2026-12-31: Found while testing: in the version run on your own computer, all browser tabs shared one recording, so one tab could get answers about another's. Every tab has its own now, six at most. The website never had this problem.
- 2026-12-31: Testing everything together found two faults. Each time a view's inputs were looked up the list grew, until one module had hundreds of ports. And EEG cleanup called the three electrodes with the strongest alpha bad, in a recording with nothing wrong. A loud electrode now also has to hiss, look unlike its neighbours, or be much louder than the nearest three.

## Left out, and why

- BioSemi trigger codes (the Status channel of a plain `.bdf`) aren't read as events. The plan asks for BDF+ annotations only.
- The simulation lab makes no LFP. A stand-in would be easy, but how spikes become brain waves is disputed, and it could mislead.

## Waiting for approval

- Installing MNE, Nilearn, Brian2 and NEURON (all from PyPI) on the owner's computer, to run the item 10 scripts for the first time. MNE and Nilearn are BSD, Brian2 is CECILL-2.1 and NEURON has its own license. They'd only be used for testing, never shipped. Until then the scripts say "not yet run".

## The owner's message

Saved as written, except that the reviewer's name is replaced by "the owner", because this repo is public.

> Read this whole message first, but don't start yet. I need to clarify some things with you, as explained at the end of "How to work". This replaces all earlier plans. Build items 1 to 12 below from start to finish without stopping for more approvals.

### Before item 1

- Pull main, read CLAUDE.md and README.md, and check that nothing is left uncommitted. The last session finished cleanly at commit 3b668a0.
- Save this whole message as docs/build-plan.md with a checklist of items 1 to 12.
- Update CLAUDE.md: point "What's next" to that file, and replace the rule about waiting for an OK at each step with the rules below. Push both, then start item 1.

### How to work

- Don't stop for plans, pictures, designs or approvals. Make sensible choices, follow the existing Patchbay look, and record your decisions in docs/build-plan.md. patchbay-design.pdf in this folder shows the approved look. Leave it where it is and don't commit it.
- Build one item at a time. For each: write tests, run all five suites, fix failures, push to main for GitHub Pages, check the live page, tick it off in the plan, update CLAUDE.md and README.md, and go on to the next.
- Never push failing tests, and never weaken or skip a test to make it pass. If something stays broken after real effort, leave it out of the live site, write down why, and continue.
- Don't download any recordings or datasets. Use simulated data with known answers. Keep the files already in recordings/ for the testing round at the end, and never commit or publish them.
- You don't have to stick one with programming language, for the current task, you choose the language that gets the job done most effectively and accurately. In order to accomplish this, if you must download some sort of external code, don't install or add any new library, font, program or pretrained model without my approval. Add it to "Waiting for approval" in the plan with its purpose, license, size and source, then carry on with everything else. This only applies if you deem that you need external resources in order to effectively complete the task.
- Don't touch the accounts branch, Firebase, the product name or the license. No paid services. Never put secrets or personal details in the repo.
- Real recordings, phones and other browsers get tested after everything is built. List what is untested under "Not proven yet" in CLAUDE.md.

### Saving your work

- A usage limit may stop you at any moment without warning, so always be ready for it.
- Commit and push after every little edit. Use a branch named after the item, and merge it into main only when the item is finished and all five suites pass.
- Run only the related tests between edits.
- With each commit, update docs/build-plan.md with what's done, what's half finished and the exact next step.
- After a usage limit or any other interruption, read docs/build-plan.md, check for uncommitted work, and carry on from the next step without asking me.

### Before you start

- I need to clarify some things with you before we start. Read this whole message and the project files it names, but don't change, commit or push anything yet.
- Confirm with me about the usage limit and how you will continue, do you have the ability to auto-continue?
- Then tell me you're ready, list anything that is unclear or conflicts, and wait for my questions.
- Start only when I say "Approved, start now". Add whatever we agree on to docs/build-plan.md. From then on, the rule about not stopping for approvals applies.

### Rules for every feature

- The canvas starts blank. Every new view has its question, ? help, "How sure?" answer, look settings, cables, undo, saved layout, phone layout, keyboard use and exports.
- Cables stay true: results change when a cable moves, and unplugged views never show old results.
- Kept results include every setting they rest on.
- Show effect sizes with intervals, and correct for testing many things. Measure false alarms and missed effects on simulated data with even noise, slow (1/f) noise, drift, and trials that come in runs. Aim for about 5% false alarms when the p value cutoff is 0.05. If a method can't manage that, fix it or show "Rough guide".
- Exported Python scripts give the same numbers as the screen.
- Files stay on the user's computer, simulated data stays labelled, and old layouts still open.
- Keep the canvas smooth with 20 modules, and do heavy work in the background.

Build the items below in this order.

### Item 1: Brain responses to events

- Open event times from .csv and .tsv files (including BIDS events files) and from EDF+ and BDF+ annotations. Show the events, and let people correct a time offset.
- Add events with known effects to the simulated fMRI and EEG sample.
- EEG: average response per condition with intervals, scalp map at a chosen moment, and power changes by time and frequency. Include baseline choice and rejection of bad trials, and always say how many were dropped.
- fMRI: a general linear model with the standard blood response, drift terms and correction for slow noise. Show activation on the brain, a ranked list of regions, and the average response. Accept motion columns if the user has them.
- Test across time and electrodes with cluster permutation, and across regions with false discovery rate.

### Item 2: Compare two conditions

- One module with an A plug and a B plug, for trial types, event types or stretches of time in one recording. Reuse the trial type and Time stretch cables.
- Show A, B or the difference for: firing rate, response to trials, connections, strongest links, 3D brain, EEG spectrum, scalp map and event responses.
- "What changed most?" ranks differences. Clicking one highlights it in connected views. Fade changes that could be chance.
- One stretch of A and one of B can't separate the condition from drift, so never call that "Clear". Warn about overlap, too little data and uneven amounts.

### Item 3: Analysis settings and chart styles (3b)

- Let people change the windows, bins, smoothing, thresholds and filters that are safe to change. Give each a plain explanation, a unit, a tested range and a one-click reset, and mark changes on the card.
- Measure the "How sure?" rates across each range. Untested settings show "Rough guide".
- Warn that trying many settings and keeping the best makes false alarms more likely.
- Add what 3a left out: chart styles where they suit the view, such as bars instead of lines, and log axes. Say clearly when an axis is logarithmic, and how zero or negative values are handled.

### Item 4: Commands and workspaces (3c)

- Cmd+K or Ctrl+K searches every action, view and setting. Shortcuts can be changed, with a warning when two clash.
- Movable and hidden side panels, and several named workspaces.
- Import and export workspaces as JSON. Check every field, refuse code, HTML and web addresses, and never include recording data, file names or folder paths.

### Item 5: EEG cleanup

- Find flat, noisy and disconnected channels. Remove power line noise. Repair bad channels from their neighbours.
- Independent component analysis to separate blinks, eye movement, muscle and heartbeat. Suggest which parts to remove and why. The user decides.
- Show before and after, and what was lost. The original is never changed. Cleanup is a module that sends its result along a cable.
- Check on simulated data that it removes planted artifacts and keeps planted brain signals.

### Item 6: Spikes with brain waves

- Read local field potentials from .nwb files, and add them to the simulated sample.
- Show the average wave around spikes, the preferred phase, and how strongly spikes follow each rhythm. Use a measure that isn't biased by the number of spikes.
- Test against spikes shifted in time. Warn when the wave comes from the neuron's own electrode, because its spikes can leak into it.

### Item 7: Simulation lab

- Modules for a neuron, an input, a synapse, a group and a recorder, joined by cables.
- Neurons: integrate-and-fire, adaptive exponential, Izhikevich and Hodgkin-Huxley. Synapses: excitatory, inhibitory, short-term change and spike-timing plasticity.
- Networks up to a size you measure as smooth. Use C and WebAssembly where it helps.
- Simulated output plugs into the same views as real recordings, always labelled as simulated.
- Check against known results and a slow Python reference. Warn when the time step is too big.
- Include starter examples, such as a balanced network and a rhythm made by inhibition.

Design (2026-12-31):

- **Data, Simulation lab** opens an empty canvas of its own, with its own saved layout. The recorder is the recording's module, now with inputs. What it records becomes the open recording, so every neuron view works on it unchanged and says it's simulated. It never mixes with a real recording.
- Modules: Neuron, Group of neurons, Input, Synapse. Cables: input current, synapse, neurons. Loops are allowed, because networks have them. A group takes two inputs and three synapses. A recorder with nothing plugged in records everything.
- `wasm/lab.c` runs it in its own worker. `python/neurobridge/lab.py` is the slow reference and what the exported script runs. Both give exactly the same spikes: random numbers come from (seed, stream, step), and `exp` is written out the same way in both.
- Real units (mV, pA, nS, ms). Neurons: leaky, adaptive exponential, Izhikevich (2007 form), Hodgkin-Huxley. Synapses: conductance, with short-term change (Tsodyks and Markram) or spike-timing learning (pairs).
- Inputs: steady, noisy, random spikes, steps of several strengths (these become trials) and a rhythm.
- The time step is judged by running each neuron alone at this step and at an eighth of it, and comparing how often they fire.
- Starters: one neuron, steps and a tuning curve, balanced network, a rhythm made by inhibition, a synapse that learns.

### Item 8: Build your own modules

- A Python editor with Run and Stop, named and typed inputs and outputs that become ports, plain errors with line numbers, and time, memory and output limits.
- A chart builder for any module's output. Custom code returns data only, never HTML or JavaScript.
- About six short, commented examples.
- Label results "Custom, not checked by us" everywhere, including downstream and in exports.
- Security: assume shared code is hostile. Run it only in a worker with its own Python, inside a sandboxed iframe without allow-same-origin, with network access blocked once Python has loaded. Never use engine-worker.js or the local Python server for it. Pass in only connected inputs. Stop must work on an endless loop.
- Imported code never runs on opening. Show the code and ask the user first, including inside an imported workspace.
- Test hostile modules that try to use the network, read saved data, reach or leave the page, loop forever and fill memory. If any gets through, keep custom modules off the live site and tell me in the final report. Turn on sharing only when all of these tests pass.

### Item 9: Machine learning

- Modules: Features (turns connected data into a table), Labels, Model, Results, and Find groups.
- Baseline first, then nearest average, logistic regression, linear discriminant with shrinkage, ridge, and one small neural network. Write them in NumPy and check them against scikit-learn if it is already installed for the tests.
- No leaks: scaling, feature choice, PCA and tuning happen inside training folds only. Keep trials whole, keep runs together, and leave gaps between blocks of time. Check whether whole-recording filters inflate scores.
- Neurons flagged as listed twice don't count as separate evidence. Warn when a file's clock is too coarse for the chosen time bins.
- Show balanced accuracy with an interval and chance level, confusion matrix, mistakes, which inputs matter, decoding over time, and "Would more data help?".
- Get p values by shuffling labels fairly and repeating the whole process. Refuse, or show "Rough guide", when there is too little data. Count how many models were tried.
- Compare clusters with data that has no groups.
- Add "Show me the steps", and a demonstration of why testing on training data gives a false score.
- Say that being able to decode something doesn't prove the brain uses it.

### Item 10: Send to other tools

- Export scripts for MNE, Nilearn, Brian2 and NEURON that match the user's work as closely as each tool allows. List any differences.
- If a tool isn't installed, don't install it. Mark that script "not yet run", in the file and in the README.
- Export figures as SVG and PNG, and data in standard formats.

### Item 11: Explain this view

- A button on every module, covering everything above. It gives: what you're looking at, what stands out, what it might mean, what it can't tell you, what to try next, and how it was worked out.
- Three levels: New to this, Student, Researcher. The conclusion never changes between levels.
- "Show me" highlights the part of the picture each sentence is about.
- Use written templates, not an AI service. Numbers come from the result the view draws, and must agree with "How sure?".
- No claims about cause, people in general or medical meaning. Cite a paper only after confirming it exists and supports the sentence.
- Keep the text in its own file for expert review.

### Item 12: Final pass

- Test all features together: long cable chains, undo, reload, old layouts, exports, themes and 20 modules.
- Fix what you find, remove dead code, and bring README.md and CLAUDE.md up to date.

### When the list is finished

Give me one report: what was built and how to try each part, decisions I may want to change, what was left out and why, everything waiting for approval, measured false alarm rates, what is untested, and what the owner should check first.

Keep going until the list is finished.
