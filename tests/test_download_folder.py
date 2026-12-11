"""POST /api/download and /api/playlist/download with a destination `folder`. No network: scdl is faked."""
import subprocess
import unittest
import uuid
from pathlib import Path
from unittest import mock

from appenv import LIBRARY, wave_app

URL = "https://soundcloud.com/u/sets/p"


class InlineThread:
    def __init__(self, target, args=(), **_):
        self.run = lambda: target(*args)

    def start(self):
        self.run()


def fake_scdl(files, code=0, stderr=""):
    def run(cmd, **_):
        out = Path(cmd[cmd.index("--path") + 1])
        for name, data in files.items():
            (out / name).write_bytes(data)
        return subprocess.CompletedProcess(cmd, code, "", stderr)
    return run


class DownloadFolderTests(unittest.TestCase):
    def setUp(self):
        self.c = wave_app.app.test_client()
        self.root = f"sesion/dl-{uuid.uuid4().hex[:8]}"

    def download(self, folder, files, endpoint="/api/download", **scdl):
        with mock.patch.object(wave_app.threading, "Thread", InlineThread), \
                mock.patch.object(wave_app.subprocess, "run", fake_scdl(files, **scdl)):
            r = self.c.post(endpoint, json={"url": URL, "folder": folder})
        self.assertEqual(r.status_code, 200, r.json)
        return self.c.get(f"/api/status/{r.json['job_id']}").json, r.json["job_id"]

    def indexed(self):
        db = wave_app.library_db.connect(wave_app.app.config["WAVE_LIBRARY_DB"])
        try:
            status, body = wave_app.library_db.read_changes(db, 0, 100000)
        finally:
            db.close()
        return {a for c in body["changes"] if c["entity"] == "track" and c["op"] == "upsert"
                for a in c["data"]["aliases"]}

    def test_nested_session_folder_is_downloaded_and_indexed(self):
        for endpoint in ("/api/download", "/api/playlist/download"):
            folder = f"{self.root}/{endpoint.count('/')}/K Ø Z L Ø V"
            job, _ = self.download(folder, {"a.mp3": endpoint.encode(), "b.mp3": b"b" + endpoint.encode()}, endpoint)
            self.assertEqual(job["status"], "done", job)
            self.assertEqual(job["paths"], [f"{folder}/a.mp3", f"{folder}/b.mp3"])
            self.assertEqual(job["files"], ["a.mp3", "b.mp3"])
            self.assertTrue(set(job["paths"]) <= self.indexed())
            self.assertTrue((LIBRARY / folder / "a.mp3").is_file())

    def test_existing_track_is_skipped_not_overwritten(self):
        self.download(self.root, {"Song.mp3": b"first"})
        job, _ = self.download(self.root, {"Song.mp3": b"second"})
        self.assertEqual((job["status"], job["new_count"], job["skipped"]), ("done", 0, 1))
        self.assertEqual((LIBRARY / self.root / "Song.mp3").read_bytes(), b"first")

    def test_failure_reports_error_and_leaves_nothing(self):
        job, _ = self.download(self.root, {"half.mp3": b"x"}, code=1, stderr="trace\nTrack is not available")
        self.assertEqual(job["status"], "error")
        self.assertIn("Track is not available", job["error"])
        self.assertFalse((LIBRARY / self.root).exists())

    def test_status_is_visible_to_another_worker(self):
        job, job_id = self.download(self.root, {"w.mp3": b"worker"})
        with mock.patch.dict(wave_app.jobs, clear=True):
            self.assertEqual(self.c.get(f"/api/status/{job_id}").json, job)
            self.assertEqual(self.c.get(f"/api/status/{uuid.uuid4()}").status_code, 404)
            self.assertEqual(self.c.get("/api/status/nope").status_code, 404)

    def test_malicious_folders_are_rejected_before_starting(self):
        outside = LIBRARY.parent / "outside"
        outside.mkdir(exist_ok=True)
        link = LIBRARY / "dl-link"
        if not link.is_symlink():
            link.symlink_to(outside, target_is_directory=True)
        (LIBRARY / "dl-file.mp3").write_bytes(b"f")
        bad = ["..", "../outside", "sesion/../../outside", "/etc", "a//b", "sesion\\..\\x", ".wave-trash",
               "sesion/.hidden", "a\x00b", "dl-link", "dl-link/sub", "dl-file.mp3", "dl-file.mp3/sub",
               "x" * 300, "x/" * 900, 5, ["a"]]
        with mock.patch.object(wave_app.threading, "Thread") as thread:
            for endpoint in ("/api/download", "/api/playlist/download"):
                for folder in bad:
                    r = self.c.post(endpoint, json={"url": URL, "folder": folder})
                    self.assertEqual(r.status_code, 400, (endpoint, folder))
            thread.assert_not_called()
        self.assertEqual(list(outside.iterdir()), [])
        link.unlink()
        (LIBRARY / "dl-file.mp3").unlink()

    def follow_set(self, url, title, folder=None, code=0):
        body = {"url": url} if folder is None else {"url": url, "folder": folder}
        listing = subprocess.CompletedProcess([], code, title + "\n" if title else "", "")
        with mock.patch.object(wave_app.sync_scheduler, "_ytdlp", return_value=listing) as ytdlp, \
                mock.patch.object(wave_app.threading, "Thread"):
            r = self.c.post("/api/download", json=body)
        if r.status_code == 200 and wave_app._load_sources().get(r.json["folder"], {}).get("url"):
            wave_app._release_sync(r.json["folder"])
            self.addCleanup(self.c.delete, f"/api/sources/{r.json['folder']}")
        return r, ytdlp

    def test_soundcloud_set_without_folder_is_linked_under_its_name(self):
        url, title = f"https://soundcloud.com/u/sets/{uuid.uuid4().hex}", f"Warm/up {uuid.uuid4().hex[:6]}"
        r, ytdlp = self.follow_set(url + "?si=x", title, "Descargas")
        folder = title.replace("/", "")
        self.assertEqual((r.status_code, r.json["folder"]), (200, folder), r.json)
        self.assertTrue((LIBRARY / folder).is_dir())
        self.assertEqual(wave_app._load_sources()[folder]["url"], url)
        self.assertIn("playlist_title", ytdlp.call_args.args)
        again, ytdlp = self.follow_set(url, "x")
        self.assertEqual(again.json["folder"], folder)
        ytdlp.assert_not_called()

    def test_soundcloud_set_with_a_folder_is_not_linked(self):
        url = f"https://soundcloud.com/u/sets/{uuid.uuid4().hex}"
        r, ytdlp = self.follow_set(url, "x", self.root)
        self.assertEqual(r.json["folder"], self.root)
        ytdlp.assert_not_called()
        self.assertNotIn(url, [s.get("url") for s in wave_app._load_sources().values()])

    def test_unreadable_set_name_creates_nothing(self):
        before = set(LIBRARY.iterdir()) if LIBRARY.exists() else set()
        for title, code in (("", 0), ("NA", 0), ("x", 1)):
            r, _ = self.follow_set(f"https://soundcloud.com/u/sets/{uuid.uuid4().hex}", title, code=code)
            self.assertEqual(r.status_code, 502, r.json)
            self.assertIn("SoundCloud", r.json["error"])
        self.assertEqual(set(LIBRARY.iterdir()), before)

    def test_soundcloud_set_from_the_web_page_is_not_linked(self):
        url = f"https://soundcloud.com/u/sets/{uuid.uuid4().hex}"
        before = wave_app._load_sources()
        with mock.patch.object(wave_app.threading, "Thread") as thread:
            r = self.c.post("/api/download", json={"url": url, "platform": "soundcloud"})
        self.assertEqual(list(r.json), ["job_id"])
        self.assertIs(thread.call_args.kwargs["target"], wave_app.run_scdl)  # OBTENER serves the job folder
        self.assertEqual(wave_app._load_sources(), before)

    def test_without_folder_keeps_old_behaviour(self):
        with mock.patch.object(wave_app.threading, "Thread") as thread:
            r = self.c.post("/api/download", json={"url": "https://soundcloud.com/u/one-song"})
        self.assertEqual(list(r.json), ["job_id"])
        self.assertIs(thread.call_args.kwargs["target"], wave_app.run_scdl)


if __name__ == "__main__":
    unittest.main()
