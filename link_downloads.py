"""Beatport and Spotify links for the Wave server, downloaded with beatportdl.

Does not import app: the library, the job store and the importer come in as arguments.
"""
import contextlib
import fcntl
import logging
import os
import re
import shutil
import subprocess
import tempfile
from pathlib import Path
from urllib.parse import urlparse

import library_db
import library_files

BEATPORT_HOSTS = {"beatport.com", "www.beatport.com"}
SPOTIFY_HOST = "open.spotify.com"
TIMEOUT = 30 * 60
log = logging.getLogger("wave.links")


class LinkError(Exception):
    """A failure whose message can be shown in the app."""


class SetupError(LinkError):
    """beatportdl or its session is not usable: no other song would work either."""


def parse_link(url):
    """{service, type, id, url} with a rebuilt canonical url, or None if the link is not accepted."""
    try:
        parsed = urlparse(url)
        host = (parsed.hostname or "").lower()
        if parsed.scheme != "https" or parsed.port not in (None, 443) or "@" in parsed.netloc:
            return None
    except (ValueError, AttributeError, TypeError):
        return None
    path = re.sub(r"^/(?:intl-)?[a-z]{2}(?=/)", "", parsed.path).rstrip("/")
    if host in BEATPORT_HOSTS:
        if m := re.fullmatch(r"/track/([a-z0-9-]+)/([0-9]+)", path):
            return {"service": "beatport", "type": "track", "id": m[2],
                    "url": f"https://www.beatport.com/track/{m[1]}/{m[2]}"}
        if m := re.fullmatch(r"/(?:playlists/share|library/playlists|playlists)/([0-9]+)", path):
            return {"service": "beatport", "type": "playlist", "id": m[1],
                    "url": f"https://www.beatport.com/playlists/share/{m[1]}"}
        if m := re.fullmatch(r"/(release|chart)/([a-z0-9-]+)/([0-9]+)", path):
            return {"service": "beatport", "type": m[1], "id": m[3],
                    "url": f"https://www.beatport.com/{m[1]}/{m[2]}/{m[3]}"}
    elif host == SPOTIFY_HOST:
        if m := re.fullmatch(r"/(track|playlist)/([A-Za-z0-9]+)", path):
            return {"service": "spotify", "type": m[1], "id": m[2],
                    "url": f"https://{SPOTIFY_HOST}/{m[1]}/{m[2]}"}
    return None


@contextlib.contextmanager
def beatport_lock(base_dir):
    # The download folder and the single-use refresh token are shared by every worker.
    with open(Path(base_dir) / ".wave-beatport.lock", "a") as handle:
        fcntl.flock(handle, fcntl.LOCK_EX)
        yield


def beatportdl_setup():
    """(beatportdl dir, its downloads_directory), read from the environment on every job."""
    home = Path(os.environ.get("BEATPORTDL_DIR") or "~/services/beatportdl").expanduser()
    if not os.access(home / "beatportdl", os.X_OK):
        raise SetupError("Falta beatportdl en el servidor.")
    try:
        config = (home / "beatportdl-config.yml").read_text(encoding="utf-8")
    except OSError:
        raise SetupError("Falta la configuración de beatportdl (beatportdl-config.yml) en el servidor.") from None
    match = re.search(r"^\s*downloads_directory\s*:\s*[\"']?(.+?)[\"']?\s*$", config, re.M)
    if not match:
        raise SetupError("Falta downloads_directory en la configuración de beatportdl.")
    if not (home / "beatportdl-credentials.json").is_file():
        raise SetupError("Falta iniciar sesión en beatportdl en el servidor.")
    return home, home / Path(match[1]).expanduser()


def _snapshot(folder):
    found = {}
    for root, dirs, files in os.walk(folder):
        dirs[:] = [d for d in dirs if not d.startswith(".")]
        for name in files:
            path = Path(root) / name
            if path.suffix.lower() in library_db.AUDIO_EXTS and not name.startswith(".") and not path.is_symlink():
                with contextlib.suppress(OSError):
                    stat = path.stat()
                    found[path] = (stat.st_mtime_ns, stat.st_size)
    return found


def _clean(line):
    """An output line that is safe to send to the app: short and without anything token-like."""
    line = re.sub(r"(?i)\b(bearer|token|password|authorization)\b[\"'=:\s]+\S+", r"\1 ***", line)
    return re.sub(r"[A-Za-z0-9_.\-]{30,}", "***", line)[:200]


NO_QUALITY = "Requested quality is not available"
# Beatport only sells some tracks in AAC: when lossless is missing, retry once at this quality.
FALLBACK_QUALITY = "high"  # 256 kbps AAC


def _reason(line):
    """A beatportdl error line, in Spanish for the app."""
    if "Territory Restricted" in line:
        return "No está disponible en el país del servidor."
    if NO_QUALITY in line:
        return "Beatport no la tiene en la calidad pedida."
    if re.search(r"status code\D{0,3}403", line):
        return "Beatport no deja descargar con tu cuenta: revisa que la suscripción esté activa."
    if code := re.search(r"status code\D{0,3}([0-9]{3})", line):
        return f"Beatport rechazó la descarga (error {code[1]})."
    return "beatportdl falló: " + _clean(line)


@contextlib.contextmanager
def _quality(home, quality):
    """beatportdl reads its quality only from its config: swap it for one run (we hold the Beatport lock)."""
    config = home / "beatportdl-config.yml"
    original = config.read_text(encoding="utf-8")
    config.write_text(re.sub(r"(?m)^(\s*quality\s*:).*$", rf"\1 {quality}", original), encoding="utf-8")
    try:
        yield
    finally:
        config.write_text(original, encoding="utf-8")


def _configured_quality(home):
    match = re.search(r"(?m)^\s*quality\s*:\s*[\"']?([\w-]+)", (home / "beatportdl-config.yml").read_text(encoding="utf-8"))
    return match[1] if match else ""


def run_beatportdl(url, base_dir, staging, timeout=TIMEOUT, on_start=None):
    """Download `url` and move the new audio files under `staging`. Returns (files, error messages)."""
    home, downloads = beatportdl_setup()
    with beatport_lock(base_dir):
        if on_start:
            on_start()
        before = _snapshot(downloads)

        def new_files():
            return sorted(p for p, stamp in _snapshot(downloads).items() if before.get(p) != stamp)

        def discard():
            for path in new_files():
                path.unlink(missing_ok=True)

        def run():
            try:
                result = subprocess.run([str(home / "beatportdl"), url], cwd=home, stdin=subprocess.DEVNULL,
                                        stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True,
                                        errors="replace", timeout=timeout)
            except subprocess.TimeoutExpired:
                discard()
                raise LinkError("La descarga de Beatport tardó demasiado.") from None
            errors, prompt_eof, no_quality = [], False, False
            for line in re.split(r"[\r\n]+", result.stdout or ""):
                line = re.sub(r"\x1b\[[0-9;]*[A-Za-z]", "", line).strip()
                # When it finishes, beatportdl asks for another link; with stdin closed that is not a failure.
                if "Error reading input string: EOF" in line:
                    prompt_eof = True
                elif "status code" in line or "Territory Restricted" in line or line.startswith("ERROR"):
                    errors.append(_reason(line))
                    no_quality |= NO_QUALITY in line
            return result, errors, prompt_eof, no_quality

        result, errors, prompt_eof, no_quality = run()
        if no_quality and _configured_quality(home) == "lossless":
            first = set(new_files())
            with _quality(home, FALLBACK_QUALITY):
                result, errors, prompt_eof, _ = run()
            # The retry asks for the whole link again: drop AAC copies of tracks the first run got in lossless.
            names = {p.stem for p in first}
            for path in set(new_files()) - first:
                if path.stem in names:
                    path.unlink(missing_ok=True)
        if result.returncode and not prompt_eof:
            discard()
            raise LinkError(errors[0] if errors else f"beatportdl terminó con código {result.returncode}.")
        files = []
        for number, path in enumerate(new_files()):
            target = Path(staging) / str(number) / path.name
            target.parent.mkdir(parents=True)
            shutil.move(path, target)  # works across disks
            files.append(target)
    if not files:
        raise LinkError(errors[0] if errors else "Beatport no devolvió ningún audio.")
    return files, errors


@contextlib.contextmanager
def staging_dir(library):
    root = Path(library) / library_files.UPLOAD_DIR
    root.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(dir=root) as staging:
        yield staging


def _download_beatport(job_id, url, folder, base_dir, library, save_job, import_files):
    with staging_dir(library) as staging:
        files, errors = run_beatportdl(url, base_dir, staging,
                                       on_start=lambda: save_job(job_id, status="downloading"))
        paths, skipped = import_files(files, folder)
    done = len(paths) + skipped
    save_job(job_id, status="done", paths=paths, files=[p.rsplit("/", 1)[1] for p in paths],
             new_count=len(paths), skipped=skipped, total=done + len(errors), done_count=done + len(errors),
             unmatched=[{"title": "Canción no descargada", "reason": e} for e in errors], partial=False)


def run_job(job_id, url, folder, *, base_dir, library, save_job, import_files):
    """Background job for a link that parse_link accepts."""
    try:
        link = parse_link(url)
        if link["service"] == "beatport":
            _download_beatport(job_id, link["url"], folder, base_dir, library, save_job, import_files)
        else:
            import spotify_beatport  # it imports this module
            spotify_beatport.run(job_id, link, folder, base_dir=base_dir, library=library,
                                 save_job=save_job, import_files=import_files)
    except LinkError as error:
        save_job(job_id, status="error", error=str(error))
    except Exception:
        log.exception("link download failed")
        save_job(job_id, status="error", error="No se pudo descargar. El detalle está en el registro del servidor.")
