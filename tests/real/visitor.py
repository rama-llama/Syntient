"""The site as visitors get it, with Python running inside the browser, on real recordings. Chrome.
python tests/real/visitor.py <views> <files...>. Prints what each view says, so it can be compared with the version on this computer."""
import os, subprocess, sys, time
from pathlib import Path
ROOT = Path(__file__).resolve().parents[2]; sys.path[:0] = [str(ROOT / "tests/e2e"), str(ROOT / "python"), str(ROOT / "python/tests")]
from playwright.sync_api import sync_playwright
from events_part import helpers
views, files, said = sys.argv[1].split(","), [str(Path(f).resolve()) for f in sys.argv[2:]], {}


def go(p, URL, name):
    page, add, settled, problems, sure, fed, foot, text, plug, side = helpers(p); g = page(); g.set_default_timeout(100000); t = time.time(); g.goto(URL); g.wait_for_selector(".choice"); g.click(".choice >> nth=2"); g.set_input_files("#files", files); g.click("#od-go"); g.wait_for_selector(".sets", timeout=100000); first = time.time() - t
    add(g, *views); g.wait_for_function("!document.querySelector('.sure[data-level=wait]') && !document.body.classList.contains('busy')", timeout=90000); g.wait_for_timeout(600); said[name] = {v: text(g, v) for v in views}; print(f"{name}: open in {first:.1f} s, all in {time.time() - t:.1f} s", [q for q in problems if "cdn" not in q and "Content Security" not in q][:3], flush=True)


with sync_playwright() as p:
    for k, (name, cmd, cwd) in enumerate((("in the browser", ["http.server", "--bind", "127.0.0.1"], ROOT), ("on this computer", ["neurobridge", "--no-browser", "--port"], ROOT / "python"))):
        port = str(9700 + os.getpid() % 250 + 300 * k); s = subprocess.Popen([sys.executable, "-m", *cmd, port], cwd=cwd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1.5)
        try: go(p, f"http://localhost:{port}/workbench/", name)
        finally: s.terminate()
a, b = said.values(); [print("  ", "same" if a[v] == b[v] else "DIFFERENT", v, "|", a[v][:150], "" if a[v] == b[v] else "  <>  " + b[v][:150]) for v in views]
