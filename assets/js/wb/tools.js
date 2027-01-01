// Writes scripts for other tools: MNE-Python, Nilearn, Brian2 and NEURON. Pure: it turns settings into text. Each has been run in the
// version named below, on simulated examples (tests/real/scripts_from_page.py takes them out through the page). Each script lists what
// it does differently.
export const CHECKED = { mne: ['MNE-Python', '1.13.2'], nilearn: ['Nilearn', '0.14.1'], brian2: ['Brian2', '2.11.0'], neuron: ['NEURON', '9.0.2'] };
const q = (s) => JSON.stringify(String(s)), list = (a) => `[${a.map((v) => (typeof v === 'number' ? v : q(v))).join(', ')}]`, id = (n) => String(n).normalize('NFKD').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '').replace(/^(?=\d)/, 'n').slice(0, 40) || 'part', one = (t) => String(t).replace(/[\r\n]+/g, ' ').replace(/"""/g, "'''").replace(/\\/g, '/');
const top = (tool, what, need, differs) => `"""${one(what)}, in ${CHECKED[tool][0]}.

Written by NeuroBridge (https://github.com/rama-llama/Syntient).

Scripts like this one were run in ${CHECKED[tool].join(' ')}, on simulated examples. Not every mix of settings was tried, and another version may need changes.
Needs: ${need}

What will differ from NeuroBridge:
${differs.map((d) => `- ${one(d)}`).join('\n')}
"""
`;

// ------------------------------------------------------------------- EEG
// s: the settings a module uses. line: the power line's frequency, if cleanup found one. events: kinds of event, or null. title: what it's from
export function mne({ title, s, line = null, events = null, fs, spectrum = 2, simulated }) {
  const m = s.mend || {}, cut = !!s.cut, d = ['MNE designs its filters and spectra its own way, so expect small differences in height, mostly near the edges of a range.', ...(m.drop?.length ? [`${m.drop.length} independent part${m.drop.length === 1 ? ' was' : 's were'} removed in NeuroBridge. MNE splits the signal in its own way and numbers the parts differently, so you have to choose them again. The script shows them to you.`] : []), ...(m.bad?.length ? ['Bad electrodes are rebuilt from a standard head in both, but not with the same settings.'] : []), ...(events ? ['The cluster test uses its own way of saying which electrodes touch, and its own random numbers, so p values will be close but not the same.', 'The rhythms after events show the change against the baseline. NeuroBridge tests them against random moments, and MNE doesn’t do that here.'] : []), ...(s.stretch ? ['Only the chosen stretch of time is kept, cut out after filtering.'] : [])];
  return `${top('mne', `${simulated ? 'Simulated EEG' : 'EEG'}: ${title}`, 'pip install mne scikit-learn. The files beside this script', d)}
import numpy as np
import mne

raw = mne.io.read_raw_brainvision("neurobridge_eeg.vhdr", preload=True)      # as it was opened, in volts
raw.set_montage("standard_1020", match_case=False, on_missing="warn")
${m.line && line ? `\n# Power line noise, and its multiples\nraw.notch_filter(np.arange(${+line.toFixed(3)}, raw.info["sfreq"] / 2, ${+line.toFixed(3)}))\n` : ''}${m.bad?.length ? `\n# Rebuild bad electrodes from the others\nraw.info["bads"] = ${list(m.bad)}\nraw.interpolate_bads(reset_bads=True)\n` : ''}${m.drop?.length ? `\n# Take out blinks, heartbeat and the like. Look at the parts, then write their numbers in \`remove\`\nica = mne.preprocessing.ICA(n_components=0.99, random_state=1, max_iter="auto")\nica.fit(raw.copy().filter(1.0, None))\nica.plot_components()\nremove = []\nica.exclude = remove\nica.apply(raw)\n` : ''}${s.reref ? '\n# Average reference\nraw.set_eeg_reference("average")\n' : ''}${cut ? `\n# The filter that was plugged in\nraw.filter(${s.eeg_lo}, ${s.eeg_hi})\n` : ''}${s.stretch ? `\n# Only this stretch of time\nraw.crop(tmin=${s.stretch[0]}, tmax=${s.stretch[1]})\n` : ''}
# Power spectrum, in pieces of ${spectrum} seconds
spectrum = raw.compute_psd(method="welch", fmin=0.5, fmax=min(${Math.min(50, Math.floor(fs / 2))}, raw.info["sfreq"] / 2), n_fft=int(${spectrum} * raw.info["sfreq"]), n_overlap=int(${spectrum / 2} * raw.info["sfreq"]))
spectrum.plot()
${events ? `
# ---------------------------------------------------------------- after events
onset, name = [], []
with open("events.tsv", encoding="utf-8") as f:
    next(f)
    for row in f:
        a, _, kind = row.rstrip("\\n").split("\\t")
        onset.append(float(a))
        name.append(kind)
kinds = ${list(events)}
number = {k: i + 1 for i, k in enumerate(kinds)}
keep = [i for i, k in enumerate(name) if k in number${s.stretch ? ` and ${s.stretch[0]} <= onset[i] < ${s.stretch[1]}` : ''}]
samples = [int(round(onset[i] * raw.info["sfreq"])) for i in keep]
marks = np.array([[at, 0, number[name[i]]] for at, i in zip(samples, keep)])
epochs = mne.Epochs(raw, marks, event_id=number, tmin=${s.ev_win?.[0] ?? -0.2}, tmax=${s.ev_win?.[1] ?? 0.8}, baseline=${s.ev_base ? `(${s.ev_base[0]}, ${s.ev_base[1]})` : 'None'}, reject=${s.ev_reject ? `dict(eeg=${s.ev_reject}e-6)` : 'None'}, preload=True, event_repeated="drop")
print(epochs)
touching, _ = mne.channels.find_ch_adjacency(epochs.info, "eeg")
for kind in kinds:
    if kind not in epochs.event_id or len(epochs[kind]) < 5:
        continue
    epochs[kind].average().plot_joint(title=kind)
    # Does it differ from nothing, anywhere? Rows are trials, then moments, then electrodes
    x = epochs[kind].get_data(picks="eeg").transpose(0, 2, 1)
    _, clusters, p, _ = mne.stats.spatio_temporal_cluster_1samp_test(x, n_permutations=500, adjacency=touching, seed=1)
    print(kind, "clusters under 0.05:", int((p < 0.05).sum()), "smallest p:", p.min() if len(p) else None)
    freqs = np.geomspace(4, min(45, raw.info["sfreq"] / 3), 20)
    power = epochs[kind].compute_tfr(method="morlet", freqs=freqs, n_cycles=freqs / 2, average=True)
    power.apply_baseline((${s.ev_win?.[0] ?? -0.2}, 0), mode="logratio")
    power.plot_topo(title=kind)
` : ''}`;
}

// ------------------------------------------------------------------ fMRI
export function nilearn({ title, s, tr, placed, events = null, motion = false, simulated }) {
  const partial = s.kind === 'partial', d = ['NeuroBridge filters with cosine waves, and this script with a Butterworth filter, so links will be close but not the same.', ...(events ? ['Expect Nilearn to call more regions responding. On real scans with made-up events, its usual noise setting (ar1) found a false region in a third of runs, or in most runs when events came in blocks. NeuroBridge found one in 3 to 7%.'] : []), 'The region signals are the averages NeuroBridge already took. To start from the scan itself, use nilearn.maskers.NiftiLabelsMasker.', ...(s.gsr ? ['The whole-brain average is the average over regions here.'] : []), ...(events ? ['How noisy each slow wave is gets worked out differently: autocorrelation here, cosine waves in NeuroBridge. Intervals and p values will differ a little.', ...(motion ? ['Your head movement file isn’t in here. Add its columns to the design with add_regs.'] : [])] : []), ...(placed ? [] : ['The places of the regions are only a guess, so the picture of the brain is too.'])];
  return `${top('nilearn', `${simulated ? 'Simulated fMRI' : 'fMRI'}: ${title}`, 'pip install nilearn matplotlib. The files beside this script', d)}
import numpy as np
import pandas as pd
from sklearn.covariance import EmpiricalCovariance, LedoitWolf
from nilearn import plotting, signal
from nilearn.connectome import ConnectivityMeasure

TR = ${tr}
table = pd.read_csv("region_signals.tsv", sep="\\t")
places = pd.read_csv("regions.tsv", sep="\\t")
raw = table.to_numpy()${s.stretch ? `[int(round(${s.stretch[0]} / TR)):int(round(${s.stretch[1]} / TR))]` : ''}

# ----------------------------------------------------------------- connections
clean = signal.clean(raw, detrend=True, standardize="zscore_sample", low_pass=${s.hi}, high_pass=${s.lo > 0 ? s.lo : 'None'}, t_r=TR${s.gsr ? ', confounds=raw.mean(1, keepdims=True)' : ''})
measure = ConnectivityMeasure(kind="${partial ? 'partial correlation' : 'correlation'}", cov_estimator=${partial ? 'LedoitWolf(store_precision=False)' : 'EmpiricalCovariance(store_precision=False)'})
links = measure.fit_transform([clean])[0]
np.fill_diagonal(links, 0)
pd.DataFrame(links, index=table.columns, columns=table.columns).to_csv("nilearn_connectivity.csv")
plotting.plot_matrix(links, labels=list(table.columns), vmax=0.8, vmin=-0.8, reorder=True)
plotting.plot_connectome(links, places[["x", "y", "z"]].to_numpy(), edge_threshold="${100 - (s.density ?? 10)}%")
${events ? `
# ------------------------------------------------- which regions respond to events
from nilearn.glm.contrasts import compute_contrast
from nilearn.glm.first_level import make_first_level_design_matrix, run_glm

events = pd.read_csv("events.tsv", sep="\\t")
events = events[events["trial_type"].isin(${list(events)})]
whole = table.to_numpy()
design = make_first_level_design_matrix(np.arange(len(whole)) * TR, events, hrf_model="glover", drift_model="cosine", high_pass=1 / ${s.drift || 128})
percent = 100 * (whole / whole.mean(0) - 1) if (np.abs(whole.mean(0)) > 1).all() else whole
labels, estimates = run_glm(percent, design.to_numpy(), noise_model="ar1")
for kind in ${list(events)}:
    if kind not in design.columns:
        continue
    contrast = compute_contrast(labels, estimates, (design.columns == kind).astype(float), stat_type="t")
    p = contrast.p_value(baseline=0.0)
    p = 2 * np.minimum(p, 1 - p)                # Nilearn's only looks for rises. This looks both ways
    z = contrast.z_score()
    # Benjamini and Hochberg, over regions. NeuroBridge counts every region and kind together
    order = np.argsort(p)
    q = np.empty(len(p))
    q[order] = np.minimum.accumulate((p[order] * len(p) / np.arange(1, len(p) + 1))[::-1])[::-1]
    print(kind, "regions under 0.05:", [table.columns[i] for i in np.flatnonzero(q < 0.05)][:20], "largest z:", round(float(np.abs(z).max()), 1))
` : ''}
plotting.show()
`;
}

// ------------------------------------------------------ simulations: Brian2
const CELLS = {
  lif: (p, I) => [`dv/dt = (gL*(EL - v) + ${I})/C : volt (unless refractory)`, 'v > VT', 'v = Vr'],
  adex: (p, I) => [`dv/dt = (gL*(EL - v) + gL*DT*exp(clip((v - VT)/DT, -100, 30)) - w + ${I})/C : volt (unless refractory)\ndw/dt = (a*(v - EL) - w)/tw : amp`, 'v > top', 'v = Vr; w += b'],
  izh: (p, I) => [`dv/dt = (k*(v - vr)*(v - vt) - u + ${I})/C : volt (unless refractory)\ndu/dt = a*(b*(v - vr) - u) : amp`, 'v > top', 'v = Vr; u += d'],
  hh: (p, I) => [`dv/dt = (gL*(EL - v) + gNa*m**3*h*(ENa - v) + gK*n**4*(EK - v) + ${I})/C : volt
dm/dt = alpha_m*(1 - m) - beta_m*m : 1
dh/dt = alpha_h*(1 - h) - beta_h*h : 1
dn/dt = alpha_n*(1 - n) - beta_n*n : 1
alpha_m = 1/exprel(-(v + 40*mV)/(10*mV))/ms : Hz
beta_m = 4*exp(-(v + 65*mV)/(18*mV))/ms : Hz
alpha_h = 0.07*exp(-(v + 65*mV)/(20*mV))/ms : Hz
beta_h = 1/(1 + exp(-(v + 35*mV)/(10*mV)))/ms : Hz
alpha_n = 0.1/exprel(-(v + 55*mV)/(10*mV))/ms : Hz
beta_n = 0.125*exp(-(v + 65*mV)/(80*mV))/ms : Hz`, 'v > 0*mV', ''],
};
const UNIT = { C: 'pF', gL: 'nS', gNa: 'nS', gK: 'nS', EL: 'mV', VT: 'mV', Vr: 'mV', ENa: 'mV', EK: 'mV', DT: 'mV', top: 'mV', vr: 'mV', vt: 'mV', tw: 'ms', ref: 'ms', k: 'nS/mV' }, UNITS = { adex: { a: 'nS', b: 'pA' }, izh: { a: '/ms', b: 'nS', d: 'pA' } };
const unit = (model, k, v) => { const u = UNITS[model]?.[k] || UNIT[k]; return u === '/ms' ? `${v}/ms` : u ? `${v}*${u}` : String(v); };
// plan: from lab.js. rates: what NeuroBridge got for each group. trials: when each step came and how strong it was, or null
export function brian2({ title, plan, rates = [], trials = null }) {
  const steps = plan.drives.filter((d) => d.kind === 'steps'), d = ['Random numbers differ, so no spike will match one for one. Compare firing rates, how irregular the spikes are, and any rhythm.', 'Each neuron’s connections are drawn again with the same chance.', ...(plan.drives.some((k) => k.kind === 'noisy') ? ['Noisy currents are worked out with plain Euler steps, so keep the time step small.'] : []), ...(steps.length > 1 || (steps.length && !trials) ? ['The order of the steps is drawn again.'] : [])], names = plan.groups.map((g, i) => `${id(g.name)}_${i}`), out = [];
  plan.groups.forEach((g, i) => {
    const n = names[i], cur = [], lines = [], extra = {}, code = []; let noisy = false; const ds = plan.drives.map((x, k) => [x, k]).filter(([x]) => x.to === i), ss = plan.synapses.map((x, k) => [x, k]).filter(([x]) => x.post === i);
    for (const [x, k] of ds) { const p = x.set; if (x.kind === 'steady') { extra[`I${k}`] = `${p.mean}*pA`; cur.push(`I${k}`); } else if (x.kind === 'noisy') { noisy = true; lines.push(`dn${k}/dt = -n${k}/tn${k} + sn${k}*sqrt(2/tn${k})*xi_${k} : amp`); Object.assign(extra, { [`tn${k}`]: `${p.tau}*ms`, [`sn${k}`]: `${p.sd}*pA`, [`I${k}`]: `${p.mean}*pA` }); cur.push(`I${k} + n${k}`); } else if (x.kind === 'spikes') { lines.push(`dp${k}/dt = -p${k}/tp${k} : siemens`); Object.assign(extra, { [`tp${k}`]: `${p.tau}*ms`, [`Ep${k}`]: `${p.E}*mV` }); cur.push(`p${k}*(Ep${k} - v)`); code.push(`input_${k} = PoissonInput(${n}, "p${k}", N=1, rate=${p.rate}*Hz, weight=${p.weight}*nS)`); } else if (x.kind === 'rhythm') { Object.assign(extra, { [`I${k}`]: `${p.mean}*pA`, [`A${k}`]: `${p.size}*pA`, [`f${k}`]: `${p.hz}*Hz` }); cur.push(`I${k} + A${k}*sin(2*pi*f${k}*t)`); } else { cur.push(`steps_${k}(t)`); extra[`steps_${k}`] = `steps_${k}`; } }
    for (const [x, k] of ss) { lines.push(`dg${k}/dt = -g${k}/ts${k} : siemens`); Object.assign(extra, { [`ts${k}`]: `${x.set.tau}*ms`, [`Es${k}`]: `${x.set.E}*mV` }); cur.push(`g${k}*(Es${k} - v)`); }
    const [eq, spike, reset] = CELLS[g.model](g.set, cur.join(' + ') || '0*pA'), named = Object.entries(g.set).filter(([k]) => k !== 'ref').map(([k, v]) => `${k}=${unit(g.model, k, v)}`).concat(Object.entries(extra).map(([k, v]) => `${k}=${v}`));
    out.push(`# ${one(g.name)}\n${n} = NeuronGroup(${g.n}, """\n${[eq, ...lines].join('\n')}\n""", threshold="${spike}"${reset ? `, reset="${reset}"` : ''}, refractory=${g.model === 'hh' ? '"v > 0*mV"' : `${g.set.ref}*ms`}, method="${noisy ? 'euler' : g.model === 'izh' || g.model === 'adex' ? 'euler' : 'exponential_euler'}", namespace=dict(${named.join(', ')}))\n${n}.v = ${g.model === 'hh' ? '-65*mV' : unit(g.model, g.model === 'izh' ? 'vr' : 'EL', g.set[g.model === 'izh' ? 'vr' : 'EL'])}${g.model === 'hh' ? `\n${n}.m, ${n}.h, ${n}.n = 0.0529, 0.5961, 0.3177` : ''}\n${code.map((c) => `${c}\n`).join('')}`);
  });
  const links = plan.synapses.map((x, k) => { const p = x.set, a = names[x.pre], b = names[x.post], same = x.pre === x.post; let model = '', pre = `g${k}_post += w${k}`, post = '', init = '', ns = `w${k}=${p.weight}*nS`; if (p.change === 1) { model = `${p.fac > 0 ? `du/dt = -u/tf : 1 (event-driven)\n` : ''}dx/dt = (1 - x)/tr : 1 (event-driven)`; pre = p.fac > 0 ? `u += U*(1 - u); x_used = u*x; x -= x_used; g${k}_post += w${k}*x_used` : `x_used = U*x; x -= x_used; g${k}_post += w${k}*x_used`; ns += `, U=${p.U}, tr=${p.rec}*ms${p.fac > 0 ? `, tf=${p.fac}*ms` : ''}`; init = `links_${k}.x = 1\n`; } if (p.change === 2) { model = 'w : siemens\ndcame/dt = -came/tup : 1 (event-driven)\ndfired/dt = -fired/tdown : 1 (event-driven)'; pre = `g${k}_post += w; w = clip(w - down*most*fired, 0*nS, most); came += 1`; post = 'w = clip(w + up*most*came, 0*nS, most); fired += 1'; ns = `most=${p.most}*nS, up=${p.up}, down=${p.down}, tup=${p.tup}*ms, tdown=${p.tdown}*ms`; init = `links_${k}.w = ${p.weight}*nS\n`; }
    return `links_${k} = Synapses(${a}, ${b}, model="""${model}""", on_pre="${pre}"${post ? `, on_post="${post}"` : ''}, delay=${p.delay}*ms, method="${p.change ? 'exact' : 'euler'}", namespace=dict(${ns}))\nlinks_${k}.connect(${same ? 'condition="i != j", ' : ''}p=${p.p})\n${init}`; });
  const arrays = steps.map((x) => { const k = plan.drives.indexOf(x), p = x.set; return trials ? `# When each step came, and how strong it was\nwhen = ${list(trials.map(([t]) => +t.toFixed(4)))}\nstrong = ${list(trials.map(([, v]) => v))}\nsteps_${k}_values = np.full(int(round(${plan.seconds} * 1000)), ${p.base}.0 if ${Number.isInteger(p.base) ? 'True' : 'False'} else ${p.base}, float)\nfor a, v in zip(when, strong):\n    steps_${k}_values[int(round(a * 1000)):int(round(a * 1000)) + ${Math.round(p.on)}] = v\nsteps_${k} = TimedArray(steps_${k}_values * pA, dt=1*ms)\n` : `rng = np.random.default_rng(${plan.seed})\nsteps_${k}_values = np.full(int(round(${plan.seconds} * 1000)), float(${p.base}))\nfor i in range(int(${plan.seconds} * 1000 // ${p.every})):\n    if i % ${p.levels} == 0:\n        order = rng.permutation(${p.levels})\n    a = int(i * ${p.every} + ${(p.every - p.on) / 2})\n    steps_${k}_values[a:a + ${Math.round(p.on)}] = ${p.base} + (${p.top} - ${p.base}) * (order[i % ${p.levels}] + 1) / ${p.levels}\nsteps_${k} = TimedArray(steps_${k}_values * pA, dt=1*ms)\n`; });
  return `${top('brian2', `A simulation: ${title}`, 'pip install brian2', d)}
from brian2 import *
import numpy as np

prefs.codegen.target = "numpy"      # slower, but needs no compiler. Take this out to use one
defaultclock.dt = ${plan.groups.some((g) => g.model === 'hh') ? Math.min(plan.dt, plan.drives.some((x) => x.kind === 'noisy') ? 0.01 : 0.025) : plan.dt}*ms
seed(${plan.seed})

${arrays.join('\n')}${arrays.length ? '\n' : ''}${out.join('\n')}
${links.join('\n')}
${names.map((n) => `spikes_${n} = SpikeMonitor(${n})`).join('\n')}
net = Network(collect())
net.run(${plan.seconds}*second, report="text")

# NeuroBridge got: ${plan.groups.map((g, i) => `${one(g.name)} ${rates[i] === undefined ? '?' : rates[i].toFixed(1)}`).join(', ')} spikes a second for each neuron
${names.map((n, i) => `print(${q(plan.groups[i].name)}, round(spikes_${n}.num_spikes / ${plan.groups[i].n} / ${plan.seconds}, 1), "spikes a second each")`).join('\n')}
${names.map((n, i) => `plot(spikes_${n}.t/second, spikes_${n}.i + ${plan.groups.slice(0, i).reduce((s, g) => s + g.n, 0)}, ".", markersize=1)`).join('\n')}
xlabel("seconds")
ylabel("neuron")
show()
`;
}

// ------------------------------------------------------ simulations: NEURON
// Only Hodgkin-Huxley neurons: NEURON has their channels built in, and its simple cells work differently
export const forNeuron = (plan) => plan?.groups.some((g) => g.model === 'hh');
export function neuron({ title, plan, rates = [], trials = null }) {
  const can = plan.groups.map((g) => g.model === 'hh'), out = plan.groups.filter((_, i) => !can[i]), lost = plan.synapses.filter((s) => !can[s.pre] || !can[s.post]).length, odd = plan.synapses.filter((s) => can[s.pre] && can[s.post] && s.set.change).length, d = ['NEURON steps through the equations its own way, so spikes shift by a fraction of a millisecond.', 'Random numbers differ, so noisy inputs and connections are drawn again.', ...(out.length ? [`Left out: ${out.map((g) => g.name).join(', ')}. Only Hodgkin-Huxley neurons are carried over, because NEURON’s built-in simple cells work differently from NeuroBridge’s.`] : []), ...(lost ? [`${lost} synapse${lost === 1 ? '' : 's'} to or from those neurons ${lost === 1 ? 'is' : 'are'} left out too.`] : []), ...(odd ? [`${odd} synapse${odd === 1 ? '' : 's'} that tire${odd === 1 ? 's' : ''}, build${odd === 1 ? 's' : ''} up or learn${odd === 1 ? 's' : ''} keep${odd === 1 ? 's' : ''} a fixed strength here. NEURON needs an extra compiled file for that.`] : [])], name = (i) => `cells_${i}`;
  const groups = plan.groups.map((g, i) => !can[i] ? '' : `# ${one(g.name)}\n${name(i)} = [make_cell(C=${g.set.C}, gNa=${g.set.gNa}, gK=${g.set.gK}, gL=${g.set.gL}, ENa=${g.set.ENa}, EK=${g.set.EK}, EL=${g.set.EL}) for _ in range(${g.n})]\n`).filter(Boolean), drives = plan.drives.map((x, k) => { if (!can[x.to]) return ''; const p = x.set, c = name(x.to), play = (v) => `    play(cell, ${v})\n`; if (x.kind === 'steady') return `# Steady current\nfor cell in ${c}:\n    clamp = h.IClamp(cell(0.5))\n    clamp.delay, clamp.dur, clamp.amp = 0, 1e9, ${p.mean} * 1e-3       # nA\n    keep.append(clamp)\n`; if (x.kind === 'spikes') return `# Random spikes\nfor cell in ${c}:\n    source, end = h.NetStim(), h.ExpSyn(cell(0.5))\n    source.interval, source.number, source.start, source.noise = ${1000 / Math.max(p.rate, 1e-6)}, 1e9, 0, 1\n    end.tau, end.e = ${p.tau}, ${p.E}\n    wire = h.NetCon(source, end)\n    wire.weight[0], wire.delay = ${p.weight} * 1e-3, 0.1               # µS\n    keep += [source, end, wire]\n`; if (x.kind === 'noisy') return `# Noisy current, different for each neuron\nfor cell in ${c}:\n    x, hold = np.zeros(len(times)), np.exp(-DT / ${p.tau})\n    kick = rng.normal(size=len(times)) * ${p.sd} * np.sqrt(1 - hold * hold)\n    for i in range(1, len(times)):\n        x[i] = x[i - 1] * hold + kick[i]\n${play(`${p.mean} + x`)}`; if (x.kind === 'rhythm') return `# Rhythm\nfor cell in ${c}:\n${play(`${p.mean} + ${p.size} * np.sin(2 * np.pi * ${p.hz} * times / 1000)`)}`; return `# Steps\nsteps = np.full(len(times), float(${p.base}))\nfor a, v in ${trials ? `[${trials.map(([t, v]) => `(${+(t * 1000).toFixed(2)}, ${v})`).join(', ')}]` : `[(i * ${p.every} + ${(p.every - p.on) / 2}, ${p.base} + (${p.top} - ${p.base}) * (rng.integers(${p.levels}) + 1) / ${p.levels}) for i in range(int(SECONDS * 1000 // ${p.every}))]`}:\n    steps[(times >= a) & (times < a + ${p.on})] = v\nfor cell in ${c}:\n${play('steps')}`; }).filter(Boolean), syn = plan.synapses.map((x) => !can[x.pre] || !can[x.post] ? '' : `# ${one(plan.groups[x.pre].name)} to ${one(plan.groups[x.post].name)}\nconnect(${name(x.pre)}, ${name(x.post)}, p=${x.set.p}, weight=${x.set.weight}, delay=${x.set.delay}, tau=${x.set.tau}, e=${x.set.E})\n`).filter(Boolean);
  return `${top('neuron', `A simulation: ${title}`, 'pip install neuron matplotlib', d)}
import numpy as np
from neuron import h

h.load_file("stdrun.hoc")
h.celsius = 6.3
SECONDS, DT = ${plan.seconds}, ${Math.min(plan.dt, 0.025)}
h.dt, h.steps_per_ms = DT, 1 / DT
rng = np.random.default_rng(${plan.seed})
times, keep = np.arange(0, SECONDS * 1000, 0.1), []


def make_cell(C, gNa, gK, gL, ENa, EK, EL):
    """One round cell. Its size comes from its capacitance (pF), at 1 microfarad for each square centimetre."""
    cell = h.Section(name="soma")
    area = C * 1e-6                                     # square centimetres
    cell.L = cell.diam = np.sqrt(area * 1e8 / np.pi)    # micrometres
    cell.cm, cell.nseg = 1, 1
    cell.insert("hh")
    cell.ena, cell.ek = ENa, EK
    for part in cell:
        part.hh.gnabar, part.hh.gkbar, part.hh.gl, part.hh.el = gNa * 1e-9 / area, gK * 1e-9 / area, gL * 1e-9 / area, EL
    return cell


def play(cell, pA):
    """A current that changes, in picoamps, one value every 0.1 ms."""
    clamp = h.IClamp(cell(0.5))
    clamp.delay, clamp.dur = 0, 1e9
    values, at = h.Vector(np.broadcast_to(pA, len(times)) * 1e-3), h.Vector(times)
    values.play(clamp._ref_amp, at, True)
    keep.extend([clamp, values, at])


def connect(pre, post, p, weight, delay, tau, e):
    """The same fading conductance as in NeuroBridge. weight: nS."""
    for b in post:
        end = h.ExpSyn(b(0.5))
        end.tau, end.e = tau, e
        keep.append(end)
        for a in pre:
            if a is not b and rng.random() < p:
                wire = h.NetCon(a(0.5)._ref_v, end, sec=a)
                wire.threshold, wire.delay, wire.weight[0] = 0, delay, weight * 1e-3
                keep.append(wire)


${groups.join('\n')}
${drives.join('\n')}
${syn.join('\n')}
def watch(cells):
    out = []
    for cell in cells:
        wire, when = h.NetCon(cell(0.5)._ref_v, None, sec=cell), h.Vector()
        wire.threshold = 0
        wire.record(when)
        keep.append(wire)
        out.append(when)
    return out


spikes = {${plan.groups.map((g, i) => (can[i] ? `${q(g.name)}: watch(${name(i)})` : '')).filter(Boolean).join(', ')}}
volts, clock = h.Vector().record(${name(can.indexOf(true))}[0](0.5)._ref_v), h.Vector().record(h._ref_t)
h.finitialize(-65)
h.continuerun(SECONDS * 1000)

# NeuroBridge got: ${plan.groups.map((g, i) => (can[i] ? `${one(g.name)} ${rates[i] === undefined ? '?' : rates[i].toFixed(1)}` : '')).filter(Boolean).join(', ')} spikes a second for each neuron
for name, found in spikes.items():
    print(name, round(sum(len(v) for v in found) / len(found) / SECONDS, 1), "spikes a second each")

import matplotlib.pyplot as plt
plt.plot(np.array(clock), np.array(volts))
plt.xlabel("ms")
plt.ylabel("mV")
plt.show()
`;
}
