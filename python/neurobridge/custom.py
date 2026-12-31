"""Runs the code of a module someone wrote themselves. Used inside the page's sandbox (workbench/sandbox.html) and by exported scripts.

The code sees its inputs as variables, and leaves its outputs in variables with the names it promised. Only data comes back.
This file does not make strange code safe: the browser's sandbox does. Never call `run` on code you haven't read.
"""
import io
import sys
import traceback

import numpy as np

NAME = "your code"
ROWS, COLUMNS, SIDE, WORDS, TEXT = 200_000, 24, 1000, 120, 20_000       # the most an output can hold


class Told(Exception):
    """Something to tell the person, in plain words."""


def column(v, what):
    a = np.asarray(v)
    if a.ndim == 0:
        a = a[None]
    if a.ndim != 1:
        raise Told(f"{what} has to be a list with one value after another. It has {a.ndim} dimensions.")
    if len(a) > ROWS:
        raise Told(f"{what} has {len(a):,} values. The most is {ROWS:,}.")
    if a.dtype.kind in "biuf":
        return dict(numbers=a.astype(np.float64))
    if a.dtype.kind in "USO":
        return dict(words=[("" if x is None else str(x))[:WORDS] for x in a.tolist()])
    raise Told(f"{what} holds {a.dtype}. Use numbers or words.")


def output(name, kind, v):
    """Checks one output and gets it ready to leave."""
    if kind == "number":
        try:
            n = float(np.asarray(v).reshape(-1)[0]) if np.size(v) == 1 else None
        except (TypeError, ValueError):
            n = None
        if n is None:
            raise Told(f"“{name}” should be one number.")
        return dict(name=name, kind=kind, number=n)
    if kind == "grid":
        a = np.asarray(v)
        if a.ndim != 2 or a.dtype.kind not in "biuf":
            raise Told(f"“{name}” should be a grid of numbers, with rows and columns.")
        if not a.size or max(a.shape) > SIDE:
            raise Told(f"“{name}” is {a.shape[0]:,} by {a.shape[1]:,}. It has to be between 1 and {SIDE:,} on each side.")
        return dict(name=name, kind=kind, rows=int(a.shape[0]), cols=int(a.shape[1]), numbers=a.astype(np.float64).ravel())
    if not isinstance(v, dict):
        v = {name: v}
    if not 1 <= len(v) <= COLUMNS:
        raise Told(f"“{name}” has {len(v)} columns. It can have 1 to {COLUMNS}.")
    cols = [dict(name=str(k)[:60], **column(c, f"“{k}” in “{name}”" if str(k) != name else f"“{name}”")) for k, c in v.items()]
    size = {len(c.get("numbers", c.get("words"))) for c in cols}
    if len(size) > 1:
        raise Told(f"The columns of “{name}” have different lengths: " + ", ".join(f"{c['name']} {len(c.get('numbers', c.get('words')))}" for c in cols) + ".")
    return dict(name=name, kind="columns", columns=cols)


class _Text(io.TextIOBase):
    def __init__(self):
        self.parts, self.size = [], 0

    def writable(self):
        return True

    def write(self, s):
        s = str(s)
        if self.size < TEXT:
            self.parts.append(s[:TEXT - self.size])
        self.size += len(s)
        return len(s)

    def get(self):
        return "".join(self.parts) + ("\n… the rest was left out" if self.size > TEXT else "")


def _line(e, code):
    """Which line of their code an error comes from, and what it says."""
    if isinstance(e, SyntaxError) and e.filename == NAME:
        return e.lineno, (e.msg or "This line can't be read").capitalize()
    at = [f.lineno for f in traceback.extract_tb(e.__traceback__) if f.filename == NAME]
    says = str(e).strip().split("\n")[0][:400]
    if isinstance(e, NameError) and getattr(e, "name", None):
        says = f"There is nothing called “{e.name}” here"
    if isinstance(e, MemoryError):
        says = "It ran out of memory"
    if isinstance(e, ModuleNotFoundError):
        says = f"“{e.name}” isn't available in custom modules. NumPy and Python's own library are"
    kind = type(e).__name__
    return (at[-1] if at else None), says if isinstance(e, (NameError, MemoryError, ModuleNotFoundError)) else f"{says or 'It stopped'} ({kind})"


def run(code, inputs, outs):
    """code: Python. inputs: {name: value}. outs: [[name, kind], ...]. Gives out, text and error (None, or its line and words)."""
    text, was, found, error = _Text(), (sys.stdout, sys.stderr), [], None
    space = {"__name__": "__main__", "np": np, **inputs}
    try:
        sys.stdout = sys.stderr = text
        exec(compile(code, NAME, "exec"), space)                                      # noqa: S102, the point of this file
        for name, kind in outs:
            if name not in space or space[name] is None:
                raise Told(f"The code has to make “{name}”, because it's one of this module's outputs.")
            found.append(output(name, kind, space[name]))
    except Told as e:
        error = dict(line=None, says=str(e))
    except BaseException as e:                                                        # SystemExit and KeyboardInterrupt too
        line, says = _line(e, code)
        error = dict(line=line, says=says)
    finally:
        sys.stdout, sys.stderr = was
    return dict(out=[] if error else found, text=text.get(), error=error)


# ------------------------------------------ in and out of the sandbox: JSON, and one block of numbers beside it
def land(text, raw):
    """Inputs as the page sends them. Every list of numbers becomes a NumPy array of its own."""
    import json
    block = np.frombuffer(raw, np.float64)

    def hook(d):
        if "$n" in d:
            return block[d["$n"][0]:d["$n"][0] + d["$n"][1]].copy()
        return d["numbers"].reshape(d["$grid"]) if "$grid" in d else d
    return json.loads(text, object_hook=hook)


def ship(result):
    import json
    parts, at = [], 0

    def put(v):
        nonlocal at
        if isinstance(v, np.ndarray):
            parts.append(v)
            at += len(v)
            return {"$n": [at - len(v), len(v)]}
        if isinstance(v, float):
            return put(np.array([v]))
        if isinstance(v, dict):
            return {k: put(x) for k, x in v.items()}
        return [put(x) for x in v] if isinstance(v, list) else v
    text = json.dumps(put(result))
    return text, np.concatenate(parts or [np.zeros(0)]).tobytes()


def shut():
    """Inside the sandbox: a plain answer to anyone who asks for the browser. What really stops them is underneath, in sandbox.html."""
    for k in [k for k in sys.modules if k.split(".")[0] in ("js", "pyodide", "pyodide_js", "_pyodide", "_pyodide_core", "ctypes", "_ctypes", "micropip")]:
        if k in ("js", "pyodide_js", "ctypes"):
            sys.modules[k] = None
    for k in ("js", "pyodide_js", "ctypes"):
        sys.modules[k] = None
    import time

    def sleep(seconds):                   # the usual one asks the browser to wake it up
        end = time.perf_counter() + float(seconds)
        while time.perf_counter() < end:
            pass
    time.sleep = sleep


def main():
    """One run, through files, so nothing has to be handed across while the code can still do anything."""
    import json
    with open("/in.json") as f:
        d = json.load(f)
    with open("/in.bin", "rb") as f:
        raw = f.read()
    inputs = land(d["inputs"], raw)
    open("/seal").close()                 # the sandbox shuts the way to the browser when it sees this. It can't be opened again
    text, block = ship(run(d["code"], inputs, [tuple(o) for o in d["outs"]]))
    with open("/out.json", "w") as f:
        f.write(text)
    with open("/out.bin", "wb") as f:
        f.write(block)
