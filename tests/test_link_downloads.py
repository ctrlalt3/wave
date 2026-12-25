"""Beatport links with a fake beatportdl script, and the /api/download hook. No network."""
import json
import os
import tempfile
import unittest
import uuid
from pathlib import Path
from unittest import mock

from appenv import BASE, LIBRARY, wave_app
import link_downloads
import spotify_beatport

URL = "https://www.beatport.com/library/playlists/123"
EOF_LINE = "echo 'Error reading input string: EOF'; exit 1"


class InlineThread:
    def __init__(self, target, args=(), **_):
        self.run = lambda: target(*args)

    def start(self):
        self.run()


class FakeBeatportdl:
    """A throwaway BEATPORTDL_DIR whose binary is a shell script."""

    def __init__(self, test):
        temp = tempfile.TemporaryDirectory()
        test.addCleanup(temp.cleanup)
        self.home = Path(temp.name)
        self.downloads = self.home / "out"
        self.downloads.mkdir()
        (self.home / "beatportdl-config.yml").write_text(f"quality: high\ndownloads_directory: '{self.downloads}'\n")
        (self.home / "beatportdl-credentials.json").write_text("{}")
        self.script(EOF_LINE)
        patch = mock.patch.dict(os.environ, BEATPORTDL_DIR=str(self.home))
        patch.start()
        test.addCleanup(patch.stop)

    def script(self, body):
        binary = self.home / "beatportdl"
        binary.write_text(f'#!/bin/sh\necho "$@" >> "{self.home}/calls"\n{body}\n')
        binary.chmod(0o755)

    def songs(self, *names, extra=""):
        # Each call writes different bytes, like different songs would.
        make = "".join(f'mkdir -p out/list; echo "$1 {n}" > "out/list/{n}"; ' for n in names)
        self.script(f"{make}\n{extra}\n{EOF_LINE}")

    def calls(self):
        return (self.home / "calls").read_text().splitlines()


def enrolled_headers():
    store = wave_app.app.extensions["wave_auth"]
    _, token = store.enroll(store.new_code(), "test")
    return {"Authorization": "Bearer " + token}


class ParseLinkTests(unittest.TestCase):
    def test_accepted_links_get_a_canonical_url(self):
        cases = {
            "https://www.beatport.com/track/my-song/12": "https://www.beatport.com/track/my-song/12",
            "https://beatport.com/es/track/my-song/12?x=1#y": "https://www.beatport.com/track/my-song/12",
            "https://www.beatport.com/library/playlists/123": "https://www.beatport.com/playlists/share/123",
            "https://www.beatport.com:443/playlists/share/123/": "https://www.beatport.com/playlists/share/123",
            "https://open.spotify.com/intl-es/playlist/37i9dQ?si=x": "https://open.spotify.com/playlist/37i9dQ",
            "https://open.spotify.com/track/abc123": "https://open.spotify.com/track/abc123",
        }
        for url, canonical in cases.items():
            self.assertEqual(link_downloads.parse_link(url)["url"], canonical, url)

    def test_everything_else_is_rejected(self):
        for url in ["http://www.beatport.com/track/a/1", "https://beatport.com.evil.com/track/a/1",
                    "https://open.spotify.com@evil.com/track/a", "https://user@open.spotify.com/track/a",
                    "https://www.beatport.com:8443/track/a/1", "https://evil.beatport.com/track/a/1",
                    "https://spotify.com/track/a", "spotify:track:abc", "https://spotify.link/abc",
                    "https://www.beatport.com/artist/a/1", "https://www.beatport.com/label/a/1",
                    "https://open.spotify.com/album/abc",
                    "https://www.beatport.com/track/a;rm/1", "https://www.beatport.com/track/a/1/extra",
                    "https://www.beatport.com/track/a/x", "https://soundcloud.com/u/p", "https://[bad", "", None, 5]:
            self.assertIsNone(link_downloads.parse_link(url), url)


class BeatportDownloadTests(unittest.TestCase):
    def setUp(self):
        self.bp = FakeBeatportdl(self)
        self.c = wave_app.app.test_client()
        self.folder = f"sesion/bp-{uuid.uuid4().hex[:8]}"
        self.auth = enrolled_headers()

    def post(self, body, **kwargs):
        with mock.patch.object(wave_app.threading, "Thread", InlineThread):
            return self.c.post("/api/download", json=body, **kwargs)

    def download(self, url=URL):
        r = self.post({"url": url, "folder": self.folder}, headers=self.auth)
        self.assertEqual(r.status_code, 200, r.json)
        return self.c.get(f"/api/status/{r.json['job_id']}", headers=self.auth).json

    def leftovers(self):
        return [p for p in self.bp.downloads.rglob("*") if p.is_file()]

    def test_lossless_missing_retries_once_in_aac_and_restores_config(self):
        config = self.bp.home / "beatportdl-config.yml"
        config.write_text(config.read_text().replace("quality: high", "quality: lossless"))
        original = config.read_text()
        self.bp.script("if grep -q 'quality: lossless' beatportdl-config.yml; then "
                       "echo 'request failed with status code: 400 - Requested quality is not available'; exit 1; fi\n"
                       'mkdir -p out/list; echo aac > out/list/song.m4a\n' + EOF_LINE)
        job = self.download()
        self.assertEqual(job["status"], "done", job)
        self.assertEqual(job["new_count"], 1, job)
        self.assertEqual(len(self.bp.calls()), 2)
        self.assertEqual(config.read_text(), original)

    def test_forbidden_says_the_subscription_is_not_active(self):
        self.bp.script("echo 'request failed with status code: 403 - Invalid subscription status'; exit 1")
        job = self.download()
        self.assertEqual(job["status"], "error", job)
        self.assertIn("suscripción", job["error"])

    def test_success_moves_and_indexes_only_new_files(self):
        (self.bp.downloads / "old.mp3").write_bytes(b"old")
        self.bp.songs("a.mp3", "b.m4a")
        job = self.download()
        self.assertEqual(job["status"], "done", job)
        self.assertEqual(job["paths"], [f"{self.folder}/a.mp3", f"{self.folder}/b.m4a"])
        self.assertEqual((job["new_count"], job["total"], job["done_count"], job["unmatched"], job["partial"]),
                         (2, 2, 2, [], False))
        self.assertTrue((LIBRARY / self.folder / "a.mp3").is_file())
        self.assertEqual(self.leftovers(), [self.bp.downloads / "old.mp3"])
        self.assertEqual(self.bp.calls(), ["https://www.beatport.com/playlists/share/123"])
        again = self.download()
        self.assertEqual((again["new_count"], again["skipped"]), (0, 2))

    def test_partial_failure_keeps_what_came_down(self):
        self.bp.songs("a.mp3", extra="echo 'ERROR Territory Restricted token=abc123secret'")
        job = self.download()
        self.assertEqual((job["status"], job["new_count"], job["total"]), ("done", 1, 2), job)
        self.assertEqual(job["unmatched"][0]["reason"], "No está disponible en el país del servidor.")
        self.assertNotIn("secret", json.dumps(job))

    def test_total_failure_reports_error_and_leaves_nothing(self):
        for body in ["echo 'request failed with status code 403'; " + EOF_LINE,
                     "echo x > out/half.mp3; echo 'panic'; exit 2", EOF_LINE]:
            self.bp.script(body)
            job = self.download()
            self.assertEqual(job["status"], "error", body)
            self.assertTrue(job["error"])
            self.assertEqual(self.leftovers(), [], body)
        self.assertFalse((LIBRARY / self.folder).exists())

    def test_timeout_removes_new_files(self):
        self.bp.script("echo x > out/half.mp3; exec sleep 5")
        with tempfile.TemporaryDirectory() as staging, self.assertRaises(link_downloads.LinkError):
            link_downloads.run_beatportdl(URL, BASE, staging, timeout=1)
        self.assertEqual(self.leftovers(), [])

    def test_missing_pieces_are_named(self):
        config = self.bp.home / "beatportdl-config.yml"
        steps = [("beatportdl-credentials.json", "sesión"), ("beatportdl-config.yml", "beatportdl-config.yml"),
                 ("beatportdl", "Falta beatportdl")]
        for name, expected in steps:
            (self.bp.home / name).unlink()
            job = self.download()
            self.assertEqual(job["status"], "error")
            self.assertIn(expected, job["error"])
        self.bp.script(EOF_LINE)
        config.write_text("quality: high\n")
        self.assertIn("downloads_directory", self.download()["error"])

    def test_needs_an_enrolled_device(self):
        with mock.patch.object(wave_app.threading, "Thread") as thread:
            for url in (URL, "https://open.spotify.com/playlist/abc"):
                self.assertEqual(self.c.post("/api/download", json={"url": url}).status_code, 401)
            thread.assert_not_called()

    def test_default_folder_and_bad_folder(self):
        self.bp.songs(f"{uuid.uuid4().hex}.mp3")
        r = self.post({"url": URL}, headers=self.auth)
        self.assertEqual(r.json["folder"], "Descargas")
        self.assertEqual(self.post({"url": URL, "folder": "../x"}, headers=self.auth).status_code, 400)

    def follow(self, url, folder=None, name="Viernes"):
        body = {"url": url} if folder is None else {"url": url, "folder": folder}
        kwargs = {"side_effect": name} if isinstance(name, Exception) else {"return_value": name}
        with mock.patch.object(spotify_beatport, "playlist_name", **kwargs), \
                mock.patch.object(wave_app.threading, "Thread") as thread:
            r = self.c.post("/api/download", json=body, headers=self.auth)
        if r.status_code == 200:  # the refresh never ran: free the playlist for the next request
            wave_app._release_sync(r.json["folder"])
            self.addCleanup(self.c.delete, f"/api/sources/{r.json['folder']}")
        return r, thread

    def test_spotify_playlist_gets_its_folder_and_is_linked(self):
        url, name = f"https://open.spotify.com/playlist/{uuid.uuid4().hex}", f"Viernes {uuid.uuid4().hex[:6]}"
        r, thread = self.follow(url + "?si=x", "Descargas", name)
        self.assertEqual((r.status_code, r.json["folder"]), (200, name), r.json)
        self.assertTrue((LIBRARY / name).is_dir())
        self.assertEqual(wave_app._load_sources()[name]["url"], url)
        self.assertEqual(thread.call_args.kwargs["args"][1:], (url, name))
        # Pasted again, even renamed in Spotify: same folder.
        again, _ = self.follow(url, name="Otro nombre")
        self.assertEqual(again.json["folder"], name)
        self.assertFalse((LIBRARY / "Otro nombre").exists())

    def test_deleted_folder_pasted_again_downloads_everything(self):
        url, name = f"https://open.spotify.com/playlist/{uuid.uuid4().hex}", f"Borrada {uuid.uuid4().hex[:6]}"
        self.follow(url, name=name)
        wave_app._set_source(name, None, done={"a – b": f"{name}/b.mp3"})
        (LIBRARY / name).rmdir()
        self.follow(url, name=name)
        self.assertNotIn("done", wave_app._load_sources()[name])

    def test_playlist_name_cannot_leave_the_library(self):
        for name in (". ..", ". .", ".. .x", "../.."):
            folder = wave_app._sanitize_folder_name(name)
            self.assertFalse(folder.startswith(".") or "/" in folder, (name, folder))

    def test_taken_name_gets_a_suffix(self):
        name = f"Ocupada {uuid.uuid4().hex[:6]}"
        (LIBRARY / name).mkdir()
        (LIBRARY / name / "mia.mp3").write_bytes(b"x")
        r, _ = self.follow(f"https://open.spotify.com/playlist/{uuid.uuid4().hex}", name=name)
        self.assertEqual(r.json["folder"], f"{name} (2)")

    def test_chosen_folder_or_single_song_is_not_linked(self):
        before = wave_app._load_sources()
        for url, folder in (("https://open.spotify.com/playlist/abc123", self.folder),
                            ("https://open.spotify.com/track/abc123", None)):
            r, thread = self.follow(url, folder)
            self.assertEqual(r.json["folder"], folder or "Descargas", r.json)
            self.assertIs(thread.call_args.kwargs["target"].func, link_downloads.run_job)
            self.c.delete(f"/api/sources/{r.json['folder']}")
        self.assertEqual(wave_app._load_sources().keys(), before.keys())

    def test_unreadable_playlist_name_creates_nothing(self):
        before = set(LIBRARY.iterdir()), wave_app._load_sources()
        r, thread = self.follow(f"https://open.spotify.com/playlist/{uuid.uuid4().hex}",
                                name=link_downloads.LinkError("Spotify no responde."))
        self.assertEqual((r.status_code, r.json["error"]), (502, "Spotify no responde."))
        thread.assert_not_called()
        self.assertEqual((set(LIBRARY.iterdir()), wave_app._load_sources()), before)

    def test_soundcloud_still_works_without_token(self):
        with mock.patch.object(wave_app.threading, "Thread") as thread:
            r = self.c.post("/api/download", json={"url": "https://soundcloud.com/u/p"})
        self.assertEqual(r.status_code, 200)
        self.assertIs(thread.call_args.kwargs["target"], wave_app.run_scdl)


if __name__ == "__main__":
    unittest.main()
