"""What wraps people's own code: outputs are checked, errors are plain, and values cross over unchanged."""
import json
import sys
import unittest
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from neurobridge import custom  # noqa: E402


class Custom(unittest.TestCase):
    def test_outputs(self):
        r = custom.run("n = len(s)\nt = {'a': s * 2, 'b': ['x', 'y', 'z']}\ng = np.eye(2)\nprint('hello')", dict(s=np.arange(3.0)), [("n", "number"), ("t", "columns"), ("g", "grid")])
        self.assertIsNone(r["error"])
        self.assertEqual((r["out"][0]["number"], r["text"]), (3.0, "hello\n"))
        np.testing.assert_array_equal(r["out"][1]["columns"][0]["numbers"], [0, 2, 4])
        self.assertEqual(r["out"][1]["columns"][1]["words"], ["x", "y", "z"])
        self.assertEqual((r["out"][2]["rows"], r["out"][2]["cols"]), (2, 2))
        self.assertEqual(custom.run("x = [1, None, 3]", {}, [("x", "columns")])["out"][0]["columns"][0]["words"][1], "")

    def test_errors_are_plain_and_say_where(self):
        for code, line, says in (("a = 1\nb = a / 0", 2, "division by zero"), ("a = (", 1, "never closed"), ("\n\nfoo", 3, "nothing called “foo”"), ("def f():\n    return [][1]\nf()", 2, "index out of range"), ("import nothere", 1, "isn't available"), ("raise SystemExit", 1, "stopped"),
                                 ("x = 1", None, "has to make “y”")):
            e = custom.run(code, {}, [("y", "number")])["error"]
            self.assertEqual(e["line"], line, code)
            self.assertIn(says, e["says"], code)

    def test_what_cannot_come_out(self):
        for code, kind, says in (("y = [1, 2]", "number", "one number"), ("y = 'word'", "number", "one number"), ("y = [1]", "grid", "grid of numbers"), ("y = np.zeros((2000, 2))", "grid", "2,000 by 2"), ("y = {'a': [1], 'b': [1, 2]}", "columns", "different lengths: a 1, b 2"), ("y = np.zeros(300000)", "columns", "300,000 values"),
                                 ("y = np.zeros((2, 2))", "columns", "2 dimensions"), ("y = {}", "columns", "0 columns"), ("y = {str(i): [1] for i in range(99)}", "columns", "99 columns"), ("y = [1j]", "columns", "Use numbers or words")):
            r = custom.run(code, {}, [("y", kind)])
            self.assertIn(says, (r["error"] or {}).get("says", "nothing"), code)
            self.assertEqual(r["out"], [])
        self.assertLess(len(custom.run("print('x' * 10**6)", {}, [])["text"]), 21000)

    def test_there_and_back(self):
        raw = np.array([1.0, 2.0, 3.0, 4.0, np.nan])
        d = custom.land(json.dumps({"a": {"$n": [0, 2]}, "b": {"x": {"$n": [2, 3]}, "w": ["q"]}, "g": {"$grid": [2, 2], "numbers": {"$n": [0, 4]}}}), raw.tobytes())
        np.testing.assert_array_equal(d["b"]["x"], raw[2:])
        np.testing.assert_array_equal(d["g"], [[1, 2], [3, 4]])
        d["a"][0] = 9                                     # changing one input doesn't change another
        self.assertEqual(d["g"][0, 0], 1)
        text, block = custom.ship(custom.run("n = np.nan\nt = {'a': [1, 2]}", {}, [("n", "number"), ("t", "columns")]))
        got, nums = json.loads(text), np.frombuffer(block)
        self.assertTrue(np.isnan(nums[got["out"][0]["number"]["$n"][0]]))
        self.assertEqual(got["out"][1]["columns"][0]["numbers"]["$n"], [1, 2])


if __name__ == "__main__":
    unittest.main()
