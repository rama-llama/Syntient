// The opening of lesson 1: input, leaky membrane and threshold, joined by cables, and the same three parts in Python.
import { DEFAULTS, makeInput, simulate, analyticRate } from './lif.js';
import { Plot } from './plot.js?v=27';
import { loadPython } from './pylab.js?v=27';

const T = 200, LEAD = 12;   // ms simulated, and ms drawn before the input starts

// Each line with the part it belongs to: 1 input, 2 membrane, 3 threshold, 0 none
export const program = (I) => [
  [0, 'E, reset, threshold = -65, -65, -50     # mV'],
  [0, 'tau, R, dt = 10, 10, 0.1                # ms, MΩ, ms'],
  [0, 'V, spikes, resting = E, [], -1'],
  [0, 'for k in range(2000):'],
  [0, '    if k <= resting: continue'],
  [1, `    push = R * ${I.toFixed(2)}`],
  [2, '    leak = -(V - E)'],
  [2, '    V = V + dt * (leak + push) / tau'],
  [3, '    if V >= threshold:'],
  [3, '        spikes.append((k + 1) * dt)'],
  [3, '        V = reset'],
  [3, '        resting = k + 20                # 2 ms'],
];
export const source = (I) => program(I).map(([, s]) => s).join('\n');

export function startParts() {
  const $ = (id) => document.getElementById(id), slider = $('p-I'), p = { ...DEFAULTS, T };
  const chart = (id, yDomain, ariaLabel) => new Plot($(id), { height: 190, bare: true, xDomain: [-LEAD, T], yDomain, ariaLabel, tooltip: () => '' });
  const input = chart('p-input', [-0.8, 5.2], 'Input current over 200 ms'), membrane = chart('p-membrane', [-70, -37], 'Membrane voltage over 200 ms'), out = chart('p-out', [-0.15, 1.25], 'Spikes over 200 ms');
  function draw() {
    const I = +slider.value, r = simulate(p, makeInput({ kind: 'constant', I0: I }, T, p.dt)), n = r.spikes.length, rate = Math.round(analyticRate(p, I));
    $('p-I-out').textContent = `${I.toFixed(2)} nA`;
    input.set({ hlines: [{ y: 0, dash: [], color: '--rule' }], lines: [{ x: [-LEAD, 0, 0, T], y: [0, 0, I, I], color: '--trial-line', width: 3, label: 'input' }] });
    membrane.set({ hlines: [{ y: p.Vth }], lines: [{ x: [-LEAD, ...r.t], y: [p.EL, ...r.V], color: '--neu', label: 'V' }] });
    out.set({ lines: [{ x: [-LEAD, T], y: [0, 0], color: '--model', width: 2, label: 'spikes' }], vlines: [{ x: r.spikes, y0: 0, y1: 1, color: '--model', width: 3 }] });
    $('p-rate').textContent = rate;
    $('p-say').textContent = n ? 'The voltage keeps reaching the dashed line, so the neuron fires and starts over each time.' : I > 0 ? 'The voltage levels off below the dashed line, so the neuron stays silent.' : 'Nothing is coming in, so the voltage stays at rest.';
    $('p-goal').textContent = !n ? 'It’s silent. It needs a stronger push.' : I <= 1.515 ? 'That’s as low as this slider goes. Part 3 of the lesson shows why.' : 'It fires. Can you go lower?';
    $('p-code').replaceChildren(...program(I).map(([part, s]) => Object.assign(document.createElement('span'), { className: part ? `p${part}` : 'muted', textContent: s + '\n' })));
    $('p-result').textContent = 'Press Run to try this current.';
  }
  slider.addEventListener('input', draw); draw();
  $('p-run').addEventListener('click', async () => {
    const I = +slider.value, b = $('p-run'), say = (s) => { if (+slider.value === I) $('p-result').textContent = s; }; b.disabled = true; say('Getting Python ready. The first run downloads about 15 MB…');
    try { const py = await loadPython(); await py.runPythonAsync(source(I)); say(`${py.runPython('len(spikes)')} spikes in 200 ms`); } catch (e) { say(String(e.message || e).split('\n').filter(Boolean).at(-1)); } finally { b.disabled = false; }
  });
}
