"""Runs every suite, split into parts that don't depend on each other, side by side.

    python3 tests/all.py            everything
    python3 tests/all.py events     only parts with "events" in their name
"""
import os
import re
import subprocess
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PY = Path.home() / ".local/share/neurobridge-tests/bin/python3"
PY = str(PY) if PY.exists() else sys.executable
ENV = {**os.environ, "PYTHONDONTWRITEBYTECODE": "1", **{k: "1" for k in ("OMP_NUM_THREADS", "OPENBLAS_NUM_THREADS", "MKL_NUM_THREADS", "VECLIB_MAXIMUM_THREADS")}}


def parts():
    e2e = re.search(r"^    parts = \((.*)\)", (ROOT / "tests/e2e/workbench_e2e.py").read_text(), flags=re.M)[1].split(", ")
    out = [(f"click-through {n}", [PY, "tests/e2e/workbench_e2e.py", n]) for n in e2e] + [("page", ["node", "--test", *map(str, sorted(ROOT.glob("tests/*.test.mjs")))])]
    for f in sorted((ROOT / "python/tests").glob("test_*.py")):
        text = f.read_text()
        for c in re.split(r"^class ", text, flags=re.M)[1:]:
            name = re.match(r"\w+", c)[0]
            out += [(f"{f.stem} {name}.{t}", [PY, str(f), f"{name}.{t}"]) for t in re.findall(r"^    def (test\w+)", c, flags=re.M)] if "setUpClass" not in c else [(f"{f.stem} {name}", [PY, str(f), name])]
    return out


def run(part):
    name, cmd = part
    t = time.time()
    p = subprocess.run(cmd, cwd=ROOT, env=ENV, capture_output=True, text=True)
    return name, p.returncode, time.time() - t, p.stdout + p.stderr


if __name__ == "__main__":
    want = sys.argv[1:]
    todo = [p for p in parts() if not want or any(w in p[0] for w in want)]
    start, bad = time.time(), 0
    with ThreadPoolExecutor(max(2, (os.cpu_count() or 4) - 2)) as pool:
        done = list(pool.map(run, todo))
    for name, code, took, text in done:
        if code:
            bad += 1
            text = re.sub(r"Aria snapshot:.*?(?=\n\"\"\"|\Z)", "", text, flags=re.S)          # the whole page, spelled out
            text = text.split("The above exception was the direct cause")[0]
            short = [q for q in text.splitlines() if "site-packages" not in q and "concurrent/futures" not in q and not re.fullmatch(r"[\s~^.]*", q)]
            print(f"FAILED {name} ({took:.0f} s)\n" + "\n".join(q[:400] for q in short[-30:]) + "\n")
    slow = sorted(done, key=lambda d: -d[2])[:3]
    print(f"{len(done) - bad} of {len(done)} parts passed in {time.time() - start:.0f} s. Slowest: " + ", ".join(f"{n} {t:.0f} s" for n, _, t, _ in slow))
    sys.exit(1 if bad else 0)
