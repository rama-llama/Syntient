// Runs the Python engine off the main thread, so the page stays smooth.
const PYODIDE = 'https://cdn.jsdelivr.net/pyodide/v314.0.8/full/';
const FILES = ['__init__', 'clean', 'compare', 'connect', 'events', 'evoked', 'glm', 'lab', 'layout', 'learn', 'lfp', 'messy', 'model', 'neurons', 'readers', 'sample', 'send', 'session', 'signal', 'sure', 'tables', 'wire'];
let run, py;

async function start() {
  postMessage({ status: 'Downloading Python…' });
  const { loadPyodide } = await import(PYODIDE + 'pyodide.mjs');
  py = await loadPyodide({ indexURL: PYODIDE });
  postMessage({ status: 'Loading NumPy…' });
  await py.loadPackage('numpy');
  postMessage({ status: 'Starting the analysis engine…' });
  py.FS.mkdirTree('/engine/neurobridge');
  await Promise.all(FILES.map(async (f) => {
    const r = await fetch(new URL(`../../../python/neurobridge/${f}.py`, import.meta.url), { cache: 'no-cache' });
    if (!r.ok) throw new Error(`missing ${f}.py`);
    py.FS.writeFile(`/engine/neurobridge/${f}.py`, new Uint8Array(await r.arrayBuffer()));
  }));
  run = py.runPython(`
import sys, json
sys.path.insert(0, "/engine")
from neurobridge import Session
from neurobridge.wire import pack
_s = Session()
def _run(name, args, files):
    try:
        args = json.loads(args)
        if name == "open":
            args["files"] = list(zip(args.pop("names"), [f if isinstance(f, str) else f.to_bytes() for f in files]))
        return pack(getattr(_s, name)(**args))
    except ValueError as e:
        return str(e)
    except MemoryError:
        return "This file is too large for the browser. Run NeuroBridge on your computer instead (see Run locally)."
_run
`);
  postMessage({ ready: true });
}

const ready = start().catch((e) => {
  console.error(e);
  postMessage({ fatal: 'The analysis engine could not start. Check your connection and reload the page.' });
  throw e;
});

// NWB files can be many gigabytes. They're left on disk, and only the parts needed are read.
let mounts = 0, hdf = null;
async function onDisk(file) {
  hdf ??= py.loadPackage('h5py');
  await hdf;
  const dir = `/open/${mounts++}`;
  py.FS.mkdirTree(dir);
  py.FS.mount(py.FS.filesystems.WORKERFS, { files: [file] }, dir);
  return `${dir}/${file.name}`;
}

onmessage = async ({ data: { id, name, args, files } }) => {
  try {
    await ready;
    const out = run(name, args, await Promise.all(files.map((f) => (f instanceof File ? onDisk(f) : new Uint8Array(f)))));
    if (typeof out === 'string') return postMessage({ id, error: out });
    const u = out.toJs();
    out.destroy?.();
    const buf = u.buffer.byteLength === u.byteLength ? u.buffer : u.slice().buffer;
    postMessage({ id, buf }, [buf]);
  } catch (e) {
    console.error(e);
    postMessage({ id, error: 'The analysis stopped unexpectedly. Try a smaller file or different settings.' });
  }
};
