# Tests on real recordings

Done on 2026-12-31, on the owner's computer. Nothing was published while testing. The fixes went live afterwards, and no recording is in this repo. To repeat them: `python3 -I test_data/get.py` fetches the data (that folder is ignored by Git), and the scripts are in `tests/real/`.

Each part was checked in at least three ways: **known** (an answer the field already knows, or the authors' own labels), **other tool** (independent software), and **made up** (events, labels or timing scrambled, so anything found is a false alarm). The page itself was then used with the same files.

## Data

About 7 GB, each file checked against its archive's checksum. Licenses differ, so none of it may be shipped with the product.

| Folder | What | Source | License |
|---|---|---|---|
| `eegmmidb` | EEG of 12 people: eyes open, eyes closed, moving a fist | Schalk et al. (2004), PhysioNet, doi.org/10.13026/C28G6P | ODC-By 1.0 |
| `oddball` | EEG of 4 people hearing rare and common tones | Delorme, OpenNeuro ds003061 | CC0 |
| `haxby` | fMRI of one person seeing faces, houses and objects, 6 scans | Haxby et al. (2001), OpenNeuro ds000105, prepared by fMRIPrep | PDDL |
| `movie` | fMRI of 3 adults watching a film | Richardson et al. (2018), OpenNeuro ds000228, prepared by fMRIPrep | PDDL |
| `eeg_fmri` | EEG and fMRI at once, one person moving a hand | Lioi et al. (2020), OpenNeuro ds002336 | CC0 |
| `nilearn` | fMRI of one person pressing buttons, and Schaefer's brain map | Nilearn (Pinel et al., 2007) and CBIG | **Scan: unknown.** Map: MIT |
| `allen` | 1,891 neurons and LFP, mouse seeing gratings | Siegle et al., DANDI 000021 | CC BY 4.0 |
| `hippocampus` | 47 neurons and LFP, mouse hippocampus | Huszár et al., DANDI 000552 | CC BY 4.0 |
| `head_direction` | Neurons and LFP, mouse thalamus | Peyrache et al., DANDI 000056 | CC BY 4.0 |
| `prefrontal` | Neurons and LFP, rat frontal cortex | Fujisawa et al., DANDI 000067 | CC BY 4.0 |

## Results

| Part | Known | Other tool | Made up (false alarms) |
|---|---|---|---|
| EEG spectrum, rhythms | Alpha rises with eyes closed in 11 of 12 people | MNE: the same numbers (r 1.00) | |
| EEG after events | P300 at Pz in 4 of 4 people | MNE: same averages (r 1.00) | 3 of 72 |
| Rhythms after events | Motor rhythm falls with movement in 12 of 12. Left against right isn't clear (p 0.48) | MNE: r 0.97, and the same weak left-right difference | 3 of 72 |
| Compare (EEG) | Rare against common tones found in 3 of 4 | MNE's cluster test agrees on all 4 (p 0.002, 0.25, 0.002, 0.007 against 0.003, 0.29, 0.003, 0.007) | 0 of 12 |
| EEG cleanup | Heartbeat has the same pulse and head map across a person's recordings | ICLabel calls about 10 of 80 suggested parts brain | |
| fMRI after events | Right hand: left motor cortex. Checkerboards: visual cortex. Houses: parahippocampal, 6 of 6 scans | Nilearn: t values r 0.93 to 0.96 | 5 of 120, then 7% (single events) and 3% (blocks) of 150. Nilearn: 33% and 95% |
| fMRI connections | Stronger inside known networks, 3 of 3 people | Nilearn: r 0.95 to 0.99 | |
| EEG with fMRI | Hundreds of links at the true timing, mostly negative | | 0 of 12 wrong timings |
| Tuning | 78% of V1 neurons tuned to direction, 3% in CA1 | Same rates as straight from the file. Kruskal-Wallis agrees on 94% | 5.0% of neurons, 0 of 12 runs after adjusting |
| Spikes with brain waves | Hippocampal neurons follow 7 Hz theta | SciPy's Hilbert transform: r 0.998 to 1.0 | 5 of 96, and 3 of 96 for the wave around spikes |
| Cell types | Narrow or broad matches the authors for 87% | Their own widths: r 0.96 | |
| Machine learning | Direction read from V1 97% right, from CA1 by chance only. Rare against common tones 65 to 85% | scikit-learn: 97% and 13%, against 97% and 14% | 1 of 12 |
| Find groups | All 14 of the authors' narrow interneurons in one group, no pyramidal cells in it | | Measured on made-up data only |
| Simulation lab | Leaky cell against its formula: within one time step | Brian2: four cell types and five starters. NEURON: 72.6 against 72.7 spikes a second | |
| Exported scripts | All four tools ran them, with 8 more mixes of settings | Links r 0.96 to 0.99 | |
| Your own modules, Chart, explanations, model neuron, Python script | Worked on real EEG and neurons, and the exported script repeats the work from the file | 16 views say the same in the browser's Python as on this computer | The 5 hostile tests pass (Chrome) |

## Faults found, and fixed

- Files with big compressed blocks of LFP took over 100 seconds to open. Now 4.5, with the same numbers.
- Following rhythms in a 1.9 hour recording took over two minutes. Now 11 to 21 seconds, with the same numbers.
- 1,039 pairs in the Allen recording were said to be one neuron listed twice. 910 of them are too far apart for that, which points to shared electrical noise. The two are now told apart.
- The raster froze for 12 seconds on 77 million spikes, and Possible connections for over 100. Now 1 and 3. On recordings that dense, connections use only the first part, and say how much.
- "No alpha peak. The power there is just part of the slope" was said of a near miss. It now says no *clear* peak.
- Atlas names without a header row, as Schaefer's file has them, were refused. So were spike shapes stored as the Allen Institute does.
- A lone marker in an EEG file was chosen before a full table of events.
- A silent simulation couldn't be exported, and Brian2's single Hodgkin-Huxley cell ran 4% slow because its steps were too long.
- Find groups gave "about 6 groups" when it had only reached its limit.

## Limits seen, and not fixed

- LFP kept in a separate file (as the Allen Institute does) can't be opened yet. Neither can recordings over 5.9 hours.
- With the usual limit of 100 µV, 14 of 15 long movement trials were dropped in two people's raw EEG. The page says so, and how to change it.
- Find groups takes about 40 seconds on 1,886 neurons.
- In people who moved a lot, cleanup's suggestions took up to half of some rhythms, mostly as blinks and muscle. The page shows how much goes before you agree.
- The film in the made-up-event test causes slow brain activity of its own, which makes that test harder for both tools.
- Not tested: Firefox (its test mode wouldn't start here), Safari, real phones and tablets, and review by a scientist.
