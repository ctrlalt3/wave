"""The song list of a SoundCloud playlist job (run_scdl_playlist). No network: scdl is faked."""
import subprocess
import unittest
import uuid
from pathlib import Path
from unittest import mock

from appenv import LIBRARY, wave_app


class SoundCloudPlaylistSongsTests(unittest.TestCase):
    def test_new_and_duplicate_songs_are_listed_at_the_end(self):
        folder = f"sc-{uuid.uuid4().hex[:8]}"
        (LIBRARY / folder).mkdir(parents=True)
        (LIBRARY / folder / "Artist - Old.mp3").write_bytes(b"o")

        def scdl(cmd, **kwargs):
            if cmd[0] != wave_app.SCDL_BIN:
                return real_run(cmd, **kwargs)
            target = Path(cmd[cmd.index("--path") + 1])
            (target / "Artist - New.mp3").write_bytes(b"n")
            (target / "01. Artist - Old.flac").write_bytes(b"d")  # the same song under another name
            return subprocess.CompletedProcess(cmd, 0, "", "")

        real_run = subprocess.run
        job_id = str(uuid.uuid4())
        with mock.patch.object(wave_app, "resolve_soundcloud_url", side_effect=lambda url: url), \
                mock.patch.object(wave_app.subprocess, "run", side_effect=scdl):
            wave_app.run_scdl_playlist(job_id, "https://soundcloud.com/a/sets/b", folder)
        job = wave_app.jobs[job_id]
        self.assertEqual(job["status"], "done", job)
        self.assertEqual(job["songs"], [{"title": "Artist - New", "state": "done", "source": "soundcloud"},
                                        {"title": "01. Artist - Old", "state": "repeated"}])


if __name__ == "__main__":
    unittest.main()
