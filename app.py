import os
import re
import json
import time
import subprocess
import threading
import functools
import uuid
import hashlib
import hmac
import unicodedata
import shutil
import tempfile
import requests
from io import BytesIO
from pathlib import Path
from urllib.parse import urljoin, urlparse, parse_qs, urlencode, urlunparse, quote
from flask import Flask, request, jsonify, send_file, send_from_directory, Response, g
from flask_cors import CORS
from werkzeug.middleware.proxy_fix import ProxyFix
import mutagen
from mutagen.mp3 import MP3
from mutagen.id3 import ID3
from mutagen.mp4 import MP4Cover

from wave_security import safe_library_path, is_soundcloud_url, resolve_soundcloud_url, register_limits
from auth import register_auth
import sync_scheduler

app = Flask(__name__, static_folder="static")
# Real client IP behind the local nginx (the app only listens on 127.0.0.1).
app.wsgi_app = ProxyFix(app.wsgi_app, x_for=1)
# No cross-origin access unless origins are configured (Electron and iOS do not need CORS).
CORS(app, origins=[o.strip() for o in os.environ.get("WAVE_CORS_ORIGINS", "").split(",") if o.strip()])

BASE_DIR = Path(os.environ.get("WAVE_BASE_DIR") or Path(__file__).parent).resolve()
register_limits(app)  # before auth so abusive clients are cut off first
register_auth(app, BASE_DIR, exempt=("/api/remote/play", "/api/spotify/callback", "/api/relay/report", "/api/relay/reports", "/api/relay/ack"))  # el relay tiene su propio token (X-Relay-Token)
from desktop_api import register_desktop_api
register_desktop_api(app, BASE_DIR)
from soundcloud_stream import register_soundcloud
register_soundcloud(app, BASE_DIR)
DOWNLOAD_DIR = BASE_DIR / "downloads"
DOWNLOAD_DIR.mkdir(exist_ok=True)
STATS_FILE = BASE_DIR / "play_stats.json"
SOURCES_FILE = BASE_DIR / "sources.json"
HISTORY_FILE = BASE_DIR / "sync_history.json"
METADATA_CACHE = BASE_DIR / "metadata_cache.json"
# ════════════════════════════════════════════════════════
# PLAY STATS & METADATA
# ════════════════════════════════════════════════════════
class _SharedLock:
    """Thread lock plus flock, so gunicorn workers serialize JSON read-modify-write too."""
    def __init__(self, path):
        self._t, self._path, self._fd = threading.Lock(), path, None

    def __enter__(self):
        import fcntl
        self._t.acquire()
        try:
            self._fd = open(self._path, "a")
            fcntl.flock(self._fd, fcntl.LOCK_EX)
        except BaseException:
            self._t.release()
            raise
        return self

    def __exit__(self, *_):
        try:
            self._fd.close()
        finally:
            self._fd = None
            self._t.release()


_stats_lock = _SharedLock(BASE_DIR / ".wave-stats.lock")
_sources_lock = _SharedLock(BASE_DIR / ".wave-sources.lock")
_meta_lock = threading.Lock()
from cloud_api import register_cloud_api
resolve_cloud_track = register_cloud_api(app, BASE_DIR, _stats_lock)
from relay_api import register_relay_api
register_relay_api(app, BASE_DIR)
import library_db
import library_files
import link_downloads
import session_api
import soundcloud_match
import spotify_beatport
session_api.register_session(app, library_db.register_sync(app, BASE_DIR, DOWNLOAD_DIR), DOWNLOAD_DIR)


def _load_stats():
    if STATS_FILE.exists():
        try:
            return json.loads(STATS_FILE.read_text())
        except Exception:
            pass
    return {}


def _save_stats(stats):
    temporary = STATS_FILE.with_name('.wave-stats-' + uuid.uuid4().hex + '.tmp')
    temporary.write_text(json.dumps(stats, ensure_ascii=False, indent=1))
    os.replace(temporary, STATS_FILE)


def _load_sources():
    if SOURCES_FILE.exists():
        try:
            data = json.loads(SOURCES_FILE.read_text())
            if not isinstance(data, dict):
                return {}
            for source in data.values():
                # Saved before only https was accepted; upgraded here, persisted on the next save.
                url = str(source.get("url") or "")
                if url.startswith("http://") and is_soundcloud_url("https://" + url[7:]):
                    source["url"] = "https://" + url[7:]
            return data
        except Exception:
            pass
    return {}


def _save_sources(sources):
    temporary = SOURCES_FILE.with_name('.wave-sources-' + uuid.uuid4().hex + '.tmp')
    temporary.write_text(json.dumps(sources, ensure_ascii=False, indent=1))
    os.replace(temporary, SOURCES_FILE)


def _set_source(folder, url, **updates):
    """Create or update a playlist's server-side source record."""
    with _sources_lock:
        sources = _load_sources()
        source = sources.get(folder, {})
        source.update(updates)
        if url is not None:
            source["url"] = url
        source.setdefault("added", time.time())
        sources[folder] = source
        _save_sources(sources)
        return source.copy()


def _load_meta_cache():
    if METADATA_CACHE.exists():
        try:
            return json.loads(METADATA_CACHE.read_text())
        except Exception:
            pass
    return {}


def _save_meta_cache(cache):
    METADATA_CACHE.write_text(json.dumps(cache, ensure_ascii=False))


def _embedded_art(filepath: Path):
    """(data, mime) of the embedded cover: FLAC PICTURE block, ID3 APIC (MP3, WAV, AIFF) or MP4 covr."""
    try:
        audio = mutagen.File(str(filepath))
        pictures = getattr(audio, "pictures", None)
        if not pictures:
            tags = getattr(audio, "tags", None)
            pictures = tags.getall("APIC") if hasattr(tags, "getall") else []
            covers = tags.get("covr") if not pictures and hasattr(tags, "get") else None
            if covers:  # MP4 (m4a): SoundCloud downloads
                png = covers[0].imageformat == MP4Cover.FORMAT_PNG
                return bytes(covers[0]), "image/png" if png else "image/jpeg"
        if pictures:
            mime = pictures[0].mime
            return pictures[0].data, mime if mime.startswith("image/") else "image/jpeg"
    except Exception:
        pass
    return None


def _extract_metadata(filepath: Path):
    """Extract title, artist, duration from MP3 ID3 tags."""
    has_art = _embedded_art(filepath) is not None
    try:
        audio = MP3(str(filepath))
        tags = ID3(str(filepath))
        title = str(tags.get("TIT2", "")) or None
        artist = str(tags.get("TPE1", "")) or None
        duration = audio.info.length if audio.info else 0
        return {"title": title, "artist": artist, "duration": round(duration, 1), "has_art": has_art}
    except Exception:
        return {"title": None, "artist": None, "duration": 0, "has_art": has_art}


def _get_track_key(folder, filename):
    """Stable key for a track."""
    return f"{folder}/{filename}"

# ════════════════════════════════════════════════════════
# DOWNLOAD JOBS
# ════════════════════════════════════════════════════════
jobs = {}
jobs_lock = threading.Lock()
_sync_claims = {}  # folder -> lock file held while it refreshes, visible to every worker


def _claim_sync(folder):
    claim = sync_scheduler.claim_folder(BASE_DIR, folder)
    if claim:
        _sync_claims[folder] = claim
    return claim is not None


def _release_sync(folder):
    claim = _sync_claims.pop(folder, None)
    if claim:
        claim.close()


SCDL_BIN = soundcloud_match.SCDL_BIN


def run_scdl(job_id: str, url: str):
    job_dir = DOWNLOAD_DIR / job_id
    job_dir.mkdir(parents=True, exist_ok=True)
    with jobs_lock:
        jobs[job_id]["status"] = "downloading"
    try:
        resolved_url = resolve_soundcloud_url(url)
        cmd = [SCDL_BIN, "-l", resolved_url, "--path", str(job_dir), "--no-playlist-folder", *soundcloud_match.NAME_FORMAT]
        result = subprocess.run(cmd, capture_output=True, text=True, timeout=300)
        if result.returncode != 0:
            raise RuntimeError(result.stderr or "scdl error")
        files = list(job_dir.glob("*.mp3")) + list(job_dir.glob("*.m4a")) + list(job_dir.glob("*.flac"))
        if not files:
            raise RuntimeError("No files downloaded")
        with jobs_lock:
            jobs[job_id]["status"] = "done"
            jobs[job_id]["files"] = [f.name for f in files]
    except subprocess.TimeoutExpired:
        with jobs_lock:
            jobs[job_id]["status"] = "error"
            jobs[job_id]["error"] = "Timeout (5 min)"
    except Exception as e:
        with jobs_lock:
            jobs[job_id]["status"] = "error"
            jobs[job_id]["error"] = str(e)


# ── Downloads into a chosen library folder ──
# Job state is mirrored to disk so any gunicorn worker can answer /api/status.
JOBS_DIR = BASE_DIR / ".wave-jobs"


def _save_job(job_id, **fields):
    with jobs_lock:
        job = jobs.setdefault(job_id, {})
        job.update(fields)
        JOBS_DIR.mkdir(exist_ok=True)
        tmp = JOBS_DIR / f"{job_id}.tmp"
        tmp.write_text(json.dumps(job))
        tmp.replace(JOBS_DIR / f"{job_id}.json")


def _start_folder_download(url, folder, runner=None):
    """Validate `folder` (relative to the library, nesting allowed) and download `url` into it."""
    try:
        target = safe_library_path(folder, DOWNLOAD_DIR)
        if any(len(part.encode()) > 255 for part in target.parts) \
                or any(p.exists() and not p.is_dir() for p in (target, *target.parents)):
            raise ValueError
    except (ValueError, OSError):
        return jsonify({"error": "Carpeta de destino no válida"}), 400
    rel = unicodedata.normalize("NFC", target.relative_to(DOWNLOAD_DIR.resolve()).as_posix())
    job_id = str(uuid.uuid4())
    _save_job(job_id, status="queued", files=[], paths=[], error=None, folder=rel)
    threading.Thread(target=runner or run_scdl_into_folder, args=(job_id, url, rel), daemon=True).start()
    return jsonify({"job_id": job_id, "folder": rel})


def run_scdl_into_folder(job_id: str, url: str, folder: str):
    """Download to a hidden staging dir, then move each file into `folder` and index it for sync."""
    try:
        _save_job(job_id, status="downloading")
        staging_root = DOWNLOAD_DIR / library_files.UPLOAD_DIR
        staging_root.mkdir(exist_ok=True)
        with tempfile.TemporaryDirectory(dir=staging_root) as staging:
            cmd = [SCDL_BIN, "-l", resolve_soundcloud_url(url), "--path", staging,
                   "--no-playlist-folder", *soundcloud_match.NAME_FORMAT]
            result = subprocess.run(cmd, capture_output=True, text=True, timeout=600)
            if result.returncode != 0:
                lines = (result.stderr or "").strip().splitlines()
                raise RuntimeError(lines[-1][:300] if lines else "scdl error")
            files = sorted(f for f in Path(staging).rglob("*")
                           if f.is_file() and not f.is_symlink() and f.suffix.lower() in library_db.AUDIO_EXTS)
            if not files:
                raise RuntimeError("SoundCloud no devolvió ningún audio")
            paths, skipped = _import_downloads(files, folder)
        _save_job(job_id, status="done", paths=paths, files=[p.rsplit("/", 1)[1] for p in paths],
                  new_count=len(paths), skipped=skipped)
    except subprocess.TimeoutExpired:
        _save_job(job_id, status="error", error="La descarga tardó más de 10 minutos")
    except Exception as e:
        app.logger.exception("download into folder failed")
        _save_job(job_id, status="error", error=f"No se pudo descargar: {e}")


def _import_downloads(files, folder):
    """Move audio files into the library folder, skipping names already there. Returns (paths, skipped)."""
    dest_dir = safe_library_path(folder, DOWNLOAD_DIR)  # re-check: it may have changed while downloading
    dest_dir.mkdir(parents=True, exist_ok=True)
    present = {_normalize_track_name(f.name) for f in dest_dir.iterdir()
               if f.suffix.lower() in library_db.AUDIO_EXTS}
    paths, skipped = [], 0
    db = library_db.connect(app.config["WAVE_LIBRARY_DB"])
    try:
        for src in files:
            name = unicodedata.normalize("NFC", src.name).replace("\\", "-").lstrip(".")
            key = _normalize_track_name(name)
            if key and key in present:
                skipped += 1
                continue
            present.add(key)
            tid = library_db.hash_file(src)
            with library_db.Tx(db):
                rel = f"{folder}/{name}"
                if library_files._occupied(db, DOWNLOAD_DIR, rel):
                    rel = library_files.conflict_path(db, DOWNLOAD_DIR, rel, "descarga")
                os.replace(src, DOWNLOAD_DIR / rel)
                st = os.stat(DOWNLOAD_DIR / rel)
                library_files._register(db, tid, rel, st, "server", st.st_size, st.st_mtime_ns)
            paths.append(rel)
    finally:
        db.close()
    return paths, skipped


# ════════════════════════════════════════════════════════
# ROUTES — Static & Library
# ════════════════════════════════════════════════════════

@app.route("/")
def index():
    return send_from_directory("static", "index.html")


def _dir_entries(path: Path):
    entries = []
    for f in sorted(path.iterdir(), key=lambda x: x.name):
        encoded = quote(f.name, safe='') + ("/" if f.is_dir() else "")
        entries.append({"name": f.name, "isDir": f.is_dir(), "href": encoded})
    return entries


AUDIO_EXTS = {'.mp3', '.m4a', '.aac', '.flac', '.wav', '.ogg', '.opus', '.aiff', '.aif', '.webm'}


@app.route("/api/folders")
def list_folders():
    """Fast endpoint: list folders with track count only (no track details)."""
    folders = []
    for d in sorted(DOWNLOAD_DIR.rglob("*"), key=lambda x: str(x)):
        if d.is_symlink() or any(p.startswith(".") for p in d.relative_to(DOWNLOAD_DIR).parts):
            continue
        if not d.is_dir():
            continue
        count = sum(1 for f in d.iterdir() if f.suffix.lower() in AUDIO_EXTS)
        if count == 0:
            continue
        # Check if any track has artwork (sample first file)
        first_audio = next((f for f in d.iterdir() if f.suffix.lower() in AUDIO_EXTS), None)
        has_art = bool(first_audio and _embedded_art(first_audio))
        folders.append({
            "name": d.relative_to(DOWNLOAD_DIR).as_posix(),
            "href": quote(d.relative_to(DOWNLOAD_DIR).as_posix(), safe='/') + "/",
            "count": count,
            "coverUrl": "/api/artwork/" + quote(d.relative_to(DOWNLOAD_DIR).as_posix(), safe='/') + "/" + quote(first_audio.name, safe='') if has_art and first_audio else None
        })
    return jsonify(folders)


@app.route("/api/folder/<path:folder_name>/tracks")
def folder_tracks(folder_name):
    """Get tracks for a specific folder with metadata."""
    try:
        target = safe_library_path(folder_name, DOWNLOAD_DIR)
    except ValueError:
        return jsonify({"error": "Not found"}), 404
    if not target.is_dir():
        return jsonify({"error": "Not found"}), 404

    with _meta_lock:
        cache = _load_meta_cache()
    with _stats_lock:
        stats = _load_stats()

    tracks = []
    updated = False
    for f in sorted(target.iterdir(), key=lambda x: x.name):
        if not f.is_file() or f.is_symlink() or f.suffix.lower() not in AUDIO_EXTS:
            continue
        rel = f"{folder_name}/{f.name}"
        mtime = f"{f.stat().st_mtime}:art3"
        if rel in cache and cache[rel].get("_mtime") == mtime:
            meta = cache[rel]
        else:
            meta = _extract_metadata(f)
            meta["_mtime"] = mtime
            cache[rel] = meta
            updated = True
        name, artist = meta.get("title") or f.stem, meta.get("artist") or folder_name
        left, _, right = f.stem.partition(" - ")
        if not meta.get("artist") and not meta.get("title") and left.strip() and right.strip():
            artist, name = left.strip(), right.strip()
        track = {
            "name": name,
            "artist": artist,
            "duration": meta.get("duration", 0),
            "has_art": meta.get("has_art", False),
            "play_count": stats.get(rel, {}).get("count", 0),
            "relPath": rel,
            "filename": f.name,
            "href": quote(f.name, safe=''),
            "url": "/music/" + quote(folder_name, safe='') + "/" + quote(f.name, safe='')
        }
        if track["has_art"]:
            track["coverUrl"] = "/api/artwork/" + quote(rel, safe='/')
        tracks.append(track)

    if updated:
        with _meta_lock:
            _save_meta_cache(cache)

    return jsonify(tracks)


@app.route("/music/")
@app.route("/music/<path:filepath>")
def serve_music(filepath=""):
    """Directory listings only — audio files served by nginx."""
    if filepath:
        try:
            target = safe_library_path(filepath, DOWNLOAD_DIR)
        except ValueError:
            return "Forbidden", 403
        if target.is_file():
            # Fallback si nginx no lo sirvió (no debería pasar)
            return send_file(target, conditional=True)
        if target.is_dir():
            return jsonify(_dir_entries(target))
        return "Not found", 404
    else:
        return jsonify(_dir_entries(DOWNLOAD_DIR))


_zip_semaphore = threading.Semaphore(2)

@app.route("/api/folder/<path:folder_name>/zip")
def download_folder_zip(folder_name):
    """Stream zip usando el comando zip del sistema (rápido, sin compresión)."""
    from flask import stream_with_context
    try:
        folder_path = safe_library_path(folder_name, DOWNLOAD_DIR)
    except ValueError:
        return "Not found", 404
    if not folder_path.is_dir():
        return "Not found", 404
    safe = folder_path.name

    audio_exts = {".mp3", ".m4a", ".flac", ".wav", ".ogg", ".opus", ".aac", ".wma", ".webm"}
    files = sorted([f.name for f in folder_path.iterdir()
                    if f.is_file() and f.suffix.lower() in audio_exts])
    if not files:
        return "No audio files", 404

    zip_name = re.sub(r'["\\\r\n]', "_", safe) + ".zip"

    def generate():
        with _zip_semaphore:
            proc = subprocess.Popen(
                ["zip", "-0", "-j", "-", "--names-stdin"],
                cwd=str(folder_path),
                stdin=subprocess.PIPE,
                stdout=subprocess.PIPE,
                stderr=subprocess.DEVNULL,
            )
            proc.stdin.write("\n".join(files).encode())
            proc.stdin.close()
            try:
                while True:
                    chunk = proc.stdout.read(256 * 1024)
                    if not chunk:
                        break
                    yield chunk
            finally:
                proc.kill()
                proc.wait()

    return Response(
        stream_with_context(generate()),
        mimetype="application/zip",
        headers={
            "Content-Disposition": f'attachment; filename="{zip_name}"',
            "X-Accel-Buffering": "no",
        }
    )


@app.route("/api/library")
def library():
    audio_exts = {'.mp3', '.m4a', '.flac', '.wav', '.ogg', '.opus'}
    tracks = []
    for folder in sorted(DOWNLOAD_DIR.iterdir(), key=lambda d: d.stat().st_mtime, reverse=True):
        if not folder.is_dir():
            continue
        for f in sorted(folder.iterdir(), key=lambda x: x.name):
            if f.suffix.lower() in audio_exts:
                tracks.append({"folder": folder.name, "filename": f.name, "size": f.stat().st_size,
                               "url": f"/api/file/{folder.name}/{f.name}"})
    return jsonify({"tracks": tracks, "total": len(tracks)})


# ════════════════════════════════════════════════════════
# ROUTES — Downloads
# ════════════════════════════════════════════════════════

def _sanitize_folder_name(name: str) -> str:
    """Convierte un nombre de playlist en un nombre de carpeta válido."""
    name = re.sub(r'[<>:"/\\|?*]', '', name)
    name = re.sub(r'\s+', ' ', unicodedata.normalize("NFC", name)).strip().lstrip(". ")  # «. ..» must not become «..»
    return name[:80] or "sounddrop"

def _sc_playlist_info(url: str) -> dict:
    """Obtiene info básica de una playlist de SoundCloud vía scdl --dump-json."""
    try:
        result = subprocess.run(
            [SCDL_BIN, "-l", url, "--dump-json"],
            capture_output=True, text=True, timeout=30
        )
        lines = [l for l in result.stdout.strip().split('\n') if l.strip().startswith('{')]
        tracks = []
        for line in lines:
            try:
                d = json.loads(line)
                tracks.append({
                    "id": str(d.get("id", "")),
                    "title": d.get("title", ""),
                    "permalink_url": d.get("permalink_url", ""),
                })
            except Exception:
                pass
        return {"tracks": tracks, "count": len(tracks)}
    except Exception as e:
        return {"tracks": [], "count": 0, "error": str(e)}

def _normalize_track_name(filename: str) -> str:
    """Normaliza el nombre del archivo para comparación (sin extensión, minúsculas, sin números de prefijo)."""
    name = Path(filename).stem.lower()
    name = re.sub(r'^\d+[\.\-_\s]+', '', name)  # eliminar prefijos numéricos (01. , 002-)
    name = re.sub(r'[^\w\s]', '', name)
    return re.sub(r'\s+', ' ', name).strip()


_is_soundcloud_url = is_soundcloud_url
from spotify_account import register_spotify
register_spotify(app, BASE_DIR, DOWNLOAD_DIR, _normalize_track_name)


def _existing_playlist_folder(folder_name: str):
    """Resolve an existing direct child of downloads without allowing traversal."""
    if not folder_name or "/" in folder_name:
        return None
    try:
        candidate = safe_library_path(folder_name, DOWNLOAD_DIR)
    except ValueError:
        return None
    return candidate if candidate.is_dir() else None

def run_scdl_playlist(job_id: str, url: str, folder_name: str):
    """Descarga playlist de SoundCloud en carpeta nombrada, evitando duplicados."""
    folder_path = DOWNLOAD_DIR / folder_name
    audio_exts = {'.mp3', '.m4a', '.flac', '.wav', '.ogg', '.opus'}

    try:
        folder_path.mkdir(parents=True, exist_ok=True)

        # Snapshot de archivos existentes ANTES de descargar
        existing_files = set(f.name for f in folder_path.iterdir() if f.suffix.lower() in audio_exts)
        existing_normalized = set(_normalize_track_name(f) for f in existing_files)

        _save_job(job_id, status="downloading", folder=folder_name, existing=len(existing_files))

        resolved_url = resolve_soundcloud_url(url)

        # scdl --no-playlist-folder descarga en la carpeta dada
        # Si el archivo ya existe, scdl normalmente lo salta — pero añadimos --flac como fallback
        cmd = [
            SCDL_BIN, "-l", resolved_url,
            "--path", str(folder_path),
            "--no-playlist-folder",
            *soundcloud_match.NAME_FORMAT,
        ]
        result = subprocess.run(cmd, capture_output=True, text=True, timeout=600)
        if result.returncode != 0:
            raise RuntimeError((result.stderr or "scdl error").strip())

        # Detectar archivos nuevos comparando con el snapshot inicial
        files_after = set(f.name for f in folder_path.iterdir() if f.suffix.lower() in audio_exts)
        new_files = files_after - existing_files

        # Filtrar duplicados que scdl haya descargado igualmente (por nombre normalizado)
        truly_new = []
        duplicates_removed = []
        for fname in new_files:
            normalized = _normalize_track_name(fname)
            if normalized in existing_normalized:
                # Duplicado: se aparta en vez de borrarlo, porque puede ser un
                # archivo subido por otro dispositivo mientras scdl descargaba.
                aside = DOWNLOAD_DIR / ".wave-duplicates" / job_id
                aside.mkdir(parents=True, exist_ok=True)
                if (folder_path / fname).is_file():
                    (folder_path / fname).replace(aside / fname)
                duplicates_removed.append(fname)
            else:
                truly_new.append(fname)
                existing_normalized.add(normalized)

        # scdl gives no list beforehand, so the app sees the songs only now.
        songs = [{"title": Path(f).stem, "state": "done", "source": "soundcloud"} for f in sorted(truly_new)]
        songs += [{"title": Path(f).stem, "state": "repeated"} for f in sorted(duplicates_removed)]
        _save_job(job_id, status="done", files=truly_new, new_count=len(truly_new), skipped=len(existing_files),
                  duplicates_removed=len(duplicates_removed), songs=songs,
                  total_in_folder=len(files_after) - len(duplicates_removed))
        removals = {}
        try:
            with _sources_lock:
                source = _load_sources().get(folder_name, {})
            files = [f.name for f in folder_path.iterdir() if f.suffix.lower() in audio_exts]
            removals = sync_scheduler.track_source_removals(source, resolved_url, files, _normalize_track_name)
        except Exception:
            app.logger.exception("could not compare playlist with its source")
        _finish_sync(folder_name, truly_new, unmatched=[], partial=False, **removals)

    except subprocess.TimeoutExpired:
        _save_job(job_id, status="error", error="Timeout (10 min)")
        _finish_sync(folder_name, error="Timeout (10 min)")
    except Exception as e:
        _save_job(job_id, status="error", error=str(e))
        _finish_sync(folder_name, error=str(e))
    finally:
        _release_sync(folder_name)


def _spotify_link(url):
    """The parsed link if `url` is a Spotify playlist, else None."""
    link = link_downloads.parse_link(url)
    return link if link and (link["service"], link["type"]) == ("spotify", "playlist") else None


def run_spotify_playlist(job_id, link, folder_name):
    """Refresh a linked Spotify playlist: only what was never downloaded into its folder."""
    done = {}
    try:
        with _sources_lock:
            done = dict(_load_sources().get(folder_name, {}).get("done", {}))
        result = spotify_beatport.run(job_id, link, folder_name, base_dir=BASE_DIR, library=DOWNLOAD_DIR,
                                      save_job=_save_job, import_files=_import_downloads, done=done)
        new_files = [p.rsplit("/", 1)[1] for p in result.pop("paths")]
        _finish_sync(folder_name, new_files, **result)
    except Exception as e:
        if isinstance(e, link_downloads.LinkError):
            error = str(e)
        else:
            app.logger.exception("spotify refresh failed")
            error = "No se pudo actualizar. El detalle está en el registro del servidor."
        _save_job(job_id, status="error", error=error)
        # What did come down is remembered, so the retry does not download it again.
        _finish_sync(folder_name, jobs.get(job_id, {}).get("files", []), error=error, done=done)
    finally:
        _release_sync(folder_name)


def run_sync(job_id, url, folder_name):
    """Refresh a linked playlist with the downloader of its service."""
    link = _spotify_link(url)
    if link:
        run_spotify_playlist(job_id, link, folder_name)
    else:
        run_scdl_playlist(job_id, url, folder_name)


def _finish_sync(folder, new_files=(), error=None, **updates):
    """Record the outcome of a refresh in the source and in sync_history.json.

    The URL is left alone: it may have been unlinked or changed while downloading.
    """
    error = error[-300:] if error else None
    with _sources_lock:
        sources = _load_sources()
        source = sources.setdefault(folder, {})
        now = time.time()
        source.update(updates, last_sync=now, last_new=len(new_files), last_error=error,
                      last_status="error" if error else "done",
                      failures=source.get("failures", 0) + 1 if error else 0)
        source.setdefault("added", now)
        _save_sources(sources)
        sync_scheduler.add_history(HISTORY_FILE, {
            "folder": folder, "ts": now, "status": source["last_status"], "error": error,
            "new_count": len(new_files), "files": sorted(new_files),
        })


def refresh_source(folder, url):
    """Scheduled refresh, run in the scheduler's thread. Skips a playlist already refreshing."""
    if not _claim_sync(folder):
        return
    job_id = str(uuid.uuid4())
    _save_job(job_id, status="queued", files=[], error=None, folder=folder)
    run_sync(job_id, url, folder)

@app.route("/api/playlist/download", methods=["POST"])
def start_playlist_download():
    """Descarga una playlist de SoundCloud en una carpeta con deduplicación."""
    data = request.get_json() or {}
    url = data.get("url", "").strip()
    folder_name = _sanitize_folder_name(data.get("folder_name", "").strip())
    if not url or not _is_soundcloud_url(url):
        return jsonify({"error": "URL de SoundCloud requerida"}), 400
    if data.get("folder") not in (None, ""):
        return _start_folder_download(url, data["folder"])
    if not folder_name:
        return jsonify({"error": "Nombre de carpeta requerido"}), 400

    folder_name = _free_playlist_folder(folder_name, url, data.get("follow") is True)
    if not _claim_sync(folder_name):
        return jsonify({"error": "already_syncing"}), 409
    job_id = _start_sync(folder_name, url, save=True)
    return jsonify({"job_id": job_id, "folder": folder_name})


def _same_playlist(a, b):
    return urlparse(a).path.rstrip("/").lower() == urlparse(b).path.rstrip("/").lower()


def _soundcloud_set(url):
    """The resolved url if `url` is a SoundCloud set, else None."""
    try:
        resolved = resolve_soundcloud_url(url)
    except (ValueError, requests.RequestException):
        return None
    return resolved if re.fullmatch(r"/[^/]+/sets/[^/]+(/[^/]+)?/?", urlparse(resolved).path) else None


def _sc_set_name(url):
    try:
        result = sync_scheduler._ytdlp("--flat-playlist", "--playlist-items", "1", "--print", "playlist_title", url,
                                       timeout=20)  # the iPhone waits 25 s for an answer
        lines = result.stdout.strip().splitlines() if result.returncode == 0 else []
    except (OSError, subprocess.TimeoutExpired):
        lines = []
    if not lines or lines[0] == "NA":
        raise link_downloads.LinkError("No se pudo leer la playlist de SoundCloud. Comprueba que sea pública.")
    return lines[0]


def _follow_playlist(url, read_name):
    """Link a playlist to a folder with its name and download it. Pasted again, its folder is refreshed."""
    with _sources_lock:
        sources = _load_sources()
    folder = next((f for f, s in sources.items() if s.get("url") and _same_playlist(s["url"], url)), None)
    if not folder:
        try:
            name = _sanitize_folder_name(read_name())
        except link_downloads.LinkError as error:
            return jsonify(error=str(error)), 502
        if name.lower() in ("sesion", "descargas"):  # folders Wave already uses for something else
            name += " (playlist)"
        folder = _free_playlist_folder(name, url, follow=True)
    if not _claim_sync(folder):
        return jsonify(error="Esta playlist ya se está descargando."), 409
    try:
        with _sources_lock:
            sources = _load_sources()
            # A new link, or its folder was deleted: what an old record remembers would leave it empty.
            if folder in sources and not (sources[folder].get("url") and (DOWNLOAD_DIR / folder).is_dir()):
                del sources[folder]
                _save_sources(sources)
        (DOWNLOAD_DIR / folder).mkdir(exist_ok=True)
    except OSError:
        _release_sync(folder)
        raise
    return jsonify({"job_id": _start_sync(folder, url, save=True), "folder": folder})


def _free_playlist_folder(name, url, follow):
    """`name`, or `name (2)`, ... so a set never takes over a folder linked to another one.

    When following, an unlinked folder that already has songs is not reused either.
    """
    with _sources_lock:
        sources = _load_sources()
    candidate, n = name, 1
    while True:
        saved = sources.get(candidate, {}).get("url")
        path = DOWNLOAD_DIR / candidate
        if saved:
            if _same_playlist(saved, url):
                return candidate
        elif not (follow and path.is_dir() and any(f.suffix.lower() in AUDIO_EXTS for f in path.iterdir())):
            return candidate
        n += 1
        candidate = f"{name[:74]} ({n})"


def _start_sync(folder, url, save):
    """Start the refresh thread for an already claimed folder, releasing the claim if it cannot start."""
    try:
        if save:
            _set_source(folder, url)
        job_id = str(uuid.uuid4())
        _save_job(job_id, status="queued", files=[], error=None, folder=folder)
        threading.Thread(target=run_sync, args=(job_id, url, folder), daemon=True).start()
    except Exception:
        _release_sync(folder)
        raise
    return job_id


def _source_state(source):
    return {
        "url": source.get("url"), "last_sync": source.get("last_sync"),
        "last_new": source.get("last_new"), "last_status": source.get("last_status"),
        "last_error": source.get("last_error"), "failures": source.get("failures", 0),
        "interval_minutes": source.get("interval_minutes", sync_scheduler.DEFAULT_INTERVAL),
        "paused": source.get("paused", False), "next_sync": sync_scheduler.next_sync(source),
        "removed": source.get("removed", []),  # shown as «Ya no está en la fuente»
        "unmatched": source.get("unmatched", []),  # Spotify songs found nowhere
        "partial": source.get("partial", False),  # Spotify only showed the first songs
    }


@app.route("/api/sources/changes", methods=["GET"])
def source_changes():
    """Refreshes that added songs after `since`, plus playlists whose last 3 refreshes failed."""
    try:
        since = float(request.args.get("since", 0))
    except ValueError:
        return jsonify({"error": "bad_request"}), 400
    with _sources_lock:
        now = time.time()
        history = sync_scheduler.load_history(HISTORY_FILE)
        sources = _load_sources()
    return jsonify({
        "now": now,
        "changes": [{k: e[k] for k in ("folder", "ts", "new_count", "files")}
                    for e in history if e["ts"] > since and e["new_count"]],
        "failing": [{"folder": f, "error": s.get("last_error"), "failures": s["failures"]}
                    for f, s in sources.items() if s.get("url") and s.get("failures", 0) >= 3],
    })


@app.route("/api/sources/<path:folder_name>", methods=["PATCH"])
def configure_source(folder_name):
    if _existing_playlist_folder(folder_name) is None:
        return jsonify({"error": "folder_not_found"}), 404
    data = request.get_json(silent=True)
    if not isinstance(data, dict) or not data or set(data) - {"interval_minutes", "paused"}:
        return jsonify({"error": "bad_request"}), 400
    interval = data.get("interval_minutes", sync_scheduler.DEFAULT_INTERVAL)
    # type() rather than isinstance(): True is an int too.
    if type(interval) is not int or not sync_scheduler.MIN_INTERVAL <= interval <= 60 * 24 * 365:
        return jsonify({"error": "invalid_interval"}), 400
    if not isinstance(data.get("paused", False), bool):
        return jsonify({"error": "bad_request"}), 400
    with _sources_lock:
        sources = _load_sources()
        source = sources.get(folder_name, {})
        if not source.get("url"):
            return jsonify({"error": "source_not_found"}), 404
        source.update(data)
        _save_sources(sources)
    return jsonify({"folder": folder_name, **_source_state(source)})


@app.route("/api/sources", methods=["GET"])
def list_sources():
    with _sources_lock:
        sources = _load_sources()
    folders = []
    for folder in sorted(DOWNLOAD_DIR.iterdir(), key=lambda p: p.name.lower()):
        if not folder.is_dir():
            continue
        audio = sorted(f for f in folder.iterdir() if f.is_file() and f.suffix.lower() in AUDIO_EXTS)
        source = sources.get(folder.name, {})
        if not audio and not source.get("url"):
            continue
        cover_url = None
        for track in audio:
            if _embedded_art(track):
                cover_url = "/api/artwork/" + quote(f"{folder.name}/{track.name}", safe='/')
                break
        folders.append({
            "folder": folder.name, "count": len(audio), "coverUrl": cover_url,
            **_source_state(source),
        })
    return jsonify(folders)


@app.route("/api/sources", methods=["POST"])
def save_source():
    data = request.get_json() or {}
    folder_name = str(data.get("folder_name", "")).strip()
    url = str(data.get("url", "")).strip()
    if _existing_playlist_folder(folder_name) is None:
        return jsonify({"error": "folder_not_found"}), 404
    link = _spotify_link(url)
    if link:  # Spotify spends the owner's accounts
        if not g.get("wave_device"):
            return jsonify(error="unauthorized"), 401
        url = link["url"]
    elif not _is_soundcloud_url(url):
        return jsonify({"error": "invalid_soundcloud_url"}), 400
    return jsonify({"folder": folder_name, **_set_source(folder_name, url)})


@app.route("/api/sources/<path:folder_name>", methods=["DELETE"])
def delete_source(folder_name):
    if _existing_playlist_folder(folder_name) is None:
        return jsonify({"error": "folder_not_found"}), 404
    with _sources_lock:
        sources = _load_sources()
        source = sources.get(folder_name)
        if source:
            source.pop("url", None)
            sources[folder_name] = source
            _save_sources(sources)
    return jsonify({"ok": True})


@app.route("/api/playlist/sync", methods=["POST"])
def sync_playlist():
    data = request.get_json() or {}
    folder_name = str(data.get("folder_name", "")).strip()
    if _existing_playlist_folder(folder_name) is None:
        return jsonify({"error": "folder_not_found"}), 404
    with _sources_lock:
        saved_url = _load_sources().get(folder_name, {}).get("url")
    url = str(data.get("url") or saved_url or "").strip()
    if not url:
        return jsonify({"error": "url_required"}), 409
    link = _spotify_link(url)
    if link:
        if not g.get("wave_device"):
            return jsonify(error="unauthorized"), 401
        url = link["url"]
    elif not _is_soundcloud_url(url):
        return jsonify({"error": "invalid_soundcloud_url"}), 400
    if not _claim_sync(folder_name):
        return jsonify({"error": "already_syncing"}), 409
    return jsonify({"job_id": _start_sync(folder_name, url, save=bool(data.get("url")))})

@app.route("/api/playlist/info", methods=["POST"])
def playlist_info():
    """Devuelve info de una playlist + cuántas canciones ya están descargadas."""
    data = request.get_json() or {}
    url = data.get("url", "").strip()
    folder_name = _sanitize_folder_name(data.get("folder_name", "").strip())
    if not url:
        return jsonify({"error": "URL requerida"}), 400

    # Canciones ya en la carpeta
    existing = 0
    if folder_name:
        folder_path = DOWNLOAD_DIR / folder_name
        audio_exts = {'.mp3', '.m4a', '.flac', '.wav', '.ogg', '.opus'}
        if folder_path.is_dir():
            existing = sum(1 for f in folder_path.iterdir() if f.suffix.lower() in audio_exts)

    return jsonify({"existing": existing, "folder": folder_name})

@app.route("/api/download", methods=["POST"])
def start_download():
    data = request.get_json()
    url = (data or {}).get("url", "").strip()
    folder = (data or {}).get("folder")
    # No folder chosen: a playlist gets its own and is followed. Not from the web page (the only client
    # that sends `platform`): it offers the files of the job, so they have to stay in the job's folder.
    follow = folder in (None, "", "Descargas") and "platform" not in (data or {})
    if url and link_downloads.parse_link(url):  # Beatport and Spotify spend the owner's accounts
        if not g.get("wave_device"):
            return jsonify(error="unauthorized"), 401
        link = _spotify_link(url)
        if link and follow:
            return _follow_playlist(link["url"], lambda: spotify_beatport.playlist_name(link, BASE_DIR))
        runner = functools.partial(link_downloads.run_job, base_dir=BASE_DIR, library=DOWNLOAD_DIR,
                                   save_job=_save_job, import_files=_import_downloads)
        return _start_folder_download(url, "Descargas" if folder in (None, "") else folder, runner)
    if not url or not _is_soundcloud_url(url):
        return jsonify({"error": "URL de SoundCloud requerida"}), 400
    set_url = follow and _soundcloud_set(url)
    if set_url:
        return _follow_playlist(set_url, lambda: _sc_set_name(set_url))
    if folder not in (None, ""):
        return _start_folder_download(url, folder)
    job_id = str(uuid.uuid4())
    with jobs_lock:
        jobs[job_id] = {"status": "queued", "files": [], "error": None}
    threading.Thread(target=run_scdl, args=(job_id, url), daemon=True).start()
    return jsonify({"job_id": job_id})


@app.route("/api/status/<job_id>")
def job_status(job_id):
    with jobs_lock:
        job = jobs.get(job_id)
    if not job:
        try:  # started by another worker
            job = json.loads((JOBS_DIR / f"{uuid.UUID(job_id)}.json").read_text())
        except (ValueError, OSError):
            pass
    if not job:
        return jsonify({"error": "Not found"}), 404
    return jsonify(job)


@app.route("/api/file/<job_id>/<filename>")
def serve_file(job_id, filename):
    try:
        file_path = safe_library_path(f"{job_id}/{filename}", DOWNLOAD_DIR)
    except ValueError:
        return jsonify({"error": "Not found"}), 404
    if not file_path.is_file():
        return jsonify({"error": "Not found"}), 404
    return send_file(file_path, as_attachment=True)


# ════════════════════════════════════════════════════════
# ARTWORK & METADATA
# ════════════════════════════════════════════════════════

@app.route("/api/artwork/<path:filepath>")
def get_artwork(filepath):
    """Extract and serve embedded artwork."""
    try:
        target = safe_library_path(filepath, DOWNLOAD_DIR)
    except ValueError:
        return "Not found", 404
    if not target.is_file():
        return "Not found", 404
    art = _embedded_art(target)
    if art:
        return Response(art[0], mimetype=art[1],
                        headers={"Cache-Control": "public, max-age=604800"})
    return "No artwork", 404


@app.route("/api/metadata/<path:filepath>")
def get_metadata(filepath):
    """Get metadata for a single track."""
    try:
        target = safe_library_path(filepath, DOWNLOAD_DIR)
    except ValueError:
        return jsonify({"error": "Not found"}), 404
    if not target.is_file():
        return jsonify({"error": "Not found"}), 404
    safe_parts = Path(filepath).parts
    meta = _extract_metadata(target)
    key = _get_track_key(*safe_parts[:2]) if len(safe_parts) >= 2 else filepath
    with _stats_lock:
        stats = _load_stats()
        meta["play_count"] = stats.get(key, {}).get("count", 0)
    return jsonify(meta)


@app.route("/api/metadata/batch", methods=["POST"])
def get_metadata_batch():
    """Get metadata for multiple tracks at once. Body: { paths: ["folder/file.mp3", ...] }"""
    data = request.get_json() or {}
    paths = data.get("paths", [])
    if not paths:
        return jsonify({})

    with _meta_lock:
        cache = _load_meta_cache()

    with _stats_lock:
        stats = _load_stats()

    result = {}
    updated = False
    for p in paths[:500]:  # limit
        try:
            target = safe_library_path(p, DOWNLOAD_DIR)
        except ValueError:
            continue
        if not target.is_file():
            continue
        safe_parts = Path(p).parts
        mtime = f"{target.stat().st_mtime}:art3"
        cache_key = p
        if cache_key in cache and cache[cache_key].get("_mtime") == mtime:
            meta = cache[cache_key]
        else:
            meta = _extract_metadata(target)
            meta["_mtime"] = mtime
            cache[cache_key] = meta
            updated = True
        key = _get_track_key(*safe_parts[:2]) if len(safe_parts) >= 2 else p
        entry = {k: v for k, v in meta.items() if k != "_mtime"}
        entry["play_count"] = stats.get(key, {}).get("count", 0)
        result[p] = entry

    if updated:
        with _meta_lock:
            _save_meta_cache(cache)

    return jsonify(result)


@app.route("/api/play", methods=["POST"])
def record_play():
    """Record a play event. Body: { track: "folder/file.mp3" }"""
    data = request.get_json() or {}
    track = data.get("track", "").strip()
    if not track:
        return jsonify({"error": "No track"}), 400
    with _stats_lock:
        stats = _load_stats()
        if track not in stats:
            stats[track] = {"count": 0, "first": time.time(), "last": 0}
        stats[track]["count"] += 1
        stats[track]["last"] = time.time()
        _save_stats(stats)
    return jsonify({"ok": True, "count": stats[track]["count"]})


@app.route("/api/stats")
def get_stats():
    """Get all play stats."""
    with _stats_lock:
        stats = _load_stats()
    return jsonify(stats)


# ════════════════════════════════════════════════════════
# LIKES
# ════════════════════════════════════════════════════════

@app.route("/api/likes", methods=["GET"])
def get_likes():
    """Return liked tracks as {relPath: true}. Legacy play_stats.json overlaid with the library index."""
    with _stats_lock:
        stats = _load_stats()
    liked = {k: True for k in stats if isinstance(stats.get(resolve_cloud_track(k)), dict) and stats[resolve_cloud_track(k)].get("liked")}
    compat = app.extensions.get("wave_compat")
    if compat:
        yes, no = compat.like_overlay()
        liked = {k: True for k in liked if k not in no}
        liked.update({k: True for k in yes})
    return jsonify(liked)


@app.route("/api/like", methods=["POST"])
def toggle_like():
    """Toggle like for a track. Body: {track: "folder/file.mp3"}; mirrored into the library index."""
    data = request.get_json(force=True) or {}
    track = data.get("track", "").strip()
    if not track:
        return jsonify({"error": "missing track"}), 400
    desired = data.get("liked")
    if "liked" in data and not isinstance(desired, bool):
        return jsonify({"error": "liked must be a boolean"}), 400
    compat = app.extensions.get("wave_compat")
    with _stats_lock:
        track = resolve_cloud_track(track)
        stats = _load_stats()
        entry = stats.get(track)
        if not isinstance(entry, dict):
            entry = {"count": entry if isinstance(entry, int) else 0}
        current = entry.get("liked", False)
        if compat and not isinstance(desired, bool):
            current = compat.effective_like(track, current)
        liked = desired if isinstance(desired, bool) else not current
        entry["liked"] = liked
        stats[track] = entry
        _save_stats(stats)
        if compat:
            compat.set_like(track, liked)
    return jsonify({"ok": True, "liked": liked, "total": sum(1 for v in stats.values() if isinstance(v, dict) and v.get("liked"))})


# ════════════════════════════════════════════════════════
# ════════════════════════════════════════════════════════
# PLAYLISTS — per-user, stored as JSON in playlists/<user>/
# ════════════════════════════════════════════════════════
PLAYLISTS_DIR = BASE_DIR / "playlists"
PLAYLISTS_DIR.mkdir(exist_ok=True)


def _safe_name(s):
    """Sanitize to filesystem-safe name."""
    s = re.sub(r'[^\w\s\-]', '', s.strip())
    return s[:64] or "unnamed"


def _user_dir(user):
    d = PLAYLISTS_DIR / _safe_name(user)
    d.mkdir(exist_ok=True)
    return d


def _pl_compat():
    return app.extensions.get("wave_compat")


def _pl_read(user, pid):
    """Legacy JSON overlaid with the library index (index-only playlists included); None if absent/deleted."""
    f = _user_dir(user) / (_safe_name(pid) + ".json")
    if f.exists():
        data = json.loads(f.read_text())
    elif f.stem in _pl_owned_ids():
        return None  # someone else's
    else:
        data = None
    compat = _pl_compat()
    if compat:
        data = compat.pl_overlay((data or {}).get("index_id") or f.stem, data)
    return data


def _pl_index_id(f):
    """Id in the shared library index: the file name, unless another user had that name first."""
    try:
        return json.loads(f.read_text()).get("index_id") or f.stem
    except (OSError, ValueError, AttributeError):
        return f.stem


def _pl_owned_ids():
    """Index ids that belong to some user. The rest (made by sync clients) are visible to everyone."""
    return {_pl_index_id(f) for f in PLAYLISTS_DIR.glob("*/*.json")}


def _pl_split_homonyms():
    """Give each playlist saved under a name another user also has its own index entry.

    The first user (same order as migrate_library) keeps the plain id. Idempotent.
    """
    with _stats_lock:
        by_name = {}
        for f in sorted(PLAYLISTS_DIR.glob("*/*.json")):
            by_name.setdefault(f.stem, []).append(f)
        compat = _pl_compat()
        for stem, (first, *others) in by_name.items():
            for f in others:
                try:
                    data = json.loads(f.read_text())
                    if data.get("index_id"):
                        continue
                    data["index_id"] = f"{stem}-{f.parent.name}"
                    known = {i for i, _ in compat.pl_index_ids()} if compat else set()
                    if compat and data["index_id"] not in known:
                        # Never migrated: both shared one entry, so rebuild each from its own file.
                        for pid, d in ((data["index_id"], data), (stem, json.loads(first.read_text()))):
                            compat.pl_mirror_set(pid, d.get("name", stem), d.get("tracks", []))
                    _pl_write(f.parent.name, stem, data)
                except (OSError, ValueError, AttributeError):
                    app.logger.exception("could not separate playlist %s", f)


def _pl_write(user, pid, data):
    f = _user_dir(user) / (_safe_name(pid) + ".json")
    tmp = f.with_name(f.name + "." + uuid.uuid4().hex + ".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, indent=1))
    os.replace(tmp, f)


@app.route("/api/playlists/<user>")
def list_playlists(user):
    """List all playlists for a user."""
    d = _user_dir(user)
    ids = {f.stem for f in d.glob("*.json")}
    compat = _pl_compat()
    if compat:
        owned = _pl_owned_ids()
        ids |= {i for i, dead in compat.pl_index_ids() if not dead and _safe_name(i) == i and i not in owned}
    playlists = []
    for pid in sorted(ids):
        try:
            data = _pl_read(user, pid)
        except Exception:
            continue
        if data is None:
            continue
        playlists.append({
            "id": pid,
            "name": data.get("name", pid),
            "count": len(data.get("tracks", [])),
            "created": data.get("created"),
            "updated": data.get("updated")
        })
    return jsonify(playlists)


@app.route("/api/playlists/<user>/<playlist_id>")
def get_playlist(user, playlist_id):
    """Get a specific playlist with track references."""
    data = _pl_read(user, playlist_id)
    if data is None:
        return jsonify({"error": "Not found"}), 404
    return jsonify(data)


@app.route("/api/playlists/<user>", methods=["POST"])
def create_playlist(user):
    """Create a new playlist. Body: { name, tracks?: [...] }"""
    body = request.get_json() or {}
    name = (body.get("name") or "").strip()
    if not name:
        return jsonify({"error": "Name required"}), 400
    pid = _safe_name(name).lower().replace(" ", "-")
    now = time.time()
    data = {
        "name": name,
        "tracks": body.get("tracks", []),
        "created": now,
        "updated": now
    }
    with _stats_lock:
        mine = _user_dir(user) / (_safe_name(pid) + ".json")
        if mine.exists():
            index_id = _pl_index_id(mine)
        else:
            owned = _pl_owned_ids()
            base, n = pid, 1
            while _safe_name(pid) in owned:
                n += 1
                suffix = f"-{_safe_name(user)[:30]}" + (f"-{n}" if n > 2 else "")
                pid = _safe_name(base)[:64 - len(suffix)] + suffix
            index_id = _safe_name(pid)
        if index_id != _safe_name(pid):
            data["index_id"] = index_id
        _pl_write(user, pid, data)
        if _pl_compat():
            _pl_compat().pl_mirror_set(index_id, name, data["tracks"])
    return jsonify({"ok": True, "id": pid, "name": name})


@app.route("/api/playlists/<user>/<playlist_id>", methods=["PUT"])
def update_playlist(user, playlist_id):
    """Update playlist. Body: { name?, tracks? }"""
    with _stats_lock:
        data = _pl_read(user, playlist_id)
        if data is None:
            return jsonify({"error": "Not found"}), 404
        body = request.get_json() or {}
        if "name" in body:
            data["name"] = body["name"]
        if "tracks" in body:
            data["tracks"] = body["tracks"]
        data["updated"] = time.time()
        _pl_write(user, playlist_id, data)
        if _pl_compat():
            _pl_compat().pl_mirror_set(data.get("index_id") or _safe_name(playlist_id), data["name"], data["tracks"])
    return jsonify({"ok": True})


@app.route("/api/playlists/<user>/<playlist_id>/add", methods=["POST"])
def add_to_playlist(user, playlist_id):
    """Add tracks to playlist. Body: { tracks: ["folder/file.mp3", ...] }"""
    with _stats_lock:
        data = _pl_read(user, playlist_id)
        if data is None:
            return jsonify({"error": "Not found"}), 404
        body = request.get_json() or {}
        new_tracks = body.get("tracks", [])
        existing = set(data["tracks"])
        for t in new_tracks:
            if t not in existing:
                data["tracks"].append(t)
                existing.add(t)
        data["updated"] = time.time()
        _pl_write(user, playlist_id, data)
        if _pl_compat():
            _pl_compat().pl_mirror_add(data.get("index_id") or _safe_name(playlist_id), data["name"], new_tracks)
    return jsonify({"ok": True, "count": len(data["tracks"])})


@app.route("/api/playlists/<user>/<playlist_id>/remove", methods=["POST"])
def remove_from_playlist(user, playlist_id):
    """Remove tracks from playlist. Body: { tracks: ["folder/file.mp3", ...] }"""
    with _stats_lock:
        data = _pl_read(user, playlist_id)
        if data is None:
            return jsonify({"error": "Not found"}), 404
        body = request.get_json() or {}
        to_remove = set(body.get("tracks", []))
        data["tracks"] = [t for t in data["tracks"] if t not in to_remove]
        data["updated"] = time.time()
        _pl_write(user, playlist_id, data)
        if _pl_compat():
            _pl_compat().pl_mirror_remove(data.get("index_id") or _safe_name(playlist_id), list(to_remove))
    return jsonify({"ok": True, "count": len(data["tracks"])})


@app.route("/api/playlists/<user>/<playlist_id>", methods=["DELETE"])
def delete_playlist(user, playlist_id):
    """Delete a playlist."""
    f = _user_dir(user) / (_safe_name(playlist_id) + ".json")
    with _stats_lock:
        index_id = f.stem
        if f.exists():
            index_id = _pl_index_id(f)
            f.unlink()
        elif f.stem in _pl_owned_ids():
            return jsonify({"error": "Not found"}), 404
        if _pl_compat():
            _pl_compat().pl_mirror_delete(index_id)
    return jsonify({"ok": True})


_pl_split_homonyms()


# ════════════════════════════════════════════════════════
# PARTY MODE — Pure polling, ZERO long-lived connections
# ════════════════════════════════════════════════════════
party_rooms = {}   # { code: { host_id, state, members: {cid: last_seen_ts}, last_sync } }
party_lock = threading.Lock()


def _party_cleanup():
    """Remove inactive rooms (no sync in 5 min) and stale members (no poll in 30s)."""
    while True:
        time.sleep(30)
        now = time.time()
        with party_lock:
            # Clean stale members
            for code, room in list(party_rooms.items()):
                stale = [cid for cid, ts in room["members"].items() if now - ts > 30]
                for cid in stale:
                    del room["members"][cid]
            # Clean dead rooms
            dead = [c for c, r in party_rooms.items() if now - r.get("last_sync", 0) > 300]
            for c in dead:
                del party_rooms[c]

threading.Thread(target=_party_cleanup, daemon=True).start()


# ════════════════════════════════════════════════════════
# REMOTE CONTROL — for Siri Shortcuts / Apple Watch
# ════════════════════════════════════════════════════════
REMOTE_TOKEN_FILE = BASE_DIR / "remote_token.txt"


def _get_remote_token():
    env_token = os.environ.get("REMOTE_TOKEN", "").strip()
    if env_token:
        return env_token
    if REMOTE_TOKEN_FILE.exists():
        os.chmod(REMOTE_TOKEN_FILE, 0o600)
        return REMOTE_TOKEN_FILE.read_text().strip()
    token = uuid.uuid4().hex
    fd = os.open(REMOTE_TOKEN_FILE, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w") as f:
        f.write(token)
    return token


REMOTE_TOKEN = _get_remote_token()
remote_lock = threading.Lock()
remote_state = {"seq": 0, "url": None, "name": None, "folder": None, "filename": None, "sent_at": 0}


def _remote_authorized(data):
    # Header only: tokens in the body or query string end up in logs.
    token = request.headers.get("X-Remote-Token", "")
    return hmac.compare_digest(token.encode(), REMOTE_TOKEN.encode())


@app.route("/api/remote/play", methods=["POST"])
def remote_play():
    """Called by a Siri Shortcut to make the active player load & play a track."""
    data = request.get_json() or {}
    if not _remote_authorized(data):
        return jsonify({"error": "unauthorized"}), 401
    rel_path = data.get("relPath")
    if rel_path:
        folder, _, filename = rel_path.partition("/")
    else:
        folder, filename = data.get("folder"), data.get("filename")
    if not folder or not filename:
        return jsonify({"error": "relPath, or folder and filename, required"}), 400
    try:
        track_path = safe_library_path(f"{folder}/{filename}", DOWNLOAD_DIR)
    except (ValueError, TypeError):
        return jsonify({"error": "track not found"}), 404
    if not track_path.is_file():
        return jsonify({"error": "track not found"}), 404
    with remote_lock:
        remote_state["seq"] += 1
        remote_state.update({
            "url": f"/api/file/{folder}/{filename}",
            "name": track_path.stem,
            "folder": folder,
            "filename": filename,
            "sent_at": time.time(),
        })
        state = dict(remote_state)
    return jsonify({"ok": True, "seq": state["seq"]})


@app.route("/api/remote/poll")
def remote_poll():
    """Polled by the web player to pick up remote-play commands."""
    since = request.args.get("since", 0, type=int)
    with remote_lock:
        state = dict(remote_state)
    state["changed"] = state["seq"] > since
    return jsonify(state)


@app.route("/api/party/create", methods=["POST"])
def party_create():
    code = uuid.uuid4().hex[:6].upper()
    host_id = str(uuid.uuid4())
    with party_lock:
        party_rooms[code] = {
            "host_id": host_id,
            "members": {},
            "state": {"track_idx": -1, "track_url": None, "track_time": 0, "playing": False, "sent_at": time.time()},
            "last_sync": time.time(),
            "mode": "host_only"
        }
    return jsonify({"code": code, "host_id": host_id})


@app.route("/api/party/<code>/sync", methods=["POST"])
def party_sync(code):
    """Host pushes state. Returns member count."""
    data = request.get_json() or {}
    with party_lock:
        room = party_rooms.get(code)
        if not room:
            return jsonify({"error": "Room not found"}), 404
        if room["host_id"] != data.get("host_id"):
            return jsonify({"error": "Not host"}), 403
        prev_changed_by = room["state"].get("changed_by")
        new_state = {
            "track_idx": data.get("track_idx", -1),
            "track_url": data.get("track_url"),
            "track_time": data.get("track_time", 0),
            "playing": data.get("playing", False),
            "sent_at": time.time(),
            "changed_by": data.get("changed_by") or prev_changed_by
        }
        room["state"] = new_state
        room["last_sync"] = time.time()
        member_count = len(room["members"]) + 1
    return jsonify({"ok": True, "members": member_count})


@app.route("/api/party/<code>/request", methods=["POST"])
def party_request(code):
    """Any member can request a track change. Updates room state for all pollers."""
    data = request.get_json() or {}
    with party_lock:
        room = party_rooms.get(code)
        if not room:
            return jsonify({"error": "Room not found"}), 404
        # Register member if needed
        cid = data.get("client_id", "anon")
        room["members"][cid] = time.time()
        room["state"] = {
            "track_idx": data.get("track_idx", -1),
            "track_url": data.get("track_url"),
            "track_name": data.get("track_name", ""),
            "track_time": data.get("track_time", 0),
            "playing": data.get("playing", True),
            "sent_at": time.time(),
            "changed_by": data.get("name", "Alguien")
        }
        room["last_sync"] = time.time()
        member_count = len(room["members"]) + 1
    return jsonify({"ok": True, "members": member_count})


@app.route("/api/party/<code>/poll")
def party_poll(code):
    """Members poll this to get current state. Lightweight, instant response."""
    client_id = request.args.get("client_id", "anon")
    user_json = request.args.get("user")
    with party_lock:
        room = party_rooms.get(code)
        if not room:
            return jsonify({"error": "Room not found", "closed": True}), 404
        room["members"][client_id] = time.time()
        state = dict(room["state"])
        state["members"] = len(room["members"]) + 1
        state["mode"] = room.get("mode", "host_only")
    return jsonify(state)


@app.route("/api/party/<code>/set-mode", methods=["POST"])
def party_set_mode(code):
    data = request.get_json() or {}
    with party_lock:
        room = party_rooms.get(code)
        if not room:
            return jsonify({"error": "Room not found"}), 404
        if room["host_id"] != data.get("host_id"):
            return jsonify({"error": "Not host"}), 403
        room["mode"] = data.get("mode", "host_only")
    return jsonify({"ok": True, "mode": room["mode"]})


@app.route("/api/party/<code>/leave", methods=["POST"])
def party_leave(code):
    data = request.get_json() or {}
    with party_lock:
        room = party_rooms.get(code)
        if not room:
            return jsonify({"ok": True})
        if room["host_id"] == data.get("host_id"):
            del party_rooms[code]
        else:
            cid = data.get("client_id")
            if cid and cid in room["members"]:
                del room["members"][cid]
    return jsonify({"ok": True})


@app.route("/api/party/active", methods=["GET"])
def party_active():
    """Returns all active rooms for nearby scan."""
    now = time.time()
    result = []
    with party_lock:
        for code, room in party_rooms.items():
            if now - room.get("last_sync", 0) > 60:
                continue  # skip stale rooms
            state = room.get("state", {})
            result.append({
                "code": code,
                "members": len(room["members"]) + 1,
                "mode": room.get("mode", "host_only"),
                "host_name": room.get("host_name", "Unknown"),
                "host_avatar": room.get("host_avatar", "?"),
                "host_color": room.get("host_color", "#888"),
                "track_name": state.get("track_name", ""),
                "playing": state.get("playing", False),
                "last_sync": room.get("last_sync", 0)
            })
    result.sort(key=lambda x: -x["members"])
    return jsonify({"rooms": result})


@app.route("/api/party/<code>/announce", methods=["POST"])
def party_announce(code):
    """Host announces their name/avatar so nearby scan shows it."""
    data = request.get_json() or {}
    with party_lock:
        room = party_rooms.get(code)
        if not room:
            return jsonify({"error": "Room not found"}), 404
        if room["host_id"] != data.get("host_id"):
            return jsonify({"error": "Not host"}), 403
        room["host_name"] = data.get("name", "Host")
        room["host_avatar"] = data.get("initial", "?")
        room["host_color"] = data.get("color", "#888")
        # Also store current track name in state for display
        room["state"]["track_name"] = data.get("track_name", "")
    return jsonify({"ok": True})


# ════════════════════════════════════════════════════════
# Disabled endpoints (kept for compatibility)
# ════════════════════════════════════════════════════════
@app.route("/api/events")
def sse_disabled():
    return jsonify({"status": "disabled"}), 200


scheduler = sync_scheduler.Scheduler(BASE_DIR, DOWNLOAD_DIR, _load_sources, refresh_source)
if os.environ.get("WAVE_SYNC_BACKGROUND", "1") == "1":
    scheduler.start()

# ════════════════════════════════════════════════════════
# MAIN — Plain threaded Flask, no gevent needed
# ════════════════════════════════════════════════════════
if __name__ == "__main__":
    print("[SoundDrop] Starting on port 5002 (threaded, nginx proxy on 5000)")
    app.run(host="127.0.0.1", port=5002, debug=False, threaded=True)
