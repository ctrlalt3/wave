"""Cliente HTTP de la API de Wave. Todas las escrituras pasan por aquí (nunca por SQLite)."""
from urllib.parse import quote

import requests

from cli_anything.wave.utils import wave_backend

ENROLL_HINT = "Pide un código en Wave (python3 auth.py new-code) y ejecuta: cli-anything-wave auth enroll --code CÓDIGO"


class WaveError(Exception):
    def __init__(self, code, message, status=None, hint=None):
        super().__init__(message)
        self.code, self.message, self.status, self.hint = code, message, status, hint

    def to_dict(self):
        return {k: v for k, v in dict(error=self.code, message=self.message, status=self.status, hint=self.hint).items() if v is not None}


class ServerUnreachable(WaveError):
    def __init__(self, url):
        super().__init__("server_unreachable", f"Wave no responde en {url}", hint=wave_backend.start_command())


def q(value, safe=""):
    """Escapa un segmento de ruta."""
    return quote(str(value), safe=safe)


class WaveClient:
    def __init__(self, url, token=None, remote_token=None, timeout=15):
        self.url, self.token, self.remote_token, self.timeout = url.rstrip("/"), token, remote_token, timeout

    def headers(self, remote=False):
        h = {}
        if self.token:
            h["Authorization"] = "Bearer " + self.token
        if remote and self.remote_token:
            h["X-Remote-Token"] = self.remote_token
        return h

    def request(self, method, path, *, params=None, body=None, remote=False, dry_run=False, auth=True):
        if dry_run:  # nunca incluye cabeceras ni token
            return {"dry_run": True, "method": method, "url": self.url + path, "params": params or None, "body": body}
        headers = self.headers(remote) if auth or remote else {}
        try:
            r = requests.request(method, self.url + path, params=params, json=body, headers=headers, timeout=self.timeout)
        except requests.ConnectionError:
            raise ServerUnreachable(self.url) from None
        except requests.Timeout:
            raise WaveError("timeout", f"Wave no contestó en {self.timeout}s ({method} {path})") from None
        try:
            data = r.json()
        except ValueError:
            data = None
        if r.status_code >= 400:
            code = (data or {}).get("error") if isinstance(data, dict) else None
            if r.status_code == 401:
                raise WaveError("unauthorized", "El servidor rechazó el token (o falta)", 401, ENROLL_HINT)
            if r.status_code == 429:
                raise WaveError("rate_limited", "Demasiadas peticiones; espera un minuto", 429)
            raise WaveError(str(code or f"http_{r.status_code}"), f"{method} {path} → {r.status_code}" + (f": {code}" if code else ""), r.status_code)
        return data if data is not None else {"text": r.text}

    def get(self, path, **kw):
        return self.request("GET", path, **kw)

    def post(self, path, body=None, **kw):
        return self.request("POST", path, body=body if body is not None else {}, **kw)

    def put(self, path, body, **kw):
        return self.request("PUT", path, body=body, **kw)

    def patch(self, path, body, **kw):
        return self.request("PATCH", path, body=body, **kw)

    def delete(self, path, **kw):
        return self.request("DELETE", path, **kw)
