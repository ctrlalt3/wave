"""A Spotify song that Beatport cannot give, taken from SoundCloud only when it is surely the same one."""
import logging
import os
import re
import shutil
import subprocess
from pathlib import Path

import beatport_match
import library_db
import soundcloud_stream
from link_downloads import LinkError
from wave_security import is_soundcloud_url

MIN_SCORE = 0.82  # stricter than Beatport: anyone can upload anything to SoundCloud
TOLERANCE = 5  # seconds
TIMEOUT = 10 * 60
# The score alone lets unrequested versions through (a remix by the right artist reaches 0.88).
_VERSION = re.compile(r"\b(remix|rework|edit|dub|bootleg|flip|vip|mashup|sped[\s_-]*up|slowed|nightcore|live|"
                      r"instrumental|karaoke|cover)\b", re.I)
log = logging.getLogger("wave.links")


def _resolve_scdl_bin():
    """Find scdl even when the service starts with a minimal PATH."""
    configured = os.environ.get("SCDL_BIN", "").strip()
    candidates = [configured, shutil.which("scdl"), str(Path.home() / ".local/bin/scdl")]
    return next((candidate for candidate in candidates if candidate and Path(candidate).is_file()), "scdl")


SCDL_BIN = _resolve_scdl_bin()


def _versions(text):
    text = re.sub(r"\b(radio edit|original mix)\b", " ", text, flags=re.I)  # the plain version
    return {re.sub(r"[\s_-]", "", word.lower()) for word in _VERSION.findall(text)}


def score(song, raw):
    """0-1 for a SoundCloud search result, 0 if it must not be downloaded.

    song: {title, mix, artists, name, original, duration (seconds)}.
    """
    title = raw.get("title") or ""
    if not song["duration"] or not song["artists"] or raw.get("policy") in ("BLOCK", "SNIP"):
        return 0
    if abs((raw.get("duration") or 0) / 1000 - song["duration"]) > TOLERANCE:
        return 0
    # Every version word of the song must be there, and no other one.
    versions = _versions(title)
    if _versions(song["name"]) - versions or versions - _versions(song["original"]):
        return 0
    # The whole song title must be there: «Hold On» is not «Hold On Tight».
    if not (set(beatport_match._words(song["title"])) <= set(beatport_match._words(title))
            or beatport_match._compact(song["title"]) in beatport_match._compact(title)):
        return 0
    uploader = (raw.get("user") or {}).get("username") or ""
    readings = [(title, [uploader])]
    parts = re.split(r"\s+[-–—]\s+", title, maxsplit=1)  # «Artist - Title»
    if len(parts) == 2:
        readings.append((parts[1], [parts[0], uploader]))
    best = 0
    for text, artists in readings:
        # Half a name is another artist: «DJ Snake» / «DJ Shadow» would still reach MIN_SCORE.
        if beatport_match._artist_similarity(song["artists"], artists) <= 0.5:
            continue
        base, mix = beatport_match.split_title(text)
        best = max(best, beatport_match.score(song, {"title": base, "mix": mix, "artists": artists, "remixers": []}))
    return best


def find(song):
    """URL of the best accepted result, or None. Without Spotify's duration nothing is accepted."""
    if not song["duration"] or not song["artists"]:
        return None
    artist = song["artists"][0]
    queries = dict.fromkeys(" ".join(q.split()) for q in (
        f"{artist} {song['title']} {song['mix']}", f"{artist} {song['title']}"))
    for query in queries:
        try:
            results = soundcloud_stream._api("search/tracks", q=query[:200], limit=20).get("collection") or []
        except Exception:
            log.exception("soundcloud search failed")
            raise LinkError("SoundCloud no responde.") from None
        accepted = [(score(song, r), r["permalink_url"]) for r in results
                    if is_soundcloud_url(r.get("permalink_url"))]
        best = max(accepted, key=lambda item: item[0], default=(0, None))
        if best[0] >= MIN_SCORE:
            return best[1]
    return None


def download(url, staging, timeout=TIMEOUT):
    """The audio files scdl leaves in `staging`."""
    try:
        result = subprocess.run([SCDL_BIN, "-l", url, "--path", str(staging), "--no-playlist-folder", "--onlymp3"],
                                capture_output=True, text=True, timeout=timeout)
    except (OSError, subprocess.TimeoutExpired):
        log.exception("scdl failed")
        raise LinkError("La descarga de SoundCloud falló.") from None
    files = sorted(f for f in Path(staging).rglob("*")
                   if f.is_file() and not f.is_symlink() and f.suffix.lower() in library_db.AUDIO_EXTS)
    if result.returncode or not files:
        log.warning("scdl gave no audio: %s", (result.stderr or "")[-300:])
        raise LinkError("La descarga de SoundCloud falló.")
    return files
