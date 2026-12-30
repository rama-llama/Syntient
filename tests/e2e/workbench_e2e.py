"""Clicks through the workbench in a real browser, with the analysis running in this computer's Python.

    python3 tests/e2e/workbench_e2e.py [folder for pictures]      needs playwright, Chrome and h5py
"""
import csv
import subprocess
import sys
import tempfile
import time
from pathlib import Path

import numpy as np
from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(ROOT / "python"), str(ROOT / "python/tests")]
from test_engine import fake_scan, nifti  # noqa: E402
from test_neurons import nwb, trains  # noqa: E402

SHOTS = Path(sys.argv[1]) if len(sys.argv) > 1 else None
URL = "http://localhost:8802/workbench/"
GPU = ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]


def main(p):
    chrome, problems = p.chromium.launch(channel="chrome", args=GPU), []

    def page(**k):
        g = chrome.new_context(viewport=dict(width=1440, height=900), accept_downloads=True, **k).new_page()
        g.on("pageerror", lambda e: problems.append(str(e)))
        g.on("console", lambda m: problems.append(m.text) if m.type in ("error", "warning") and "GPU stall" not in m.text and "Failed to load" not in m.text else None)
        return g

    def add(g, *ids):
        if g.locator("#gallery").is_hidden():
            g.click("#add-btn")
        for i in ids:
            g.click(f"[data-id={i}]")
        g.click("#gallery-close")

    ids = lambda g: g.eval_on_selector_all(".view", "a => a.map(e => e.id.slice(2)).sort()")
    box = lambda g, i: g.locator(f"#v-{i}").bounding_box()

    # 1. Blank to begin with; nothing but what's asked for
    g = page()
    g.goto(URL)
    expect(g.locator(".choice")).to_have_count(3)
    g.click(".choice >> nth=0")
    expect(g.locator(".start h2")).to_have_text("Your canvas is empty")
    assert ids(g) == [] and g.locator("#side").is_hidden() and g.locator(".wb-time").is_hidden()
    add(g, "types")
    assert ids(g) == ["types"] and g.locator("#sel-unit").is_visible() and g.locator("#sel-group").is_hidden() and g.locator(".wb-time").is_hidden()
    add(g, "raster", "tuning")
    expect(g.locator(".wb-time")).to_be_visible()
    expect(g.locator("#sel-group")).to_be_visible()
    print("ok  starts blank, and only the needed controls appear")

    # 2. Remembered, removable, undoable
    g.reload()
    g.click(".choice >> nth=0")
    g.wait_for_selector("#v-raster")
    assert ids(g) == ["raster", "tuning", "types"]
    g.click('[aria-label="Remove Spike raster"]')
    assert ids(g) == ["tuning", "types"]
    g.click(".said button")
    assert ids(g) == ["raster", "tuning", "types"]
    print("ok  layout is remembered, removing can be undone")

    # 3. Move and resize, by mouse and by keyboard
    g.click("#arrange-menu summary"); g.click("#clear"); add(g, "gaps", "rhythm")
    a, r = box(g, "gaps"), box(g, "rhythm")
    h = g.locator("#v-rhythm .grip").bounding_box()
    g.mouse.move(h["x"] + 5, h["y"] + 9); g.mouse.down(); g.mouse.move(a["x"] + 12, a["y"] + 20, steps=6); g.mouse.up()
    assert abs(box(g, "rhythm")["x"] - a["x"]) < 2 and box(g, "gaps")["y"] > a["y"] + 100
    w = box(g, "rhythm")["width"]
    c = box(g, "rhythm")
    g.mouse.move(c["x"] + c["width"] - 5, c["y"] + c["height"] - 5); g.mouse.down(); g.mouse.move(c["x"] + c["width"] + 250, c["y"] + c["height"], steps=6); g.mouse.up()
    assert box(g, "rhythm")["width"] > w + 100
    g.focus("#v-gaps .grip"); g.keyboard.press("ArrowRight"); g.keyboard.press("Shift+ArrowRight")
    assert box(g, "gaps")["x"] > a["x"] + 50 and box(g, "gaps")["width"] > a["width"] + 50
    print("ok  cards move and resize")

    # 4. Views stay linked, and say what's planted in the sample
    g.click("#arrange-menu summary"); g.click("#clear"); g.click(".sets button >> nth=2")
    expect(g.locator("#v-links .foot")).to_contain_text("4 of 2,256")
    expect(g.locator("#v-pair .foot")).to_contain_text("Unit 37 fires more often 2 ms after Unit 6")
    add(g, "cells", "gaps", "tuning", "response", "path", "rate", "population", "rhythm", "shape")
    g.locator("#v-cells tr", has_text="Unit 2").first.click()
    expect(g.locator("#unit")).to_have_value("1")
    expect(g.locator("#v-gaps .foot")).to_contain_text("two may be mixed together")
    expect(g.locator("#v-path .foot")).to_contain_text("halves of the trials agree")
    g.wait_for_function("__wb.resp && __wb.resp.key === __wb.version + ',1'")
    g.select_option("#group", "gratings/")
    expect(g.locator("#v-tuning")).to_be_visible()
    g.wait_for_function("__wb.res.neu.trials.labels.length === 1")
    g.select_option("#group", "gratings/direction")
    g.wait_for_function("__wb.res.neu.trials.labels.length === 8")
    g.click("#play"); g.wait_for_timeout(600); g.click("#play")
    assert g.evaluate("__wb.t") > 0.2
    for what in ("Neurons", "Tuning", "Possible connections", "Python script"):
        g.click("#export-menu summary")
        with g.expect_download() as d:
            g.click(f"#export-list button:has(b:text-is('{what}'))")
        text = Path(d.value.path()).read_text()
        assert len(text) > 300, what
        if what.startswith("Possible"):
            assert len(list(csv.reader(text.splitlines()))) == 2257
    with tempfile.TemporaryDirectory() as t:       # the exported script really runs
        Path(t, "a.py").write_text(text)
        out = subprocess.run([sys.executable, "a.py"], cwd=t, env=dict(PYTHONPATH=str(ROOT / "python"), PATH="/usr/bin:/bin"), capture_output=True, text=True)
        assert Path(t, "neurons.csv").exists(), out.stderr
    print("ok  views are linked, exports work")

    # 5. The model neuron: fits, says what's missing, and the exported model runs
    g.click("#arrange-menu summary"); g.click("#clear"); expect(g.locator("#sel-model")).to_be_hidden()
    g.click(".sets button >> nth=3"); add(g, "volts")
    fitted = lambda: g.wait_for_function("document.querySelectorAll('.score li').length === 6 && !document.querySelector('#m-note').textContent", timeout=60000)
    miss = lambda: g.eval_on_selector_all(".score .no b", "a => a.map(e => e.textContent)")
    g.select_option("#unit", "14"); fitted()                               # a neuron that bursts
    assert "Bursts" in miss(); expect(g.locator(".score")).to_contain_text("After-effects of its own spikes")
    g.check("#m-after"); fitted(); assert "Bursts" not in miss(), miss()
    g.select_option("#unit", "12"); g.check("#m-group"); fitted()          # one that follows a 30 to 40 Hz rhythm
    assert "Rhythm" in miss() and "Slow ups and downs" not in miss(), miss()
    g.click("#sel-model summary"); g.fill("#m-tau", "40"); g.dispatch_event("#m-tau", "change")
    expect(g.locator("#m-note")).to_have_text("Using your own settings."); g.click("#m-fit"); fitted()
    g.uncheck("#m-lif"); fitted(); expect(g.locator("#m-after")).to_be_disabled()
    g.select_option("#unit", "3"); g.select_option("#unit", "5"); g.check("#m-lif"); fitted()   # changing your mind halfway
    for what in ("Model scorecard", "Model neuron in Python"):
        g.click("#export-menu summary")
        with g.expect_download() as d:
            g.click(f"#export-list button:has(b:text-is('{what}'))")
        text = Path(d.value.path()).read_text()
        if what.endswith("card"):
            assert len(list(csv.reader(text.splitlines()))) == 7
    with tempfile.TemporaryDirectory() as t:
        Path(t, "a.py").write_text(text)
        out = subprocess.run([sys.executable, "a.py"], cwd=t, env=dict(PYTHONPATH=str(ROOT / "python"), PATH="/usr/bin:/bin"), capture_output=True, text=True)
        assert Path(t, "model_spikes.csv").exists(), out.stderr
        a, b = [int(w) for w in out.stdout.replace(".", " ").split() if w.isdigit()][:2]
        assert abs(a / b - 1) < 0.1, out.stdout
    expect(g.locator("#v-volts .sure")).to_contain_text("Nobody measured it")
    print("ok  the model neuron fits, finds what's planted, and exports:", out.stdout.splitlines()[0])

    # 5b. "How sure?": every view answers, opens to explain, follows the neuron, and exports
    settled = lambda q: q.wait_for_function("document.querySelectorAll('.sure').length && !document.querySelector('.sure[data-level=wait]')", timeout=30000)
    g.click("#arrange-menu summary"); g.click("#clear"); add(g, "raster", "cells", "response", "tuning", "rate", "population", "path", "pair", "links", "gaps", "rhythm", "shape", "types"); settled(g)
    assert g.locator(".sure:visible").count() == 13
    g.select_option("#unit", "1"); settled(g); expect(g.locator("#v-gaps .sure")).to_contain_text("Too close to call")
    expect(g.locator("#v-gaps .sure p")).to_be_hidden(); g.click("#v-gaps .sure button"); expect(g.locator("#v-gaps .sure p")).to_contain_text("two quiet neurons")
    g.click("#export-menu summary")
    with g.expect_download() as d:
        g.click("#export-list button:has(b:text-is('How sure we are'))")
    assert len(list(csv.reader(Path(d.value.path()).read_text().splitlines()))) == 14
    print("ok  every view says how sure it is")

    # 6. Real file formats
    t0 = np.arange(5, 185, 3.0)
    wave = np.tile(-np.exp(-((np.arange(40) - 12) / 3.0) ** 2) * 80, (4, 1))
    files = {"rec.nwb": nwb(trains(4), dict(waveform_mean=wave), dict(trials=dict(start_time=t0, stop_time=t0 + 1, image=np.tile([b"face", b"house"], 30)))),
             "spikes.csv": ("unit,time\n" + "".join(f"{k},{t:.4f}\n" for k in (1, 2) for t in trains(1, 60)[0])).encode()}
    for name, raw in files.items():
        g = page(); g.goto(URL); g.click(".choice >> nth=2")
        g.set_input_files("#files", dict(name=name, mimeType="application/octet-stream", buffer=raw)); g.click("#od-go")
        expect(g.locator(".start h2")).to_have_text("Your canvas is empty")
        g.click("#add-btn")
        assert g.locator("[data-id=response]").is_disabled() == (name != "rec.nwb") and g.locator("[data-id=types]").is_disabled()
        add(g, "raster", "cells", "pair", "links", "score", "both", *(["twin", "tuning", "response", "path"] if name == "rec.nwb" else []))
        settled(g)
    g = page(); g.goto(URL); g.click(".choice >> nth=2")
    g.set_input_files("#files", dict(name="bad.nwb", mimeType="application/octet-stream", buffer=b"junk")); g.click("#od-go")
    expect(g.locator("#od-err")).to_contain_text("isn't a readable NWB file")
    print("ok  opens .nwb and .csv, and explains a bad file")

    # 7. fMRI and EEG on the same canvas system
    g = page(); g.goto(URL + "?sample=scan"); g.wait_for_selector(".sets")
    add(g, "brain", "matrix", "strongest", "signal", "ring", "carpet", "spectro", "scalp", "traces", "psd")
    assert g.locator("[data-id=raster]").count() == 0
    g.wait_for_timeout(1500); g.click("#v-matrix .seg button >> nth=1"); g.wait_for_function("__wb.win"); g.click('[aria-label="Remove Brain"]'); g.click(".said button"); g.wait_for_timeout(500)
    g.click('#v-ring [title="Enlarge"]'); assert g.locator(".view:visible").count() == 1; g.keyboard.press("Escape"); assert g.locator(".view").count() == 10
    settled(g); assert g.locator(".sure:visible").count() == 10; g.click("#v-scalp .seg button >> nth=1"); expect(g.locator("#v-scalp .sure")).to_contain_text("trongest at")
    print("ok  fMRI and EEG views")

    # 7b. A scan file with its atlas: slices draw, and every way of colouring them says how sure it is
    data, atlas, aff, _, _ = fake_scan(nt=200)
    g = page(); g.goto(URL); g.click(".choice >> nth=2")
    g.set_input_files("#files", [dict(name=n, mimeType="application/octet-stream", buffer=b) for n, b in (("bold.nii.gz", nifti(data, aff, gz=True)), ("atlas.nii", nifti(atlas, aff, code=4, dtype="<i2")))]); g.click("#od-go")
    expect(g.locator(".start h2")).to_have_text("Your canvas is empty")
    add(g, "slices", "brain", "matrix", "ring", "strongest"); settled(g)
    for k in range(g.locator("#v-brain select").first.locator("option").count()):
        g.locator("#v-brain select").first.select_option(index=k); g.wait_for_timeout(150); settled(g); expect(g.locator("#v-slices .sure")).to_contain_text("Colours:")
    if SHOTS:
        g.locator("#v-slices").screenshot(path=SHOTS / "slices.png")
    print("ok  scan slices")

    # 8. Phone
    g = page(); g.set_viewport_size(dict(width=390, height=844)); g.goto(URL + "?sample=neurons"); g.wait_for_selector(".sets"); g.click(".sets button >> nth=1"); g.wait_for_timeout(500)
    assert g.evaluate("document.documentElement.scrollWidth") <= 390
    print("ok  fits a phone")

    if SHOTS:
        for scheme in ("dark", "light"):
            g = page(color_scheme=scheme); g.set_viewport_size(dict(width=1512, height=900)); g.goto(URL + "?sample=neurons"); g.wait_for_selector(".sets")
            add(g, "raster", "cells", "response", "tuning", "links"); g.evaluate("""() => { const h = JSON.parse(localStorage['neurobridge.canvas.v1']); const at = { raster: [0, 0, 8, 3], cells: [8, 0, 4, 3], response: [0, 3, 4, 3], tuning: [4, 3, 4, 3], links: [8, 3, 4, 3] }; h.neurons = Object.entries(at).map(([id, [x, y, w, h]]) => ({ id, x, y, w, h })); localStorage['neurobridge.canvas.v1'] = JSON.stringify(h); }""")
            g.reload(); g.wait_for_selector("#v-links"); g.evaluate("__wb.t = 40"); g.fill("#time", "40"); g.wait_for_timeout(1500); g.screenshot(path=SHOTS / f"workbench-{scheme}.png")
    assert not problems, problems
    print("all passed")


server = subprocess.Popen([sys.executable, "-m", "neurobridge", "--no-browser", "--port", "8802"], cwd=ROOT / "python", stdout=subprocess.DEVNULL)
try:
    time.sleep(1.5)
    with sync_playwright() as p:
        main(p)
finally:
    server.terminate()
