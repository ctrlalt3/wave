"""Legacy endpoints on top of the library index (D14): likes, hidden/order state and cloud hash lookups.

The old files (`play_stats.json`, `.wave-library.json`) stay as the fallback and keep play counters; every
write is mirrored into the index through the same ops as `/api/sync/push` (device `legacy`), and reads
overlay the index so a like or hide made by a sync client is visible to old clients. Paths that the index
cannot resolve yet (file not hashed) are served from the legacy files alone.
"""
import json
import logging
import uuid
from collections import defaultdict

import library_db as L
import library_ops as O

log = logging.getLogger("wave.compat")
DEVICE = "legacy"
DEPRECATED = ["/api/like", "/api/likes", "/api/desktop/state", "/api/cloud/*"]
_DIG = O.DIG


def spread_keys(n):
    """n increasing fractional keys of fixed width (valid for order.set: base36, never ending in 0)."""
    if n <= 0:
        return []
    width = 1
    while 36 ** width < 4 * (n + 1):
        width += 1
    step = 36 ** width // (n + 1)
    keys = []
    for i in range(1, n + 1):
        v, s = i * step, ""
        for _ in range(width):
            v, d = divmod(v, 36)
            s = _DIG[d] + s
        keys.append(s.rstrip("0"))
    return keys


def make_op(type, entity_id, payload, op_id=None):
    return {"op_id": op_id or uuid.uuid4().hex, "type": type, "entity_id": entity_id, "payload": payload}


def track_id(db, path):
    row = db.execute("SELECT track_id FROM track_paths WHERE path_nfc=?", (L.nfc(path),)).fetchone()
    return row["track_id"] if row else None


def guarded(default=None):
    """A failing index never breaks the legacy endpoint: log and return the default."""
    def wrap(fn):
        def inner(self, *a, **k):
            try:
                return fn(self, *a, **k)
            except Exception:
                log.exception("compat %s failed", fn.__name__)
                return default(*a) if callable(default) else default
        inner.__name__ = fn.__name__
        return inner
    return wrap


class Compat:
    def __init__(self, db_path, root):
        self.db_path, self.root = db_path, root

    def _db(self):
        return L.connect(self.db_path)

    # ── likes ──
    @guarded(lambda path, legacy: bool(legacy))
    def effective_like(self, path, legacy):
        db = self._db()
        try:
            tid = track_id(db, path)
            row = db.execute("SELECT liked FROM likes WHERE track_id=?", (tid,)).fetchone() if tid else None
            return bool(row["liked"]) if row else bool(legacy)
        finally:
            db.close()

    @guarded(False)
    def set_like(self, path, liked):
        db = self._db()
        try:
            tid = track_id(db, path)
            if not tid:
                return False
            row = db.execute("SELECT liked FROM likes WHERE track_id=?", (tid,)).fetchone()
            if bool(row["liked"] if row else 0) != bool(liked):
                O.apply_op(db, DEVICE, make_op("like.set", tid, {"liked": bool(liked)}))
            return True
        finally:
            db.close()

    @guarded(lambda: (set(), set()))
    def like_overlay(self):
        """(paths liked in the index, paths explicitly unliked in the index)."""
        db = self._db()
        try:
            yes, no = set(), set()
            for r in db.execute("SELECT l.liked, p.path_nfc FROM likes l JOIN track_paths p ON p.track_id=l.track_id"):
                (yes if r["liked"] else no).add(r["path_nfc"])
            return yes, no
        finally:
            db.close()

    # ── hidden / order ──
    @guarded()
    def mirror_hidden(self, paths, hidden):
        db = self._db()
        try:
            for p in paths:
                tid = track_id(db, p)
                if not tid:
                    continue
                row = db.execute("SELECT value FROM fields WHERE scope='hidden' AND id=? AND field='hidden'",
                                 (tid,)).fetchone()
                if bool(json.loads(row["value"]) if row else False) != bool(hidden):
                    O.apply_op(db, DEVICE, make_op("hidden.set", tid, {"hidden": bool(hidden)}))
        finally:
            db.close()

    @guarded()
    def mirror_order(self, scope, paths):
        db = self._db()
        try:
            tids = []
            for p in paths:
                tid = track_id(db, p)
                if tid and tid not in tids:
                    tids.append(tid)
            for tid, key in zip(tids, spread_keys(len(tids))):
                row = db.execute("SELECT value FROM fields WHERE scope=? AND id=? AND field='key'",
                                 ("order:" + scope, tid)).fetchone()
                if not row or json.loads(row["value"]) != key:
                    O.apply_op(db, DEVICE, make_op("order.set", scope, {"item_id": tid, "key": key}))
        finally:
            db.close()

    @guarded(lambda state: state)
    def overlay_state(self, state):
        """Merge index hidden/order fields into a legacy `{hidden, orders}` dict."""
        db = self._db()
        try:
            rows = db.execute("SELECT scope, id, field, value FROM fields "
                              "WHERE scope='hidden' OR scope LIKE 'order:%'").fetchall()
            if not rows:
                return state
            paths_of = defaultdict(list)
            for r in db.execute("SELECT track_id, path_nfc FROM track_paths WHERE track_id IS NOT NULL "
                                "ORDER BY is_primary DESC, path_nfc"):
                paths_of[r["track_id"]].append(r["path_nfc"])
        finally:
            db.close()
        hidden, orders, indexed = set(state["hidden"]), {k: list(v) for k, v in state["orders"].items()}, defaultdict(list)
        for r in rows:
            if r["scope"] == "hidden":
                (hidden.update if json.loads(r["value"]) else hidden.difference_update)(paths_of.get(r["id"], []))
            else:
                indexed[r["scope"][6:]].append((json.loads(r["value"]), r["id"]))
        for scope, items in indexed.items():
            legacy = orders.get(scope)
            ordered = []
            for _, tid in sorted(items):
                cand = paths_of.get(tid, [])
                pick = next((p for p in cand if legacy is None or p in legacy), None)
                if pick and pick not in ordered:
                    ordered.append(pick)
            if legacy is not None:
                ordered += [p for p in legacy if p not in ordered]
            orders[scope] = ordered
        return {"hidden": sorted(hidden), "orders": orders}

    # ── playlists ──
    def _pl_ensure(self, db, pid, name):
        row = db.execute("SELECT name, deleted FROM playlists WHERE id=?", (pid,)).fetchone()
        if row is None or row["deleted"]:
            O.apply_op(db, DEVICE, make_op("playlist.create", pid, {"name": name or pid}))
        elif name is not None and row["name"] != name:
            O.apply_op(db, DEVICE, make_op("playlist.rename", pid, {"name": name}))

    def _pl_alive(self, db, pid):
        return db.execute("SELECT track_id, position_key FROM playlist_items WHERE playlist_id=? AND alive=1 "
                          "ORDER BY position_key", (pid,)).fetchall()

    def _pl_tids(self, db, paths):
        tids = []
        for p in paths:
            tid = track_id(db, p)
            if tid and tid not in tids:
                tids.append(tid)
        return tids

    @guarded()
    def pl_mirror_set(self, pid, name, paths):
        """Create/rename the playlist and make its items equal `paths` (resolvable ones, in order)."""
        db = self._db()
        try:
            self._pl_ensure(db, pid, name)
            tids = self._pl_tids(db, paths)
            alive = self._pl_alive(db, pid)
            if [r["track_id"] for r in alive] != tids:
                payload = {"add": [{"track_id": t, "key": k} for t, k in zip(tids, spread_keys(len(tids)))],
                           "remove": [r["track_id"] for r in alive]}
                if payload["add"] or payload["remove"]:
                    O.apply_op(db, DEVICE, make_op("playlist.items", pid, payload))
        finally:
            db.close()

    @guarded()
    def pl_mirror_add(self, pid, name, paths):
        db = self._db()
        try:
            self._pl_ensure(db, pid, name)
            alive = self._pl_alive(db, pid)
            have = {r["track_id"] for r in alive}
            last = alive[-1]["position_key"] if alive else None
            add = []
            for t in self._pl_tids(db, paths):
                if t not in have:
                    last = O.key_between(last, None)
                    add.append({"track_id": t, "key": last})
            if add:
                O.apply_op(db, DEVICE, make_op("playlist.items", pid, {"add": add}))
        finally:
            db.close()

    @guarded()
    def pl_mirror_remove(self, pid, paths):
        db = self._db()
        try:
            if db.execute("SELECT 1 FROM playlists WHERE id=? AND deleted=0", (pid,)).fetchone() is None:
                return
            have = {r["track_id"] for r in self._pl_alive(db, pid)}
            rem = [t for t in self._pl_tids(db, paths) if t in have]
            if rem:
                O.apply_op(db, DEVICE, make_op("playlist.items", pid, {"remove": rem}))
        finally:
            db.close()

    @guarded()
    def pl_mirror_delete(self, pid):
        db = self._db()
        try:
            O.apply_op(db, DEVICE, make_op("playlist.delete", pid, {}))
        finally:
            db.close()

    @guarded(lambda pid, data: data)
    def pl_overlay(self, pid, data):
        """Legacy playlist dict with the index applied. None if the index deleted it; `data` None = index-only."""
        db = self._db()
        try:
            pl = db.execute("SELECT name, deleted, ts FROM playlists WHERE id=?", (pid,)).fetchone()
            if pl is None:
                return data
            if pl["deleted"]:
                return None
            items = db.execute("SELECT track_id, alive FROM playlist_items WHERE playlist_id=? "
                               "ORDER BY position_key", (pid,)).fetchall()
            paths_of = defaultdict(list)
            for i in items:
                for r in db.execute("SELECT path_nfc FROM track_paths WHERE track_id=? "
                                    "ORDER BY is_primary DESC, path_nfc", (i["track_id"],)):
                    paths_of[i["track_id"]].append(r["path_nfc"])
            legacy = list((data or {}).get("tracks", []))
            tid_of = {p: track_id(db, p) for p in legacy}
        finally:
            db.close()
        legacy_set, tracks = set(legacy), []
        for i in items:
            if i["alive"]:
                cand = paths_of.get(i["track_id"], [])
                pick = next((p for p in cand if p in legacy_set), cand[0] if cand else None)
                if pick and pick not in tracks:
                    tracks.append(pick)
        alive = {i["track_id"] for i in items if i["alive"]}
        dead = {i["track_id"] for i in items if not i["alive"]}
        for p in legacy:
            t = tid_of.get(p)
            if p not in tracks and t not in alive and t not in dead:
                tracks.append(p)
        base = dict(data) if data else {"created": None, "updated": pl["ts"]}
        base["name"] = pl["name"] or base.get("name") or pid
        base["tracks"] = tracks
        return base

    @guarded(list)
    def pl_index_ids(self):
        """(id, deleted) of every playlist in the index."""
        db = self._db()
        try:
            return [(r["id"], bool(r["deleted"])) for r in db.execute("SELECT id, deleted FROM playlists")]
        finally:
            db.close()

    # ── cloud ──
    @guarded()
    def known_hash(self, path, signature):
        """Hash already in the index for an unchanged file (size, mtime_ns, inode); saves rehashing."""
        db = self._db()
        try:
            r = db.execute("SELECT track_id, size, mtime_ns, inode FROM track_paths WHERE path_nfc=?",
                           (L.nfc(path),)).fetchone()
            if r and r["track_id"] and [r["size"], r["mtime_ns"], r["inode"]] == list(signature):
                return r["track_id"]
        finally:
            db.close()
        return None

    @guarded()
    def rescan(self):
        """Make a cloud write visible in the index right away (stat-only; hashing stays in the worker)."""
        db = self._db()
        try:
            L.scan_library(db, self.root, settle=0)
        finally:
            db.close()

