"""SoundCloud search and streaming (no library files).

Clients only ever send a search text or a numeric id, so the server never fetches a client URL.
SoundCloud serves audio as HLS, so each track is fetched with yt-dlp into a temporary cache
and served from there with Range support.
"""
import fcntl
import logging
import os
import tempfile
import time
from pathlib import Path

from flask import jsonify, request, send_file
from yt_dlp import YoutubeDL

API = "https://api-v2.soundcloud.com/"
CACHE_TTL = 20 * 60  # since last use
CACHE_MAX_BYTES = 1024 ** 3
MIME = {".m4a": "audio/mp4", ".mp3": "audio/mpeg", ".opus": "audio/ogg"}
log = logging.getLogger("wave.soundcloud")


def _api(path, **query):
    # yt-dlp's extractor already knows how to get and renew SoundCloud's client_id.
    with YoutubeDL({"quiet": True, "socket_timeout": 10}) as ydl:
        extractor = ydl.get_info_extractor("Soundcloud")
        extractor.initialize()
        return extractor._call_api(API + path, path, query=query)


def _download(track_id, dest):
    options = {
        "quiet": True, "noprogress": True, "socket_timeout": 15,
        "format": "bestaudio[format_id!*=preview]",  # a 30 s preview counts as not available
        "outtmpl": str(Path(dest) / f"{track_id}.%(ext)s"),
        "concurrent_fragment_downloads": 8,
    }
    with YoutubeDL(options) as ydl:
        ydl.download([f"https://api.soundcloud.com/tracks/{track_id}"])


def _item(raw):
    kind = {"track": "track", "playlist": "set", "user": "user"}.get(raw.get("kind"))
    if not kind or not raw.get("id"):
        return None
    user = raw if kind == "user" else raw.get("user") or {}
    return {
        "type": kind, "id": raw["id"],
        "title": raw.get("username" if kind == "user" else "title") or "",
        "uploader": user.get("username") or "",
        "artwork": raw.get("artwork_url") or user.get("avatar_url") or "",
        "duration": (raw.get("duration") or 0) / 1000,
        "url": raw.get("permalink_url") or "",
        "available": raw.get("policy") not in ("BLOCK", "SNIP"),
    }


def _cached(cache, track_id):
    return next((p for p in cache.glob(f"{track_id}.*") if p.suffix in MIME), None)


def _prune(cache, keep):
    files = []
    for path in cache.iterdir():
        try:
            if path.suffix in MIME and path != keep:
                files.append((path.stat().st_mtime, path.stat().st_size, path))
        except FileNotFoundError:
            pass  # another worker removed it
    total = keep.stat().st_size
    for mtime, size, path in sorted(files, reverse=True):
        total += size
        if total > CACHE_MAX_BYTES or mtime < time.time() - CACHE_TTL:
            path.unlink(missing_ok=True)


def _fetch(cache, track_id):
    """Path of the cached audio, downloading it once even with several workers."""
    cache.mkdir(exist_ok=True)
    with open(cache / f"{track_id}.lock", "a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        path = _cached(cache, track_id)
        if path:
            os.utime(path)
            return path
        with tempfile.TemporaryDirectory(dir=cache) as staging:
            _download(track_id, staging)
            done = _cached(Path(staging), track_id)
            if not done:
                raise RuntimeError("yt-dlp produced no audio file")
            path = cache / done.name
            os.replace(done, path)
        _prune(cache, path)
        return path


def register_soundcloud(app, base_dir):
    cache = Path(base_dir) / ".wave-stream-cache"

    @app.get("/api/soundcloud/search")
    def soundcloud_search():
        text = request.args.get("q", "").strip()[:200]
        if not text:
            return jsonify(error="Escribe algo para buscar."), 400
        try:
            found = _api("search", q=text, limit=30)
        except Exception:
            log.exception("soundcloud search failed")
            return jsonify(error="SoundCloud no responde."), 502
        return jsonify(results=[i for i in map(_item, found.get("collection") or []) if i])

    @app.get("/api/soundcloud/set/<int:set_id>")
    def soundcloud_set(set_id):
        try:
            found = _api(f"playlists/{set_id}")
            tracks = found.get("tracks") or []
            # Long sets come with only the id for most tracks.
            missing = [str(t["id"]) for t in tracks if not t.get("title")]
            full = {}
            for start in range(0, len(missing), 50):
                full.update((t["id"], t) for t in _api("tracks", ids=",".join(missing[start:start + 50])))
        except Exception:
            log.exception("soundcloud set failed")
            return jsonify(error="not_available"), 404
        items = []
        for track in tracks:
            track = full.get(track["id"], track)
            item = _item({**track, "kind": "track"})
            if not track.get("title"):
                item["available"] = False
            items.append(item)
        return jsonify(set=_item({**found, "kind": "playlist"}), tracks=items)

    @app.get("/api/soundcloud/stream/<int:track_id>")
    def soundcloud_stream(track_id):
        for _ in range(2):  # the file can be pruned between finding and opening it
            try:
                path = _fetch(cache, track_id)
            except Exception as error:
                log.warning("soundcloud track %s not available: %s", track_id, error)
                break
            try:
                return send_file(path, mimetype=MIME[path.suffix], conditional=True)
            except FileNotFoundError:
                continue
        return jsonify(error="not_available"), 404
