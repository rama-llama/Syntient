"""Clicks through the command bar, shortcuts, workspaces and movable panels. Run by workbench_e2e.py."""
import json
from pathlib import Path

from playwright.sync_api import expect

from events_part import helpers
from workbench_e2e import more, say


def workspaces(p, URL):
    page, add, settled, problems, sure, fed, foot, text, plug, side = helpers(p)
    views = lambda g: g.eval_on_selector_all(".view:not(.source)", "a => a.map(e => e.id.slice(2)).sort()")
    bar = lambda g: g.locator("dialog.cmd")

    def ask(g, words, n=0):               # open the bar, type, and take the nth result
        g.keyboard.press("ControlOrMeta+k"); expect(bar(g)).to_be_visible(); g.keyboard.type(words); [g.keyboard.press("ArrowDown") for _ in range(n)]; g.keyboard.press("Enter")

    # 16. The command bar: before anything is open, then for views, modules, settings, the side panel, themes and exports
    g = page(); g.goto(URL); g.wait_for_selector(".choice"); ask(g, "simulated neurons"); g.wait_for_selector(".sets")
    ask(g, "raster"); g.wait_for_selector("#v-raster"); ask(g, "why a neuron repeats"); expect(bar(g)).to_contain_text("Nothing matches"); g.keyboard.press("Escape"); expect(bar(g)).to_be_hidden(); ask(g, "add rhythm"); g.wait_for_selector("#v-rhythm"); add(g, "gaps"); settled(g)
    ask(g, "stand out"); expect(g.locator(".panel h2")).to_have_text("Rhythm"); assert g.locator(".panel .r:visible").count() == 1; g.click(".panel .hd .btn"); ask(g, "appearance time between"); expect(g.locator(".panel h2")).to_have_text("Time between spikes"); g.click(".panel .hd .btn")
    g.keyboard.press("ControlOrMeta+k"); g.keyboard.type("group trials"); expect(g.locator(".cmd [role=option]").first).to_contain_text("Add a view that uses it first"); g.keyboard.press("Escape")          # nothing on the canvas uses it yet
    ask(g, "side panel neuron"); assert g.evaluate("document.activeElement.id") == "unit"; g.evaluate("document.activeElement.blur()"); ask(g, "go raster"); assert g.evaluate("document.activeElement.closest('.view').id") == "v-raster"; ask(g, "theme light"); assert g.evaluate("document.documentElement.dataset.theme") == "light"
    g.click("#cmd-btn"); g.fill(".cmd input", "electrode"); assert g.locator(".cmd [role=option]:not([aria-disabled])", has_text="Side panel").count() == 0; g.click(".cmd-head .btn")
    with g.expect_download() as d: ask(g, "how sure we are")
    assert d.value.suggested_filename == "how_sure.csv"
    say("ok  command bar")

    # 16b. Shortcuts: changed, warned about when two clash, and back to the usual
    g.evaluate("document.activeElement.blur()"); g.click("#v-gaps .vh h2"); g.keyboard.press("c"); expect(g.locator("#v-gaps.shut")).to_have_count(1); g.keyboard.press("c"); ask(g, "shortcuts"); cap = lambda n: g.locator(".panel .r", has_text=n).locator(".keycap")
    cap("Duplicate").click(); g.keyboard.press("c"); expect(g.locator(".panel .warn")).to_contain_text("C is set for both “Duplicate” and “Collapse or open up”. Only “Duplicate” works"); g.click(".panel .warn button >> nth=0"); expect(g.locator(".panel .warn")).to_have_count(0); expect(cap("Duplicate")).to_have_text("None"); expect(cap("Collapse")).to_have_text("C")
    cap("Tidy up").click(); g.keyboard.press("ArrowLeft"); expect(g.locator(".panel .warns")).to_contain_text("already moves things"); cap("Tidy up").click(); g.keyboard.press("j"); expect(cap("Tidy up")).to_have_text("J"); cap("Zoom in").click(); g.keyboard.press("ControlOrMeta+f"); expect(g.locator(".panel .warns")).to_contain_text("Your browser may keep"); cap("Zoom in").click(); g.keyboard.press("Escape"); g.click(".panel .hd .btn")
    g.evaluate("document.activeElement.blur()"); before = g.evaluate("getComputedStyle(document.querySelector('#v-gaps')).getPropertyValue('--x')"); g.click("#v-gaps .vh h2"); [g.keyboard.press("ArrowRight") for _ in range(30)]; g.evaluate("document.activeElement.blur()"); g.keyboard.press("j"); g.wait_for_timeout(100); assert g.evaluate("getComputedStyle(document.querySelector('#v-gaps')).getPropertyValue('--x')") == before
    g.reload(); g.wait_for_selector(".choice"); ask(g, "shortcuts"); expect(cap("Tidy up")).to_have_text("J"); g.click(".panel .ft .btn"); expect(cap("Tidy up")).to_have_text("None"); g.click(".panel .hd .btn"); ask(g, "simulated neurons"); g.wait_for_selector("#v-gaps"); settled(g)
    say("ok  shortcuts")

    # 16c. Workspaces: each with its own canvas, settings and panels
    menu = lambda g, t: (g.click("#space-menu summary"), g.click(f"#space-list button:has(b:text-is('{t}'))")); name = lambda g: g.locator("#space-menu summary").inner_text()
    first = views(g); menu(g, "New workspace"); g.wait_for_timeout(300); assert views(g) == [] and name(g) == "Workspace"; add(g, "tuning"); settled(g); g.click("#side-move"); assert g.evaluate("document.querySelector('.wb-side').getBoundingClientRect().left") > 700
    g.click("#space-menu summary"); g.click("#space-list button:has(b:text-is('Rename'))"); g.fill("#space-list input", "Preferences"); g.keyboard.press("Enter"); assert name(g) == "Preferences"; g.keyboard.press("Escape"); g.evaluate("document.querySelector('#space-menu').open = false")
    menu(g, "Main"); settled(g); assert views(g) == first and g.evaluate("document.querySelector('.wb-side').getBoundingClientRect().left") == 0; ask(g, "Preferences"); settled(g); assert views(g) == ["tuning"]; g.reload(); g.wait_for_selector(".choice"); ask(g, "simulated neurons"); g.wait_for_selector("#v-tuning"); assert views(g) == ["tuning"] and name(g) == "Preferences"
    menu(g, "Delete this one"); settled(g); assert views(g) == first; g.click("#said button"); settled(g); assert views(g) == ["tuning"]; menu(g, "Main"); settled(g)

    # 16d. A file: nothing private in it, opened as a new workspace, and refused when anything in it is odd
    more(g, "gaps", "Appearance"); g.fill(".panel input[aria-label=Title]", "Gaps"); g.fill(".panel textarea", "see rec_07.nwb"); g.keyboard.press("Tab"); g.click(".panel .hd .btn"); plug(g, "rhythm", "spikes", "raster")
    g.click("#space-menu summary")
    with g.expect_download() as d: g.click("#space-list button:has(b:text-is('Export'))")
    raw = Path(d.value.path()).read_text(); w = json.loads(raw); assert "rec_07" not in raw and "Unit" not in raw and w["for"] == "neurons" and len([i for i in w["items"] if not i["view"].startswith("from-")]) == 3; expect(g.locator("#said")).to_contain_text("left out")
    give = lambda g, t: g.set_input_files("#space-file", dict(name="w.json", mimeType="application/json", buffer=(t if isinstance(t, str) else json.dumps(t)).encode()))
    give(g, raw); g.wait_for_timeout(400); settled(g); assert name(g) == "Main 2" and views(g) == first; expect(fed(g, "rhythm")).to_be_attached(); assert g.locator(".wire[data-to=rhythm]").get_attribute("data-from") == "raster"; expect(g.locator("#v-gaps h2")).to_have_text("Gaps")
    for change, why in ((lambda q: q.update(run="alert(1)"), "doesn’t know, “run”"), (lambda q: q["items"][1].setdefault("set", {}).setdefault("style", {}).update(note="<img src=x onerror=alert(1)>"), "holds HTML"), (lambda q: q.update(name="http://evil.example"), "holds a web address"), (lambda q: q["items"][1].update(x="1"), "make no sense")):
        q = json.loads(raw); change(q); give(g, q); expect(g.locator("#notes")).to_contain_text(why); g.click("#notes .btn"); assert name(g) == "Main 2"
    give(g, "not json"); expect(g.locator("#notes")).to_contain_text("isn’t a workspace file"); g.click("#notes .btn"); q = json.loads(raw); q["for"] = "eeg"; q["items"] = []; give(g, q); expect(g.locator("#notes")).to_contain_text("is for EEG recordings"); g.click("#notes .btn")
    say("ok  workspaces, and files that are checked")

    # 16e. Panels that move and hide, by button, by dragging and by key
    g.click("#side-hide"); expect(g.locator("#side")).to_be_hidden(); expect(g.locator("#side-show")).to_be_visible(); g.click("#side-show"); g.evaluate("document.activeElement.blur()"); g.keyboard.press("ControlOrMeta+b"); expect(g.locator("#side")).to_be_hidden(); g.keyboard.press("ControlOrMeta+b"); expect(g.locator("#side")).to_be_visible()
    b = g.locator(".side-head b").bounding_box(); g.mouse.move(b["x"] + 5, b["y"] + 5); g.mouse.down(); g.mouse.move(1300, 300, steps=5); g.mouse.up(); assert g.evaluate("document.querySelector('.wb-side').getBoundingClientRect().left") > 700
    g.click("#space-menu summary"); g.click("#space-list button:has(b:text-is('Lists and panels on the left'))"); g.click("#space-list button:has(b:text-is('Hide the bottom bar'))"); g.keyboard.press("Escape"); g.evaluate("document.querySelector('#space-menu').open = false"); expect(g.locator("#foot")).to_be_hidden(); g.click("#add-btn"); assert g.evaluate("document.querySelector('#gallery').getBoundingClientRect().left") == 0; assert g.evaluate("document.body.scrollWidth <= innerWidth"); g.click("#gallery-close")

    # 16f. On a phone
    g = page(has_touch=True); g.set_viewport_size(dict(width=390, height=844)); g.goto(URL + "?sample=neurons"); g.wait_for_selector(".sets"); g.click("#more-btn"); g.click("#cmd-btn"); g.fill(".cmd input", "time between spikes"); g.click(".cmd [role=option] >> nth=0"); g.wait_for_selector("#v-gaps"); g.click("#more-btn"); g.click("#space-menu summary"); g.click("#space-list button:has(b:text-is('New workspace'))"); g.wait_for_timeout(300); assert views(g) == [] and g.evaluate("document.documentElement.scrollWidth") <= 390
    say("ok  panels that move, and all of it on a phone")
    assert not problems, problems
