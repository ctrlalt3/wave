"""Per-device token auth for the Wave server (SQLite, hashed tokens, one-time enrollment codes).

CLI: python3 auth.py new-code
"""
import contextlib
import hashlib
import hmac
import logging
import os
import secrets
import sqlite3
import sys
import threading
import time
import uuid
from collections import defaultdict, deque
from pathlib import Path

from flask import g, jsonify, request

CODE_TTL = 600
CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
log = logging.getLogger("wave.auth")

SCHEMA = """
CREATE TABLE IF NOT EXISTS devices(
  id TEXT PRIMARY KEY, name TEXT NOT NULL, token_hash TEXT NOT NULL UNIQUE,
  created REAL NOT NULL, last_used REAL, revoked INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS codes(
  code_hash TEXT PRIMARY KEY, created REAL NOT NULL, expires REAL NOT NULL,
  created_by TEXT, used_by TEXT);
"""


def _h(value):
    return hashlib.sha256(value.encode()).hexdigest()


class AuthStore:
    def __init__(self, path):
        self.path = str(path)
        with self._db() as db:
            db.executescript(SCHEMA)

    @contextlib.contextmanager
    def _db(self):
        db = sqlite3.connect(self.path, timeout=10)
        try:
            with db:
                yield db
        finally:
            db.close()

    def new_code(self, created_by=None, now=None):
        now = time.time() if now is None else now
        code = "".join(secrets.choice(CODE_ALPHABET) for _ in range(8))
        with self._db() as db:
            db.execute("INSERT INTO codes VALUES(?,?,?,?,NULL)", (_h(code), now, now + CODE_TTL, created_by))
        return code

    def enroll(self, code, name, now=None):
        """Consume a code atomically; return (device_id, token) or None."""
        now = time.time() if now is None else now
        code = (code or "").strip().upper()
        token = secrets.token_urlsafe(32)
        device_id = uuid.uuid4().hex
        with self._db() as db:
            used = db.execute("UPDATE codes SET used_by=? WHERE code_hash=? AND used_by IS NULL AND expires>=?",
                              (device_id, _h(code), now))
            if used.rowcount != 1:
                return None
            db.execute("INSERT INTO devices VALUES(?,?,?,?,NULL,0)",
                       (device_id, (name or "device")[:80], _h(token), now))
        return device_id, token

    def verify(self, token, now=None):
        """Return device id for a valid, non-revoked token, else None."""
        if not token:
            return None
        digest = _h(token)
        with self._db() as db:
            row = db.execute("SELECT id, token_hash, revoked FROM devices WHERE token_hash=?", (digest,)).fetchone()
            if not row or not hmac.compare_digest(row[1], digest) or row[2]:
                return None
            db.execute("UPDATE devices SET last_used=? WHERE id=?", (time.time() if now is None else now, row[0]))
            return row[0]

    def revoke(self, device_id):
        with self._db() as db:
            return db.execute("UPDATE devices SET revoked=1 WHERE id=?", (device_id,)).rowcount == 1

    def devices(self):
        with self._db() as db:
            rows = db.execute("SELECT id,name,created,last_used,revoked FROM devices ORDER BY created").fetchall()
        return [dict(id=r[0], name=r[1], created=r[2], lastUsed=r[3], revoked=bool(r[4])) for r in rows]


def bearer_token():
    header = request.headers.get("Authorization", "")
    scheme, _, value = header.partition(" ")
    if scheme.lower() == "bearer":
        return value.strip()
    # The web page: <audio> and <img> cannot send headers. SameSite=Strict keeps other sites from using it.
    return request.cookies.get("wave_device", "").strip()


def register_auth(app, base_dir, enforce=None, db_path=None, exempt=("/api/remote/play",)):
    """Install the global before_request, /api/health and /api/auth/* routes."""
    store = AuthStore(db_path or os.environ.get("WAVE_AUTH_DB") or Path(base_dir) / "wave_auth.db")
    if enforce is None:
        enforce = os.environ.get("WAVE_AUTH_ENFORCE", "0") == "1"
    state = {"enforce": enforce, "legacy_requests": 0, "legacy_clients": set()}
    lock = threading.Lock()
    attempts = defaultdict(deque)
    app.extensions["wave_auth"] = store
    app.config["WAVE_AUTH_STATE"] = state

    # /api/remote/play does its own check (REMOTE_TOKEN header); the static page and health are public.
    public = {"/", "/api/health", "/api/auth/enroll", *exempt}

    @app.before_request
    def require_device_token():
        path = request.path
        if request.method == "OPTIONS" or path in public or path.startswith("/static/"):
            return None
        token = bearer_token()
        if token:
            device = store.verify(token)
            if not device:
                return jsonify(error="unauthorized"), 401
            g.wave_device = device
            return None
        if state["enforce"] or path.startswith("/api/auth/") or path.startswith("/api/sync/"):
            return jsonify(error="unauthorized"), 401
        with lock:
            state["legacy_requests"] += 1
            if len(state["legacy_clients"]) < 1000:
                state["legacy_clients"].add(request.remote_addr or "?")
        log.warning("legacy_client %s %s %s", request.remote_addr, request.method, path)
        return None

    @app.get("/api/health")
    def health():
        with lock:
            return jsonify(ok=True, enforce=state["enforce"], legacy_clients=len(state["legacy_clients"]),
                           legacy_requests=state["legacy_requests"],
                           deprecated=["/api/like", "/api/likes", "/api/desktop/state", "/api/cloud/*"])

    @app.post("/api/auth/enroll")
    def enroll():
        now = time.time()
        caller = request.remote_addr or "?"
        with lock:
            q = attempts[caller]
            while q and q[0] < now - 60:
                q.popleft()
            if len(q) >= 10:
                return jsonify(error="rate_limited"), 429, {"Retry-After": "60"}
            q.append(now)
        data = request.get_json(silent=True) or {}
        result = store.enroll(str(data.get("code", "")), str(data.get("name", "")))
        if not result:
            return jsonify(error="invalid_code"), 400
        return jsonify(deviceId=result[0], token=result[1]), 201, {"Cache-Control": "no-store"}

    @app.post("/api/auth/codes")
    def create_code():
        return jsonify(code=store.new_code(created_by=getattr(g, 'wave_device', None)), expiresIn=CODE_TTL), 201

    @app.get("/api/auth/devices")
    def list_devices():
        return jsonify(devices=store.devices())

    @app.delete("/api/auth/devices/<device_id>")
    def revoke_device(device_id):
        if not store.revoke(device_id):
            return jsonify(error="not_found"), 404
        return jsonify(ok=True)

    return store


if __name__ == "__main__":
    if sys.argv[1:] == ["new-code"]:
        base = Path(__file__).parent
        print(AuthStore(os.environ.get("WAVE_AUTH_DB") or base / "wave_auth.db").new_code(), "(valid 10 min, single use)")
    else:
        sys.exit("usage: python3 auth.py new-code")
