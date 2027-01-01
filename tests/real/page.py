"""Newer modules on real recordings, in the page: compare, learning, chart, your own code, explanations, the model neuron, and the exported script.
python tests/real/page.py eeg|cells"""
import json, os, subprocess, sys, tempfile, shutil
from pathlib import Path
ROOT = Path(__file__).resolve().parents[2]; sys.path[:0] = [str(ROOT / "tests/e2e"), str(ROOT / "python"), str(ROOT / "python/tests")]
from events_part import helpers
from workbench_e2e import run
T = ROOT / "test_data"


def part(p, URL):
    page, add, settled, problems, sure, fed, foot, text, plug, side = helpers(p); g = page(); g.set_default_timeout(100000); g.goto(URL); g.wait_for_selector(".choice"); g.click(".choice >> nth=2"); f = T / ("eegmmidb/S007R03.edf" if sys.argv[1] == "eeg" else "allen/sub-719828686_ses-754312389.nwb"); g.set_input_files("#files", str(f)); g.click("#od-go"); g.wait_for_selector(".sets")
    def wait(): g.wait_for_function("!document.querySelector('.sure[data-level=wait]') && !document.body.classList.contains('busy')", timeout=100000); g.wait_for_timeout(400)
    views = ["erp", "compare", "changed", "feats", "decode", "chart", "custom"] if sys.argv[1] == "eeg" else ["tuning", "score", "twin", "both", "compare"]
    if sys.argv[1] == "eeg": add(g, "erp"); g.click("#set-ev summary"); side(g, "evreject", 600); wait(); add(g, *views[1:])
    else: add(g, "tuning"); wait(); g.select_option("#unit", label="Unit 951795611"); wait(); add(g, *views[1:])
    wait()
    if sys.argv[1] == "eeg": plug(g, "decode", "feat", "feats"); plug(g, "chart", "num1", "erp"); g.select_option("#v-custom .acts select >> nth=1", index=1); g.wait_for_timeout(300); g.click("#v-custom .run"); g.wait_for_timeout(9000); wait(); print("   own code:", g.evaluate("__wb.own.of('custom').state"), g.locator("#v-custom .told").inner_text()[:200])
    for v in views: print("  ", v, "|", text(g, v)[:210], "||", foot(g, v).inner_text().replace("\n", " ")[:110] if foot(g, v).count() else "")
    for v in views[:5]:          # the explanation has to say what the module says
        g.click(f"#v-{v} .why"); g.wait_for_timeout(300); said = g.locator(".panel").inner_text(); what = sure(g, v).locator(".what").inner_text().strip(); print("   explains", v, what.split(". ")[0][:60] in said, len(said)); g.keyboard.press("Escape")
    g.click("#export-menu summary")
    with g.expect_download() as d: g.click("#export-list button:has(b:text-is('Python script'))")
    with tempfile.TemporaryDirectory() as w:
        shutil.copy(d.value.path(), w + "/s.py"); os.symlink(f, f"{w}/{f.name}"); r = subprocess.run([sys.executable, "s.py"], cwd=w, env={"PYTHONPATH": str(ROOT / "python"), "PATH": "/usr/bin:/bin"}, capture_output=True, text=True, timeout=100); print("   script exit", r.returncode, r.stderr[-300:], sorted(q.name for q in Path(w).iterdir())[:12])
    print("   problems", [q for q in problems if "cdn" not in q and "Content Security" not in q][:3])


run(part, 9500 + os.getpid() % 300)
