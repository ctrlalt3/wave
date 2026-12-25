"""E2E contra el Flask real temporal: enrolar, explorar, playlists, likes, fuentes, sesión, party y la CLI instalada."""
import json
import os
import shutil
import stat
import subprocess
import sys
import uuid

import pytest
import requests

from cli_anything.wave.core import config
from conftest import REMOTE_TOKEN, SEED, run_json


def uniq(prefix):
    return f"{prefix}-{uuid.uuid4().hex[:6]}"


def all_tracks():
    return sorted(f"{d}/{f}" for d, fs in SEED.items() for f in fs)


# ── 1. enrolamiento ──────────────────────────────────────────────────────
class TestEnroll:
    def test_enroll_flow(self, cfg, wave_server):
        _, data = run_json(["auth", "enroll", "--code", wave_server.new_code(), "--name", "e2e"])
        assert data["enrolled"] is True and "token" not in json.dumps(data)
        path = config.config_path()
        assert stat.S_IMODE(path.stat().st_mode) == 0o600
        token = config.load()["token"]
        assert len(token) >= 40
        # el token guardado funciona de verdad contra el servidor
        assert requests.get(wave_server.url + "/api/folders", headers={"Authorization": "Bearer " + token}).status_code == 200
        _, st = run_json(["auth", "status"])
        assert st["authenticated"] is True and st["token_source"] == "config"
        assert token not in json.dumps(st)

    def test_code_is_single_use_and_dry_run_keeps_it(self, cfg, wave_server):
        code = wave_server.new_code()
        run_json(["auth", "enroll", "--code", code, "--dry-run"])
        assert not config.load().get("token")
        run_json(["auth", "enroll", "--code", code])
        assert config.load()["token"]
        _, err = run_json(["auth", "enroll", "--code", code], expect=1)
        assert err["error"] == "invalid_code"

    def test_commands_need_token(self, cfg):
        _, err = run_json(["folders", "list"], expect=1)
        assert err["error"] == "unauthorized" and "enroll" in err["hint"]

    def test_revoked_device_is_rejected(self, fresh_enrolled, wave_server):
        _, devs = run_json(["auth", "devices"])
        me = config.load()["device_id"]
        assert any(d["id"] == me for d in devs["devices"])
        _, code = run_json(["auth", "new-code"])
        assert len(code["code"]) == 8
        run_json(["auth", "revoke", me])
        _, err = run_json(["folders", "list"], expect=1)
        assert err["error"] == "unauthorized"
        _, st = run_json(["auth", "status"])
        assert st["authenticated"] is False

    def test_logout_removes_token(self, enrolled):
        _, out = run_json(["auth", "logout"])
        assert out["removed"] is True and "token" not in config.load()
        _, st = run_json(["auth", "status"])
        assert st["has_token"] is False

    def test_wave_token_env_overrides_config(self, enrolled, monkeypatch):
        monkeypatch.setenv("WAVE_TOKEN", "invalido")
        _, err = run_json(["folders", "list"], expect=1)
        assert err["error"] == "unauthorized"


# ── 2. biblioteca ────────────────────────────────────────────────────────
class TestLibrary:
    def test_folders_and_tracks(self, enrolled):
        _, folders = run_json(["folders", "list"])
        counts = {f["name"]: f["count"] for f in folders}
        assert counts["Alfa"] == 2 and counts["Beta"] == 1
        _, tracks = run_json(["folders", "tracks", "Alfa"])
        assert sorted(t["relPath"] for t in tracks) == ["Alfa/dos.wav", "Alfa/uno.wav"]
        assert all("duration" in t and t["has_art"] is False for t in tracks)  # la API solo lee ID3 de MP3: WAV → 0

    def test_unknown_folder(self, enrolled):
        _, err = run_json(["folders", "tracks", "NoExiste"], expect=1)
        assert err["status"] == 404

    def test_library_all_and_sizes_match_disk(self, enrolled, wave_server):
        _, lib = run_json(["library", "all"])
        assert lib["total"] == 3
        for t in lib["tracks"]:
            assert t["size"] == (wave_server.base / "downloads" / t["folder"] / t["filename"]).stat().st_size

    def test_index_by_hash_and_type_filter(self, enrolled):
        _, idx = run_json(["library", "index"])
        assert idx["types"]["wav"]["count"] == 3
        paths = sorted(p for t in idx["tracks"] for p in t["paths"])
        assert paths == all_tracks()
        assert all(len(t["sha256"]) == 64 for t in idx["tracks"])
        _, none = run_json(["library", "index", "--type", "flac"])
        assert none["tracks"] == []

    def test_changes_cursor(self, enrolled):
        _, ch = run_json(["library", "changes", "--limit", "1000"])
        assert "changes" in ch and "next" in ch

    def test_metadata_get_and_batch(self, enrolled):
        _, m = run_json(["metadata", "get", "Alfa/uno.wav"])
        assert m["has_art"] is False and m["play_count"] == 0
        _, b = run_json(["metadata", "batch", "Alfa/uno.wav", "Beta/tres.wav", "Nada/no.wav"])
        assert set(b) == {"Alfa/uno.wav", "Beta/tres.wav"}

    def test_db_stats_reads_sqlite_read_only(self, enrolled, wave_server):
        _, s = run_json(["library", "db-stats", "--db", str(wave_server.base / "library.db")])
        assert s["tracks"] >= 0 and s["db"].endswith("library.db")

    def test_likes_and_plays(self, enrolled):
        track = "Alfa/dos.wav"
        _, plan = run_json(["library", "like", track, "--dry-run"])
        assert plan["dry_run"]
        _, likes = run_json(["library", "likes"])
        assert track not in likes
        _, res = run_json(["library", "like", track])
        assert res["liked"] is True
        _, likes = run_json(["library", "likes"])
        assert likes.get(track) is True
        run_json(["library", "like", track, "--unlike"])
        _, likes = run_json(["library", "likes"])
        assert track not in likes
        before = run_json(["library", "stats"])[1].get("Beta/tres.wav", {}).get("count", 0)
        run_json(["library", "played", "Beta/tres.wav"])
        assert run_json(["library", "stats"])[1]["Beta/tres.wav"]["count"] == before + 1


# ── 3. playlists ─────────────────────────────────────────────────────────
class TestPlaylists:
    def test_full_lifecycle(self, enrolled):
        user, name = uniq("user"), uniq("Mi lista")
        u = ["--user", user]
        _, created = run_json(["playlists", "create", name, "--track", "Alfa/uno.wav", *u])
        pid = created["id"]
        _, lst = run_json(["playlists", "list", *u])
        assert [(p["id"], p["count"]) for p in lst] == [(pid, 1)]
        run_json(["playlists", "add", pid, "Alfa/uno.wav", "Beta/tres.wav", *u])  # uno no se duplica
        _, shown = run_json(["playlists", "show", pid, *u])
        assert shown["tracks"] == ["Alfa/uno.wav", "Beta/tres.wav"] and shown["name"] == name
        run_json(["playlists", "remove", pid, "Alfa/uno.wav", *u])
        assert run_json(["playlists", "show", pid, *u])[1]["tracks"] == ["Beta/tres.wav"]
        run_json(["playlists", "rename", pid, "Otro nombre", *u])
        assert run_json(["playlists", "show", pid, *u])[1]["name"] == "Otro nombre"
        run_json(["playlists", "set-tracks", pid, "--track", "Beta/tres.wav", "--track", "Alfa/dos.wav", *u])
        assert run_json(["playlists", "show", pid, *u])[1]["tracks"] == ["Beta/tres.wav", "Alfa/dos.wav"]
        run_json(["playlists", "delete", pid, "--dry-run", *u])
        assert len(run_json(["playlists", "list", *u])[1]) == 1  # dry-run no borra
        run_json(["playlists", "delete", pid, *u])
        assert run_json(["playlists", "list", *u])[1] == []
        _, err = run_json(["playlists", "show", pid, *u], expect=1)
        assert err["status"] == 404

    def test_dry_run_create_leaves_nothing(self, enrolled):
        user = uniq("user")
        run_json(["playlists", "create", "Fantasma", "--dry-run", "--user", user])
        assert run_json(["playlists", "list", "--user", user])[1] == []

    def test_create_requires_name(self, enrolled):
        _, err = run_json(["playlists", "create", "  ", "--user", uniq("u")], expect=1)
        assert err["status"] == 400


# ── 4. fuentes y descargas (sin red) ─────────────────────────────────────
class TestSourcesAndDownloads:
    def test_source_lifecycle(self, enrolled):
        url = "https://soundcloud.com/artista/sets/lista"
        run_json(["sources", "add", "Alfa", url])
        _, lst = run_json(["sources", "list"])
        alfa = next(s for s in lst if s["folder"] == "Alfa")
        assert alfa["count"] == 2 and url in json.dumps(alfa)
        _, upd = run_json(["sources", "set", "Alfa", "--interval", "90", "--pause"])
        assert json.dumps(upd).count("90") >= 1
        run_json(["sources", "remove", "Alfa"])
        alfa = next(s for s in run_json(["sources", "list"])[1] if s["folder"] == "Alfa")
        assert url not in json.dumps(alfa)
        _, ch = run_json(["sources", "changes"])
        assert "changes" in ch and "failing" in ch

    def test_source_rejects_non_soundcloud(self, enrolled):
        _, err = run_json(["sources", "add", "Alfa", "https://example.com/x"], expect=1)
        assert err["error"] == "invalid_soundcloud_url"

    def test_source_unknown_folder(self, enrolled):
        _, err = run_json(["sources", "add", "NoExiste", "https://soundcloud.com/a/sets/b"], expect=1)
        assert err["error"] == "folder_not_found"

    def test_invalid_interval(self, enrolled):
        _, err = run_json(["sources", "set", "Alfa", "--interval", "0"], expect=1)
        assert err["status"] == 400

    def test_download_rejects_bad_url_without_network(self, enrolled):
        _, err = run_json(["download", "start", "https://example.com/no-es-soundcloud"], expect=1)
        assert err["status"] == 400

    def test_download_info_counts_existing(self, enrolled):
        _, info = run_json(["download", "info", "https://soundcloud.com/a/b", "--folder", "Alfa"])
        assert info["existing"] == 2

    def test_unknown_job(self, enrolled):
        _, err = run_json(["jobs", "status", str(uuid.uuid4())], expect=1)
        assert err["status"] == 404

    def test_download_dry_run(self, enrolled):
        _, plan = run_json(["download", "start", "https://soundcloud.com/a/b", "--folder", "X", "--dry-run"])
        assert plan["body"] == {"url": "https://soundcloud.com/a/b", "folder": "X"}


# ── 5. sesión, remote, party, events ─────────────────────────────────────
class TestSessionRemoteParty:
    def test_session_folder_listing_history(self, enrolled, wave_server):
        name = uniq("sesion/viernes")
        _, made = run_json(["sessions", "mkdir", name])
        assert made["path"] == name and (wave_server.base / "downloads" / name).is_dir()
        _, lst = run_json(["sessions", "list"])
        assert name in lst["folders"]
        _, hist = run_json(["sessions", "history"])
        assert "events" in hist
        _, err = run_json(["sessions", "mkdir", "fuera/de/sesion"], expect=1)
        assert err["error"] == "bad_path"

    def test_session_restore_unknown_event(self, enrolled):
        _, err = run_json(["sessions", "restore", "999999"], expect=1)
        assert err["status"] == 404

    def test_remote_play_and_poll(self, enrolled):
        before = run_json(["remote", "poll"])[1]["seq"]
        _, ok = run_json(["remote", "play", "Alfa/uno.wav"])
        assert ok["seq"] == before + 1
        _, polled = run_json(["remote", "poll", "--since", str(before)])
        assert polled["changed"] is True and polled["filename"] == "uno.wav"

    def test_remote_play_wrong_token(self, enrolled, monkeypatch):
        monkeypatch.setenv("WAVE_REMOTE_TOKEN", "mal")
        _, err = run_json(["remote", "play", "Alfa/uno.wav"], expect=1)
        assert err["status"] in (401, 403)

    def test_party_roundtrip(self, enrolled):
        _, room = run_json(["party", "create"])
        code, host = room["code"], room["host_id"]
        run_json(["party", "announce", code, "--host-id", host, "--name", "DJ Pytest", "--track-name", "uno"])
        run_json(["party", "sync", code, "--host-id", host, "--track-url", "/music/Alfa/uno.wav", "--playing"])
        _, state = run_json(["party", "poll", code, "--client-id", "invitado"])
        assert state["playing"] is True and state["track_url"] == "/music/Alfa/uno.wav" and state["members"] == 2
        _, active = run_json(["party", "active"])
        assert any(r["code"] == code and r["host_name"] == "DJ Pytest" for r in active["rooms"])
        run_json(["party", "set-mode", code, "--host-id", host, "--mode", "all"])
        assert run_json(["party", "poll", code])[1]["mode"] == "all"
        _, nothost = run_json(["party", "set-mode", code, "--host-id", "otro", "--mode", "x"], expect=1)
        assert nothost["status"] == 403
        run_json(["party", "leave", code, "--host-id", host])
        _, gone = run_json(["party", "poll", code], expect=1)
        assert gone["status"] == 404

    def test_events_disabled(self, enrolled):
        assert run_json(["events", "status"])[1] == {"status": "disabled"}


# ── 6. servidor ──────────────────────────────────────────────────────────
class TestServer:
    def test_status_ok(self, enrolled, wave_server):
        _, st = run_json(["server", "status"])
        assert st["reachable"] and st["enforce"] is True and st["authenticated"] is True and st["url"] == wave_server.url

    def test_status_without_token(self, cfg):
        _, st = run_json(["server", "status"])
        assert st["authenticated"] is None

    def test_down_server_gives_start_command(self, cfg, monkeypatch):
        monkeypatch.setenv("WAVE_URL", "http://127.0.0.1:1")
        _, err = run_json(["server", "status"], expect=1)
        assert err["error"] == "server_unreachable" and "app.py" in err["hint"]


# ── 7. CLI instalada (subproceso) ────────────────────────────────────────
def _resolve_cli(name):
    """Comando instalado; con CLI_ANYTHING_FORCE_INSTALLED=1 es obligatorio (si no, cae a python -m)."""
    force = os.environ.get("CLI_ANYTHING_FORCE_INSTALLED", "").strip() == "1"
    path = shutil.which(name)
    if path:
        print(f"[_resolve_cli] Using installed command: {path}")
        return [path]
    if force:
        raise RuntimeError(f"{name} not found in PATH. Install with: uv tool install --editable agent-harness")
    module = name.replace("cli-anything-", "cli_anything.") + "." + name.split("-")[-1] + "_cli"
    print(f"[_resolve_cli] Falling back to: {sys.executable} -m {module}")
    return [sys.executable, "-m", module]


class TestCLISubprocess:
    CLI_BASE = _resolve_cli("cli-anything-wave")

    def run(self, args, env=None, check=True):
        r = subprocess.run(self.CLI_BASE + args, capture_output=True, text=True, env=env, stdin=subprocess.DEVNULL)
        if check:
            assert r.returncode == 0, r.stdout + r.stderr
        return r

    @pytest.fixture
    def env(self, cfg, wave_server):
        return {**os.environ, "CLI_ANYTHING_WAVE_CONFIG_DIR": str(cfg), "WAVE_URL": wave_server.url}

    def test_help(self):
        r = self.run(["--help"])
        assert "playlists" in r.stdout and "Usage" in r.stdout

    def test_server_status_json(self, env):
        data = json.loads(self.run(["--json", "server", "status"], env).stdout)
        assert data["reachable"] is True

    def test_down_server_exit_code_and_hint(self, env):
        env["WAVE_URL"] = "http://127.0.0.1:1"
        r = self.run(["server", "status"], env, check=False)
        assert r.returncode == 1 and "app.py" in r.stderr

    def test_workflow_enroll_playlist_never_prints_token(self, env, wave_server):
        out = self.run(["--json", "auth", "enroll", "--code", wave_server.new_code(), "--name", "subproc"], env)
        token = json.loads((config_file := os.path.join(env["CLI_ANYTHING_WAVE_CONFIG_DIR"], "config.json")) and open(config_file).read())["token"]
        assert token not in out.stdout + out.stderr
        user, name = uniq("sub"), uniq("Subproceso")
        made = json.loads(self.run(["--json", "playlists", "create", name, "--track", "Alfa/uno.wav", "--user", user], env).stdout)
        shown = self.run(["--json", "playlists", "show", made["id"], "--user", user], env)
        assert json.loads(shown.stdout)["tracks"] == ["Alfa/uno.wav"] and token not in shown.stdout
        self.run(["--json", "playlists", "delete", made["id"], "--user", user], env)
        assert json.loads(self.run(["--json", "playlists", "list", "--user", user], env).stdout) == []
        status = self.run(["auth", "status"], env)
        assert token not in status.stdout + status.stderr

    def test_repl_is_default_and_quits(self, env):
        r = subprocess.run(self.CLI_BASE, input="help\nquit\n", capture_output=True, text=True, env=env, timeout=30)
        assert r.returncode == 0 and "playlists" in r.stdout
