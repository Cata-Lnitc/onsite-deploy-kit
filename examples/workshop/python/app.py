"""A private loopback simulation. No network shares, external APIs or printer drivers."""
import contextlib
import hmac
import json
import os
from pathlib import Path
import sqlite3
import subprocess
import time
from http.client import HTTPConnection

from flask import Flask, abort, request, send_from_directory
from waitress import create_server, wasyncore

if os.environ["ODK_ISOLATED"] != "1" or os.environ["ODK_PHYSICAL_PRINT"] != "0":
    raise RuntimeError("Workshop requires simulation")
app = Flask(__name__, static_folder=None)
data = Path(os.environ["ODK_DATA"])
labels, events = data / "labels.sqlite3", data / "audit" / "diagnostics.db"
events.parent.mkdir(exist_ok=True)
preview = data / "sample.svg"
stopping = None


def read_count(path):
    with contextlib.closing(sqlite3.connect(path, timeout=3)) as db:
        return db.execute("SELECT count(*) FROM samples").fetchone()[0]


def prepare():
    for path in (labels, events):
        with contextlib.closing(sqlite3.connect(path)) as db:
            db.execute("PRAGMA journal_mode=WAL")
            db.execute("CREATE TABLE IF NOT EXISTS samples(id INTEGER PRIMARY KEY, text_value TEXT NOT NULL)")
            db.execute("INSERT OR IGNORE INTO samples VALUES (1,'Lab-01')")
            db.commit()
    if not preview.exists():
        # The child sees the signed executables and scratch directory only.
        env = {k: v for k, v in os.environ.items() if k in {
            "SYSTEMROOT", "WINDIR", "TEMP", "TMP", "PATH", "USERPROFILE", "HOME", "APPDATA", "LOCALAPPDATA",
            "POWERSHELL_TELEMETRY_OPTOUT", "POWERSHELL_UPDATECHECK", "DOTNET_CLI_TELEMETRY_OPTOUT"}}
        code = "LAB-01"
        if "ODK_PWSH" in os.environ:
            result = subprocess.run([os.environ["ODK_PWSH"], "-NonInteractive", "-NoProfile", "-NoLogo",
                                     "-Command", "'lab-01'.ToUpperInvariant()"], timeout=20,
                                    env=env, check=True, capture_output=True)
            if result.stdout.strip() != code.encode():
                raise RuntimeError("Renderer unavailable")
        svg = subprocess.run([os.environ["ODK_NODE"], "--no-addons", "render.mjs", code], env=env,
                             timeout=10, check=True, capture_output=True).stdout
        with preview.open("xb") as handle:
            handle.write(svg)


def authorize():
    if request.remote_addr != "127.0.0.1" or not hmac.compare_digest(
            request.headers.get("X-ODK-Ops-Token", ""), os.environ["ODK_OPS_TOKEN"]):
        abort(403)


@app.get("/")
def landing():
    return send_from_directory(Path.cwd(), "index.html")


@app.get("/sample.svg")
def sample():
    return send_from_directory(data, "sample.svg", mimetype="image/svg+xml")


@app.get("/health")
def health():
    return {"ok": stopping is None, "labels": read_count(labels), "audit": read_count(events),
            "version": os.environ["ODK_APP_VERSION"], "physicalPrint": False}


@app.get("/api/v1/ops/live")
@app.get("/api/v1/ops/ready")
def probe():
    authorize()
    if request.path.endswith("ready") and (not preview.is_file() or not health()["ok"]):
        abort(503)
    return {"status": "UP" if stopping is None else "STOPPING", "instance": os.environ["ODK_OPS_INSTANCE"]}


@app.post("/api/v1/ops/stop")
def stop():
    global stopping
    authorize()
    stopping = time.monotonic()
    return "", 202


@app.post("/sample")
def append():
    if request.headers.get("X-Workshop-Action") != "add" or stopping is not None:
        abort(403)
    with contextlib.closing(sqlite3.connect(labels)) as db:
        db.execute("INSERT INTO samples(text_value) VALUES ('Demo')")
        db.commit()
    return health()


@app.post("/proof")
def proof():
    if request.headers.get("X-Workshop-Action") != "proof" or stopping is not None or "ODK_PRINT_PORT" not in os.environ:
        abort(403)
    task = {"id": "sample-" + str(read_count(labels)), "device": "proof-01", "text": "LAB-01",
            "widthMm": 70, "heightMm": 40}
    broker = HTTPConnection("127.0.0.1", int(os.environ["ODK_PRINT_PORT"]), timeout=4)
    try:
        broker.request("POST", "/jobs", json.dumps(task), {
            "Content-Type": "application/json", "Authorization": "Bearer " + os.environ["ODK_PRINT_TOKEN"]})
        reply = broker.getresponse()
        return json.loads(reply.read(4096)), reply.status
    finally:
        broker.close()


if __name__ == "__main__":
    prepare()
    channels = {}
    server = create_server(app, host="127.0.0.1", port=int(os.environ["ODK_PORT"]), threads=2, map=channels)
    while stopping is None or time.monotonic() - stopping < 0.5:
        wasyncore.loop(timeout=0.1, count=1, map=channels)
    server.close()
    server.task_dispatcher.shutdown(cancel_pending=False, timeout=10)
    if server.task_dispatcher.threads:
        raise RuntimeError("Waitress workers still active")
    wasyncore.close_all(channels)
    for path in (labels, events):
        with contextlib.closing(sqlite3.connect(path)) as db:
            if db.execute("PRAGMA wal_checkpoint(TRUNCATE)").fetchone()[0]:
                raise RuntimeError("Unable to checkpoint")
