"""Clicks through each module's analysis settings and chart styles. Run by workbench_e2e.py."""
import csv
import subprocess
import sys
import tempfile
from pathlib import Path

from playwright.sync_api import expect

from events_part import helpers
from neurobridge import Session
from workbench_e2e import ROOT, export, more, say


def tuning(p, URL):
    page, add, settled, problems, sure, fed, foot, text, plug, side = helpers(p)
    changed = lambda g, c: g.locator(f"#v-{c} .tuned")

    def move(g, label, to):              # a slider over a list of values: to says which one, counted from 0
        i = g.locator(f'.panel input[aria-label="{label}"]'); i.evaluate("(e, v) => { e.value = v; e.dispatchEvent(new Event('input')); e.dispatchEvent(new Event('change')); }", str(to)); g.wait_for_timeout(80); settled(g)
    done = lambda g: g.click(".panel .hd .btn")
    marks = lambda g, c: g.evaluate("c => { const e = document.querySelector(`#v-${c} canvas`), d = e.getContext('2d').getImageData(0, 0, e.width, e.height).data; let h = 0; for (let i = 0; i < d.length; i += 4) h = (h * 31 + d[i] * 3 + d[i + 1] * 5 + d[i + 2] * 7 + d[i + 3]) >>> 0; return h; }", c)

    # 15. One module's setting changes that module only, is marked on it, and goes back in one click
    s = Session(); s.load_sample("neurons"); group = s.analyze()["settings"]["group"]
    g = page(); g.goto(URL + "?sample=neurons"); g.wait_for_selector(".sets"); add(g, "gaps", "gaps", "response", "rhythm", "rate", "tuning", "pair"); settled(g); u = g.evaluate("__wb.unit"); was, other = text(g, "gaps"), text(g, "gaps-2")
    more(g, "gaps", "Settings"); expect(g.locator(".panel h2")).to_have_text("Time between spikes"); move(g, "Too fast for one neuron", 5); q = s.neuron_sure(u, group, tune=dict(refractory=3)); expect(sure(g, "gaps")).to_contain_text(f"{q['short']['value'] * 100:.2f}%"); expect(changed(g, "gaps")).to_contain_text("3 ms (usually 1.5 ms)"); expect(foot(g, "gaps")).to_contain_text("under 3 ms"); assert text(g, "gaps-2") == other and changed(g, "gaps-2").is_hidden()
    assert g.locator(".panel .r.ch").count() == 1; g.locator(".panel .rs:visible").click(); settled(g); assert text(g, "gaps") == was and changed(g, "gaps").is_hidden(); move(g, "Short gaps allowed", 0); done(g); expect(sure(g, "gaps").locator("p")).to_contain_text("The line is 0.1%"); g.wait_for_timeout(1300); g.locator("#v-gaps .tuned button").click(); settled(g); assert text(g, "gaps") == was
    g.keyboard.press("ControlOrMeta+z"); settled(g); expect(changed(g, "gaps")).to_contain_text("0.1%"); g.keyboard.press("ControlOrMeta+Shift+z"); settled(g); assert text(g, "gaps") == was
    # Outside the tested range no answer is better than a rough guide
    more(g, "rhythm", "Settings"); move(g, "How far a rhythm must stand out", 0); expect(sure(g, "rhythm")).to_have_attribute("data-level", "rough"); expect(g.locator(".panel .warned")).to_contain_text("Outside the tested range"); expect(sure(g, "rhythm").locator("p")).to_contain_text("outside the range that was measured (3% to 10%)"); move(g, "How far a rhythm must stand out", 4); assert sure(g, "rhythm").get_attribute("data-level") != "rough"; expect(sure(g, "rhythm").locator("p")).to_contain_text("luck looks real"); done(g)
    more(g, "response", "Settings"); a = marks(g, "response"); move(g, "Width of each step", 5); assert marks(g, "response") != a; done(g); more(g, "rate", "Settings"); a = marks(g, "rate"); move(g, "Smoothing", 5); assert marks(g, "rate") != a; done(g); more(g, "pair", "Settings"); move(g, "Window spikes are shuffled in", 6); expect(sure(g, "pair")).to_have_attribute("data-level", "rough"); done(g)
    say("ok  settings: marked, measured, and reset in one click")

    # 15b. Pictures of the answer: exports and the script use the same settings, and they come back after a reload
    row = {r[0]: r for r in csv.reader(export(g, "How sure we are").splitlines())}; assert "Changed settings: width of each step 100 ms (usually 20 ms)" in row["Response to trials"][1] and row["Two neurons"][3] == "Rough guide"
    code = export(g, "Python script"); compile(code, "s.py", "exec"); assert 'tune={"smooth": 10}' in code and 'tune={"least": 5}' in code
    with tempfile.TemporaryDirectory() as d: subprocess.run([sys.executable, "-c", code], cwd=d, env={"PYTHONPATH": str(ROOT / "python"), "PATH": "/usr/bin:/bin"}, check=True, capture_output=True)
    was = {c: text(g, c) for c in ("gaps", "rhythm", "rate", "pair")}; g.reload(); g.wait_for_selector("#v-pair"); settled(g); assert {c: text(g, c) for c in was} == was; expect(changed(g, "rhythm")).to_contain_text("5% (usually 3%)")

    # 15c. Chart styles and log axes. They change the picture, never the answer
    look = lambda g, c: more(g, c, "Appearance"); press = lambda g, label, t: g.click(f'.panel [aria-label="{label}"] button:has-text("{t}")')
    for c, form in (("rate", "Bars"), ("tuning", "Bars"), ("gaps", "Lines"), ("rhythm", "Lines"), ("response", "Bars")):
        a, before = marks(g, c), text(g, c); look(g, c); press(g, "Chart style", form); g.wait_for_timeout(60); assert marks(g, c) != a, c; b = marks(g, c); press(g, "Up-and-down axis", "Logarithmic"); g.wait_for_timeout(60); assert marks(g, c) != b, c; expect(g.locator(f"#v-{c} .limits")).to_contain_text("Zero can’t be drawn on it"); assert text(g, c) == before
        if form == "Bars": expect(g.locator(f"#v-{c} .limits")).to_contain_text("Bars need a zero")
        done(g)
    with g.expect_download() as d: more(g, "gaps", "Save picture")
    assert Path(d.value.path()).stat().st_size > 5000
    say("ok  settings in exports, and chart styles with log axes")

    # 15d. Scan and EEG: settings that change a kept result, and a window that is always a rough guide
    s = Session(); s.load_sample(); s.analyze()
    g = page(); g.goto(URL + "?sample=scan"); g.wait_for_selector(".sets"); add(g, "psd", "psd", "spectro", "erp", "active", "matrix", "strongest", "compare"); settled(g); was = text(g, "psd-2"); elec = g.evaluate("__wb.elec")
    more(g, "psd", "Settings"); move(g, "Length of each look", 4); f = s.eeg_sure(dict(psd_s=8.0))["spectrum"]["peaks"][2]; expect(sure(g, "psd")).to_contain_text(f"{f['hz'][elec]:.1f} Hz, {f['height'][elec]:.1f} times"); assert text(g, "psd-2") == was; done(g)
    more(g, "active", "Settings"); a = text(g, "active"); move(g, "Changes slower than this are drift", 0); n = int((s.part("glm", drift=40.0)["out"]["q"][s.part("ev")["out"]["labels"].index(g.evaluate("__wb.ev"))] < 0.05).sum()); expect(sure(g, "active")).to_contain_text(f"{n} of 100"); done(g)
    more(g, "erp", "Settings"); move(g, "How strict a point must be", 7); expect(sure(g, "erp")).to_have_attribute("data-level", "rough"); done(g)
    assert g.locator("#v-matrix .m").count(); g.click("#v-matrix .m"); assert g.locator(".pop button:has-text('Settings')").count() == 0; g.keyboard.press("Escape"); g.click("#v-matrix .seg button >> nth=1"); g.wait_for_function("__wb.recs.fmri.wins?.[60]"); settled(g); expect(sure(g, "matrix")).to_contain_text("Only 60 seconds"); more(g, "matrix", "Settings"); move(g, "Length of the window", 4); expect(sure(g, "matrix")).to_contain_text("Only 120 seconds"); done(g)
    g.locator("#v-compare .bar-in select").select_option("erp"); settled(g); more(g, "compare", "Settings"); assert g.locator(".panel .r").count() == 1; move(g, "How strict a point must be", 1); expect(changed(g, "compare")).to_contain_text("p < 0.001"); done(g)
    a = marks(g, "psd"); more(g, "psd", "Appearance"); press(g, "Frequency axis", "Logarithmic"); g.wait_for_timeout(60); assert marks(g, "psd") != a; press(g, "Power axis", "Even"); g.wait_for_timeout(60); expect(g.locator("#v-psd .limits")).to_contain_text("starts at 0.125 Hz, because zero"); expect(g.locator("#v-psd .limits")).to_contain_text("even axis"); done(g)
    code = export(g, "Python script"); assert '"psd_s": 8' in code and '"drift": 40' in code; compile(code, "s.py", "exec")
    say("ok  settings on scans and EEG")

    # 15e. On a phone
    g = page(has_touch=True); g.set_viewport_size(dict(width=390, height=844)); g.goto(URL + "?sample=neurons"); g.wait_for_selector(".sets"); g.click("#dock-add"); g.click("[data-id=gaps]"); g.click("#gallery-close"); settled(g); more(g, "gaps", "Settings"); move(g, "Too fast for one neuron", 3); assert g.evaluate("document.documentElement.scrollWidth") <= 390; done(g); expect(changed(g, "gaps")).to_contain_text("2 ms")
    say("ok  settings on a phone")
    assert not problems, problems
