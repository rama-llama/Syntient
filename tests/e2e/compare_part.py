"""Clicks through Compare and What changed most? Run by workbench_e2e.py."""
import csv
import subprocess
import sys
import tempfile

import numpy as np
from playwright.sync_api import expect

from events_part import helpers
from neurobridge import Session
from workbench_e2e import ROOT, export, say


def comparing(p, URL):
    page, add, settled, problems, sure, fed, foot, text, plug, side = helpers(p)

    def what(g, card, name): g.locator(f"#v-{card} .bar-in select").select_option(name); g.wait_for_timeout(80); settled(g)
    def ab(g, card, a=None, b=None):
        for k, v in ((0, a), (1, b)):
            if v: g.locator(f"#v-{card} .ab select").nth(k).select_option(label=v)
        g.wait_for_timeout(80); settled(g)
    show = lambda g, card, k: g.click(f"#v-{card} .ab [data-k={k}]")

    # 14. Two trial types, chosen in the module. The ranked list follows it, and a click there reaches the other views
    s = Session(); s.load_sample("neurons"); s.analyze(); names = [u["name"] for u in s.neu["units"]]
    g = page(); g.goto(URL + "?sample=neurons"); g.wait_for_selector(".sets"); add(g, "compare", "changed", "gaps"); settled(g); expect(sure(g, "changed")).to_contain_text("Not connected"); plug(g, "changed", "versus", "compare"); ab(g, "compare", "0°", "135°")
    q = s.compare("rate", ["type", "0°"], ["type", "135°"]); expect(sure(g, "compare")).to_contain_text(f"{q['rank']['passed']} of 48 neurons differ"); expect(sure(g, "changed")).to_contain_text(f"{q['rank']['passed']} of 48"); first = g.locator("#v-changed li").first; expect(first).to_contain_text(names[q["rank"]["i"][0]]); assert f"{abs(q['rank']['diff'][0]):.2f}" in first.inner_text()
    g.locator("#v-changed li button").nth(2).click(); settled(g); expect(g.locator("#v-gaps .sub")).to_have_text(names[q["rank"]["i"][2]]); assert "on" in g.locator("#v-changed li").nth(2).get_attribute("class")
    assert g.locator("#v-changed li.faint").count() > 0 or q["rank"]["passed"] >= 30
    for k in ("a", "b", "both", "diff"): show(g, "compare", k); expect(g.locator(f"#v-compare .ab [data-k={k}]")).to_have_attribute("aria-pressed", "true")
    b = g.locator("#v-compare canvas").bounding_box(); g.mouse.move(b["x"] + 100, b["y"] + 80); expect(g.locator("#tip")).to_contain_text("adjusted p"); g.mouse.click(b["x"] + 100, b["y"] + 80); settled(g)
    what(g, "compare", "response"); ab(g, "compare", "0°", "135°"); expect(g.locator("#v-changed")).to_contain_text("nothing to rank"); expect(foot(g, "compare")).to_contain_text("B minus A")
    say("ok  compare: trial types, ranking, and choosing from the list")

    # 14b. A and B by cable. The answer moves with them, and mixing sorts or comparing a thing with itself is explained
    add(g, "tuning", "tuning", "stretch"); what(g, "compare", "rate"); plug(g, "compare", "a", "tuning"); plug(g, "compare", "b", "tuning-2")
    for c, v in (("tuning", "45°"), ("tuning-2", "180°")): g.click(f"#v-{c} .m"); g.locator(".pop select").last.select_option(v); g.keyboard.press("Escape"); settled(g)
    q = s.compare("rate", ["type", "45°"], ["type", "180°"]); expect(sure(g, "compare")).to_contain_text(f"{q['rank']['passed']} of 48"); assert g.locator("#v-compare .ab select").first.is_disabled(); assert g.locator(".wire[data-kind=type][data-to=compare]").count() == 2; was = text(g, "changed"); g.wait_for_timeout(1300)       # quicker repeats of a choice count as one step to undo
    g.click("#v-tuning .m"); g.locator(".pop select").last.select_option("180°"); g.keyboard.press("Escape"); settled(g); expect(sure(g, "compare")).to_contain_text("A and B are the same"); expect(g.locator("#v-changed .unplugged")).to_be_visible(); expect(sure(g, "changed")).to_contain_text("Nothing to rank")
    g.keyboard.press("ControlOrMeta+z"); settled(g); assert text(g, "changed") == was, (text(g, "changed"), was)
    plug(g, "compare", "b", "stretch"); expect(g.locator("#v-compare .unplugged")).to_contain_text("same sort of thing"); expect(sure(g, "changed")).to_contain_text("Rough guide"); plug(g, "compare", "a", ""); settled(g)
    # two stretches: something found is never called clear
    ab(g, "compare", "The first third"); g.evaluate("(() => { const e = document.querySelectorAll('#v-stretch input[type=range]'); e[0].value = 60; e[0].dispatchEvent(new Event('change')); })()"); g.wait_for_timeout(100); settled(g); assert sure(g, "compare").get_attribute("data-level") in ("no", "none"); expect(sure(g, "compare").locator("p")).to_contain_text("one stretch each"); expect(g.locator("#v-compare .ab-warn")).to_contain_text("share")
    plug(g, "compare", "spikes", "off"); expect(sure(g, "compare")).to_contain_text("Not connected"); expect(sure(g, "changed")).not_to_contain_text("neurons differ"); g.keyboard.press("ControlOrMeta+z"); settled(g)
    say("ok  compare: cables for A and B, and what can’t be compared")

    # 14c. Everything that can be compared in a scan with EEG
    s = Session(); s.load_sample(); s.analyze(); ev = lambda k: ["event", k]
    g = page(); g.goto(URL + "?sample=scan"); g.wait_for_selector(".sets"); add(g, "compare", "changed"); plug(g, "changed", "versus", "compare")
    for name, call, a, b in (("active", "active", "Blank", "Picture"), ("actbrain", "active", "Blank", "Picture"), ("erp", "erp", "Blank", "Sound"), ("spectrum", "spectrum", "Blank", "Picture"), ("bands", "bands", "Blank", "Picture")):
        what(g, "compare", name); ab(g, "compare", a, b); q = s.compare(call, ev(a), ev(b)); n = q["rank"]["passed"]; hit = q["p_all"] < 0.05 if "p_all" in q else n > 0
        assert sure(g, "compare").get_attribute("data-level") == ("yes" if hit else "none"), name; expect(g.locator("#v-changed .links p").first).to_contain_text(f"{n} of {q['rank']['tested']}"); show(g, "compare", "a"); show(g, "compare", "diff"); g.locator("#v-changed li button").first.click()
    for name in ("links", "strongest", "onbrain"): what(g, "compare", name); ab(g, "compare", "The first half", "The second half"); assert sure(g, "compare").get_attribute("data-level") in ("no", "none"); show(g, "compare", "b"); show(g, "compare", "diff")
    what(g, "compare", "erp"); ab(g, "compare", "The first half", "The second half"); expect(sure(g, "compare").locator("p")).to_contain_text("one stretch each"); assert g.evaluate("[...document.querySelector('#v-compare .ab select').querySelectorAll('optgroup')].map(o => o.label).join()") == "Kinds of event,Stretches of time"
    ab(g, "compare", "Blank", "Sound"); settled(g)

    # 14d. A filter reaches the comparison, the table and the script agree with the page, and it all comes back
    add(g, "waves"); was = text(g, "compare"); plug(g, "compare", "eeg", "waves"); g.fill("#v-waves input >> nth=1", "12"); g.keyboard.press("Tab"); g.wait_for_timeout(80); settled(g); assert text(g, "compare") != was; expect(fed(g, "compare")).to_have_text("Uses only EEG 1 to 12 Hz")
    g.evaluate("document.querySelector('#export-list').replaceChildren()")          # as if the comparison came in after the list was made
    rows = list(csv.reader(export(g, "Comparison: EEG after events").splitlines())); assert "A: “Blank”. B: “Sound”" in ",".join(rows[0]) and rows[1][0] == "what" and len(rows) == 33
    q = s.compare("erp", ev("Blank"), ev("Sound"), settings=dict(cut=True, eeg_lo=1, eeg_hi=12)); assert abs(float(rows[2][3]) - q["rank"]["diff"][0]) < 1e-3
    code = export(g, "Python script"); compile(code, "script.py", "exec"); assert 's.compare(what="erp", a=["event", "Blank"], b=["event", "Sound"], settings=' in code
    with tempfile.TemporaryDirectory() as d: out = subprocess.run([sys.executable, "-c", code], cwd=d, env={"PYTHONPATH": str(ROOT / "python"), "PATH": "/usr/bin:/bin"}, check=True, capture_output=True, text=True).stdout
    assert f"“Blank” against “Sound”, EEG 1 to 12 Hz p_all {q['p_all']}" in out, [l for l in out.splitlines() if "p_all" in l]
    was = text(g, "compare"), text(g, "changed"); g.reload(); g.wait_for_selector("#v-changed"); settled(g); assert (text(g, "compare"), text(g, "changed")) == was
    say("ok  compare: every measure, filters, exports and reload")

    # 14e. On a phone
    g = page(has_touch=True); g.set_viewport_size(dict(width=390, height=844)); g.goto(URL + "?sample=neurons"); g.wait_for_selector(".sets"); g.click("#dock-add"); [g.click(f"[data-id={i}]") for i in ("compare", "changed")]; g.click("#gallery-close"); settled(g); fed(g, "changed").click(); g.locator(".pop select").first.select_option("compare"); g.click(".pop .btn"); settled(g); expect(g.locator("#v-changed li").first).to_be_visible(); assert g.evaluate("document.documentElement.scrollWidth") <= 390
    say("ok  compare on a phone")
    assert not problems, problems
