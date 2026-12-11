"""Server library index (SQLite WAL), content hashing, external-change scanner and /api/sync/changes.

Track identity is the SHA-256 of the file; paths are NFC aliases. Every mutation appends a row to
`changes` in the same transaction, so `seq` is a monotonic cursor shared by all gunicorn workers.
"""
import fcntl
import hashlib
import json
import logging
import os
import sqlite3
import threading
import time
import unicodedata
from pathlib import Path

from flask import jsonify, request

log = logging.getLogger("wave.library")

AUDIO_EXTS = {".mp3", ".m4a", ".aac", ".flac", ".wav", ".ogg", ".opus", ".aiff", ".aif", ".webm"}
TOMBSTONE_DAYS = 90
SKIP_DIRS = {".wave-trash"}
SCHEMA = """
CREATE TABLE IF NOT EXISTS tracks (
    id TEXT PRIMARY KEY,            -- sha256 hex
    size INTEGER NOT NULL,
    mtime_ns INTEGER NOT NULL,
    duration REAL,
    deleted_at REAL
);
CREATE TABLE IF NOT EXISTS track_paths (
    path_nfc TEXT PRIMARY KEY,
    track_id TEXT REFERENCES tracks(id),   -- NULL while the file is waiting to be hashed
    is_primary INTEGER NOT NULL DEFAULT 0,
    size INTEGER NOT NULL,
    mtime_ns INTEGER NOT NULL,
    inode INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_track_paths_track ON track_paths(track_id);
CREATE TABLE IF NOT EXISTS changes (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    entity TEXT NOT NULL,
    entity_id TEXT NOT NULL,
    op TEXT NOT NULL,
    ver INTEGER NOT NULL DEFAULT 1,
    ts REAL NOT NULL,
    device_id TEXT NOT NULL,
    data TEXT
);
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
"""


def nfc(path):
    return unicodedata.normalize("NFC", path)


def connect(path):
    """One connection per request/job: WAL, busy_timeout, manual transactions."""
    db = sqlite3.connect(str(path), timeout=30, isolation_level=None)
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA busy_timeout=30000")
    for attempt in range(20):
        try:
            db.execute("PRAGMA journal_mode=WAL")
            break
        except sqlite3.OperationalError:
            time.sleep(0.05 * (attempt + 1))
    db.execute("PRAGMA synchronous=NORMAL")
    return db


def init_db(path):
    db = connect(path)
    try:
        db.executescript(SCHEMA)
        if "data" not in [r["name"] for r in db.execute("PRAGMA table_info(changes)")]:
            db.execute("ALTER TABLE changes ADD COLUMN data TEXT")
        import library_ops
        db.executescript(library_ops.SCHEMA)
        import library_files
        db.executescript(library_files.SCHEMA)
        import session_api
        db.executescript(session_api.SCHEMA)
    finally:
        db.close()


class Tx:
    """BEGIN IMMEDIATE ... COMMIT; writers serialize in SQLite, readers are never blocked (WAL)."""

    def __init__(self, db):
        self.db = db

    def __enter__(self):
        self.db.execute("BEGIN IMMEDIATE")
        return self.db

    def __exit__(self, exc_type, *_):
        self.db.execute("ROLLBACK" if exc_type else "COMMIT")


def add_change(db, entity, entity_id, op, device_id="server", ts=None, ver=1, data=None):
    """Append to the log (call inside a Tx). Returns the new seq."""
    cur = db.execute(
        "INSERT INTO changes(entity, entity_id, op, ver, ts, device_id, data) VALUES (?,?,?,?,?,?,?)",
        (entity, entity_id, op, ver, time.time() if ts is None else ts, device_id,
         None if data is None else json.dumps(data, separators=(",", ":"))),
    )
    return cur.lastrowid


def hash_file(path, chunk=1024 * 1024):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        while True:
            block = f.read(chunk)
            if not block:
                return h.hexdigest()
            h.update(block)


# ── scanner ──────────────────────────────────────────────

def _walk(root):
    for dirpath, dirnames, filenames in os.walk(root, followlinks=False):
        dirnames[:] = [d for d in dirnames if not d.startswith(".") and d not in SKIP_DIRS]
        for name in filenames:
            if name.startswith(".") or os.path.splitext(name)[1].lower() not in AUDIO_EXTS:
                continue
            full = os.path.join(dirpath, name)
            if os.path.islink(full):
                continue
            yield full


def scan_library(db, root, settle=2.0):
    """Reconcile the disk with `track_paths`: queue new/changed files for hashing, drop missing ones.

    Cheap: stat only, never reads file contents. Files modified less than `settle` seconds ago are
    skipped (still being written). Returns (queued, removed).
    """
    root = Path(root)
    now = time.time()
    seen = {}
    for full in _walk(root):
        try:
            st = os.stat(full)
        except OSError:
            continue
        if now - st.st_mtime < settle:
            continue
        seen[nfc(Path(full).relative_to(root).as_posix())] = (st.st_size, st.st_mtime_ns, st.st_ino)
    known = {r["path_nfc"]: r for r in db.execute("SELECT * FROM track_paths")}
    queued = removed = 0
    with Tx(db):
        for path, (size, mtime_ns, ino) in seen.items():
            row = known.get(path)
            if row is None:
                db.execute("INSERT INTO track_paths(path_nfc, size, mtime_ns, inode) VALUES (?,?,?,?)",
                           (path, size, mtime_ns, ino))
                queued += 1
            elif (row["size"], row["mtime_ns"], row["inode"]) != (size, mtime_ns, ino):
                # Changed in place: detach from the old identity and rehash.
                _detach(db, row)
                db.execute("UPDATE track_paths SET track_id=NULL, is_primary=0, size=?, mtime_ns=?, inode=? "
                           "WHERE path_nfc=?", (size, mtime_ns, ino, path))
                queued += 1
        for path, row in known.items():
            if path not in seen and _file_gone(root, path):
                _detach(db, row)
                db.execute("DELETE FROM track_paths WHERE path_nfc=?", (path,))
                removed += 1
    return queued, removed


def _file_gone(root, path):
    # A file skipped by `settle` is still on disk: only drop paths that really vanished.
    return not (root / path).exists() and not (root / unicodedata.normalize("NFD", path)).exists()


def _detach(db, row):
    """Release a path from its track; tombstone the track when it was the last alias."""
    tid = row["track_id"]
    if not tid:
        return
    db.execute("UPDATE track_paths SET track_id=NULL, is_primary=0 WHERE path_nfc=?", (row["path_nfc"],))
    rest = db.execute("SELECT path_nfc, is_primary FROM track_paths WHERE track_id=? ORDER BY path_nfc",
                      (tid,)).fetchall()
    if not rest:
        db.execute("UPDATE tracks SET deleted_at=? WHERE id=?", (time.time(), tid))
        add_change(db, "track", tid, "delete")
        return
    if not any(r["is_primary"] for r in rest):
        db.execute("UPDATE track_paths SET is_primary=1 WHERE path_nfc=?", (rest[0]["path_nfc"],))
    add_change(db, "track", tid, "upsert")


def hash_pending(db, root, limit=None):
    """Hash queued files outside any transaction, then commit identity + change. Returns count."""
    root = Path(root)
    pending = db.execute("SELECT * FROM track_paths WHERE track_id IS NULL ORDER BY mtime_ns").fetchall()
    done = 0
    for row in pending[:limit]:
        path = row["path_nfc"]
        full = root / path
        if not full.exists():
            full = root / unicodedata.normalize("NFD", path)
        try:
            st = os.stat(full)
            digest = hash_file(full)  # slow part: no DB lock held
            st2 = os.stat(full)
        except OSError:
            continue
        if (st.st_size, st.st_mtime_ns) != (st2.st_size, st2.st_mtime_ns):
            continue  # modified while hashing; the next scan requeues it
        with Tx(db):
            cur = db.execute("SELECT * FROM track_paths WHERE path_nfc=?", (path,)).fetchone()
            if cur is None or cur["track_id"] is not None or (cur["size"], cur["mtime_ns"]) != (st2.st_size, st2.st_mtime_ns):
                continue
            track = db.execute("SELECT * FROM tracks WHERE id=?", (digest,)).fetchone()
            if track is None:
                db.execute("INSERT INTO tracks(id, size, mtime_ns) VALUES (?,?,?)",
                           (digest, st2.st_size, st2.st_mtime_ns))
            elif track["deleted_at"] is not None:
                db.execute("UPDATE tracks SET deleted_at=NULL WHERE id=?", (digest,))
            has_primary = db.execute("SELECT 1 FROM track_paths WHERE track_id=? AND is_primary=1",
                                     (digest,)).fetchone()
            db.execute("UPDATE track_paths SET track_id=?, is_primary=? WHERE path_nfc=?",
                       (digest, 0 if has_primary else 1, path))
            add_change(db, "track", digest, "upsert")
        done += 1
    return done


def run_cycle(db_path, root, settle=2.0):
    db = connect(db_path)
    try:
        scan_library(db, root, settle)
        return hash_pending(db, root)
    finally:
        db.close()


def purge_tombstones(db, max_age_days=TOMBSTONE_DAYS, now=None):
    """Drop delete-changes older than the retention; cursors older than that must resync (410)."""
    cutoff = (time.time() if now is None else now) - max_age_days * 86400
    with Tx(db):
        row = db.execute("SELECT MAX(seq) AS m FROM changes WHERE op='delete' AND ts<?", (cutoff,)).fetchone()
        if row["m"] is None:
            return 0
        n = db.execute("DELETE FROM changes WHERE seq<=? AND ts<?", (row["m"], cutoff)).rowcount
        db.execute("INSERT INTO meta(key,value) VALUES('purged_seq',?) "
                   "ON CONFLICT(key) DO UPDATE SET value=MAX(CAST(value AS INTEGER), CAST(excluded.value AS INTEGER))",
                   (str(row["m"]),))
        db.execute("DELETE FROM tracks WHERE deleted_at IS NOT NULL AND deleted_at<?", (cutoff,))
        return n


# ── background worker (one per host, elected by flock) ──

class BackgroundWorker:
    def __init__(self, db_path, root, lock_path, interval=60.0, settle=2.0):
        self.db_path, self.root, self.lock_path = db_path, root, lock_path
        self.interval, self.settle = interval, settle
        self._stop = threading.Event()
        self._lock_file = None
        self.thread = None

    def try_acquire(self):
        if self._lock_file:
            return True
        f = open(self.lock_path, "a+")
        try:
            fcntl.flock(f, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError:
            f.close()
            return False
        self._lock_file = f
        return True

    def _loop(self):
        while not self._stop.is_set():
            try:
                if self.try_acquire():  # losers keep retrying in case the leader dies
                    run_cycle(self.db_path, self.root, self.settle)
                    db = connect(self.db_path)
                    try:
                        purge_tombstones(db)
                        import library_files
                        import library_ops
                        import session_api
                        session_api.reconcile(db, self.root)  # before the purge: keeps a copy of scanned files
                        library_ops.purge_trash(db, self.root, float(os.environ.get("WAVE_TRASH_DAYS", "30")))
                        library_files.purge_uploads(db, self.root)
                    finally:
                        db.close()
            except Exception:
                log.exception("library background cycle failed")
            self._stop.wait(self.interval)

    def start(self):
        self.thread = threading.Thread(target=self._loop, name="wave-library", daemon=True)
        self.thread.start()
        return self

    def stop(self):
        self._stop.set()
        if self._lock_file:
            self._lock_file.close()
            self._lock_file = None


# ── HTTP ────────────────────────────────────────────────

def _track_data(db, tid):
    rows = db.execute("SELECT path_nfc, is_primary FROM track_paths WHERE track_id=? "
                      "ORDER BY is_primary DESC, path_nfc", (tid,)).fetchall()
    t = db.execute("SELECT size, duration FROM tracks WHERE id=?", (tid,)).fetchone()
    return {"sha256": tid, "size": t["size"], "duration": t["duration"],
            "path": rows[0]["path_nfc"] if rows else None, "aliases": [r["path_nfc"] for r in rows]}


def read_changes(db, since, limit):
    """Returns ('gone', None) when the cursor predates purged tombstones, else the response dict."""
    purged = db.execute("SELECT value FROM meta WHERE key='purged_seq'").fetchone()
    seqrow = db.execute("SELECT seq FROM sqlite_sequence WHERE name='changes'").fetchone()
    latest = seqrow["seq"] if seqrow else 0
    if since > 0 and (since < (int(purged["value"]) if purged else 0) or since > latest):
        return "gone", None
    rows = db.execute("SELECT * FROM changes WHERE seq>? ORDER BY seq LIMIT ?", (since, limit + 1)).fetchall()
    has_more = len(rows) > limit
    rows = rows[:limit]
    out = []
    for r in rows:
        item = {"seq": r["seq"], "entity": r["entity"], "id": r["entity_id"], "op": r["op"],
                "ver": r["ver"], "ts": r["ts"], "device_id": r["device_id"]}
        if r["entity"] == "track" and r["op"] == "upsert":
            t = db.execute("SELECT deleted_at FROM tracks WHERE id=?", (r["entity_id"],)).fetchone()
            if t is None or t["deleted_at"] is not None:
                continue  # deleted later: its tombstone is (or was) in the log
            item["data"] = _track_data(db, r["entity_id"])
        elif r["data"] is not None:
            item["data"] = json.loads(r["data"])
        out.append(item)
    nxt = rows[-1]["seq"] if rows else since
    return "ok", {"changes": out, "next": nxt, "has_more": has_more}


def register_sync(app, base_dir, library_dir, start_background=None):
    base_dir = Path(base_dir)
    db_path = Path(os.environ.get("WAVE_LIBRARY_DB") or base_dir / "library.db")
    init_db(db_path)
    app.config["WAVE_LIBRARY_DB"] = str(db_path)

    @app.get("/api/sync/changes")
    def sync_changes():
        try:
            since = int(request.args.get("since", 0))
            limit = int(request.args.get("limit", 500))
        except ValueError:
            return jsonify(error="bad_request"), 400
        if since < 0:
            return jsonify(error="bad_request"), 400
        limit = max(1, min(limit, 1000))
        db = connect(db_path)
        try:
            status, body = read_changes(db, since, limit)
        finally:
            db.close()
        if status == "gone":
            return jsonify(error="resync_required"), 410
        return jsonify(body)

    import library_ops
    library_ops.register_push(app, db_path, library_dir)
    import library_files
    library_files.register_files(app, db_path, library_dir)

    if start_background is None:
        start_background = os.environ.get("WAVE_SYNC_BACKGROUND", "1") == "1"
    worker = BackgroundWorker(db_path, library_dir, base_dir / "background.lock",
                              interval=float(os.environ.get("WAVE_SYNC_INTERVAL", "60")))
    app.extensions["wave_library"] = {"db_path": db_path, "worker": worker}
    import library_compat
    app.extensions["wave_compat"] = library_compat.Compat(db_path, library_dir)
    if start_background:
        worker.start()
    return db_path
