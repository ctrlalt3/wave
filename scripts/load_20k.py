#!/usr/bin/env python3
"""Manual load test (task 4.2): synthetic library of N tracks (default 20 000) on a throwaway base dir.

    python3 scripts/load_20k.py [--tracks 20000] [--workers 2] [--keep]

Measures: first index+hash, paginated GET /api/sync/changes from since=0, incremental changes after a few
edits, server tree RSS/CPU (via ps), and request latency while the server is hashing (no blocking).
Needs gunicorn and requests. Never touches real data. Exit 1 on errors, 5xx, or slow probes.
"""
import argparse
import os
import socket
import sqlite3
import subprocess
import sys
import tempfile
import threading
import time
from pathlib import Path

import requests

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from auth import AuthStore  # noqa: E402

SETTLE = 2.2


def tree_stats(pid):
    """(rss_mb, cpu_seconds) summed over the process and its children."""
    out = subprocess.run(["ps", "-A", "-o", "pid=,ppid=,rss=,time="], capture_output=True, text=True).stdout
    rows = {}
    for line in out.splitlines():
        p = line.split()
        if len(p) == 4:
            rows[int(p[0])] = (int(p[1]), int(p[2]), p[3])
    keep, grew = {pid}, True
    while grew:
        grew = False
        for q, (pp, _, _) in rows.items():
            if pp in keep and q not in keep:
                keep.add(q)
                grew = True
    rss = sum(rows[q][1] for q in keep if q in rows) / 1024
    cpu = 0.0
    for q in keep:
        if q in rows:
            t = rows[q][2]
            mins, secs = t.split(":")
            cpu += int(mins) * 60 + float(secs)
    return rss, cpu


class Sampler(threading.Thread):
    def __init__(self, pid):
        super().__init__(daemon=True)
        self.pid, self.peak, self.stop_ev, self.cpu = pid, 0.0, threading.Event(), 0.0

    def run(self):
        while not self.stop_ev.is_set():
            try:
                rss, self.cpu = tree_stats(self.pid)
                self.peak = max(self.peak, rss)
            except Exception:
                pass
            self.stop_ev.wait(0.5)


def make_library(lib, n):
    for i in range(n):
        d = lib / f"Artist{i % 200:03d}" / f"Album{(i // 200) % 10}"
        if i < 200 * 10:
            d.mkdir(parents=True, exist_ok=True)
        elif not d.exists():
            d.mkdir(parents=True, exist_ok=True)
        (d / f"track{i:05d}.mp3").write_bytes(os.urandom(1500) + f"unique-{i}".encode())


def count_state(dbp):
    db = sqlite3.connect(dbp, timeout=30)
    try:
        total = db.execute("SELECT COUNT(*) FROM track_paths").fetchone()[0]
        pending = db.execute("SELECT COUNT(*) FROM track_paths WHERE track_id IS NULL").fetchone()[0]
        return total, pending
    finally:
        db.close()


def paginate(s, url, since=0, limit=1000):
    pages, items, lat, cur = 0, [], [], since
    while True:
        t = time.perf_counter()
        r = s.get(url + "/api/sync/changes", params={"since": cur, "limit": limit}, timeout=60)
        lat.append(time.perf_counter() - t)
        r.raise_for_status()
        b = r.json()
        pages += 1
        items += b["changes"]
        cur = b["next"]
        if not b["has_more"]:
            return pages, items, cur, lat


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--tracks", type=int, default=20000)
    ap.add_argument("--workers", type=int, default=2)
    ap.add_argument("--timeout", type=float, default=600, help="max seconds to wait for indexing")
    args = ap.parse_args()
    n = args.tracks
    errors, rep = [], {}

    tmp = tempfile.TemporaryDirectory()
    base = Path(tmp.name)
    lib = base / "downloads"
    t = time.perf_counter()
    make_library(lib, n)
    print(f"created {n} files in {time.perf_counter() - t:.1f}s")
    time.sleep(SETTLE)
    store = AuthStore(base / "wave_auth.db")
    with socket.socket() as sk:
        sk.bind(("127.0.0.1", 0))
        port = sk.getsockname()[1]
    log_path = base / "gunicorn.log"
    env = {**os.environ, "WAVE_BASE_DIR": str(base), "WAVE_SYNC_BACKGROUND": "1", "WAVE_SYNC_INTERVAL": "1"}
    t0 = time.perf_counter()
    proc = subprocess.Popen([sys.executable, "-m", "gunicorn", "-w", str(args.workers), "-b", f"127.0.0.1:{port}",
                             "--timeout", "120", "--log-level", "info", "app:app"],
                            cwd=ROOT, env=env, stdout=open(log_path, "w"), stderr=subprocess.STDOUT)
    url = f"http://127.0.0.1:{port}"
    sampler = Sampler(proc.pid)
    try:
        for _ in range(150):
            try:
                if requests.get(url + "/api/health", timeout=1).ok:
                    break
            except requests.RequestException:
                time.sleep(0.2)
        else:
            raise SystemExit("server did not start; see " + str(log_path))
        rep["startup_s"] = time.perf_counter() - t0
        rss0, cpu0 = tree_stats(proc.pid)
        rep["rss_idle_mb"] = rss0
        sampler.peak, sampler.cpu = rss0, cpu0
        sampler.start()
        code = store.new_code()
        r = requests.post(url + "/api/auth/enroll", json={"code": code, "name": "load20k"})
        s = requests.Session()
        s.headers["Authorization"] = "Bearer " + r.json()["token"]

        # 1. first index + hash, probing the API while the worker hashes
        dbp = base / "library.db"
        probes, tstart = [], time.perf_counter()
        deadline = tstart + args.timeout
        while time.perf_counter() < deadline:
            for kind, fn in (("health", lambda: s.get(url + "/api/health", timeout=30)),
                             ("changes", lambda: s.get(url + "/api/sync/changes", params={"since": 0, "limit": 100}, timeout=30))):
                t = time.perf_counter()
                r = fn()
                probes.append((kind, time.perf_counter() - t))
                if r.status_code >= 500:
                    errors.append(f"{kind} probe {r.status_code}")
            total, pending = count_state(dbp)
            if total == n and pending == 0:
                break
            time.sleep(0.2)
        else:
            errors.append(f"indexing did not finish in {args.timeout}s (total={count_state(dbp)})")
        rep["index_s"] = time.perf_counter() - tstart
        rep["cpu_index_s"] = sampler.cpu - cpu0
        rep["rss_peak_index_mb"] = sampler.peak
        for kind in ("health", "changes"):
            v = sorted(x for k, x in probes if k == kind)
            if v:
                rep[f"probe_{kind}"] = (len(v), v[len(v) // 2], v[int(len(v) * .95)], v[-1])
                if v[-1] > 5:
                    errors.append(f"{kind} probe blocked {v[-1]:.1f}s while hashing")

        # 2. first sync: since=0 paginated
        c0 = sampler.cpu
        t = time.perf_counter()
        pages, items, cur, lat = paginate(s, url)
        rep["first_sync_s"] = time.perf_counter() - t
        rep["first_sync_pages"] = pages
        rep["first_sync_page_max_ms"] = max(lat) * 1000
        rep["first_sync_items"] = len(items)
        uniq = {c["id"] for c in items if c["op"] == "upsert"}
        if len(uniq) != n:
            errors.append(f"first sync has {len(uniq)} unique tracks, expected {n}")
        seqs = [c["seq"] for c in items]
        if seqs != sorted(set(seqs)):
            errors.append("first sync seq repeated or unordered")

        # 3. incremental: 5 new, 2 deleted, 1 modified
        d = lib / "Incremental"
        d.mkdir()
        for i in range(5):
            (d / f"new{i}.mp3").write_bytes(os.urandom(1500) + f"inc-{i}".encode())
        for i in (1, 2):
            (lib / f"Artist{i:03d}" / "Album0" / f"track{i:05d}.mp3").unlink()
        mod = lib / "Artist003" / "Album0" / "track00003.mp3"
        mod.write_bytes(os.urandom(1500) + b"modified")
        time.sleep(SETTLE)
        t = time.perf_counter()
        got = []
        while time.perf_counter() - t < 60:
            _, got, nxt, lat = paginate(s, url, since=cur)
            if len([c for c in got if c["op"] == "upsert"]) >= 6 and len([c for c in got if c["op"] == "delete"]) >= 2:
                break
            time.sleep(0.3)
        rep["incr_visible_s"] = time.perf_counter() - t
        t = time.perf_counter()
        _, got2, _, lat2 = paginate(s, url, since=cur)
        rep["incr_request_ms"] = (time.perf_counter() - t) * 1000
        rep["incr_items"] = len(got2)
        if len([c for c in got if c["op"] == "delete"]) < 2:
            errors.append(f"incremental missing deletes: {len(got)} changes")
        rep["rss_final_mb"] = tree_stats(proc.pid)[0]
        rep["rss_peak_mb"] = sampler.peak
    finally:
        sampler.stop_ev.set()
        proc.terminate()
        try:
            proc.wait(timeout=30)
        except subprocess.TimeoutExpired:
            proc.kill()
    text = log_path.read_text()
    locked, tb = text.count("database is locked"), text.count("Traceback")
    print(f"tracks={n} workers={args.workers} errors={len(errors)} 'database is locked'={locked} tracebacks={tb}")
    for k, v in rep.items():
        if isinstance(v, tuple):
            print(f"  {k:24s} n={v[0]} p50={v[1] * 1000:.1f}ms p95={v[2] * 1000:.1f}ms max={v[3] * 1000:.1f}ms")
        else:
            print(f"  {k:24s} {v:.2f}" if isinstance(v, float) else f"  {k:24s} {v}")
    for e in errors[:15]:
        print("  ERROR", e)
    tmp.cleanup()
    return 1 if (errors or locked or tb) else 0


if __name__ == "__main__":
    sys.exit(main())
