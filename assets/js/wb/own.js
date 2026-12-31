// Rules for modules people write themselves and for charts: what can go in and out, checking what was saved, and the examples.
// Pure: nothing here runs any code or touches the page. The code itself only ever runs in the sandbox (sandbox.js).
export const MOST = { code: 20000, ins: 4, outs: 4, seconds: 60 };
// What a module can take in. kind: the cable. as: what the code gets
export const TAKES = {
  spikes: { t: 'Spikes of one neuron', kind: 'spikes', as: 'when it fired, in seconds: one list of numbers' },
  trains: { t: 'Spikes of every neuron', kind: 'spikes', as: 'a list with one list of spike times (seconds) for each neuron' },
  trials: { t: 'Trials', kind: 'trials', as: '["start"], ["stop"] in seconds, ["kind"] for each trial, and ["names"] of the kinds' },
  fmri: { t: 'fMRI signal', kind: 'fmri', as: '["signal"] of one region, and ["step"], the seconds between images' },
  eeg: { t: 'EEG signal', kind: 'eeg', as: '["signal"] of one electrode in µV, and ["rate"], samples a second' },
  numbers: { t: 'Numbers from a module', kind: 'res1', as: '["a column"] for each column, or a grid with rows and columns' },
};
export const MAKES = { columns: { t: 'Columns', as: 'a dictionary of lists with the same length, such as {"time": t, "rate": r}' }, number: { t: 'One number', as: 'a number' }, grid: { t: 'Grid', as: 'a NumPy array with rows and columns' } };
const WORDS = new Set('False None True and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield np'.split(' '));
export const nameOk = (n) => typeof n === 'string' && /^[A-Za-z_][A-Za-z0-9_]{0,29}$/.test(n) && !WORDS.has(n);
const pairs = (l, most, kinds) => Array.isArray(l) && l.length <= most && l.every((p) => Array.isArray(p) && p.length === 2 && nameOk(p[0]) && Object.hasOwn(kinds, p[1]));
// A module as it was saved, or null if any of it is odd
export function cleanOwn(v) {
  if (!v || typeof v !== 'object' || Array.isArray(v) || Object.keys(v).some((k) => !['code', 'ins', 'outs', 'seconds'].includes(k)) || typeof v.code !== 'string' || v.code.length > MOST.code || !pairs(v.ins, MOST.ins, TAKES) || !pairs(v.outs, MOST.outs, MAKES)) return null;
  const all = [...v.ins, ...v.outs].map(([n]) => n); if (new Set(all).size < all.length || !v.outs.length) return null; for (const k of ['spikes', 'trials', 'fmri', 'eeg']) if (v.ins.filter(([, t]) => TAKES[t].kind === k && k !== 'spikes').length > 1) return null;
  if (v.seconds !== undefined && ![5, 10, 30, 60].includes(v.seconds)) return null; return { code: v.code, ins: v.ins.map((p) => [...p]), outs: v.outs.map((p) => [...p]), ...(v.seconds && { seconds: v.seconds }) };
}
export const FORMS = { line: 'Line', dots: 'Dots', bars: 'Bars', hist: 'How values spread', heat: 'Heat map' };
const col = (v) => typeof v === 'string' && !!v && v.length <= 60;
export function cleanChart(v) { if (!v || typeof v !== 'object' || Array.isArray(v) || Object.entries(v).some(([k, x]) => !(k === 'form' ? Object.hasOwn(FORMS, x) : ['x', 'y', 'by'].includes(k) && col(x)))) return null; return { ...v }; }
export const cleanPicks = (v) => { if (!v || typeof v !== 'object' || Array.isArray(v)) return null; const e = Object.entries(v); return e.length <= 4 && e.every(([k, n]) => /^num[1-4]$/.test(k) && Number.isInteger(n) && n >= 1 && n <= 4) ? { ...v } : null; };
// Which port each input uses. Numbers have ports of their own, in order
export function portsFor(ins) { let n = 0; const out = []; for (const [name, t] of ins || []) { const k = TAKES[t].kind, id = k === 'res1' ? `num${++n}` : k; if (!out.some((p) => p.id === id)) out.push({ id, name }); } return out; }
export const portOf = (ins, name) => { let n = 0; for (const [m, t] of ins) { const k = TAKES[t].kind, id = k === 'res1' ? `num${++n}` : k; if (m === name) return id; } return null; };
// A fingerprint of exactly what was approved: the code, and what it's given
export async function mark(own) { const b = new TextEncoder().encode(JSON.stringify([own.code, own.ins, own.outs])); return [...new Uint8Array(await crypto.subtle.digest('SHA-256', b))].map((x) => x.toString(16).padStart(2, '0')).join(''); }

const E = (name, about, ins, outs, code, needs) => ({ name, about, needs, own: { code, ins, outs } });
export const EXAMPLES = [
  E('Numbers of your own', 'A random walk. It needs nothing plugged in.', [], [['walk', 'columns']], `# Make 1,000 steps, each a little up or down, and add them up.
rng = np.random.default_rng(1)      # 1 sets the luck: the same number gives the same walk
steps = rng.normal(size=1000)

# An output is a variable with the name you gave it. Columns are lists of the same length.
walk = {"step": np.arange(1000), "height": np.cumsum(steps)}
print("It ended at", round(walk["height"][-1], 1))
`),
  E('How regular is a neuron?', 'Compares each gap between spikes with the one before it.', [['spikes', 'spikes']], [['gaps', 'columns'], ['regular', 'number']], `# spikes: when the neuron fired, in seconds.
gap = np.diff(spikes) * 1000                    # the time between spikes, in ms

# Each gap beside the one before it. Bursts show up as a cloud near the corner.
gaps = {"this gap": gap[1:], "the gap before": gap[:-1]}

# CV2: 0 is a clock, and about 1 is random. It isn't fooled by slow changes in rate.
regular = np.mean(2 * np.abs(gap[1:] - gap[:-1]) / (gap[1:] + gap[:-1]))
print("CV2 is", round(regular, 2))
`, 'spikes'),
  E('Do counts vary like chance?', 'The Fano factor of every neuron, from counts in one-second pieces.', [['trains', 'trains']], [['table', 'columns']], `# trains: one list of spike times for each neuron.
end = max(t[-1] for t in trains if len(t))
edges = np.arange(0, end, 1.0)                  # one-second pieces

rate, fano = [], []
for t in trains:
    n = np.histogram(t, edges)[0]               # spikes in each piece
    rate.append(n.mean())
    fano.append(n.var() / n.mean() if n.mean() else np.nan)

# A Fano factor of 1 is what pure chance gives. Drift and bursts push it up.
table = {"spikes per second": rate, "Fano factor": fano}
`, 'spikes'),
  E('How soon does it respond?', 'When the first spike comes after each trial starts.', [['spikes', 'spikes'], ['trials', 'trials']], [['first', 'columns'], ['typical', 'number']], `# trials["start"]: when each trial began, in seconds. trials["kind"]: which kind it was.
wait, kind = [], []
for start, k in zip(trials["start"], trials["kind"]):
    after = spikes[spikes > start]
    if len(after) and after[0] - start < 0.5:   # look up to half a second ahead
        wait.append((after[0] - start) * 1000)
        kind.append(k)

first = {"ms to the first spike": wait, "kind of trial": kind}
typical = np.median(wait)
print(len(wait), "trials had a spike in time")
`, 'trials'),
  E('How strong is alpha, second by second?', 'The size of the 8 to 12 Hz rhythm at one electrode.', [['eeg', 'eeg']], [['alpha', 'columns']], `# eeg["signal"]: microvolts at one electrode. eeg["rate"]: samples a second.
x, rate = eeg["signal"], eeg["rate"]
n = int(rate * 2)                               # two-second pieces
size, time = [], []

for start in range(0, len(x) - n, n // 2):
    piece = x[start:start + n] * np.hanning(n)  # fade the ends, so they don't add false frequencies
    power = np.abs(np.fft.rfft(piece)) ** 2
    f = np.fft.rfftfreq(n, 1 / rate)
    size.append(np.sqrt(power[(f >= 8) & (f <= 12)].sum()))
    time.append((start + n / 2) / rate)

alpha = {"time (s)": time, "alpha (any scale)": np.array(size) / np.median(size)}
`, 'eeg'),
  E('How long does a region remember?', 'How much an fMRI signal is like itself a little later.', [['fmri', 'fmri']], [['memory', 'columns']], `# fmri["signal"]: one region over time. fmri["step"]: seconds between images.
x = fmri["signal"] - np.mean(fmri["signal"])
lags = np.arange(0, 25)

# Slide the signal along itself. 1 means the same, and 0 means nothing in common.
alike = [np.mean(x[:len(x) - k] * x[k:]) / np.mean(x * x) for k in lags]
memory = {"seconds later": lags * fmri["step"], "how alike": alike}
`, 'fmri'),
];
export const BLANK = { code: '# Your inputs are variables with the names above. Make each output a variable too.\n# NumPy is ready as np. Press Run to try it.\n\nresult = {"x": np.arange(10), "y": np.arange(10) ** 2}\n', ins: [], outs: [['result', 'columns']] };
