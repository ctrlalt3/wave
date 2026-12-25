"""URL base y token de dispositivo: entorno > config.json (0600). El token nunca se imprime."""
import json
import os
from pathlib import Path

DEFAULT_URL = "http://127.0.0.1:5002"


def config_dir():
    return Path(os.environ.get("CLI_ANYTHING_WAVE_CONFIG_DIR") or Path.home() / ".config" / "cli-anything-wave")


def config_path():
    return config_dir() / "config.json"


def load():
    try:
        data = json.loads(config_path().read_text())
        return data if isinstance(data, dict) else {}
    except (OSError, ValueError):
        return {}


def save(cfg):
    d = config_dir()
    d.mkdir(parents=True, exist_ok=True)
    os.chmod(d, 0o700)
    path = config_path()
    tmp = path.with_name(path.name + ".tmp")
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w") as f:
        json.dump(cfg, f, indent=1)
    os.chmod(tmp, 0o600)
    os.replace(tmp, path)
    return path


def resolve_url(flag=None):
    return (flag or os.environ.get("WAVE_URL") or load().get("url") or DEFAULT_URL).rstrip("/")


def resolve_token():
    """Return (token, source) with source in env|config|None."""
    if os.environ.get("WAVE_TOKEN"):
        return os.environ["WAVE_TOKEN"].strip(), "env"
    token = load().get("token")
    return (token, "config") if token else (None, None)


def set_enrollment(url, token, device_id):
    cfg = load()
    cfg.update(url=url, token=token, device_id=device_id)
    return save(cfg)


def clear_token():
    cfg = load()
    had = bool(cfg.pop("token", None))
    cfg.pop("device_id", None)
    if had:
        save(cfg)
    return had
