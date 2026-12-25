"""cli-anything-wave: opera la API Flask de Wave. REPL por defecto; --json en todo; --dry-run en escrituras."""
import functools
import json
import os
import shlex
import socket
import sqlite3
import sys
import time

import click

from cli_anything.wave.core import config, db as librarydb
from cli_anything.wave.core.client import WaveClient, WaveError, q
from cli_anything.wave.utils.repl_skin import ReplSkin

VERSION = "1.0.0"


# ── helpers ──────────────────────────────────────────────────────────────

def client(ctx):
    token, _ = config.resolve_token()
    return WaveClient(config.resolve_url(ctx.obj.get("url")), token, os.environ.get("WAVE_REMOTE_TOKEN"))


def emit(ctx, data, human=None):
    if ctx.obj.get("json"):
        click.echo(json.dumps(data, ensure_ascii=False, indent=2))
    elif human:
        human(data)
    else:
        click.echo(json.dumps(data, ensure_ascii=False, indent=2))


def rows(headers, items):
    def show(_):
        widths = [max(len(str(h)), *(len(str(r[i])) for r in items)) if items else len(str(h)) for i, h in enumerate(headers)]
        click.echo("  ".join(str(h).ljust(w) for h, w in zip(headers, widths)))
        for r in items:
            click.echo("  ".join(str(c).ljust(w) for c, w in zip(r, widths)))
        if not items:
            click.echo("(vacío)")
    return show


def command(fn):
    """Convierte WaveError en salida clara (JSON o texto) y código 1."""
    @functools.wraps(fn)
    @click.pass_context
    def wrapper(ctx, *a, **kw):
        try:
            return ctx.invoke(fn, ctx, *a, **kw)
        except WaveError as e:
            if ctx.obj.get("json"):
                click.echo(json.dumps(e.to_dict(), ensure_ascii=False, indent=2))
            else:
                click.echo(f"Error: {e.message}", err=True)
                if e.hint:
                    click.echo(f"  → {e.hint}", err=True)
            sys.exit(1)
    return wrapper


def dry_run_opt(fn):
    return click.option("--dry-run", is_flag=True, help="Muestra la petición sin enviarla.")(fn)


def user_opt(fn):
    return click.option("--user", envvar="WAVE_USER", default="default", show_default=True, help="Dueño de las playlists.")(fn)


# ── raíz ─────────────────────────────────────────────────────────────────

@click.group(invoke_without_command=True)
@click.option("--json", "as_json", is_flag=True, help="Salida JSON para agentes.")
@click.option("--url", default=None, help="URL de Wave (por defecto WAVE_URL o http://127.0.0.1:5002).")
@click.version_option(VERSION, prog_name="cli-anything-wave")
@click.pass_context
def cli(ctx, as_json, url):
    """Opera Wave desde la terminal o un agente. Sin subcomando abre el REPL."""
    ctx.ensure_object(dict)
    ctx.obj.update(json=as_json, url=url)
    if ctx.invoked_subcommand is None:
        ctx.invoke(repl)


# ── server ───────────────────────────────────────────────────────────────

@cli.group()
def server():
    """Estado del servidor."""


@server.command("status")
@command
def server_status(ctx):
    """Comprueba que Wave responde y si el token es válido."""
    c = client(ctx)
    health = c.get("/api/health", auth=False)
    token, source = config.resolve_token()
    authed = None
    if token:
        try:
            c.get("/api/auth/devices")
            authed = True
        except WaveError as e:
            if e.status != 401:
                raise
            authed = False
    out = {"url": c.url, "reachable": True, "enforce": health.get("enforce"), "token_source": source, "authenticated": authed}
    emit(ctx, out, lambda d: [click.echo(f"{k}: {v}") for k, v in d.items()])


# ── auth ─────────────────────────────────────────────────────────────────

@cli.group()
def auth():
    """Token de dispositivo: enrolar, estado, dispositivos."""


@auth.command("enroll")
@click.option("--code", prompt="Código de enrolamiento", help="Código de 8 caracteres (python3 auth.py new-code).")
@click.option("--name", default=None, help="Nombre del dispositivo (por defecto cli-anything-wave@host).")
@dry_run_opt
@command
def auth_enroll(ctx, code, name, dry_run):
    """Canjea el código por un token y lo guarda (0600). No imprime el token."""
    c = client(ctx)
    body = {"code": code.strip(), "name": name or f"cli-anything-wave@{socket.gethostname()}"[:80]}
    res = c.post("/api/auth/enroll", body, auth=False, dry_run=dry_run)
    if dry_run:
        return emit(ctx, res)
    path = config.set_enrollment(c.url, res["token"], res["deviceId"])
    emit(ctx, {"enrolled": True, "device_id": res["deviceId"], "url": c.url, "config": str(path)},
         lambda d: click.echo(f"Enrolado como dispositivo {d['device_id']} (token guardado en {d['config']})"))


@auth.command("status")
@command
def auth_status(ctx):
    """Muestra de dónde sale el token y si el servidor lo acepta."""
    token, source = config.resolve_token()
    out = {"url": config.resolve_url(ctx.obj.get("url")), "has_token": bool(token), "token_source": source,
           "config": str(config.config_path()), "authenticated": None}
    if token:
        try:
            client(ctx).get("/api/auth/devices")
            out["authenticated"] = True
        except WaveError as e:
            if e.status == 401:
                out["authenticated"] = False
            elif e.code != "server_unreachable":
                raise
            else:
                out["reachable"] = False
    emit(ctx, out, lambda d: [click.echo(f"{k}: {v}") for k, v in d.items()])


@auth.command("logout")
@dry_run_opt
@command
def auth_logout(ctx, dry_run):
    """Borra el token guardado en la config (no revoca el dispositivo en el servidor)."""
    if dry_run:
        return emit(ctx, {"dry_run": True, "action": "delete token from " + str(config.config_path())})
    emit(ctx, {"removed": config.clear_token()})


@auth.command("new-code")
@dry_run_opt
@command
def auth_new_code(ctx, dry_run):
    """Pide al servidor un código de enrolamiento nuevo (necesita token)."""
    emit(ctx, client(ctx).post("/api/auth/codes", dry_run=dry_run))


@auth.command("devices")
@command
def auth_devices(ctx):
    """Lista los dispositivos enrolados."""
    res = client(ctx).get("/api/auth/devices")
    emit(ctx, res, lambda d: rows(["id", "nombre", "revocado"], [(x["id"], x["name"], x["revoked"]) for x in d["devices"]])(d))


@auth.command("revoke")
@click.argument("device_id")
@dry_run_opt
@command
def auth_revoke(ctx, device_id, dry_run):
    """Revoca un dispositivo."""
    emit(ctx, client(ctx).delete(f"/api/auth/devices/{q(device_id)}", dry_run=dry_run))


# ── folders ──────────────────────────────────────────────────────────────

@cli.group()
def folders():
    """Carpetas de la biblioteca."""


@folders.command("list")
@command
def folders_list(ctx):
    """Carpetas con audio y su número de pistas."""
    res = client(ctx).get("/api/folders")
    emit(ctx, res, lambda d: rows(["carpeta", "pistas"], [(f["name"], f["count"]) for f in d])(d))


@folders.command("tracks")
@click.argument("folder")
@command
def folders_tracks(ctx, folder):
    """Pistas de una carpeta con metadatos."""
    res = client(ctx).get(f"/api/folder/{q(folder, '/')}/tracks")
    emit(ctx, res, lambda d: rows(["relPath", "artista", "nombre", "dur"], [(t["relPath"], t["artist"], t["name"], t["duration"]) for t in d])(d))


# ── library ──────────────────────────────────────────────────────────────

@cli.group()
def library():
    """Biblioteca: pistas, índice de sincronización, likes y estadísticas."""


@library.command("all")
@command
def library_all(ctx):
    """Todas las pistas (carpeta, archivo, tamaño)."""
    emit(ctx, client(ctx).get("/api/library"))


@library.command("index")
@click.option("--type", "kind", default="", help="Filtra por extensión (flac, mp3...).")
@command
def library_index(ctx, kind):
    """Índice por contenido (SHA-256) con rutas y tipos."""
    emit(ctx, client(ctx).get("/api/library/index", params={"type": kind} if kind else None))


@library.command("changes")
@click.option("--since", default=0, show_default=True, type=int)
@click.option("--limit", default=500, show_default=True, type=int)
@command
def library_changes(ctx, since, limit):
    """Registro de cambios de la biblioteca desde un cursor."""
    emit(ctx, client(ctx).get("/api/sync/changes", params={"since": since, "limit": limit}))


@library.command("stats")
@command
def library_stats(ctx):
    """Reproducciones por pista."""
    emit(ctx, client(ctx).get("/api/stats"))


@library.command("likes")
@command
def library_likes(ctx):
    """Pistas con like."""
    emit(ctx, client(ctx).get("/api/likes"))


@library.command("like")
@click.argument("track")
@click.option("--unlike", is_flag=True, help="Quita el like (por defecto lo pone).")
@dry_run_opt
@command
def library_like(ctx, track, unlike, dry_run):
    """Pone o quita el like de una pista (carpeta/archivo.ext)."""
    emit(ctx, client(ctx).post("/api/like", {"track": track, "liked": not unlike}, dry_run=dry_run))


@library.command("played")
@click.argument("track")
@dry_run_opt
@command
def library_played(ctx, track, dry_run):
    """Registra una reproducción."""
    emit(ctx, client(ctx).post("/api/play", {"track": track}, dry_run=dry_run))


@library.command("db-stats")
@click.option("--db", "db_path", default=None, help="Ruta de library.db (por defecto WAVE_LIBRARY_DB o <repo>/library.db).")
def library_db_stats(db_path):
    """Resumen leyendo library.db en solo lectura (sin servidor)."""
    ctx = click.get_current_context()
    try:
        emit(ctx, librarydb.stats(db_path))
    except (OSError, sqlite3.Error) as e:
        err = WaveError("db_unavailable", str(e))
        click.echo(json.dumps(err.to_dict(), ensure_ascii=False) if ctx.obj.get("json") else f"Error: {err.message}", err=not ctx.obj.get("json"))
        sys.exit(1)


# ── metadata ─────────────────────────────────────────────────────────────

@cli.group()
def metadata():
    """Metadatos de pistas."""


@metadata.command("get")
@click.argument("relpath")
@command
def metadata_get(ctx, relpath):
    """Metadatos de una pista (carpeta/archivo.ext)."""
    emit(ctx, client(ctx).get(f"/api/metadata/{q(relpath, '/')}"))


@metadata.command("batch")
@click.argument("relpaths", nargs=-1, required=True)
@command
def metadata_batch(ctx, relpaths):
    """Metadatos de varias pistas (máx. 500)."""
    emit(ctx, client(ctx).post("/api/metadata/batch", {"paths": list(relpaths)}))


# ── sources ──────────────────────────────────────────────────────────────

@cli.group()
def sources():
    """Playlists enlazadas a SoundCloud/Spotify que Wave refresca solo."""


@sources.command("list")
@command
def sources_list(ctx):
    """Carpetas con su fuente y estado de refresco."""
    emit(ctx, client(ctx).get("/api/sources"))


@sources.command("changes")
@click.option("--since", default=0.0, type=float, show_default=True)
@command
def sources_changes(ctx, since):
    """Refrescos que añadieron canciones y fuentes que fallan."""
    emit(ctx, client(ctx).get("/api/sources/changes", params={"since": since}))


@sources.command("add")
@click.argument("folder")
@click.argument("url")
@dry_run_opt
@command
def sources_add(ctx, folder, url, dry_run):
    """Enlaza una carpeta existente con una playlist (solo guarda; no descarga)."""
    emit(ctx, client(ctx).post("/api/sources", {"folder_name": folder, "url": url}, dry_run=dry_run))


@sources.command("set")
@click.argument("folder")
@click.option("--interval", type=int, default=None, help="Minutos entre refrescos.")
@click.option("--pause/--resume", "paused", default=None)
@dry_run_opt
@command
def sources_set(ctx, folder, interval, paused, dry_run):
    """Cambia el intervalo o pausa/reanuda el refresco."""
    body = {k: v for k, v in (("interval_minutes", interval), ("paused", paused)) if v is not None}
    if not body:
        raise WaveError("bad_request", "Indica --interval y/o --pause/--resume")
    emit(ctx, client(ctx).patch(f"/api/sources/{q(folder)}", body, dry_run=dry_run))


@sources.command("remove")
@click.argument("folder")
@dry_run_opt
@command
def sources_remove(ctx, folder, dry_run):
    """Quita el enlace (la carpeta y sus archivos se quedan)."""
    emit(ctx, client(ctx).delete(f"/api/sources/{q(folder)}", dry_run=dry_run))


@sources.command("sync")
@click.argument("folder")
@click.option("--url", default=None, help="Fuente nueva; si no, la guardada.")
@dry_run_opt
@command
def sources_sync(ctx, folder, url, dry_run):
    """Lanza un refresco ahora (descarga lo nuevo: necesita red). Devuelve job_id."""
    body = {"folder_name": folder, **({"url": url} if url else {})}
    emit(ctx, client(ctx).post("/api/playlist/sync", body, dry_run=dry_run))


# ── playlists ────────────────────────────────────────────────────────────

@cli.group()
def playlists():
    """Playlists de un usuario (--user, WAVE_USER, por defecto «default»)."""


@playlists.command("list")
@user_opt
@command
def playlists_list(ctx, user):
    """Lista las playlists."""
    res = client(ctx).get(f"/api/playlists/{q(user)}")
    emit(ctx, res, lambda d: rows(["id", "nombre", "pistas"], [(p["id"], p["name"], p["count"]) for p in d])(d))


@playlists.command("show")
@click.argument("playlist_id")
@user_opt
@command
def playlists_show(ctx, playlist_id, user):
    """Una playlist con sus pistas."""
    emit(ctx, client(ctx).get(f"/api/playlists/{q(user)}/{q(playlist_id)}"))


@playlists.command("create")
@click.argument("name")
@click.option("--track", "tracks", multiple=True, help="carpeta/archivo.ext (repetible).")
@user_opt
@dry_run_opt
@command
def playlists_create(ctx, name, tracks, user, dry_run):
    """Crea una playlist."""
    emit(ctx, client(ctx).post(f"/api/playlists/{q(user)}", {"name": name, "tracks": list(tracks)}, dry_run=dry_run))


@playlists.command("rename")
@click.argument("playlist_id")
@click.argument("name")
@user_opt
@dry_run_opt
@command
def playlists_rename(ctx, playlist_id, name, user, dry_run):
    """Cambia el nombre."""
    emit(ctx, client(ctx).put(f"/api/playlists/{q(user)}/{q(playlist_id)}", {"name": name}, dry_run=dry_run))


@playlists.command("set-tracks")
@click.argument("playlist_id")
@click.option("--track", "tracks", multiple=True, help="Lista completa y ordenada (repetible).")
@user_opt
@dry_run_opt
@command
def playlists_set_tracks(ctx, playlist_id, tracks, user, dry_run):
    """Sustituye todas las pistas (permite reordenar)."""
    emit(ctx, client(ctx).put(f"/api/playlists/{q(user)}/{q(playlist_id)}", {"tracks": list(tracks)}, dry_run=dry_run))


@playlists.command("add")
@click.argument("playlist_id")
@click.argument("tracks", nargs=-1, required=True)
@user_opt
@dry_run_opt
@command
def playlists_add(ctx, playlist_id, tracks, user, dry_run):
    """Añade pistas (sin duplicar)."""
    emit(ctx, client(ctx).post(f"/api/playlists/{q(user)}/{q(playlist_id)}/add", {"tracks": list(tracks)}, dry_run=dry_run))


@playlists.command("remove")
@click.argument("playlist_id")
@click.argument("tracks", nargs=-1, required=True)
@user_opt
@dry_run_opt
@command
def playlists_remove(ctx, playlist_id, tracks, user, dry_run):
    """Quita pistas."""
    emit(ctx, client(ctx).post(f"/api/playlists/{q(user)}/{q(playlist_id)}/remove", {"tracks": list(tracks)}, dry_run=dry_run))


@playlists.command("delete")
@click.argument("playlist_id")
@user_opt
@dry_run_opt
@command
def playlists_delete(ctx, playlist_id, user, dry_run):
    """Borra la playlist (las pistas no se tocan)."""
    emit(ctx, client(ctx).delete(f"/api/playlists/{q(user)}/{q(playlist_id)}", dry_run=dry_run))


# ── download / jobs ──────────────────────────────────────────────────────

@cli.group()
def download():
    """Descargas (SoundCloud; Spotify/Beatport exigen token). Necesitan red."""


@download.command("start")
@click.argument("url")
@click.option("--folder", default=None, help="Carpeta destino dentro de la biblioteca.")
@dry_run_opt
@command
def download_start(ctx, url, folder, dry_run):
    """Inicia una descarga y devuelve job_id (sigue con `jobs status`)."""
    body = {"url": url, **({"folder": folder} if folder else {})}
    emit(ctx, client(ctx).post("/api/download", body, dry_run=dry_run))


@download.command("info")
@click.argument("url")
@click.option("--folder", required=True, help="Carpeta de la playlist.")
@command
def download_info(ctx, url, folder):
    """Cuántas pistas hay ya en la carpeta (local, sin red)."""
    emit(ctx, client(ctx).post("/api/playlist/info", {"url": url, "folder_name": folder}))


@cli.group()
def jobs():
    """Trabajos de descarga."""


@jobs.command("status")
@click.argument("job_id")
@click.option("--wait", is_flag=True, help="Espera a que termine.")
@click.option("--timeout", default=300, show_default=True, type=int, help="Segundos máximos con --wait.")
@command
def jobs_status(ctx, job_id, wait, timeout):
    """Estado de un trabajo (queued, downloading, done, error)."""
    c, end = client(ctx), time.time() + timeout
    while True:
        res = c.get(f"/api/status/{q(job_id)}")
        if not wait or res.get("status") in ("done", "error") or time.time() >= end:
            return emit(ctx, res)
        time.sleep(1)


# ── sessions ─────────────────────────────────────────────────────────────

@cli.group()
def sessions():
    """Carpeta «sesion/»: listado, historial, restauración."""


@sessions.command("list")
@command
def sessions_list(ctx):
    """Carpetas y archivos de la sesión."""
    emit(ctx, client(ctx).get("/api/session"))


@sessions.command("history")
@click.option("--before", type=int, default=None)
@click.option("--limit", type=int, default=100, show_default=True)
@command
def sessions_history(ctx, before, limit):
    """Historial de altas y bajas."""
    params = {"limit": limit, **({"before": before} if before is not None else {})}
    emit(ctx, client(ctx).get("/api/session/history", params=params))


@sessions.command("mkdir")
@click.argument("path")
@dry_run_opt
@command
def sessions_mkdir(ctx, path, dry_run):
    """Crea una carpeta bajo sesion/ (p. ej. sesion/viernes)."""
    emit(ctx, client(ctx).post("/api/session/folders", {"path": path}, dry_run=dry_run))


@sessions.command("restore")
@click.argument("event_id", type=int)
@dry_run_opt
@command
def sessions_restore(ctx, event_id, dry_run):
    """Restaura un archivo borrado según el id del historial."""
    emit(ctx, client(ctx).post("/api/session/restore", {"id": event_id}, dry_run=dry_run))


# ── remote ───────────────────────────────────────────────────────────────

@cli.group()
def remote():
    """Control remoto del reproductor."""


@remote.command("poll")
@click.option("--since", type=int, default=0)
@command
def remote_poll(ctx, since):
    """Último comando remoto recibido."""
    emit(ctx, client(ctx).get("/api/remote/poll", params={"since": since}))


@remote.command("play")
@click.argument("relpath")
@dry_run_opt
@command
def remote_play(ctx, relpath, dry_run):
    """Pide al reproductor activo que ponga una pista. Necesita WAVE_REMOTE_TOKEN en el entorno."""
    c = client(ctx)
    if not dry_run and not c.remote_token:
        raise WaveError("remote_token_missing", "Falta WAVE_REMOTE_TOKEN en el entorno (la CLI no lee remote_token.txt)")
    emit(ctx, c.post("/api/remote/play", {"relPath": relpath}, remote=True, dry_run=dry_run))


# ── party ────────────────────────────────────────────────────────────────

@cli.group()
def party():
    """Salas party (sincronización de reproducción)."""


@party.command("create")
@dry_run_opt
@command
def party_create(ctx, dry_run):
    """Crea una sala: devuelve code y host_id."""
    emit(ctx, client(ctx).post("/api/party/create", dry_run=dry_run))


@party.command("active")
@command
def party_active(ctx):
    """Salas activas."""
    emit(ctx, client(ctx).get("/api/party/active"))


@party.command("poll")
@click.argument("code")
@click.option("--client-id", default="cli")
@command
def party_poll(ctx, code, client_id):
    """Estado actual de la sala."""
    emit(ctx, client(ctx).get(f"/api/party/{q(code)}/poll", params={"client_id": client_id}))


@party.command("sync")
@click.argument("code")
@click.option("--host-id", required=True)
@click.option("--track-url", default=None)
@click.option("--track-idx", type=int, default=-1)
@click.option("--time", "track_time", type=float, default=0)
@click.option("--playing/--paused", default=False)
@dry_run_opt
@command
def party_sync(ctx, code, host_id, track_url, track_idx, track_time, playing, dry_run):
    """El anfitrión publica su estado."""
    body = dict(host_id=host_id, track_url=track_url, track_idx=track_idx, track_time=track_time, playing=playing)
    emit(ctx, client(ctx).post(f"/api/party/{q(code)}/sync", body, dry_run=dry_run))


@party.command("request")
@click.argument("code")
@click.option("--client-id", default="cli")
@click.option("--name", default="CLI")
@click.option("--track-url", default=None)
@click.option("--track-name", default="")
@dry_run_opt
@command
def party_request(ctx, code, client_id, name, track_url, track_name, dry_run):
    """Un miembro pide cambiar de pista."""
    body = dict(client_id=client_id, name=name, track_url=track_url, track_name=track_name)
    emit(ctx, client(ctx).post(f"/api/party/{q(code)}/request", body, dry_run=dry_run))


@party.command("set-mode")
@click.argument("code")
@click.option("--host-id", required=True)
@click.option("--mode", required=True, help="host_only o all (según el cliente).")
@dry_run_opt
@command
def party_set_mode(ctx, code, host_id, mode, dry_run):
    """Quién puede cambiar la pista."""
    emit(ctx, client(ctx).post(f"/api/party/{q(code)}/set-mode", {"host_id": host_id, "mode": mode}, dry_run=dry_run))


@party.command("announce")
@click.argument("code")
@click.option("--host-id", required=True)
@click.option("--name", default="Host")
@click.option("--track-name", default="")
@dry_run_opt
@command
def party_announce(ctx, code, host_id, name, track_name, dry_run):
    """El anfitrión publica su nombre para el escaneo cercano."""
    emit(ctx, client(ctx).post(f"/api/party/{q(code)}/announce", {"host_id": host_id, "name": name, "track_name": track_name}, dry_run=dry_run))


@party.command("leave")
@click.argument("code")
@click.option("--host-id", default=None)
@click.option("--client-id", default=None)
@dry_run_opt
@command
def party_leave(ctx, code, host_id, client_id, dry_run):
    """Sale de la sala (el anfitrión la cierra)."""
    body = {k: v for k, v in (("host_id", host_id), ("client_id", client_id)) if v}
    emit(ctx, client(ctx).post(f"/api/party/{q(code)}/leave", body, dry_run=dry_run))


# ── events ───────────────────────────────────────────────────────────────

@cli.group()
def events():
    """Eventos del servidor."""


@events.command("status")
@command
def events_status(ctx):
    """/api/events está desactivado en el servidor (devuelve status=disabled); usa `party poll` o `remote poll`."""
    emit(ctx, client(ctx).get("/api/events"))


# ── REPL ─────────────────────────────────────────────────────────────────

@cli.command()
@click.pass_context
def repl(ctx):
    """Modo interactivo (por defecto sin subcomando)."""
    skin = ReplSkin("wave", version=VERSION)
    skin.print_banner()
    session = skin.create_prompt_session()
    skin.hint("Escribe «help» para ver los comandos, «quit» para salir. Ejemplo: playlists list")
    root = ctx.find_root().command
    while True:
        try:
            line = skin.get_input(session, project_name=config.resolve_url(ctx.obj.get("url")).split("//")[-1])
        except (EOFError, KeyboardInterrupt):
            break
        line = line.strip()
        if not line:
            continue
        if line in ("quit", "exit", "q"):
            break
        if line in ("help", "?"):
            skin.help({n: (c.get_short_help_str() if hasattr(c, "get_short_help_str") else "") for n, c in sorted(root.commands.items())})
            continue
        try:
            root.main(shlex.split(line) if not ctx.obj.get("json") else ["--json", *shlex.split(line)],
                      prog_name="wave", standalone_mode=False, obj=dict(ctx.obj))
        except SystemExit:
            pass
        except click.ClickException as e:
            skin.error(e.format_message())
        except click.exceptions.Abort:
            pass
    skin.print_goodbye()


def main():
    cli(prog_name="cli-anything-wave")


if __name__ == "__main__":
    main()
