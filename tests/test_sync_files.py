import hashlib
import io
from unittest import mock

import flask
import os
import time

import library_db as L
import library_files as F
import library_ops as O
from tests.test_sync_push import PushBase


def sha(b):
    return hashlib.sha256(b).hexdigest()


class FilesBase(PushBase):
    def track(self, rel, data):
        self.put(rel, data)
        self.cycle()
        return sha(data)

    def upload(self, rel, data, headers=None, chunk=None):
        h = headers or self.h
        r = self.c.post("/api/uploads", json={"sha256": sha(data), "size": len(data), "path": rel}, headers=h)
        return r

    def patch(self, uid, off, data, headers=None):
        return self.c.patch(f"/api/uploads/{uid}", data=data, headers={**(headers or self.h), "Upload-Offset": str(off)})


class TrashTests(FilesBase):
    def test_track_delete_moves_to_trash_and_restore(self):
        tid = self.track("a/s.mp3", b"song-a")
        r = self.push(self.op("track.delete", tid))[0]
        self.assertEqual(r["status"], "applied")
        self.assertFalse((self.lib / "a/s.mp3").exists())
        trashed = list((self.lib / ".wave-trash").rglob(tid))
        self.assertEqual(len(trashed), 1)
        self.assertEqual(trashed[0].read_bytes(), b"song-a")
        self.assertEqual(self.feed("track")[-1]["op"], "delete")
        self.assertEqual(self.push(self.op("track.delete", tid))[0]["status"], "merged")
        r = self.push(self.op("track.restore", tid))[0]
        self.assertEqual(r["status"], "applied")
        self.assertEqual((self.lib / "a/s.mp3").read_bytes(), b"song-a")
        last = self.feed("track")[-1]
        self.assertEqual((last["op"], last["data"]["path"]), ("upsert", "a/s.mp3"))
        self.assertEqual(list((self.lib / ".wave-trash").rglob(tid)), [])
        self.assertEqual(self.cycle(), 0)  # scanner sees nothing new

    def test_folder_delete_and_restore(self):
        a, b = self.track("f/x.mp3", b"xx"), self.track("f/sub/y.mp3", b"yy")
        keep = self.track("g/z.mp3", b"zz")
        self.assertEqual(self.push(self.op("folder.delete", "f"))[0]["status"], "applied")
        self.assertFalse((self.lib / "f").exists())
        self.assertTrue((self.lib / "g/z.mp3").exists())
        self.assertEqual(len(list((self.lib / ".wave-trash").rglob("*"))) >= 3, True)
        deleted = {c["id"] for c in self.feed("track") if c["op"] == "delete"}
        self.assertEqual(deleted, {a, b})
        self.assertNotIn(keep, deleted)
        self.push(self.op("folder.restore", "f"))
        self.assertEqual((self.lib / "f/sub/y.mp3").read_bytes(), b"yy")
        self.assertEqual((self.lib / "f/x.mp3").read_bytes(), b"xx")

    def test_restore_when_path_taken(self):
        tid = self.track("a.mp3", b"one")
        self.push(self.op("track.delete", tid))
        self.put("a.mp3", b"other")
        self.push(self.op("track.restore", tid))
        self.assertEqual((self.lib / "a.mp3").read_bytes(), b"other")
        self.assertEqual((self.lib / "a (restaurado).mp3").read_bytes(), b"one")

    def test_delete_keeps_other_alias(self):
        tid = self.track("a.mp3", b"same")
        self.put("b.mp3", b"same")
        self.cycle()
        self.push(self.op("folder.delete", "nope"))
        rows = self.db.execute("SELECT path_nfc FROM track_paths WHERE track_id=?", (tid,)).fetchall()
        self.assertEqual(len(rows), 2)

    def test_rename_keeps_likes_and_id(self):
        tid = self.track("a/old.mp3", b"abc")
        self.push(self.op("like.set", tid, {"liked": True}))
        r = self.push(self.op("track.rename", tid, {"name": "new.mp3"}))[0]
        self.assertEqual((r["status"], r["value"]), ("applied", "a/new.mp3"))
        self.assertTrue((self.lib / "a/new.mp3").exists() and not (self.lib / "a/old.mp3").exists())
        self.assertEqual(self.feed("track")[-1]["data"]["path"], "a/new.mp3")
        like = [c for c in self.feed("like") if c["id"] == tid][-1]
        self.assertEqual(like["op"], "upsert")
        self.assertEqual(self.cycle(), 0)
        self.assertEqual(self.db.execute("SELECT count(*) c FROM tracks").fetchone()["c"], 1)

    def test_move_and_conflicts(self):
        tid = self.track("a.mp3", b"abc")
        self.track("b.mp3", b"def")
        r = self.push(self.op("track.move", tid, {"path": "b.mp3"}))[0]
        self.assertEqual((r["status"], r["error"]), ("conflict", "path_exists"))
        for bad in ("../x.mp3", "d/.h/x.mp3", "x.txt", "/abs.mp3"):
            self.assertEqual(self.push(self.op("track.move", tid, {"path": bad}))[0]["status"], "conflict")
        r = self.push(self.op("track.move", tid, {"path": "new/dir/c.mp3"}))[0]
        self.assertEqual(r["status"], "applied")
        self.assertTrue((self.lib / "new/dir/c.mp3").exists())

    def test_folder_rename(self):
        tid = self.track("old/x.mp3", b"abc")
        self.push(self.op("folder.label.set", "old", {"name": "Old"}))
        r = self.push(self.op("folder.rename", "old", {"path": "new/name"}))[0]
        self.assertEqual(r["status"], "applied")
        self.assertTrue((self.lib / "new/name/x.mp3").exists())
        self.assertFalse((self.lib / "old").exists())
        self.assertEqual(self.db.execute("SELECT path_nfc FROM track_paths WHERE track_id=?", (tid,)).fetchone()[0],
                         "new/name/x.mp3")
        self.assertEqual(self.db.execute("SELECT id FROM fields WHERE scope='folder'").fetchone()[0], "new/name")
        self.assertEqual(self.push(self.op("folder.rename", "new/name", {"path": "new/name/in"}))[0]["status"], "conflict")

    def test_purge_after_30_days(self):
        tid = self.track("a.mp3", b"abc")
        self.push(self.op("track.delete", tid))
        self.assertEqual(O.purge_trash(self.db, self.lib), 0)
        self.assertEqual(O.purge_trash(self.db, self.lib, now=time.time() + 31 * 86400), 1)
        self.assertEqual(list((self.lib / ".wave-trash").rglob(tid)), [])
        self.assertEqual(self.push(self.op("track.restore", tid))[0]["status"], "merged")


class UploadTests(FilesBase):
    def test_full_upload_in_chunks_with_resume(self):
        data = os.urandom(3000)
        r = self.upload("in/new.mp3", data)
        self.assertEqual(r.status_code, 201)
        uid = r.json["upload_id"]
        self.assertEqual(self.patch(uid, 0, data[:1000]).json["received"], 1000)
        head = self.c.head(f"/api/uploads/{uid}", headers=self.h)
        self.assertEqual(head.headers["Upload-Offset"], "1000")
        again = self.upload("in/new.mp3", data)
        self.assertEqual((again.status_code, again.json["upload_id"], again.json["received"]), (200, uid, 1000))
        self.assertEqual(self.patch(uid, 1000, data[1000:]).json["received"], 3000)
        c = self.c.post(f"/api/uploads/{uid}/commit", headers=self.h)
        self.assertEqual(c.status_code, 201, c.data)
        self.assertEqual(c.json["path"], "in/new.mp3")
        self.assertEqual((self.lib / "in/new.mp3").read_bytes(), data)
        self.assertEqual(c.json["track_id"], sha(data))
        t = self.feed("track")[-1]
        self.assertEqual((t["op"], t["data"]["path"]), ("upsert", "in/new.mp3"))
        self.assertEqual(self.c.post(f"/api/uploads/{uid}/commit", headers=self.h).json, c.json)  # replay
        self.assertEqual(self.cycle(), 0)

    def test_wrong_offset(self):
        uid = self.upload("a.mp3", b"abcdef").json["upload_id"]
        r = self.patch(uid, 3, b"def")
        self.assertEqual((r.status_code, r.json["received"], r.headers["Upload-Offset"]), (409, 0, "0"))
        self.assertEqual(self.c.patch(f"/api/uploads/{uid}", data=b"x", headers=self.h).status_code, 400)
        self.assertEqual(self.patch(uid, 0, b"abcdefg").status_code, 413)

    def test_incomplete_and_bad_hash(self):
        uid = self.upload("a.mp3", b"abcdef").json["upload_id"]
        self.patch(uid, 0, b"abc")
        r = self.c.post(f"/api/uploads/{uid}/commit", headers=self.h)
        self.assertEqual((r.status_code, r.json["received"]), (409, 3))
        self.patch(uid, 3, b"XYZ")
        r = self.c.post(f"/api/uploads/{uid}/commit", headers=self.h)
        self.assertEqual((r.status_code, r.json["error"]), (422, "hash_mismatch"))
        self.assertFalse((self.lib / "a.mp3").exists())
        self.assertEqual(self.c.head(f"/api/uploads/{uid}", headers=self.h).status_code, 404)

    def test_cut_chunk_keeps_progress_and_resumes(self):
        data = b"abcdefgh"
        uid = self.upload("a.mp3", data).json["upload_id"]
        class Cut(io.BytesIO):
            def read(self, n=-1):
                if self.tell() >= 3:
                    raise ConnectionError("cut")
                return super().read(3)
        with mock.patch.object(flask.Request, "stream", new_callable=mock.PropertyMock, return_value=Cut(data)):
            r = self.c.patch(f"/api/uploads/{uid}", data=b"x", headers={**self.h, "Upload-Offset": "0"})
        self.assertEqual(r.status_code, 400)
        self.assertEqual(int(self.c.head(f"/api/uploads/{uid}", headers=self.h).headers["Upload-Offset"]), 3)
        # partial chunk, then resume from HEAD offset
        self.assertEqual(self.patch(uid, 3, data[3:5]).json["received"], 5)
        off = int(self.c.head(f"/api/uploads/{uid}", headers=self.h).headers["Upload-Offset"])
        self.assertEqual(off, 5)
        self.patch(uid, off, data[off:])
        self.assertEqual(self.c.post(f"/api/uploads/{uid}/commit", headers=self.h).status_code, 201)

    def test_dedupe_existing_content(self):
        tid = self.track("a.mp3", b"dup-data")
        r = self.upload("copy/b.mp3", b"dup-data")
        self.assertEqual((r.status_code, r.json["exists"], r.json["track_id"], r.json["path"]), (200, True, tid, "copy/b.mp3"))
        self.assertEqual((self.lib / "copy/b.mp3").read_bytes(), b"dup-data")
        aliases = self.feed("track")[-1]["data"]["aliases"]
        self.assertEqual(sorted(aliases), ["a.mp3", "copy/b.mp3"])
        self.assertEqual(self.upload("a.mp3", b"dup-data").json["conflict"], False)

    def test_validation_and_auth(self):
        d = b"abc"
        for body in ({"sha256": "zz", "size": 3, "path": "a.mp3"}, {"sha256": sha(d), "size": -1, "path": "a.mp3"},
                     {"sha256": sha(d), "size": 3, "path": "../a.mp3"}, {"sha256": sha(d), "size": 3, "path": "a.txt"},
                     {"sha256": sha(d), "size": 3, "path": ".wave-uploads/a.mp3"}):
            self.assertEqual(self.c.post("/api/uploads", json=body, headers=self.h).status_code, 400, body)
        self.assertEqual(self.c.post("/api/uploads", json={"sha256": sha(d), "size": 3, "path": "a.mp3"}).status_code, 401)
        os.environ["WAVE_MAX_UPLOAD"] = "2"
        try:
            self.assertEqual(self.upload("a.mp3", d).status_code, 413)
        finally:
            del os.environ["WAVE_MAX_UPLOAD"]
        uid = self.upload("a.mp3", d).json["upload_id"]
        other = {"Authorization": "Bearer " + self.store.enroll(self.store.new_code(), "other")[1]}
        self.assertEqual(self.c.head(f"/api/uploads/{uid}", headers=other).status_code, 404)

    def test_slow_upload_does_not_block_other_routes(self):
        uid = self.upload("a.mp3", b"abcdef").json["upload_id"]
        self.patch(uid, 0, b"abc")
        # an open write transaction would block writers; the PATCH path holds none between reads
        self.assertEqual(self.push(self.op("like.set", "t", {"liked": True}))[0]["status"], "applied")
        self.assertEqual(self.changes().status_code, 200)

    def test_expired_uploads_purged(self):
        uid = self.upload("a.mp3", b"abcdef").json["upload_id"]
        self.assertEqual(F.purge_uploads(self.db, self.lib, now=time.time() + 25 * 3600), 1)
        self.assertEqual(self.c.head(f"/api/uploads/{uid}", headers=self.h).status_code, 404)


class ConflictAndBlobTests(FilesBase):
    def commit(self, rel, data, headers=None):
        uid = self.upload(rel, data, headers).json["upload_id"]
        self.patch(uid, 0, data, headers)
        return self.c.post(f"/api/uploads/{uid}/commit", headers=headers or self.h)

    def test_two_different_files_same_path(self):
        a = self.commit("x/s.mp3", b"first")
        other = {"Authorization": "Bearer " + self.store.enroll(self.store.new_code(), "Mac de Ana")[1]}
        b = self.commit("x/s.mp3", b"second", other)
        self.assertEqual((a.json["path"], a.json["conflict"]), ("x/s.mp3", False))
        self.assertEqual((b.json["path"], b.json["conflict"], b.json["requested_path"]),
                         ("x/s (Mac de Ana).mp3", True, "x/s.mp3"))
        self.assertEqual((self.lib / "x/s.mp3").read_bytes(), b"first")
        self.assertEqual((self.lib / "x/s (Mac de Ana).mp3").read_bytes(), b"second")
        c = self.commit("x/s.mp3", b"third", other)
        self.assertEqual(c.json["path"], "x/s (Mac de Ana) 2.mp3")

    def test_same_content_same_path_is_noop(self):
        self.commit("s.mp3", b"same")
        r = self.upload("s.mp3", b"same")
        self.assertEqual((r.status_code, r.json["conflict"], r.json["path"]), (200, False, "s.mp3"))

    def test_conflict_with_existing_content_alias(self):
        tid = self.track("a.mp3", b"dup")
        self.put("b.mp3", b"different")
        r = self.upload("b.mp3", b"dup")
        self.assertEqual((r.json["conflict"], r.json["path"]), (True, "b (t).mp3"))

    def test_blob_range_and_errors(self):
        data = bytes(range(200))
        tid = self.track("a.mp3", data)
        r = self.c.get(f"/api/blob/{tid}", headers=self.h)
        self.assertEqual((r.status_code, r.data), (200, data))
        self.assertEqual(r.headers["ETag"], f'"{tid}"')
        self.assertEqual(r.headers["Accept-Ranges"], "bytes")
        r = self.c.get(f"/api/blob/{tid}", headers={**self.h, "Range": "bytes=10-19"})
        self.assertEqual((r.status_code, r.data), (206, data[10:20]))
        self.assertEqual(r.headers["Content-Range"], "bytes 10-19/200")
        self.assertEqual(self.c.get(f"/api/blob/{tid}", headers={**self.h, "Range": "bytes=500-"}).status_code, 416)
        self.assertEqual(self.c.get("/api/blob/" + "0" * 64, headers=self.h).status_code, 404)
        self.assertEqual(self.c.get("/api/blob/xyz", headers=self.h).status_code, 400)
        self.assertEqual(self.c.get(f"/api/blob/{tid}").status_code, 401)
        # file replaced after hashing -> 409
        p = self.lib / "a.mp3"
        p.write_bytes(b"changed-bytes")
        r = self.c.get(f"/api/blob/{tid}", headers=self.h)
        self.assertEqual((r.status_code, r.json["error"]), (409, "blob_changed"))

    def test_blob_of_deleted_track_is_404(self):
        tid = self.track("a.mp3", b"abc")
        self.push(self.op("track.delete", tid))
        self.assertEqual(self.c.get(f"/api/blob/{tid}", headers=self.h).status_code, 404)
