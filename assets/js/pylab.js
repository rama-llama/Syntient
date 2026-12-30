// In-browser Python lab (Pyodide + NumPy). Python only downloads on the first run.
import { Plot } from './plot.js';
import { loadCode, saveCode, previousCode, dropPreviousCode } from './progress.js';

const PYODIDE_URL = 'https://cdn.jsdelivr.net/pyodide/v314.0.8/full/';
const LESSON = 'lif';

export const STARTER = `import numpy as np

def simulate_lif(I, dt, tau, R, E_L, V_th, V_reset, t_ref):
    """Simulate a leaky integrate-and-fire neuron with forward Euler.

    I       : array of input current, one value per time step (nA)
    dt      : time step (ms)
    returns : V, an array of voltages (mV), and spikes, a list of spike times (ms)
    """
    n = len(I)
    V = np.zeros(n)
    V[0] = E_L
    spikes = []
    ref_steps = int(round(t_ref / dt))   # how many steps the refractory period lasts
    ref_left = 0                          # steps left in the current refractory period

    for k in range(n - 1):
        if ref_left > 0:                  # still refractory: hold at reset
            V[k + 1] = V_reset
            ref_left -= 1
            continue

        # TODO 1: one Euler step of   tau * dV/dt = -(V - E_L) + R * I
        #         using V[k] and I[k]. Store the result in v.
        v = V[k]                          # <- replace this line

        # TODO 2: if v has reached V_th:
        #         record the spike time (k + 1) * dt in spikes,
        #         set v to V_reset, and set ref_left to ref_steps.

        V[k + 1] = v

    return V, spikes


# Try it: 200 ms of constant 2 nA input
I = np.full(2001, 2.0)
V, spikes = simulate_lif(I, dt=0.1, tau=10.0, R=10.0, E_L=-65.0,
                         V_th=-50.0, V_reset=-65.0, t_ref=2.0)
print(f"{len(spikes)} spikes. First three at {spikes[:3]} ms")
`;

const SOLUTION = STARTER
  .replace(`        v = V[k]                          # <- replace this line`,
    `        v = V[k] + dt / tau * (-(V[k] - E_L) + R * I[k])`)
  .replace(`        #         set v to V_reset, and set ref_left to ref_steps.
`, `        #         set v to V_reset, and set ref_left to ref_steps.
        if v >= V_th:
            spikes.append((k + 1) * dt)
            v = V_reset
            ref_left = ref_steps
`);

// Two test cases: the defaults, and different parameters with a step input (so answers can't be hard-coded).
const CASES = [
  { name: 'default neuron, constant 2 nA', T: 200, input: { kind: 'constant', I0: 2 },
    p: { dt: 0.1, tau: 10, R: 10, EL: -65, Vth: -50, Vreset: -65, tref: 2 } },
  { name: 'τ = 5 ms, reset −70 mV, t_ref 4 ms, 3 nA step from 50 to 150 ms', T: 200, input: { kind: 'step', I0: 3, tOn: 50, tOff: 150 },
    p: { dt: 0.1, tau: 5, R: 10, EL: -65, Vth: -50, Vreset: -70, tref: 4 } },
];

function harness(c, i) {
  return `
_I${i} = np.array(${JSON.stringify(Array.from(c.I))}, dtype=float)
_V${i}, _s${i} = simulate_lif(_I${i}, dt=${c.p.dt}, tau=${c.p.tau}, R=${c.p.R}, E_L=${c.p.EL}, V_th=${c.p.Vth}, V_reset=${c.p.Vreset}, t_ref=${c.p.tref})
_res${i} = {"V": [float(x) for x in np.asarray(_V${i}).ravel()], "spikes": [float(s) for s in _s${i}]}
`;
}

export function initPythonLab({ onPass, reference, makeInput, css }) {
  const code = document.getElementById('py-code');
  const run = document.getElementById('py-run');
  const status = document.getElementById('py-status');
  const out = document.getElementById('py-out');
  const results = document.getElementById('py-results');
  code.value = loadCode(LESSON) || STARTER;
  code.addEventListener('input', () => saveCode(LESSON, code.value));

  // Signing in can bring code from another computer. If this browser had different code, offer it back.
  const other = document.getElementById('py-other');
  const showSaved = () => {
    const text = loadCode(LESSON) || STARTER;
    if (text !== code.value) code.value = text;
    other.hidden = previousCode(LESSON) === null;
  };
  document.addEventListener('progress-change', (e) => { if (e.detail?.source === 'sync') showSaved(); });
  showSaved();
  other.addEventListener('click', () => {
    const text = previousCode(LESSON);
    if (text === null) return;
    dropPreviousCode(LESSON);
    code.value = text; code.dispatchEvent(new Event('input'));
    other.hidden = true;
    status.textContent = 'Brought back the code this browser had before you signed in.';
  });
  code.addEventListener('keydown', (e) => {
    if (e.key === 'Tab' && !e.shiftKey) { // indent with 4 spaces; Shift+Tab or Esc then Tab leaves the editor
      e.preventDefault();
      const s = code.selectionStart, en = code.selectionEnd;
      code.setRangeText('    ', s, en, 'end');
      code.dispatchEvent(new Event('input'));
    }
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') run.click();
  });
  document.getElementById('py-reset').addEventListener('click', () => {
    code.value = STARTER; code.dispatchEvent(new Event('input'));
  });
  document.getElementById('py-solution').addEventListener('click', () => {
    code.value = SOLUTION; code.dispatchEvent(new Event('input'));
    status.textContent = 'Solution loaded. Read each line and make sure you could have written it.';
  });

  let pyodide = null;
  let plot = null;

  async function ensurePython() {
    if (pyodide) return pyodide;
    status.textContent = 'Downloading Python and NumPy (first run only)…';
    if (!window.loadPyodide) {
      await new Promise((res, rej) => {
        const s = document.createElement('script');
        s.src = PYODIDE_URL + 'pyodide.js';
        s.onload = res;
        s.onerror = () => rej(new Error('Python could not be downloaded. Check your internet connection, or whether your school network blocks cdn.jsdelivr.net.'));
        document.head.append(s);
      });
    }
    pyodide = await window.loadPyodide({ indexURL: PYODIDE_URL });
    await pyodide.loadPackage('numpy');
    return pyodide;
  }

  run.addEventListener('click', async () => {
    run.disabled = true;
    results.innerHTML = '';
    out.textContent = '';
    const log = (s) => { out.textContent += s + '\n'; };
    try {
      const py = await ensurePython();
      status.textContent = 'Running…';
      py.setStdout({ batched: log });
      py.setStderr({ batched: log });
      await py.runPythonAsync(code.value);
      const cases = CASES.map((c) => ({ ...c, I: makeInput(c.input, c.T, c.p.dt) }));
      const got = [];
      for (let i = 0; i < cases.length; i++) {
        await py.runPythonAsync(harness(cases[i], i));
        const r = py.globals.get(`_res${i}`);
        got.push(r.toJs({ dict_converter: Object.fromEntries }));
        r.destroy?.();
      }
      grade(cases, got);
      status.textContent = '';
    } catch (err) {
      const msg = String(err.message || err);
      log(msg.includes('Traceback') ? msg.slice(msg.indexOf('Traceback')) : msg);
      status.textContent = msg.includes('NameError') && msg.includes('simulate_lif')
        ? 'Keep the function named simulate_lif so the tests can find it.'
        : 'Python stopped with an error. The last line of the output says what went wrong.';
    } finally {
      run.disabled = false;
    }
  });

  function grade(cases, got) {
    const rows = [];
    let allPass = true;
    const add = (ok, text) => { allPass = allPass && ok; rows.push(`<div class="check ${ok ? 'ok' : 'fail'}"><span>${text}</span></div>`); };
    cases.forEach((c, i) => {
      const ref = reference({ ...c.p, T: c.T, sigma: 0 }, c.I);
      const g = got[i];
      const V = g.V, sp = g.spikes;
      if (V.length !== ref.V.length) { add(false, `<b>${c.name}:</b> V has ${V.length} values but should have one per time step (${ref.V.length}).`); return; }
      const firstSpikeIdx = ref.spikes.length ? Math.round(ref.spikes[0] / c.p.dt) : ref.V.length;
      let maxDiff = 0;
      for (let k = 0; k < firstSpikeIdx; k++) maxDiff = Math.max(maxDiff, Math.abs(V[k] - ref.V[k]));
      const flat = V.slice(0, Math.min(50, V.length)).every((x) => x === V[0]);
      if (flat && c.input.kind === 'constant') add(false, `<b>${c.name}:</b> V never changes. TODO 1 still has the placeholder <code>v = V[k]</code>.`);
      else if (maxDiff > 1e-6) add(false, `<b>${c.name}:</b> the voltage before the first spike is off by up to ${maxDiff.toFixed(3)} mV. Check the Euler step in TODO 1: dt / tau times (−(V[k] − E_L) + R·I[k]).`);
      else add(true, `<b>${c.name}:</b> the Euler step matches.`);
      if (sp.length !== ref.spikes.length) {
        add(false, `<b>${c.name}:</b> ${sp.length} spikes, expected ${ref.spikes.length}. ${sp.length === 0 ? 'TODO 2 needs to record spikes and reset.' : 'Check the reset and the refractory countdown in TODO 2.'}`);
      } else {
        const worst = sp.reduce((m, s, j) => Math.max(m, Math.abs(s - ref.spikes[j])), 0);
        add(worst <= c.p.dt + 1e-9, worst <= c.p.dt + 1e-9
          ? `<b>${c.name}:</b> all ${sp.length} spike times match.`
          : `<b>${c.name}:</b> right number of spikes, but times are off by up to ${worst.toFixed(2)} ms. Record (k + 1) * dt.`);
      }
    });
    if (allPass) rows.push(`<div class="check ok"><span><b>All tests pass.</b> You've written a spiking-neuron simulator. Your trace (orange) is drawn over the reference (blue) below.</span></div>`);
    results.innerHTML = rows.join('');
    if (allPass) onPass();

    // draw case 1
    const c = cases[0];
    const ref = reference({ ...c.p, T: c.T, sigma: 0 }, c.I);
    const t = Array.from(ref.t);
    if (!plot) plot = new Plot(document.getElementById('py-plot'), {
      height: 220, xLabel: 'time (ms)', yLabel: 'voltage (mV)', yDomain: [-80, -40], xDomain: [0, c.T],
      ariaLabel: 'Your simulated voltage compared with the reference',
    });
    plot.set({
      lines: [
        { x: t, y: Array.from(ref.V), color: css('--accent'), width: 3, label: 'reference' },
        { x: t, y: got[0].V, color: css('--spike'), width: 1.5, label: 'yours', dash: [5, 4] },
      ],
      hlines: [{ y: c.p.Vth, label: 'threshold', color: css('--plot-axis') }],
    });
  }
}
