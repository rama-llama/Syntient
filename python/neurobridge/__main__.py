"""Run the workbench on this computer:  python3 -m neurobridge

Same page as the website, but the analysis runs in your own Python, which is
faster and can handle larger files. Listens on this computer only.
"""
import argparse
import json
import re
import struct
import traceback
import webbrowser
from collections import OrderedDict
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Lock
from . import Session
from .wire import pack

ROOT = Path(__file__).resolve().parents[2]
CALLS = {"load_sample", "open", "analyze", "part", "eeg_window", "window_fc", "table",
         "neuron_response", "population_path", "model_drive",
         "neuron_sure", "population_sure", "network_sure", "eeg_sure", "erp_sure", "erp_power", "glm_shape", "compare", "cleanup", "cleanup_effect", "lfp_window", "spikes_and_waves", "load_lab", "series", "learn_table", "learn_score", "learn_luck", "learn_matter", "learn_more", "learn_through", "learn_groups", "send_files"}
START = {"load_sample", "open", "load_lab"}
MOST = 6                                  # recordings open at once, one for each tab


class Tabs:
    """One session for each browser tab. They must never share: a tab would get answers about another tab's recording."""
    def __init__(self):
        self.open, self.lock = OrderedDict(), Lock()

    def get(self, tab, name):
        with self.lock:
            if tab not in self.open:
                if name not in START:
                    raise ValueError("This tab's recording isn't open any more. Open it again under Data.")
                self.open[tab] = (Session(), Lock())
            self.open.move_to_end(tab)
            while len(self.open) > MOST:                  # the one used longest ago makes room
                self.open.popitem(last=False)
            return self.open[tab]

    def close(self, tab):
        with self.lock:
            self.open.pop(tab, None)


tabs = Tabs()


def call(tab, name, args, blobs):
    if name not in CALLS:
        raise ValueError("Unknown request.")
    if name == "open":
        args["files"] = list(zip(args.pop("names"), blobs))
    session, lock = tabs.get(tab, name)
    with lock:
        return pack(getattr(session, name)(**args))


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *a, **k):
        super().__init__(*a, directory=str(ROOT), **k)

    def log_message(self, *a):
        pass

    def _local(self):
        ok = {f"127.0.0.1:{self.server.server_port}", f"localhost:{self.server.server_port}"}
        origin = self.headers.get("Origin")
        return self.headers.get("Host") in ok and (not origin or origin.split("//")[-1] in ok)

    def do_GET(self):
        if not self._local():
            return self.send_error(403)
        if self.path == "/api/ping":
            return self._send(200, b"neurobridge")
        super().do_GET()

    def do_POST(self):
        if not self._local() or not self.path.startswith("/api/") or self.headers.get("X-NeuroBridge") != "1":
            return self.send_error(403)
        tab = self.headers.get("X-NeuroBridge-Tab") or ""
        if not re.fullmatch(r"[0-9a-f-]{8,64}", tab):
            return self.send_error(400)
        body = self.rfile.read(int(self.headers["Content-Length"]))
        if self.path == "/api/close":
            tabs.close(tab)
            return self._send(200, b"")
        n = struct.unpack("<I", body[:4])[0]
        head = json.loads(body[4:4 + n])
        pos, blobs = 4 + n, []
        for size in head.get("sizes", []):
            blobs.append(body[pos:pos + size])
            pos += size
        try:
            self._send(200, call(tab, self.path[5:], head["args"], blobs))
        except ValueError as e:
            self._send(400, str(e).encode())
        except Exception as e:
            traceback.print_exc()
            self._send(500, f"The analysis stopped: {e}".encode())

    def _send(self, code, body):
        self.send_response(code)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)


class Server(ThreadingHTTPServer):
    # The page asks for dozens of files at once. The usual line of 5 turns some away when the computer is busy, and then it never starts
    request_queue_size = 256
    daemon_threads = True


def main():
    ap = argparse.ArgumentParser(prog="neurobridge")
    ap.add_argument("--port", type=int, default=8787)
    ap.add_argument("--no-browser", action="store_true")
    a = ap.parse_args()
    server = Server(("127.0.0.1", a.port), Handler)
    url = f"http://localhost:{a.port}/workbench/"
    print("NeuroBridge workbench:", url, "(Ctrl+C to stop)")
    if not a.no_browser:
        webbrowser.open(url)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
