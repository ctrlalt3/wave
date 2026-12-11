"""Scheduled playlist refresh and its API. No network: scdl and yt-dlp are faked."""
import multiprocessing
import subprocess
import tempfile
import time
import unittest
import uuid
from pathlib import Path
from unittest import mock

import sync_scheduler as S
from appenv import BASE, LIBRARY, wave_app
from test_link_downloads import InlineThread, enrolled_headers
import link_downloads
import spotify_beatport

URL = "https://soundcloud.com/u/sets/p"
SPOTIFY = "https://open.spotify.com/playlist/abc"


def _worker(base, barrier):
    base = Path(base)
    sources = {name: {"url": URL} for name in ("a", "b")}

    def refresh(folder, url):
        with open(base / "runs", "a") as f:
            f.write(folder + "\n")
        sources[folder]["last_sync"] = time.time()

    def load():
        # What a real refresh persists: once run, the playlist is no longer due for anyone.
        done = (base / "runs").read_text().split() if (base / "runs").exists() else []
        return {n: {**s, "last_sync": time.time()} if n in done else s for n, s in sources.items()}

    scheduler = S.Scheduler(base, base, load, refresh)
    barrier.wait(10)
    for _ in range(5):
        scheduler.tick()
        time.sleep(0.02)
    barrier.wait(10)  # keep the leader alive until everyone has ticked


class SchedulerTests(unittest.TestCase):
    def test_four_workers_run_each_refresh_once(self):
        with tempfile.TemporaryDirectory() as d:
            (Path(d) / "a").mkdir()
            (Path(d) / "b").mkdir()
            barrier = multiprocessing.Barrier(4)
            workers = [multiprocessing.Process(target=_worker, args=(d, barrier)) for _ in range(4)]
            [w.start() for w in workers]
            [w.join(20) for w in workers]
            self.assertEqual([w.exitcode for w in workers], [0] * 4)
            self.assertEqual(sorted((Path(d) / "runs").read_text().split()), ["a", "b"])

    def test_interval_pause_and_retry_backoff(self):
        source = {"url": URL, "last_sync": 1000}
        self.assertEqual(S.next_sync(source), 1000 + 6 * 3600)
        self.assertEqual(S.next_sync({**source, "interval_minutes": 15}), 1000 + 900)
        self.assertEqual([S.next_sync({**source, "failures": n}) - 1000 for n in (1, 2, 3, 9)],
                         [900, 3600, 21600, 21600])
        self.assertIsNone(S.next_sync({**source, "paused": True}))
        self.assertIsNone(S.next_sync({"last_sync": 1000}))
        self.assertEqual(S.next_sync({"url": URL}), 0)

    def test_history_keeps_last_500(self):
        with tempfile.TemporaryDirectory() as d:
            path = Path(d) / "sync_history.json"
            for i in range(502):
                S.add_history(path, {"n": i})
            self.assertEqual([e["n"] for e in S.load_history(path)], list(range(2, 502)))


def fake_tools(playlist, fail=None):
    """`playlist` maps track id -> title; scdl writes the files that are not there yet."""
    def run(cmd, **_):
        out = ""
        if "--flat-playlist" in cmd:
            out = "".join(f"{i}\n" for i in playlist)
        elif "--skip-download" in cmd:
            out = "".join(f"{i}\tDJ\t{t}\n" for i, t in playlist.items())
        elif fail:
            return subprocess.CompletedProcess(cmd, 1, "", fail)
        else:
            folder = Path(cmd[cmd.index("--path") + 1])
            for n, title in enumerate(playlist.values(), 1):
                (folder / f"{n}. DJ - {title.replace('/', '')}.mp3").write_bytes(title.encode())
        return subprocess.CompletedProcess(cmd, 0, out, "")
    return run


class SourceApiTests(unittest.TestCase):
    def setUp(self):
        self.c = wave_app.app.test_client()
        self.folder = f"auto-{uuid.uuid4().hex[:8]}"
        (LIBRARY / self.folder).mkdir()
        wave_app._set_source(self.folder, URL)
        self.addCleanup(self.c.delete, f"/api/sources/{self.folder}")

    def refresh(self, playlist, **kwargs):
        with mock.patch.object(wave_app.subprocess, "run", fake_tools(playlist, **kwargs)):
            wave_app.refresh_source(self.folder, URL)

    def state(self):
        return next(s for s in self.c.get("/api/sources").json if s["folder"] == self.folder)

    def changes(self, since=0):
        body = self.c.get(f"/api/sources/changes?since={since}").json
        return body, [c for c in body["changes"] if c["folder"] == self.folder]

    def test_playlist_that_changes_between_refreshes_marks_but_keeps_files(self):
        manual = LIBRARY / self.folder / "subida a mano.mp3"
        manual.write_bytes(b"m")
        self.refresh({"1": "100 Years", "2": "Feat. AC/DC"})
        self.assertEqual(self.state()["removed"], [])
        first, mine = self.changes()
        self.assertEqual(mine[0]["new_count"], 2)

        self.refresh({"1": "100 Years", "3": "Nueva"})
        self.assertEqual(self.state()["removed"], ["2. DJ - Feat. ACDC.mp3"])
        self.assertTrue((LIBRARY / self.folder / "2. DJ - Feat. ACDC.mp3").is_file())
        self.assertTrue(manual.is_file())
        _, later = self.changes(first["now"])
        self.assertEqual([c["files"] for c in later], [["2. DJ - Nueva.mp3"]])

        self.refresh({"1": "100 Years", "2": "Feat. AC/DC", "3": "Nueva"})
        self.assertEqual(self.state()["removed"], [])

    def test_failures_back_off_and_show_after_three(self):
        for n in range(1, 4):
            self.assertNotIn(self.folder, [f["folder"] for f in self.changes()[0]["failing"]])
            self.refresh({}, fail="playlist is private")
            self.assertEqual(self.state()["failures"], n)
        failing = next(f for f in self.changes()[0]["failing"] if f["folder"] == self.folder)
        self.assertEqual(failing["error"], "playlist is private")
        state = self.state()
        self.assertAlmostEqual(state["next_sync"] - state["last_sync"], 6 * 3600)
        self.refresh({"1": "x"})
        self.assertEqual(self.state()["failures"], 0)

    def test_scheduler_refreshes_due_playlists_and_respects_pause(self):
        runs = []
        scheduler = S.Scheduler(BASE, LIBRARY, wave_app._load_sources, lambda folder, url: runs.append(folder))
        self.addCleanup(scheduler.stop)
        self.c.patch(f"/api/sources/{self.folder}", json={"paused": True})
        scheduler.tick()
        self.assertNotIn(self.folder, runs)
        self.c.patch(f"/api/sources/{self.folder}", json={"paused": False})
        scheduler.tick()
        self.assertIn(self.folder, runs)

    def test_only_one_refresh_per_playlist(self):
        claim = S.claim_folder(BASE, self.folder)  # as held by another worker
        try:
            for endpoint, body in (("/api/playlist/sync", {"folder_name": self.folder}),
                                   ("/api/playlist/download", {"folder_name": self.folder, "url": URL})):
                self.assertEqual(self.c.post(endpoint, json=body).status_code, 409, endpoint)
            with mock.patch.object(wave_app.subprocess, "run") as run:
                wave_app.refresh_source(self.folder, URL)
            run.assert_not_called()
        finally:
            claim.close()

    def test_patch_configures_the_playlist(self):
        r = self.c.patch(f"/api/sources/{self.folder}", json={"interval_minutes": 30, "paused": True})
        self.assertEqual(r.status_code, 200, r.json)
        state = self.state()
        self.assertEqual((state["interval_minutes"], state["paused"], state["next_sync"]), (30, True, None))
        for bad in ({}, {"interval_minutes": 14}, {"interval_minutes": "30"}, {"interval_minutes": True},
                    {"paused": "no"}, {"url": "x"}, [1]):
            self.assertEqual(self.c.patch(f"/api/sources/{self.folder}", json=bad).status_code, 400, bad)
        self.assertEqual(self.c.patch("/api/sources/nope", json={"paused": True}).status_code, 404)
        self.c.delete(f"/api/sources/{self.folder}")
        self.assertEqual(self.c.patch(f"/api/sources/{self.folder}", json={"paused": True}).status_code, 404)

    def test_changes_rejects_bad_cursor(self):
        self.assertEqual(self.c.get("/api/sources/changes?since=ayer").status_code, 400)

class SpotifySourceTests(unittest.TestCase):
    def setUp(self):
        self.c = wave_app.app.test_client()
        self.auth = enrolled_headers()
        self.folder = f"sp-{uuid.uuid4().hex[:8]}"
        (LIBRARY / self.folder).mkdir()
        wave_app._set_source(self.folder, SPOTIFY)
        self.addCleanup(self.c.delete, f"/api/sources/{self.folder}")

    def fake_run(self, songs=(), error=None, missing=()):
        """spotify_beatport.run that "downloads" every song not in `done`."""
        def run(job_id, link, folder, *, save_job, done, **_):
            if error:
                raise link_downloads.LinkError(error)
            paths = []
            for song in songs:
                if song not in done:
                    done[song] = f"{folder}/{song}.mp3"
                    paths.append(done[song])
            save_job(job_id, status="done", paths=paths, files=[p.rsplit("/", 1)[1] for p in paths])
            return {"paths": paths, "done": done, "partial": False, "removed": [],
                    "unmatched": [{"title": t, "reason": "No está en Beatport ni en SoundCloud."} for t in missing]}
        return mock.patch.object(spotify_beatport, "run", side_effect=run)

    def state(self):
        return next(s for s in self.c.get("/api/sources").json if s["folder"] == self.folder)

    def new_songs(self, since=0):
        body = self.c.get(f"/api/sources/changes?since={since}").json
        return body["now"], [c["files"] for c in body["changes"] if c["folder"] == self.folder]

    def tick(self):
        # Only this playlist: other tests leave their own sources behind.
        scheduler = S.Scheduler(BASE, LIBRARY, lambda: {self.folder: wave_app._load_sources()[self.folder]},
                                wave_app.refresh_source)
        try:
            scheduler.tick()
        finally:
            scheduler.stop()

    def test_scheduler_refreshes_spotify_announces_new_songs_and_respects_pause(self):
        self.c.patch(f"/api/sources/{self.folder}", json={"paused": True})
        with self.fake_run(["one"]) as run:
            self.tick()
            run.assert_not_called()
            self.c.patch(f"/api/sources/{self.folder}", json={"paused": False})
            self.tick()
        now, changes = self.new_songs()
        self.assertEqual(changes, [["one.mp3"]])
        with self.fake_run(["one", "two"], missing=["A – B"]):
            wave_app.refresh_source(self.folder, SPOTIFY)
        self.assertEqual(self.new_songs(now)[1], [["two.mp3"]])
        self.assertEqual(self.state()["unmatched"][0]["title"], "A – B")
        self.assertEqual(sorted(wave_app._load_sources()[self.folder]["done"]), ["one", "two"])

    def test_failure_is_recorded_backs_off_and_keeps_what_came_down(self):
        def run(job_id, link, folder, *, save_job, done, **_):
            done["one"] = f"{folder}/one.mp3"
            save_job(job_id, files=["one.mp3"])
            raise link_downloads.SetupError("Falta beatportdl en el servidor.")

        with mock.patch.object(spotify_beatport, "run", side_effect=run):
            wave_app.refresh_source(self.folder, SPOTIFY)
        state = self.state()
        self.assertEqual((state["failures"], state["last_error"]), (1, "Falta beatportdl en el servidor."))
        self.assertEqual(state["next_sync"] - state["last_sync"], S.RETRY_DELAYS[0])
        self.assertIn("one", wave_app._load_sources()[self.folder]["done"])
        self.assertEqual(self.new_songs()[1], [["one.mp3"]])
        with self.fake_run() as again:
            self.tick()
        again.assert_not_called()  # not due yet

    def test_manual_refresh_needs_a_device_and_status_reaches_other_workers(self):
        with self.fake_run(["one"]), mock.patch.object(wave_app.threading, "Thread", InlineThread):
            body = {"folder_name": self.folder}
            self.assertEqual(self.c.post("/api/playlist/sync", json=body).status_code, 401)
            r = self.c.post("/api/playlist/sync", json=body, headers=self.auth)
        self.assertEqual(r.status_code, 200, r.json)
        with mock.patch.dict(wave_app.jobs, clear=True):
            self.assertEqual(self.c.get(f"/api/status/{r.json['job_id']}").json["status"], "done")

    def test_linking_needs_a_device_and_a_playlist_link(self):
        self.c.delete(f"/api/sources/{self.folder}")
        body = {"folder_name": self.folder, "url": SPOTIFY + "?si=x"}
        with mock.patch.object(wave_app.threading, "Thread") as thread:
            for endpoint in ("/api/sources", "/api/playlist/sync"):
                self.assertEqual(self.c.post(endpoint, json=body).status_code, 401, endpoint)
            self.assertNotIn("url", wave_app._load_sources()[self.folder])
            for bad in ("https://open.spotify.com/track/abc", "https://open.spotify.com/album/abc",
                        "https://open.spotify.com.evil.com/playlist/abc", "http://open.spotify.com/playlist/abc"):
                for endpoint in ("/api/sources", "/api/playlist/sync"):
                    r = self.c.post(endpoint, json={**body, "url": bad}, headers=self.auth)
                    self.assertEqual(r.status_code, 400, (endpoint, bad))
            thread.assert_not_called()
        r = self.c.post("/api/sources", json=body, headers=self.auth)
        self.assertEqual((r.status_code, r.json["url"]), (200, SPOTIFY))


if __name__ == "__main__":
    unittest.main()
