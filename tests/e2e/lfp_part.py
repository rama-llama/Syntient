"""Clicks through the views that link spikes with brain waves. Run by workbench_e2e.py."""
import csv
import re
import subprocess
import sys
import tempfile

import numpy as np
from playwright.sync_api import expect

from events_part import helpers
from neurobridge import Session
from test_lfp import with_lfp
from test_neurons import nwb, trains
from workbench_e2e import ROOT, export, say

VIEWS = ("lfpraw", "around", "follows", "phases")


def brain_waves(p, URL):
    page, add, settled, problems, sure, fed, foot, text, plug, side = helpers(p)
    def choose(g, box, **how): g.select_option(box, **how); g.wait_for_timeout(150); settled(g)

    # 18. The screen shows what Python gives, on a channel clear of the neuron's own spikes
    s = Session(); info = s.load_sample("neurons")["neu"]; f = info["lfp"]; q = s.spikes_and_waves(12, f["clear"][12]); k = int(q["ppc"].argmax())
    g = page(); g.goto(URL + "?sample=neurons"); g.wait_for_selector(".sets"); add(g, *VIEWS); settled(g); choose(g, "#unit", label="Unit 13")
    expect(sure(g, "follows")).to_contain_text(f"follows waves near {q['f'][k]:.0f} Hz: {q['ppc'][k]:.3f}"); expect(sure(g, "phases")).to_contain_text(f"{round(float(np.degrees(q['phase'][k])))}°"); expect(sure(g, "around")).to_have_attribute("data-level", "yes")
    expect(g.locator("#chan-note")).to_contain_text(f"{f['names'][f['clear'][12]]}, {round(f['um'][12][f['clear'][12]])} µm from the neuron")

    # 18b. On its own electrode, a neuron that follows nothing must never look clear
    fast = s.neu["truth"]["fast"]; u = next(u for u in range(48) if not fast[u] and f["um"][u][f["near"][u]] < 25 and len(s.neu["units"][u]["spikes"]) > 800)
    choose(g, "#unit", label=info["names"][u]); expect(g.locator("#chan-note")).not_to_contain_text("close enough"); choose(g, "#chan", value=str(f["near"][u])); expect(g.locator("#chan-note")).to_contain_text("close enough to pick up its spikes")
    for c in ("around", "follows", "phases"): expect(sure(g, c)).to_have_attribute("data-level", "no"); expect(sure(g, c)).to_contain_text("leak")
    # A trace of them reaches the usual channel too, at fast rhythms. That must not look clear either
    choose(g, "#chan", value="-1"); choose(g, "#unit", label="Unit 3"); q3 = s.spikes_and_waves(2, f["clear"][2]); assert (q3["p"][q3["f"] >= 50] < .05).any(); expect(sure(g, "follows")).to_have_attribute("data-level", "no"); expect(sure(g, "follows")).to_contain_text("made of spikes"); assert sure(g, "phases").get_attribute("data-level") != "yes"
    say("ok  brain waves: same numbers as Python, and its own spikes are never called a rhythm")

    # 18c. A channel and a rhythm travel along a cable, by clicking
    choose(g, "#unit", label="Unit 13"); choose(g, "#chan", value="-1"); plug(g, "follows", "lfp", "lfpraw"); was = text(g, "around")
    g.click("#v-lfpraw .m"); g.locator(".pop label", has_text="LFP channel").locator("select").select_option("3"); g.keyboard.press("Escape"); g.wait_for_timeout(150); settled(g); b = g.locator("#v-lfpraw canvas").bounding_box(); g.mouse.click(b["x"] + b["width"] / 2, b["y"] + 14 + (b["height"] - 44) * 12.5 / 16); g.wait_for_timeout(150); settled(g)
    other = s.spikes_and_waves(12, 12); expect(sure(g, "follows")).to_contain_text(f"{other['ppc'].max():.3f}" if (other["p"] < .05).any() else "no rhythm"); assert text(g, "around") == was; g.wait_for_timeout(1300); g.keyboard.press("ControlOrMeta+z"); g.keyboard.press("ControlOrMeta+z"); settled(g); expect(sure(g, "follows")).to_contain_text(f"{q['ppc'][k]:.3f}")
    plug(g, "phases", "lfp", "follows"); b = g.locator("#v-follows canvas").bounding_box(); g.mouse.click(b["x"] + 52 + (b["width"] - 64) * 0.2, b["y"] + b["height"] / 2); g.wait_for_timeout(150); settled(g); at = float(re.search(r"([\d.]+) Hz", foot(g, "phases").inner_text())[1]); assert 3 < at < 6, at; expect(sure(g, "phases")).to_have_attribute("data-level", "none"); g.mouse.click(b["x"] + 52 + (b["width"] - 64) * 0.2, b["y"] + b["height"] / 2); g.wait_for_timeout(150); settled(g)          # the same rhythm again lets go
    expect(foot(g, "phases")).to_contain_text("the rhythm it follows most"); plug(g, "around", "lfp", "off"); expect(g.locator("#v-around .unplugged")).to_contain_text("LFP"); g.keyboard.press("ControlOrMeta+z"); settled(g); assert text(g, "around") == was
    g.click("#v-follows .m"); g.locator(".pop label", has_text="Rhythm").locator("select").select_option(index=5); g.keyboard.press("Escape"); g.wait_for_timeout(150); settled(g); assert "follows most" not in foot(g, "phases").inner_text(); g.keyboard.press("ControlOrMeta+z"); settled(g); expect(foot(g, "phases")).to_contain_text("follows most")
    say("ok  brain waves: channels and rhythms on cables, and undo")

    # 18d. Exports, the script with the same numbers, and coming back
    how = {r[0]: r for r in csv.reader(export(g, "How sure we are").splitlines())}; assert how["Rhythms it follows"][3] == "Clear", how["Rhythms it follows"]
    code = export(g, "Python script"); compile(code, "s.py", "exec"); assert f"s.spikes_and_waves(12, {f['clear'][12]}" in code
    with tempfile.TemporaryDirectory() as d: subprocess.run([sys.executable, "-c", code], cwd=d, env={"PYTHONPATH": str(ROOT / "python"), "PATH": "/usr/bin:/bin"}, check=True, capture_output=True)
    choose(g, "#chan", value="12"); was = {c: text(g, c) for c in VIEWS[1:]}; g.wait_for_timeout(500); g.reload(); g.wait_for_selector("#v-phases"); settled(g); choose(g, "#unit", label="Unit 13"); choose(g, "#chan", value="12"); assert {c: text(g, c) for c in was} == was

    # 18e. A file with LFP, a file without, and a phone
    def opened(raw, **kw):
        g = page(**kw); g.goto(URL); g.click(".choice >> nth=2"); g.set_input_files("#files", dict(name="r.nwb", mimeType="application/octet-stream", buffer=raw)); g.click("#od-go"); g.wait_for_selector(".sets"); return g
    raw = nwb(trains(3, 60)); g = opened(raw); g.click("#add-btn"); assert g.locator("[data-id=follows]").is_disabled(); expect(g.locator("[data-id=follows]")).to_contain_text("this recording has none")
    x = (np.random.default_rng(3).standard_normal((60000, 4)) * 80).astype(np.float32); g = opened(with_lfp(raw, x, 1000.0)); add(g, *VIEWS); settled(g); expect(sure(g, "lfpraw")).to_contain_text("4 channels"); assert sure(g, "follows").get_attribute("data-level") in ("no", "none")
    g = page(has_touch=True); g.set_viewport_size(dict(width=390, height=844)); g.goto(URL + "?sample=neurons"); g.wait_for_selector(".sets")
    for c in VIEWS: g.click("#dock-add"); g.click(f"[data-id={c}]"); g.click("#gallery-close")
    settled(g); assert g.evaluate("document.documentElement.scrollWidth") <= 390
    say("ok  brain waves: exports, reload, files with and without LFP, and a phone")
    assert not problems, problems
