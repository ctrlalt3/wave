"""Session (`sesion/`) listing, history and restore, plus the library index by file type.

History is derived: `reconcile` diffs `track_paths` under `sesion/` against `session_state`, so uploads,
deletes, moves and disk scans are all covered in one place. Every file seen there is hardlinked into
`<library>/.wave-store/<sha256>`, which survives the trash purge and is what restore reads.
"""
import logging
import os
import shutil
import time
import unicodedata
import uuid
from pathlib import Path

from flask import g, jsonify, request

import library_db as L
import library_files as F
from wave_security import safe_library_path

log = logging.getLogger("wave.session")

SCHEMA = """
CREATE TABLE IF NOT EXISTS session_state (path TEXT PRIMARY KEY, sha256 TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS session_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT, ts REAL NOT NULL, device_id TEXT NOT NULL,
    action TEXT NOT NULL, path TEXT NOT NULL, sha256 TEXT NOT NULL);
"""
SESSION = "sesion"
STORE_DIR = ".wave-store"
# range scan over the primary key: every path starting with "sesion/" ("0" is the byte after "/")
UNDER_SESSION = "path_nfc >= 'sesion/' AND path_nfc < 'sesion0'"


def _type(path):
    return os.path.splitext(path)[1].lower().lstrip(".")


def _count(types, kind, size):
    t = types.setdefault(kind, {"count": 0, "bytes": 0})
    t["count"] += 1
    t["bytes"] += size


def _disk(root, rel):
    p = root / rel
    return p if os.path.lexists(p) else root / unicodedata.normalize("NFD", rel)


def _keep(root, row):
    """Hardlink (else copy) a session file into the store, unless it changed since it was hashed."""
    src = _disk(root, row["path_nfc"])
    store = root / STORE_DIR
    tmp = store / f".{uuid.uuid4().hex}"
    try:
        st = os.stat(src)
        if (st.st_size, st.st_mtime_ns) != (row["size"], row["mtime_ns"]):
            return
        store.mkdir(exist_ok=True)
        try:
            os.link(src, tmp)
        except OSError:
            shutil.copy2(src, tmp)
        os.replace(tmp, store / row["track_id"])
    except OSError:
        log.exception("could not keep a copy of %s", row["path_nfc"])
    finally:
        tmp.unlink(missing_ok=True)  # also left behind when replace() finds both names on the same inode


def _diff(db):
    rows = {r["path_nfc"]: r for r in db.execute(f"SELECT * FROM track_paths WHERE {UNDER_SESSION}")}
    state = {r["path"]: r["sha256"] for r in db.execute("SELECT * FROM session_state")}
    # a path with no track_id is waiting to be rehashed: leave its state alone until we know its content
    removed = [(p, sha) for p, sha in state.items()
               if p not in rows or rows[p]["track_id"] not in (None, sha)]
    added = [r for p, r in rows.items() if r["track_id"] and state.get(p) != r["track_id"]]
    return removed, added


def reconcile(db, root):
    """Log what entered or left the session since the last call."""
    root = Path(root)
    if _diff(db) == ([], []):
        return  # no write lock for the common case
    with L.Tx(db):
        removed, added = _diff(db)

        def event(action, path, sha):
            last = db.execute("SELECT device_id, ts FROM changes WHERE entity='track' AND entity_id=? "
                              "ORDER BY seq DESC LIMIT 1", (sha,)).fetchone()
            return (last["ts"] if last else time.time(), last["device_id"] if last else "server",
                    action, path, sha)

        events = [event("removed", p, sha) for p, sha in removed]
        events += [event("added", r["path_nfc"], r["track_id"]) for r in added]
        db.executemany("INSERT INTO session_log(ts,device_id,action,path,sha256) VALUES (?,?,?,?,?)",
                       sorted(events, key=lambda e: e[0]))
        db.executemany("DELETE FROM session_state WHERE path=?", [(p,) for p, _ in removed])
        for r in added:
            _keep(root, r)
            db.execute("INSERT OR REPLACE INTO session_state(path,sha256) VALUES (?,?)",
                       (r["path_nfc"], r["track_id"]))


def _folders(root):
    out = []
    top = root / SESSION
    if top.is_symlink():
        return out
    for dirpath, dirnames, _ in os.walk(top, followlinks=False):
        dirnames[:] = [d for d in dirnames
                       if not d.startswith(".") and not os.path.islink(os.path.join(dirpath, d))]
        out += [L.nfc(Path(dirpath, d).relative_to(root).as_posix()) for d in dirnames]
    return sorted(out)


def _session_path(root, rel):
    """Validated NFC path strictly below sesion/ (no traversal, hidden segments or symlinks)."""
    full = safe_library_path(rel, root)
    rel = L.nfc(full.relative_to(root.resolve()).as_posix())
    if not rel.startswith(SESSION + "/"):
        raise ValueError("bad_path")
    return rel


def register_session(app, db_path, root):
    root = Path(root)
    db = L.connect(db_path)
    try:
        db.executescript(SCHEMA)
    finally:
        db.close()

    def with_db(fn):
        db = L.connect(db_path)
        try:
            return fn(db)
        finally:
            db.close()

    @app.after_request
    def record_session_changes(resp):
        # Right after a write, so a song added and removed between two queries is still logged and kept.
        if request.method in ("POST", "DELETE") and resp.status_code < 400:
            try:
                with_db(lambda db: reconcile(db, root))
            except Exception:
                log.exception("session reconcile failed")
        return resp

    @app.get("/api/library/index")
    @F.authed
    def library_index():
        wanted = request.args.get("type", "").lower().lstrip(".")
        rows = with_db(lambda db: db.execute(
            "SELECT t.id, t.size, p.path_nfc FROM track_paths p JOIN tracks t ON t.id=p.track_id "
            "WHERE t.deleted_at IS NULL ORDER BY p.is_primary DESC, p.path_nfc").fetchall())
        tracks = {}
        for r in rows:
            tracks.setdefault(r["id"], {"sha256": r["id"], "size": r["size"], "type": _type(r["path_nfc"]),
                                        "paths": []})["paths"].append(r["path_nfc"])
        types = {}
        for t in tracks.values():
            _count(types, t["type"], t["size"])
        out = sorted((t for t in tracks.values() if not wanted or t["type"] == wanted),
                     key=lambda t: t["paths"][0])
        return jsonify(types=types, tracks=out)

    @app.get("/api/session")
    @F.authed
    def session_listing():
        def read(db):
            reconcile(db, root)
            return db.execute(f"SELECT path_nfc, track_id, size FROM track_paths WHERE {UNDER_SESSION} "
                              "AND track_id IS NOT NULL ORDER BY path_nfc").fetchall()

        files, types = [], {}
        for r in with_db(read):
            kind = _type(r["path_nfc"])
            files.append({"path": r["path_nfc"], "sha256": r["track_id"], "size": r["size"], "type": kind})
            _count(types, kind, r["size"])
        return jsonify(folders=_folders(root), files=files, types=types)

    @app.get("/api/session/history")
    @F.authed
    def session_history():
        try:
            before = int(request.args["before"]) if "before" in request.args else None
            limit = max(1, min(int(request.args.get("limit", 100)), 500))
        except ValueError:
            return jsonify(error="bad_request"), 400

        def read(db):
            reconcile(db, root)
            return db.execute("SELECT * FROM session_log WHERE ? IS NULL OR id < ? ORDER BY id DESC LIMIT ?",
                              (before, before, limit)).fetchall()

        rows = with_db(read)
        store = app.extensions.get("wave_auth")
        names = {d["id"]: d["name"] for d in store.devices()} if store else {}
        return jsonify(events=[{"id": r["id"], "ts": r["ts"], "device": names.get(r["device_id"], r["device_id"]),
                                "action": r["action"], "path": r["path"], "sha256": r["sha256"]} for r in rows])

    @app.post("/api/session/folders")
    @F.authed
    def session_create_folder():
        body = request.get_json(silent=True)
        try:
            rel = _session_path(root, body.get("path") if isinstance(body, dict) else None)
            (root / rel).mkdir(parents=True, exist_ok=True)
        except (FileExistsError, NotADirectoryError):
            return jsonify(error="path_exists"), 409
        except (ValueError, OSError):
            return jsonify(error="bad_path"), 400
        return jsonify(path=rel)

    @app.post("/api/session/restore")
    @F.authed
    def session_restore():
        body = request.get_json(silent=True)
        event_id = body.get("id") if isinstance(body, dict) else None
        if type(event_id) is not int or not 0 < event_id < 2 ** 63:
            return jsonify(error="bad_request"), 400

        def restore(db):
            reconcile(db, root)
            ev = db.execute("SELECT path, sha256 FROM session_log WHERE id=?", (event_id,)).fetchone()
            if ev is None:
                return jsonify(error="not_found"), 404
            sha, kept = ev["sha256"], root / STORE_DIR / ev["sha256"]
            if not kept.is_file():
                return jsonify(error="not_available"), 404
            if L.hash_file(kept) != sha:  # edited in place through the hardlink
                return jsonify(error="content_changed"), 409
            try:
                rel = _session_path(root, ev["path"])
                with L.Tx(db):
                    if db.execute("SELECT 1 FROM track_paths WHERE path_nfc=? AND track_id=?", (rel, sha)).fetchone():
                        return jsonify(path=rel)  # already there
                    dest = F.conflict_path(db, root, rel, "restaurado") if F._occupied(db, root, rel) else rel
                    (root / dest).parent.mkdir(parents=True, exist_ok=True)
                    try:
                        os.link(kept, root / dest)  # fails rather than overwrite
                    except FileExistsError:
                        raise
                    except OSError:
                        shutil.copy2(kept, root / dest)
                    st = os.stat(root / dest)
                    F._register(db, sha, dest, st, g.wave_device, st.st_size, st.st_mtime_ns)
            except (ValueError, FileExistsError, NotADirectoryError):
                return jsonify(error="path_exists"), 409
            return jsonify(path=dest)

        return with_db(restore)
