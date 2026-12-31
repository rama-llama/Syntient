"""Clicks through the simulation lab. Run by workbench_e2e.py."""
import ast
import json
import re
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np
from playwright.sync_api import expect

from events_part import helpers
from neurobridge import Session
from workbench_e2e import ROOT, export, more, say


def tools(p, URL):
    page, add, settled, problems, sure, fed, foot, text, plug, side = helpers(p)
    def ran(g): g.wait_for_timeout(120); g.wait_for_function("__wb.lab.plan && !__wb.lab.busy && __wb.res && !document.body.classList.contains('busy')", timeout=60000); settled(g); g.wait_for_timeout(80)
    def lab(starter=None, **kw):
        g = page(**kw); g.goto(URL + "?sample=lab"); g.wait_for_selector(".sets")
        if starter: g.click(f".sets button:has-text('{starter}')"); ran(g)
        return g
    def value(g, card, name, v):
        if g.locator(f"#v-{card} [data-k=values]").get_attribute("aria-pressed") != "true": g.click(f"#v-{card} [data-k=values]")
        g.fill(f"#v-{card} [name={name}]", str(v)); g.keyboard.press("Tab"); ran(g)
    def link(g, card, port, to): g.locator(f"#v-{card} .port.in[data-port={port}]").focus(); g.keyboard.press("Enter"); g.select_option(".pop select", to); g.keyboard.press("Escape"); ran(g)
    return page, add, settled, problems, sure, foot, text, ran, lab, value, link


def simulating(p, URL):
    page, add, settled, problems, sure, foot, text, ran, lab, value, link = tools(p, URL)

    # 19. Built by hand from an empty canvas: nothing until there's something to show, then the same spikes as Python
    g = lab(); assert g.locator(".view").count() == 0 or g.locator(".view:not(.source)").count() == 0; add(g, "raster"); ran(g); expect(g.locator("#v-raster .unplugged")).to_contain_text("Nothing is simulated yet")
    add(g, "pop", "input", "synapse"); ran(g); expect(g.locator("#v-synapse .unplugged")).to_contain_text("Neurons it comes from"); expect(g.locator("#v-raster .unplugged")).to_contain_text("fires fewer than 20 times"); expect(g.locator("#v-input canvas")).to_have_count(1)
    link(g, "pop", "drive1", "input"); value(g, "input", "mean", 260); expect(g.locator("#v-raster .unplugged")).to_be_hidden(); expect(g.locator("#v-from-neu")).to_contain_text("neurons")
    link(g, "synapse", "pre", "pop"); link(g, "pop", "syn1", "synapse")                                                       # a loop: the group reaches itself
    plan = g.evaluate("__wb.lab.plan"); assert [len(plan[k]) for k in ("groups", "drives", "synapses")] == [1, 1, 1] and plan["synapses"][0]["pre"] == plan["synapses"][0]["post"] == 0
    s = Session(); plan["seconds"] = 2; g.select_option("#lab_seconds", "2"); ran(g); i = s.load_lab(plan)["neu"]; assert g.evaluate("[...__wb.info.neu.ticks]") == i["ticks"].tolist() and g.evaluate("__wb.info.neu.names") == i["names"]
    expect(g.locator("#data-label")).to_contain_text("Simulation lab"); assert "what the model does, not what a brain does" in sure(g, "raster").evaluate("e => e.textContent")
    say("ok  lab: built by hand, with the same spikes as Python")

    # 19b. Undo, another run of luck, and only recording some
    was = g.evaluate("__wb.info.neu.ticks.length"); value(g, "synapse", "weight", 0.2); assert g.evaluate("__wb.info.neu.ticks.length") != was; g.evaluate("document.activeElement.blur()"); g.wait_for_timeout(1300); g.keyboard.press("ControlOrMeta+z"); ran(g); assert g.evaluate("__wb.info.neu.ticks.length") == was
    g.click("#lab-again"); ran(g); assert g.evaluate("__wb.info.neu.ticks.length") != was; g.fill("#lab_seed", "1"); g.keyboard.press("Tab"); ran(g); assert g.evaluate("__wb.info.neu.ticks.length") == was
    value(g, "input", "mean", 20000); expect(g.locator("#v-raster .unplugged")).to_contain_text("too often to keep up with") if g.evaluate("!!__wb.lab.error") else None; value(g, "input", "mean", 260); assert g.evaluate("__wb.info.neu.ticks.length") == was
    add(g, "cell"); link(g, "cell", "drive1", "input"); assert "Neuron" in g.evaluate("__wb.info.neu.names"); link(g, "from-neu", "rec1", "cell"); assert g.evaluate("__wb.info.neu.names") == ["Neuron"]; expect(g.locator("#v-from-neu")).to_contain_text("only what’s plugged"); link(g, "from-neu", "rec1", ""); assert g.evaluate("__wb.info.neu.names.length") > 50

    # 19c. What can't be done says why: too much, a value that makes no sense, a time step that's too big
    g.fill("#v-pop .lab-top input", "5000"); g.keyboard.press("Tab"); expect(g.locator("#v-pop")).to_contain_text("Between 1 and 1,000"); g.click("#v-pop [data-k=values]"); g.fill("#v-pop [name=C]", "0"); g.keyboard.press("Tab"); expect(g.locator("#v-pop .lab-values")).to_contain_text("Between 1 and 5000"); assert "set" not in (g.evaluate("JSON.parse(localStorage['neurobridge.canvas.v2']).lab.items.find(i => i.id === 'pop').set.lab") or {})
    g.fill("#v-pop .lab-top input", "1000"); g.keyboard.press("Tab"); ran(g); expect(g.locator("#v-raster .unplugged")).to_contain_text("stays smooth up to 1,000"); g.fill("#v-pop .lab-top input", "50"); g.keyboard.press("Tab"); ran(g); expect(g.locator("#v-raster .unplugged")).to_be_hidden()
    g.select_option("#v-cell .lab-top select", "hh"); g.select_option("#lab_dt", "1"); ran(g); expect(sure(g, "cell")).to_contain_text("at this time step. Use 0."); assert sure(g, "raster").get_attribute("data-level") == "rough"; g.select_option("#lab_dt", "0.05"); ran(g); assert sure(g, "cell").get_attribute("data-level") == "set" and sure(g, "raster").get_attribute("data-level") == "raw"
    assert not problems, problems; say("ok  lab: undo, luck, recording some, and plain reasons")


def simulating_more(p, URL):
    page, add, settled, problems, sure, foot, text, ran, lab, value, link = tools(p, URL)

    # 19d. The starters, and the views real recordings use
    g = lab("Steps and a tuning curve"); expect(sure(g, "tuning")).to_contain_text("400"); assert sure(g, "response").get_attribute("data-level") == "yes"; code = export(g, "Python script"); compile(code, "s.py", "exec"); plan = ast.literal_eval(re.search(r"s\.load_lab\((.*)\)\nsettings", code, re.S)[1])
    short = code.replace(repr(plan["seconds"]) if False else '"seconds": 10', '"seconds": 4').replace("import Session\n", "import Session\n", 1)
    with tempfile.TemporaryDirectory() as d: subprocess.run([sys.executable, "-c", short], cwd=d, env={"PYTHONPATH": str(ROOT / "python"), "PATH": "/usr/bin:/bin"}, check=True, capture_output=True); assert (Path(d) / "tuning.csv").exists()
    assert "Time step" not in text(g, "pop"); was = {c: text(g, c) for c in ("tuning", "response", "pop")}; g.wait_for_timeout(500); g.reload(); g.wait_for_selector("#v-tuning"); ran(g); g.select_option("#unit", index=0); g.wait_for_timeout(150); settled(g); now = {c: text(g, c) for c in was}; assert now["pop"] == was["pop"] and sure(g, "tuning").get_attribute("data-level") == "yes", now
    g.click("#v-input [data-k=picture]") if g.locator("#v-input [data-k=picture]").get_attribute("aria-pressed") != "true" else None; g.select_option("#v-input .lab-top select", "steady"); ran(g); expect(g.locator("#v-tuning .unplugged")).to_contain_text("steps of several strengths"); g.evaluate("document.activeElement.blur()"); g.keyboard.press("ControlOrMeta+z"); ran(g); assert sure(g, "tuning").get_attribute("data-level") == "yes"
    # Between two recordings there's a moment with no results at all. Drawing cables and labels then mustn't trip
    g.evaluate("async () => { const r = __wb.res, v = document.querySelector('#v-tuning'), h = v.style.height; __wb.res = null; for (const k of ['300px', '420px', h]) { v.style.height = k; dispatchEvent(new Event('resize')); await new Promise((ok) => setTimeout(ok, 60)); } document.querySelector('#v-tuning .m').click(); await new Promise((ok) => setTimeout(ok, 60)); __wb.res = r; }"); g.keyboard.press("Escape"); g.wait_for_timeout(100); assert not problems, problems
    say("ok  lab: trials from steps, the script, and coming back")
    g = lab("A rhythm made by inhibition"); expect(sure(g, "rhythm")).to_contain_text("A rhythm near 4"); value(g, "synapse-2", "weight", 0); assert sure(g, "rhythm").get_attribute("data-level") == "none", text(g, "rhythm")
    g = lab("A synapse that learns"); assert g.locator("#lab_seconds").input_value() == "60"; expect(foot(g, "synapse")).to_contain_text("60 connections")

    # 19e. A workspace holds the whole simulation, and its files are checked
    g = lab("Balanced network"); n = g.evaluate("__wb.info.neu.ticks.length"); g.click("#space-menu summary")
    with g.expect_download() as d: g.click("#space-menu button:has(b:text-is('Export'))")
    raw = Path(d.value.path()).read_text(); w = json.loads(raw); assert w["for"] == "lab" and any(i.get("set", {}).get("lab") for i in w["items"])
    g = lab(); g.set_input_files("#space-file", dict(name="w.json", mimeType="application/json", buffer=raw.encode())); g.wait_for_selector("#v-pop-2"); ran(g); assert g.evaluate("__wb.info.neu.ticks.length") == n
    next(i for i in w["items"] if i["view"] == "pop")["set"]["lab"]["set"] = {"C": -5}; g.set_input_files("#space-file", dict(name="w.json", mimeType="application/json", buffer=json.dumps(w).encode())); expect(g.locator("#notes")).to_contain_text("makes no sense")

    # 19f. Going to a real kind of recording and back keeps both, and a phone
    g.click("#data-menu summary"); g.click("#s-neurons"); g.wait_for_function("__wb.info && !__wb.info.lab && __wb.res", timeout=30000); g.wait_for_selector(".sets"); g.click("#add-btn"); assert g.locator("[data-id=pop]").count() == 0; g.click("#gallery-close"); g.click("#data-menu summary"); g.click("#s-lab"); g.wait_for_selector("#v-pop-2"); ran(g); assert g.evaluate("__wb.info.neu.ticks.length") == n
    g = page(has_touch=True); g.set_viewport_size(dict(width=390, height=844)); g.goto(URL + "?sample=lab"); g.wait_for_selector(".sets"); g.click(".sets button:has-text('One neuron')"); ran(g); expect(g.locator("#v-cell .fed")).to_contain_text("Input"); g.click("#v-cell [data-k=values]"); assert g.evaluate("document.documentElement.scrollWidth") <= 390
    assert not problems, problems; say("ok  lab: starters, workspaces, other recordings and a phone")
