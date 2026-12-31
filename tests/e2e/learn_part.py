"""Clicks through machine learning. Run by workbench_e2e.py."""
import csv
import subprocess
import sys
import tempfile

from playwright.sync_api import expect

from events_part import helpers
from neurobridge import Session
from test_neurons import nwb, trains
from workbench_e2e import ROOT, export, say


def reading_out(p, URL):
    page, add, settled, problems, sure, fed, foot, text, plug, side = helpers(p)
    show = lambda g, t: (g.select_option("#v-decode .bar-in select", t), g.wait_for_timeout(150), settled(g), g.wait_for_function("!__wb.busy", timeout=30000))
    pc = lambda v: f"{int(v * 100 + .5)}%"

    # 22. The page shows what Python gives, and a cable, a label or a model changes it
    s = Session(); s.load_sample("neurons"); st = s.analyze()["settings"]; src = dict(what="rates", win=None, settings=st); q, l = s.learn_score(src, None, dict(model="ridge")), s.learn_luck(src, None, dict(model="ridge"))
    g = page(); g.goto(URL + "?sample=neurons"); g.wait_for_selector(".sets"); g.click(".sets button:has-text('Read it out')"); g.wait_for_timeout(200); settled(g)
    expect(sure(g, "decode")).to_contain_text(f"{pc(q['score'])} right (95% interval {pc(q['lo'])} to {pc(q['hi'])}). Chance is {pc(q['chance'])}"); expect(foot(g, "decode")).to_contain_text(f"{l['orders']} runs on shuffled kinds"); assert "doesn’t show that the brain uses it" in sure(g, "decode").evaluate("e => e.textContent")
    assert g.locator(".wire[data-to=decode]").count() == 3          # and every cable is drawn
    g.select_option("#v-learner select >> nth=0", "near"); g.wait_for_timeout(150); settled(g); n = s.learn_score(src, None, dict(model="near")); expect(sure(g, "decode")).to_contain_text(f"{pc(n['score'])} right"); assert "You’ve tried 2 ways" in sure(g, "decode").evaluate("e => e.textContent"); expect(g.locator("#v-decode .vh")).to_contain_text("2 tried")
    for k in range(2, 8): g.locator("#v-labels .tick input").nth(k).uncheck(); g.wait_for_timeout(60)
    settled(g); two = s.learn_score(src, q["labels"][:2], dict(model="near")); expect(sure(g, "decode")).to_contain_text(f"{pc(two['score'])} right"); expect(sure(g, "decode")).to_contain_text("Chance is 50%"); plug(g, "decode", "label", ""); expect(sure(g, "decode")).to_contain_text("Chance is 13%"); g.keyboard.press("ControlOrMeta+z"); settled(g); expect(sure(g, "decode")).to_contain_text("Chance is 50%"); plug(g, "decode", "label", "")
    say("ok  learning: same numbers as Python, and it follows its cables")

    # 22b. Every part of the results
    for t, words in (("grid", "adds up to 100%"), ("wrong", "wrong. Lines run"), ("matter", "shares what it knows"), ("time", "what luck reaches"), ("more", "more trials")): show(g, t); expect(foot(g, "decode")).to_contain_text(words, timeout=20000)
    show(g, "steps"); body = g.locator("#v-decode .learn-out"); expect(body).to_contain_text("Set a block of trials aside"); expect(body).to_contain_text("On the trials it learned from"); expect(body).to_contain_text(f"It got {pc(n['score'])} right"); show(g, "score")
    # Before a trial begins there's nothing to read: a window that ends at zero
    g.fill("#v-feats .bar-in input >> nth=0", "-0.4"); g.keyboard.press("Tab"); g.wait_for_timeout(60); settled(g); g.fill("#v-feats .bar-in input >> nth=1", "0"); g.keyboard.press("Tab"); g.wait_for_timeout(150); settled(g); assert sure(g, "decode").get_attribute("data-level") in ("none", "no"), text(g, "decode")
    plug(g, "decode", "feat", ""); expect(g.locator("#v-decode .unplugged")).to_contain_text("Nothing is plugged into Table"); g.keyboard.press("ControlOrMeta+z"); settled(g); expect(g.locator("#v-decode .unplugged")).to_be_hidden()
    say("ok  learning: every part, nothing before the trial, and unplugging")

    # 22c. Groups, with nothing plugged in and with a table. Then exports, the script and a reload
    add(g, "groups"); settled(g); c = s.learn_groups(); expect(foot(g, "groups")).to_contain_text(f"{c['n']} neurons"); assert (c["p"] < .05) == (sure(g, "groups").get_attribute("data-level") == "yes"); g.locator("#v-groups .port.in[data-port=feat]").focus(); g.keyboard.press("Enter"); g.select_option(".pop select", "feats"); g.keyboard.press("Escape"); g.wait_for_timeout(150); settled(g); expect(foot(g, "groups")).to_contain_text("160 trials")
    how = {r[0]: r for r in csv.reader(export(g, "How sure we are").splitlines())}; assert "right" in how["Results"][4]; code = export(g, "Python script"); compile(code, "s.py", "exec"); assert "s.learn_score(" in code and "s.learn_luck(" in code and "s.learn_groups(" in code
    with tempfile.TemporaryDirectory() as d: subprocess.run([sys.executable, "-c", code], cwd=d, env={"PYTHONPATH": str(ROOT / "python"), "PATH": "/usr/bin:/bin"}, check=True, capture_output=True)
    was = {k: text(g, k) for k in ("decode", "feats", "learner")}; g.wait_for_timeout(500); g.reload(); g.wait_for_selector("#v-decode"); settled(g); assert {k: text(g, k) for k in was} == was
    assert not problems, problems; say("ok  learning: groups, exports, the script and a reload")


def reading_scans(p, URL):
    page, add, settled, problems, sure, fed, foot, text, plug, side = helpers(p)
    pc = lambda v: f"{int(v * 100 + .5)}%"
    # 23. EEG and fMRI, with a filter in the chain
    s = Session(); s.load_sample(); st = s.analyze()["settings"]; g = page(); g.goto(URL + "?sample=scan"); g.wait_for_selector(".sets"); g.click(".sets button:has-text('Read it out')"); g.wait_for_timeout(200); settled(g)
    q = s.learn_score(dict(what="eeg_power", win=[.1, .6], settings=st), None, dict(model="ridge")); expect(sure(g, "decode")).to_contain_text(f"{pc(q['score'])} right"); assert sure(g, "decode").get_attribute("data-level") == "rough"          # 19 trials of a kind is few
    was = text(g, "decode"); add(g, "waves"); plug(g, "feats", "eeg", "waves"); g.fill("#v-waves input >> nth=1", "12"); g.keyboard.press("Tab"); g.wait_for_timeout(100); settled(g); assert text(g, "decode") != was; expect(fed(g, "feats")).to_contain_text("EEG 1 to 12 Hz")
    g.select_option("#v-feats .bar-in select", "fmri"); g.wait_for_timeout(150); settled(g); f = s.learn_score(dict(what="fmri", win=[4, 8], settings=st), None, dict(model="ridge")); expect(sure(g, "decode")).to_contain_text(f"{pc(f['score'])} right"); assert [q.get_attribute("data-port") for q in g.locator("#v-feats .port.in").all()][:2] == ["fmri", "events"]
    say("ok  learning: EEG and fMRI, through a filter")
    # Too few trials, no trials, a simulation and a phone
    g = page(); g.goto(URL); g.click(".choice >> nth=2"); g.set_input_files("#files", dict(name="r.nwb", mimeType="application/octet-stream", buffer=nwb(trains(3, 60)))); g.click("#od-go"); g.wait_for_selector(".sets"); g.click("#add-btn"); assert g.locator("[data-id=decode]").is_disabled()
    g = page(); g.goto(URL + "?sample=lab"); g.wait_for_selector(".sets"); g.click(".sets button:has-text('Steps and a tuning curve')"); g.wait_for_function("__wb.lab.plan && !__wb.lab.busy && __wb.res && !__wb.info.lab.empty", timeout=30000); settled(g); add(g, "feats", "decode"); g.locator("#v-decode .port.in[data-port=feat]").focus(); g.keyboard.press("Enter"); g.select_option(".pop select", "feats"); g.keyboard.press("Escape"); g.wait_for_timeout(200); settled(g); expect(g.locator("#v-decode .unplugged")).to_contain_text("At least 8 of each"); g.select_option("#lab_seconds", "40"); g.wait_for_timeout(200); g.wait_for_function("!__wb.lab.busy && __wb.res && __wb.duration === 40", timeout=30000); settled(g); expect(sure(g, "decode")).to_contain_text("right"); assert "what the model does" in sure(g, "decode").evaluate("e => e.textContent")
    g = page(has_touch=True); g.set_viewport_size(dict(width=390, height=844)); g.goto(URL + "?sample=neurons"); g.wait_for_selector(".sets"); g.click(".sets button:has-text('Read it out')"); g.wait_for_timeout(200); settled(g); expect(sure(g, "decode")).to_contain_text("right"); assert g.evaluate("document.documentElement.scrollWidth") <= 390
    assert not problems, problems; say("ok  learning: too few trials, a simulation, and a phone")
