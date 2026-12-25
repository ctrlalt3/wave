"""Servidor Flask real de Wave en un subproceso con datos temporales (nunca la biblioteca ni los tokens del usuario)."""
import json
import os
import re
import socket
import subprocess
import sys
import time
import wave as wavelib
from pathlib import Path

import pytest
import requests

REPO = Path(__file__).resolve().parents[4]
REPO_PY = REPO / ".venv" / "bin" / "python"
REMOTE_TOKEN = "test-remote-token-not-real"
SEED = {"Alfa": ["uno.wav", "dos.wav"], "Beta": ["tres.wav"]}


def make_wav(path, seconds=1.5, freq=440):
    import math
    import struct
    rate = 8000
    with wavelib.open(str(path), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(rate)
        w.writeframes(b"".join(struct.pack("<h", int(8000 * math.sin(2 * math.pi * freq * i / rate))) for i in range(int(rate * seconds))))


def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


class WaveServer:
    def __init__(self, base):
        self.base = Path(base)
        self.port = free_port()
        self.url = f"http://127.0.0.1:{self.port}"
        self.env = {**os.environ, "WAVE_BASE_DIR": str(self.base), "WAVE_LIBRARY_DB": str(self.base / "library.db"),
                    "WAVE_AUTH_DB": str(self.base / "wave_auth.db"), "WAVE_AUTH_ENFORCE": "1", "WAVE_SYNC_BACKGROUND": "0",
                    "REMOTE_TOKEN": REMOTE_TOKEN, "HOME": str(self.base / "home")}
        (self.base / "home").mkdir()
        n = 0
        for folder, files in SEED.items():
            (self.base / "downloads" / folder).mkdir(parents=True, exist_ok=True)
            for f in files:  # contenido distinto en cada archivo: la biblioteca identifica pistas por SHA-256
                make_wav(self.base / "downloads" / folder / f, freq=300 + 90 * n)
                n += 1
        self.proc = None

    def index_library(self):
        """Lo que haría el worker de fondo (desactivado en el test): escanea y calcula hashes de los WAV sembrados."""
        code = ("import library_db, pathlib, os; b = pathlib.Path(os.environ['WAVE_BASE_DIR']); library_db.init_db(os.environ['WAVE_LIBRARY_DB']); "
                "library_db.run_cycle(os.environ['WAVE_LIBRARY_DB'], b / 'downloads', settle=0)")
        subprocess.run([str(REPO_PY), "-c", code], cwd=REPO, env=self.env, check=True, capture_output=True)

    def start(self):
        self.index_library()
        code = f"import app; app.app.run(host='127.0.0.1', port={self.port}, threaded=True)"
        self.proc = subprocess.Popen([str(REPO_PY), "-c", code], cwd=REPO, env=self.env,
                                     stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        for _ in range(100):
            try:
                if requests.get(self.url + "/api/health", timeout=1).ok:
                    return
            except requests.RequestException:
                time.sleep(0.2)
        raise RuntimeError("el Flask temporal no arrancó")

    def stop(self):
        if self.proc:
            self.proc.terminate()
            self.proc.wait(10)

    def new_code(self):
        """Código de enrolamiento por el camino real: `python3 auth.py new-code` sobre la DB temporal."""
        out = subprocess.run([str(REPO_PY), "auth.py", "new-code"], cwd=REPO, env=self.env, capture_output=True, text=True, check=True).stdout
        return re.match(r"([A-Z0-9]{8})", out).group(1)


@pytest.fixture(scope="session")
def wave_server(tmp_path_factory):
    if not REPO_PY.exists():
        pytest.fail(f"Falta {REPO_PY} (el venv del repo con Flask)")
    srv = WaveServer(tmp_path_factory.mktemp("wave-server"))
    srv.start()
    yield srv
    srv.stop()


@pytest.fixture
def cfg(tmp_path, monkeypatch, wave_server):
    """Config de la CLI aislada: directorio temporal, sin token, apuntando al servidor temporal."""
    d = tmp_path / "cfg"
    monkeypatch.setenv("CLI_ANYTHING_WAVE_CONFIG_DIR", str(d))
    monkeypatch.setenv("WAVE_URL", wave_server.url)
    monkeypatch.delenv("WAVE_TOKEN", raising=False)
    monkeypatch.setenv("WAVE_REMOTE_TOKEN", REMOTE_TOKEN)
    return d


def _enroll(server):
    r = requests.post(server.url + "/api/auth/enroll", json={"code": server.new_code(), "name": "pytest"})
    assert r.status_code == 201
    return r.json()["token"], r.json()["deviceId"]


@pytest.fixture(scope="session")
def session_device(wave_server):
    """Un solo enrolamiento por sesión: el servidor limita /api/auth/enroll a 10 intentos por minuto."""
    return _enroll(wave_server)


@pytest.fixture
def enrolled(cfg, wave_server, session_device):
    """Config de la CLI con un dispositivo enrolado de verdad (código → token)."""
    from cli_anything.wave.core import config
    config.set_enrollment(wave_server.url, *session_device)
    return session_device[0]


@pytest.fixture
def fresh_enrolled(cfg, wave_server):
    """Dispositivo propio para tests que lo revocan."""
    from cli_anything.wave.core import config
    token, device_id = _enroll(wave_server)
    config.set_enrollment(wave_server.url, token, device_id)
    return token


def run_json(args, expect=0):
    """Ejecuta la CLI en proceso con --json y devuelve (resultado click, JSON)."""
    from click.testing import CliRunner
    from cli_anything.wave.wave_cli import cli
    res = CliRunner().invoke(cli, ["--json", *args], catch_exceptions=False)
    assert res.exit_code == expect, res.output
    try:
        return res, json.loads(res.output)
    except ValueError:
        pytest.fail("salida no JSON: " + res.output)
