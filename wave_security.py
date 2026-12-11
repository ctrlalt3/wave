"""Path and URL validation shared by the Wave server."""
import unicodedata
from pathlib import Path
from urllib.parse import urlparse

import requests

SOUNDCLOUD_HOST = "soundcloud.com"


def safe_library_path(rel, root):
    """Resolve a client-supplied relative path inside `root` or raise ValueError.

    Rejects null bytes, backslashes, empty/`.`/`..`/hidden segments and symlinks,
    normalizes to NFC and requires the resolved path to live inside `root`.
    """
    root = Path(root).resolve()
    if not isinstance(rel, str) or not rel or len(rel) > 1500 or "\x00" in rel or "\\" in rel:
        raise ValueError("Ruta no válida.")
    parts = unicodedata.normalize("NFC", rel).split("/")
    if parts and parts[-1] == "":
        parts.pop()  # tolerate one trailing slash
    if not parts or any(not p or p.startswith(".") for p in parts):
        raise ValueError("Ruta no válida.")
    candidate = root.joinpath(*parts)
    if not candidate.exists():
        # Files created on macOS may be stored decomposed (NFD).
        nfd = root.joinpath(*(unicodedata.normalize("NFD", p) for p in parts))
        if nfd.exists():
            candidate = nfd
    cur = root
    for part in candidate.relative_to(root).parts:
        cur = cur / part
        if cur.is_symlink():
            raise ValueError("Ruta no válida.")
    resolved = candidate.resolve()
    if not resolved.is_relative_to(root):
        raise ValueError("Ruta fuera de la biblioteca.")
    return resolved


def is_soundcloud_url(url):
    """True only for https URLs whose hostname is exactly a SoundCloud host."""
    try:
        parsed = urlparse(url)
        host = (parsed.hostname or "").lower()
        if parsed.scheme != "https" or parsed.port not in (None, 443):
            return False
        return host == SOUNDCLOUD_HOST or host.endswith("." + SOUNDCLOUD_HOST)
    except (ValueError, AttributeError):
        return False


def resolve_soundcloud_url(url):
    """Expand on.soundcloud.com short links, validating every hop; never leaves SoundCloud."""
    if not is_soundcloud_url(url):
        raise ValueError("URL de SoundCloud no válida.")
    if (urlparse(url).hostname or "").lower() == "on.soundcloud.com":
        for _ in range(5):
            r = requests.head(url, headers={"User-Agent": "Mozilla/5.0"}, allow_redirects=False, timeout=10)
            nxt = r.headers.get("Location") if 300 <= r.status_code < 400 else None
            if not nxt:
                break
            if not is_soundcloud_url(nxt):
                raise ValueError("Redirección no permitida.")
            url = nxt
            if (urlparse(url).hostname or "").lower() != "on.soundcloud.com":
                break
    p = urlparse(url)
    return f"https://{p.netloc}{p.path}"
