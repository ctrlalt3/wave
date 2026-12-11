"""Puente entre Wave (Electron) y el motor de DJ Harmonic.

Uso: python bridge.py <analyze|export|download>
Lee una petición JSON por stdin y escribe eventos JSON, uno por línea, en stdout.
El motor (engine.py, engine_dj.py, rekordbox_xml.py) se importa desde WAVE_HARMONIC_DIR.
"""
import json
import os
import re
import signal
import subprocess
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from dataclasses import asdict

ENGINE_DIR = os.environ.get("WAVE_HARMONIC_DIR", "")
if ENGINE_DIR:
    sys.path.insert(0, ENGINE_DIR)

_out = sys.stdout
sys.stdout = sys.stderr  # cualquier print del motor no rompe el protocolo
_lock = threading.Lock()
EXTRA_PATH = ["/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin"]
os.environ["PATH"] = os.pathsep.join(EXTRA_PATH + [os.environ.get("PATH", "")])
AUDIO_EXTS = {".mp3", ".wav", ".flac", ".aiff", ".aif", ".m4a", ".ogg"}


def emit(event, **data):
    with _lock:
        _out.write(json.dumps({"event": event, **data}, ensure_ascii=False) + "\n")
        _out.flush()


def track_dict(t):
    d = asdict(t)
    d.pop("meta", None)
    for k, v in list(d.items()):
        if isinstance(v, float) and v != v:  # NaN -> 0
            d[k] = 0.0
    return d


# ---------- onda de 3 bandas (graves / medios / agudos) ----------
WAVE_BINS = 600


def compute_wave(path, bins=WAVE_BINS):
    """Envolvente por bandas en `bins` columnas, 0-255 por banda, codificada en base64 (3*bins bytes)."""
    import base64
    import librosa
    import numpy as np

    y, sr = librosa.load(path, sr=11025, mono=True)
    if y.size < 2048:
        return None
    spec = np.abs(librosa.stft(y, n_fft=1024, hop_length=256))
    freqs = librosa.fft_frequencies(sr=sr, n_fft=1024)
    edges = np.linspace(0, spec.shape[1], bins + 1).astype(int)
    out, out_cols = bytearray(), []
    for lo, hi in ((0, 200), (200, 2500), (2500, sr / 2 + 1)):
        band = np.sqrt((spec[(freqs >= lo) & (freqs < hi)] ** 2).mean(axis=0))
        cols = np.array([band[a:max(b, a + 1)].max() for a, b in zip(edges[:-1], edges[1:])])
        out_cols.append(cols)
    # Escala común a las tres bandas (en dB) para que se vean breaks y drops, no bloques saturados.
    ref = max(float(np.percentile(np.concatenate(out_cols), 99.5)), 1e-9)
    for cols in out_cols:
        db = 20 * np.log10(np.maximum(cols / ref, 1e-6))
        out += bytes((np.clip((db + 36) / 36, 0, 1) ** 1.6 * 255).astype(np.uint8).tolist())
    return {"v": 2, "bins": bins, "data": base64.b64encode(bytes(out)).decode(), "duration": round(y.size / sr, 2)}


def _wave_safe(path):
    try:
        return compute_wave(path)
    except Exception:  # noqa: BLE001
        return None


def waves(req):
    try:
        os.nice(10)
    except OSError:
        pass
    paths = req.get("paths") or []
    emit("start", total=len(paths))
    with ThreadPoolExecutor(max_workers=max(1, min(3, (os.cpu_count() or 2) // 3))) as ex:
        for i, (p, w) in enumerate(zip(paths, ex.map(_wave_safe, paths)), 1):
            emit("wave", done=i, total=len(paths), path=p, wave=w)
    emit("done", total=len(paths))


# ---------- analyze ----------
def analyze(req):
    import engine

    paths = req.get("paths") or []
    total = len(paths)
    # Prioridad baja y pocos procesos: el análisis no debe competir con la interfaz ni con el audio.
    try:
        os.nice(10)
    except OSError:
        pass
    workers = max(1, min(int(req.get("workers") or 0) or min(4, max(1, (os.cpu_count() or 2) // 3)), 8))
    emit("start", total=total)
    done = 0
    with ThreadPoolExecutor(max_workers=workers) as ex:
        def run(path):
            res = engine.analyze(path)
            data = track_dict(res)
            if res.status == "OK":
                data["wave"] = _wave_safe(path)
            return data

        for data in ex.map(run, paths):
            done += 1
            emit("track", done=done, total=total, track=data)
    emit("done", total=total)


# ---------- export ----------
def export(req):
    import engine

    dst = req["dst"]
    target = req.get("target")
    notation = req.get("notation") or "camelot"
    organize = req.get("organize") or None
    fields = set(engine.Track.__dataclass_fields__)
    tracks = [engine.Track(**{k: v for k, v in t.items() if k in fields}) for t in req.get("tracks") or []]
    emit("start", total=len(tracks))
    outs, failures = [], []
    aiff = req.get("aiff", True)
    for i, t in enumerate(tracks, 1):
        try:
            # Sin AIFF, Rekordbox y Engine DJ apuntan a los archivos originales.
            outs.append((engine.export_aiff(t, dst, target, notation, organize) if aiff else t.path, t))
        except Exception as e:  # noqa: BLE001
            failures.append(f"{t.title}: {e}")
        emit("progress", done=i, total=len(tracks), title=t.title)
    notes = []
    if req.get("engineDJ") and outs:
        import engine_dj

        if not engine_dj.library_dir():
            notes.append("Engine DJ: no se encontró la biblioteca de Engine.")
        elif engine_dj.engine_running():
            notes.append("Engine DJ está abierto. Ciérralo y vuelve a exportar para cargar estrellas y tono.")
        else:
            try:
                key = (lambda t: t.camelot) if notation == "camelot" else (lambda t: t.key_std)
                new, upd = engine_dj.add_tracks([engine_dj.entry(o, t, key(t)) for o, t in outs])
                notes.append(f"Engine DJ: {new} nuevas, {upd} actualizadas.")
            except Exception as e:  # noqa: BLE001
                notes.append(f"Engine DJ: {e}")
    xml_path = ""
    if req.get("rbxml") and outs:
        import rekordbox_xml

        try:
            xml_path = rekordbox_xml.write([(t, o) for o, t in outs], os.path.join(dst, "DJ-Harmonic-rekordbox.xml"))
            notes.append("Rekordbox XML creado. Impórtalo desde Rekordbox → Preferencias → Avanzado.")
        except Exception as e:  # noqa: BLE001
            notes.append(f"Rekordbox XML: {e}")
    emit("done", exported=len(outs), total=len(tracks), failures=failures, notes=notes, xml=xml_path,
         files=[o for o, _ in outs])


# ---------- download ----------
_stop = threading.Event()
_child = None


def _kill(proc, sig):
    try:
        os.killpg(proc.pid, sig)
    except OSError:
        pass


def _cancel(*_):
    # Detener: hay que parar también beatportdl/scdl/yt-dlp, no solo este proceso.
    _stop.set()
    if _child and _child.poll() is None:
        _kill(_child, signal.SIGTERM)
        timer = threading.Timer(1.5, _kill, (_child, signal.SIGKILL))
        timer.daemon = True
        timer.start()


def _snapshot(folder):
    snap = {}
    for root, dirs, files in os.walk(folder):
        dirs[:] = [d for d in dirs if not d.startswith(".")]
        for f in files:
            if os.path.splitext(f)[1].lower() in AUDIO_EXTS and not f.startswith("."):
                p = os.path.join(root, f)
                try:
                    snap[p] = os.stat(p).st_mtime
                except OSError:
                    pass
    return snap


def _beatport_dir(bpdl_dir, fallback):
    try:
        with open(os.path.join(bpdl_dir, "beatportdl-config.yml"), encoding="utf-8") as f:
            for line in f:
                m = re.match(r"\s*downloads_directory\s*:\s*[\"']?(.+?)[\"']?\s*$", line)
                if m:
                    return os.path.expanduser(m.group(1))
    except OSError:
        pass
    return fallback


def _run(cmd, cwd, url, errors):
    global _child
    emit("log", line="$ " + " ".join(os.path.basename(c) if i == 0 else c for i, c in enumerate(cmd)), url=url)
    try:
        proc = _child = subprocess.Popen(cmd, cwd=cwd, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                                         stderr=subprocess.STDOUT, text=True, errors="replace", bufsize=1,
                                         start_new_session=True)
    except OSError as e:
        errors.append(f"{url}: {e}")
        return
    if _stop.is_set():  # «Detener» llegó mientras arrancaba: _cancel aún no veía este proceso
        _cancel()
    last = 0.0
    prompt_eof = False
    for raw in proc.stdout:
        for line in re.split(r"[\r\n]+", raw):
            line = re.sub(r"\x1b\[[0-9;]*[A-Za-z]", "", line).strip()
            if not line:
                continue
            # beatportdl, al terminar, pide otro enlace por stdin; con stdin cerrado sale con código 1 sin que sea un fallo
            if "Error reading input string: EOF" in line:
                prompt_eof = True
                continue
            if "status code" in line or "Territory Restricted" in line or line.startswith("ERROR"):
                errors.append(f"{url}: {line}")
            # las barras de progreso emiten muchas líneas: se limita la frecuencia
            if "%" in line and time.monotonic() - last < 0.25:
                continue
            last = time.monotonic()
            emit("log", line=line[:400], url=url)
    proc.wait()
    if proc.returncode and not prompt_eof:
        errors.append(f"{url}: terminó con código {proc.returncode}")


def _which(name):
    for d in os.environ["PATH"].split(os.pathsep):
        p = os.path.join(d, name)
        if os.access(p, os.X_OK):
            return p
    return ""


def download(req):
    urls = req.get("urls") or []
    dest = os.path.expanduser(req.get("dest") or "~/Documents/rekordbox/descargas")
    bpdl_dir = os.path.expanduser(req.get("beatportDir") or "~/Documents/rekordbox/beatportdl")
    bpdl_bin = os.path.join(bpdl_dir, "beatportdl")
    os.makedirs(dest, exist_ok=True)
    bp_dest = _beatport_dir(bpdl_dir, dest)
    roots = sorted({dest, bp_dest})
    before = {r: _snapshot(r) for r in roots if os.path.isdir(r)}
    errors = []
    signal.signal(signal.SIGTERM, _cancel)
    emit("start", total=len(urls))
    for i, url in enumerate(urls, 1):
        if _stop.is_set():
            break
        emit("progress", done=i - 1, total=len(urls), url=url)
        before_errors = len(errors)
        if re.search(r"beatport\.com/", url, re.I):
            if os.access(bpdl_bin, os.X_OK):
                _run([bpdl_bin, url], bpdl_dir, url, errors)
            else:
                errors.append(f"{url}: no se encuentra beatportdl en {bpdl_dir}")
        elif re.search(r"soundcloud\.com/", url, re.I) and _which("scdl"):
            args = ("-x --parse-metadata '%(playlist)s:%(meta_album)s' "
                    "--parse-metadata '%(playlist_uploader)s:%(meta_album_artist)s' "
                    "--parse-metadata '%(playlist_index)s:%(meta_track)s'")
            _run([_which("scdl"), "-l", url, "-c", "--path", dest, "--yt-dlp-args", args], dest, url, errors)
        elif _which("yt-dlp"):
            _run([_which("yt-dlp"), "-x", "--audio-quality", "0", "--embed-metadata", "--embed-thumbnail",
                  "-o", "%(uploader)s - %(title)s.%(ext)s", "--newline", url], dest, url, errors)
        else:
            errors.append(f"{url}: no hay ninguna herramienta instalada para este enlace (scdl / yt-dlp).")
        if _stop.is_set():
            del errors[before_errors:]  # la interrumpida no cuenta como fallo
            break
        failed = errors[before_errors:]
        emit("item", url=url, ok=not failed, error=(failed[0].split(": ", 1)[-1] if failed else ""))
    new = []
    for r in roots:
        if not os.path.isdir(r):
            continue
        prev = before.get(r, {})
        new += [p for p, m in _snapshot(r).items() if p not in prev or m > prev[p]]
    emit("done", files=sorted(set(new)), errors=errors, dest=dest, beatportDest=bp_dest)


# ---------- preview (SoundCloud y otras webs, sin descargar) ----------
def preview(req):
    url = req.get("url") or ""
    ytdlp = _which("yt-dlp")
    if not ytdlp:
        emit("error", message="Falta yt-dlp para previsualizar este enlace.")
        return
    try:
        out = subprocess.run([ytdlp, "--flat-playlist", "-J", "--playlist-end", "500", url], capture_output=True,
                             text=True, timeout=45, errors="replace")
    except subprocess.TimeoutExpired:
        emit("error", message="La vista previa ha tardado demasiado.")
        return
    if out.returncode != 0:
        emit("error", message=(out.stderr.strip().splitlines() or ["No se pudo leer el enlace."])[-1][:300])
        return
    data = json.loads(out.stdout or "{}")
    entries = data.get("entries") if data.get("_type") == "playlist" else [data]
    entries = entries or []
    items = []
    for e in entries:
        if not e:
            continue
        link = e.get("webpage_url") or e.get("url") or ""
        if link and not link.startswith("http"):
            link = data.get("webpage_url", url)
        items.append({"title": e.get("title") or e.get("id") or "", "uploader": e.get("uploader") or e.get("channel") or data.get("uploader") or "",
                      "duration": e.get("duration") or 0, "url": link, "image": (e.get("thumbnails") or [{}])[-1].get("url", "") if e.get("thumbnails") else e.get("thumbnail", "")})
    emit("done", title=data.get("title") or "", uploader=data.get("uploader") or "", items=items)


def main():
    cmd = sys.argv[1] if len(sys.argv) > 1 else ""
    try:
        req = json.loads(sys.stdin.read() or "{}")
        {"analyze": analyze, "export": export, "download": download, "preview": preview, "waves": waves}[cmd](req)
    except KeyError:
        emit("error", message=f"Comando no válido: {cmd}")
        sys.exit(2)
    except Exception as e:  # noqa: BLE001
        emit("error", message=f"{type(e).__name__}: {e}")
        sys.exit(1)


if __name__ == "__main__":
    main()
