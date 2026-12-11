import multiprocessing
import os
import tempfile
import threading
import time
import unicodedata
import unittest
from pathlib import Path

from flask import Flask

import library_db as L
from auth import register_auth


def _writer(db_path, n, q):
    db = L.connect(db_path)
    seqs = []
    for i in range(n):
        with L.Tx(db):
            seqs.append(L.add_change(db, "track", f"p{os.getpid()}-{i}", "upsert"))
    q.put(seqs)


class Base(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.base = Path(self.tmp.name)
        self.lib = self.base / "downloads"
        self.lib.mkdir()
        self.app = Flask(__name__)
        self.store = store = register_auth(self.app, self.base, enforce=True)
        self.db_path = L.register_sync(self.app, self.base, self.lib, start_background=False)
        self.h = {"Authorization": "Bearer " + store.enroll(store.new_code(), "t")[1]}
        self.c = self.app.test_client()
        self.db = L.connect(self.db_path)

    def tearDown(self):
        self.db.close()
        self.tmp.cleanup()

    def put(self, rel, data=b"x"):
        p = self.lib / rel
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_bytes(data)
        return p

    def cycle(self):
        return L.run_cycle(self.db_path, self.lib, settle=0)

    def changes(self, since=0, **q):
        qs = "&".join(f"{k}={v}" for k, v in {"since": since, **q}.items())
        return self.c.get("/api/sync/changes?" + qs, headers=self.h)


class WriteConcurrency(Base):
    def test_four_processes_no_duplicate_cursors(self):
        q = multiprocessing.Queue()
        ps = [multiprocessing.Process(target=_writer, args=(self.db_path, 50, q)) for _ in range(4)]
        [p.start() for p in ps]
        seqs = [s for _ in ps for s in q.get(timeout=60)]
        [p.join() for p in ps]
        self.assertEqual(len(seqs), 200)
        self.assertEqual(len(set(seqs)), 200)
        mode = self.db.execute("PRAGMA journal_mode").fetchone()[0]
        self.assertEqual(mode, "wal")


class Hashing(Base):
    def test_changes_respond_while_hashing(self):
        self.put("a/big.mp3", b"big")
        started, release = threading.Event(), threading.Event()
        orig = L.hash_file

        def slow(path, *a, **k):
            started.set()
            release.wait(10)
            return orig(path, *a, **k)

        L.hash_file = slow
        try:
            t = threading.Thread(target=self.cycle)
            t.start()
            self.assertTrue(started.wait(5))
            t0 = time.time()
            r = self.changes()
            self.assertEqual(r.status_code, 200)
            self.assertLess(time.time() - t0, 1)
            self.assertEqual(r.json["changes"], [])
            release.set()
            t.join(10)
        finally:
            L.hash_file = orig
        self.assertEqual(len(self.changes().json["changes"]), 1)

    def test_unchanged_files_are_not_rehashed(self):
        self.put("a.mp3", b"one")
        self.cycle()
        calls = []
        orig = L.hash_file
        L.hash_file = lambda *a, **k: calls.append(1) or orig(*a, **k)
        try:
            self.cycle()
        finally:
            L.hash_file = orig
        self.assertEqual(calls, [])

    def test_leader_election_with_flock(self):
        lock = self.base / "background.lock"
        w1 = L.BackgroundWorker(self.db_path, self.lib, lock)
        w2 = L.BackgroundWorker(self.db_path, self.lib, lock)
        self.assertTrue(w1.try_acquire())
        self.assertFalse(w2.try_acquire())
        w1.stop()
        self.assertTrue(w2.try_acquire())
        w2.stop()


class Identity(Base):
    def test_same_content_two_folders_is_one_track(self):
        self.put("A/song.mp3", b"same")
        self.put("B/copy.mp3", b"same")
        self.cycle()
        ch = self.changes().json["changes"]
        self.assertEqual(len({c["id"] for c in ch}), 1)
        data = ch[-1]["data"]
        self.assertEqual(sorted(data["aliases"]), ["A/song.mp3", "B/copy.mp3"])
        self.assertEqual(len(data["sha256"]), 64)
        self.assertEqual(self.db.execute("SELECT COUNT(*) FROM tracks").fetchone()[0], 1)

    def test_nfd_path_stored_as_nfc(self):
        name = unicodedata.normalize("NFD", "Canción/Él.mp3")
        self.put(name, b"nfd")
        self.cycle()
        data = self.changes().json["changes"][-1]["data"]
        self.assertEqual(data["path"], unicodedata.normalize("NFC", "Canción/Él.mp3"))
        # rescanning must not duplicate the alias nor emit new changes
        n = len(self.changes().json["changes"])
        self.cycle()
        self.assertEqual(len(self.changes().json["changes"]), n)
        self.assertEqual(self.db.execute("SELECT COUNT(*) FROM track_paths").fetchone()[0], 1)

    def test_primary_promoted_when_alias_removed(self):
        a = self.put("A/s.mp3", b"same")
        self.put("B/s.mp3", b"same")
        self.cycle()
        a.unlink()
        self.cycle()
        last = self.changes().json["changes"][-1]
        self.assertEqual(last["op"], "upsert")
        self.assertEqual(last["data"]["path"], "B/s.mp3")


class ExternalScanner(Base):
    def test_new_file_in_downloads_appears_in_changes(self):
        self.assertEqual(self.changes().json["changes"], [])
        self.put("Playlist/new.mp3", b"fresh")
        self.cycle()
        ch = self.changes().json["changes"]
        self.assertEqual(len(ch), 1)
        self.assertEqual((ch[0]["entity"], ch[0]["op"], ch[0]["device_id"]), ("track", "upsert", "server"))
        self.assertEqual(ch[0]["data"]["path"], "Playlist/new.mp3")

    def test_ignores_hidden_trash_and_non_audio(self):
        self.put(".wave-trash/x.mp3", b"t")
        self.put("notes.txt", b"t")
        self.put(".hidden.mp3", b"t")
        self.cycle()
        self.assertEqual(self.changes().json["changes"], [])

    def test_recent_files_wait_for_settle(self):
        self.put("w.mp3", b"writing")
        L.run_cycle(self.db_path, self.lib, settle=60)
        self.assertEqual(self.changes().json["changes"], [])

    def test_modified_file_becomes_new_track(self):
        p = self.put("m.mp3", b"v1")
        self.cycle()
        p.write_bytes(b"version-two")
        self.cycle()
        ch = self.changes().json["changes"]
        self.assertEqual(len([c for c in ch if c["op"] == "delete"]), 1)
        self.assertEqual(ch[-1]["op"], "upsert")


class ChangesEndpoint(Base):
    def test_requires_token(self):
        self.assertEqual(self.c.get("/api/sync/changes").status_code, 401)

    def test_pagination(self):
        for i in range(5):
            self.put(f"t{i}.mp3", bytes([i]) * 10)
        self.cycle()
        seen, since, pages = [], 0, 0
        while True:
            body = self.changes(since, limit=2).json
            pages += 1
            seen += [c["seq"] for c in body["changes"]]
            since = body["next"]
            if not body["has_more"]:
                break
        self.assertEqual(pages, 3)
        self.assertEqual(seen, sorted(set(seen)))
        self.assertEqual(len(seen), 5)
        empty = self.changes(since).json
        self.assertEqual(empty, {"changes": [], "next": since, "has_more": False})

    def test_delete_emits_tombstone_and_hides_stale_upsert(self):
        p = self.put("gone.mp3", b"bye")
        self.cycle()
        cursor = self.changes().json["next"]
        p.unlink()
        self.cycle()
        body = self.changes(cursor).json
        self.assertEqual([(c["entity"], c["op"]) for c in body["changes"]], [("track", "delete")])
        self.assertNotIn("data", body["changes"][0])
        # a fresh client replaying from 0 must not see a ghost upsert
        full = self.changes(0).json["changes"]
        self.assertEqual([c["op"] for c in full], ["delete"])

    def test_expired_cursor_410_and_full_resync(self):
        p = self.put("old.mp3", b"old")
        self.cycle()
        stale = self.changes().json["next"]
        p.unlink()
        self.cycle()
        self.put("keep.mp3", b"keep")
        self.cycle()
        L.purge_tombstones(self.db, now=time.time() + 91 * 86400)
        r = self.changes(stale)
        self.assertEqual(r.status_code, 410)
        self.assertEqual(r.json, {"error": "resync_required"})
        full = self.changes(0)
        self.assertEqual(full.status_code, 200)
        self.assertEqual([c["data"]["path"] for c in full.json["changes"] if "data" in c], ["keep.mp3"])

    def test_cursor_from_the_future_is_410(self):
        self.assertEqual(self.changes(999).status_code, 410)

    def test_bad_params(self):
        self.assertEqual(self.c.get("/api/sync/changes?since=abc", headers=self.h).status_code, 400)
        self.assertEqual(self.c.get("/api/sync/changes?since=-1", headers=self.h).status_code, 400)


if __name__ == "__main__":
    unittest.main()
