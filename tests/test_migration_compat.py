import json
import threading
import unittest

from flask import Flask

import library_db as L
import library_compat as C
import migrate_library as M
from cloud_api import register_cloud_api
from desktop_api import register_desktop_api
from tests.test_library_sync import Base


class Sample:
    """A legacy data directory (copy of data, never the real one)."""

    def build(self):
        self.put("House/a.mp3", b"aaa")
        self.put("House/b.mp3", b"bbb")
        self.put("Techno/c.mp3", b"ccc")
        self.put("Techno/dup.mp3", b"aaa")  # same content as House/a.mp3
        (self.base / "play_stats.json").write_text(json.dumps({
            "House/a.mp3": {"liked": True, "count": 3, "last": 5.0},
            "Techno/dup.mp3": {"count": 2, "last": 9.0},
            "House/b.mp3": 7,
            "Gone/missing.mp3": {"liked": True},
        }))
        (self.lib / ".wave-library.json").write_text(json.dumps({
            "hidden": ["House/b.mp3"], "orders": {"Techno": ["Techno/dup.mp3", "Techno/c.mp3"]}}))
        (self.base / ".wave-cloud").mkdir()
        (self.base / ".wave-cloud" / "aliases.json").write_text(json.dumps({"Old/a.mp3": "House/a.mp3"}))
        pl = self.base / "playlists" / "tulo"
        pl.mkdir(parents=True)
        (pl / "mix.json").write_text(json.dumps({"name": "Mix", "tracks": ["House/b.mp3", "Techno/c.mp3", "Nope/x.mp3"]}))


class MigrationTests(Base, Sample):
    def setUp(self):
        super().setUp()
        self.build()

    def snapshot(self):
        return [tuple(r) for r in self.db.execute("SELECT seq,entity,entity_id,op FROM changes ORDER BY seq")]

    def test_dry_run_writes_nothing(self):
        before = self.snapshot()
        r = M.run(self.base, dry_run=True)
        self.assertTrue(r["dry_run"])
        self.assertEqual(r["likes"], 1)
        self.assertGreater(r["pending_ops"], 0)
        self.assertEqual(self.snapshot(), before)
        self.assertFalse((self.base / "migration-backup").exists())
        self.assertEqual(self.db.execute("SELECT COUNT(*) FROM track_paths").fetchone()[0], 0)

    def test_migrates_backs_up_and_is_idempotent(self):
        orig = (self.base / "play_stats.json").read_bytes()
        r = M.run(self.base)
        self.assertEqual((r["likes"], r["hidden"], r["playlists"], r["playlist_items"]), (1, 1, 1, 2))
        self.assertEqual(r["plays"], 2)  # a.mp3+dup share one track (3+2), b.mp3
        self.assertTrue(any("Gone/missing" in u for u in r["unresolved"]))
        backups = list((self.base / "migration-backup").iterdir())
        self.assertEqual(len(backups), 1)
        self.assertEqual((backups[0] / "play_stats.json").read_bytes(), orig)
        self.assertTrue((backups[0] / "playlists" / "tulo" / "mix.json").is_file())
        a = self.db.execute("SELECT track_id FROM track_paths WHERE path_nfc='House/a.mp3'").fetchone()[0]
        self.assertEqual(self.db.execute("SELECT liked FROM likes WHERE track_id=?", (a,)).fetchone()[0], 1)
        self.assertEqual(json.loads(self.db.execute("SELECT value FROM fields WHERE scope='plays' AND id=?", (a,)).fetchone()[0]),
                         {"count": 5, "last": 9.0})
        self.assertEqual(self.db.execute("SELECT COUNT(*) FROM playlist_items WHERE alive=1").fetchone()[0], 2)
        self.assertEqual(self.db.execute("SELECT COUNT(*) FROM fields WHERE scope='order:Techno'").fetchone()[0], 2)
        # sources untouched
        self.assertEqual((self.base / "play_stats.json").read_bytes(), orig)
        seen = self.snapshot()
        again = M.run(self.base)
        self.assertEqual(again["applied"], 0)
        self.assertIsNone(again["backup"])
        self.assertEqual(self.snapshot(), seen)
        self.assertEqual(len(list((self.base / "migration-backup").iterdir())), 1)

    def test_rerun_does_not_resurrect_a_like_removed_by_a_client(self):
        M.run(self.base)
        a = self.db.execute("SELECT track_id FROM track_paths WHERE path_nfc='House/a.mp3'").fetchone()[0]
        self.c.post("/api/sync/push", headers=self.h, json={"device_id": "x", "ops": [
            {"op_id": "u1", "type": "like.set", "entity_id": a, "payload": {"liked": False}}]})
        M.run(self.base)
        self.assertEqual(self.db.execute("SELECT liked FROM likes WHERE track_id=?", (a,)).fetchone()[0], 0)

    def test_alias_resolves_old_path(self):
        (self.base / "play_stats.json").write_text(json.dumps({"Old/a.mp3": {"liked": True}}))
        r = M.run(self.base)
        self.assertEqual(r["likes"], 1)
        self.assertFalse([u for u in r["unresolved"] if u.startswith("stats")])


class CompatTests(Base):
    def setUp(self):
        super().setUp()
        self.put("House/a.mp3", b"aaa")
        self.cycle()
        self.compat = self.app.extensions["wave_compat"]
        self.tid = self.db.execute("SELECT track_id FROM track_paths").fetchone()[0]

    def test_like_writes_to_index_and_sync_unlike_is_visible_to_legacy(self):
        self.assertTrue(self.compat.set_like("House/a.mp3", True))
        self.assertEqual(self.db.execute("SELECT liked FROM likes WHERE track_id=?", (self.tid,)).fetchone()[0], 1)
        self.compat.set_like("House/a.mp3", True)  # idempotent: no second change
        self.assertEqual(len([c for c in self.changes().json["changes"] if c["entity"] == "like"]), 1)
        self.c.post("/api/sync/push", headers=self.h, json={"device_id": "x", "ops": [
            {"op_id": "u1", "type": "like.set", "entity_id": self.tid, "payload": {"liked": False}}]})
        yes, no = self.compat.like_overlay()
        self.assertEqual((yes, no), (set(), {"House/a.mp3"}))
        self.assertFalse(self.compat.effective_like("House/a.mp3", True))

    def test_unresolved_path_falls_back(self):
        self.assertFalse(self.compat.set_like("Nope/x.mp3", True))
        self.assertTrue(self.compat.effective_like("Nope/x.mp3", True))

    def test_hidden_and_order_mirror_and_overlay(self):
        self.put("House/b.mp3", b"bbb")
        self.cycle()
        self.compat.mirror_hidden(["House/a.mp3"], True)
        self.compat.mirror_order("House", ["House/b.mp3", "House/a.mp3"])
        # a sync client hides b and unhides a
        tb = self.db.execute("SELECT track_id FROM track_paths WHERE path_nfc='House/b.mp3'").fetchone()[0]
        self.c.post("/api/sync/push", headers=self.h, json={"device_id": "x", "ops": [
            {"op_id": "h1", "type": "hidden.set", "entity_id": tb, "payload": {"hidden": True}},
            {"op_id": "h2", "type": "hidden.set", "entity_id": self.tid, "payload": {"hidden": False}}]})
        state = self.compat.overlay_state({"hidden": ["House/a.mp3"], "orders": {"House": ["House/a.mp3", "House/b.mp3"]}})
        self.assertEqual(state["hidden"], ["House/b.mp3"])
        self.assertEqual(state["orders"]["House"], ["House/b.mp3", "House/a.mp3"])

    def test_spread_keys_valid_and_sorted(self):
        for n in (1, 2, 50, 1000):
            k = C.spread_keys(n)
            self.assertEqual(k, sorted(set(k)))
            self.assertTrue(all(x[-1] != "0" and set(x) <= set(C.O.DIG) for x in k))
            self.assertLessEqual(max(map(len, k)), 4)


class LegacyEndpointsOverIndex(Base):
    """The real legacy blueprints with the index attached."""

    def setUp(self):
        super().setUp()
        self.put("House/a.mp3", b"aaa")
        self.cycle()
        self.tid = self.db.execute("SELECT track_id FROM track_paths").fetchone()[0]
        register_desktop_api(self.app, self.base)
        self.canonical = register_cloud_api(self.app, self.base, threading.Lock())

    def test_desktop_state_roundtrip_mirrors_to_index(self):
        r = self.c.post("/api/desktop/state", headers=self.h, json={"action": "hidden", "paths": ["House/a.mp3"], "hidden": True})
        self.assertEqual(r.json["hidden"], ["House/a.mp3"])
        row = self.db.execute("SELECT value FROM fields WHERE scope='hidden' AND id=?", (self.tid,)).fetchone()
        self.assertEqual(json.loads(row[0]), True)
        # client unhides through the index; legacy GET reflects it
        self.c.post("/api/sync/push", headers=self.h, json={"device_id": "x", "ops": [
            {"op_id": "h", "type": "hidden.set", "entity_id": self.tid, "payload": {"hidden": False}}]})
        self.assertEqual(self.c.get("/api/desktop/state", headers=self.h).json["hidden"], [])

    def test_cloud_commit_shows_in_index_and_manifest_uses_known_hash(self):
        s = self.c.post("/api/cloud/upload", headers=self.h).json["id"]
        self.c.put("/api/cloud/upload/" + s, headers=self.h, query_string={"path": "House/new.mp3"}, data=b"new!")
        self.assertEqual(self.c.post(f"/api/cloud/upload/{s}/commit", headers=self.h).status_code, 200)
        self.assertEqual(self.db.execute("SELECT COUNT(*) FROM track_paths WHERE path_nfc='House/new.mp3'").fetchone()[0], 1)
        self.cycle()
        m = self.c.get("/api/cloud/manifest", headers=self.h).json
        self.assertEqual({t["path"] for t in m["tracks"]}, {"House/a.mp3", "House/new.mp3"})

    def test_relocate_reaches_index_and_undo_restores(self):
        (self.lib / "House2").mkdir()
        r = self.c.post("/api/cloud/relocate", headers=self.h, json={"track": "House/a.mp3", "folder": "House2"})
        self.assertEqual(r.status_code, 200, r.json)
        paths = {x[0] for x in self.db.execute("SELECT path_nfc FROM track_paths")}
        self.assertIn("House2/a.mp3", paths)
        self.assertEqual(self.db.execute("SELECT COUNT(*) FROM track_paths WHERE path_nfc='House/a.mp3' AND "
                                         "is_primary=1").fetchone()[0], 0)
        self.assertEqual(self.c.post("/api/cloud/undo/" + r.json["id"], headers=self.h).status_code, 200)
        self.assertTrue((self.lib / "House/a.mp3").is_file())
        self.assertEqual(self.db.execute("SELECT COUNT(*) FROM track_paths WHERE path_nfc='House/a.mp3'").fetchone()[0], 1)

    def test_health_lists_deprecated(self):
        self.assertIn("/api/like", self.c.get("/api/health").json["deprecated"])


if __name__ == "__main__":
    unittest.main()
