// Talks to the Python analysis engine. On the website it runs in a background
// worker (Pyodide). Started with "python3 -m neurobridge", it runs natively.

function unpack(buf) {
  const view = new DataView(buf);
  const n = view.getUint32(0, true);
  const base = 4 + n;
  const T = { f4: Float32Array, i4: Int32Array, i2: Int16Array, u1: Uint8Array };
  return JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n)), (k, v) => {
    if (v && v.$a) {
      const a = new T[v.$a[2]](buf, base + v.$a[0], v.$a[1]);
      a.shape = v.$a[3];
      return a;
    }
    return v;
  });
}

class Native {
  // Every tab has its own recording in Python. Without this, one tab would get answers about another's
  tab = crypto.randomUUID();

  constructor() { addEventListener('pagehide', (e) => { if (!e.persisted) fetch('/api/close', { method: 'POST', keepalive: true, headers: { 'X-NeuroBridge': '1', 'X-NeuroBridge-Tab': this.tab } }).catch(() => {}); }); }

  async call(name, args, files = []) {
    const head = new TextEncoder().encode(JSON.stringify({ args, sizes: files.map((f) => f.byteLength ?? f.size) }));
    const size = new Uint8Array(4);
    new DataView(size.buffer).setUint32(0, head.length, true);
    const r = await fetch('/api/' + name, { method: 'POST', headers: { 'X-NeuroBridge': '1', 'X-NeuroBridge-Tab': this.tab }, body: new Blob([size, head, ...files]) });
    if (!r.ok) throw new Error(await r.text());
    return unpack(await r.arrayBuffer());
  }
}

class Browser {
  constructor(onStatus) {
    this.jobs = new Map();
    this.next = 1;
    this.w = new Worker(new URL("./engine-worker.js?v=27", import.meta.url), { type: 'module' });
    this.ready = new Promise((ok, no) => {
      this.w.onerror = () => no(new Error('The analysis engine could not start. Check your connection and reload the page.'));
      this.w.onmessage = ({ data: m }) => {
        if (m.status) onStatus(m.status);
        else if (m.ready) ok();
        else if (m.fatal) no(new Error(m.fatal));
        else {
          const j = this.jobs.get(m.id);
          this.jobs.delete(m.id);
          if (m.error) j.no(new Error(m.error));
          else j.ok(unpack(m.buf));
        }
      };
    });
  }

  async call(name, args, files = []) {
    await this.ready;
    const id = this.next++;
    return new Promise((ok, no) => {
      this.jobs.set(id, { ok, no });
      this.w.postMessage({ id, name, args: JSON.stringify(args), files }, files.filter((f) => f instanceof ArrayBuffer));
    });
  }
}

export async function startEngine(onStatus) {
  if (['localhost', '127.0.0.1'].includes(location.hostname)) {
    try {
      const r = await fetch('/api/ping');
      if (r.ok && (await r.text()) === 'neurobridge') return { engine: new Native(), native: true };
    } catch { /* a plain file server: use the browser engine */ }
  }
  const engine = new Browser(onStatus);
  await engine.ready;
  return { engine, native: false };
}
