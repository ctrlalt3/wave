"""Matching, Beatport session and the Spotify job. No network: every request is faked."""
import json
import stat
import subprocess
import tempfile
import time
import unittest
import uuid
from pathlib import Path
from unittest import mock

from appenv import BASE, LIBRARY, wave_app
from test_link_downloads import FakeBeatportdl
import beatport_match
import link_downloads
import soundcloud_match
import youtube_match
import spotify_account
import spotify_beatport

PLAYLIST = link_downloads.parse_link("https://open.spotify.com/playlist/abc")


def bp(artists, title, mix, remixers=(), id=1):
    return {"id": id, "slug": "s", "artists": artists, "title": title, "mix": mix, "remixers": list(remixers)}


def source(artist, title, mix=""):
    return {"artists": [artist], "title": title, "mix": mix}


class Response:
    def __init__(self, status=200, data=None, text=""):
        self.status_code, self.data, self.text, self.headers = status, data, text, {}
        self.ok = status < 400

    def json(self):
        return self.data


def sc(title, user="Artist", seconds=200, policy="ALLOW"):
    return {"title": title, "user": {"username": user}, "duration": seconds * 1000, "policy": policy,
            "permalink_url": "https://soundcloud.com/artist/" + title.lower().replace(" ", "-")}


def embed(count):
    tracks = [{"title": f"Song {i}", "subtitle": "One, Two", "duration": 201000} for i in range(count)]
    data = {"props": {"pageProps": {"state": {"data": {"entity": {"name": "P", "trackList": tracks}}}}}}
    return Response(text=f'<script id="__NEXT_DATA__" type="application/json">{json.dumps(data)}</script>')


class MatchTests(unittest.TestCase):
    # Same cases as desktop/test/playlist-convert.test.cjs.
    def test_split_title(self):
        self.assertEqual(beatport_match.split_title("Bounce Back - Sped Up"), ("Bounce Back", "Sped Up"))
        self.assertEqual(beatport_match.split_title('Like A Slut (Jason Cluff Remix)(Preview)(Out Now)'),
                         ("Like A Slut", "Jason Cluff Remix"))

    def test_scores(self):
        src = source("ASYS", "Verknipt Nochmal")
        self.assertGreaterEqual(beatport_match.score(src, bp(["A*S*Y*S"], "Verknipt Nochmal", "Original Mix")), 0.82)
        self.assertLessEqual(beatport_match.score(src, bp(["Blindada"], "Verknipt Nochmal", "Original Mix")), 0.5)
        remix = source("TIËSTO", "LETHAL INDUSTRY", "HOEHENANGST HT REMIX")
        other = bp(["Tiesto"], "Lethal Industry", "Maddix Extended Remix", ["Maddix"])
        self.assertLess(beatport_match.score(remix, other), 0.62)
        vip = bp(["Luciid"], "Paro Hour (Luciid VIP)", "Original Mix")
        self.assertGreaterEqual(beatport_match.score(source("Luciid", "Paro Hour", "Luciid VIP"), vip), 0.82)
        feat = bp(["Sara Landry", "Alt8"], "Feel 4 U (feat. Saint Monet)", "Original Mix")
        self.assertGreaterEqual(beatport_match.score(source("Sara Landry", "Feel 4 U"), feat), 0.82)

    def test_find_stops_on_a_good_match_and_drops_bad_ones(self):
        queries = []

        def search(query):
            queries.append(query)
            return [bp(["A"], "Song Name", "Extended Mix")]

        self.assertEqual(beatport_match.find_on_beatport(search, source("A", "Song Name"))["score"], 1)
        self.assertEqual(len(queries), 1)
        self.assertIsNone(beatport_match.find_on_beatport(search, source("Z", "Other Thing")))


class SessionTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.home = Path(temp.name)
        self.file = self.home / "beatportdl-credentials.json"
        self.file.write_text(json.dumps({"access_token": "old", "refresh_token": "r1", "issued_at": 0,
                                         "expires_in": 600, "kept": True}))
        self.client = beatport_match.Client(self.home, BASE)

    def test_expired_token_is_renewed_and_saved_privately(self):
        renewed = Response(data={"access_token": "new", "refresh_token": "r2", "expires_in": 600})
        found = Response(data={"tracks": [{"id": 7, "name": "T", "slug": "t", "artists": [{"name": "A"}]}]})
        with mock.patch.object(beatport_match.requests, "request", side_effect=[renewed, found]) as request:
            self.assertEqual(self.client.search("a t")[0]["id"], 7)
        self.assertEqual(request.call_args.kwargs["headers"]["Authorization"], "Bearer new")
        saved = json.loads(self.file.read_text())
        self.assertEqual((saved["access_token"], saved["refresh_token"], saved["kept"]), ("new", "r2", True))
        self.assertEqual(stat.S_IMODE(self.file.stat().st_mode), 0o600)

    def test_rejected_refresh_means_session_expired(self):
        with mock.patch.object(beatport_match.requests, "request", return_value=Response(400, {})), \
                self.assertRaises(link_downloads.SetupError):
            self.client.search("abc")


class SpotifyJobTests(unittest.TestCase):
    def setUp(self):
        self.bp = FakeBeatportdl(self)
        (self.bp.home / "beatportdl-credentials.json").write_text(json.dumps(
            {"access_token": "t", "issued_at": time.time(), "expires_in": 3600}))
        self.folder = f"sesion/sp-{uuid.uuid4().hex[:8]}"
        no_youtube = mock.patch.object(youtube_match, "YTDLP_BIN", None)  # never the real network
        no_youtube.start()
        self.addCleanup(no_youtube.stop)
        self.job_id = str(uuid.uuid4())

    def refresh(self, songs, found, done, partial=False):
        """A linked playlist refresh: run() with the memory of what it already downloaded."""
        songs = [spotify_beatport._song(name, ["Artist"]) for name in songs]
        with mock.patch.object(spotify_beatport, "read_spotify", return_value=(songs, partial)), \
                mock.patch.object(beatport_match.Client, "search", lambda _, q: found(q)):
            return spotify_beatport.run(self.job_id, PLAYLIST, self.folder, base_dir=BASE, library=LIBRARY,
                                        save_job=wave_app._save_job, import_files=wave_app._import_downloads,
                                        done=done)

    def test_second_refresh_only_downloads_what_is_new(self):
        self.bp.script('n=${1##*/}; echo "$n" > "out/$n.mp3"\necho "Error reading input string: EOF"; exit 1')
        catalog = self.catalog(First_Song=11, Second_Song=22, Third_Song=33)
        done = {}
        first = self.refresh(["First Song", "Second Song"], catalog, done)
        self.assertEqual(done, {"Artist – First Song": f"{self.folder}/11.mp3",
                                "Artist – Second Song": f"{self.folder}/22.mp3"})
        self.assertEqual((len(first["paths"]), first["removed"]), (2, []))
        (LIBRARY / self.folder / "11.mp3").unlink()  # deleted by the user: it does not come back

        second = self.refresh(["First Song", "Third Song"], catalog, done)
        self.assertEqual(second["paths"], [f"{self.folder}/33.mp3"])
        self.assertEqual(second["removed"], ["22.mp3"])
        self.assertTrue((LIBRARY / self.folder / "22.mp3").is_file())
        self.assertEqual([c.rsplit("/", 1)[1] for c in self.bp.calls()], ["11", "22", "33"])

    def test_a_partial_list_marks_nothing_as_removed(self):
        gone = {"Artist – Old Song": f"{self.folder}/old.mp3"}
        (LIBRARY / self.folder).mkdir(parents=True)
        (LIBRARY / self.folder / "old.mp3").write_bytes(b"o")
        self.assertNotIn("removed", self.refresh(["First Song"], lambda q: [], dict(gone), partial=True))
        self.assertEqual(self.refresh(["First Song"], lambda q: [], dict(gone))["removed"], ["old.mp3"])

    def test_a_missing_song_is_retried(self):
        done = {}
        self.assertEqual(len(self.refresh(["First Song"], lambda q: [], done)["unmatched"]), 1)
        self.bp.script('echo x > out/late.mp3\necho "Error reading input string: EOF"; exit 1')
        later = self.refresh(["First Song"], self.catalog(First_Song=11), done)
        self.assertEqual((later["unmatched"], later["paths"]), ([], [f"{self.folder}/late.mp3"]))

    def fallback(self, found, results, download=None):
        """One song with a known duration; SoundCloud answers `results` and its download writes a file."""
        song = spotify_beatport._song("First Song", ["Artist"], 200000)

        def scdl(cmd, **_):
            if cmd[0] != soundcloud_match.SCDL_BIN:
                return real_run(cmd, **_)
            (Path(cmd[cmd.index("--path") + 1]) / f"{uuid.uuid4().hex}.mp3").write_bytes(uuid.uuid4().bytes)
            return download or subprocess.CompletedProcess(cmd, 0, "", "")

        real_run = subprocess.run
        with mock.patch.object(spotify_beatport, "read_spotify", return_value=([song], False)), \
                mock.patch.object(beatport_match.Client, "search", lambda _, q: found(q)), \
                mock.patch.object(soundcloud_match.soundcloud_stream, "_api",
                                  return_value={"collection": results}) as search, \
                mock.patch.object(soundcloud_match.subprocess, "run", side_effect=scdl):
            link_downloads.run_job(self.job_id, PLAYLIST["url"], self.folder, base_dir=BASE, library=LIBRARY,
                                   save_job=wave_app._save_job, import_files=wave_app._import_downloads)
        return wave_app.jobs[self.job_id], search

    def test_not_on_beatport_comes_from_soundcloud(self):
        job, _ = self.fallback(lambda q: [], [sc("Artist - First Song")])
        self.assertEqual((job["status"], job["new_count"], job["unmatched"]), ("done", 1, []), job)

    def test_on_beatport_does_not_search_soundcloud(self):
        self.bp.script('echo x > out/bp.mp3\necho "Error reading input string: EOF"; exit 1')
        job, search = self.fallback(self.catalog(First_Song=11), [])
        self.assertEqual(job["new_count"], 1, job)
        search.assert_not_called()

    def test_failed_beatport_download_comes_from_soundcloud(self):
        self.bp.script('echo "ERROR status code 403"; echo "Error reading input string: EOF"; exit 1')
        job, _ = self.fallback(self.catalog(First_Song=11), [sc("Artist - First Song")])
        self.assertEqual((job["new_count"], job["unmatched"]), (1, []), job)

    def test_found_nowhere_names_both(self):
        job, _ = self.fallback(lambda q: [], [sc("Artist - First Song (Someone Remix)")])
        self.assertEqual(job["unmatched"][0]["reason"], "No está en Beatport ni en SoundCloud.")
        self.bp.script('echo "ERROR status code 403"; echo "Error reading input string: EOF"; exit 1')
        job, _ = self.fallback(self.catalog(First_Song=11), [])
        self.assertRegex(job["unmatched"][0]["reason"], "403.*SoundCloud")
        job, _ = self.fallback(self.catalog(First_Song=11), [sc("Artist - First Song")],
                               download=subprocess.CompletedProcess([], 1, "", "boom"))
        self.assertRegex(job["unmatched"][0]["reason"], "403.*La descarga de SoundCloud falló")

    def test_youtube_is_the_last_resort(self):
        song = spotify_beatport._song("First Song", ["Artist"], 200000)
        found = [{"title": "First Song (Official Video)", "channel": "Artist - Topic", "duration": 201,
                  "url": "https://www.youtube.com/watch?v=ok"}]
        real_run = subprocess.run

        def ytdlp(cmd, **kwargs):
            if cmd[0] != "/bin/yt-dlp":
                return real_run(cmd, **kwargs)
            if "--dump-json" in cmd:
                return subprocess.CompletedProcess(cmd, 0, "\n".join(map(json.dumps, found)), "")
            Path(cmd[cmd.index("-o") + 1].replace("%(ext)s", "mp3")).write_bytes(uuid.uuid4().bytes)
            return subprocess.CompletedProcess(cmd, 0, "", "")

        with mock.patch.object(youtube_match, "YTDLP_BIN", "/bin/yt-dlp"), \
                mock.patch.object(spotify_beatport, "read_spotify", return_value=([song], False)), \
                mock.patch.object(beatport_match.Client, "search", lambda _, q: []), \
                mock.patch.object(soundcloud_match, "find", return_value=None), \
                mock.patch.object(youtube_match.subprocess, "run", side_effect=ytdlp):
            for duration, new, missing in ((201, 1, 0), (490, 0, 1)):  # the long one is another version
                found[0]["duration"] = duration
                link_downloads.run_job(self.job_id, PLAYLIST["url"], self.folder, base_dir=BASE, library=LIBRARY,
                                       save_job=wave_app._save_job, import_files=wave_app._import_downloads)
                job = wave_app.jobs[self.job_id]
                self.assertEqual((job["new_count"], len(job["unmatched"])), (new, missing), job)

    def test_unusable_beatport_session_does_not_fall_back(self):
        def expired(query):
            raise link_downloads.SetupError(beatport_match.EXPIRED)

        job, search = self.fallback(expired, [sc("Artist - First Song")])
        self.assertEqual((job["status"], job["error"]), ("error", beatport_match.EXPIRED))
        search.assert_not_called()

    def run_job(self, songs, found, partial=False):
        """found(query) -> candidates Beatport would answer."""
        songs = [spotify_beatport._song(name, ["Artist"]) for name in songs]
        with mock.patch.object(spotify_beatport, "read_spotify", return_value=(songs, partial)), \
                mock.patch.object(beatport_match.Client, "search", lambda _, q: found(q)):
            link_downloads.run_job(self.job_id, PLAYLIST["url"], self.folder, base_dir=BASE, library=LIBRARY,
                                   save_job=wave_app._save_job, import_files=wave_app._import_downloads)
        return wave_app.jobs[self.job_id]

    @staticmethod
    def catalog(**by_title):
        return lambda query: [bp(["Artist"], title.replace("_", " "), "Original Mix", id=n)
                              for title, n in by_title.items() if title.replace("_", " ") in query]

    def test_partial_matches(self):
        self.bp.script('n=${1##*/}; echo "$n" > "out/$n.mp3"\necho "Error reading input string: EOF"; exit 1')
        job = self.run_job(["First Song", "Missing One", "Third Song"],
                           self.catalog(First_Song=11, Third_Song=33), partial=True)
        self.assertEqual(job["status"], "done", job)
        self.assertEqual((job["total"], job["done_count"], job["new_count"], job["partial"]), (3, 3, 2, True))
        self.assertEqual(job["unmatched"], [{"title": "Artist – Missing One",
                                             "reason": "No está en Beatport ni en SoundCloud."}])
        self.assertEqual(job["paths"], [f"{self.folder}/11.mp3", f"{self.folder}/33.mp3"])
        self.assertEqual(self.bp.calls(), ["https://www.beatport.com/track/s/11",
                                           "https://www.beatport.com/track/s/33"])

    def test_no_matches_is_done_with_the_whole_list(self):
        job = self.run_job(["First Song", "Second Song"], lambda q: [])
        self.assertEqual((job["status"], job["new_count"], len(job["unmatched"])), ("done", 0, 2))

    def test_a_failing_song_does_not_stop_the_rest(self):
        self.bp.script('case "$1" in */11) echo "ERROR status code 403";; *) echo x > out/ok.mp3;; esac\n'
                       'echo "Error reading input string: EOF"; exit 1')
        job = self.run_job(["First Song", "Second Song"], self.catalog(First_Song=11, Second_Song=22))
        self.assertEqual((job["status"], job["new_count"]), ("done", 1), job)
        self.assertIn("403", job["unmatched"][0]["reason"])

    def test_time_limit_reports_the_rest(self):
        with mock.patch.object(spotify_beatport, "LIMIT", 0):
            job = self.run_job(["First Song"], lambda q: self.fail("searched"))
        self.assertIn("60 minutos", job["unmatched"][0]["reason"])

    def test_missing_beatportdl_is_an_error(self):
        (self.bp.home / "beatportdl").unlink()
        job = self.run_job(["First Song"], lambda q: [])
        self.assertEqual(job["status"], "error")
        self.assertIn("Falta beatportdl", job["error"])


class ReadSpotifyTests(unittest.TestCase):
    def test_connected_account(self):
        entry = {"item": {"type": "track", "name": "Song - Extended Mix", "artists": [{"name": "A"}],
                          "duration_ms": 215500}}
        episode = {"item": {"type": "episode", "name": "Talk"}}
        with mock.patch.object(spotify_account.Account, "load", return_value={"id": "x"}), \
                mock.patch.object(spotify_account.Account, "pages", return_value=[entry, episode]), \
                mock.patch.object(spotify_beatport.requests, "get") as get:
            songs, partial = spotify_beatport.read_spotify(PLAYLIST, BASE)
        get.assert_not_called()
        self.assertEqual([(s["title"], s["mix"], s["artists"], s["duration"]) for s in songs],
                         [("Song", "Extended Mix", ["A"], 215.5)])
        self.assertFalse(partial)

    def test_restricted_playlist_falls_back_to_the_public_page(self):
        forbidden = spotify_account.SpotifyError("forbidden", "no", 403)
        with mock.patch.object(spotify_account.Account, "load", return_value={"id": "x"}), \
                mock.patch.object(spotify_account.Account, "pages", side_effect=forbidden), \
                mock.patch.object(spotify_beatport.requests, "get", return_value=embed(2)):
            songs, partial = spotify_beatport.read_spotify(PLAYLIST, BASE)
        self.assertEqual((len(songs), songs[0]["artists"], songs[0]["duration"], partial),
                         (2, ["One", "Two"], 201, False))

    def test_public_page_with_100_songs_may_be_incomplete(self):
        with mock.patch.object(spotify_account.Account, "load", return_value=None), \
                mock.patch.object(spotify_beatport.requests, "get", return_value=embed(100)):
            songs, partial = spotify_beatport.read_spotify(PLAYLIST, BASE)
        self.assertEqual((len(songs), partial), (100, True))

    def test_playlist_name(self):
        with mock.patch.object(spotify_account.Account, "load", return_value={"id": "x"}), \
                mock.patch.object(spotify_account.Account, "api", return_value={"name": "Viernes"}):
            self.assertEqual(spotify_beatport.playlist_name(PLAYLIST, BASE), "Viernes")
        forbidden = spotify_account.SpotifyError("forbidden", "no", 403)
        with mock.patch.object(spotify_account.Account, "load", return_value={"id": "x"}), \
                mock.patch.object(spotify_account.Account, "api", side_effect=forbidden), \
                mock.patch.object(spotify_beatport.requests, "get", return_value=embed(1)):
            self.assertEqual(spotify_beatport.playlist_name(PLAYLIST, BASE), "P")
        with mock.patch.object(spotify_account.Account, "load", return_value=None), \
                mock.patch.object(spotify_beatport.requests, "get", return_value=Response(404)), \
                self.assertRaises(link_downloads.LinkError):
            spotify_beatport.playlist_name(PLAYLIST, BASE)

    def test_unreadable_page_is_a_clear_error(self):
        for response in (Response(404), Response(text="<html>")):
            with mock.patch.object(spotify_account.Account, "load", return_value=None), \
                    mock.patch.object(spotify_beatport.requests, "get", return_value=response), \
                    self.assertRaises(link_downloads.LinkError):
                spotify_beatport.read_spotify(PLAYLIST, BASE)


if __name__ == "__main__":
    unittest.main()
