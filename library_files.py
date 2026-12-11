"""Resumable uploads (D11) and content-addressed downloads (D12) for the server library.

Upload bytes go to `<library>/.wave-uploads/<id>.part` with no DB lock held; only the final registration
(commit) takes a short transaction. A different file committed to an occupied path is never overwritten:
it gets a device suffix ("name (device).ext").
"""
import functools
import json
import logging
import os
import re
import shutil
import time
import unicodedata
import uuid
from pathlib import Path

from flask import g, jsonify, request, send_file

import library_db as L
from wave_security import safe_library_path

log = logging.getLogger("wave.files")

SCHEMA = """
CREATE TABLE IF NOT EXISTS uploads (
    id TEXT PRIMARY KEY, device_id TEXT NOT NULL, sha256 TEXT NOT NULL, size INTEGER NOT NULL, path TEXT NOT NULL,
    received INTEGER NOT NULL DEFAULT 0, created REAL NOT NULL, updated REAL NOT NULL, result TEXT);
"""
UPLOAD_DIR = ".wave-uploads"
UPLOAD_TTL = 24 * 3600
CHUNK_SIZE = 4 * 1024 * 1024
SHA_RE = re.compile(r"^[0-9a-f]{64}$")


def max_upload():
    return int(os.environ.get("WAVE_MAX_UPLOAD", 512 * 1024 * 1024))


def _occupied(db, root, rel):
    return (os.path.lexists(root / rel) or os.path.lexists(root / unicodedata.normalize("NFD", rel))
            or db.execute("SELECT 1 FROM track_paths WHERE path_nfc=?", (rel,)).fetchone() is not None)


def _device_label(app, device):
    name = ""
    store = app.extensions.get("wave_auth")
    if store:
        name = next((d["name"] for d in store.devices() if d["id"] == device), "")
    name = re.sub(r"[^\w -]", "", name).strip()[:30]
    return name or str(device)[:8]


def conflict_path(db, root, rel, label):
    """First free 'stem (label)[ n].ext' next to the requested path."""
    stem, ext = os.path.splitext(rel)
    n = 0
    while True:
        cand = f"{stem} ({label}){'' if n == 0 else ' ' + str(n + 1)}{ext}"
        if not _occupied(db, root, cand):
            return cand
        n += 1


def _register(db, tid, rel, st, device, size, mtime_ns):
    """Insert tracks/track_paths for a file now on disk at `rel` (inside a Tx)."""
    t = db.execute("SELECT deleted_at FROM tracks WHERE id=?", (tid,)).fetchone()
    if t is None:
        db.execute("INSERT INTO tracks(id,size,mtime_ns) VALUES (?,?,?)", (tid, size, mtime_ns))
    elif t["deleted_at"] is not None:
        db.execute("UPDATE tracks SET deleted_at=NULL WHERE id=?", (tid,))
    prim = db.execute("SELECT 1 FROM track_paths WHERE track_id=? AND is_primary=1", (tid,)).fetchone()
    db.execute("INSERT INTO track_paths(path_nfc,track_id,is_primary,size,mtime_ns,inode) VALUES (?,?,?,?,?,?)",
               (rel, tid, 0 if prim else 1, st.st_size, st.st_mtime_ns, st.st_ino))
    return L.add_change(db, "track", tid, "upsert", device)


def _clean_rel(root, rel):
    if not isinstance(rel, str):
        raise ValueError("bad_path")
    if os.path.splitext(rel)[1].lower() not in L.AUDIO_EXTS:
        raise ValueError("bad_extension")
    try:
        full = safe_library_path(rel, root)
    except ValueError:
        raise ValueError("bad_path")
    rel = L.nfc(full.relative_to(root.resolve()).as_posix())
    if rel.split("/")[0].startswith("."):
        raise ValueError("bad_path")
    return rel


def finish_existing(db, root, tid, rel, device, label):
    """Content already on the server: add the alias without transferring bytes (hardlink, else copy)."""
    row = db.execute("SELECT path_nfc FROM track_paths WHERE track_id=? ORDER BY is_primary DESC", (tid,)).fetchone()
    src = None
    if row:
        src = root / row["path_nfc"]
        if not os.path.lexists(src):
            src = root / unicodedata.normalize("NFD", row["path_nfc"])
    if src is None or not os.path.lexists(src):
        return None  # index says it exists but no file is there: fall back to a normal upload
    if db.execute("SELECT 1 FROM track_paths WHERE path_nfc=? AND track_id=?", (rel, tid)).fetchone():
        return {"exists": True, "track_id": tid, "path": rel, "conflict": False}
    conflict = _occupied(db, root, rel)
    dest = conflict_path(db, root, rel, label) if conflict else rel
    (root / dest).parent.mkdir(parents=True, exist_ok=True)
    try:
        os.link(src, root / dest)
    except OSError:
        shutil.copy2(src, root / dest)
    st = os.stat(root / dest)
    _register(db, tid, dest, st, device, st.st_size, st.st_mtime_ns)
    return {"exists": True, "track_id": tid, "path": dest, "conflict": conflict, "requested_path": rel}


def purge_uploads(db, root, now=None):
    cutoff = (time.time() if now is None else now) - UPLOAD_TTL
    rows = db.execute("SELECT id FROM uploads WHERE updated<?", (cutoff,)).fetchall()
    for r in rows:
        try:
            (Path(root) / UPLOAD_DIR / f"{r['id']}.part").unlink()
        except FileNotFoundError:
            pass
    with L.Tx(db):
        db.execute("DELETE FROM uploads WHERE updated<?", (cutoff,))
    return len(rows)


def authed(fn):
    """401 unless the request carried a valid device token."""
    @functools.wraps(fn)
    def wrapper(*a, **kw):
        if not getattr(g, "wave_device", None):
            return jsonify(error="unauthorized"), 401
        return fn(*a, **kw)
    return wrapper


def register_files(app, db_path, root):
    root = Path(root)
    updir = root / UPLOAD_DIR

    def device():
        return getattr(g, "wave_device", None)

    def get_upload(db, uid):
        u = db.execute("SELECT * FROM uploads WHERE id=? AND device_id=?", (uid, device())).fetchone()
        return u

    @app.post("/api/uploads")
    @authed
    def upload_create():
        body = request.get_json(silent=True)
        if not isinstance(body, dict):
            return jsonify(error="bad_request"), 400
        sha, size = body.get("sha256"), body.get("size")
        if not isinstance(sha, str) or not SHA_RE.match(sha.lower()) or not isinstance(size, int) \
                or isinstance(size, bool) or size < 0:
            return jsonify(error="bad_request"), 400
        sha = sha.lower()
        if size > max_upload():
            return jsonify(error="too_large", max=max_upload()), 413
        try:
            rel = _clean_rel(root, body.get("path"))
        except ValueError as e:
            return jsonify(error=str(e)), 400
        label = _device_label(app, device())
        db = L.connect(db_path)
        try:
            purge_uploads(db, root)
            with L.Tx(db):
                t = db.execute("SELECT deleted_at FROM tracks WHERE id=?", (sha,)).fetchone()
                if t is not None and t["deleted_at"] is None:
                    res = finish_existing(db, root, sha, rel, device(), label)
                    if res:
                        return jsonify(res), 200
                u = db.execute("SELECT * FROM uploads WHERE device_id=? AND sha256=? AND size=? AND path=? "
                               "AND result IS NULL", (device(), sha, size, rel)).fetchone()
                if u:
                    return jsonify(upload_id=u["id"], chunk_size=CHUNK_SIZE, received=u["received"], path=rel), 200
                uid, now = uuid.uuid4().hex, time.time()
                db.execute("INSERT INTO uploads(id,device_id,sha256,size,path,created,updated) VALUES (?,?,?,?,?,?,?)",
                           (uid, device(), sha, size, rel, now, now))
            updir.mkdir(parents=True, exist_ok=True)
            (updir / f"{uid}.part").write_bytes(b"")
            return jsonify(upload_id=uid, chunk_size=CHUNK_SIZE, received=0, path=rel), 201
        finally:
            db.close()

    @app.route("/api/uploads/<uid>", methods=["GET", "HEAD"])
    @authed
    def upload_status(uid):
        db = L.connect(db_path)
        try:
            u = get_upload(db, uid)
        finally:
            db.close()
        if u is None:
            return jsonify(error="not_found"), 404
        resp = jsonify(upload_id=uid, received=u["received"], size=u["size"], complete=u["result"] is not None)
        resp.headers["Upload-Offset"] = str(u["received"])
        resp.headers["Upload-Length"] = str(u["size"])
        resp.headers["Cache-Control"] = "no-store"
        return resp

    @app.patch("/api/uploads/<uid>")
    @authed
    def upload_patch(uid):
        try:
            offset = int(request.headers.get("Upload-Offset", ""))
        except ValueError:
            return jsonify(error="bad_request"), 400
        db = L.connect(db_path)
        try:
            u = get_upload(db, uid)
            if u is None or u["result"] is not None:
                return jsonify(error="not_found"), 404
            if offset != u["received"]:
                resp = jsonify(error="offset_mismatch", received=u["received"])
                resp.headers["Upload-Offset"] = str(u["received"])
                return resp, 409
            part, written, err = updir / f"{uid}.part", 0, None
            if not part.exists():
                updir.mkdir(parents=True, exist_ok=True)
                part.write_bytes(b"")
                if offset:
                    return jsonify(error="offset_mismatch", received=0), 409
            too_big = False
            try:
                with open(part, "r+b") as f:
                    f.seek(offset)
                    f.truncate()  # drop bytes of a previously cut chunk
                    while True:
                        block = request.stream.read(1024 * 1024)
                        if not block:
                            break
                        if offset + written + len(block) > u["size"]:
                            too_big = True
                            break
                        f.write(block)
                        written += len(block)
            except Exception as e:  # client cut: keep what arrived so the upload can resume
                err = e
            now = offset + written
            with L.Tx(db):
                db.execute("UPDATE uploads SET received=?, updated=? WHERE id=?", (now, time.time(), uid))
            if err is not None:
                log.info("upload %s interrupted at %s: %s", uid, now, err)
                return jsonify(error="interrupted", received=now), 400
            if too_big:
                return jsonify(error="too_large", received=now), 413
            resp = jsonify(received=now)
            resp.headers["Upload-Offset"] = str(now)
            return resp
        finally:
            db.close()

    @app.post("/api/uploads/<uid>/commit")
    @authed
    def upload_commit(uid):
        label = _device_label(app, device())
        db = L.connect(db_path)
        try:
            u = get_upload(db, uid)
            if u is None:
                return jsonify(error="not_found"), 404
            if u["result"] is not None:
                return jsonify(json.loads(u["result"])), 200  # lost response: replay
            if u["received"] != u["size"]:
                return jsonify(error="incomplete", received=u["received"]), 409
            part = updir / f"{uid}.part"
            if not part.exists() or part.stat().st_size != u["size"]:
                return jsonify(error="incomplete", received=min(u["received"], part.stat().st_size if part.exists() else 0)), 409
            if L.hash_file(part) != u["sha256"]:  # slow part: no lock held
                part.unlink(missing_ok=True)
                with L.Tx(db):
                    db.execute("DELETE FROM uploads WHERE id=?", (uid,))
                return jsonify(error="hash_mismatch"), 422
            rel, tid = u["path"], u["sha256"]
            with L.Tx(db):
                t = db.execute("SELECT deleted_at FROM tracks WHERE id=?", (tid,)).fetchone()
                result = None
                if t is not None and t["deleted_at"] is None:
                    result = finish_existing(db, root, tid, rel, device(), label)
                    if result:
                        part.unlink(missing_ok=True)
                if result is None:
                    same = db.execute("SELECT 1 FROM track_paths WHERE path_nfc=? AND track_id=?", (rel, tid)).fetchone()
                    if same:
                        part.unlink(missing_ok=True)
                        result = {"track_id": tid, "path": rel, "conflict": False}
                    else:
                        conflict = _occupied(db, root, rel)
                        dest = conflict_path(db, root, rel, label) if conflict else rel
                        (root / dest).parent.mkdir(parents=True, exist_ok=True)
                        os.replace(part, root / dest)
                        st = os.stat(root / dest)
                        _register(db, tid, dest, st, device(), st.st_size, st.st_mtime_ns)
                        result = {"track_id": tid, "path": dest, "conflict": conflict}
                        if conflict:
                            result["requested_path"] = rel
                db.execute("UPDATE uploads SET result=?, updated=? WHERE id=?", (json.dumps(result), time.time(), uid))
            return jsonify(result), 201
        finally:
            db.close()

    @app.get("/api/blob/<sha>")
    @authed
    def blob(sha):
        sha = sha.lower()
        if not SHA_RE.match(sha):
            return jsonify(error="bad_request"), 400
        db = L.connect(db_path)
        try:
            t = db.execute("SELECT size, deleted_at FROM tracks WHERE id=?", (sha,)).fetchone()
            rows = db.execute("SELECT * FROM track_paths WHERE track_id=? ORDER BY is_primary DESC, path_nfc",
                              (sha,)).fetchall() if t else []
        finally:
            db.close()
        if t is None or t["deleted_at"] is not None or not rows:
            return jsonify(error="not_found"), 404
        stale = False
        for r in rows:
            full = root / r["path_nfc"]
            if not os.path.lexists(full):
                full = root / unicodedata.normalize("NFD", r["path_nfc"])
            try:
                st = os.stat(full)
            except OSError:
                continue
            if (st.st_size, st.st_mtime_ns) != (r["size"], r["mtime_ns"]) or st.st_size != t["size"]:
                stale = True  # the file changed since it was hashed: its bytes no longer match the id
                continue
            resp = send_file(full, conditional=True, etag=False, max_age=31536000)
            resp.headers["ETag"] = f'"{sha}"'
            resp.headers["Accept-Ranges"] = "bytes"
            resp.headers["Cache-Control"] = "private, max-age=31536000, immutable"
            return resp
        if stale:
            return jsonify(error="blob_changed", retry=True), 409
        return jsonify(error="not_found"), 404
