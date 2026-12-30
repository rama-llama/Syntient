"""NeuroBridge analysis engine.

NumPy only (h5py too, just for .nwb files), so the same files run in the browser (Pyodide) and natively on a
computer. Units: seconds, Hz, millimetres (MNI-style axes), microvolts for EEG.
"""
from .session import Session

__version__ = "0.2.0"
__all__ = ["Session"]
