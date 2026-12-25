"""Tests unitarios: config, cliente HTTP, SQLite de solo lectura, backend y CLI (Flask real temporal para lo que toca red)."""
import json
import os
import sqlite3
import stat

import pytest
from click.testing import CliRunner

from cli_anything.wave.core import config, db as librarydb
from cli_anything.wave.core.client import ServerUnreachable, WaveClient, WaveError
from cli_anything.wave.utils import wave_backend
from cli_anything.wave.wave_cli import cli
from conftest import run_json


@pytest.fixture
def conf(tmp_path, monkeypatch):
    monkeypatch.setenv("CLI_ANYTHING_WAVE_CONFIG_DIR", str(tmp_path / "c"))
    for v in ("WAVE_URL", "WAVE_TOKEN"):
        monkeypatch.delenv(v, raising=False)
    return tmp_path / "c"


# ── config ───────────────────────────────────────────────────────────────
class TestConfig:
    def test_defaults(self, conf):
        assert config.resolve_url() == "http://127.0.0.1:5002"
        assert config.resolve_token() == (None, None)

    def test_url_precedence(self, conf, monkeypatch):
        config.save({"url": "http://cfg:1/"})
        assert config.resolve_url() == "http://cfg:1"
        monkeypatch.setenv("WAVE_URL", "http://env:2")
        assert config.resolve_url() == "http://env:2"
        assert config.resolve_url("http://flag:3/") == "http://flag:3"

    def test_token_precedence(self, conf, monkeypatch):
        config.set_enrollment("http://x", "from-config", "dev1")
        assert config.resolve_token() == ("from-config", "config")
        monkeypatch.setenv("WAVE_TOKEN", "from-env")
        assert config.resolve_token() == ("from-env", "env")

    def test_permissions(self, conf):
        path = config.set_enrollment("http://x", "t", "d")
        assert stat.S_IMODE(path.stat().st_mode) == 0o600
        assert stat.S_IMODE(conf.stat().st_mode) == 0o700

    def test_clear_token_keeps_url(self, conf):
        config.set_enrollment("http://x", "t", "d")
        assert config.clear_token() is True
        assert config.load() == {"url": "http://x"}
        assert config.clear_token() is False

    def test_corrupt_config_is_empty(self, conf):
        conf.mkdir(parents=True)
        (conf / "config.json").write_text("{no json")
        assert config.load() == {}

    def test_non_dict_config_is_empty(self, conf):
        conf.mkdir(parents=True)
        (conf / "config.json").write_text("[1]")
        assert config.load() == {}

    def test_save_leaves_no_tmp(self, conf):
        config.save({"a": 1})
        assert [p.name for p in conf.iterdir()] == ["config.json"]


# ── cliente ──────────────────────────────────────────────────────────────
class TestClient:
    def test_headers_bearer_and_remote(self):
        c = WaveClient("http://x", "tok", "rem")
        assert c.headers() == {"Authorization": "Bearer tok"}
        assert c.headers(remote=True)["X-Remote-Token"] == "rem"
        assert WaveClient("http://x").headers() == {}

    def test_dry_run_makes_no_request_and_hides_token(self):
        c = WaveClient("http://127.0.0.1:1", "SECRET-TOKEN")
        plan = c.post("/api/like", {"track": "a/b.mp3"}, dry_run=True)
        assert plan["dry_run"] and plan["method"] == "POST" and plan["body"] == {"track": "a/b.mp3"}
        assert "SECRET-TOKEN" not in json.dumps(plan)

    def test_unreachable_has_start_command(self):
        with pytest.raises(ServerUnreachable) as e:
            WaveClient("http://127.0.0.1:1").get("/api/health")
        assert "app.py" in e.value.hint and e.value.code == "server_unreachable"

    def test_error_dict_omits_none(self):
        assert WaveError("x", "m").to_dict() == {"error": "x", "message": "m"}

    def test_401_without_token(self, wave_server):
        with pytest.raises(WaveError) as e:
            WaveClient(wave_server.url).get("/api/folders")
        assert e.value.code == "unauthorized" and e.value.status == 401 and "enroll" in e.value.hint

    def test_bad_token_is_401_and_not_leaked(self, wave_server):
        with pytest.raises(WaveError) as e:
            WaveClient(wave_server.url, "BAD-TOKEN-123").get("/api/folders")
        assert "BAD-TOKEN-123" not in str(e.value.to_dict())

    def test_404_maps_server_error(self, wave_server, enrolled):
        c = WaveClient(wave_server.url, config.resolve_token()[0])
        with pytest.raises(WaveError) as e:
            c.get("/api/playlists/default/no-existe")
        assert e.value.status == 404 and e.value.code == "Not found"

    def test_400_enroll_invalid_code(self, wave_server):
        with pytest.raises(WaveError) as e:
            WaveClient(wave_server.url).post("/api/auth/enroll", {"code": "ZZZZZZZZ", "name": "x"}, auth=False)
        assert e.value.code == "invalid_code"

    def test_health_is_public(self, wave_server):
        assert WaveClient(wave_server.url).get("/api/health")["ok"] is True

    def test_non_json_body(self, wave_server):
        res = WaveClient(wave_server.url).get("/", auth=False)
        assert set(res) == {"text"} and "<" in res["text"]


# ── SQLite solo lectura ──────────────────────────────────────────────────
class TestDb:
    def make(self, path):
        d = sqlite3.connect(path)
        d.executescript("""CREATE TABLE tracks(id TEXT, size INT, mtime_ns INT, duration REAL, deleted_at REAL);
        CREATE TABLE track_paths(path_nfc TEXT, track_id TEXT, size INT);
        CREATE TABLE changes(seq INTEGER PRIMARY KEY, entity TEXT);
        INSERT INTO tracks VALUES('a',10,0,1,NULL),('b',5,0,1,1.0);
        INSERT INTO track_paths VALUES('x/a.wav','a',10);
        INSERT INTO changes(entity) VALUES('t'),('t');""")
        d.commit(); d.close()

    def test_stats(self, tmp_path):
        self.make(tmp_path / "l.db")
        s = librarydb.stats(tmp_path / "l.db")
        assert (s["tracks"], s["deleted_tracks"], s["paths"], s["total_bytes"], s["last_change_seq"]) == (1, 1, 1, 10, 2)

    def test_missing_db(self, tmp_path):
        with pytest.raises(FileNotFoundError):
            librarydb.stats(tmp_path / "nope.db")

    def test_connection_is_read_only(self, tmp_path):
        self.make(tmp_path / "l.db")
        db = sqlite3.connect(f"file:{tmp_path / 'l.db'}?mode=ro", uri=True)
        with pytest.raises(sqlite3.OperationalError):
            db.execute("INSERT INTO changes(entity) VALUES('x')")

    def test_default_path_env(self, monkeypatch, tmp_path):
        monkeypatch.setenv("WAVE_LIBRARY_DB", str(tmp_path / "z.db"))
        assert librarydb.default_path() == tmp_path / "z.db"


# ── backend ──────────────────────────────────────────────────────────────
class TestBackend:
    def test_finds_repo(self):
        assert (wave_backend.find_repo() / "app.py").is_file()

    def test_start_command_mentions_app(self):
        cmd = wave_backend.start_command()
        assert "app.py" in cmd and "5002" in cmd

    def test_repo_env_override_invalid_falls_back(self, monkeypatch, tmp_path):
        monkeypatch.setenv("WAVE_REPO", str(tmp_path))
        assert wave_backend.find_repo() != tmp_path


# ── CLI ──────────────────────────────────────────────────────────────────
WRITES = [
    ["auth", "enroll", "--code", "ABCDEFGH", "--dry-run"],
    ["auth", "logout", "--dry-run"],
    ["auth", "new-code", "--dry-run"],
    ["auth", "revoke", "abc", "--dry-run"],
    ["library", "like", "A/x.wav", "--dry-run"],
    ["library", "played", "A/x.wav", "--dry-run"],
    ["sources", "add", "Alfa", "https://soundcloud.com/a/sets/b", "--dry-run"],
    ["sources", "set", "Alfa", "--interval", "30", "--dry-run"],
    ["sources", "remove", "Alfa", "--dry-run"],
    ["sources", "sync", "Alfa", "--dry-run"],
    ["playlists", "create", "X", "--dry-run"],
    ["playlists", "rename", "x", "Y", "--dry-run"],
    ["playlists", "set-tracks", "x", "--track", "A/x.wav", "--dry-run"],
    ["playlists", "add", "x", "A/x.wav", "--dry-run"],
    ["playlists", "remove", "x", "A/x.wav", "--dry-run"],
    ["playlists", "delete", "x", "--dry-run"],
    ["download", "start", "https://soundcloud.com/a/b", "--dry-run"],
    ["sessions", "mkdir", "sesion/x", "--dry-run"],
    ["sessions", "restore", "3", "--dry-run"],
    ["remote", "play", "A/x.wav", "--dry-run"],
    ["party", "create", "--dry-run"],
    ["party", "sync", "ABC", "--host-id", "h", "--dry-run"],
    ["party", "request", "ABC", "--dry-run"],
    ["party", "set-mode", "ABC", "--host-id", "h", "--mode", "all", "--dry-run"],
    ["party", "announce", "ABC", "--host-id", "h", "--dry-run"],
    ["party", "leave", "ABC", "--host-id", "h", "--dry-run"],
]


class TestCLI:
    def test_help_lists_groups(self):
        out = CliRunner().invoke(cli, ["--help"]).output
        for g in ("server", "auth", "folders", "library", "sources", "playlists", "download", "jobs", "metadata", "sessions", "remote", "party", "events"):
            assert g in out

    @pytest.mark.parametrize("args", WRITES, ids=lambda a: " ".join(a[:2]))
    def test_dry_run_sends_nothing(self, args, conf, monkeypatch):
        # URL cerrada: si hiciera la petición, fallaría con server_unreachable.
        monkeypatch.setenv("WAVE_URL", "http://127.0.0.1:1")
        monkeypatch.setenv("WAVE_REMOTE_TOKEN", "x")
        _, data = run_json(args)
        assert data.get("dry_run") is True

    def test_unreachable_json_error(self, conf, monkeypatch):
        monkeypatch.setenv("WAVE_URL", "http://127.0.0.1:1")
        res, data = run_json(["server", "status"], expect=1)
        assert data["error"] == "server_unreachable" and "app.py" in data["hint"]

    def test_unreachable_human_error(self, conf, monkeypatch):
        monkeypatch.setenv("WAVE_URL", "http://127.0.0.1:1")
        res = CliRunner().invoke(cli, ["folders", "list"])
        assert res.exit_code == 1 and "app.py" in res.output

    def test_auth_status_without_token(self, conf, monkeypatch):
        monkeypatch.setenv("WAVE_URL", "http://127.0.0.1:1")
        _, data = run_json(["auth", "status"])
        assert data["has_token"] is False and data["authenticated"] is None

    def test_remote_play_requires_remote_token(self, conf, monkeypatch):
        monkeypatch.delenv("WAVE_REMOTE_TOKEN", raising=False)
        monkeypatch.setenv("WAVE_URL", "http://127.0.0.1:1")
        _, data = run_json(["remote", "play", "A/x.wav"], expect=1)
        assert data["error"] == "remote_token_missing"

    def test_sources_set_needs_option(self, conf, monkeypatch):
        monkeypatch.setenv("WAVE_URL", "http://127.0.0.1:1")
        _, data = run_json(["sources", "set", "Alfa"], expect=1)
        assert data["error"] == "bad_request"

    def test_db_stats_missing_json_error(self, tmp_path):
        _, data = run_json(["library", "db-stats", "--db", str(tmp_path / "x.db")], expect=1)
        assert data["error"] == "db_unavailable"

    def test_dry_run_output_never_has_token(self, conf, monkeypatch):
        monkeypatch.setenv("WAVE_TOKEN", "TOKEN-SECRETO-XYZ")
        res, _ = run_json(["library", "like", "A/x.wav", "--dry-run"])
        assert "TOKEN-SECRETO-XYZ" not in res.output

    def test_version(self):
        assert "1.0.0" in CliRunner().invoke(cli, ["--version"]).output
