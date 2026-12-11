"""Periodic refresh of the playlists linked to a SoundCloud or Spotify source (see sources.json)."""
import fcntl
import hashlib
import json
import logging
import os
import shutil
import subprocess
import sys
import threading
import time
from pathlib import Path

DEFAULT_INTERVAL = 360  # minutes
MIN_INTERVAL = 15
RETRY_DELAYS = (15 * 60, 60 * 60, 6 * 60 * 60)
HISTORY_LIMIT = 500
log = logging.getLogger("wave.scheduler")


def try_lock(path):
    """Open file holding an exclusive flock, or None if another thread or process has it."""
    f = open(path, "a")
    try:
        fcntl.flock(f, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except OSError:
        f.close()
        return None
    return f


def claim_folder(base_dir, folder):
    """One refresh per playlist across workers. Close the returned file to release it."""
    locks = Path(base_dir) / ".wave-jobs"
    locks.mkdir(exist_ok=True)
    return try_lock(locks / f"sync-{hashlib.sha1(folder.encode()).hexdigest()}.lock")


def next_sync(source):
    """Timestamp of the next scheduled refresh, or None if paused or not linked."""
    if source.get("paused") or not source.get("url"):
        return None
    last = source.get("last_sync")
    if not last:
        return 0
    failures = source.get("failures", 0)
    if failures:
        return last + RETRY_DELAYS[min(failures, len(RETRY_DELAYS)) - 1]
    return last + source.get("interval_minutes", DEFAULT_INTERVAL) * 60


def load_history(path):
    try:
        return json.loads(Path(path).read_text())
    except (OSError, ValueError):
        return []


def add_history(path, entry):
    """Caller must hold the sources lock."""
    path = Path(path)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps((load_history(path) + [entry])[-HISTORY_LIMIT:], ensure_ascii=False))
    os.replace(tmp, path)


def _ytdlp(*args, timeout=300):
    binary = shutil.which("yt-dlp")
    command = [binary] if binary else [sys.executable, "-m", "yt_dlp"]
    return subprocess.run([*command, *args], capture_output=True, text=True, timeout=timeout)


def track_source_removals(source, url, files, normalize):
    """Source fields to update: `tracks` (id -> name keys ever seen) and `removed` (files no longer listed).

    Empty when the playlist cannot be listed, so a network error never marks anything.
    Files that never came from the source (uploaded by hand) are never marked.
    """
    listing = _ytdlp("--flat-playlist", "--print", "%(id)s", url)
    current = set(listing.stdout.split())
    if listing.returncode != 0 or not current:
        return {}
    known = source.get("tracks", {}) if source.get("tracks_url") == url else {}
    if current - known.keys():
        details = _ytdlp("--skip-download", "--ignore-errors", "--print", "%(id)s\t%(uploader)s\t%(title)s", url)
        for line in details.stdout.splitlines():
            parts = line.split("\t", 2)
            if len(parts) == 3:
                track_id, uploader, title = parts
                # The "0_" prefix is what normalize() strips, so titles starting with digits survive.
                known[track_id] = [normalize("0_" + name.replace("/", "") + ".mp3")
                                   for name in (title, f"{uploader} - {title}")]
    present = {key for i, keys in known.items() if i in current for key in keys}
    gone = {key for i, keys in known.items() if i not in current for key in keys} - present
    removed = []
    for name in sorted(files):
        keys = {normalize(name), normalize("0_" + name)}
        if keys & gone and not keys & present:
            removed.append(name)
    return {"tracks": known, "tracks_url": url, "removed": removed}


class Scheduler:
    """Every worker starts one; only the holder of scheduler.lock refreshes."""

    def __init__(self, base_dir, library_dir, load_sources, refresh, tick_seconds=60.0):
        self.lock_path = Path(base_dir) / "scheduler.lock"
        self.library_dir = Path(library_dir)
        self.load_sources, self.refresh, self.tick_seconds = load_sources, refresh, tick_seconds
        self._leader = None
        self._stop = threading.Event()

    def tick(self):
        self._leader = self._leader or try_lock(self.lock_path)
        if not self._leader:  # retried next tick, in case the leader dies
            return
        for folder in list(self.load_sources()):
            source = self.load_sources().get(folder, {})  # may have changed during earlier refreshes
            due = next_sync(source)
            if due is not None and due <= time.time() and (self.library_dir / folder).is_dir():
                try:
                    self.refresh(folder, source["url"])
                except Exception:
                    log.exception("scheduled refresh failed: %s", folder)

    def _loop(self):
        while not self._stop.wait(self.tick_seconds):
            try:
                self.tick()
            except Exception:
                log.exception("scheduler tick failed")

    def start(self):
        threading.Thread(target=self._loop, name="wave-scheduler", daemon=True).start()
        return self

    def stop(self):
        self._stop.set()
        if self._leader:
            self._leader.close()
            self._leader = None
