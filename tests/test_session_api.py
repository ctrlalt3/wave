"""/api/session*, /api/library/index (openspec: sesion-completa)."""
import library_ops as O
import session_api
from tests.test_sync_files import FilesBase, sha


class SessionApiTests(FilesBase):
    def setUp(self):
        super().setUp()
        session_api.register_session(self.app, self.db_path, self.lib)

    def send(self, rel, data):
        r = self.upload(rel, data)
        if r.json.get("exists"):
            return r.json
        self.patch(r.json["upload_id"], 0, data)
        return self.c.post(f"/api/uploads/{r.json['upload_id']}/commit", headers=self.h).json

    def get(self, url):
        r = self.c.get(url, headers=self.h)
        self.assertEqual(r.status_code, 200, r.data)
        return r.json

    def post(self, url, body):
        return self.c.post(url, json=body, headers=self.h)

    def history(self, query=""):
        return self.get("/api/session/history" + query)["events"]

    def delete(self, rel, data):
        self.push(self.op("track.path.delete", sha(data), {"path": rel}))

    def test_requires_token(self):
        for url in ("/api/library/index", "/api/session", "/api/session/history"):
            self.assertEqual(self.c.get(url).status_code, 401)
        for url in ("/api/session/folders", "/api/session/restore"):
            self.assertEqual(self.c.post(url, json={}).status_code, 401)

    def test_index_filters_by_type_without_duplicates(self):
        self.send("Rock/a.flac", b"flac-a")
        self.send("sesion/s/a.flac", b"flac-a")
        self.send("b.mp3", b"mp3-bb")
        got = self.get("/api/library/index?type=flac")
        self.assertEqual(got["types"], {"flac": {"count": 1, "bytes": 6}, "mp3": {"count": 1, "bytes": 6}})
        self.assertEqual([(t["sha256"], t["type"], sorted(t["paths"])) for t in got["tracks"]],
                         [(sha(b"flac-a"), "flac", ["Rock/a.flac", "sesion/s/a.flac"])])
        self.assertEqual(len(self.get("/api/library/index")["tracks"]), 2)
        self.assertEqual((self.lib / "Rock/a.flac").stat().st_ino, (self.lib / "sesion/s/a.flac").stat().st_ino)

    def test_listing_has_only_session_files_and_empty_folders(self):
        self.send("sesion/s/x.flac", b"xx")
        self.send("sesionx/no.mp3", b"no")
        r = self.post("/api/session/folders", {"path": "sesion/vacía/sub/"})
        self.assertEqual((r.status_code, r.json), (200, {"path": "sesion/vacía/sub"}))
        got = self.get("/api/session")
        self.assertEqual(got["folders"], ["sesion/s", "sesion/vacía", "sesion/vacía/sub"])
        self.assertEqual(got["files"], [{"path": "sesion/s/x.flac", "sha256": sha(b"xx"), "size": 2, "type": "flac"}])
        self.assertEqual(got["types"], {"flac": {"count": 1, "bytes": 2}})

    def test_folder_paths_are_validated(self):
        self.send("sesion/s/x.mp3", b"xx")
        for bad in (None, 3, "", "sesion", "sesion/", "otra/a", "sesion/../a", "sesion/a/../../b", "/sesion/a",
                    "sesion/.oculta", "sesion//a", "sesion\\a", "sesion/" + "a" * 600):
            self.assertEqual(self.post("/api/session/folders", {"path": bad}).status_code, 400, bad)
        (self.lib / "sesion/link").symlink_to(self.base)
        self.assertEqual(self.post("/api/session/folders", {"path": "sesion/link/a"}).status_code, 400)
        self.assertEqual(self.post("/api/session/folders", {"path": "sesion/s/x.mp3"}).status_code, 409)
        self.assertEqual(self.get("/api/session")["folders"], ["sesion/s"])

    def test_history_records_device_and_paginates(self):
        self.send("sesion/s/x.mp3", b"xx")
        self.delete("sesion/s/x.mp3", b"xx")
        events = self.history()
        self.assertEqual([(e["action"], e["path"], e["device"], e["sha256"]) for e in events],
                         [("removed", "sesion/s/x.mp3", "d1", sha(b"xx")),
                          ("added", "sesion/s/x.mp3", "t", sha(b"xx"))])
        self.assertEqual(self.history("?limit=1"), events[:1])
        self.assertEqual(self.history(f"?before={events[0]['id']}"), events[1:])
        self.assertEqual(self.history(), events)  # querying again adds nothing
        self.assertEqual(self.c.get("/api/session/history?before=x", headers=self.h).status_code, 400)

    def test_history_sees_moves_and_disk_changes(self):
        self.track("sesion/s/x.mp3", b"disk")
        self.assertEqual([(e["action"], e["device"]) for e in self.history()], [("added", "server")])
        self.push(self.op("track.move", sha(b"disk"), {"path": "sesion/s/y.mp3"}))
        self.assertEqual(sorted((e["action"], e["path"]) for e in self.history()[:2]),
                         [("added", "sesion/s/y.mp3"), ("removed", "sesion/s/x.mp3")])
        (self.lib / "sesion/s/y.mp3").unlink()
        self.cycle()
        self.assertEqual(self.history()[0]["action"], "removed")

    def test_restore_survives_trash_purge(self):
        self.send("sesion/s/x.mp3", b"keep")
        self.delete("sesion/s/x.mp3", b"keep")
        O.purge_trash(self.db, self.lib, days=0, now=2 ** 40)
        removed = self.history()[0]
        r = self.post("/api/session/restore", {"id": removed["id"]})
        self.assertEqual((r.status_code, r.json), (200, {"path": "sesion/s/x.mp3"}))
        self.assertEqual((self.lib / "sesion/s/x.mp3").read_bytes(), b"keep")
        self.assertEqual([f["sha256"] for f in self.get("/api/session")["files"]], [sha(b"keep")])
        self.assertEqual(self.history()[0]["action"], "added")
        self.assertEqual(self.post("/api/session/restore", {"id": removed["id"]}).json, r.json)  # idempotent
        self.assertEqual(len(self.get("/api/session")["files"]), 1)
        self.assertEqual(self.cycle(), 0)

    def test_restore_never_overwrites(self):
        self.send("sesion/s/x.mp3", b"old")
        self.delete("sesion/s/x.mp3", b"old")
        self.send("sesion/s/x.mp3", b"new")
        removed = next(e for e in self.history() if e["action"] == "removed")
        path = self.post("/api/session/restore", {"id": removed["id"]}).json["path"]
        self.assertEqual(path, "sesion/s/x (restaurado).mp3")
        self.assertEqual((self.lib / "sesion/s/x.mp3").read_bytes(), b"new")
        self.assertEqual((self.lib / path).read_bytes(), b"old")

    def test_restore_errors(self):
        self.assertEqual(self.post("/api/session/restore", {"id": 99}).status_code, 404)
        for bad in ({}, {"id": "1"}, {"id": True}):
            self.assertEqual(self.post("/api/session/restore", bad).status_code, 400)
