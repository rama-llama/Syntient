"""Clicks through writing a module, charting it, and being given one by someone else. Run by workbench_e2e.py."""
import csv
import json
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np
from playwright.sync_api import expect

from events_part import helpers
from neurobridge import Session
from workbench_e2e import ROOT, export, say


def own_modules(p, URL):
    page, add, settled, problems, sure, fed, foot, text, plug, side = helpers(p)
    noise = lambda: [q for q in problems if "cdn.jsdelivr.net" not in q and "Content Security Policy" not in q]          # the sandbox testing its own locks
    def done(g, card="custom", state="done"): g.wait_for_function("([c, s]) => __wb.own.of(c).state === s && !__wb.own.of(c).stale", arg=[card, state], timeout=40000); g.wait_for_timeout(250)
    def example(g, name, card="custom"): g.select_option(f"#v-{card} .acts select >> nth=1", label=name); g.wait_for_timeout(200); g.click(f"#v-{card} .run"); done(g, card)
    def write(g, code, card="custom"): g.fill(f"#v-{card} .code", code); g.click(f"#v-{card} .run")
    def link(g, card, port, to): g.locator(f"#v-{card} .port.in[data-port={port}]").focus(); g.keyboard.press("Enter"); g.select_option(".pop select", to); g.keyboard.press("Escape"); g.wait_for_timeout(300)

    # 20. An example, its numbers checked against Python, and a chart of each output
    s = Session(); u = s.load_sample("neurons")["neu"]; t = u["ticks"][u["start"][12]:u["start"][13]] * 1e-5; gap = np.diff(t) * 1000; cv2 = np.mean(2 * np.abs(gap[1:] - gap[:-1]) / (gap[1:] + gap[:-1]))
    g = page(); g.goto(URL + "?sample=neurons"); g.wait_for_selector(".sets"); add(g, "tuning", "custom", "chart"); settled(g); expect(g.locator("#v-chart .unplugged")).to_contain_text("Nothing is plugged in"); expect(g.locator("#v-custom .told")).to_contain_text("Not run yet"); g.select_option("#unit", label="Unit 13"); example(g, "How regular is a neuron?")
    expect(g.locator("#v-custom .told pre")).to_have_text(f"CV2 is {round(cv2, 2)}\n"); assert abs(g.evaluate("__wb.own.of('custom').out[1].number") - cv2) < 1e-9; expect(sure(g, "custom")).to_contain_text("Custom, not checked by us"); assert g.locator("#v-custom .port.out").count() == 2
    link(g, "chart", "num1", "custom#1"); expect(foot(g, "chart")).to_contain_text(f"{len(gap) - 1:,} rows"); expect(sure(g, "chart")).to_contain_text("Custom, not checked by us"); link(g, "chart", "num1", "custom#2"); expect(foot(g, "chart")).to_contain_text("1 row"); link(g, "chart", "num1", "custom#1"); g.select_option("#v-chart .chart-bar select >> nth=0", "hist"); g.wait_for_timeout(150)
    # another neuron: it's worked out again by itself, because this code has been approved
    was = g.evaluate("__wb.own.of('custom').out[1].number"); g.select_option("#unit", label="Unit 3"); g.wait_for_timeout(500); done(g); assert g.evaluate("__wb.own.of('custom').out[1].number") != was
    # a built-in view's numbers, with no custom label
    link(g, "chart", "num1", "tuning"); expect(sure(g, "chart")).to_contain_text("As recorded"); assert g.locator("#v-chart .chart-bar select >> nth=2").locator("option").count() == 4; say("ok  own: an example, charts of each output, and numbers from a built-in view")

    # 20b. Errors with their line, Stop, and names that can't be used
    write(g, "a = 1\nresult = a / 0"); done(g, state="error"); expect(g.locator("#v-custom .told")).to_contain_text("Line 2: division by zero"); expect(g.locator("#v-custom .lines .bad")).to_have_text("2\n"); expect(sure(g, "custom")).to_contain_text("stopped with an error")
    write(g, "while True: pass"); g.wait_for_function("__wb.own.of('custom').state === 'running'", timeout=20000); expect(g.locator("#v-custom .run")).to_have_text("Stop"); g.click("#v-custom .run"); expect(g.locator("#v-custom .told")).to_contain_text("Stopped", timeout=3000); g.wait_for_timeout(600); assert g.evaluate("__wb.own.of('custom').state") == "stopped"          # and it doesn't start again
    g.click("#v-custom .puts summary"); n = g.locator("#v-custom .put >> nth=0").locator("input").first; n.fill("for"); n.press("Tab"); expect(g.locator("#v-custom .put >> nth=0")).to_contain_text("Use letters"); n.fill("times"); n.press("Tab"); expect(g.locator("#v-custom .puts summary")).to_contain_text("In: times"); expect(g.locator("#v-custom .told")).to_contain_text("Not run yet"); g.keyboard.press("ControlOrMeta+z") if g.evaluate("document.activeElement.tagName") == "BODY" else None

    # One press on Run is enough, straight after typing, every time: nothing may move the button on the way
    for k in range(4): at = g.locator("#v-custom .run").bounding_box(); g.fill("#v-custom .code", f"gaps = regular = {k}"); g.click("#v-custom .run"); g.wait_for_function("(k) => __wb.own.of('custom').out?.[1]?.number === k && __wb.own.of('custom').state === 'done'", arg=k, timeout=15000); assert g.locator("#v-custom .run").bounding_box() == at and g.locator("#v-custom .unread").is_hidden()

    # 20c. Two of them in a chain. Columns named to look like HTML stay words
    write(g, "gaps = {'<img src=x onerror=window.bad=1>': np.arange(5), '=2+2': ['<b>a</b>'] * 5}\nregular = 2"); done(g); g.click("#v-custom [data-k=values]"); expect(g.locator("#v-custom .own-result")).to_contain_text("<img src=x onerror=window.bad=1>"); link(g, "chart", "num1", "custom#1"); b = g.locator("#v-chart canvas").bounding_box()
    for k in range(9): g.mouse.move(b["x"] + 54 + k * (b["width"] - 70) / 8, b["y"] + b["height"] / 2)
    assert g.evaluate("window.bad") is None and g.locator("img[src=x]").count() == 0; rows = export(g, "Your own module: gaps").splitlines(); assert rows[0].startswith("# Custom, not checked by us") and rows[1].endswith("\"'=2+2\"") and len(rows) == 7, rows
    how = {r[0]: r for r in csv.reader(export(g, "How sure we are").splitlines())}; assert how["Chart"][3] == how["Your own module"][3] == "Custom, not checked by us"
    say("ok  own: errors, Stop, names, and words that look like HTML")

    # 20d. The script has the code in it, switched off, and gives the same answer when switched on
    g.click("#v-custom [data-k=picture]"); example(g, "How regular is a neuron?"); want = g.evaluate("__wb.own.of('custom').text").strip(); code = export(g, "Python script"); compile(code, "s.py", "exec"); assert "RUN_CUSTOM = False" in code
    with tempfile.TemporaryDirectory() as d:
        for c, there in ((code, False), (code.replace("RUN_CUSTOM = False", "RUN_CUSTOM = True"), True)): r = subprocess.run([sys.executable, "-c", c], cwd=d, env={"PYTHONPATH": str(ROOT / "python"), "PATH": "/usr/bin:/bin"}, capture_output=True, text=True); assert r.returncode == 0, r.stderr[-800:]; assert (want in r.stdout) == there, (want, r.stdout[-300:])
    assert not noise(), noise(); say("ok  own: the exported script, with the code switched off")


def given_modules(p, URL):
    page, add, settled, problems, sure, fed, foot, text, plug, side = helpers(p)
    noise = lambda: [q for q in problems if "cdn.jsdelivr.net" not in q and "Content Security Policy" not in q]
    state = lambda g, c="custom": g.evaluate("(c) => [__wb.own.of(c).state, document.querySelectorAll('iframe').length]", c)

    # 21. Someone else's workspace: nothing runs, and nothing is even started, until Run is pressed
    g = page(); g.goto(URL + "?sample=neurons"); g.wait_for_selector(".sets"); add(g, "custom", "chart"); g.fill("#v-custom .code", "result = {'x': [1, 2, 3]}\nprint('ran')"); g.click("#v-custom .run"); g.wait_for_function("__wb.own.of('custom').state === 'done'", timeout=40000); g.locator("#v-chart .port.in").focus(); g.keyboard.press("Enter"); g.select_option(".pop select", "custom#1"); g.keyboard.press("Escape"); g.wait_for_timeout(300); g.click("#space-menu summary")
    with g.expect_download() as d: g.click("#space-list button:has(b:text-is('Export'))")
    raw = Path(d.value.path()).read_text()
    h = page(); h.goto(URL + "?sample=neurons"); h.wait_for_selector(".sets"); h.set_input_files("#space-file", dict(name="w.json", mimeType="application/json", buffer=raw.encode())); h.wait_for_selector("#v-custom"); h.wait_for_timeout(2500)
    assert state(h) == ["new", 0]; expect(h.locator("#notes")).to_contain_text("None of it has run"); expect(h.locator("#v-custom .unread")).to_contain_text("read it before you press Run"); expect(h.locator("#v-custom .code")).to_have_value("result = {'x': [1, 2, 3]}\nprint('ran')"); expect(h.locator("#v-chart .unplugged")).to_contain_text("Press Run on it")
    h.reload(); h.wait_for_selector("#v-custom"); h.wait_for_timeout(2000); assert state(h) == ["new", 0]          # not after a reload either
    h.click("#v-custom .run"); h.wait_for_function("__wb.own.of('custom').state === 'done'", timeout=40000); expect(h.locator("#v-custom .unread")).to_be_hidden(); expect(foot(h, "chart")).to_contain_text("3 rows"); expect(sure(h, "chart")).to_contain_text("Custom, not checked by us")
    # The same workspace with one letter changed is new code again
    w = json.loads(raw); i = next(i for i in w["items"] if i["view"] == "custom"); i["set"]["code"]["code"] += "\nprint(1)"; h.set_input_files("#space-file", dict(name="w.json", mimeType="application/json", buffer=json.dumps(w).encode())); h.wait_for_timeout(2500); assert h.evaluate("__wb.own.of('custom').state") == "new"
    i["set"]["code"]["ins"] = [["x", "files"]]; h.set_input_files("#space-file", dict(name="w.json", mimeType="application/json", buffer=json.dumps(w).encode())); expect(h.locator("#notes")).to_contain_text("makes no sense")
    say("ok  given: imported code never runs until someone presses Run")

    # 21b. EEG and fMRI go in too, after a filter, and it all works on a phone
    g = page(); g.goto(URL + "?sample=scan"); g.wait_for_selector(".sets"); add(g, "custom"); 
    for name in ("How strong is alpha, second by second?", "How long does a region remember?"): g.select_option("#v-custom .acts select >> nth=1", label=name); g.wait_for_timeout(300); g.wait_for_function("!document.querySelector('#v-custom .run').disabled", timeout=20000); g.click("#v-custom .run"); g.wait_for_function("__wb.own.of('custom').state === 'done' && !__wb.own.of('custom').stale", timeout=40000)
    s = Session(); s.load_sample(); r = s.analyze()["fmri"]; k = g.evaluate("__wb.region"); x = np.asarray(r["ts"][k], float); x = x - x.mean(); assert abs(g.evaluate("__wb.own.of('custom').out[0].columns[1].numbers[1]") - np.mean(x[:-1] * x[1:]) / np.mean(x * x)) < 1e-5
    g = page(has_touch=True); g.set_viewport_size(dict(width=390, height=844)); g.goto(URL + "?sample=neurons"); g.wait_for_selector(".sets"); g.click("#dock-add"); g.click("[data-id=custom]"); g.click("#gallery-close"); g.click("#v-custom .run"); g.wait_for_function("__wb.own.of('custom').state === 'done'", timeout=40000); assert g.evaluate("document.documentElement.scrollWidth") <= 390
    assert not noise(), noise(); say("ok  given: EEG and fMRI, and a phone")
