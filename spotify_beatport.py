"""A Spotify track or playlist, downloaded song by song from Beatport, from SoundCloud when Beatport
cannot give it, and from YouTube as a last resort. Nothing comes from Spotify's audio.
"""
import json
import logging
import re
import time
from pathlib import Path

import requests

import beatport_match
import link_downloads
import soundcloud_match
import spotify_account
import youtube_match
from link_downloads import LinkError, SetupError

LIMIT = 60 * 60
EMBED_MAX = 100  # the public player page never lists more
NOT_ON_BEATPORT = "No está en Beatport."
UNREADABLE = "No se pudo leer este enlace de Spotify. Si es privado, conecta tu cuenta de Spotify."
USER_AGENT = ("Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 "
              "(KHTML, like Gecko) Version/17.0 Safari/605.1.15")
log = logging.getLogger("wave.links")


def _song(name, artists, duration_ms=0):
    title, mix = beatport_match.split_title(name)
    return {"title": title, "mix": mix, "artists": artists, "name": name, "duration": (duration_ms or 0) / 1000,
            "original": f"{', '.join(artists)} – {name}"}


def _from_account(account, link):
    if link["type"] == "track":
        raw = [account.api("GET", f"tracks/{link['id']}")]
    else:
        try:
            entries = account.pages(f"playlists/{link['id']}/items?limit=100")
        except spotify_account.SpotifyError:
            entries = account.pages(f"playlists/{link['id']}/tracks?limit=100")  # older apps
        raw = [e.get("item") or e.get("track") for e in entries if e]
    tracks = (spotify_account._track(t) for t in raw if isinstance(t, dict) and t.get("type", "track") == "track")
    return [_song(t["name"], t["artists"], t["duration"]) for t in tracks if t["name"]]


def _embed_entity(link):
    """What the public player page says about the link."""
    try:
        response = requests.get(f"https://open.spotify.com/embed/{link['type']}/{link['id']}", timeout=20,
                                headers={"User-Agent": USER_AGENT})
    except requests.RequestException:
        raise LinkError("Spotify no responde.") from None
    if not response.ok:
        raise LinkError("Spotify no encuentra este enlace (puede ser privado)." if response.status_code == 404
                        else f"Spotify respondió con un error ({response.status_code}).")
    found = re.search(r'<script id="__NEXT_DATA__" type="application/json">(.*?)</script>', response.text, re.S)
    try:
        return json.loads(found[1])["props"]["pageProps"]["state"]["data"]["entity"]
    except (TypeError, KeyError, ValueError):
        raise LinkError(UNREADABLE) from None


def _from_embed(link):
    entity = _embed_entity(link)
    try:
        listed = entity.get("trackList") or ([entity] if link["type"] == "track" else [])
        songs = []
        for item in listed:
            name = item.get("title") or item.get("name")
            if not name:
                continue
            artists = ([a["name"] for a in item["artists"]] if item.get("artists") else
                       [s.replace(" ", " ").strip()
                        for s in re.split(r",\s*", item.get("subtitle") or "") if s.strip()])
            songs.append(_song(name, artists, item.get("duration")))
    except (TypeError, KeyError, ValueError, AttributeError):
        raise LinkError(UNREADABLE) from None
    return songs, link["type"] == "playlist" and len(listed) >= EMBED_MAX


def read_spotify(link, base_dir):
    """(songs, partial): the connected account first, the public player page if that is not possible."""
    account = spotify_account.Account(base_dir)
    if account.load():
        try:
            songs = _from_account(account, link)
            if songs:
                return songs, False
        except spotify_account.SpotifyError as error:
            log.info("spotify account cannot read the link (%s); trying the public page", error.code)
    return _from_embed(link)


def playlist_name(link, base_dir):
    account = spotify_account.Account(base_dir)
    if account.load():
        try:
            if name := (account.api("GET", f"playlists/{link['id']}?fields=name") or {}).get("name"):
                return name
        except spotify_account.SpotifyError as error:
            log.info("spotify account cannot read the playlist (%s); trying the public page", error.code)
    entity = _embed_entity(link)
    name = entity.get("name") if isinstance(entity, dict) else None
    if not name:
        raise LinkError(UNREADABLE)
    return name


def _from_soundcloud(song, folder, library, import_files, deadline, beatport_reason):
    """(paths, skipped, file name). Raises LinkError with a reason that names both services."""
    try:
        url = soundcloud_match.find(song)
        if url:
            with link_downloads.staging_dir(library) as staging:
                left = max(1, deadline - time.monotonic())
                files = soundcloud_match.download(url, staging, timeout=min(left, soundcloud_match.TIMEOUT))
                name = files[0].name
                return (*import_files(files, folder), name)
    except LinkError as error:  # SoundCloud did not answer or the download failed
        raise LinkError(f"{beatport_reason} {error}") from None
    if beatport_reason == NOT_ON_BEATPORT:
        raise LinkError("No está en Beatport ni en SoundCloud.")
    raise LinkError(f"{beatport_reason} Tampoco está en SoundCloud.")


def _from_youtube(song, folder, library, import_files, deadline, reason):
    """Like _from_soundcloud. `reason` says why the other two did not give it."""
    try:
        url = youtube_match.find(song)
        if url:
            with link_downloads.staging_dir(library) as staging:
                left = max(1, deadline - time.monotonic())
                files = youtube_match.download(url, staging, f"{', '.join(song['artists'])} - {song['name']}",
                                               timeout=min(left, soundcloud_match.TIMEOUT))
                name = files[0].name
                return (*import_files(files, folder), name)
    except LinkError as error:
        raise LinkError(f"{reason} {error}") from None
    raise reason


def run(job_id, link, folder, *, base_dir, library, save_job, import_files, done=None):
    """Download the songs of the link into `folder`.

    A linked playlist passes `done` ({song: path}): those songs are skipped and new ones are added to it as
    they arrive, so it is up to date even if this raises. Returns what the source has to remember.
    """
    save_job(job_id, status="downloading")
    home, _ = link_downloads.beatportdl_setup()
    songs, partial = read_spotify(link, base_dir)
    if not songs:
        raise LinkError("No se encontraron canciones en este enlace de Spotify.")
    client = beatport_match.Client(home, base_dir)
    paths, unmatched, skipped = [], [], 0
    # Every song with its state (queued, loading, done, repeated, missing), source and reason, for the app.
    listed = [{"title": song["name"], "artist": ", ".join(song["artists"]), "state": "queued",
               "duration": round(song["duration"])} for song in songs]

    def progress(done, **extra):
        save_job(job_id, total=len(songs), done_count=done, partial=partial, unmatched=list(unmatched),
                 paths=list(paths), files=[p.rsplit("/", 1)[1] for p in paths],
                 new_count=len(paths), skipped=skipped,
                 songs=[{k: v for k, v in entry.items() if v} for entry in listed], **extra)

    def loading(number, source=None):
        listed[number - 1].update(state="loading", source=source)
        progress(number - 1)

    progress(0)
    deadline = time.monotonic() + LIMIT
    for number, song in enumerate(songs, 1):
        reason = source = state = None
        left = deadline - time.monotonic()
        if done is not None and song["original"] in done:
            skipped += 1
            state = "repeated"
        elif left <= 0:
            reason = "No dio tiempo (límite de 60 minutos)."
        else:
            try:
                loading(number)
                match = beatport_match.find_on_beatport(client.search, song)
                failed = None
                if not beatport_match.downloadable(match):
                    failed = NOT_ON_BEATPORT
                else:
                    source = "beatport"
                    loading(number, source)
                    try:
                        with link_downloads.staging_dir(library) as staging:
                            files, _ = link_downloads.run_beatportdl(
                                beatport_match.track_url(match), base_dir, staging,
                                timeout=min(left, link_downloads.TIMEOUT))
                            name = files[0].name
                            added, repeated = import_files(files, folder)
                    except SetupError:
                        raise
                    except LinkError as error:
                        failed = str(error)
                    if not failed and not match["exact"]:
                        # Beatport's lasts otherwise: also the exact one from SoundCloud, the user keeps either.
                        try:
                            more, again, _ = _from_soundcloud(song, folder, library, import_files, deadline, "")
                            added, repeated = added + more, repeated + again
                        except LinkError:
                            pass
                if failed:
                    try:
                        source = "soundcloud"
                        loading(number, source)
                        added, repeated, name = _from_soundcloud(song, folder, library, import_files, deadline,
                                                                 failed)
                    except LinkError as error:
                        source = "youtube"
                        loading(number, source)
                        added, repeated, name = _from_youtube(song, folder, library, import_files, deadline, error)
                paths += added
                skipped += repeated
                state = "done" if added else "repeated"
                if done is not None:
                    # A repeated song was already there under (nearly) the same name.
                    done[song["original"]] = added[0] if added else f"{folder}/{name}"
            except SetupError:
                raise
            except LinkError as error:
                reason = str(error)
            except Exception:
                log.exception("spotify song failed")
                reason = "No se pudo descargar."
        if reason:
            unmatched.append({"title": song["original"], "reason": reason})
            listed[number - 1].update(state="missing", source=None, reason=reason)
        else:
            listed[number - 1].update(state=state, source=source)
        progress(number)
    if done is not None:
        # Where each missing song goes among the files of the folder: after the closest earlier one that is there.
        missing, previous = iter(unmatched), None
        for song, entry in zip(songs, listed):
            path = done.get(song["original"])
            if path and (Path(library) / path).is_file():
                previous = path
            elif entry["state"] == "missing" and previous:
                next(missing)["after"] = previous
            elif entry["state"] == "missing":
                next(missing)
    progress(len(songs), status="done")
    result = {"paths": paths, "done": done, "unmatched": unmatched, "partial": partial}
    if done is not None and not partial:  # with only part of the list, nothing can be called removed
        listed = {song["original"] for song in songs}
        present = {done[key] for key in listed & done.keys()}
        result["removed"] = sorted({path.rsplit("/", 1)[1] for key, path in done.items()
                                    if key not in listed and path not in present and (Path(library) / path).is_file()})
    return result
