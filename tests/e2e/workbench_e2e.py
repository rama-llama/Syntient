"""Clicks through the workbench in a real browser, with the analysis running in this computer's Python.

    python3 tests/e2e/workbench_e2e.py [folder for pictures] [names of parts to run]      needs playwright, Chrome and h5py
"""
import base64
import csv
import subprocess
import sys
import tempfile
import time
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np
from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(ROOT / "python"), str(ROOT / "python/tests")]
from test_engine import fake_scan, nifti  # noqa: E402
from test_neurons import nwb, trains  # noqa: E402
from neurobridge import Session  # noqa: E402

SHOTS = next((Path(q) for q in sys.argv[1:] if Path(q).is_dir()), None)
# Draws with the graphics chip on a Mac, and in software elsewhere, where there may not be one
GPU = ["--ignore-gpu-blocklist", *(["--use-angle=metal", "--enable-gpu"] if sys.platform == "darwin" else ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"])]


say = lambda *a: print(*a, flush=True)


def tools(p):
    chrome, problems = p.chromium.launch(channel="chrome", args=GPU), []

    def page(**k):
        g = chrome.new_context(viewport=dict(width=1440, height=900), accept_downloads=True, **k).new_page()
        g.on("pageerror", lambda e: problems.append(f"{e} {(e.stack or str())[:600]}"))
        g.on("console", lambda m: problems.append(m.text) if m.type in ("error", "warning") and "GPU stall" not in m.text and "willReadFrequently" not in m.text and "Failed to load" not in m.text else None)
        return g

    def add(g, *ids):
        if g.locator("#gallery").is_hidden():
            g.click("#add-btn")
        for i in ids:
            g.click(f"[data-id={i}]")
        g.click("#gallery-close")
        g.keyboard.press("1")                    # fit everything on the screen, so every card can be clicked

    ids = lambda g: g.eval_on_selector_all(".view:not(.source)", "a => a.map(e => e.id.slice(2)).sort()")
    box = lambda g, i: g.locator(f"#v-{i}").bounding_box()

    settled = lambda q: q.wait_for_function("document.querySelectorAll('.sure').length && !document.querySelector('.sure[data-level=wait]')", timeout=30000)
    return page, add, ids, box, settled, problems


def more(g, i, do):
    g.click(f"#v-{i} .m"); g.click(f".pop button:has-text('{do}')")


def export(g, what):
    g.click("#export-menu summary")
    with g.expect_download() as d:
        g.click(f"#export-list button:has(b:text-is('{what}'))")
    return Path(d.value.path()).read_text()


def one_recording(p, URL):
    page, add, ids, box, settled, problems = tools(p)

    # 1. Blank to begin with; nothing but what's asked for
    g = page()
    g.goto(URL)
    expect(g.locator(".choice b")).to_have_text(["Neurons", "fMRI and EEG", "Your own files", "Build a simulation"])
    g.click(".choice >> nth=0")
    expect(g.locator(".start h2")).to_have_text("Your canvas is empty")
    assert ids(g) == [] and g.locator("#side").is_hidden() and g.locator(".wb-time").is_hidden()
    add(g, "types")
    assert ids(g) == ["types"] and g.locator("#sel-unit").is_visible() and g.locator("#sel-group").is_hidden() and g.locator(".wb-time").is_hidden()
    add(g, "raster", "tuning")
    expect(g.locator(".wb-time")).to_be_visible()
    expect(g.locator("#sel-group")).to_be_visible()
    say("ok  starts blank, and only the needed controls appear")

    # 2. Remembered, removable, undoable
    g.reload()
    g.click(".choice >> nth=0")
    g.wait_for_selector("#v-raster")
    assert ids(g) == ["raster", "tuning", "types"]
    g.click('[aria-label="Remove Spike raster"]')
    assert ids(g) == ["tuning", "types"]
    g.click(".said button")
    assert ids(g) == ["raster", "tuning", "types"]
    say("ok  layout is remembered, removing can be undone")

    # 4. Views stay linked, and say what's planted in the sample
    g.click("#arrange-menu summary"); g.click("#clear"); g.click(".sets button >> nth=2")
    expect(g.locator("#v-links .foot")).to_contain_text("4 of 2,256")
    expect(g.locator("#v-pair .foot")).to_contain_text("Unit 37 fires more often 2 ms after Unit 6")
    add(g, "cells", "gaps", "tuning", "response", "path", "rate", "population", "rhythm", "shape")
    g.locator("#v-cells tr", has_text="Unit 2").first.click()
    expect(g.locator("#unit")).to_have_value("1")
    expect(g.locator("#v-gaps .foot")).to_contain_text("two may be mixed together")
    expect(g.locator("#v-path .foot")).to_contain_text("halves of the trials agree")
    g.wait_for_function("__wb.recs.neu.found.has('resp|1')")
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
    say("ok  views are linked, exports work")

    assert not problems, problems


def model_and_trust(p, URL):
    page, add, ids, box, settled, problems = tools(p)

    # 5. The model neuron: fits, says what's missing, and the exported model runs
    g = page(); g.goto(URL + "?sample=neurons"); g.wait_for_selector(".sets"); expect(g.locator("#sel-model")).to_be_hidden()
    g.click(".sets button >> nth=3"); add(g, "volts")
    fitted = lambda: g.wait_for_function("document.querySelectorAll('.score tbody').length === 6 && !document.querySelector('#m-note').textContent", timeout=60000)
    miss = lambda: g.eval_on_selector_all(".score .no th", "a => a.map(e => e.textContent)")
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
    say("ok  the model neuron fits, finds what's planted, and exports:", out.stdout.splitlines()[0])

    # 5b. "How sure?": every view answers, opens to explain, follows the neuron, and exports
    g.click("#arrange-menu summary"); g.click("#clear"); add(g, "raster", "cells", "response", "tuning", "rate", "population", "path", "pair", "links", "gaps", "rhythm", "shape", "types"); settled(g)
    assert g.locator(".sure:visible").count() == 13
    g.select_option("#unit", "1"); settled(g); expect(g.locator("#v-gaps .sure")).to_contain_text("Too close to call")
    expect(g.locator("#v-gaps .sure p")).to_be_hidden(); g.click("#v-gaps .sure button"); expect(g.locator("#v-gaps .sure p")).to_contain_text("two quiet neurons")
    g.click("#export-menu summary")
    with g.expect_download() as d:
        g.click("#export-list button:has(b:text-is('How sure we are'))")
    assert len(list(csv.reader(Path(d.value.path()).read_text().splitlines()))) == 14
    say("ok  every view says how sure it is")

    assert not problems, problems


def files(p, URL):
    page, add, ids, box, settled, problems = tools(p)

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
    say("ok  opens .nwb and .csv, and explains a bad file")

    # 6b. Quirks from real recordings: a cue inside the trials, a rare kind, volts, 1 ms clocks, one neuron listed twice, no stop times
    cue = t0 + np.tile([0.5, 0.9, 0.7], 20); cue[7] = np.nan; r = np.random.default_rng(3); snap = lambda s: np.unique(np.round(s, 3))
    a, b, c = (snap(np.r_[x, cue[np.isfinite(cue)] + 0.05 + r.uniform(0, 0.1, 59)]) for x in trains(3, 190, 8)); kind = np.array([b"left", b"right"] * 29 + [b"odd", b"left"])
    raw = nwb([a, b, a[r.random(len(a)) < 0.8], c], dict(waveform_mean=wave * 1e-6, sampling_rate=np.full(4, 30000)), dict(trials=dict(start_time=t0, stop_time=np.full(60, np.nan), cue_time=cue, kind=kind, dose=np.tile([1.0, 2.0], 30))))
    g = page(); g.goto(URL); g.click(".choice >> nth=2"); g.set_input_files("#files", dict(name="odd.nwb", mimeType="application/octet-stream", buffer=raw)); g.click("#od-go"); g.wait_for_selector(".sets")
    for word in ("no stop time", "rounded to 1 ms", "one neuron listed twice"): expect(g.locator("#notes")).to_contain_text(word)
    g.click("#add-btn"); expect(g.locator("#notes")).to_be_hidden(); g.click("#gallery-close"); expect(g.locator("#v-from-neu")).to_contain_text("3 notes")          # the notes don't cover the list, and can be read again
    add(g, "response", "tuning", "pair", "links", "shape", "types"); settled(g); g.select_option("#group", "trials/kind"); expect(g.locator("#group-note")).to_contain_text("odd"); settled(g)
    g.select_option("#line", "cue_time"); expect(g.locator("#line-note")).to_contain_text("1 trial without it"); settled(g); assert g.evaluate("__wb.res.neu.trials.at") == "cue" and "trials/kind@cue_time" in export(g, "Python script")
    expect(g.locator("#v-response .sure")).to_contain_text("cue"); g.select_option("#group", "trials/dose"); settled(g); assert g.input_value("#line") == "cue_time"; expect(g.locator("#v-response .foot")).to_contain_text("dose ")
    g.select_option("#unit", "0"); g.select_option("#mate", "2"); expect(g.locator("#v-pair .sure")).to_contain_text("one neuron listed twice"); expect(g.locator("#v-links .foot")).not_to_contain_text("NaN"); g.select_option("#mate", "1"); expect(g.locator("#v-pair .sure")).to_contain_text("hance")
    assert g.evaluate("[__wb.info.neu.wave_unit, Math.round(Math.min(...__wb.info.neu.waves))]") == ["µV", -80]
    say("ok  quirks of real recordings")

    # 7. fMRI and EEG on the same canvas system
    g = page(); g.goto(URL + "?sample=scan"); g.wait_for_selector(".sets")
    add(g, "brain", "matrix", "strongest", "signal", "ring", "carpet", "spectro", "scalp", "traces", "psd")
    assert g.locator("[data-id=raster]").count() == 0
    g.wait_for_timeout(1500); g.click("#v-matrix .seg button >> nth=1"); g.wait_for_function("__wb.recs.fmri.wins?.[60]"); g.click('[aria-label="Remove Brain"]'); g.click(".said button"); g.wait_for_timeout(500)
    more(g, "ring", "Enlarge"); assert g.locator(".view:not(.source):visible").count() == 1; g.keyboard.press("Escape"); assert g.locator(".view:not(.source)").count() == 10
    settled(g); assert g.locator(".sure:visible").count() == 10; g.click("#v-scalp .seg button >> nth=1"); expect(g.locator("#v-scalp .sure")).to_contain_text("trongest at")
    say("ok  fMRI and EEG views")

    # 7b. A scan file with its atlas: slices draw, and every way of coloring them says how sure it is
    data, atlas, aff, _, _ = fake_scan(nt=200)
    g = page(); g.goto(URL); g.click(".choice >> nth=2")
    g.set_input_files("#files", [dict(name=n, mimeType="application/octet-stream", buffer=b) for n, b in (("bold.nii.gz", nifti(data, aff, gz=True)), ("atlas.nii", nifti(atlas, aff, code=4, dtype="<i2")))]); g.click("#od-go")
    expect(g.locator(".start h2")).to_have_text("Your canvas is empty")
    add(g, "slices", "brain", "matrix", "ring", "strongest"); settled(g)
    for k in range(g.locator("#v-brain select").first.locator("option").count()):
        g.locator("#v-brain select").first.select_option(index=k); g.wait_for_timeout(150); settled(g); expect(g.locator("#v-slices .sure")).to_contain_text("Colors:")
    if SHOTS:
        g.locator("#v-slices").screenshot(path=SHOTS / "slices.png")
    say("ok  scan slices")

    assert not problems, problems


def free_canvas_setup(p):
    page, add, ids, box, settled, problems = tools(p)
    at = lambda g, i: g.evaluate("i => { const s = document.getElementById('v-' + i).style; return ['--x', '--y', '--w', '--h'].map(k => parseFloat(s.getPropertyValue(k))); }", i)
    zoom = lambda g: int(g.inner_text(".pc").rstrip("%"))

    def drag(g, what, dx, dy, where=(0.5, 0.5)):
        q = g.locator(what).bounding_box(); x, y = q["x"] + q["width"] * where[0], q["y"] + q["height"] * where[1]
        g.mouse.move(x, y); g.mouse.down(); g.mouse.move(x + dx / 2, y + dy / 2, steps=3); g.mouse.move(x + dx, y + dy, steps=3); g.mouse.up()
    return page, add, ids, box, settled, problems, at, zoom, drag


def free_canvas(p, URL):
    page, add, ids, box, settled, problems, at, zoom, drag = free_canvas_setup(p)

    # 3. Move and resize by mouse and keyboard, on or off the dots, and undo it all
    g = page(); g.goto(URL + "?sample=neurons"); g.wait_for_selector(".sets"); add(g, "gaps", "rhythm"); settled(g)
    a, r = at(g, "gaps"), at(g, "rhythm"); drag(g, "#v-rhythm h2", 0, 113); assert at(g, "rhythm")[1] == r[1] + 120 and at(g, "gaps") == a
    drag(g, "#v-rhythm .corner", 60, 40); assert at(g, "rhythm")[2:] == [r[2] + 60, r[3] + 40]
    g.click("text=Snap"); drag(g, "#v-rhythm h2", 7, 3); assert at(g, "rhythm")[:2] == [r[0] + 7, r[1] + 123]; g.click("text=Snap")
    for _ in range(3): g.keyboard.press("ControlOrMeta+z")
    assert at(g, "rhythm") == r; g.keyboard.press("ControlOrMeta+Shift+z"); assert at(g, "rhythm")[1] == r[1] + 120
    g.focus("#v-gaps .grip"); g.keyboard.press("ArrowRight"); g.keyboard.press("Shift+ArrowDown"); assert at(g, "gaps") == [a[0] + 20, a[1], a[2], a[3] + 20]
    g.mouse.move(1100, 700); g.keyboard.down("ControlOrMeta"); g.mouse.wheel(0, -100); g.keyboard.up("ControlOrMeta"); assert zoom(g) > 100
    q = box(g, "gaps"); g.mouse.wheel(0, 50); g.wait_for_timeout(100); assert abs(box(g, "gaps")["y"] - q["y"] + 50) < 2
    g.locator("#v-gaps .canvas-wrap").hover(); assert "%" in g.inner_text("#tip"); g.keyboard.press("0"); assert zoom(g) == 100
    say("ok  cards move, resize, zoom and undo")

    # 3b. The same view twice, each with its own neuron, kept with the card
    g = page(); g.goto(URL + "?sample=neurons"); g.wait_for_selector(".sets"); add(g, "tuning"); settled(g); more(g, "tuning", "Duplicate")
    g.click("#v-tuning-2 .m"); g.select_option(".pop select", "12"); g.keyboard.press("Escape"); settled(g)
    one, two = g.locator("#v-tuning .foot"), g.locator("#v-tuning-2 .foot"); expect(one).to_contain_text("Unit 3:"); expect(two).to_contain_text("Unit 13:"); expect(g.locator("#v-tuning-2 .sub")).to_have_text("Unit 13")
    g.select_option("#unit", "5"); expect(one).to_contain_text("Unit 6:"); expect(two).to_contain_text("Unit 13:"); expect(g.locator("#view-list button")).to_contain_text("×2")
    assert "Tuning curve 2. Neuron: Unit 13 (its own choice)" in export(g, "Python script"); rows = list(csv.reader(export(g, "How sure we are").splitlines())); assert len(rows) == 3 and "Unit 13" in str(rows[2]) and "Unit 6" in str(rows[1])
    g.reload(); g.wait_for_selector("#v-tuning-2"); settled(g); expect(two).to_contain_text("Unit 13:"); expect(one).to_contain_text("Unit 3:")
    more(g, "tuning", "Remove"); g.keyboard.press("Escape"); expect(g.locator("#sel-unit")).to_be_hidden()       # nothing follows the side panel now
    g.click("#v-tuning-2 .m"); g.select_option(".pop select", ""); g.keyboard.press("Escape"); expect(two).to_contain_text("Unit 3:"); expect(g.locator("#sel-unit")).to_be_visible()
    g.keyboard.press("ControlOrMeta+z"); expect(two).to_contain_text("Unit 13:")
    say("ok  copies keep their own neuron")
    assert not problems, problems


def free_canvas_more(p, URL):
    page, add, ids, box, settled, problems, at, zoom, drag = free_canvas_setup(p)

    # 3c. Several at once: select, line up, group, lock, collapse
    g = page(); g.goto(URL + "?sample=neurons"); g.wait_for_selector(".sets"); add(g, "gaps", "shape", "rhythm"); settled(g)
    g.click("#v-gaps h2"); g.click("#v-shape h2", modifiers=["Shift"]); expect(g.locator(".chosen .n")).to_have_text("2 selected")
    g.click(".chosen >> text=Align"); g.click("[aria-label='Left edges']"); g.keyboard.press("Escape"); assert at(g, "gaps")[0] == at(g, "shape")[0]; g.keyboard.press("ControlOrMeta+z"); assert at(g, "gaps")[0] != at(g, "shape")[0]
    g.click(".chosen >> text=Group"); g.keyboard.type("Close up"); g.keyboard.press("Enter"); a, b, r = at(g, "gaps"), at(g, "shape"), at(g, "rhythm")
    drag(g, ".grp button", 0, 100); assert at(g, "gaps")[1] == a[1] + 100 and at(g, "shape")[1] == b[1] + 100 and at(g, "rhythm") == r
    more(g, "rhythm", "Lock"); drag(g, "#v-rhythm h2", 60, 60); assert at(g, "rhythm") == r; expect(g.locator("#said")).to_contain_text("locked")
    more(g, "rhythm", "Collapse"); assert box(g, "rhythm")["height"] < 50 and g.locator("#v-rhythm .mk").inner_text().strip() and g.locator("#v-rhythm .sure").is_hidden()
    g.reload(); g.wait_for_selector(".grp"); expect(g.locator(".grp")).to_have_text("Close up"); assert g.locator(".shut.locked").count() == 1
    say("ok  align, group, lock and collapse")

    # 3d. A layout saved before cards had ids still opens, looks the same, and the old copy stays as a backup
    g = page(); g.goto(URL); old = '{"neurons":[{"id":"raster","x":0,"y":0,"w":8,"h":3},{"id":"gaps","x":8,"y":0,"w":4,"h":3},{"id":"tuning","x":0,"y":3,"w":4,"h":3}]}'
    g.evaluate("o => { localStorage['neurobridge.canvas.v1'] = o; }", old); g.goto(URL + "?sample=neurons"); g.wait_for_selector("#v-raster"); assert ids(g) == ["gaps", "raster", "tuning"]
    a, b, c = at(g, "raster"), at(g, "gaps"), at(g, "tuning"); assert a[1] == b[1] and b[0] == a[0] + a[2] + 20 and c[0] == a[0] and c[1] == a[1] + a[3] + 20 and b[0] + b[2] <= 1192
    g.reload(); g.wait_for_selector("#v-raster"); assert at(g, "raster") == a and g.evaluate("localStorage['neurobridge.canvas.v1']") == old
    say("ok  old layouts open")

    # 3e. Twenty modules stay smooth while one is dragged
    g = page(); g.goto(URL + "?sample=neurons"); g.wait_for_selector(".sets"); add(g, *["raster", "response", "tuning", "rate", "pair", "gaps", "rhythm", "shape", "links", "path"] * 2); settled(g); g.wait_for_timeout(500)
    q = g.locator("#v-gaps h2").bounding_box(); x, y = q["x"] + 8, q["y"] + 5; g.mouse.move(x, y); g.mouse.down()
    g.evaluate("() => { window.gaps = []; let l = performance.now(); const f = (t) => { gaps.push(t - l); l = t; requestAnimationFrame(f); }; requestAnimationFrame(f); }")
    for k in range(80): g.mouse.move(x + k * 4, y + k % 20 * 4)
    f = sorted(g.evaluate("gaps")); g.mouse.up(); assert g.locator(".view:not(.source)").count() == 20 and f[int(len(f) * 0.9)] < 34, f[-10:]
    say(f"ok  20 modules, one dragged: {f[len(f) // 2]:.0f} ms a frame, slowest {f[-1]:.0f} ms")

    # 8. Phone: one column, sheets, and moving up and down
    g = page(has_touch=True); g.set_viewport_size(dict(width=390, height=844)); g.goto(URL + "?sample=neurons"); g.wait_for_selector(".sets"); g.click(".sets button >> nth=1"); settled(g)
    assert g.evaluate("document.documentElement.scrollWidth") <= 390 and g.locator(".float:visible").count() == 0 and g.locator("#side").is_hidden()
    order = lambda: g.eval_on_selector_all(".view:not(.source)", "a => a.map(e => e.id.slice(2))"); was = order(); more(g, was[1], "Move up"); assert order()[:2] == [was[1], was[0]]
    g.click("#dock-undo"); assert order() == was; g.click("#dock-set"); g.select_option("#unit", "7"); g.click("#side-done"); expect(g.locator("#dock-name")).to_have_text("Unit 8"); expect(g.locator("#side")).to_be_hidden()
    small = g.eval_on_selector_all(".view .tools button, .dock button, #more-btn", "a => a.filter(e => e.offsetParent && (e.offsetWidth < 40 || e.offsetHeight < 40)).length"); assert small == 0, small
    g.click("#more-btn"); expect(g.locator("#export-menu")).to_be_visible(); g.keyboard.press("Escape"); expect(g.locator("#export-menu")).to_be_hidden()
    say("ok  works on a phone")
    assert not problems, problems


def cables(p, URL):
    page, add, ids, box, settled, problems = tools(p)
    port = lambda g, card, side, kind: g.locator(f"#v-{card} .port.{side}[data-port={kind}]")
    wires = lambda g: {tuple(w) for w in g.eval_on_selector_all(".wires:not(.loose) .wire", "a => a.map(e => [e.dataset.from, e.dataset.to, e.dataset.port])")}
    foot = lambda g, card: g.locator(f"#v-{card} .foot")

    def middle(q):
        b = q.bounding_box(); return b["x"] + b["width"] / 2, b["y"] + b["height"] / 2

    def pull(g, a, b, drop=True):            # from a port to a port, or to a point. Gives back what the page said on the way
        (x, y), (u, v) = middle(a), b if isinstance(b, tuple) else middle(b); g.mouse.move(x, y); g.mouse.down(); g.mouse.move(x + 9, y + 6); g.mouse.move((x + u) / 2, (y + v) / 2); g.mouse.move(u, v, steps=2)
        told = g.inner_text("#tip") if g.locator("#tip").is_visible() else ""
        if drop: g.mouse.up()
        return told

    # 11. Cables show where data comes from, and moving one changes the analysis
    g = page(); g.goto(URL + "?sample=neurons"); g.wait_for_selector(".sets"); expect(g.locator("#v-from-neu")).to_contain_text("Simulated sample"); assert ids(g) == [] and not wires(g)
    add(g, "raster", "tuning", "score"); settled(g); src = "from-neu"
    assert wires(g) == {(src, c, k) for c in ("raster", "tuning", "score") for k in ("spikes", "trials")}
    g.click("#v-raster .m"); g.select_option(".pop select", "11"); g.keyboard.press("Escape"); expect(foot(g, "tuning")).to_contain_text("Unit 3:")
    assert "Unit 12" in pull(g, port(g, "raster", "out", "spikes"), port(g, "tuning", "in", "spikes")); expect(foot(g, "tuning")).to_contain_text("Unit 12:"); assert ("raster", "tuning", "spikes") in wires(g) and (src, "tuning", "spikes") not in wires(g)
    g.click("#v-raster canvas", position=dict(x=200, y=60)); expect(foot(g, "tuning")).not_to_contain_text("Unit 12:"); same = g.inner_text("#v-raster .sub"); expect(g.locator("#v-tuning .sub")).to_have_text(same); assert g.input_value("#unit") == "2"       # the two move together, and the side panel stays
    pull(g, port(g, "tuning", "out", "spikes"), middle(g.locator("#v-score .vb"))); assert ("tuning", "score", "spikes") in wires(g); settled(g); expect(g.locator("#v-score .sub")).to_have_text(same)                                                          # dropped anywhere on a module
    say("ok  a cable carries the chosen neuron on")

    # 11b. What can't connect says why, and nothing changes
    was = wires(g)
    for a, b, why in ((("tuning", "out", "spikes"), ("raster", "in", "spikes"), "round in a circle"), ((src, "out", "trials"), ("score", "in", "spikes"), "This cable carries trials"), (("raster", "out", "spikes"), ("raster", "in", "spikes"), "feed itself"), (("raster", "out", "spikes"), (src, "out", "spikes"), "both of these are outputs")):
        assert why.lower() in pull(g, port(g, *a), port(g, *b)).lower(), why; expect(g.locator("#said")).to_contain_text(why, ignore_case=True); assert wires(g) == was
    pull(g, port(g, "raster", "out", "spikes"), (700, 760), drop=False); g.keyboard.press("Escape"); g.mouse.up(); assert wires(g) == was and g.locator(".wiring").count() == 0
    say("ok  plain reasons when a cable can’t connect")

    # 11c. Unplugged: nothing is worked out, and it says so everywhere. Undo brings it back
    q = box(g, "from-neu"); pull(g, port(g, "tuning", "in", "trials"), (q["x"] + 40, q["y"] + q["height"] + 60)); expect(g.locator("#v-tuning .unplugged")).to_contain_text("Nothing is plugged into Trials"); expect(g.locator("#v-tuning .sure")).to_contain_text("Not connected")
    assert (src, "tuning", "trials") not in wires(g); rows = list(csv.reader(export(g, "How sure we are").splitlines())); assert ["Tuning curve", "Not connected"] in [[k[0], k[3]] for k in rows]; code = export(g, "Python script"); compile(code, "script.py", "exec"); assert "Not connected: nothing is plugged into Trials" in code and "#   Tuning curve -> Model scorecard: " + same in code
    g.keyboard.press("ControlOrMeta+z"); expect(g.locator("#v-tuning .unplugged")).to_be_hidden(); assert wires(g) == was
    # the model really isn't told about trials once they're unplugged
    before = g.inner_text("#v-score table"); port(g, "score", "in", "trials").focus(); g.keyboard.press("Enter"); g.select_option(".pop select", "off"); g.keyboard.press("Escape"); g.wait_for_function("t => { const n = document.querySelector('#v-score table'); return n && n.innerText !== t; }", arg=before, timeout=30000); assert "Response" not in g.inner_text("#v-score table")
    assert port(g, "score", "in", "trials").evaluate("n => n === document.activeElement"); g.keyboard.press("ControlOrMeta+z"); settled(g); expect(g.locator("#v-score table")).to_contain_text("Response")
    say("ok  unplugging, by mouse and keyboard, changes the analysis")

    # 11d. Kept after a reload, copied together, hidden on request, and put right when a module goes
    g.reload(); g.wait_for_selector("#v-score"); settled(g); assert wires(g) == was
    g.click("#v-raster h2"); g.click("#v-tuning h2", modifiers=["Shift"]); g.click(".chosen >> text=Duplicate"); g.wait_for_timeout(200); assert {("raster-2", "tuning-2", "spikes"), ("raster", "tuning", "spikes")} <= wires(g)
    g.keyboard.press("ControlOrMeta+z"); g.click(".float >> text=Cables"); g.click(".pop button:has-text('Only the selected')"); g.keyboard.press("Escape"); seen = lambda: g.eval_on_selector_all(".wire", "a => a.filter(e => getComputedStyle(e).display !== 'none').length"); assert seen() == 0
    g.click("#v-tuning h2"); assert seen() == 3; g.reload(); g.wait_for_selector("#v-score"); settled(g); assert seen() == 0; g.click(".float >> text=Cables"); g.click(".pop button:has-text('All of them')"); assert seen() == len(was)
    g.click("#v-raster .x"); expect(g.locator("#said")).to_contain_text("2 modules get their data from the recording again"); expect(foot(g, "tuning")).to_contain_text("Unit 3:"); g.keyboard.press("ControlOrMeta+z"); expect(g.locator("#v-tuning .sub")).to_have_text(same)
    g.click("#v-from-neu h2"); g.keyboard.press("Delete"); assert g.locator("#v-from-neu").count() == 1; expect(g.locator("#said")).to_contain_text("The recording stays")
    more(g, "tuning", "Collapse"); assert port(g, "tuning", "in", "spikes").is_visible() and wires(g) == was; g.keyboard.press("ControlOrMeta+z")                                  # a collapsed module keeps its cables
    path = lambda: g.locator(".wire[data-to=raster] .line").first.get_attribute("d"); d = path(); q = g.locator("#v-from-neu h2").bounding_box(); g.mouse.move(q["x"] + 5, q["y"] + 5); g.mouse.down(); g.mouse.move(q["x"] + 25, q["y"] + 85, steps=3); assert path() != d; g.mouse.up()
    g.click("#v-tuning .m"); assert g.locator(".pop select").first.evaluate("n => n.selectedOptions[0].text").startswith("Same as Spike raster"); g.select_option(".pop select", "4"); g.keyboard.press("Escape"); expect(foot(g, "tuning")).to_contain_text("Unit 5:"); assert (src, "tuning", "spikes") in wires(g)       # its own choice takes the cable out
    say("ok  cables are saved, copied, hidden and put right")

    # 11e. fMRI and EEG: two recordings, and a region passed along
    g = page(); g.goto(URL + "?sample=scan"); g.wait_for_selector(".sets"); add(g, "matrix", "signal"); settled(g); assert wires(g) == {("from-fmri", "matrix", "fmri"), ("from-fmri", "signal", "fmri"), ("from-eeg", "signal", "eeg")}
    port(g, "signal", "in", "fmri").click(); g.select_option(".pop select", "matrix"); g.keyboard.press("Escape"); g.click("#v-matrix .m"); g.select_option(".pop select", "30"); g.keyboard.press("Escape"); region = g.evaluate("__wb.info.fmri.names[30]"); expect(foot(g, "signal")).to_contain_text(region)
    port(g, "signal", "in", "eeg").click(); g.select_option(".pop select", "off"); g.keyboard.press("Escape"); expect(foot(g, "signal")).not_to_contain_text("expected"); expect(g.locator("#v-signal .sure")).to_contain_text("As recorded")
    say("ok  fMRI and EEG cables")

    # 11f. On a phone the same connections are words, and can be changed there
    g = page(has_touch=True); g.set_viewport_size(dict(width=390, height=844)); g.goto(URL + "?sample=neurons"); g.wait_for_selector(".sets"); g.click(".sets button >> nth=1"); settled(g); fed = g.locator("#v-tuning .fed")
    assert g.locator(".port:visible, .wire:visible").count() == 0; expect(fed).to_have_text("Spikes and trials from Neuron recording"); fed.click(); g.select_option(".pop select", "response"); g.click(".pop .btn"); expect(fed).to_have_text("Unit 3 from Response to trials. Trials from Neuron recording")
    say("ok  connections in words on a phone")
    assert not problems, problems


def data_modules_setup(p):
    page, add, ids, box, settled, problems = tools(p)
    port = lambda g, card, side, kind: g.locator(f"#v-{card} .port.{side}[data-port={kind}]")
    sure, fed, foot = (lambda g, c: g.locator(f"#v-{c} .sure")), (lambda g, c: g.locator(f"#v-{c} .fed")), (lambda g, c: g.locator(f"#v-{c} .foot"))
    text = lambda g, c: sure(g, c).inner_text().replace("\n", " ")

    def plug(g, card, name, to):              # by keyboard, like someone who can't use a mouse
        port(g, card, "in", name).focus(); g.keyboard.press("Enter"); g.select_option(".pop select", to); g.keyboard.press("Escape"); g.wait_for_timeout(60); settled(g)

    def band(g, card, lo, hi):
        g.fill(f"#v-{card} input >> nth=0", str(lo)); g.fill(f"#v-{card} input >> nth=1", str(hi)); g.keyboard.press("Enter"); g.keyboard.press("Tab"); g.wait_for_timeout(60); settled(g)

    def stretch(g, a, b):
        g.evaluate("""([a, b]) => { const e = document.querySelectorAll('#v-stretch input[type=range]'), s = (i, v) => { e[i].value = v; e[i].dispatchEvent(new Event('input')); e[i].dispatchEvent(new Event('change')); }; if (b > +e[0].value + 5) { s(1, b); s(0, a); } else { s(0, a); s(1, b); } }""", [a, b]); g.wait_for_timeout(60); settled(g)
    return page, add, ids, box, settled, problems, port, sure, fed, foot, text, plug, band, stretch


def data_modules(p, URL):
    page, add, ids, box, settled, problems, port, sure, fed, foot, text, plug, band, stretch = data_modules_setup(p)

    # 12. Two filters at once, each with its own results. The third copy keeps the recording's
    g = page(); g.goto(URL + "?sample=scan"); g.wait_for_selector(".sets"); add(g, "matrix", "matrix", "matrix", "strongest", "bold", "bold"); settled(g); plain = text(g, "matrix")
    plug(g, "matrix-2", "fmri", "bold"); assert text(g, "matrix-2") == plain; band(g, "bold", 0.01, 0.04); plug(g, "matrix-3", "fmri", "bold-2"); band(g, "bold-2", 0.05, 0.1)
    three = [text(g, c) for c in ("matrix", "matrix-2", "matrix-3")]; assert three[0] == plain and len(set(three)) == 3, three; expect(fed(g, "matrix-2")).to_have_text("Uses only fMRI 0.01 to 0.04 Hz"); expect(sure(g, "bold")).to_contain_text("29 of 239 waves")
    plug(g, "strongest", "fmri", "matrix-2"); expect(fed(g, "strongest")).to_contain_text("0.01 to 0.04 Hz"); g.click("#v-matrix-2 .m"); g.select_option(".pop select", "30"); g.keyboard.press("Escape"); settled(g); region = g.evaluate("__wb.info.fmri.names[30]"); expect(g.locator("#v-strongest .sub")).to_have_text(region); assert port(g, "matrix-2", "in", "fmri").get_attribute("title").startswith("fMRI signals in: from fMRI filter")      # its own region doesn't take the filter out
    say("ok  two filters at once, and settings travel down the cables")

    # 12b. What the page shows, the tables, the script and "How sure?" all agree
    files = {}
    for name in ("Connections", "Connections, fMRI 0.01 to 0.04 Hz", "Connections, fMRI 0.05 to 0.1 Hz"): files[name] = [r.split(",") for r in export(g, name).strip().splitlines()]
    fc = lambda c: g.evaluate("c => { const m = [...document.querySelectorAll('.wire')].find(e => e.dataset.to === c); return m.dataset.from; }", c); assert [fc(c) for c in ("matrix", "matrix-2", "matrix-3")] == ["from-fmri", "bold", "bold-2"]
    values = [float(files[n][1][2]) for n in files]; assert len(set(values)) == 3, values
    s = Session(); s.load_sample(); assert abs(s.part("fmri", hi=0.04)["out"]["fc"][0, 1] - values[1]) < 1e-5 and abs(s.part("fmri", lo=0.05)["out"]["fc"][0, 1] - values[2]) < 1e-5
    rows = {r[0]: r for r in csv.reader(export(g, "How sure we are").splitlines())}; assert "0.01 to 0.04 Hz" in rows["Connections 2"][1] and rows["Connections 2"][4] in three[1] and "try several filters" in rows["Connections 2"][5] and "Hz" not in rows["Connections"][1]
    code = export(g, "Python script"); compile(code, "script.py", "exec"); assert '"hi": 0.04' in code and '"lo": 0.05' in code and "Used only: fMRI 0.01 to 0.04 Hz" in code and "#   fMRI filter -> Connections 2: fMRI 0.01 to 0.04 Hz" in code
    with tempfile.TemporaryDirectory() as d:
        subprocess.run([sys.executable, "-c", code], cwd=d, env={"PYTHONPATH": str(ROOT / "python"), "PATH": "/usr/bin:/bin"}, check=True, capture_output=True)
        made = [r.split(",") for r in (Path(d) / "connectivity_fMRI-0.01-to-0.04-Hz.csv").read_text().splitlines()]; assert float(made[1][2]) == values[1]
    say("ok  tables, script and page agree")

    # 12c. A range that leaves too little, an unplugged filter, a deleted one, undo, and coming back later
    band(g, "bold", 0.01, 0.012); expect(g.locator("#v-matrix-2 .unplugged")).to_contain_text("too little signal"); expect(sure(g, "strongest")).to_contain_text("too little signal"); assert text(g, "matrix") == plain; g.fill("#v-bold input >> nth=0", "0.5"); g.keyboard.press("Enter"); expect(g.locator("#v-bold .side-note")).to_contain_text("must be higher"); band(g, "bold", 0.01, 0.04); assert text(g, "matrix-2") == three[1]
    plug(g, "bold", "fmri", "off"); expect(g.locator("#v-matrix-2 .unplugged")).to_contain_text("Nothing reaches fMRI filter"); expect(sure(g, "strongest")).to_contain_text("Not connected"); g.keyboard.press("ControlOrMeta+z"); settled(g); assert text(g, "matrix-2") == three[1]
    more(g, "bold", "Remove"); settled(g); assert text(g, "matrix-2") == plain and fed(g, "matrix-2").is_hidden(); g.keyboard.press("ControlOrMeta+z"); settled(g); assert text(g, "matrix-2") == three[1]
    g.reload(); g.wait_for_selector("#v-matrix-3"); settled(g); assert [text(g, c) for c in ("matrix", "matrix-2", "matrix-3")] == three
    g.evaluate("""() => { const e = document.querySelectorAll('#v-bold input'); for (const v of [0.03, 0.06, 0.08, 0.04]) { e[1].value = v; e[1].dispatchEvent(new Event('change')); } }"""); g.wait_for_timeout(900); settled(g); assert text(g, "matrix-2") == three[1]          # quick changes: the last one wins
    say("ok  bad ranges, unplugging, deleting, undo and reload")
    assert not problems, problems


def data_modules_more(p, URL):
    page, add, ids, box, settled, problems, port, sure, fed, foot, text, plug, band, stretch = data_modules_setup(p)

    # 12d. An EEG filter reaches everything after it, and a rhythm it removed is said to be gone
    g = page(); g.goto(URL + "?sample=scan"); g.wait_for_selector(".sets"); add(g, "psd", "scalp", "strongest", "spectro", "traces", "waves", "brain", "stretch"); settled(g)
    for c in ("psd", "scalp", "strongest", "spectro", "traces"): plug(g, c, "eeg", "waves")
    band(g, "waves", 4, 30); expect(sure(g, "psd")).to_contain_text("Alpha stands out"); band(g, "waves", 8, 13); expect(sure(g, "psd")).to_contain_text("filter’s own shape"); expect(sure(g, "waves")).to_contain_text("Keeps alpha"); expect(fed(g, "traces")).to_contain_text("EEG 8 to 13 Hz")
    g.click("#band button:has-text('Beta')"); settled(g)
    for c in ("psd", "scalp", "spectro"): expect(sure(g, c)).to_contain_text("outside the EEG filter")
    expect(g.locator("#v-strongest")).to_contain_text("outside the EEG filter"); g.click("#band button:has-text('Alpha')")
    # a stretch of time, for views that can use one
    whole = text(g, "brain"); plug(g, "brain", "time", "stretch"); assert text(g, "brain") == whole; stretch(g, 60, 240); assert text(g, "brain") != whole; expect(fed(g, "brain")).to_have_text("Uses only 1:00 to 4:00"); g.locator("#v-brain select").first.select_option("now"); settled(g); g.locator("#v-brain select").first.select_option("eeg"); settled(g); g.locator("#v-brain select").first.select_option("links"); stretch(g, 60, 90); expect(g.locator("#v-brain .unplugged")).to_contain_text("only 15 images"); stretch(g, 60, 150); expect(g.locator("#v-brain .unplugged")).to_be_hidden()
    say("ok  EEG filter, and a stretch of the scan")

    # 12e. Neurons: a trial type and a stretch of time
    g = page(); g.goto(URL + "?sample=neurons"); g.wait_for_selector(".sets"); add(g, "tuning", "response", "twin", "gaps", "links"); settled(g); assert g.locator(".port[data-port=time]").count() == 0; whole = text(g, "gaps"); expect(foot(g, "response")).to_contain_text("0°,")
    plug(g, "response", "type", "tuning"); plug(g, "twin", "type", "tuning"); b = g.locator("#v-tuning canvas").bounding_box(); g.mouse.click(b["x"] + b["width"] * 0.5, b["y"] + b["height"] / 2); settled(g); expect(foot(g, "response")).to_contain_text("135°,"); expect(foot(g, "twin")).to_contain_text("Trials with 135°"); expect(sure(g, "response")).to_contain_text("during 135° trials")
    g.wait_for_timeout(1300)                 # quicker repeats of a choice count as one step to undo
    g.click("#v-tuning .m"); g.locator(".pop select").last.select_option("90°"); g.keyboard.press("Escape"); settled(g); expect(foot(g, "response")).to_contain_text("90°,"); g.keyboard.press("ControlOrMeta+z"); settled(g); expect(foot(g, "response")).to_contain_text("135°,")
    add(g, "stretch"); expect(g.locator(".port[data-port=time]").first).to_be_visible(); [plug(g, c, "time", "stretch") for c in ("gaps", "links", "response")]; assert text(g, "gaps") == whole; stretch(g, 30, 150); expect(fed(g, "links")).to_have_text("Uses only 0:30 to 2:30"); assert text(g, "gaps") != whole
    t = g.evaluate("(() => { const n = __wb.info.neu, s = n.ticks.subarray(n.start[2], n.start[3]); let k = 0, short = 0, p = null; for (const v of s) { const q = v * n.tick; if (q < 30 || q >= 150) continue; if (p !== null) { k++; short += q - p < 0.0015; } p = q; } return short / k * 100; })()"); expect(sure(g, "gaps")).to_contain_text(f"{t:.2f}%")
    assert len(export(g, "Neurons, 0:30 to 2:30").splitlines()) == 49 and "stretch=[30, 150]" in export(g, "Python script"); stretch(g, 30, 36); expect(sure(g, "response")).to_contain_text("Fewer than 5 trials"); expect(sure(g, "gaps")).to_contain_text("too few"); g.click("#v-stretch button:has-text('All of it')"); settled(g); assert text(g, "gaps") == whole
    q = box(g, "stretch"); a, z = port(g, "stretch", "out", "time").bounding_box(), box(g, "tuning"); g.mouse.move(a["x"] + a["width"] / 2, a["y"] + a["height"] / 2); g.mouse.down(); g.mouse.move(a["x"] + 20, a["y"] + 20); g.mouse.move(z["x"] + 60, z["y"] + 80, steps=3); assert "whole recording" in g.inner_text("#tip"); g.mouse.up(); assert g.locator(".wire[data-kind=time][data-to=tuning]").count() == 1
    say("ok  trial types and stretches of time")

    # 12f. On a phone
    g = page(has_touch=True); g.set_viewport_size(dict(width=390, height=844)); g.goto(URL + "?sample=scan"); g.wait_for_selector(".sets"); g.click("#dock-add"); [g.click(f"[data-id={i}]") for i in ("psd", "waves")]; g.click("#gallery-close"); settled(g)
    fed(g, "psd").click(); g.locator(".pop select").first.select_option("waves"); g.click(".pop .btn"); band(g, "waves", 4, 30); expect(fed(g, "psd")).to_have_text("EEG 4 to 30 Hz from EEG filter"); assert g.evaluate("document.documentElement.scrollWidth") <= 390
    say("ok  filters on a phone")
    assert not problems, problems


def appearance(p, URL):
    page, add, ids, box, settled, problems = tools(p)
    css = lambda g, k: g.evaluate("(k) => getComputedStyle(document.documentElement).getPropertyValue(k).trim()", k)
    field = lambda g, label: g.locator(f'.panel [aria-label="{label}"]')
    undo = lambda g: (g.evaluate("document.activeElement.blur()"), g.keyboard.press("ControlOrMeta+z"), g.wait_for_timeout(120))
    pixel = lambda g, card: g.evaluate("(s) => { const c = document.querySelector(s), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data, n = {}; for (let i = 0; i < d.length; i += 4) { const k = [d[i], d[i + 1], d[i + 2]].join(); n[k] = (n[k] || 0) + 1; } return n; }", f"#v-{card} canvas")

    def move(g, label, value, sel=".panel"):                   # what a color picker or a slider does when it's let go
        g.evaluate("([s, l, v]) => { const e = document.querySelector(`${s} [aria-label=\"${l}\"]`); e.value = v; e.dispatchEvent(new Event('input')); e.dispatchEvent(new Event('change')); }", [sel, label, value]); g.wait_for_timeout(120)

    def look(g, card):
        more(g, card, "Appearance"); g.locator(".panel details").evaluate_all("a => a.forEach(e => { e.open = true; })")

    # 13. A ready-made theme, by keyboard. It recolors the page and the drawings, keeps the data colors, and calculates nothing
    g = page(color_scheme="dark"); g.goto(URL + "?sample=neurons"); g.wait_for_selector(".sets"); add(g, "tuning", "raster", "gaps", "response"); settled(g); calls = []; g.on("request", lambda r: calls.append(r.url) if r.method == "POST" else None); neu, bg = css(g, "--neu"), css(g, "--bg")
    g.focus(".theme-menu summary"); g.keyboard.press("Enter"); assert g.locator(".tiles button").count() == 8; g.focus(".tiles [data-id=crimson]"); g.keyboard.press("Enter"); g.wait_for_timeout(200); assert css(g, "--bg") != bg and css(g, "--neu") == neu; expect(g.locator(".tiles [data-id=crimson]")).to_be_focused(); plot = ",".join(str(int(css(g, "--plot")[i:i + 2], 16)) for i in (1, 3, 5)); assert plot in pixel(g, "gaps") or "0,0,0" in pixel(g, "gaps")
    g.reload(); g.wait_for_selector("#v-gaps"); settled(g); assert g.evaluate("document.documentElement.dataset.look") == "crimson"; g.goto(URL.replace("workbench/", "learn/lif/")); assert css(g, "--bg") != bg and g.locator(".tiles, .panel").count() == 0; g.goto(URL + "?sample=neurons"); g.wait_for_selector("#v-gaps"); settled(g); calls.clear()
    say("ok  ready-made themes, on every page")

    # 13b. The editor: a change makes a copy, clashes get a fix that works, and undo takes each step back
    g.click(".theme-menu summary"); g.click(".edit"); expect(g.locator(".panel h2")).to_have_text("Theme"); expect(g.locator(".panel .warns")).to_contain_text("easy to read"); move(g, "Second neuron", "#a98fe0"); expect(g.locator(".panel .hd small")).to_have_text("My theme, made from Crimson"); expect(g.locator(".panel .warn")).to_contain_text("look alike"); assert css(g, "--mate") == "#a98fe0"
    g.click(".panel .warn .btn >> nth=0"); expect(g.locator(".panel .warns")).to_contain_text("easy to read"); assert css(g, "--mate") != "#a98fe0"; undo(g); assert css(g, "--mate") == "#a98fe0"; g.click(".panel .btn:has-text('Keep mine')"); expect(g.locator(".panel .warns")).to_contain_text("You kept a color"); undo(g); assert css(g, "--mate") != "#a98fe0" and g.evaluate("neuroTheme.use") == "crimson"
    bar = css(g, "--bar"); move(g, "Modules", "#4a2a2a"); assert css(g, "--bar") != bar                                      # title bars go with their modules
    g.click(".panel .r.ch:has-text('Modules') .rs"); assert css(g, "--bar") == bar; g.click(".panel .seg button:has-text('Large')"); assert css(g, "--text") == "1.15"; g.fill(".panel .find", "cable"); assert g.eval_on_selector_all(".panel .r:not([hidden]) .l", "a => a.filter(e => e.offsetParent).map(e => e.textContent)") == ["Hang", "Thickness", "Style"]; g.keyboard.press("Tab")
    curves = lambda: g.eval_on_selector_all(".wire .line", "a => a.map(e => e.getAttribute('d')).join()")
    was = curves(); move(g, "Hang", "0"); g.wait_for_timeout(150); assert curves() != was, was; g.fill(".panel .find", "zzz"); expect(g.locator(".panel .bd")).to_contain_text("Nothing matches"); g.fill(".panel .find", ""); assert not calls, calls
    move(g, "Name", "Lab talk"); g.reload(); g.wait_for_selector("#v-gaps"); settled(g); assert css(g, "--text") == "1.15" and css(g, "--hang") == "0"; g.click(".theme-menu summary"); expect(g.locator(".tiles button[aria-pressed=true]")).to_have_text("Lab talk"); g.click(".edit")
    say("ok  theme editor: copies, warnings, fixes, search, undo and reload")

    # 13c. Theme files
    with g.expect_download() as d: g.click(".panel .btn:has-text('Export')")
    raw = Path(d.value.path()).read_text(); assert d.value.suggested_filename == "lab-talk.neurobridge-theme.json" and "Simulated" not in raw and "neuron" not in raw.replace("neurobridge", "")
    send = lambda name, t: (g.set_input_files(".panel input[type=file]", dict(name=name, mimeType="application/json", buffer=t.encode())), g.wait_for_timeout(250), g.inner_text("#said"))[2]
    assert "Lab talk 2 added" in send("a.json", raw); assert "isn’t a theme file" in send("b.json", "{"); assert "isn’t a NeuroBridge" in send("c.json", '{"a": 1}'); assert "too big" in send("d.json", " " * 200000)
    t = send("e.json", '{"neurobridge":"theme","name":"<img src=x onerror=window.bad=1>","dark":{"--neu":"url(https://example.com/x)","--eeg":"#ffcc00"},"set":{"corner":999}}'); assert "2 settings" in t and css(g, "--eeg") == "#ffcc00" and css(g, "--neu") == neu; g.wait_for_timeout(200); assert g.evaluate("window.bad") is None
    g.locator(".panel details").evaluate("e => { e.open = true; }"); g.click(".panel .btn:has-text('Delete this theme')"); assert g.evaluate("neuroTheme.mine.length") == 2; g.click("#said button") if g.locator("#said button").count() else undo(g); assert g.evaluate("neuroTheme.mine.length") == 3; g.click(".panel .btn:has-text('Reset all')"); assert css(g, "--eeg") != "#ffcc00"; g.keyboard.press("Escape"); assert g.locator(".panel").count() == 0
    say("ok  theme files, good and bad")

    # 14. One module's look. Only it changes, cut axes say so, and the title goes wherever its name does
    g = page(color_scheme="dark"); g.goto(URL + "?sample=neurons"); g.wait_for_selector(".sets"); add(g, "tuning", "tuning", "response", "gaps"); settled(g); calls = []; g.on("request", lambda r: calls.append(r.url) if r.method == "POST" else None);
    look(g, "tuning"); expect(g.locator("#v-tuning.styling")).to_be_visible(); move(g, "Title", "Unit 3 <i>likes</i> 0°"); expect(g.locator("#v-tuning h2")).to_have_text("Unit 3 <i>likes</i> 0°"); move(g, "Line color", "#33ddcc"); move(g, "Line thickness", "5"); assert "51,221,204" in pixel(g, "tuning") and "51,221,204" not in pixel(g, "tuning-2")          # making room for the panel may redraw the other one, never recolor it
    move(g, "Highest value", "10"); expect(g.locator("#v-tuning .limits")).to_have_text("Values above 10 are cut off."); move(g, "Lowest value", "20"); expect(g.locator("#said")).to_contain_text("must be above the lowest"); move(g, "Lowest value", "2"); expect(g.locator("#v-tuning .limits")).to_contain_text("starts at 2, not zero"); move(g, "Note", "Compare with <b>Unit 12</b>"); expect(g.locator("#v-tuning .noted")).to_have_text("Compare with <b>Unit 12</b>"); assert not calls, calls
    whole = g.inner_text("#v-tuning .what"); g.click(".panel .seg button:has-text('Mark only')"); expect(g.locator("#v-tuning .what")).to_be_hidden(); expect(g.locator("#v-tuning .sure b")).to_be_visible(); g.click("#v-tuning .sure button"); expect(g.locator("#v-tuning .what")).to_have_text(whole); g.click("#v-tuning .sure button")
    rows = {r[0]: r for r in csv.reader(export(g, "How sure we are").splitlines())}; mine = rows["Unit 3 <i>likes</i> 0° (Tuning curve)"]; assert "starts at 2" in mine[1] and mine[4] == whole; code = export(g, "Python script"); compile(code, "s.py", "exec"); assert "likes</i> 0° (Tuning curve)" in code
    with g.expect_download() as d: more(g, "tuning", "Save picture")
    tall = g.evaluate("async (b) => { const i = await createImageBitmap(await (await fetch('data:image/png;base64,' + b)).blob()); return [i.width, i.height]; }", base64.b64encode(Path(d.value.path()).read_bytes()).decode()); c = g.evaluate("(() => { const c = document.querySelector('#v-tuning canvas'); return [c.clientWidth, c.clientHeight]; })()"); assert tall[1] * c[0] / tall[0] > c[1] + 34 + 3 * 16, (tall, c)         # the note, the cut axis and "How sure?" are in the picture
    say("ok  one module's look, in the page, pictures and exports")

    # 14b. Copying a look, undo, duplicate, reload, reset, and a deleted module closing its panel
    look(g, "tuning"); g.click(".panel .btn:has-text('Copy look to')"); assert g.locator(".pop button:has-text('Time between spikes')").count() == 1; g.click(".pop button:has-text('Tuning curve 2')"); settled(g); assert "51,221,204" in pixel(g, "tuning-2") and g.inner_text("#v-tuning-2 h2") == "Tuning curve"; undo(g); assert "51,221,204" not in pixel(g, "tuning-2")
    g.keyboard.press("Escape"); more(g, "tuning", "Duplicate"); settled(g); assert g.inner_text("#v-tuning-3 h2") == "Unit 3 <i>likes</i> 0°"; g.reload(); g.wait_for_selector("#v-tuning-3"); settled(g); expect(g.locator("#v-tuning-3 .limits")).to_contain_text("Values above 10")
    look(g, "tuning"); g.click(".panel .btn:has-text('Reset this module')"); g.wait_for_timeout(150); expect(g.locator("#v-tuning h2")).to_have_text("Tuning curve"); assert g.locator("#v-tuning .limits").is_hidden() and g.locator(".panel .r.ch").count() == 0; undo(g); expect(g.locator("#v-tuning h2")).to_contain_text("likes"); expect(field(g, "Title")).to_have_value("Unit 3 <i>likes</i> 0°"); g.click("#v-tuning .x"); assert g.locator(".panel").count() == 0
    say("ok  looks are copied, undone, duplicated and kept")

    # 14c. Color maps, and how far they reach
    g = page(color_scheme="light"); g.goto(URL + "?sample=scan"); g.wait_for_selector(".sets"); add(g, "matrix", "matrix", "scalp"); settled(g); look(g, "matrix"); g.wait_for_timeout(500); mean = lambda c: (lambda n: np.average([[int(v) for v in k.split(",")] for k in n], axis=0, weights=list(n.values())))(pixel(g, c)); far = lambda x, y: np.abs(x - y).max(); a, b = mean("matrix"), mean("matrix-2"); g.click(".maps label:has-text('Violet to yellow')"); g.wait_for_timeout(150); assert far(mean("matrix"), a) > 3 and far(mean("matrix-2"), b) < 1, (a, b, mean("matrix"), mean("matrix-2")); move(g, "Colors reach", "0.4"); expect(g.locator("#v-matrix .limits")).to_contain_text("±0.4"); expect(g.locator("#v-matrix .lg")).to_contain_text("0.4"); g.uncheck(".panel [aria-label=Legend]"); expect(g.locator("#v-matrix .lg")).to_be_hidden(); expect(g.locator("#v-matrix .limits")).to_be_visible()
    g.click(".panel .hd .btn"); look(g, "scalp"); assert g.locator(".maps label").count() == 4 and "zero" in g.inner_text(".panel .bd"); g.keyboard.press("Escape"); g.click("#v-scalp .seg button:has-text('Average')"); look(g, "scalp"); expect(g.locator(".maps")).to_contain_text("Gray"); g.click("#add-btn"); assert g.locator(".panel").count() == 0 and g.locator("#gallery").is_visible(); g.click("#gallery-close")
    say("ok  color maps")

    # 14d. On a phone, both are sheets
    g = page(has_touch=True); g.set_viewport_size(dict(width=390, height=844)); g.goto(URL + "?sample=neurons"); g.wait_for_selector(".sets"); g.click("#dock-add"); g.click("[data-id=tuning]"); g.click("#gallery-close"); settled(g); more(g, "tuning", "Appearance"); expect(g.locator(".panel.sheet")).to_be_visible(); move(g, "Title", "Mine"); small = g.eval_on_selector_all(".panel button, .panel select, .panel .sw, .panel summary", "a => a.filter(e => e.offsetParent && e.getBoundingClientRect().height < 40).map(e => e.className + e.textContent)"); assert small == [], small; g.click(".panel .hd .btn"); expect(g.locator("#v-tuning h2")).to_have_text("Mine")
    g.click("#more-btn"); g.click(".theme-menu summary"); g.click(".tiles [data-id=copper]"); g.click(".edit"); expect(g.locator(".panel.sheet h2")).to_have_text("Theme"); assert g.evaluate("document.documentElement.scrollWidth") <= 390; g.keyboard.press("Shift+Tab"); assert g.evaluate("document.querySelector('.panel').contains(document.activeElement)"); g.locator(".shade").last.click(position=dict(x=10, y=10)); assert g.locator(".panel").count() == 0
    say("ok  themes and looks on a phone")
    assert not problems, problems


def looks(p, URL):
    page, add, ids, box, settled, problems = tools(p)

    # 9. Themes: chosen by keyboard, remembered on every page, followed by drawings and saved pictures
    HOME, dark, light = URL.replace("workbench/", ""), [(0x32, 0x36, 0x3D), (0x1B, 0x1D, 0x21)], [(0xE6, 0xE8, 0xEB), (0xF6, 0xF7, 0xF8)]
    g = page(color_scheme="dark"); g.goto(URL + "?sample=neurons"); g.wait_for_selector(".sets"); add(g, "tuning", "raster"); settled(g)
    now = lambda: g.evaluate("document.documentElement.dataset.theme")

    def picture():
        with g.expect_download() as d:
            more(g, "tuning", "Save picture")
        return [tuple(c) for c in g.evaluate("""async (b) => { const i = await createImageBitmap(await (await fetch('data:image/png;base64,' + b)).blob()), c = new OffscreenCanvas(i.width, i.height).getContext('2d', { willReadFrequently: true }); c.drawImage(i, 0, 0);
            return [[2, 2], [2, Math.round(40 * devicePixelRatio)]].map(([x, y]) => [...c.getImageData(x, y, 1, 1).data].slice(0, 3)); }""", base64.b64encode(Path(d.value.path()).read_bytes()).decode())]
    calls = []; g.on("request", lambda r: calls.append(r.url) if r.method == "POST" else None)
    assert now() == "dark" and picture() == dark, picture()
    g.focus(".theme-menu summary"); g.keyboard.press("Enter"); [g.keyboard.press("Tab") for _ in range(9)]; g.keyboard.press("ArrowDown"); g.keyboard.press("ArrowDown"); g.wait_for_timeout(200)
    assert now() == "light" and picture() == light, (now(), picture())
    assert not calls, calls                                                  # a new look never recalculates anything
    g.keyboard.press("Escape"); g.reload(); assert now() == "light"
    for where in (HOME, HOME + "learn/lif/"):
        g.goto(where); assert now() == "light"; g.click(".theme-menu summary"); g.click("text=Dark"); assert now() == "dark"; g.click("text=Light")
    g.click(".theme-menu summary") if g.locator(".theme-menu[open]").count() == 0 else None
    g.click("text=Match my computer"); assert now() == "dark"; g.emulate_media(color_scheme="light"); g.wait_for_timeout(100); assert now() == "light"
    say("ok  dark, light and match-my-computer")

    # 10. The bar of views, and the lesson's three parts
    g = page(); g.goto(URL + "?sample=neurons"); g.wait_for_selector(".sets"); assert g.locator("#foot").is_hidden(); add(g, "tuning", "types")
    b = g.locator("#view-list button", has_text="Tuning curve"); expect(b).to_have_attribute("aria-pressed", "true"); b.click(); assert ids(g) == ["types"]; expect(b).to_have_attribute("aria-pressed", "false"); b.click(); assert ids(g) == ["tuning", "types"]
    add(g, "raster", "cells", "response", "links", "gaps", "rhythm", "rate", "pair"); assert g.evaluate("document.body.scrollWidth <= innerWidth && document.querySelector('.site-head').getBoundingClientRect().left === 0")
    g.goto(HOME + "learn/lif/")
    for amps, rate, words in (("1.8", "50", "Can you go lower?"), ("1.5", "0", "It’s silent."), ("1.51", None, "as low as this slider goes")):
        g.fill("#p-I", amps); expect(g.locator("#p-goal")).to_contain_text(words); assert rate is None or g.locator("#p-rate").inner_text() == rate
    for where in (HOME, HOME + "learn/lif/"):
        g.set_viewport_size(dict(width=390, height=844)); g.goto(where); g.wait_for_timeout(300); assert g.evaluate("document.documentElement.scrollWidth") <= 390, where
    say("ok  bar of views, lesson opening, and every page fits a phone")

    # 10b. A font server that never answers doesn't hold anything up
    for where in ("**://fonts.googleapis.com/**", "**://fonts.gstatic.com/**"):
        g = page(); g.route(where, lambda r: None); g.goto(URL + "?sample=neurons", wait_until="commit"); g.wait_for_selector(".sets", timeout=15000); add(g, "raster"); settled(g)
        g.goto(HOME + "learn/lif/", wait_until="commit"); expect(g.locator("#p-rate")).to_have_text("50", timeout=8000)
    say("ok  starts without the fonts")

    if SHOTS:
        for scheme in ("dark", "light"):
            g = page(color_scheme=scheme); g.set_viewport_size(dict(width=1512, height=900)); g.goto(URL + "?sample=neurons"); g.wait_for_selector(".sets")
            add(g, "raster", "cells", "response", "tuning", "links"); g.wait_for_timeout(400)
            g.evaluate("""() => { const h = JSON.parse(localStorage['neurobridge.canvas.v2']), at = { 'from-neu': [0, 0, 240, 210], raster: [300, 0, 620, 360], cells: [960, 0, 480, 360], response: [300, 400, 380, 400], tuning: [720, 400, 300, 400], links: [1060, 400, 380, 400] }; h.neurons.items.forEach((i) => { [i.x, i.y, i.w, i.h] = at[i.view]; }); h.neurons.look = { x: 16, y: 16, z: .85 }; window.addEventListener('pagehide', () => { localStorage['neurobridge.canvas.v2'] = JSON.stringify(h); }); }""")
            g.reload(); g.wait_for_selector("#v-links"); g.evaluate("__wb.t = 40"); g.fill("#time", "40"); settled(g); g.evaluate("document.activeElement.blur()"); g.wait_for_timeout(1500); g.screenshot(path=SHOTS / f"workbench-{scheme}.png")
    assert not problems, problems


def run(part, port):
    server = subprocess.Popen([sys.executable, "-m", "neurobridge", "--no-browser", "--port", str(port)], cwd=ROOT / "python", stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        time.sleep(1.5)
        with sync_playwright() as p:
            part(p, f"http://localhost:{port}/workbench/")
    finally:
        server.terminate()


if __name__ == "__main__":       # the parts don't depend on each other, so they run side by side
    sys.path.insert(0, str(Path(__file__).parent))
    from clean_part import cleaning
    from lfp_part import brain_waves
    from lab_part import simulating, simulating_more
    from final_part import together, twenty
    from explain_part import explained
    from tools_part import sending
    from learn_part import reading_out, reading_scans
    from own_part import given_modules, own_modules
    from hostile_part import hostile_greed, hostile_memory, hostile_network, hostile_page, hostile_seal
    from compare_part import comparing
    from events_part import event_files, events
    from spaces_part import workspaces
    from tuning_part import tuning
    parts = (free_canvas, model_and_trust, one_recording, cables, data_modules, data_modules_more, free_canvas_more, appearance, looks, files, events, event_files, comparing, tuning, workspaces, cleaning, brain_waves, simulating, simulating_more, hostile_network, hostile_page, hostile_greed, hostile_memory, hostile_seal, own_modules, given_modules, reading_out, reading_scans, sending, explained, together, twenty)
    wanted = [q for q in sys.argv[1:] if not Path(q).is_dir()]         # names of parts, to run only those
    with ProcessPoolExecutor(8) as pool:
        jobs = [pool.submit(run, part, 8802 + 2 * k) for k, part in enumerate(parts) if not wanted or part.__name__ in wanted]
        for j in jobs:
            j.result()
    print("all passed")
