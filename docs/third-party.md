# Other people's code and tools

Everything NeuroBridge uses that someone else made. Each license was checked for commercial use. This is a careful reading, not legal advice.

**Before adding anything:** take it from its official source, check it is safe, confirm that its license allows commercial use, and add it here. Code without a clear license isn't used.

## Loaded by the site

Nothing here is copied into this repo. The visitor's browser fetches it from the address given.

| What | Used for | License | From |
|---|---|---|---|
| Pyodide 314.0.8 | Python in the browser | MPL 2.0 | cdn.jsdelivr.net |
| CPython (inside Pyodide) | Python itself | PSF License 2.0 | cdn.jsdelivr.net |
| NumPy | Analysis | BSD 3-Clause | cdn.jsdelivr.net |
| h5py, with HDF5 | Opening `.nwb` files | BSD 3-Clause, and HDF5's own BSD-style license | cdn.jsdelivr.net |
| IBM Plex Sans Condensed and Mono | Fonts | SIL Open Font License 1.1 | fonts.googleapis.com |

MPL 2.0 allows commercial use. If Pyodide's own files are ever changed and passed on, those changed files have to be shared under the same license. They are used unchanged here.

## Used only to build or test

None of this is part of the site.

| What | Used for | License |
|---|---|---|
| Clang (Apple) and LLVM's `lld` 23.1.5 | Turning `wasm/*.c` into WebAssembly | Apache 2.0 with LLVM exception |
| Node.js | Running tests | MIT |
| Playwright | Clicking through the page in tests | Apache 2.0 |
| SciPy, scikit-learn, NetworkX | Checking the engine's answers | BSD 3-Clause |

MNE-Python, mne-icalabel, Nilearn, ONNX Runtime, Selenium (BSD, MIT or Apache 2.0), Brian2 (CeCILL 2.1) and NEURON (its own license, listed on PyPI as "other") were installed from PyPI on 2026-12-31, only to test against. Every file's checksum was compared with PyPI's. Pillow 13.0.0, which they bring along, has a known fault in a function that isn't used here (CVE-2026-137940) and no newer version yet.

Recordings used for testing are listed in `real-data-tests.md`. They're never shipped.

`lld` comes from LLVM's own release page (github.com/llvm/llvm-project, `llvmorg-23.1.5`).
