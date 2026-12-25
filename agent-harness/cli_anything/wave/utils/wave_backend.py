"""Localiza el repo de Wave (solo para dar la orden de arranque en los errores)."""
import os
from pathlib import Path


def find_repo():
    candidates = [os.environ.get("WAVE_REPO"), Path(__file__).resolve().parents[4], Path.home() / "wave"]
    for c in candidates:
        if c and (Path(c) / "app.py").is_file():
            return Path(c)
    return None


def start_command():
    repo = find_repo()
    if repo is None:
        return "Arranca Wave: python3 app.py (desde la carpeta del repo de Wave; escucha en 127.0.0.1:5002)"
    py = repo / ".venv" / "bin" / "python"
    return f"Arranca el servidor: cd {repo} && {py if py.exists() else 'python3'} app.py  (escucha en 127.0.0.1:5002)"
