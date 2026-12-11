"""Last resort for a Spotify song: YouTube through yt-dlp, with the same strict matching as SoundCloud."""
import json
import logging
import os
import re
import shutil
import subprocess
from pathlib import Path

import soundcloud_match
from link_downloads import LinkError

log = logging.getLogger("wave.links")
# «(Official Video)», «[4K Remaster]»… describe the upload, not the version of the song.
_NOISE = re.compile(r"[(\[][^()\[\]]*\b(official|oficial|video|audio|lyrics?|visualizer|remaster(ed)?|hd|4k)\b"
                    r"[^()\[\]]*[)\]]", re.I)


def _resolve_bin():
    """Find yt-dlp even when the service starts with a minimal PATH."""
    configured = os.environ.get("YTDLP_BIN", "").strip()
    candidates = [configured, shutil.which("yt-dlp"), str(Path.home() / ".local/bin/yt-dlp")]
    return next((candidate for candidate in candidates if candidate and Path(candidate).is_file()), None)


YTDLP_BIN = _resolve_bin()
# YouTube asks servers to sign in before downloading. The owner leaves their session's cookies here.
COOKIES = Path(os.environ.get("YTDLP_COOKIES") or Path(__file__).with_name("youtube_cookies.txt"))


def _run(*args, timeout):
    cookies = ["--cookies", str(COOKIES)] if COOKIES.is_file() else []
    try:
        return subprocess.run([YTDLP_BIN, "--js-runtimes", "node", *cookies, *args],
                              capture_output=True, text=True, timeout=timeout)
    except (OSError, subprocess.TimeoutExpired):
        log.exception("yt-dlp failed")
        raise LinkError("YouTube no responde.") from None


def score(song, entry):
    channel = re.sub(r"\s*-\s*Topic$|VEVO$", "", entry.get("channel") or "")
    return soundcloud_match.score(song, {"title": _NOISE.sub("", entry.get("title") or "").strip(),
                                         "user": {"username": channel},
                                         "duration": (entry.get("duration") or 0) * 1000})


def find(song):
    """URL of the best accepted result, or None."""
    if not YTDLP_BIN or not song["duration"] or not song["artists"]:
        return None
    query = " ".join(f"{song['artists'][0]} {song['title']} {song['mix']}".split())
    result = _run("--flat-playlist", "--dump-json", f"ytsearch10:{query[:200]}", timeout=90)
    if result.returncode:
        log.warning("youtube search failed: %s", result.stderr[-300:])
        raise LinkError("YouTube no responde.")
    entries = [json.loads(line) for line in result.stdout.splitlines() if line.startswith("{")]
    best = max(((score(song, e), e["url"]) for e in entries if e.get("url")),
               key=lambda item: item[0], default=(0, None))
    return best[1] if best[0] >= soundcloud_match.MIN_SCORE else None


def download(url, staging, name, timeout):
    """The MP3 yt-dlp leaves in `staging`, called `name`."""
    stem = re.sub(r"[/\\%\x00-\x1f]", "", name).lstrip(".")[:150] or "audio"
    result = _run("--no-playlist", "-x", "--audio-format", "mp3", "--audio-quality", "0", "--embed-metadata",
                  "-o", f"{staging}/{stem}.%(ext)s", url, timeout=timeout)
    files = sorted(Path(staging).glob("*.mp3"))
    if result.returncode or not files:
        log.warning("yt-dlp gave no audio: %s", result.stderr[-300:])
        if "Sign in to confirm" in result.stderr:
            raise LinkError("YouTube pide iniciar sesión en el servidor (cookies).")
        raise LinkError("La descarga de YouTube falló.")
    return files
