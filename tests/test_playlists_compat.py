import os
import unittest
from pathlib import Path

from tests.appenv import wave_app, BASE, LIBRARY
import library_db as L

app = wave_app.app


class PlaylistCompat(unittest.TestCase):
    n = 0

    def setUp(self):
        self.c = app.test_client()
        self.compat = app.extensions["wave_compat"]
        self.db = L.connect(self.compat.db_path)
        PlaylistCompat.n += 1
        store = app.extensions["wave_auth"]
        self.h = {"Authorization": "Bearer " + store.enroll(store.new_code(), "t")[1]}
        self.tag = f"pc{PlaylistCompat.n}"
        self.paths = []
        for i in range(3):
            rel = f"{self.tag}/s{i}.mp3"
            p = LIBRARY / rel
            p.parent.mkdir(parents=True, exist_ok=True)
            p.write_bytes(os.urandom(64))
            self.paths.append(rel)
        L.run_cycle(self.compat.db_path, LIBRARY, settle=0)
        self.tid = {r["path_nfc"]: r["track_id"] for r in self.db.execute("SELECT path_nfc, track_id FROM track_paths")}

    def tearDown(self):
        self.db.close()

    def alive(self, pid):
        return [r["track_id"] for r in self.db.execute(
            "SELECT track_id FROM playlist_items WHERE playlist_id=? AND alive=1 ORDER BY position_key", (pid,))]

    def make(self, tracks):
        r = self.c.post("/api/playlists/u", json={"name": self.tag, "tracks": tracks})
        return r.json["id"]

    def test_writes_are_mirrored_to_the_index(self):
        a, b, c = self.paths
        pid = self.make([a, b])
        self.assertEqual(self.alive(pid), [self.tid[a], self.tid[b]])
        self.c.post(f"/api/playlists/u/{pid}/add", json={"tracks": [c, a]})
        self.assertEqual(self.alive(pid), [self.tid[a], self.tid[b], self.tid[c]])
        self.c.post(f"/api/playlists/u/{pid}/remove", json={"tracks": [b]})
        self.assertEqual(self.alive(pid), [self.tid[a], self.tid[c]])
        self.c.put(f"/api/playlists/u/{pid}", json={"name": "Nuevo", "tracks": [c, a]})
        self.assertEqual(self.alive(pid), [self.tid[c], self.tid[a]])
        self.assertEqual(self.db.execute("SELECT name FROM playlists WHERE id=?", (pid,)).fetchone()[0], "Nuevo")
        self.assertEqual(self.c.get(f"/api/playlists/u/{pid}").json["tracks"], [c, a])
        self.c.delete(f"/api/playlists/u/{pid}")
        self.assertEqual(self.db.execute("SELECT deleted FROM playlists WHERE id=?", (pid,)).fetchone()[0], 1)
        self.assertEqual(self.c.get(f"/api/playlists/u/{pid}").status_code, 404)

    def test_sync_client_edits_are_visible_to_legacy_reads(self):
        a, b, c = self.paths
        pid = self.make([a, b])
        push = lambda ops: app.test_client().post("/api/sync/push", headers=self.h, json={"device_id": "x", "ops": ops})
        push([{"op_id": f"{self.tag}r", "type": "playlist.items", "entity_id": pid, "payload": {"remove": [self.tid[a]]}},
              {"op_id": f"{self.tag}a", "type": "playlist.items", "entity_id": pid,
               "payload": {"add": [{"track_id": self.tid[c], "key": "zz"}]}}])
        self.assertEqual(self.c.get(f"/api/playlists/u/{pid}").json["tracks"], [b, c])
        listed = {p["id"]: p for p in self.c.get("/api/playlists/u").json}
        self.assertEqual(listed[pid]["count"], 2)
        # a legacy edit on top starts from the overlaid state
        self.c.post(f"/api/playlists/u/{pid}/add", json={"tracks": [a]})
        self.assertEqual(self.c.get(f"/api/playlists/u/{pid}").json["tracks"], [b, c, a])

    def test_index_only_playlist_and_remote_delete(self):
        a, b, _ = self.paths
        pid = f"{self.tag}-idx"
        ops = [{"op_id": f"{pid}1", "type": "playlist.create", "entity_id": pid, "payload": {"name": "Remota"}},
               {"op_id": f"{pid}2", "type": "playlist.items", "entity_id": pid,
                "payload": {"add": [{"track_id": self.tid[b], "key": "a"}]}}]
        app.test_client().post("/api/sync/push", headers=self.h, json={"device_id": "x", "ops": ops})
        self.assertEqual(self.c.get(f"/api/playlists/u/{pid}").json["tracks"], [b])
        self.assertIn(pid, [p["id"] for p in self.c.get("/api/playlists/u").json])
        self.c.post(f"/api/playlists/u/{pid}/add", json={"tracks": [a]})
        self.assertEqual(len(self.alive(pid)), 2)
        app.test_client().post("/api/sync/push", headers=self.h, json={"device_id": "x", "ops": [
            {"op_id": f"{pid}3", "type": "playlist.delete", "entity_id": pid, "payload": {}}]})
        self.assertNotIn(pid, [p["id"] for p in self.c.get("/api/playlists/u").json])

    def test_unresolved_tracks_stay_in_json_only(self):
        pid = self.make([self.paths[0], "Nope/x.mp3"])
        self.assertEqual(self.alive(pid), [self.tid[self.paths[0]]])
        self.assertEqual(self.c.get(f"/api/playlists/u/{pid}").json["tracks"], [self.paths[0], "Nope/x.mp3"])


if __name__ == "__main__":
    unittest.main()
