"""Packs a dict of numbers and arrays into bytes, for the browser."""
import json
import numpy as np


def pack(obj):
    blobs, pos = [], 0

    def walk(v):
        nonlocal pos
        if isinstance(v, np.ndarray):
            t = {"f": "f4", "i": "i4", "b": "i4"}.get(v.dtype.kind) if v.dtype.itemsize != 1 or v.dtype.kind == "b" else "u1"
            if v.dtype == np.int16:
                t = "i2"
            b = np.ascontiguousarray(v, dtype="<" + t).tobytes()
            b += b"\0" * (-len(b) % 4)
            blobs.append(b)
            ref = {"$a": [pos, int(v.size), t, list(v.shape)]}
            pos += len(b)
            return ref
        if isinstance(v, dict):
            return {str(k): walk(x) for k, x in v.items()}
        if isinstance(v, (list, tuple)):
            return [walk(x) for x in v]
        if isinstance(v, np.generic):
            v = v.item()
        if isinstance(v, float) and not np.isfinite(v):
            return None
        return v

    head = json.dumps(walk(obj)).encode()
    head += b" " * (-(len(head) + 4) % 4)
    return len(head).to_bytes(4, "little") + head + b"".join(blobs)
