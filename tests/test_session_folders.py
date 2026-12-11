"""Session folders live under `sesion/<name>/` in the common library."""
import unicodedata

from tests.test_sync_files import FilesBase, sha


class SessionFolderTests(FilesBase):
    def send(self, rel, data):
        r = self.upload(rel, data)
        if r.json.get("exists"):
            return r.json
        self.patch(r.json["upload_id"], 0, data)
        return self.c.post(f"/api/uploads/{r.json['upload_id']}/commit", headers=self.h).json

    def paths(self, tid):
        return sorted([c for c in self.feed("track") if c["id"] == tid][-1]["data"]["aliases"])

    def test_upload_keeps_subfolders_and_names_in_nfc(self):
        rel = "sesion/00sesion/dark/vocal/K Ø Z L Ø V - Café.mp3"
        done = self.send(unicodedata.normalize("NFD", rel), b"one")
        self.assertEqual(done["path"], unicodedata.normalize("NFC", rel))
        self.assertEqual((self.lib / done["path"]).read_bytes(), b"one")

    def test_different_content_same_name_keeps_both(self):
        a = self.send("sesion/s/x.mp3", b"one")
        b = self.send("sesion/s/x.mp3", b"two")
        self.assertNotEqual(a["path"], b["path"])
        self.assertEqual((self.lib / a["path"]).read_bytes(), b"one")
        self.assertEqual((self.lib / b["path"]).read_bytes(), b"two")

    def test_path_delete_only_trashes_that_path_and_restores(self):
        self.send("Rock/x.mp3", b"same")
        self.send("sesion/s/a/x.mp3", b"same")
        tid = sha(b"same")
        r = self.push(self.op("track.path.delete", tid, {"path": "sesion/s/a/x.mp3"}))[0]
        self.assertEqual(r["status"], "applied")
        self.assertFalse((self.lib / "sesion/s/a/x.mp3").exists())
        self.assertTrue((self.lib / "Rock/x.mp3").exists())
        self.assertEqual(self.paths(tid), ["Rock/x.mp3"])
        self.assertEqual(self.push(self.op("track.path.delete", tid, {"path": "sesion/s/a/x.mp3"}))[0]["status"], "merged")
        self.push(self.op("track.restore", tid))
        self.assertEqual((self.lib / "sesion/s/a/x.mp3").read_bytes(), b"same")

    def test_path_delete_of_last_path_is_a_tombstone(self):
        self.send("sesion/s/x.mp3", b"solo")
        self.push(self.op("track.path.delete", sha(b"solo"), {"path": "sesion/s/x.mp3"}))
        self.assertEqual(self.feed("track")[-1]["op"], "delete")
        self.assertEqual(len(list((self.lib / ".wave-trash").rglob(sha(b"solo")))), 1)

    def test_path_delete_ignores_other_content_and_requires_path(self):
        self.send("sesion/s/x.mp3", b"keep")
        r = self.push(self.op("track.path.delete", sha(b"other"), {"path": "sesion/s/x.mp3"}),
                      self.op("track.path.delete", sha(b"keep"), {}))
        self.assertEqual([x["status"] for x in r], ["merged", "conflict"])
        self.assertTrue((self.lib / "sesion/s/x.mp3").exists())
