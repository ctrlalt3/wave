import os
import unicodedata
import unittest
from unittest import mock

import appenv
from appenv import wave_app, BASE, LIBRARY
from wave_security import safe_library_path, is_soundcloud_url, resolve_soundcloud_url


class PathTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        (LIBRARY / "Album").mkdir(exist_ok=True)
        (LIBRARY / "Album" / "a.mp3").write_bytes(b"x")
        (BASE / ".env").write_text("SECRET=1")
        (BASE / "downloads-evil").mkdir(exist_ok=True)
        (BASE / "downloads-evil" / "x.mp3").write_bytes(b"evil")
        link = LIBRARY / "link"
        if not link.exists():
            os.symlink(BASE / "downloads-evil", link)
        nfc = unicodedata.normalize("NFC", "Canción")
        (LIBRARY / nfc).mkdir(exist_ok=True)
        (LIBRARY / nfc / "t.mp3").write_bytes(b"n")
        cls.client = wave_app.app.test_client()

    def get(self, url, **kw):
        return self.client.get(url, **kw)

    def test_helper_accepts_and_rejects(self):
        self.assertEqual(safe_library_path("Album/a.mp3", LIBRARY), (LIBRARY / "Album" / "a.mp3"))
        for bad in ["..", "../.env", "Album/../../.env", ".env", "Album/.hidden", "a\x00b", "", "Album\\..", "/", "link/x.mp3",
                    "../downloads-evil/x.mp3"]:
            with self.assertRaises(ValueError, msg=bad):
                safe_library_path(bad, LIBRARY)

    def test_sibling_prefix(self):
        with self.assertRaises(ValueError):
            safe_library_path("../downloads-evil/x.mp3", LIBRARY)
        self.assertEqual(self.get("/music/..%2fdownloads-evil/x.mp3").status_code in (403, 404), True)

    def test_nfd_name_matches_nfc_dir(self):
        nfd = unicodedata.normalize("NFD", "Canción")
        self.assertEqual(safe_library_path(f"{nfd}/t.mp3", LIBRARY).name, "t.mp3")

    def test_api_file_traversal(self):
        for url in ["/api/file/../.env", "/api/file/%2e%2e/.env", "/api/file/..%2f/.env", "/api/file/%252e%252e/.env",
                    "/api/file/../remote_token.txt"]:
            r = self.get(url)
            self.assertIn(r.status_code, (308, 400, 404), url)  # 308 = werkzeug path normalization, no file read
            self.assertNotIn(b"SECRET", r.data)
        self.assertEqual(self.get("/api/file/Album/a.mp3").status_code, 200)

    def test_other_routes_reject_traversal(self):
        for url in ["/music/..%2f.env", "/music/%2e%2e/.env", "/music/link/x.mp3", "/api/artwork/../.env",
                    "/api/metadata/%2e%2e/.env", "/api/folder/../tracks", "/api/folder/..%2fdownloads-evil/zip"]:
            r = self.get(url)
            self.assertIn(r.status_code, (400, 403, 404), url)
            self.assertNotIn(b"SECRET", r.data)
        r = self.client.post("/api/metadata/batch", json={"paths": ["../.env", "Album/a.mp3", "link/x.mp3"]})
        self.assertEqual(list(r.json), ["Album/a.mp3"])

    def test_sanitize_folder_name(self):
        for name in ["..", ".", "...", "../..", " .. "]:
            self.assertEqual(wave_app._sanitize_folder_name(name), "sounddrop", name)
        self.assertEqual(wave_app._existing_playlist_folder(".."), None)
        self.assertEqual(wave_app._existing_playlist_folder("link"), None)
        self.assertEqual(wave_app._existing_playlist_folder("Album"), LIBRARY / "Album")

    def test_remote_play(self):
        tok = wave_app.REMOTE_TOKEN
        h = {"X-Remote-Token": tok}
        self.assertEqual(self.client.post("/api/remote/play", json={"token": tok, "relPath": "Album/a.mp3"}).status_code, 401)
        self.assertEqual(self.client.post("/api/remote/play?token=" + tok, json={"relPath": "Album/a.mp3"}).status_code, 401)
        self.assertEqual(self.client.post("/api/remote/play", headers=h, json={"relPath": "../.env"}).status_code, 404)
        self.assertEqual(self.client.post("/api/remote/play", headers=h, json={"folder": "..", "filename": ".env"}).status_code, 404)
        self.assertEqual(self.client.post("/api/remote/play", headers=h, json={"relPath": "Album/a.mp3"}).status_code, 200)

    def test_remote_token_file_mode(self):
        self.assertEqual((BASE / "remote_token.txt").stat().st_mode & 0o777, 0o600)


class SoundcloudTests(unittest.TestCase):
    def test_url_validation(self):
        ok = ["https://soundcloud.com/a/sets/b", "https://on.soundcloud.com/xyz", "https://m.soundcloud.com/a"]
        bad = ["http://soundcloud.com/a", "http://169.254.169.254/?x=on.soundcloud.com", "https://evil.com/soundcloud.com",
               "https://soundcloud.com.evil.com/a", "https://evilsoundcloud.com/a", "https://soundcloud.com@evil.com/",
               "https://soundcloud.com:8080/a", "ftp://soundcloud.com/a", "", "not a url"]
        for u in ok:
            self.assertTrue(is_soundcloud_url(u), u)
        for u in bad:
            self.assertFalse(is_soundcloud_url(u), u)

    def test_download_endpoint_rejects_without_request(self):
        client = wave_app.app.test_client()
        with mock.patch("requests.head") as head, mock.patch.object(wave_app.threading, "Thread") as thread:
            for u in ["http://169.254.169.254/?x=on.soundcloud.com", "https://evil.com/?soundcloud.com", "http://soundcloud.com/a"]:
                self.assertEqual(client.post("/api/download", json={"url": u}).status_code, 400, u)
            head.assert_not_called()
            thread.assert_not_called()

    def test_resolve_never_follows_external_redirect(self):
        def resp(code, loc=None):
            m = mock.Mock(status_code=code, headers={"Location": loc} if loc else {})
            return m
        with mock.patch("requests.head", return_value=resp(302, "http://169.254.169.254/")) as head:
            with self.assertRaises(ValueError):
                resolve_soundcloud_url("https://on.soundcloud.com/abc")
            self.assertEqual(head.call_args.kwargs["allow_redirects"], False)
        with mock.patch("requests.head", side_effect=[resp(302, "https://soundcloud.com/u/s?si=1")]):
            self.assertEqual(resolve_soundcloud_url("https://on.soundcloud.com/abc"), "https://soundcloud.com/u/s")
        with mock.patch("requests.head") as head:
            with self.assertRaises(ValueError):
                resolve_soundcloud_url("http://169.254.169.254/?x=on.soundcloud.com")
            head.assert_not_called()


if __name__ == "__main__":
    unittest.main()
