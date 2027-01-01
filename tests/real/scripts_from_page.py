"""Takes the exported scripts out through the page, as a person would, so they can be run in the real tools.
python3 tests/real/scripts_from_page.py <folder>. Needs Playwright and Chrome."""
import io
import json
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(ROOT / "tests/e2e"), str(ROOT / "python"), str(ROOT / "python/tests")]
from events_part import helpers  # noqa: E402
from workbench_e2e import run  # noqa: E402

OUT = Path(sys.argv[1]).resolve()


def hh(p, URL):
    page, add, settled, *_ = helpers(p)

    def get(g, what, to):
        g.click("#export-menu summary")
        if not g.locator("#export-list b", has_text=what).count(): g.evaluate("document.querySelector('#export-menu').open = false"); return
        with g.expect_download() as d: g.click(f"#export-list button:has(b:text-is('{what}'))")
        raw = Path(d.value.path()).read_bytes(); (OUT / to).mkdir(parents=True, exist_ok=True)
        if raw[:2] == b"PK": zipfile.ZipFile(io.BytesIO(raw)).extractall(OUT / to)
        else: (OUT / to / "script.py").write_bytes(raw)

    # Hodgkin-Huxley cells, which NEURON can run too: one alone, and a small network
    for name, k, how in (("hh_one", 0, None), ("hh_net", 3, 10)):
        g = page(); g.goto(URL + "?sample=lab"); g.wait_for_selector(".sets"); g.locator(".sets button").nth(k).click(); g.wait_for_function("__wb.lab.plan && !__wb.lab.busy && __wb.res && !__wb.info.lab.empty", timeout=30000)
        for c in g.evaluate("[...document.querySelectorAll('[id^=v-cell], [id^=v-pop]')].map((e) => e.id)"):
            g.locator(f"#{c} .lab-top select, #{c} select").first.select_option("hh"); g.wait_for_timeout(200)
            if how: g.fill(f"#{c} .lab-top input", str(how)); g.keyboard.press("Tab"); g.wait_for_timeout(200)
        # Hodgkin-Huxley cells this size need a few hundred picoamps more than the others
        for c in g.evaluate("[...document.querySelectorAll('[id^=v-input]')].map((e) => e.id)"): g.click(f"#{c} button:has-text('Values')"); b = g.locator(f"#{c} input[name=mean]"); b.fill("2400"); g.keyboard.press("Tab"); g.wait_for_timeout(300)
        g.wait_for_timeout(1500); print(name, g.evaluate("__wb.lab.plan.drives.map((d) => [d.kind, d.set])"), g.evaluate("(__wb.recs.neu?.data?.rate || []).slice(0, 4)"))
        g.wait_for_function("!__wb.lab.busy && __wb.res", timeout=30000); settled(g); get(g, "For NEURON", name + "/neuron"); get(g, "For Brian2", name + "/brian2"); (OUT / name / "what.json").write_text(json.dumps(dict(name=name, plan=g.evaluate("__wb.lab.plan"))))


def take(p, URL):
    page, add, settled, problems, sure, fed, foot, text, plug, side = helpers(p)

    def get(g, what, to):
        g.click("#export-menu summary")
        if not g.locator("#export-list b", has_text=what).count(): g.evaluate("document.querySelector('#export-menu').open = false"); return
        with g.expect_download() as d: g.click(f"#export-list button:has(b:text-is('{what}'))")
        raw = Path(d.value.path()).read_bytes(); (OUT / to).mkdir(parents=True, exist_ok=True)
        if raw[:2] == b"PK": zipfile.ZipFile(io.BytesIO(raw)).extractall(OUT / to)
        else: (OUT / to / "script.py").write_bytes(raw)

    if len(sys.argv) > 2: return hh(p, URL)
    g = page(); g.goto(URL + "?sample=scan"); g.wait_for_selector(".sets"); add(g, "erp", "waves", "matrix", "active"); plug(g, "erp", "eeg", "waves"); settled(g); get(g, "For MNE-Python", "mne"); get(g, "For Nilearn", "nilearn")
    g = page(); g.goto(URL + "?sample=messy"); g.wait_for_selector(".sets"); add(g, "clean", "psd"); g.wait_for_function("document.querySelectorAll('#v-clean input').length > 5", timeout=60000); settled(g); [(g.click("#v-clean .acts .btn >> nth=0"), g.wait_for_timeout(3500), settled(g)) for _ in range(2)]; plug(g, "psd", "eeg", "clean"); settled(g); get(g, "For MNE-Python", "mne_messy")
    g = page(); g.goto(URL + "?sample=lab"); g.wait_for_selector(".sets"); names = [b.strip().split("\n")[0] for b in g.locator(".sets button").all_inner_texts()]; print(names)
    for k, n in enumerate(names):
        g = page(); g.goto(URL + "?sample=lab"); g.wait_for_selector(".sets"); g.locator(".sets button").nth(k).click()
        try: g.wait_for_function("__wb.lab.plan && !__wb.lab.busy && __wb.res && !__wb.info.lab.empty", timeout=30000)
        except Exception: print("no run for", n); continue
        settled(g); to = f"lab_{k}"; get(g, "For Brian2", to + "/brian2"); get(g, "For NEURON", to + "/neuron"); (OUT / to).mkdir(parents=True, exist_ok=True)
        (OUT / to / "what.json").write_text(json.dumps(dict(name=n, plan=g.evaluate("__wb.lab.plan"), units=[len(u) for u in [g.evaluate("__wb.info.neurons?.units?.map((u) => u.name) || []")]])))
    hh(p, URL)
    print(problems[:3])


run(take, 9300)
