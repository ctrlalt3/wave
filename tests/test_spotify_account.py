"""Spotify account, playlists, Connect control and library matching. No network: recorded responses."""
import io
import logging
import os
import stat
import unicodedata
import unittest
import wave
from unittest import mock
from urllib.parse import parse_qs, urlparse

from mutagen.id3 import TIT2, TPE1, TSRC
from mutagen.mp3 import MP3

import spotify_account as SP
from appenv import BASE, LIBRARY, wave_app

SECRETS = ("ACCESS-SECRET-1", "REFRESH-SECRET-1", "ACCESS-SECRET-2", "REFRESH-SECRET-2")
ENV = {"SPOTIFY_CLIENT_ID": "a" * 32, "SPOTIFY_TOKEN_KEY": "test-key",
       "SPOTIFY_REDIRECT_URI": "https://wave.test/api/spotify/callback"}
SESSION = BASE / "spotify_session.bin"


def song(name, artist, ms=200000, isrc=""):
    return {"type": "track", "id": name.replace(" ", ""), "uri": "spotify:track:x", "name": name,
            "artists": [{"name": artist}], "duration_ms": ms, "external_ids": {"isrc": isrc},
            "album": {"name": "A", "images": [{"url": "big", "width": 640}, {"url": "small", "width": 300}]}}


class Reply:
    def __init__(self, status=200, data=None):
        self.status_code, self.data, self.ok = status, data, status < 400

    def json(self):
        if self.data is None:
            raise ValueError
        return self.data


class FakeSpotify:
    def __init__(self):
        self.calls = []
        self.replies = {}  # url fragment -> Reply
        self.grants = 0

    def __call__(self, method, url, **kwargs):
        self.calls.append((method, url, kwargs))
        if url == SP.TOKEN:
            if "token" in self.replies:
                return self.replies["token"]
            self.grants += 1
            return Reply(data={"access_token": f"ACCESS-SECRET-{self.grants}",
                               "refresh_token": f"REFRESH-SECRET-{self.grants}", "expires_in": 3600})
        path = url.removeprefix(SP.API)
        if path in self.replies:
            return self.replies[path]
        if path == "me":
            return Reply(data={"display_name": "Ana", "product": "premium"})
        return Reply(204)


class SpotifyCase(unittest.TestCase):
    def setUp(self):
        patcher = mock.patch.dict(os.environ, ENV)
        patcher.start()
        self.addCleanup(patcher.stop)
        self.spotify = FakeSpotify()
        patcher = mock.patch.object(SP.requests, "request", side_effect=self.spotify)
        patcher.start()
        self.addCleanup(patcher.stop)
        self.client = wave_app.app.test_client()
        store = wave_app.app.extensions["wave_auth"]
        _, token = store.enroll(store.new_code(), "test")
        self.auth = {"Authorization": "Bearer " + token}
        self.bodies = []
        self.addCleanup(self.client.delete, "/api/spotify/account", headers=self.auth)

    def call(self, method, url, **kwargs):
        kwargs.setdefault("headers", self.auth)
        response = self.client.open(url, method=method, **kwargs)
        self.bodies.append(response.get_data(as_text=True) + str(response.headers))
        return response

    def connect(self):
        url = self.call("POST", "/api/spotify/connect").get_json()["url"]
        query = parse_qs(urlparse(url).query)
        done = self.call("GET", f"/api/spotify/callback?code=abc&state={query['state'][0]}", headers={})
        self.assertEqual(done.status_code, 200)
        return query


class AccountTests(SpotifyCase):
    def test_connect_refresh_disconnect_never_leak_tokens(self):
        records = io.StringIO()
        handler = logging.StreamHandler(records)
        root = logging.getLogger()
        old_level = root.level
        root.addHandler(handler)
        root.setLevel(logging.DEBUG)
        self.addCleanup(root.setLevel, old_level)
        self.addCleanup(root.removeHandler, handler)

        query = self.connect()
        self.assertEqual(query["code_challenge_method"], ["S256"])
        self.assertEqual(query["redirect_uri"], [ENV["SPOTIFY_REDIRECT_URI"]])
        exchange = self.spotify.calls[0][2]["data"]
        self.assertTrue(exchange["code_verifier"])
        self.assertNotIn("client_secret", exchange)
        self.assertEqual(stat.S_IMODE(SESSION.stat().st_mode), 0o600)
        for secret in SECRETS:
            self.assertNotIn(secret.encode(), SESSION.read_bytes())
        status = self.call("GET", "/api/spotify/account").get_json()
        self.assertEqual((status["connected"], status["user"], status["product"]), (True, "Ana", "premium"))

        account = SP.Account(BASE)
        account.save({**account.load(), "expires_at": 0})
        self.assertEqual(self.call("GET", "/api/spotify/player").get_json(), {"state": None})
        self.assertEqual(account.load()["refresh_token"], "REFRESH-SECRET-2")

        self.spotify.replies["me/player/devices"] = Reply(500, {"error": {"message": "ACCESS-SECRET-2"}})
        self.assertEqual(self.call("GET", "/api/spotify/devices").status_code, 502)

        self.assertFalse(self.call("DELETE", "/api/spotify/account").get_json()["connected"])
        self.assertFalse(SESSION.exists())
        self.assertEqual(self.call("GET", "/api/spotify/playlists").get_json()["error"], "not_connected")
        for secret in SECRETS:
            self.assertNotIn(secret, records.getvalue() + "".join(self.bodies))

    def test_requires_device_token_even_without_enforcement(self):
        for method, url in (("GET", "/api/spotify/account"), ("POST", "/api/spotify/connect"),
                            ("GET", "/api/spotify/playlists"), ("POST", "/api/spotify/player/pause")):
            self.assertEqual(self.call(method, url, headers={}).status_code, 401, url)

    def test_callback_rejects_unknown_or_reused_state(self):
        self.assertEqual(self.call("GET", "/api/spotify/callback?code=abc&state=nope", headers={}).status_code, 400)
        query = self.connect()
        again = self.call("GET", f"/api/spotify/callback?code=abc&state={query['state'][0]}", headers={})
        self.assertEqual(again.status_code, 400)

    def test_denied_shows_escaped_error(self):
        url = self.call("POST", "/api/spotify/connect").get_json()["url"]
        state = parse_qs(urlparse(url).query)["state"][0]
        page = self.call("GET", f"/api/spotify/callback?error=%3Cb%3E&state={state}", headers={})
        self.assertIn("&lt;b&gt;", page.get_data(as_text=True))
        self.assertFalse(SESSION.exists())

    def test_revoked_refresh_token_disconnects(self):
        self.connect()
        account = SP.Account(BASE)
        account.save({**account.load(), "expires_at": 0})
        self.spotify.replies["token"] = Reply(400, {"error": "invalid_grant"})
        self.assertEqual(self.call("GET", "/api/spotify/devices").get_json()["error"], "not_connected")
        self.assertFalse(SESSION.exists())

    def test_not_configured(self):
        with mock.patch.dict(os.environ, {"SPOTIFY_TOKEN_KEY": ""}):
            self.assertEqual(self.call("POST", "/api/spotify/connect").status_code, 503)


class PlaylistTests(SpotifyCase):
    def test_playlists_and_tracks_are_paged_and_cached_at_most_15_minutes(self):
        self.connect()
        replies = self.spotify.replies
        replies["me/playlists?limit=50"] = Reply(data={
            "items": [{"id": "P1", "name": "Uno", "owner": {"display_name": "Ana"}, "items": {"total": 2}}],
            "next": SP.API + "me/playlists?offset=50"})
        replies["me/playlists?offset=50"] = Reply(data={"items": [None, {"id": "P2", "name": "Dos"}], "next": None})
        replies["playlists/P1/items?limit=50"] = Reply(data={"items": [
            {"item": song("Nueva", "Alguien")}, {"item": {"type": "episode"}}, {"item": None}]})
        replies["me/tracks?limit=50"] = Reply(data={"items": [{"track": song("Guardada", "Otro")}]})

        now = 1_000_000_000
        with mock.patch.object(SP.time, "time", return_value=now):
            account = SP.Account(BASE)
            account.save({**account.load(), "expires_at": now + 10 ** 6})
            first = self.call("GET", "/api/spotify/playlists").get_json()
        self.assertEqual([(p["id"], p["count"]) for p in first["playlists"]], [("P1", 2), ("P2", None)])
        replies["me/playlists?limit=50"] = Reply(data={"items": [{"id": "P3", "name": "Tres"}]})
        with mock.patch.object(SP.time, "time", return_value=now + 899):
            self.assertEqual(self.call("GET", "/api/spotify/playlists").get_json(), first)
        with mock.patch.object(SP.time, "time", return_value=now + 900):
            later = self.call("GET", "/api/spotify/playlists").get_json()
        self.assertEqual([p["id"] for p in later["playlists"]], ["P3"])

        tracks = self.call("GET", "/api/spotify/playlists/P1/tracks").get_json()["tracks"]
        self.assertEqual([(t["name"], t["artist"], t["cover"]) for t in tracks], [("Nueva", "Alguien", "small")])
        saved = self.call("GET", "/api/spotify/saved").get_json()["tracks"]
        self.assertEqual([t["name"] for t in saved], ["Guardada"])


class ConnectTests(SpotifyCase):
    def test_commands(self):
        self.connect()
        cases = [
            ("play", {"context_uri": "spotify:playlist:abc", "offset": 2, "device_id": "d 1"},
             "PUT", "me/player/play?device_id=d%201",
             {"context_uri": "spotify:playlist:abc", "offset": {"position": 2}}),
            ("play", {}, "PUT", "me/player/play", None),
            ("pause", {}, "PUT", "me/player/pause", None),
            ("next", {}, "POST", "me/player/next", None),
            ("previous", {}, "POST", "me/player/previous", None),
            ("seek", {"value": 1500.4, "device_id": "d"}, "PUT", "me/player/seek?position_ms=1500&device_id=d", None),
            ("volume", {"value": 140}, "PUT", "me/player/volume?volume_percent=100", None),
            ("transfer", {"device_id": "d"}, "PUT", "me/player", {"device_ids": ["d"], "play": True}),
        ]
        for action, sent, method, path, body in cases:
            response = self.call("POST", f"/api/spotify/player/{action}", json=sent)
            self.assertEqual(response.status_code, 200, action)
            called = self.spotify.calls[-1]
            self.assertEqual((called[0], called[1], called[2]["json"]), (method, SP.API + path, body))

    def test_invalid_commands(self):
        self.connect()
        for action, sent in (("play", {"uris": ["http://x"]}), ("play", {"context_uri": "x"}),
                             ("seek", {}), ("transfer", {}), ("explode", {})):
            self.assertEqual(self.call("POST", f"/api/spotify/player/{action}", json=sent).status_code, 400)

    def test_devices_and_state(self):
        self.connect()
        self.spotify.replies["me/player/devices"] = Reply(data={"devices": [
            {"id": "d", "name": "Mac", "type": "Computer", "is_active": True, "volume_percent": 50}]})
        self.spotify.replies["me/player?additional_types=track"] = Reply(data={
            "is_playing": True, "progress_ms": 5, "device": {"id": "d", "name": "Mac"}, "item": song("S", "A")})
        self.assertEqual(self.call("GET", "/api/spotify/devices").get_json()["devices"][0]["name"], "Mac")
        state = self.call("GET", "/api/spotify/player").get_json()["state"]
        self.assertEqual((state["playing"], state["track"]["name"], state["device"]["name"]), (True, "S", "Mac"))

    def test_premium_and_no_device_errors(self):
        self.connect()
        self.spotify.replies["me/player/play"] = Reply(403, {"error": {"reason": "PREMIUM_REQUIRED"}})
        self.spotify.replies["me/player/pause"] = Reply(404, {"error": {"reason": "NO_ACTIVE_DEVICE"}})
        self.spotify.replies["me/player/next"] = Reply(429)
        for action, status, code in (("play", 403, "premium"), ("pause", 404, "no_device"),
                                     ("next", 429, "rate_limited")):
            response = self.call("POST", f"/api/spotify/player/{action}")
            self.assertEqual((response.status_code, response.get_json()["error"]), (status, code))


class MatchTests(unittest.TestCase):
    def setUp(self):
        self.matcher = SP.Matcher(LIBRARY / "match", wave_app._normalize_track_name)
        self.matcher.library.mkdir(exist_ok=True)

    def wav(self, name, seconds):
        path = self.matcher.library / name
        with wave.open(str(path), "wb") as out:
            out.setparams((1, 2, 8000, 0, "NONE", "none"))
            out.writeframes(b"\0\0" * 8000 * seconds)
        self.addCleanup(path.unlink)

    def mark(self, *raw):
        return self.matcher.mark([SP._track(r) for r in raw])

    def test_artist_title_and_duration(self):
        self.wav("01 - Daft Punk - One More Time.wav", 10)
        self.wav(unicodedata.normalize("NFD", "Rosalía - Canción (Remix).wav"), 10)
        self.wav("AC DC - T.N.T.wav", 10)
        exact, near, far, accents, dots, missing = self.mark(
            song("One More Time", "Daft Punk", 10000), song("one more time!", "DAFT PUNK", 12900),
            song("One More Time", "Daft Punk", 20000), song("Canción (Remix)", "Rosalía", 10000),
            song("T.N.T", "AC/DC", 10000), song("Otra", "Daft Punk", 10000))
        self.assertEqual([t["library"] for t in (exact, near, far, accents, dots, missing)],
                         ["server", "server", "possible", "server", "server", "missing"])
        self.assertEqual(exact["path"], "01 - Daft Punk - One More Time.wav")
        self.assertNotIn("beatport_query", exact)
        self.assertEqual(missing["beatport_query"], "Daft Punk Otra")

    def test_isrc_and_tags(self):
        path = self.matcher.library / "pista.mp3"
        path.write_bytes((b"\xff\xfb\x90\x64" + b"\0" * 413) * 40)  # silent MPEG frames
        self.addCleanup(path.unlink)
        audio = MP3(path)
        audio.add_tags()
        for frame in (TPE1(encoding=3, text="Artista"), TIT2(encoding=3, text="Título"),
                      TSRC(encoding=3, text="ES-ABC-12-34567")):
            audio.tags.add(frame)
        audio.save()
        by_isrc, by_tags = self.mark(song("Nombre distinto", "X", 99000, "ESABC1234567"),
                                     song("Título", "Artista", int(audio.info.length * 1000)))
        self.assertEqual((by_isrc["library"], by_tags["library"]), ("server", "server"))


if __name__ == "__main__":
    unittest.main()
