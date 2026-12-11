"""Spotify account on the Wave server: PKCE login, encrypted session, playlists and Connect control.

Tokens stay here: they are never part of a response or a log line.
Needs SPOTIFY_CLIENT_ID, SPOTIFY_REDIRECT_URI and SPOTIFY_TOKEN_KEY (environment or .env).
"""
import base64
import contextlib
import fcntl
import hashlib
import hmac
import html
import json
import logging
import os
import re
import secrets
import subprocess
import time
import unicodedata
from pathlib import Path
from urllib.parse import quote, urlencode

import mutagen
import requests
from flask import Blueprint, g, jsonify, request
from mutagen.easymp4 import EasyMP4Tags

from library_db import AUDIO_EXTS

AUTHORIZE = "https://accounts.spotify.com/authorize"
TOKEN = "https://accounts.spotify.com/api/token"
API = "https://api.spotify.com/v1/"
SCOPES = ("user-read-playback-state user-modify-playback-state playlist-read-private "
          "playlist-read-collaborative user-library-read user-read-private")
CALLBACK = "/api/spotify/callback"
CACHE_TTL = 15 * 60
PENDING_TTL = 10 * 60
log = logging.getLogger("wave.spotify")
EasyMP4Tags.RegisterFreeformKey("isrc", "ISRC")


class SpotifyError(Exception):
    def __init__(self, code, message, status):
        super().__init__(message)
        self.code, self.status = code, status


def _not_connected():
    return SpotifyError("not_connected", "Conecta tu cuenta de Spotify.", 409)


def _unreachable():
    return SpotifyError("spotify_error", "Spotify no responde.", 502)


def _json(response):
    try:
        return response.json()
    except ValueError:
        return {}


def _send(method, url, **kwargs):
    try:
        return requests.request(method, url, timeout=15, **kwargs)
    except requests.RequestException:
        raise _unreachable() from None


class Account:
    def __init__(self, base_dir):
        self.base = Path(base_dir)
        self.session_file = self.base / "spotify_session.bin"
        self.pending_file = self.base / "spotify_pending.json"

    def setting(self, name):
        if os.environ.get(name):
            return os.environ[name]
        env = self.base / ".env"
        if env.exists():
            for line in env.read_text().splitlines():
                key, _, value = line.partition("=")
                if key.strip() == name:
                    return value.strip().strip("\"'")
        return ""

    def configured(self):
        return all(map(self.setting, ("SPOTIFY_CLIENT_ID", "SPOTIFY_REDIRECT_URI", "SPOTIFY_TOKEN_KEY")))

    @contextlib.contextmanager
    def lock(self):
        # Spotify rotates refresh tokens, so only one worker may renew at a time.
        with open(self.base / ".wave-spotify.lock", "a") as handle:
            fcntl.flock(handle, fcntl.LOCK_EX)
            yield

    def _write(self, path, data):
        temp = path.with_name(path.name + ".tmp")
        with os.fdopen(os.open(temp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "wb") as handle:
            handle.write(data)
        os.replace(temp, path)

    def _openssl(self, data, *flags):
        # openssl ships with the system, so no crypto dependency; the key goes by env, not argv.
        return subprocess.run(
            ["openssl", "enc", "-aes-256-cbc", "-pbkdf2", "-pass", "env:WAVE_SPOTIFY_PASS", *flags],
            input=data, capture_output=True, check=True,
            env={**os.environ, "WAVE_SPOTIFY_PASS": self.setting("SPOTIFY_TOKEN_KEY")}).stdout

    def load(self):
        if not self.session_file.exists() or not self.setting("SPOTIFY_TOKEN_KEY"):
            return None
        try:
            return json.loads(self._openssl(self.session_file.read_bytes(), "-d"))
        except (OSError, ValueError, subprocess.CalledProcessError):
            log.warning("spotify session cannot be read; connect again")
            return None

    def save(self, session):
        self._write(self.session_file, self._openssl(json.dumps(session).encode()))

    def disconnect(self):
        with self.lock():
            self.session_file.unlink(missing_ok=True)
            self.pending_file.unlink(missing_ok=True)

    def authorize_url(self):
        verifier, state = secrets.token_urlsafe(64), secrets.token_urlsafe(16)
        pending = {"state": state, "verifier": verifier, "expires": time.time() + PENDING_TTL}
        self._write(self.pending_file, json.dumps(pending).encode())
        challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).decode().rstrip("=")
        return AUTHORIZE + "?" + urlencode({
            "client_id": self.setting("SPOTIFY_CLIENT_ID"), "response_type": "code",
            "redirect_uri": self.setting("SPOTIFY_REDIRECT_URI"), "scope": SCOPES, "state": state,
            "code_challenge_method": "S256", "code_challenge": challenge})

    def finish(self, state, code, error):
        with self.lock():
            try:
                pending = json.loads(self.pending_file.read_text())
            except (OSError, ValueError):
                pending = {}
            if (not pending or pending["expires"] < time.time()
                    or not hmac.compare_digest(state.encode(), pending["state"].encode())):
                raise SpotifyError("bad_state", "La respuesta no corresponde a una conexión en curso. "
                                   "Vuelve a empezar desde Wave.", 400)
            self.pending_file.unlink()
            if error:
                raise SpotifyError("denied", "Has cancelado la autorización." if error == "access_denied"
                                   else f"Spotify respondió: {error}", 400)
            response = _send("POST", TOKEN, data={
                "grant_type": "authorization_code", "code": code, "code_verifier": pending["verifier"],
                "redirect_uri": self.setting("SPOTIFY_REDIRECT_URI"),
                "client_id": self.setting("SPOTIFY_CLIENT_ID")})
            data = _json(response)
            if not response.ok or "refresh_token" not in data:
                raise SpotifyError("denied", "Spotify respondió: " +
                                   str(data.get("error_description") or response.status_code), 400)
            me = _send("GET", API + "me", headers={"Authorization": "Bearer " + data["access_token"]})
            me = _json(me) if me.ok else {}
            self.save({"id": secrets.token_hex(8), "access_token": data["access_token"],
                       "refresh_token": data["refresh_token"],
                       "expires_at": time.time() + data["expires_in"] - 60,
                       "user": me.get("display_name") or me.get("id"), "product": me.get("product")})

    def session(self):
        """The stored session with a valid access token."""
        with self.lock():
            session = self.load()
            if not session:
                raise _not_connected()
            if session["expires_at"] > time.time():
                return session
            response = _send("POST", TOKEN, data={
                "grant_type": "refresh_token", "refresh_token": session["refresh_token"],
                "client_id": self.setting("SPOTIFY_CLIENT_ID")})
            data = _json(response)
            if data.get("error") == "invalid_grant":
                self.session_file.unlink(missing_ok=True)
                raise _not_connected()
            if not response.ok or "access_token" not in data:
                raise _unreachable()
            session.update(access_token=data["access_token"],
                           refresh_token=data.get("refresh_token") or session["refresh_token"],
                           expires_at=time.time() + data["expires_in"] - 60)
            self.save(session)
            return session

    def api(self, method, path, body=None):
        token = self.session()["access_token"]
        response = _send(method, path if path.startswith(API) else API + path,
                         headers={"Authorization": "Bearer " + token}, json=body)
        if response.status_code in (202, 204):
            return None
        data = _json(response)
        if response.ok:
            return data or None
        error = data.get("error") if isinstance(data.get("error"), dict) else {}
        detail = f"{error.get('reason', '')} {error.get('message', '')}"
        if response.status_code == 403 and re.search("premium", detail, re.I):
            raise SpotifyError("premium", "Reproducir desde Wave necesita Spotify Premium.", 403)
        if response.status_code == 404 and re.search("device", detail, re.I):
            raise SpotifyError("no_device", "No hay ningún dispositivo de Spotify activo. "
                               "Abre Spotify en el Mac o en un altavoz.", 404)
        if response.status_code == 429:
            raise SpotifyError("rate_limited", "Spotify está limitando las peticiones. Espera unos segundos.", 429)
        if response.status_code == 403:
            raise SpotifyError("forbidden", "Spotify no permite ver o hacer esto con tu cuenta.", 403)
        raise SpotifyError("spotify_error", f"Spotify respondió con un error ({response.status_code}).", 502)

    def pages(self, path):
        items = []
        while path:
            data = self.api("GET", path) or {}
            items += data.get("items") or []
            path = data.get("next")
            if path and not path.startswith(API):
                break
        return items


def _cover(images):
    return next((i["url"] for i in images or [] if (i.get("width") or 999) <= 300),
                images[0]["url"] if images else "")


def _track(raw):
    album = raw.get("album") or {}
    artists = [a["name"] for a in raw.get("artists") or [] if a.get("name")]
    return {"id": raw.get("id"), "uri": raw.get("uri"), "name": raw.get("name") or "",
            "artist": ", ".join(artists), "artists": artists, "album": album.get("name") or "",
            "duration": raw.get("duration_ms") or 0, "cover": _cover(album.get("images")),
            "isrc": (raw.get("external_ids") or {}).get("isrc") or ""}


def _isrc(value):
    return re.sub(r"[^A-Z0-9]", "", value.upper())


class Matcher:
    """Says which Spotify songs are already in the server library."""

    def __init__(self, library, normalize):
        self.library, self.normalize = Path(library), normalize
        self.seen = {}  # path -> ((mtime, size), (isrc, keys, duration_ms))

    def key(self, text):
        # normalize() expects a filename, so give it an extension and no slashes.
        return self.normalize(unicodedata.normalize("NFC", text).replace("/", " ") + ".x")

    def _read(self, path):
        keys, isrc, duration = {self.key(path.stem)}, "", 0
        try:
            audio = mutagen.File(path, easy=True)
            if audio is not None:  # a file without tags is falsy
                duration = int(getattr(audio.info, "length", 0) * 1000)
                tag = lambda name: (audio.get(name) or [""])[0]
                isrc = _isrc(str(tag("isrc")))
                if tag("artist") and tag("title"):
                    keys.add(self.key(f"{tag('artist')} {tag('title')}"))
        except Exception:
            pass  # broken tags: the filename still counts
        return isrc, keys - {""}, duration

    def index(self):
        by_isrc, by_key, seen = {}, {}, {}
        for root, dirs, files in os.walk(self.library):
            dirs[:] = [d for d in dirs if not d.startswith(".")]
            for name in files:
                path = Path(root) / name
                if name.startswith(".") or path.suffix.lower() not in AUDIO_EXTS:
                    continue
                try:
                    stat = path.stat()
                except OSError:
                    continue
                stamp = (stat.st_mtime_ns, stat.st_size)
                old = self.seen.get(path)
                info = old[1] if old and old[0] == stamp else self._read(path)
                seen[path] = (stamp, info)
                isrc, keys, duration = info
                relative = path.relative_to(self.library).as_posix()
                if isrc:
                    by_isrc[isrc] = relative
                for key in keys:
                    by_key.setdefault(key, []).append((duration, relative))
        self.seen = seen
        return by_isrc, by_key

    def mark(self, tracks):
        """Adds library = server | possible | missing to each track."""
        by_isrc, by_key = self.index()
        marked = []
        for track in tracks:
            artists = track["artists"]
            names = {" ".join(artists), artists[0] if artists else ""}
            found = [c for n in names if n for c in by_key.get(self.key(f"{n} {track['name']}"), [])]
            path = by_isrc.get(_isrc(track["isrc"]))
            path = path or next((p for d, p in found if d and abs(d - track["duration"]) <= 3000), None)
            state = "server" if path else "possible" if found else "missing"
            item = {**track, "library": state, "path": path or (found[0][1] if found else None)}
            if state != "server":
                item["beatport_query"] = f"{artists[0] if artists else ''} {track['name']}".strip()
            marked.append(item)
        return marked


def register_spotify(app, base_dir, library, normalize):
    account = Account(base_dir)
    matcher = Matcher(library, normalize)
    cache = {}  # (session id, name) -> (fetched at, items)
    api = Blueprint("spotify", __name__)

    @api.before_request
    def require_device():
        # The account is private even while the server still accepts clients without token.
        if request.path != CALLBACK and not g.get("wave_device"):
            return jsonify(error="unauthorized"), 401

    @api.errorhandler(SpotifyError)
    def failed(error):
        return jsonify(error=error.code, message=str(error)), error.status

    @api.after_request
    def no_store(response):
        response.headers["Cache-Control"] = "no-store"
        return response

    def status():
        session = account.load() or {}
        return jsonify(configured=account.configured(), connected=bool(session),
                       user=session.get("user"), product=session.get("product"),
                       redirect_uri=account.setting("SPOTIFY_REDIRECT_URI"))

    @api.get("/api/spotify/account")
    def get_account():
        return status()

    @api.delete("/api/spotify/account")
    def disconnect():
        account.disconnect()
        cache.clear()
        return status()

    @api.post("/api/spotify/connect")
    def connect():
        if not account.configured():
            raise SpotifyError("not_configured", "Faltan SPOTIFY_CLIENT_ID, SPOTIFY_REDIRECT_URI o "
                               "SPOTIFY_TOKEN_KEY en el servidor.", 503)
        return jsonify(url=account.authorize_url())

    @api.get(CALLBACK)
    def callback():
        args = request.args
        try:
            account.finish(args.get("state", ""), args.get("code", ""), args.get("error", ""))
            title, text, code = "Spotify conectado", "Ya puedes volver a Wave.", 200
        except SpotifyError as error:
            title, text, code = "No se pudo conectar", str(error), error.status
        page = f'<!doctype html><meta charset="utf-8"><title>Wave</title><h1>{title}</h1><p>{html.escape(text)}</p>'
        return page, code, {"Content-Type": "text/html; charset=utf-8"}

    def cached(name, fetch):
        session = account.load()
        if not session:
            raise _not_connected()
        key = (session["id"], name)
        entry = cache.get(key)
        if not entry or time.time() - entry[0] >= CACHE_TTL:
            entry = cache[key] = (time.time(), fetch())
        return entry

    @api.get("/api/spotify/playlists")
    def playlists():
        def fetch():
            return [{"id": p["id"], "uri": p.get("uri"), "name": p.get("name") or "",
                     "owner": (p.get("owner") or {}).get("display_name") or "",
                     "count": (p.get("items") or p.get("tracks") or {}).get("total"),
                     "cover": _cover(p.get("images"))}
                    for p in account.pages("me/playlists?limit=50") if p]
        updated, items = cached("playlists", fetch)
        return jsonify(playlists=items, updated=updated)

    def songs(name, path):
        def fetch():
            # Playlist entries carry the song in "item" (formerly "track"); episodes are skipped.
            raw = (e.get("item") or e.get("track") for e in account.pages(path) if e)
            return [_track(t) for t in raw if isinstance(t, dict) and t.get("type", "track") == "track"]
        updated, items = cached(name, fetch)
        return jsonify(tracks=matcher.mark(items), updated=updated)

    @api.get("/api/spotify/playlists/<playlist_id>/tracks")
    def playlist_tracks(playlist_id):
        if not re.fullmatch(r"[A-Za-z0-9]+", playlist_id):
            return jsonify(error="not_found"), 404
        return songs(playlist_id, f"playlists/{playlist_id}/items?limit=50")

    @api.get("/api/spotify/saved")
    def saved():
        return songs("saved", "me/tracks?limit=50")

    @api.get("/api/spotify/devices")
    def devices():
        data = account.api("GET", "me/player/devices") or {}
        return jsonify(devices=[
            {"id": d.get("id"), "name": d.get("name"), "type": d.get("type"), "active": d.get("is_active"),
             "volume": d.get("volume_percent"), "restricted": d.get("is_restricted")}
            for d in data.get("devices") or []])

    @api.get("/api/spotify/player")
    def player_state():
        data = account.api("GET", "me/player?additional_types=track")
        if not data:
            return jsonify(state=None)
        device, item = data.get("device"), data.get("item")
        return jsonify(state={
            "playing": data.get("is_playing"), "progress": data.get("progress_ms") or 0,
            "shuffle": data.get("shuffle_state"), "repeat": data.get("repeat_state"),
            "device": device and {"id": device.get("id"), "name": device.get("name"),
                                  "volume": device.get("volume_percent")},
            "track": item and _track(item)})

    @api.post("/api/spotify/player/<action>")
    def control(action):
        data = request.get_json(silent=True)
        data = data if isinstance(data, dict) else {}
        device = str(data.get("device_id") or "")
        target = f"device_id={quote(device, safe='')}" if device else ""
        value = data.get("value")
        body = None
        if action == "play":
            method, path, body = "PUT", "me/player/play", {}
            uris, context, offset = data.get("uris"), data.get("context_uri"), data.get("offset")
            if uris is not None:
                if not isinstance(uris, list) or not uris or not all(
                        re.fullmatch(r"spotify:track:[A-Za-z0-9]+", str(u)) for u in uris):
                    return jsonify(error="invalid_content"), 400
                body["uris"] = uris[:100]
            if context is not None:
                if not re.fullmatch(r"spotify:(playlist|album|artist):[A-Za-z0-9]+", str(context)):
                    return jsonify(error="invalid_content"), 400
                body["context_uri"] = context
            if offset is not None:
                body["offset"] = {"position": offset} if isinstance(offset, int) else {"uri": str(offset)}
            body = body or None  # empty body = resume
        elif action in ("pause", "next", "previous"):
            method, path = ("PUT" if action == "pause" else "POST"), f"me/player/{action}"
        elif action in ("seek", "volume"):
            if not isinstance(value, (int, float)):
                return jsonify(error="invalid_value"), 400
            number = max(0, round(value))
            method = "PUT"
            path = (f"me/player/seek?position_ms={number}" if action == "seek"
                    else f"me/player/volume?volume_percent={min(100, number)}")
        elif action == "transfer" and device:
            account.api("PUT", "me/player", {"device_ids": [device], "play": True})
            return jsonify(ok=True)
        else:
            return jsonify(error="invalid_action"), 400
        if target:
            path += ("&" if "?" in path else "?") + target
        account.api(method, path, body)
        return jsonify(ok=True)

    app.register_blueprint(api)
