"""Import app.py once against a throwaway base directory (no real library, tokens or .env)."""
import os
import tempfile
from pathlib import Path

_tmp = tempfile.TemporaryDirectory()
os.environ["WAVE_BASE_DIR"] = _tmp.name
os.environ.pop("WAVE_AUTH_ENFORCE", None)
os.environ.pop("REMOTE_TOKEN", None)
os.environ["WAVE_SYNC_BACKGROUND"] = "0"

import app as wave_app  # noqa: E402

BASE = Path(_tmp.name).resolve()
LIBRARY = BASE / "downloads"
