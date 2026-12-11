"""POST /api/sync/push: idempotent ops (ops_seen), likes as a set, per-field LWW, playlists as sets.

Concurrency is decided by the *server*: arrival order inside a BEGIN IMMEDIATE transaction, a per-entity
`ver` counter and the server clock. The client `ts` is never used. Each op runs in its own transaction.
"""
import json
import logging
import os
import time
import unicodedata
import uuid
from pathlib import Path

from flask import g, jsonify, request

import library_db as L
from wave_security import safe_library_path

log = logging.getLogger("wave.ops")

SCHEMA = """
CREATE TABLE IF NOT EXISTS ops_seen (op_id TEXT PRIMARY KEY, device_id TEXT NOT NULL, result TEXT NOT NULL, ts REAL NOT NULL);
CREATE TABLE IF NOT EXISTS device_seq (device_id TEXT PRIMARY KEY, last_seq INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS likes (track_id TEXT PRIMARY KEY, liked INTEGER NOT NULL, ver INTEGER NOT NULL, ts REAL NOT NULL);
CREATE TABLE IF NOT EXISTS fields (
    scope TEXT NOT NULL, id TEXT NOT NULL, field TEXT NOT NULL, value TEXT NOT NULL,
    ver INTEGER NOT NULL, ts REAL NOT NULL, PRIMARY KEY (scope, id, field));
CREATE TABLE IF NOT EXISTS playlists (id TEXT PRIMARY KEY, name TEXT NOT NULL DEFAULT '', deleted INTEGER NOT NULL DEFAULT 0,
    ver INTEGER NOT NULL, ts REAL NOT NULL);
CREATE TABLE IF NOT EXISTS playlist_items (
    playlist_id TEXT NOT NULL, track_id TEXT NOT NULL, alive INTEGER NOT NULL, position_key TEXT NOT NULL DEFAULT 'm',
    ver INTEGER NOT NULL, ts REAL NOT NULL, PRIMARY KEY (playlist_id, track_id));
CREATE TABLE IF NOT EXISTS trash (
    id INTEGER PRIMARY KEY AUTOINCREMENT, track_id TEXT, orig_path TEXT NOT NULL, trash_path TEXT NOT NULL,
    group_key TEXT, size INTEGER, mtime_ns INTEGER, ts REAL NOT NULL);
"""

TRASH_DIR = ".wave-trash"
TRASH_DAYS = 30
_ctx = {"root": None}

DIG = "0123456789abcdefghijklmnopqrstuvwxyz"


def key_between(a, b):
    """Fractional position key strictly between a and b (None = open end); lexicographic order."""
    a = a or ""
    if b is not None and a >= b:
        raise ValueError("bad_key_range")
    res, i = "", 0
    while True:
        ca = DIG.index(a[i]) if i < len(a) else 0
        cb = DIG.index(b[i]) if b is not None and i < len(b) else len(DIG)
        if ca == cb:
            res += DIG[ca]
            i += 1
            continue
        if cb - ca > 1:
            return res + DIG[(ca + cb) // 2]
        res += DIG[ca]
        i += 1
        b = None


def _pos_key(p):
    if isinstance(p.get("key"), str) and p["key"] and all(c in DIG for c in p["key"]) and p["key"][-1] != "0":
        return p["key"]
    for k in ("after_key", "before_key"):
        if p.get(k) is not None and not (isinstance(p[k], str) and all(c in DIG for c in p[k])):
            raise ValueError("bad_key")
    return key_between(p.get("after_key"), p.get("before_key"))


def _now():
    return time.time()


# ── field LWW ──

def _set_field(db, scope, id_, field, value, device, base_ver):
    """Last arrival wins. Returns (status, ver, seq)."""
    row = db.execute("SELECT ver FROM fields WHERE scope=? AND id=? AND field=?", (scope, id_, field)).fetchone()
    cur = row["ver"] if row else 0
    ver, ts = cur + 1, _now()
    db.execute("INSERT OR REPLACE INTO fields(scope,id,field,value,ver,ts) VALUES (?,?,?,?,?,?)",
               (scope, id_, field, json.dumps(value), ver, ts))
    status = "merged" if base_ver is not None and base_ver != cur else "applied"
    return status, ver, ts


def _need(p, key, typ):
    v = p.get(key)
    if not isinstance(v, typ) or (typ is str and not v):
        raise ValueError("bad_payload")
    return v


def op_like_set(db, device, op):
    tid, liked = op["entity_id"], bool(_need(op["payload"], "liked", bool))
    row = db.execute("SELECT ver, liked FROM likes WHERE track_id=?", (tid,)).fetchone()
    ver, ts = (row["ver"] if row else 0) + 1, _now()
    db.execute("INSERT OR REPLACE INTO likes(track_id,liked,ver,ts) VALUES (?,?,?,?)", (tid, int(liked), ver, ts))
    seq = L.add_change(db, "like", tid, "upsert" if liked else "delete", device, ts, ver, {"liked": liked})
    return {"status": "applied", "ver": ver, "seq": seq, "value": liked}


def op_hidden_set(db, device, op):
    hidden = _need(op["payload"], "hidden", bool)
    status, ver, ts = _set_field(db, "hidden", op["entity_id"], "hidden", hidden, device, op.get("base_ver"))
    seq = L.add_change(db, "hidden", op["entity_id"], "upsert", device, ts, ver, {"hidden": hidden})
    return {"status": status, "ver": ver, "seq": seq, "value": hidden}


def op_folder_label(db, device, op):
    name = _need(op["payload"], "name", str)
    status, ver, ts = _set_field(db, "folder", op["entity_id"], "name", name, device, op.get("base_ver"))
    seq = L.add_change(db, "folder", op["entity_id"], "upsert", device, ts, ver, {"name": name})
    return {"status": status, "ver": ver, "seq": seq, "value": name}


def op_order_set(db, device, op):
    """entity_id = list id; payload {item_id, key | after_key/before_key}. Only the moved item changes."""
    p = op["payload"]
    item, key = _need(p, "item_id", str), _pos_key(p)
    list_id = op["entity_id"]
    status, ver, ts = _set_field(db, "order:" + list_id, item, "key", key, device, op.get("base_ver"))
    seq = L.add_change(db, "order", f"{list_id}/{item}", "upsert", device, ts, ver,
                       {"list": list_id, "item_id": item, "key": key})
    return {"status": status, "ver": ver, "seq": seq, "value": key}


# ── playlists ──

def _pl_touch(db, pid, device, name=None, deleted=None, create=False):
    """Bump playlist ver; emit its change. Returns (ver, ts, seq)."""
    row = db.execute("SELECT * FROM playlists WHERE id=?", (pid,)).fetchone()
    ts = _now()
    if row is None:
        db.execute("INSERT INTO playlists(id,name,deleted,ver,ts) VALUES (?,?,?,?,?)", (pid, name or "", 0, 1, ts))
        row = db.execute("SELECT * FROM playlists WHERE id=?", (pid,)).fetchone()
        ver = 1
    else:
        ver = row["ver"] + 1
    name = row["name"] if name is None else name
    dele = row["deleted"] if deleted is None else int(deleted)
    db.execute("UPDATE playlists SET name=?, deleted=?, ver=?, ts=? WHERE id=?", (name, dele, ver, ts, pid))
    seq = L.add_change(db, "playlist", pid, "delete" if dele else "upsert", device, ts, ver,
                       None if dele else {"name": name})
    return ver, ts, seq


def _pl_revive(db, pid, device):
    """An edit after a delete restores the playlist and re-announces its live items."""
    row = db.execute("SELECT deleted FROM playlists WHERE id=?", (pid,)).fetchone()
    if row and row["deleted"]:
        ver, ts, _ = _pl_touch(db, pid, device, deleted=False)
        for it in db.execute("SELECT * FROM playlist_items WHERE playlist_id=? AND alive=1", (pid,)).fetchall():
            _emit_item(db, it, device, ts)
        return True
    return False


def _emit_item(db, it, device, ts):
    L.add_change(db, "playlist_item", f"{it['playlist_id']}/{it['track_id']}",
                 "upsert" if it["alive"] else "delete", device, ts, it["ver"],
                 {"playlist_id": it["playlist_id"], "track_id": it["track_id"], "key": it["position_key"]}
                 if it["alive"] else None)


def op_playlist_create(db, device, op):
    pid, name = op["entity_id"], _need(op["payload"], "name", str)
    row = db.execute("SELECT * FROM playlists WHERE id=?", (pid,)).fetchone()
    if row and not row["deleted"]:
        return {"status": "merged", "ver": row["ver"], "value": row["name"]}  # concurrent/duplicate create: keep
    ver, ts, seq = _pl_touch(db, pid, device, name=name, deleted=False)
    return {"status": "applied", "ver": ver, "seq": seq, "value": name}


def op_playlist_rename(db, device, op):
    pid, name = op["entity_id"], _need(op["payload"], "name", str)
    revived = _pl_revive(db, pid, device)
    ver, ts, seq = _pl_touch(db, pid, device, name=name, deleted=False)
    return {"status": "merged" if revived else "applied", "ver": ver, "seq": seq, "value": name}


def op_playlist_delete(db, device, op):
    pid = op["entity_id"]
    row = db.execute("SELECT deleted FROM playlists WHERE id=?", (pid,)).fetchone()
    if row is None or row["deleted"]:
        return {"status": "merged", "value": None}
    ver, ts, seq = _pl_touch(db, pid, device, deleted=True)
    return {"status": "applied", "ver": ver, "seq": seq}


def op_playlist_items(db, device, op):
    """payload {add:[{track_id,key|after_key|before_key}], remove:[track_id]}. Items are a set with tombstones."""
    pid, p = op["entity_id"], op["payload"]
    adds, rems = p.get("add", []), p.get("remove", [])
    if not isinstance(adds, list) or not isinstance(rems, list) or not (adds or rems):
        raise ValueError("bad_payload")
    for a in adds:
        if not isinstance(a, dict) or not isinstance(a.get("track_id"), str) or not a["track_id"]:
            raise ValueError("bad_payload")
        a["_key"] = _pos_key(a)
    if not all(isinstance(t, str) and t for t in rems):
        raise ValueError("bad_payload")
    base = op.get("base_ver")
    revived = _pl_revive(db, pid, device)
    if db.execute("SELECT 1 FROM playlists WHERE id=?", (pid,)).fetchone() is None:
        _pl_touch(db, pid, device, name="", deleted=False)
    pl = db.execute("SELECT ver FROM playlists WHERE id=?", (pid,)).fetchone()
    ver, ts = pl["ver"] + 1, _now()
    db.execute("UPDATE playlists SET ver=?, ts=? WHERE id=?", (ver, ts, pid))
    merged, last = revived, None
    for t in rems:
        row = db.execute("SELECT * FROM playlist_items WHERE playlist_id=? AND track_id=?", (pid, t)).fetchone()
        if row is None or not row["alive"]:
            continue
        db.execute("UPDATE playlist_items SET alive=0, ver=?, ts=? WHERE playlist_id=? AND track_id=?", (ver, ts, pid, t))
        _emit_item(db, db.execute("SELECT * FROM playlist_items WHERE playlist_id=? AND track_id=?", (pid, t)).fetchone(), device, ts)
    for a in adds:
        t = a["track_id"]
        row = db.execute("SELECT * FROM playlist_items WHERE playlist_id=? AND track_id=?", (pid, t)).fetchone()
        if row is not None and row["alive"]:
            merged = True  # union: already present
            continue
        if row is not None and base is not None and row["ver"] > base:
            merged = True  # removal the client had not seen wins over this older add
            continue
        db.execute("INSERT OR REPLACE INTO playlist_items(playlist_id,track_id,alive,position_key,ver,ts) VALUES (?,?,1,?,?,?)",
                   (pid, t, a["_key"], ver, ts))
        _emit_item(db, db.execute("SELECT * FROM playlist_items WHERE playlist_id=? AND track_id=?", (pid, t)).fetchone(), device, ts)
    seq = db.execute("SELECT seq FROM sqlite_sequence WHERE name='changes'").fetchone()["seq"]
    return {"status": "merged" if merged else "applied", "ver": ver, "seq": seq}


# ── delete / rename / move with trash (D10) ──

def _root():
    if _ctx["root"] is None:
        raise RuntimeError("library root not configured")
    return Path(_ctx["root"])


def _disk(root, rel):
    p = root / rel
    return p if os.path.lexists(p) else root / unicodedata.normalize("NFD", rel)


def _rel(root, rel):
    """Validated NFC relative path (no hidden/.. segments, no symlinks, inside the library)."""
    try:
        return L.nfc(safe_library_path(rel, root).relative_to(root.resolve()).as_posix())
    except ValueError:
        raise ValueError("bad_path")


def _audio_rel(root, rel):
    rel = _rel(root, rel)
    if os.path.splitext(rel)[1].lower() not in L.AUDIO_EXTS:
        raise ValueError("bad_extension")
    return rel


def _undo(moves):
    for src, dst in reversed(moves):
        try:
            os.replace(dst, src)
        except OSError:
            log.exception("undo move failed %s", dst)


def _rmdirs(root, rel_dir):
    """Remove now-empty directories from rel_dir up to (not including) the library root."""
    cur = _disk(root, rel_dir)
    for dirpath, _, _ in os.walk(cur, topdown=False):
        try:
            os.rmdir(dirpath)
        except OSError:
            pass
    while cur != root and cur.is_relative_to(root):
        try:
            cur.rmdir()
        except OSError:
            return
        cur = cur.parent


def _trash_rows(db, root, rows, device, group=None):
    """Move the files of `rows` (track_paths) into .wave-trash/<date>/ and drop their paths. Returns track ids."""
    day = root / TRASH_DIR / time.strftime("%Y%m%d")
    day.mkdir(parents=True, exist_ok=True)
    moves, tids, ts = [], [], _now()
    try:
        for row in rows:
            src = _disk(root, row["path_nfc"])
            if not os.path.lexists(src):
                continue
            base = row["track_id"] or uuid.uuid4().hex
            n, dst = 0, day / base
            while os.path.lexists(dst):
                n += 1
                dst = day / f"{base}.{n}"
            os.replace(src, dst)
            moves.append((src, dst))
            db.execute("INSERT INTO trash(track_id,orig_path,trash_path,group_key,size,mtime_ns,ts) VALUES (?,?,?,?,?,?,?)",
                       (row["track_id"], row["path_nfc"], dst.relative_to(root).as_posix(), group,
                        row["size"], row["mtime_ns"], ts))
    except Exception:
        _undo(moves)
        raise
    for row in rows:
        db.execute("DELETE FROM track_paths WHERE path_nfc=?", (row["path_nfc"],))
        if row["track_id"] and row["track_id"] not in tids:
            tids.append(row["track_id"])
    for tid in tids:
        rest = db.execute("SELECT path_nfc, is_primary FROM track_paths WHERE track_id=? ORDER BY path_nfc",
                          (tid,)).fetchall()
        if not rest:
            db.execute("UPDATE tracks SET deleted_at=? WHERE id=?", (ts, tid))
            L.add_change(db, "track", tid, "delete", device, ts)
            continue
        if not any(r["is_primary"] for r in rest):
            db.execute("UPDATE track_paths SET is_primary=1 WHERE path_nfc=?", (rest[0]["path_nfc"],))
        L.add_change(db, "track", tid, "upsert", device, ts)
    return tids


def _last_seq(db):
    return db.execute("SELECT seq FROM sqlite_sequence WHERE name='changes'").fetchone()["seq"]


def op_track_delete(db, device, op):
    root, tid = _root(), op["entity_id"]
    t = db.execute("SELECT deleted_at FROM tracks WHERE id=?", (tid,)).fetchone()
    if t is None or t["deleted_at"] is not None:
        return {"status": "merged", "value": None}  # already gone: idempotent
    rows = db.execute("SELECT * FROM track_paths WHERE track_id=?", (tid,)).fetchall()
    _trash_rows(db, root, rows, device)
    db.execute("UPDATE tracks SET deleted_at=COALESCE(deleted_at, ?) WHERE id=?", (_now(), tid))
    return {"status": "applied", "ver": 1, "seq": _last_seq(db)}


def op_track_path_delete(db, device, op):
    """Trash one path of a track; its other paths (same content in other folders) stay."""
    path = L.nfc(_need(op["payload"], "path", str))
    row = db.execute("SELECT * FROM track_paths WHERE track_id=? AND path_nfc=?", (op["entity_id"], path)).fetchone()
    if row is None:
        return {"status": "merged", "value": None}
    _trash_rows(db, _root(), [row], device)
    return {"status": "applied", "ver": 1, "seq": _last_seq(db)}


def op_folder_delete(db, device, op):
    root, folder = _root(), _rel(_root(), op["entity_id"])
    rows = db.execute("SELECT * FROM track_paths WHERE substr(path_nfc,1,?)=?",
                      (len(folder) + 1, folder + "/")).fetchall()
    if not rows:
        return {"status": "merged", "value": None}
    _trash_rows(db, root, rows, device, group=folder)
    ts = _now()
    seq = L.add_change(db, "folder", folder, "delete", device, ts, 1)
    _rmdirs(root, folder)
    return {"status": "applied", "ver": 1, "seq": seq}


def _restore_rows(db, root, rows, device):
    ts, tids, moves = _now(), [], []
    try:
        for r in rows:
            src = root / r["trash_path"]
            if not os.path.lexists(src):
                db.execute("DELETE FROM trash WHERE id=?", (r["id"],))
                continue
            rel = r["orig_path"]
            stem, ext = os.path.splitext(rel)
            n, dest = 0, rel
            while os.path.lexists(root / dest) or os.path.lexists(root / unicodedata.normalize("NFD", dest)) \
                    or db.execute("SELECT 1 FROM track_paths WHERE path_nfc=?", (dest,)).fetchone():
                n += 1
                dest = f"{stem} (restaurado{'' if n == 1 else ' ' + str(n)}){ext}"
            (root / dest).parent.mkdir(parents=True, exist_ok=True)
            os.replace(src, root / dest)
            moves.append((src, root / dest))
            st = os.stat(root / dest)
            tid = r["track_id"]
            if tid:
                if db.execute("SELECT 1 FROM tracks WHERE id=?", (tid,)).fetchone():
                    db.execute("UPDATE tracks SET deleted_at=NULL WHERE id=?", (tid,))
                else:
                    db.execute("INSERT INTO tracks(id,size,mtime_ns) VALUES (?,?,?)", (tid, st.st_size, st.st_mtime_ns))
                prim = db.execute("SELECT 1 FROM track_paths WHERE track_id=? AND is_primary=1", (tid,)).fetchone()
            db.execute("INSERT INTO track_paths(path_nfc,track_id,is_primary,size,mtime_ns,inode) VALUES (?,?,?,?,?,?)",
                       (dest, tid, 0 if (tid is None or prim) else 1, st.st_size, st.st_mtime_ns, st.st_ino))
            db.execute("DELETE FROM trash WHERE id=?", (r["id"],))
            if tid and tid not in tids:
                tids.append(tid)
    except Exception:
        _undo(moves)
        raise
    for tid in tids:
        L.add_change(db, "track", tid, "upsert", device, ts)
    return tids


def op_track_restore(db, device, op):
    rows = db.execute("SELECT * FROM trash WHERE track_id=? AND group_key IS NULL ORDER BY id", (op["entity_id"],)).fetchall()
    if not rows:
        rows = db.execute("SELECT * FROM trash WHERE track_id=? ORDER BY id", (op["entity_id"],)).fetchall()
    if not rows:
        return {"status": "merged", "value": None}
    _restore_rows(db, _root(), rows, device)
    return {"status": "applied", "ver": 1, "seq": _last_seq(db)}


def op_folder_restore(db, device, op):
    folder = _rel(_root(), op["entity_id"])
    rows = db.execute("SELECT * FROM trash WHERE group_key=? ORDER BY id", (folder,)).fetchall()
    if not rows:
        return {"status": "merged", "value": None}
    _restore_rows(db, _root(), rows, device)
    return {"status": "applied", "ver": 1, "seq": _last_seq(db)}


def _move_track(db, root, device, tid, dst, src_rel=None):
    t = db.execute("SELECT deleted_at FROM tracks WHERE id=?", (tid,)).fetchone()
    if t is None or t["deleted_at"] is not None:
        raise ValueError("not_found")
    if src_rel is None:
        row = db.execute("SELECT * FROM track_paths WHERE track_id=? ORDER BY is_primary DESC, path_nfc",
                         (tid,)).fetchone()
    else:
        row = db.execute("SELECT * FROM track_paths WHERE track_id=? AND path_nfc=?", (tid, L.nfc(src_rel))).fetchone()
    if row is None:
        raise ValueError("not_found")
    if row["path_nfc"] == dst:
        return {"status": "merged", "value": dst}
    if os.path.lexists(root / dst) or os.path.lexists(root / unicodedata.normalize("NFD", dst)) \
            or db.execute("SELECT 1 FROM track_paths WHERE path_nfc=?", (dst,)).fetchone():
        raise ValueError("path_exists")
    src = _disk(root, row["path_nfc"])
    if not os.path.lexists(src):
        raise ValueError("not_found")
    (root / dst).parent.mkdir(parents=True, exist_ok=True)
    os.replace(src, root / dst)
    db.execute("UPDATE track_paths SET path_nfc=? WHERE path_nfc=?", (dst, row["path_nfc"]))
    _rmdirs(root, os.path.dirname(row["path_nfc"]))
    seq = L.add_change(db, "track", tid, "upsert", device, _now())
    return {"status": "applied", "ver": 1, "seq": seq, "value": dst}


def op_track_move(db, device, op):
    root = _root()
    p = op["payload"]
    dst = _audio_rel(root, _need(p, "path", str))
    return _move_track(db, root, device, op["entity_id"], dst, p.get("from") if isinstance(p.get("from"), str) else None)


def op_track_rename(db, device, op):
    root = _root()
    p = op["payload"]
    name = _need(p, "name", str)
    if "/" in name or "\\" in name:
        raise ValueError("bad_name")
    src = p.get("from") if isinstance(p.get("from"), str) else None
    if src is None:
        row = db.execute("SELECT path_nfc FROM track_paths WHERE track_id=? ORDER BY is_primary DESC, path_nfc",
                         (op["entity_id"],)).fetchone()
        if row is None:
            raise ValueError("not_found")
        src = row["path_nfc"]
    folder = os.path.dirname(src)
    dst = _audio_rel(root, f"{folder}/{name}" if folder else name)
    return _move_track(db, root, device, op["entity_id"], dst, src)


def op_folder_rename(db, device, op):
    root = _root()
    old, new = _rel(root, op["entity_id"]), _rel(root, _need(op["payload"], "path", str))
    if old == new:
        return {"status": "merged", "value": new}
    if new.startswith(old + "/"):
        raise ValueError("bad_path")
    src = _disk(root, old)
    if not src.is_dir():
        raise ValueError("not_found")
    if os.path.lexists(root / new) or db.execute("SELECT 1 FROM track_paths WHERE substr(path_nfc,1,?)=?",
                                                 (len(new) + 1, new + "/")).fetchone():
        raise ValueError("path_exists")
    (root / new).parent.mkdir(parents=True, exist_ok=True)
    os.replace(src, root / new)
    ts = _now()
    tids = [r["track_id"] for r in db.execute(
        "SELECT DISTINCT track_id FROM track_paths WHERE substr(path_nfc,1,?)=? AND track_id IS NOT NULL",
        (len(old) + 1, old + "/"))]
    db.execute("UPDATE track_paths SET path_nfc=? || substr(path_nfc,?) WHERE substr(path_nfc,1,?)=?",
               (new, len(old) + 1, len(old) + 1, old + "/"))
    # folder labels follow the folder (exact path and sub-folders)
    db.execute("UPDATE fields SET id=? || substr(id,?) WHERE scope='folder' AND (id=? OR substr(id,1,?)=?)",
               (new, len(old) + 1, old, len(old) + 1, old + "/"))
    for tid in tids:
        L.add_change(db, "track", tid, "upsert", device, ts)
    L.add_change(db, "folder", old, "delete", device, ts, 1)
    seq = L.add_change(db, "folder", new, "upsert", device, ts, 1, {"path": new, "renamed_from": old})
    _rmdirs(root, os.path.dirname(old))
    return {"status": "applied", "ver": 1, "seq": seq, "value": new}


def purge_trash(db, root, days=None, now=None):
    """Delete trash entries older than `days` (default 30, WAVE_TRASH_DAYS). The only place files are removed."""
    days = TRASH_DAYS if days is None else days
    cutoff = (time.time() if now is None else now) - days * 86400
    root, n = Path(root), 0
    with L.Tx(db):
        rows = db.execute("SELECT * FROM trash WHERE ts<?", (cutoff,)).fetchall()
        for r in rows:
            try:
                (root / r["trash_path"]).unlink()
            except FileNotFoundError:
                pass
            db.execute("DELETE FROM trash WHERE id=?", (r["id"],))
            n += 1
    for d in (root / TRASH_DIR).glob("*") if (root / TRASH_DIR).is_dir() else []:
        try:
            d.rmdir()
        except OSError:
            pass
    return n


OPS = {
    "like.set": op_like_set,
    "hidden.set": op_hidden_set,
    "folder.label.set": op_folder_label,
    "order.set": op_order_set,
    "playlist.create": op_playlist_create,
    "playlist.rename": op_playlist_rename,
    "playlist.delete": op_playlist_delete,
    "playlist.items": op_playlist_items,
    "track.delete": op_track_delete,
    "track.path.delete": op_track_path_delete,
    "track.restore": op_track_restore,
    "track.rename": op_track_rename,
    "track.move": op_track_move,
    "folder.delete": op_folder_delete,
    "folder.restore": op_folder_restore,
    "folder.rename": op_folder_rename,
}


def apply_op(db_path_or_db, device, op):
    """Apply one op in its own transaction; returns the result dict (None if it crashed: client retries)."""
    db = db_path_or_db
    op_id = op.get("op_id") if isinstance(op, dict) else None
    if not isinstance(op_id, str) or not op_id:
        return {"op_id": op_id, "status": "conflict", "error": "invalid_op"}
    try:
        with L.Tx(db):
            seen = db.execute("SELECT result FROM ops_seen WHERE op_id=?", (op_id,)).fetchone()
            if seen:
                return {**json.loads(seen["result"]), "duplicate": True}
            res = _run(db, device, op)
            res["op_id"] = op_id
            db.execute("INSERT INTO ops_seen(op_id,device_id,result,ts) VALUES (?,?,?,?)",
                       (op_id, device, json.dumps(res), _now()))
            return res
    except Exception:
        log.exception("push op failed %s", op_id)
        return None


def _run(db, device, op):
    fn = OPS.get(op.get("type"))
    if fn is None or not isinstance(op.get("entity_id"), str) or not op["entity_id"] \
            or not isinstance(op.get("payload", {}), dict):
        return {"status": "conflict", "error": "invalid_op"}
    op.setdefault("payload", {})
    seq_no = op.get("client_seq")
    if seq_no is not None:
        if not isinstance(seq_no, int) or isinstance(seq_no, bool):
            return {"status": "conflict", "error": "invalid_op"}
        row = db.execute("SELECT last_seq FROM device_seq WHERE device_id=?", (device,)).fetchone()
        if row and seq_no <= row["last_seq"]:
            return {"status": "conflict", "error": "stale_client_seq", "current": _current(db, op)}
    db.execute("SAVEPOINT op")
    try:
        res = fn(db, device, op)
    except ValueError as e:
        db.execute("ROLLBACK TO op")
        db.execute("RELEASE op")
        return {"status": "conflict", "error": str(e) or "invalid_op"}
    db.execute("RELEASE op")
    if seq_no is not None:
        db.execute("INSERT OR REPLACE INTO device_seq(device_id,last_seq) VALUES (?,?)", (device, seq_no))
    return res


def _current(db, op):
    t, eid = op["type"], op["entity_id"]
    if t == "like.set":
        r = db.execute("SELECT liked, ver FROM likes WHERE track_id=?", (eid,)).fetchone()
        return {"liked": bool(r["liked"]), "ver": r["ver"]} if r else {"liked": False, "ver": 0}
    return None


def register_push(app, db_path, root=None):
    _ctx["root"] = root
    @app.post("/api/sync/push")
    def sync_push():
        body = request.get_json(silent=True)
        if not isinstance(body, dict) or not isinstance(body.get("ops"), list):
            return jsonify(error="bad_request"), 400
        if len(body["ops"]) > 1000:
            return jsonify(error="too_large"), 413
        device = getattr(g, "wave_device", None) or str(body.get("device_id") or "unknown")
        db = L.connect(db_path)
        try:
            results = []
            for op in body["ops"]:
                r = apply_op(db, device, op)
                if r is not None:  # crashed ops are omitted so the client keeps and retries them
                    results.append(r)
        finally:
            db.close()
        return jsonify(results=results)
