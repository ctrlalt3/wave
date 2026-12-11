"""SoundCloud search and streaming. No network: yt-dlp is faked."""
import os
import unittest
from pathlib import Path
from unittest import mock

from yt_dlp.utils import DownloadError

import soundcloud_stream as SC
from appenv import BASE, LIBRARY, wave_app

AUDIO = bytes(range(256)) * 4
CACHE = BASE / ".wave-stream-cache"


def fake_download(track_id, dest):
    (Path(dest) / f"{track_id}.m4a").write_bytes(AUDIO)


class StreamTests(unittest.TestCase):
    def setUp(self):
        self.client = wave_app.app.test_client()
        for path in CACHE.glob("*.m4a"):
            path.unlink()

    def get(self, url, **headers):
        response = self.client.get(url, headers=headers)
        self.addCleanup(response.close)
        return response

    def test_ranges_download_once_and_leave_library_untouched(self):
        before = sorted(LIBRARY.rglob("*"))
        with mock.patch.object(SC, "_download", side_effect=fake_download) as download:
            full = self.get("/api/soundcloud/stream/7")
            part = self.get("/api/soundcloud/stream/7", Range="bytes=100-199")
            tail = self.get("/api/soundcloud/stream/7", Range="bytes=1000-")
            beyond = self.get("/api/soundcloud/stream/7", Range="bytes=5000-")
        self.assertEqual((full.status_code, full.data, full.mimetype), (200, AUDIO, "audio/mp4"))
        self.assertEqual((part.status_code, part.data), (206, AUDIO[100:200]))
        self.assertEqual(part.headers["Content-Range"], "bytes 100-199/1024")
        self.assertEqual((tail.status_code, tail.data), (206, AUDIO[1000:]))
        self.assertEqual(beyond.status_code, 416)
        download.assert_called_once()
        self.assertEqual(sorted(LIBRARY.rglob("*")), before)

    def test_unavailable_track(self):
        with mock.patch.object(SC, "_download", side_effect=DownloadError("Requested format is not available")):
            response = self.get("/api/soundcloud/stream/8")
        self.assertEqual((response.status_code, response.get_json()), (404, {"error": "not_available"}))
        with mock.patch.object(SC, "_download"):  # finishes without producing a file
            self.assertEqual(self.get("/api/soundcloud/stream/8").status_code, 404)

    def test_only_numeric_ids_reach_yt_dlp(self):
        with mock.patch.object(SC, "_download") as download:
            for bad in ("http://127.0.0.1/", "https%3A%2F%2Fexample.com", "../app.py", "7abc", "-1"):
                self.assertNotIn(self.get(f"/api/soundcloud/stream/{bad}").status_code, (200, 206), bad)
        download.assert_not_called()

    def test_idle_files_are_pruned(self):
        CACHE.mkdir(exist_ok=True)
        old = CACHE / "1.m4a"
        old.write_bytes(AUDIO)
        os.utime(old, (0, 0))
        with mock.patch.object(SC, "_download", side_effect=fake_download):
            self.get("/api/soundcloud/stream/2")
        self.assertFalse(old.exists())
        self.assertTrue((CACHE / "2.m4a").exists())

    def test_requires_token_when_auth_is_enforced(self):
        state = wave_app.app.config["WAVE_AUTH_STATE"]
        with mock.patch.dict(state, enforce=True), mock.patch.object(SC, "_download") as download, \
                mock.patch.object(SC, "_api") as api:
            for url in ("stream/7", "search?q=x", "set/1"):
                self.assertEqual(self.get(f"/api/soundcloud/{url}").status_code, 401, url)
        download.assert_not_called()
        api.assert_not_called()


class SearchTests(unittest.TestCase):
    def setUp(self):
        self.client = wave_app.app.test_client()

    def test_search_returns_songs_sets_and_users(self):
        user = {"username": "dj", "avatar_url": "https://i1.sndcdn.com/a.jpg"}
        found = {"collection": [
            {"kind": "track", "id": 1, "title": "T", "duration": 90500, "user": user, "policy": "SNIP"},
            {"kind": "playlist", "id": 2, "title": "S", "user": user, "permalink_url": "https://soundcloud.com/dj/sets/s"},
            {"kind": "user", "id": 3, **user},
            {"kind": "other", "id": 4},
        ]}
        with mock.patch.object(SC, "_api", return_value=found):
            results = self.client.get("/api/soundcloud/search?q=techno").get_json()["results"]
        self.assertEqual([(r["type"], r["title"], r["uploader"]) for r in results],
                         [("track", "T", "dj"), ("set", "S", "dj"), ("user", "dj", "dj")])
        self.assertEqual((results[0]["duration"], results[0]["available"]), (90.5, False))

    def test_search_errors(self):
        self.assertEqual(self.client.get("/api/soundcloud/search").status_code, 400)
        with mock.patch.object(SC, "_api", side_effect=DownloadError("boom")):
            self.assertEqual(self.client.get("/api/soundcloud/search?q=x").status_code, 502)

    def test_set_fills_stub_tracks_in_order(self):
        def api(path, **query):
            if path == "playlists/5":
                return {"id": 5, "title": "S", "tracks": [{"id": 1, "title": "A"}, {"id": 2}, {"id": 3}]}
            self.assertEqual(query, {"ids": "2,3"})
            return [{"id": 2, "title": "B"}]  # 3 no longer exists

        with mock.patch.object(SC, "_api", side_effect=api):
            tracks = self.client.get("/api/soundcloud/set/5").get_json()["tracks"]
        self.assertEqual([(t["id"], t["title"], t["available"]) for t in tracks],
                         [(1, "A", True), (2, "B", True), (3, "", False)])


if __name__ == "__main__":
    unittest.main()
