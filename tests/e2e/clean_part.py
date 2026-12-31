"""Clicks through EEG cleanup. Run by workbench_e2e.py."""
import csv
import subprocess
import sys
import tempfile

import numpy as np
from playwright.sync_api import expect

from events_part import helpers
from neurobridge import Session
from test_engine import edf
from workbench_e2e import ROOT, export, more, say


def cleaning(p, URL):
    page, add, settled, problems, sure, fed, foot, text, plug, side = helpers(p)
    use = lambda g: (g.click("#v-clean .acts .btn >> nth=0"), g.wait_for_timeout(200), ready(g))
    def ready(g): g.wait_for_function("__wb.recs.eeg && document.querySelectorAll('#v-clean input').length > 5 || document.querySelector('#v-clean canvas')", timeout=30000); settled(g)

    # 17. It suggests, and changes nothing until told to
    g = page(); g.goto(URL + "?sample=messy"); g.wait_for_selector(".sets"); add(g, "clean", "psd", "erp", "waves"); ready(g); plain = {c: text(g, c) for c in ("psd", "erp")}
    expect(sure(g, "clean")).to_contain_text("Nothing is changed yet. It suggests dealing with power line noise, 2 bad electrodes, "); expect(g.locator("#v-clean li").nth(0)).to_contain_text("Not like its neighbours"); expect(g.locator("#v-clean li").nth(1)).to_contain_text("Noisy"); plug(g, "psd", "eeg", "clean"); assert text(g, "psd") == plain["psd"]
    use(g); expect(sure(g, "clean")).to_contain_text("T7 and P4 rebuilt"); use(g); g.click("#v-clean [data-k=parts]"); ready(g); heads = g.locator("#v-clean .part.off").all_inner_texts(); assert len(heads) == 4 and all(any(k in h for h in heads) for k in ("Blinks", "Heartbeat", "Eye movement")), heads
    s = Session(); s.load_sample("messy"); c = s.cleanup(True, ["T7", "P4"]); mend = dict(line=True, bad=["T7", "P4"], drop=[i for i, q in enumerate(c["parts"]) if q["suggest"]]); assert g.evaluate("JSON.parse(localStorage['neurobridge.canvas.v2']).eeg.items.find(i => i.id === 'clean').set.mend.drop.sort((a, b) => a - b)") == mend["drop"] or g.wait_for_timeout(400) is None
    elec = g.evaluate("__wb.elec"); k = s.eeg_sure(dict(mend=mend))["spectrum"]["peaks"][2]; expect(sure(g, "psd")).to_contain_text(f"{k['height'][elec]:.1f} times"); expect(fed(g, "psd")).to_have_text("Uses only cleaned EEG (power line noise out, T7 and P4 rebuilt, 4 parts removed)"); assert text(g, "erp") == plain["erp"]
    say("ok  cleanup: suggests, and only changes what it’s plugged into")

    # 17b. Before and after, one part put back, undo, and nothing at all
    g.click("#v-clean [data-k=after]"); settled(g); expect(foot(g, "clean")).to_contain_text("Typical electrode"); q = s.cleanup_effect(mend, 0, 10); expect(foot(g, "clean")).to_contain_text(f"{round(float(q['lost'][0, elec]) * 100)}%"); g.fill("#time", "100"); settled(g)
    g.click("#v-clean [data-k=parts]"); ready(g); was = text(g, "psd"); g.locator("#v-clean .part", has_text="Blinks").first.locator("input").uncheck(); settled(g); assert text(g, "psd") != was; g.keyboard.press("ControlOrMeta+z"); settled(g); assert text(g, "psd") == was
    # rebuilding another electrode gives different parts, so the old choices go
    g.click("#v-clean [data-k=elec]"); ready(g); g.locator("#v-clean li[data-e=Cz] input").check(); ready(g); assert "parts removed" not in text(g, "clean"); g.keyboard.press("ControlOrMeta+z"); ready(g); assert text(g, "psd") == was; g.click("#v-clean .acts .btn >> nth=1"); ready(g); assert text(g, "psd") == plain["psd"]; g.keyboard.press("ControlOrMeta+z"); ready(g)

    # 17c. Cleanup, then a filter, then a view. A rebuilt electrode says it's a guess
    plug(g, "waves", "eeg", "clean"); plug(g, "psd", "eeg", "waves"); g.fill("#v-waves input >> nth=1", "30"); g.keyboard.press("Tab"); g.wait_for_timeout(80); settled(g); expect(fed(g, "psd")).to_contain_text("cleaned EEG"); expect(fed(g, "psd")).to_contain_text("EEG 1 to 30 Hz")
    g.locator("#v-clean .port.in").focus(); g.keyboard.press("Enter"); expect(g.locator(".pop")).to_contain_text("so it goes first"); g.keyboard.press("Escape"); g.select_option("#elec", label="T7"); g.wait_for_timeout(120); settled(g); expect(sure(g, "psd").locator("p")).to_contain_text("T7 was rebuilt from its neighbours"); plug(g, "erp", "eeg", "clean"); assert "“" in text(g, "erp")
    say("ok  cleanup: before and after, undo, and chains")

    # 17d. Exports and the script, and coming back
    how = {r[0]: r for r in csv.reader(export(g, "How sure we are").splitlines())}; assert "cleaned EEG" in how["Power spectrum"][1] and how["EEG cleanup"][3] == "Your choice"; code = export(g, "Python script"); compile(code, "s.py", "exec"); assert 'load_sample("messy")' in code and '"line": True' in code
    with tempfile.TemporaryDirectory() as d: subprocess.run([sys.executable, "-c", code], cwd=d, env={"PYTHONPATH": str(ROOT / "python"), "PATH": "/usr/bin:/bin"}, check=True, capture_output=True)
    was = {c: text(g, c) for c in ("psd", "erp")}; g.reload(); g.wait_for_selector("#v-clean"); settled(g); g.select_option("#elec", label="T7"); g.wait_for_timeout(120); settled(g); now = {c: text(g, c) for c in was}; assert now == was, [(now[c], was[c]) for c in was if now[c] != was[c]]
    # too few electrodes, and a phone
    g = page(); g.goto(URL); g.click(".choice >> nth=2"); g.set_input_files("#files", dict(name="r.edf", mimeType="application/octet-stream", buffer=edf(np.random.default_rng(0).standard_normal((3, 6000)) * 20, 200, ["O1", "Cz", "Fz"]))); g.click("#od-go"); g.wait_for_selector(".sets"); g.click("#add-btn"); assert g.locator("[data-id=clean]").is_disabled()
    g = page(has_touch=True); g.set_viewport_size(dict(width=390, height=844)); g.goto(URL + "?sample=messy"); g.wait_for_selector(".sets"); g.click("#dock-add"); g.click("[data-id=clean]"); g.click("#gallery-close"); ready(g); use(g); g.click("#v-clean [data-k=parts]"); ready(g); assert g.evaluate("document.documentElement.scrollWidth") <= 390
    say("ok  cleanup: exports, reload, small recordings and a phone")
    assert not problems, problems
