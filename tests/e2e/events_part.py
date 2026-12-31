"""Clicks through the views of what happens after events. Run by workbench_e2e.py."""
import csv
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np
from playwright.sync_api import expect

from test_engine import edf
from test_events import BIDS, edf_plus
from neurobridge import Session
from workbench_e2e import ROOT, export, more, say, tools

VIEWS = ("happened", "erp", "erpmap", "evpower", "active", "evshape")


def helpers(p):
    page, add, ids, box, settled, problems = tools(p)
    sure, fed, foot = (lambda g, c: g.locator(f"#v-{c} .sure")), (lambda g, c: g.locator(f"#v-{c} .fed")), (lambda g, c: g.locator(f"#v-{c} .foot"))
    text = lambda g, c: sure(g, c).inner_text().replace("\n", " ")

    def plug(g, card, name, to):
        g.locator(f"#v-{card} .port.in[data-port={name}]").focus(); g.keyboard.press("Enter"); g.select_option(".pop select", to); g.keyboard.press("Escape"); g.wait_for_timeout(80); settled(g)

    def side(g, box_, value):
        g.fill(f"#{box_}", str(value)); g.keyboard.press("Tab"); g.wait_for_timeout(450); g.wait_for_function("!document.body.classList.contains('busy')"); settled(g)

    return page, add, settled, problems, sure, fed, foot, text, plug, side


def events(p, URL):
    page, add, settled, problems, sure, fed, foot, text, plug, side = helpers(p)

    # 13. What was planted is found, and nothing is found for blanks
    g = page(); g.goto(URL + "?sample=scan"); g.wait_for_selector(".sets"); add(g, *VIEWS); settled(g)
    expect(sure(g, "happened")).to_contain_text("Blank 21, Picture 21, Sound 21"); expect(sure(g, "erp")).to_contain_text("most at Pz"); expect(sure(g, "evpower")).to_contain_text("falls after “Picture”"); expect(sure(g, "active")).to_contain_text("regions respond"); expect(sure(g, "evshape")).to_contain_text("rises by")
    for c in ("erp", "erpmap", "evpower"): expect(foot(g, c)).to_contain_text("19 of 21 events used. 2 dropped for swings over 100 µV")
    s = Session(); s.load_sample(); r = s.analyze(); k = r["glm"]["labels"].index("Picture"); n = int((r["glm"]["q"][k] < 0.05).sum()); expect(sure(g, "active")).to_contain_text(f"{n} of 100 regions")
    g.select_option("#ev", "Blank"); settled(g)
    for c in ("erp", "evpower", "active", "evshape"): expect(sure(g, c)).to_have_attribute("data-level", "yes" if c == "active" and (r["glm"]["q"][r["glm"]["labels"].index("Blank")] < 0.05).any() else "none")
    g.select_option("#ev", "Sound"); settled(g); expect(sure(g, "erp")).to_contain_text("most at Cz")
    say("ok  events: planted responses are found, and blanks give nothing")

    # 13b. A kind of event travels along a cable, and an unplugged view shows nothing
    b = g.locator("#v-happened canvas").bounding_box(); plug(g, "erp", "events", "happened"); g.click("#v-happened .m"); g.locator(".pop select").first.select_option(label="Picture"); g.keyboard.press("Escape"); settled(g)
    expect(sure(g, "erp")).to_contain_text("“Picture”"); expect(sure(g, "active")).to_contain_text("“Sound”"); assert g.locator(".wire[data-kind=events][data-to=erp]").get_attribute("data-from") == "happened"
    g.mouse.click(b["x"] + b["width"] * 0.5, b["y"] + b["height"] * 0.12); settled(g); expect(sure(g, "erp")).to_contain_text("“Blank”")           # clicking a row chooses that kind, for what's plugged into it
    plug(g, "erp", "events", "off"); expect(g.locator("#v-erp .unplugged")).to_contain_text("Nothing is plugged into Events"); expect(sure(g, "erp")).to_contain_text("Not connected"); g.keyboard.press("ControlOrMeta+z"); settled(g); expect(sure(g, "erp")).to_contain_text("“Blank”")
    plug(g, "erp", "events", ""); g.select_option("#ev", "Picture"); settled(g); expect(sure(g, "erp")).to_contain_text("“Picture”")
    say("ok  events: kinds of event on cables")

    # 13c. The moment: by clicking, and by keyboard
    b = g.locator("#v-erp canvas").bounding_box(); g.mouse.click(b["x"] + b["width"] * 0.62, b["y"] + b["height"] / 2); t = g.evaluate("__wb.moment"); assert 0.2 < t < 0.6; expect(g.locator("#v-erpmap output")).to_have_text(f"{round(t * 1000)} ms")
    g.locator("#v-erpmap input[type=range]").focus(); g.keyboard.press("ArrowRight"); assert abs(g.evaluate("__wb.moment") - t - 0.01) < 1e-6
    g.evaluate("const i = document.querySelector('#v-erpmap input'); i.value = 0.36; i.dispatchEvent(new Event('input'))"); g.wait_for_timeout(80); expect(sure(g, "erpmap")).to_contain_text("part of a real change at 360 ms")
    g.evaluate("const i = document.querySelector('#v-erpmap input'); i.value = -0.3; i.dispatchEvent(new Event('input'))"); g.wait_for_timeout(80); expect(sure(g, "erpmap")).to_contain_text("before the event")

    # 13d. Settings: bad trials, baseline and a time offset. Results always say what was used
    g.click("#set-ev summary"); side(g, "evreject", 60); assert "19 of 21" not in foot(g, "erp").inner_text(); side(g, "evreject", 5); expect(g.locator("#v-erp .unplugged")).to_contain_text("Too few clean events"); expect(sure(g, "erp")).to_contain_text("Rough guide")
    side(g, "evreject", 0); expect(foot(g, "erp")).to_contain_text("21 of 21 events used. Bad trials are not being dropped"); side(g, "evreject", 100); g.select_option("#evbase", "none"); g.wait_for_timeout(450); settled(g); expect(sure(g, "erp")).to_contain_text("Without a baseline"); g.select_option("#evbase", "0.2"); g.wait_for_timeout(450); settled(g)
    first = lambda: g.evaluate("__wb.res.ev.start[0]"); was, peak = first(), text(g, "erp"); side(g, "evoff", 100); assert abs(first() - was - 0.1) < 1e-4; expect(sure(g, "happened").locator("p")).to_contain_text("100 ms later"); assert text(g, "erp") != peak; side(g, "evoff", 0); assert text(g, "erp") == peak

    # 13e. Filters and stretches of time reach these views too
    add(g, "waves", "bold", "stretch"); whole = {c: text(g, c) for c in ("erp", "active")}; plug(g, "erp", "eeg", "waves"); g.fill("#v-waves input >> nth=1", "8"); g.keyboard.press("Tab"); g.wait_for_timeout(80); settled(g); expect(fed(g, "erp")).to_have_text("Uses only EEG 1 to 8 Hz"); assert text(g, "erp") != whole["erp"]
    plug(g, "active", "fmri", "bold"); expect(fed(g, "active")).to_contain_text("fMRI 0.01 to 0.1 Hz"); assert "0.01 to 0.1 Hz was" not in text(g, "active"); plug(g, "active", "fmri", "")
    g.evaluate("(() => { const e = document.querySelectorAll('#v-stretch input[type=range]'); e[1].value = 240; e[1].dispatchEvent(new Event('change')); })()"); g.wait_for_timeout(80); plug(g, "active", "time", "stretch"); expect(fed(g, "active")).to_have_text("Uses only 0:00 to 4:00"); assert text(g, "active") != whole["active"]
    say("ok  events: settings, filters and stretches of time")

    # 13f. The page, the tables and the script agree, and everything comes back after a reload
    files = {n: list(csv.reader(export(g, n).splitlines())) for n in ("Event times", "Regions that respond", "EEG after events", "EEG after events, EEG 1 to 8 Hz", "How sure we are")}
    assert len(files["Event times"]) == 64 and len(files["Regions that respond"]) == 301; how = {row[0]: row for row in files["How sure we are"]}; assert "Kind of event: “Picture” events" in how["fMRI after events"][1] and how["EEG after events"][4] in text(g, "erp")
    code = export(g, "Python script"); compile(code, "script.py", "exec"); assert "s.erp_sure(" in code and "s.glm_shape(" in code and "#   Events -> Rhythms after events" in code
    with tempfile.TemporaryDirectory() as d:
        out = subprocess.run([sys.executable, "-c", code], cwd=d, env={"PYTHONPATH": str(ROOT / "python"), "PATH": "/usr/bin:/bin"}, check=True, capture_output=True, text=True).stdout
        for name, f in (("Regions that respond", "activation.csv"), ("EEG after events", "evoked.csv"), ("EEG after events, EEG 1 to 8 Hz", "evoked_EEG-1-to-8-Hz.csv"), ("Event times", "events.csv")): assert list(csv.reader((Path(d) / f).read_text().splitlines())) == files[name], name
        assert "EEG after events, O1" in out and " p 0.0" in out
    answers = {c: text(g, c) for c in VIEWS}; g.reload(); g.wait_for_selector("#v-erp"); settled(g); g.wait_for_timeout(300)
    for c in ("happened", "erp", "evpower", "active", "evshape"): assert text(g, c) == answers[c], (c, text(g, c), answers[c])
    with g.expect_download() as d: more(g, "evpower", "Save picture")
    assert Path(d.value.path()).stat().st_size > 5000
    # activation on the brain
    add(g, "brain"); g.locator("#v-brain select").first.select_option("act"); settled(g); expect(sure(g, "brain")).to_contain_text("regions respond to “Picture”"); expect(foot(g, "brain")).to_contain_text("Pale regions could be chance"); plug(g, "brain", "events", "off"); assert g.locator("#v-brain select").first.input_value() == "links"
    say("ok  events: exports, the script, reload, pictures and the brain")

    assert not problems, problems


def event_files(p, URL):
    page, add, settled, problems, sure, fed, foot, text, plug, side = helpers(p)

    # 13g. Real file formats: events in a table, or inside the EEG file, and head movement
    x = np.random.default_rng(0).standard_normal((3, 200 * 200)) * 20; f = lambda name, raw: dict(name=name, mimeType="application/octet-stream", buffer=raw)
    g = page(); g.goto(URL); g.click(".choice >> nth=2"); g.set_input_files("#files", [f("sub_events.tsv", BIDS.encode()), f("a.edf", edf(x, 200, ["O1", "Cz", "Fz"]))]); g.click("#od-go"); g.wait_for_selector(".sets"); add(g, "happened", "erp", "erpmap", "evpower"); settled(g)
    expect(sure(g, "happened")).to_contain_text("face 12, house 12"); expect(sure(g, "erp")).to_have_attribute("data-level", "none"); expect(g.locator("#v-from-events .file")).to_have_text("sub_events"); g.click("#add-btn"); assert g.locator("[data-id=active]").count() == 0; g.click("#gallery-close")
    g = page(); g.goto(URL); g.click(".choice >> nth=2"); g.set_input_files("#files", f("b.edf", edf_plus(x[:, :200 * 60], 200, ["O1", "Cz", "Fz"], [(3 + 2 * k, 0.5, "Tone") for k in range(25)]))); g.click("#od-go"); g.wait_for_selector(".sets"); add(g, "happened", "erp"); settled(g); expect(sure(g, "happened")).to_contain_text("25 events"); expect(g.locator("#v-from-events .file")).to_have_text("Inside the EEG file")
    g = page(); g.goto(URL); g.click(".choice >> nth=2"); g.set_input_files("#files", f("c.edf", edf(x, 200, ["O1", "Cz", "Fz"]))); g.click("#od-go"); g.wait_for_selector(".sets"); g.click("#add-btn"); assert g.locator("[data-id=erp]").is_disabled(); expect(g.locator("[data-id=erp]")).to_contain_text("Needs event times")
    r = np.random.default_rng(1); scan = "time," + ",".join(f"r{k}" for k in range(6)) + "\n" + "\n".join(",".join(f"{v:.4f}" for v in [2 * i, *(1000 + r.standard_normal(6))]) for i in range(110)); move = "\n".join(" ".join(f"{v:.4f}" for v in r.standard_normal(6)) for _ in range(110))
    g = page(); g.goto(URL); g.click(".choice >> nth=2"); g.set_input_files("#files", [f("scan.csv", scan.encode()), f("e.tsv", BIDS.encode()), f("rp_scan.txt", move.encode())]); g.click("#od-go"); g.wait_for_selector(".sets"); add(g, "active", "evshape"); settled(g); expect(g.locator("#v-evshape .unplugged")).to_contain_text("too regular a pace"); expect(sure(g, "active").locator("p")).to_contain_text("Head movement was taken into account"); g.click("#set-ev summary"); g.uncheck("#motion"); g.wait_for_timeout(500); settled(g); expect(sure(g, "active").locator("p")).to_contain_text("No head movement file was used")
    say("ok  events: BIDS tables, EDF+ notes and head movement files")

    # 13h. On a phone
    g = page(has_touch=True); g.set_viewport_size(dict(width=390, height=844)); g.goto(URL + "?sample=scan"); g.wait_for_selector(".sets"); g.click("#dock-add"); [g.click(f"[data-id={i}]") for i in VIEWS]; g.click("#gallery-close"); settled(g); assert g.evaluate("document.documentElement.scrollWidth") <= 390; expect(fed(g, "erp")).to_contain_text("EEG signals from EEG recording"); g.click("#dock-set"); g.select_option("#ev", "Sound"); g.click("#side-done"); settled(g); expect(sure(g, "erp")).to_contain_text("“Sound”")
    say("ok  events on a phone")
    assert not problems, problems
