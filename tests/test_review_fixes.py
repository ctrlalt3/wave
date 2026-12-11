"""Regressions: per-user playlists, followed sets, unlinking mid-refresh, stuck claims, http sources."""
import json
import unittest
import uuid
from unittest import mock

from appenv import BASE, LIBRARY, wave_app
import sync_scheduler as S
from test_sync_scheduler import URL, fake_tools

OTHER = "https://soundcloud.com/other/sets/p"


class PlaylistOwnership(unittest.TestCase):
    def setUp(self):
        self.c = wave_app.app.test_client()
        tag = uuid.uuid4().hex[:8]
        self.name, self.a, self.b = f"mix{tag}", f"a{tag}", f"b{tag}"

    def ids(self, user):
        return [p["id"] for p in self.c.get(f"/api/playlists/{user}").json if self.name in p["id"]]

    def tracks(self, user, pid):
        return self.c.get(f"/api/playlists/{user}/{pid}").json["tracks"]

    def test_users_do_not_see_or_touch_each_others_playlists(self):
        mine = self.c.post(f"/api/playlists/{self.a}", json={"name": self.name, "tracks": ["x/a.mp3"]}).json["id"]
        self.assertEqual(self.ids(self.b), [])
        self.assertEqual(self.c.get(f"/api/playlists/{self.b}/{mine}").status_code, 404)
        self.c.delete(f"/api/playlists/{self.b}/{mine}")
        self.assertEqual(self.tracks(self.a, mine), ["x/a.mp3"])
        theirs = self.c.post(f"/api/playlists/{self.b}", json={"name": self.name}).json["id"]
        self.assertEqual(self.tracks(self.a, mine), ["x/a.mp3"])
        self.assertEqual((self.ids(self.a), self.ids(self.b)), ([mine], [theirs]))
        self.c.delete(f"/api/playlists/{self.b}/{theirs}")
        self.assertEqual(self.tracks(self.a, mine), ["x/a.mp3"])

    def test_homonyms_already_saved_are_all_kept(self):
        for user in (self.a, self.b):  # as written by the old code: same file name, one shared index entry
            wave_app._pl_write(user, self.name, {"name": self.name, "tracks": [f"x/{user}.mp3"]})
            wave_app._pl_compat().pl_mirror_set(self.name, self.name, [])
        wave_app._pl_split_homonyms()
        for user in (self.a, self.b):
            self.assertEqual(self.ids(user), [self.name])
            self.assertEqual(self.tracks(user, self.name), [f"x/{user}.mp3"])
        self.c.delete(f"/api/playlists/{self.a}/{self.name}")
        self.assertEqual(self.ids(self.a), [])
        self.assertEqual(self.tracks(self.b, self.name), [f"x/{self.b}.mp3"])


class Sources(unittest.TestCase):
    def setUp(self):
        self.c = wave_app.app.test_client()
        self.folder = f"fix-{uuid.uuid4().hex[:8]}"

    def make(self, url=URL):
        (LIBRARY / self.folder).mkdir()
        wave_app._set_source(self.folder, url)
        self.addCleanup(self.c.delete, f"/api/sources/{self.folder}")

    def assert_free(self):
        claim = S.claim_folder(BASE, self.folder)
        self.assertIsNotNone(claim, "claim still held")
        claim.close()

    def follow(self, url):
        with mock.patch.object(wave_app.threading, "Thread"):
            r = self.c.post("/api/playlist/download",
                            json={"url": url, "folder_name": self.folder, "follow": True})
        self.assertEqual(r.status_code, 200, r.json)
        wave_app._release_sync(r.json["folder"])
        return r.json["folder"]

    def test_following_a_homonym_set_gets_its_own_folder(self):
        self.make()
        second = self.follow(OTHER)
        self.assertEqual(second, f"{self.folder} (2)")
        self.assertEqual(wave_app._load_sources()[self.folder]["url"], URL)
        self.assertEqual(wave_app._load_sources()[second]["url"], OTHER)
        self.assertEqual(self.follow(URL + "/?si=x"), self.folder)

    def test_following_does_not_mix_into_a_folder_with_songs(self):
        (LIBRARY / self.folder).mkdir()
        (LIBRARY / self.folder / "mia.mp3").write_bytes(b"m")
        self.assertEqual(self.follow(URL), f"{self.folder} (2)")

    def test_unlinking_during_a_download_sticks(self):
        self.make()
        tools = fake_tools({"1": "x"})

        def run(cmd, **kwargs):
            self.c.delete(f"/api/sources/{self.folder}")
            return tools(cmd, **kwargs)

        with mock.patch.object(wave_app.subprocess, "run", run):
            wave_app.refresh_source(self.folder, URL)
        self.assertNotIn("url", wave_app._load_sources()[self.folder])

    def test_failure_before_downloading_releases_the_claim(self):
        (LIBRARY / self.folder).write_bytes(b"a file where the folder should go")
        wave_app.refresh_source(self.folder, URL)
        self.assert_free()

    def test_failure_before_starting_the_thread_releases_the_claim(self):
        self.make()
        for endpoint, body in (("/api/playlist/download", {"folder_name": self.folder, "url": URL}),
                               ("/api/playlist/sync", {"folder_name": self.folder, "url": URL})):
            with mock.patch.object(wave_app, "_set_source", side_effect=OSError("disk full")):
                self.assertEqual(self.c.post(endpoint, json=body).status_code, 500, endpoint)
            self.assert_free()

    def test_saved_http_sources_are_upgraded_to_https(self):
        self.make("http://soundcloud.com/u/sets/p")
        self.assertEqual(wave_app._load_sources()[self.folder]["url"], URL)
        wave_app._set_source("evil-" + self.folder, "http://evil.example/x")
        self.assertEqual(wave_app._load_sources()["evil-" + self.folder]["url"], "http://evil.example/x")


if __name__ == "__main__":
    unittest.main()
