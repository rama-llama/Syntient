"""Everything together: long chains, undo, reload, every export, old layouts, themes and 20 modules. Run by workbench_e2e.py."""
import json
import subprocess
import sys
import tempfile
from pathlib import Path

from playwright.sync_api import expect

from events_part import helpers
from workbench_e2e import ROOT, say

FLOW = "async (ms) => { const f = []; let l = performance.now(), on = true; const t = (n) => { f.push(n - l); l = n; if (on) requestAnimationFrame(t); }; requestAnimationFrame(t); await new Promise((ok) => setTimeout(ok, ms)); on = false; f.shift(); f.sort((a, b) => a - b); return { typical: f[f.length >> 1], worst: f.at(-1), slow: f.filter((v) => v > 50).length, n: f.length }; }"


def together(p, URL):
    page, add, settled, problems, sure, fed, foot, text, plug, side = helpers(p)
    noise = lambda: [q for q in problems if "cdn.jsdelivr.net" not in q and "Content Security Policy" not in q]
    def pick(g, card, port, to): g.locator(f"#v-{card} .port.in[data-port={port}]").focus(); g.keyboard.press("Enter"); g.select_option(".pop select", to); g.keyboard.press("Escape"); g.wait_for_timeout(150); settled(g)
    count = lambda g: g.evaluate("[document.querySelectorAll('.view:not(.source)').length, document.querySelectorAll('.wire').length]")

    # 26. Cleanup, a filter, a stretch, features, a model, a chart, and someone's own code, all in one chain
    g = page(); g.goto(URL + "?sample=scan"); g.wait_for_selector(".sets"); add(g, "clean", "waves", "stretch", "feats", "labels", "learner", "decode", "erp", "chart", "custom"); g.wait_for_function("__wb.recs.eeg && document.querySelectorAll('#v-clean input').length > 5", timeout=60000); settled(g); first = {}
    pick(g, "feats", "eeg", ""); alone = text(g, "feats"); pick(g, "decode", "feat", "feats"); before = text(g, "decode"); pick(g, "decode", "label", "labels"); pick(g, "decode", "learner", "learner"); pick(g, "waves", "eeg", "clean"); pick(g, "feats", "eeg", "waves"); pick(g, "feats", "time", "stretch"); pick(g, "erp", "eeg", "waves"); pick(g, "chart", "num1", "decode")
    g.fill("#v-waves input >> nth=1", "20"); g.keyboard.press("Tab"); g.wait_for_timeout(150); settled(g); g.click("#v-clean .acts .btn >> nth=0"); g.wait_for_timeout(300); settled(g); g.evaluate("const e = document.querySelectorAll('#v-stretch input[type=range]')[1]; e.value = 360; e.dispatchEvent(new Event('change'))"); g.wait_for_timeout(300); settled(g)
    chain = text(g, "decode"); assert chain != before and alone != text(g, "feats"); said = fed(g, "feats").inner_text(); assert all(k in said for k in ("cleaned EEG", "20 Hz", "6:00")), said; expect(foot(g, "chart")).to_contain_text("rows"); assert count(g)[1] >= 12, count(g)
    # Everything goes into the script, and the script runs
    g.click("#export-menu summary"); names = g.locator("#export-list button b").all_inner_texts(); g.keyboard.press("Escape"); g.evaluate("document.querySelector('#export-menu').open = false"); assert len(names) >= 9, names; got = {}
    for k, n in enumerate(names):
        if k % 6 == 5: g.wait_for_timeout(1500)          # Chrome drops downloads that come faster than about ten a second
        g.click("#export-menu summary")
        with g.expect_download(timeout=60000) as d: g.click(f"#export-list button:has(b:text-is({json.dumps(n)}))")
        got[n] = Path(d.value.path()).read_bytes(); assert len(got[n]) > 60, n
    code = got["Python script"].decode(); compile(code, "s.py", "exec"); assert "s.learn_score(" in code and "mend" in code and "stretch" in code
    with tempfile.TemporaryDirectory() as d: r = subprocess.run([sys.executable, "-c", code], cwd=d, env={"PYTHONPATH": str(ROOT / "python"), "PATH": "/usr/bin:/bin"}, capture_output=True, text=True); assert r.returncode == 0, r.stderr[-600:]; assert len(list(Path(d).iterdir())) > 5
    # A reload brings back every module, cable and answer
    was, n = {c: text(g, c) for c in ("decode", "feats", "erp", "chart")}, count(g); g.wait_for_timeout(600); g.reload(); g.wait_for_selector("#v-decode"); g.wait_for_timeout(500); settled(g); g.wait_for_timeout(300); assert count(g) == n; assert {c: text(g, c) for c in was} == was
    say(f"ok  together: a chain of ten modules, {len(names)} exports, the script, and a reload")

    # 26b. Undo all the way back to an empty canvas, and forward again to the same answers
    g = page(); g.goto(URL + "?sample=neurons"); g.wait_for_selector(".sets"); add(g, "tuning", "gaps"); settled(g); add(g, "stretch"); g.evaluate("const e = document.querySelectorAll('#v-stretch input[type=range]')[1]; e.value = 120; e.dispatchEvent(new Event('change'))"); g.wait_for_timeout(200); pick(g, "gaps", "time", "stretch"); pick(g, "gaps", "spikes", "tuning"); end, n = text(g, "gaps"), 0
    g.evaluate("document.activeElement.blur()")
    while g.locator(".view:not(.source)").count() and n < 20: g.keyboard.press("ControlOrMeta+z"); g.wait_for_timeout(80); n += 1
    assert g.locator(".view:not(.source)").count() == 0, n
    for _ in range(n): g.keyboard.press("ControlOrMeta+Shift+z"); g.wait_for_timeout(80)
    settled(g); assert text(g, "gaps") == end, (text(g, "gaps"), end); assert not noise(), noise(); say(f"ok  together: {n} steps undone and redone")


def twenty(p, URL):
    page, add, settled, problems, sure, fed, foot, text, plug, side = helpers(p)
    noise = lambda: [q for q in problems if "cdn.jsdelivr.net" not in q]

    # 27. Twenty modules: moving, zooming and playing stay smooth
    g = page(); g.set_viewport_size(dict(width=1600, height=1000)); g.goto(URL + "?sample=neurons"); g.wait_for_selector(".sets")
    add(g, "raster", "cells", "response", "tuning", "rate", "population", "path", "links", "gaps", "rhythm", "shape", "types", "lfpraw", "around", "follows", "phases", "feats", "decode", "groups", "score"); plug(g, "decode", "feat", ""); g.locator("#v-decode .port.in[data-port=feat]").focus(); g.keyboard.press("Enter"); g.select_option(".pop select", "feats"); g.keyboard.press("Escape"); settled(g); assert g.locator(".view:not(.source)").count() == 20; g.keyboard.press("1"); g.wait_for_timeout(400)
    seen = {}
    def during(name, do): h = g.evaluate_handle(f"() => {{ window.__flow = ({FLOW})(900); }}"); do(); seen[name] = g.evaluate("window.__flow"); h.dispose()
    def move(): g.mouse.move(1500, 900); [g.mouse.wheel(9, 6) for _ in range(40)]
    def zoom(): g.keyboard.down("Control"); [g.mouse.wheel(0, -4 if k % 2 else 4) for k in range(40)]; g.keyboard.up("Control")
    def drag(): b = g.locator("#v-tuning .vh").bounding_box(); g.mouse.move(b["x"] + b["width"] * .4, b["y"] + 6); g.mouse.down(); [g.mouse.move(b["x"] + b["width"] * .4 + k * 6, b["y"] + 6 + k * 3) for k in range(40)]; g.mouse.up()
    during("moving", move); during("zooming", zoom); during("dragging", drag); during("playing", lambda: g.click("#play")); g.click("#play"); during("another neuron", lambda: g.select_option("#unit", index=9))
    print("   " + ", ".join(f"{k}: {v['typical']:.0f} ms a frame, worst {v['worst']:.0f}" for k, v in seen.items())); assert all(seen[k]["typical"] < 25 and seen[k]["worst"] < 250 for k in ("moving", "zooming", "dragging")), seen; assert seen["another neuron"]["worst"] < 700, seen
    settled(g); assert not noise(), noise(); say("ok  twenty modules: moving, zooming, dragging and playing")

    # 27b. Every theme, dark and light, with modules from every part. Nothing breaks and nothing is worked out again
    g = page(); g.goto(URL + "?sample=neurons"); g.wait_for_selector(".sets"); add(g, "tuning", "follows", "feats", "groups", "custom", "chart"); settled(g); was = text(g, "follows"); looks = g.evaluate("neuroTheme.looks ? neuroTheme.looks.map((l) => l.id || l) : [...document.querySelectorAll('[data-look]')].map((e) => e.dataset.look)")
    for mode in ("dark", "light"):
        g.evaluate("(m) => neuroTheme.setMode(m)", mode); g.wait_for_timeout(120)
        for look in looks or [None]:
            if look: g.evaluate("(l) => neuroTheme.setLook?.(l)", look); g.wait_for_timeout(60)
            assert text(g, "follows") == was and g.evaluate("document.querySelectorAll('.sure[data-level=wait]').length") == 0
    assert not noise(), noise()

    # 27c. Layouts from before all this: the grid (v1), and a free canvas with only the old views
    g = page(); g.goto(URL); g.evaluate("""() => { localStorage.clear(); localStorage['neurobridge.canvas.v2'] = JSON.stringify({ neurons: { items: [{ id: 'raster', view: 'raster', x: 300, y: 20, w: 760, h: 340, z: 1, set: { unit: 4, span: 60 } }, { id: 'tuning', view: 'tuning', x: 300, y: 380, w: 380, h: 340, z: 2, set: {}, from: { spikes: 'raster' } }, { id: 'gone', view: 'gone', x: 0, y: 0, w: 200, h: 200, z: 3, set: {} }], groups: {}, stack: [], look: { x: 0, y: 0, z: 1 }, print: null } }); }""")
    g.goto(URL + "?sample=neurons"); g.wait_for_selector("#v-tuning"); settled(g); assert g.locator(".view:not(.source)").count() == 2 and g.locator(".wire[data-from=raster][data-to=tuning]").count() == 1
    g = page(); g.goto(URL); g.evaluate("() => { localStorage.clear(); localStorage['neurobridge.canvas.v1'] = JSON.stringify({ neurons: [{ id: 'raster', x: 0, y: 0, w: 8, h: 4 }, { id: 'gaps', x: 8, y: 0, w: 4, h: 4 }] }); }"); g.goto(URL + "?sample=neurons"); g.wait_for_selector("#v-gaps"); settled(g); assert g.locator(".view:not(.source)").count() == 2 and g.evaluate("!!localStorage['neurobridge.canvas.v1']")
    assert not noise(), noise(); say("ok  themes and old layouts")
