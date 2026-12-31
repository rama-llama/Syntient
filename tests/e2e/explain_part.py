"""Opens "Explain this view" on every view, with real results. Run by workbench_e2e.py."""
from playwright.sync_api import expect

from events_part import helpers
from workbench_e2e import say

NEURONS = ("raster", "cells", "response", "tuning", "rate", "population", "path", "pair", "links", "gaps", "rhythm", "shape", "types", "lfpraw", "around", "follows", "phases", "score", "twin", "both", "volts", "feats", "labels", "learner", "groups", "chart", "custom", "stretch", "from-neu")
# Scan slices needs a scan with a picture in it, which no sample has
SCAN = ("brain", "matrix", "strongest", "signal", "ring", "carpet", "spectro", "scalp", "traces", "psd", "happened", "erp", "erpmap", "evpower", "active", "evshape", "compare", "changed", "bold", "waves", "clean", "from-fmri", "from-eeg", "from-events")
LAB = ("input", "input-2", "pop", "pop-2", "synapse", "synapse-2", "rhythm", "from-neu")
CHECK = """async (id) => { const wait = (ms) => new Promise((ok) => setTimeout(ok, ms)), sec = document.querySelector(`#v-${id}`), out = { id, bad: [] }; sec.querySelector('.why').click(); await wait(40); const box = document.querySelector('.panel .explain'); if (!box) return { id, bad: ['no panel'] };
  const main = () => box.querySelector('.ex-out .main')?.firstChild.textContent.trim(), line = () => sec.querySelector('.sure .line')?.textContent || ''; out.titles = [...box.querySelectorAll('h3')].map((h) => h.textContent); const said = [];
  for (const k of ['new', 'student', 'researcher']) { document.querySelector(`.panel .levels [data-k=${k}]`).click(); await wait(15); said.push(main()); for (const b of box.querySelectorAll('.point:not(:disabled)')) { if (b.textContent !== 'Show me') continue; b.click(); const n = document.querySelector('.pointed'); if (!n) { out.bad.push(`${k}: nothing shown for ${b.parentElement.firstChild.textContent}`); continue; } const a = [n.offsetLeft, n.offsetTop, n.offsetLeft + n.offsetWidth, n.offsetTop + n.offsetHeight]; if (n.parentElement !== sec || a[0] < -4 || a[1] < -4 || a[2] > sec.offsetWidth + 4 || a[3] > sec.offsetHeight + 4 || n.offsetWidth < 8) out.bad.push(`${k}: ${a} in ${sec.offsetWidth}x${sec.offsetHeight}`); } }
  if (new Set(said).size !== 1) out.bad.push(`the conclusion changed: ${said.join(' | ')}`); if (sec.querySelector('.sure .line') && !line().includes(said[0])) out.bad.push(`“${said[0]}” isn’t “${line()}”`); out.main = said[0] || ''; return out; }"""


def explained(p, URL):
    page, add, settled, problems, sure, fed, foot, text, plug, side = helpers(p)

    # 25. Every view, with every answer it gives here
    def every(sample, views, extra=lambda g: None):
        g = page(); g.goto(URL + f"?sample={sample}"); g.wait_for_selector(".sets"); g.set_viewport_size(dict(width=1500, height=950))
        if sample == "lab": g.click(".sets button:has-text('A rhythm made by inhibition')"); g.wait_for_function("__wb.lab.plan && !__wb.lab.busy && __wb.res && !__wb.info.lab.empty", timeout=30000)
        else: add(g, *[v for v in views if not v.startswith("from-")])
        extra(g); settled(g); g.wait_for_timeout(300); seen = 0
        for v in views: r = g.evaluate(CHECK, v); assert not r["bad"], (v, r["bad"][:4]); assert len(r["titles"]) >= 5, r; seen += 1
        return g, seen
    def connect(g): plug(g, "around", "lfp", ""); g.locator("#v-chart .port.in").focus(); g.keyboard.press("Enter"); g.select_option(".pop select", "tuning"); g.keyboard.press("Escape")
    a, n = every("neurons", NEURONS, connect); b, m = every("scan", SCAN); c, k = every("lab", LAB); say(f"ok  explain: {n + m + k} explanations match “How sure?” word for word, and every “Show me” lands on its module")

    # Three tabs are open now, each with its own recording. The first still gets answers about its own
    # 25b. The plot, the axis and the peak are where they should be
    a.bring_to_front()
    r = a.evaluate("""() => { const s = document.querySelector('#v-tuning'); s.querySelector('.why').click(); document.querySelector('.panel .levels [data-k=new]').click(); const b = [...document.querySelectorAll('.panel .ex-look .point')], at = (e) => { e.click(); const n = document.querySelector('.pointed'); return [n.offsetLeft, n.offsetTop, n.offsetWidth, n.offsetHeight]; }; return { plot: at(b[0]), peak: at(b[1]), w: s.offsetWidth, best: __wb.res.neu.tuning.best[__wb.unit], k: __wb.res.neu.trials.labels.length }; }"""); assert r["peak"][2] < 50 and r["plot"][2] > r["w"] * .7; want = r["plot"][0] + (r["best"] + .5) / (r["k"] + 1) * r["plot"][2]; assert abs(r["peak"][0] + r["peak"][2] / 2 - want) < 12, (r, want)
    # The words follow the picture: another neuron, another answer
    was = a.locator(".panel .ex-out .main").inner_text(); a.select_option("#unit", index=20); a.wait_for_timeout(200); settled(a); a.wait_for_timeout(200); assert a.locator(".panel .ex-out .main").inner_text() != was; assert a.evaluate("document.querySelector('.panel .ex-out .main').firstChild.textContent.trim()") in text(a, "tuning")
    # A next step adds the view, the level is remembered, and it works from the keyboard
    n = a.locator(".view").count(); a.locator(".panel .ex-next .point:not(:disabled)").first.click(); a.wait_for_timeout(300); assert a.locator(".view").count() == n + 1; a.click(".panel .levels [data-k=researcher]"); assert a.locator(".panel .papers a").first.get_attribute("href").startswith("https://doi.org/10."); a.keyboard.press("Escape"); expect(a.locator(".panel")).to_have_count(0); assert a.locator(".pointed").count() == 0
    a.locator("#v-gaps .grip").focus(); a.keyboard.press("x"); expect(a.locator(".panel h2")).to_have_text("Time between spikes"); expect(a.locator(".panel .levels [aria-pressed=true]")).to_have_text("Researcher"); a.keyboard.press("Escape")
    say("ok  explain: it points at the right place, follows changes, and works by keyboard")
    g = page(has_touch=True); g.set_viewport_size(dict(width=390, height=844)); g.goto(URL + "?sample=neurons"); g.wait_for_selector(".sets"); g.click("#dock-add"); g.click("[data-id=tuning]"); g.click("#gallery-close"); settled(g); g.click("#v-tuning .why"); expect(g.locator(".panel.sheet .ex-out .main")).to_be_visible(); assert g.evaluate("document.documentElement.scrollWidth") <= 390
    assert not problems, problems; say("ok  explain: on a phone")
