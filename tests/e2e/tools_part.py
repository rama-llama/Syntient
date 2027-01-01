"""Sends work to other tools, and saves pictures as SVG. Run by workbench_e2e.py. Here the
scripts are read and compiled. tests/real/ runs them in the tools themselves."""
import ast
import io
import zipfile
from pathlib import Path

import numpy as np
from playwright.sync_api import expect

from events_part import helpers
from neurobridge import Session
from test_neurons import nwb  # noqa: F401
from workbench_e2e import say

SAME = """async (svg) => { const load = (src) => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('broken picture')); i.src = src; }), s = await load(URL.createObjectURL(new Blob([svg.text], { type: 'image/svg+xml' }))), W = s.width, H = s.height, c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d'); g.drawImage(s, 0, 0); const a = g.getImageData(0, svg.top, svg.w, svg.h).data, o = document.createElement('canvas'); o.width = svg.w; o.height = svg.h; const k = o.getContext('2d'); k.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--plot'); k.fillRect(0, 0, svg.w, svg.h); k.drawImage(document.querySelector(svg.id), 0, 0, svg.w, svg.h); const b = k.getImageData(0, 0, svg.w, svg.h).data; const N = svg.patch, mean = (q, x, y, c) => { let t = 0; for (let v = y; v < y + N; v++) for (let u = x; u < x + N; u++) t += q[(v * svg.w + u) * 4 + c]; return t / N / N; }; let d = 0, n = 0; for (let y = 0; y + N <= svg.h; y += N) for (let x = 0; x + N <= svg.w; x += N) for (let c = 0; c < 3; c++) { d += Math.abs(mean(a, x, y, c) - mean(b, x, y, c)); n++; } return d / n; }"""


def sending(p, URL):
    page, add, settled, problems, sure, fed, foot, text, plug, side = helpers(p)

    def get(g, what):
        g.click("#export-menu summary")
        with g.expect_download() as d: g.click(f"#export-list button:has(b:text-is('{what}'))")
        return Path(d.value.path()).read_bytes()

    def files(raw): z = zipfile.ZipFile(io.BytesIO(raw)); assert z.testzip() is None; return {n: z.read(n) for n in z.namelist()}

    # 24. EEG and fMRI: the data arrives whole, and the script carries the choices over
    s = Session(); s.load_sample(); s.analyze(); g = page(); g.goto(URL + "?sample=scan"); g.wait_for_selector(".sets"); add(g, "erp", "waves", "matrix"); plug(g, "erp", "eeg", "waves"); g.fill("#v-waves input >> nth=1", "30"); g.keyboard.press("Tab"); g.wait_for_timeout(100); settled(g)
    f = files(get(g, "For MNE-Python")); assert set(f) == {"neurobridge_mne.py", "neurobridge_eeg.vhdr", "neurobridge_eeg.vmrk", "neurobridge_eeg.eeg", "events.tsv"}; x = np.frombuffer(f["neurobridge_eeg.eeg"], "<f4").reshape(-1, len(s.eeg["names"])).T; np.testing.assert_allclose(x, s.eeg["x"], rtol=1e-6); head = f["neurobridge_eeg.vhdr"].decode(); assert head.startswith("Brain Vision Data Exchange Header File Version 1.0") and f"SamplingInterval={1e6 / s.eeg['fs']:.10g}" in head and "Ch1=" in head
    code = f["neurobridge_mne.py"].decode(); ast.parse(code); assert "raw.filter(1, 30)" in code and "were run in MNE-Python" in code and '"Picture"' in code; rows = f["events.tsv"].decode().splitlines(); assert rows[0] == "onset\tduration\ttrial_type" and len(rows) == 64
    f = files(get(g, "For Nilearn")); ast.parse(f["neurobridge_nilearn.py"].decode()); t = [r.split("\t") for r in f["region_signals.tsv"].decode().splitlines()]; assert t[0] == s.fmri["names"]; np.testing.assert_allclose(np.array(t[1:], float).T, s.fmri["ts"], atol=1e-5); assert len(f["regions.tsv"].decode().splitlines()) == 101
    say("ok  tools: MNE and Nilearn get the whole data and the choices")

    # 24b. Simulations, and plain tables that NeuroBridge opens again
    g = page(); g.goto(URL + "?sample=lab"); g.wait_for_selector(".sets"); g.click(".sets button:has-text('Balanced network')"); g.wait_for_function("__wb.lab.plan && !__wb.lab.busy && __wb.res && !__wb.info.lab.empty", timeout=30000); settled(g); code = get(g, "For Brian2").decode(); ast.parse(code); assert code.count("NeuronGroup(") == 2 and code.count("= Synapses(") == 4 and "spikes a second for each neuron" in code; g.click("#export-menu summary"); assert g.locator("#export-list b", has_text="For NEURON").count() == 0; g.keyboard.press("Escape"); g.evaluate("document.querySelector('#export-menu').open = false")
    g.select_option("#v-pop-2 .lab-top select", "hh"); g.fill("#v-pop-2 .lab-top input", "10"); g.keyboard.press("Tab"); g.wait_for_timeout(200); g.wait_for_function("!__wb.lab.busy && __wb.res", timeout=30000); settled(g); code = get(g, "For NEURON").decode(); ast.parse(code); assert "Left out: Excitatory" in code and "for _ in range(10)" in code
    g = page(); g.goto(URL + "?sample=neurons"); g.wait_for_selector(".sets"); add(g, "tuning", "raster", "population", "psd" if False else "gaps", "feats"); settled(g); f = files(get(g, "Spikes and trials")); s = Session(); s.open([("spikes.csv", f["spikes.csv"])]); n = Session(); n.load_sample("neurons"); assert [u["name"] for u in s.neu["units"]] == [u["name"] for u in n.neu["units"]]; np.testing.assert_allclose(s.neu["units"][3]["spikes"], n.neu["units"][3]["spikes"], atol=1e-6); assert any(k.startswith("trials_") for k in f)
    say("ok  tools: Brian2, NEURON and plain tables")

    # 24c. SVG pictures look like what's on the screen, compared in patches of 8 by 8, since thin lines are smoothed differently.
    # The heat map has 160 rows in about 240 dots, so on the screen its rows are one or two dots high. It needs bigger patches
    for c in ("tuning", "raster", "population", "gaps", "feats"):
        g.click(f"#v-{c} .m")
        with g.expect_download() as d: g.click(".pop button:has-text('Save as SVG')")
        svg = Path(d.value.path()).read_text(); assert svg.startswith("<svg ") and "simulated" in svg and "How sure?" in svg and "<script" not in svg, (c, svg[:700]); b = g.locator(f"#v-{c} canvas").evaluate("e => [e.clientWidth, e.clientHeight]"); top = int(float(svg.split('<svg x="0" y="')[1].split('"')[0])); off = g.evaluate(SAME, dict(text=svg, id=f"#v-{c} canvas", w=b[0], h=b[1], top=top, patch=24 if c == "feats" else 8)); assert off < 4, (c, off)
    assert not problems, problems; say("ok  tools: SVG pictures match the screen")
