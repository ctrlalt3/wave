"""Lectura directa de library.db (SQLite en modo solo lectura). Las escrituras van siempre por la API."""
import os
import sqlite3
from pathlib import Path


def default_path():
    if os.environ.get("WAVE_LIBRARY_DB"):
        return Path(os.environ["WAVE_LIBRARY_DB"])
    from cli_anything.wave.utils.wave_backend import find_repo
    base = Path(os.environ.get("WAVE_BASE_DIR") or find_repo() or ".")
    return base / "library.db"


def stats(path=None):
    path = Path(path) if path else default_path()
    if not path.is_file():
        raise FileNotFoundError(f"No existe {path}")
    db = sqlite3.connect(f"file:{path}?mode=ro", uri=True, timeout=5)
    try:
        one = lambda sql: db.execute(sql).fetchone()[0]  # noqa: E731
        return {
            "db": str(path),
            "tracks": one("SELECT COUNT(*) FROM tracks WHERE deleted_at IS NULL"),
            "deleted_tracks": one("SELECT COUNT(*) FROM tracks WHERE deleted_at IS NOT NULL"),
            "paths": one("SELECT COUNT(*) FROM track_paths"),
            "total_bytes": one("SELECT COALESCE(SUM(size),0) FROM tracks WHERE deleted_at IS NULL"),
            "last_change_seq": one("SELECT COALESCE(MAX(seq),0) FROM changes"),
        }
    finally:
        db.close()
