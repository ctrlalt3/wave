#!/usr/bin/env python3
"""Import the legacy JSON state into the library index (D14). Idempotent; `--dry-run` writes nothing.

Imports: play_stats.json (likes, play counters), downloads/.wave-library.json (hidden, order),
.wave-cloud/aliases.json (old path -> new path, used to resolve the other sources) and playlists/<user>/*.json.
Every change goes through the push ops with deterministic op_ids, so a second run (or a run after a sync
client changed a like) applies nothing. Before writing, the sources and the database are copied to
`migration-backup/<date>/`. `.wave-cloud/blobs/` (undo versions) and sources.json are left untouched.
"""
import argparse
import hashlib
import json
import os
import shutil
import sqlite3
import sys
import tempfile
import time
from pathlib import Path

import library_compat as C
import library_db as L
import library_ops as O

DEVICE = "migration"


def _json(path, default):
    try:
        value = json.loads(Path(path).read_text())
        return value if isinstance(value, type(default)) else default
    except (OSError, ValueError):
        return default


def _canonical(aliases, path):
    seen = set()
    while path in aliases and path not in seen:
        seen.add(path)
        path = aliases[path]
    return path


def build_plan(db, base, root):
    """Return (ops, report). Pure read of the sources and of the index (paths must already be hashed)."""
    aliases = _json(base / ".wave-cloud" / "aliases.json", {})
    stats = _json(base / "play_stats.json", {})
    state = _json(root / ".wave-library.json", {})
    report = {"likes": 0, "plays": 0, "hidden": 0, "order_items": 0, "playlists": 0, "playlist_items": 0,
              "unresolved": []}
    ops, plays = [], {}

    def resolve(path, what):
        if not isinstance(path, str):
            return None
        tid = C.track_id(db, _canonical(aliases, path)) or C.track_id(db, path)
        if tid is None:
            report["unresolved"].append(f"{what}: {path}")
        return tid

    liked = set()
    for path, entry in stats.items():
        if isinstance(entry, int):
            entry = {"count": entry}
        if not isinstance(entry, dict):
            continue
        count, last = int(entry.get("count") or 0), float(entry.get("last") or 0)
        if entry.get("liked") or count:
            tid = resolve(path, "stats")
            if tid is None:
                continue
            if entry.get("liked") and tid not in liked:
                liked.add(tid)
                ops.append(C.make_op("like.set", tid, {"liked": True}, "mig:like:" + tid))
            if count:
                c, l = plays.get(tid, (0, 0))
                plays[tid] = (c + count, max(l, last))
    report["likes"], report["plays"] = len(liked), len(plays)

    hidden = set()
    for path in state.get("hidden", []) if isinstance(state.get("hidden"), list) else []:
        tid = resolve(path, "hidden")
        if tid and tid not in hidden:
            hidden.add(tid)
            ops.append(C.make_op("hidden.set", tid, {"hidden": True}, "mig:hidden:" + tid))
    report["hidden"] = len(hidden)

    orders = state.get("orders", {}) if isinstance(state.get("orders"), dict) else {}
    for scope, paths in sorted(orders.items()):
        tids = []
        for p in paths if isinstance(paths, list) else []:
            tid = resolve(p, "order " + scope)
            if tid and tid not in tids:
                tids.append(tid)
        for tid, key in zip(tids, C.spread_keys(len(tids))):
            ops.append(C.make_op("order.set", scope, {"item_id": tid, "key": key}, f"mig:order:{scope}:{tid}"))
        report["order_items"] += len(tids)

    used = set()
    pdir = base / "playlists"
    for user_dir in sorted(p for p in pdir.glob("*") if p.is_dir()) if pdir.is_dir() else []:
        for f in sorted(user_dir.glob("*.json")):
            data = _json(f, {})
            pid = data.get("index_id") or (f.stem if f.stem not in used else f"{f.stem}-{user_dir.name}")
            used.add(pid)
            tids = []
            for p in data.get("tracks", []) if isinstance(data.get("tracks"), list) else []:
                tid = resolve(p, "playlist " + pid)
                if tid and tid not in tids:
                    tids.append(tid)
            ops.append(C.make_op("playlist.create", pid, {"name": str(data.get("name") or f.stem)}, "mig:pl:" + pid))
            if tids:
                digest = hashlib.sha1("\n".join(tids).encode()).hexdigest()[:16]
                items = [{"track_id": t, "key": k} for t, k in zip(tids, C.spread_keys(len(tids)))]
                ops.append(C.make_op("playlist.items", pid, {"add": items}, f"mig:pli:{pid}:{digest}"))
            report["playlists"] += 1
            report["playlist_items"] += len(tids)
    return ops, report, plays


def apply_plan(db, ops, plays):
    """Apply ops not yet seen. Returns (applied, already). Play counters only fill missing rows."""
    applied = already = 0
    for op in ops:
        r = O.apply_op(db, DEVICE, op)
        if r is None:
            raise RuntimeError("op failed: " + op["op_id"])
        if r.get("duplicate"):
            already += 1
        else:
            applied += 1
    with L.Tx(db):
        for tid, (count, last) in plays.items():
            cur = db.execute("INSERT OR IGNORE INTO fields(scope,id,field,value,ver,ts) VALUES ('plays',?,'stats',?,1,?)",
                             (tid, json.dumps({"count": count, "last": last}), time.time()))
            applied += cur.rowcount
            already += 1 - cur.rowcount
    return applied, already


def backup(base, root, db_path):
    dest = base / "migration-backup" / time.strftime("%Y%m%d-%H%M%S")
    dest.mkdir(parents=True, exist_ok=False)
    for src, rel in ((base / "play_stats.json", "play_stats.json"), (root / ".wave-library.json", "wave-library.json"),
                     (base / ".wave-cloud" / "aliases.json", "aliases.json")):
        if src.is_file():
            shutil.copy2(src, dest / rel)
    if (base / "playlists").is_dir():
        shutil.copytree(base / "playlists", dest / "playlists")
    if db_path.is_file():
        src, out = sqlite3.connect(str(db_path)), sqlite3.connect(str(dest / "library.db"))
        try:
            src.backup(out)
        finally:
            src.close()
            out.close()
    return dest


def run(base, dry_run=False, hash_library=True):
    base = Path(base).resolve()
    root = base / "downloads"
    db_path = Path(os.environ.get("WAVE_LIBRARY_DB") or base / "library.db")
    work = db_path
    tmp = None
    if dry_run:  # the whole run happens on a throwaway copy of the database
        tmp = tempfile.TemporaryDirectory()
        work = Path(tmp.name) / "library.db"
        if db_path.is_file():
            src, out = sqlite3.connect(str(db_path)), sqlite3.connect(str(work))
            src.backup(out)
            src.close()
            out.close()
    try:
        L.init_db(work)
        if hash_library:
            # Hashing is a read of the audio plus index rows that the background worker would add anyway.
            L.run_cycle(work, root, settle=0)
        db = L.connect(work)
        try:
            ops, report, plays = build_plan(db, base, root)
            pending = sum(1 for o in ops if not db.execute("SELECT 1 FROM ops_seen WHERE op_id=?", (o["op_id"],)).fetchone())
            pending += sum(1 for t in plays if not db.execute(
                "SELECT 1 FROM fields WHERE scope='plays' AND id=? AND field='stats'", (t,)).fetchone())
            report["pending_ops"] = pending
            report["backup"] = None
            if not dry_run and pending:
                report["backup"] = str(backup(base, root, db_path))
            applied, already = apply_plan(db, ops, plays)
            report.update(applied=applied, already_done=already, dry_run=dry_run)
        finally:
            db.close()
    finally:
        if tmp:
            tmp.cleanup()
    return report


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--base", default=os.environ.get("WAVE_BASE_DIR") or Path(__file__).parent,
                    help="data directory (default: WAVE_BASE_DIR or this repo)")
    ap.add_argument("--dry-run", action="store_true", help="report what would change; nothing is written")
    args = ap.parse_args(argv)
    report = run(args.base, args.dry_run)
    unresolved = report.pop("unresolved")
    print(json.dumps(report, indent=2))
    if unresolved:
        print(f"{len(unresolved)} entries without a track in the index (kept in the legacy files):", file=sys.stderr)
        for line in unresolved[:20]:
            print("  " + line, file=sys.stderr)
    return 0


if __name__ == "__main__":
    sys.exit(main())
