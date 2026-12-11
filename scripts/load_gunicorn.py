#!/usr/bin/env python3
"""Manual load test (task 1.14): gunicorn with 4 workers and mixed traffic on a throwaway data directory.

    python3 scripts/load_gunicorn.py [--workers 4] [--seconds 30] [--clients 4]

Needs gunicorn and requests in the interpreter that runs it. Never touches the real data: it builds its own
temp base dir. Fails (exit 1) on any 5xx / unexpected status, a `database is locked` line in the server log,
a repeated or non-increasing change cursor, or a like lost between workers.
"""
import argparse
import hashlib
import json
import os
import socket
import subprocess
import sys
import tempfile
import threading
import time
import uuid
from pathlib import Path

import requests

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from auth import AuthStore  # noqa: E402

lat, errors, lock = {}, [], threading.Lock()


def record(kind, started, ok, detail=""):
    with lock:
        lat.setdefault(kind, []).append(time.perf_counter() - started)
        if not ok:
            errors.append(f"{kind}: {detail}")


def timed(kind, fn, expect=(200, 201)):
    # Sync workers close every connection; pace requests so macOS does not run out of ephemeral ports.
    time.sleep(0.08)
    t = time.perf_counter()
    r = fn()
    record(kind, t, r.status_code in expect, f"{r.status_code} {r.text[:120]}")
    return r


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--workers", type=int, default=4)
    ap.add_argument("--seconds", type=float, default=30)
    ap.add_argument("--clients", type=int, default=4, help="threads per traffic kind")
    args = ap.parse_args()

    tmp = tempfile.TemporaryDirectory()
    base = Path(tmp.name)
    lib = base / "downloads"
    names = [f"Load/song{i}.mp3" for i in range(args.clients)]
    for n in names:
        (lib / n).parent.mkdir(parents=True, exist_ok=True)
        (lib / n).write_bytes(os.urandom(2048))
    time.sleep(2.2)  # let files settle for the scanner
    store = AuthStore(base / "wave_auth.db")
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        port = s.getsockname()[1]
    log_path = base / "gunicorn.log"
    env = {**os.environ, "WAVE_BASE_DIR": str(base), "WAVE_SYNC_BACKGROUND": "1", "WAVE_SYNC_INTERVAL": "2"}
    proc = subprocess.Popen([sys.executable, "-m", "gunicorn", "-w", str(args.workers), "-b", f"127.0.0.1:{port}",
                             "--timeout", "60", "--log-level", "info", "app:app"],
                            cwd=ROOT, env=env, stdout=open(log_path, "w"), stderr=subprocess.STDOUT)
    url = f"http://127.0.0.1:{port}"
    try:
        for _ in range(100):
            try:
                if requests.get(url + "/api/health", timeout=1).ok:
                    break
            except requests.RequestException:
                time.sleep(0.2)
        else:
            raise SystemExit("server did not start; see " + str(log_path))
        time.sleep(4)  # first scan + hash cycle
        stop = time.time() + args.seconds
        cursors, owned_final = {}, {}

        def session():
            code = store.new_code()
            r = requests.post(url + "/api/auth/enroll", json={"code": code, "name": "load"})
            s = requests.Session()
            s.headers["Authorization"] = "Bearer " + r.json()["token"]
            return s

        def liker(i):
            s = session()
            state = False
            while time.time() < stop:
                state = not state
                timed("like", lambda: s.post(url + "/api/like", json={"track": names[i], "liked": state}))
                timed("likes", lambda: s.get(url + "/api/likes"))
            timed("like", lambda: s.post(url + "/api/like", json={"track": names[i], "liked": True}))
            owned_final[i] = True

        def pusher(i):
            s = session()
            n = 0
            while time.time() < stop:
                ops = [{"op_id": uuid.uuid4().hex, "type": "like.set" if k % 2 else "hidden.set",
                        "entity_id": f"p{i}-{k}", "payload": {"liked": True} if k % 2 else {"hidden": True}}
                       for k in range(n, n + 5)]
                n += 5
                r = timed("push", lambda: s.post(url + "/api/sync/push", json={"device_id": f"p{i}", "ops": ops}))
                if r.ok and len(r.json()["results"]) != len(ops):
                    errors.append("push: missing results")

        def uploader(i):
            s = session()
            n = 0
            while time.time() < stop:
                data = os.urandom(300_000) + str(uuid.uuid4()).encode()
                sha = hashlib.sha256(data).hexdigest()
                path = f"Up{i}/f{n}.mp3"
                n += 1
                r = timed("upload.create", lambda: s.post(url + "/api/uploads", json={"sha256": sha, "size": len(data), "path": path}))
                if not r.ok:
                    continue
                uid, off = r.json()["upload_id"], 0
                while off < len(data):
                    chunk = data[off:off + 100_000]
                    timed("upload.patch", lambda: s.patch(f"{url}/api/uploads/{uid}", data=chunk, headers={"Upload-Offset": str(off)}))
                    off += len(chunk)
                timed("upload.commit", lambda: s.post(f"{url}/api/uploads/{uid}/commit"))

        def lister(i):
            # legacy playlists (JSON + index mirror) and cloud upload/history/relocate across workers
            s = session()
            pid, n = None, 0
            r = timed("playlist.create", lambda: s.post(url + "/api/playlists/u", json={"name": f"load{i}", "tracks": [names[i]]}))
            pid = r.json().get("id") if r.ok else None
            while pid and time.time() < stop:
                n += 1
                timed("playlist.add", lambda: s.post(f"{url}/api/playlists/u/{pid}/add", json={"tracks": [names[i], f"Nope/x{n}.mp3"]}))
                timed("playlist.get", lambda: s.get(f"{url}/api/playlists/u/{pid}"))
                timed("playlist.remove", lambda: s.post(f"{url}/api/playlists/u/{pid}/remove", json={"tracks": [f"Nope/x{n}.mp3"]}))
                timed("playlist.list", lambda: s.get(url + "/api/playlists/u"))
                sid = timed("cloud.begin", lambda: s.post(url + "/api/cloud/upload")).json().get("id")
                timed("cloud.put", lambda: s.put(f"{url}/api/cloud/upload/{sid}", params={"path": f"Cl{i}/f{n}.mp3"}, data=os.urandom(5000)))
                timed("cloud.commit", lambda: s.post(f"{url}/api/cloud/upload/{sid}/commit"))
                timed("cloud.history", lambda: s.get(url + "/api/cloud/history"))
                timed("cloud.manifest", lambda: s.get(url + "/api/cloud/manifest"))
            if pid:
                timed("playlist.delete", lambda: s.delete(f"{url}/api/playlists/u/{pid}"))

        def poller(i):
            s = session()
            cur, seen, bad = 0, set(), []
            while time.time() < stop:
                r = timed("changes", lambda: s.get(url + "/api/sync/changes", params={"since": cur, "limit": 200}))
                if not r.ok:
                    continue
                body = r.json()
                seqs = [c["seq"] for c in body["changes"]]
                if seqs != sorted(set(seqs)) or any(q <= cur for q in seqs) or any(q in seen for q in seqs):
                    bad.append((cur, seqs[:5]))
                seen.update(seqs)
                if body["next"] < cur:
                    bad.append(("backwards", cur, body["next"]))
                cur = body["next"]
                if not body["has_more"]:
                    time.sleep(0.05)
            cursors[i] = (len(seen), bad)

        threads = []
        for kind in (liker, pusher, uploader, lister, poller):
            for i in range(args.clients):
                threads.append(threading.Thread(target=kind, args=(i,)))
        [t.start() for t in threads]
        [t.join() for t in threads]

        # Final checks: log is a unique increasing sequence; every owned like survived 4 workers.
        s = session()
        cur, allseq = 0, []
        while True:
            body = s.get(url + "/api/sync/changes", params={"since": cur, "limit": 1000}).json()
            allseq += [c["seq"] for c in body["changes"]]
            cur = body["next"]
            if not body["has_more"]:
                break
        if allseq != sorted(set(allseq)):
            errors.append("final log has repeated or unordered seq")
        for i, (n, bad) in cursors.items():
            if bad:
                errors.append(f"poller {i}: repeated/backwards cursor {bad[:3]}")
        likes = s.get(url + "/api/likes").json()
        missing = [n for n in names if n not in likes]
        if missing:
            errors.append(f"likes lost: {missing}")
    finally:
        proc.terminate()
        proc.wait(timeout=20)
    text = log_path.read_text()
    locked = text.count("database is locked")
    tracebacks = text.count("Traceback")
    total = sum(len(v) for v in lat.values())
    print(f"workers={args.workers} seconds={args.seconds} requests={total} errors={len(errors)} "
          f"'database is locked'={locked} tracebacks={tracebacks} log_changes={len(allseq)}")
    for kind, v in sorted(lat.items()):
        v.sort()
        print(f"  {kind:14s} n={len(v):6d} p50={v[len(v) // 2] * 1000:7.1f}ms p95={v[int(len(v) * .95)] * 1000:7.1f}ms max={v[-1] * 1000:7.1f}ms")
    for e in errors[:15]:
        print("  ERROR", e)
    if locked or tracebacks:
        print("--- server log excerpt ---")
        print("\n".join(l for l in text.splitlines() if "locked" in l or "Error" in l)[:2000])
    tmp.cleanup()
    return 1 if (errors or locked or tracebacks) else 0


if __name__ == "__main__":
    sys.exit(main())
