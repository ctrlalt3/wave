import tempfile
import time
import unittest
from pathlib import Path

from flask import Flask, jsonify

from auth import register_auth, CODE_TTL


def make_app(enforce):
    tmp = tempfile.TemporaryDirectory()
    app = Flask(__name__)
    store = register_auth(app, Path(tmp.name), enforce=enforce)

    @app.get("/api/likes")
    def likes():
        return jsonify({})

    @app.get("/")
    def index():
        return "ok"

    return tmp, app, store


class EnrollTests(unittest.TestCase):
    def setUp(self):
        self.tmp, self.app, self.store = make_app(True)
        self.c = self.app.test_client()

    def tearDown(self):
        self.tmp.cleanup()

    def enroll(self, code, name="mac"):
        return self.c.post("/api/auth/enroll", json={"code": code, "name": name})

    def test_valid_code_returns_token_once(self):
        r = self.enroll(self.store.new_code())
        self.assertEqual(r.status_code, 201)
        token = r.json["token"]
        self.assertGreaterEqual(len(token), 40)
        h = {"Authorization": "Bearer " + token}
        self.assertEqual(self.c.get("/api/likes", headers=h).status_code, 200)

    def test_token_stored_hashed(self):
        token = self.enroll(self.store.new_code()).json["token"]
        with self.store._db() as db:
            hashes = [r[0] for r in db.execute("SELECT token_hash FROM devices")]
        self.assertNotIn(token, hashes)

    def test_reused_code_rejected(self):
        code = self.store.new_code()
        self.assertEqual(self.enroll(code).status_code, 201)
        self.assertEqual(self.enroll(code).status_code, 400)
        self.assertEqual(len(self.store.devices()), 1)

    def test_expired_code_rejected(self):
        code = self.store.new_code(now=time.time() - CODE_TTL - 5)
        self.assertEqual(self.enroll(code).status_code, 400)
        self.assertEqual(self.store.devices(), [])

    def test_unknown_code_and_rate_limit(self):
        for _ in range(10):
            self.assertEqual(self.enroll("AAAAAAAA").status_code, 400)
        self.assertEqual(self.enroll("AAAAAAAA").status_code, 429)

    def test_authorized_device_can_issue_code(self):
        token = self.enroll(self.store.new_code()).json["token"]
        h = {"Authorization": "Bearer " + token}
        r = self.c.post("/api/auth/codes", headers=h)
        self.assertEqual(r.status_code, 201)
        self.assertEqual(self.enroll(r.json["code"], "iphone").status_code, 201)
        self.assertEqual(self.c.post("/api/auth/codes").status_code, 401)


class EnforceTests(unittest.TestCase):
    def setUp(self):
        self.tmp, self.app, self.store = make_app(True)
        self.c = self.app.test_client()
        self.token = self.c.post("/api/auth/enroll", json={"code": self.store.new_code(), "name": "a"}).json["token"]
        self.dev = self.store.devices()[0]["id"]

    def tearDown(self):
        self.tmp.cleanup()

    def test_401_without_token(self):
        r = self.c.get("/api/likes")
        self.assertEqual(r.status_code, 401)
        self.assertNotIn("likes", r.get_data(as_text=True))

    def test_health_and_index_public(self):
        self.assertEqual(self.c.get("/api/health").status_code, 200)
        self.assertEqual(self.c.get("/").status_code, 200)

    def test_token_in_query_rejected(self):
        self.assertEqual(self.c.get("/api/likes", query_string={"token": self.token}).status_code, 401)

    def test_wrong_token_and_revoked(self):
        self.assertEqual(self.c.get("/api/likes", headers={"Authorization": "Bearer nope"}).status_code, 401)
        h = {"Authorization": "Bearer " + self.token}
        other = self.c.post("/api/auth/enroll", json={"code": self.store.new_code(), "name": "b"}).json["token"]
        self.assertEqual(self.c.get("/api/likes", headers=h).status_code, 200)
        self.assertEqual(self.c.delete("/api/auth/devices/" + self.dev, headers=h).status_code, 200)
        self.assertEqual(self.c.get("/api/likes", headers=h).status_code, 401)
        self.assertEqual(self.c.get("/api/likes", headers={"Authorization": "Bearer " + other}).status_code, 200)


class GraceTests(unittest.TestCase):
    def setUp(self):
        self.tmp, self.app, self.store = make_app(False)
        self.c = self.app.test_client()

    def tearDown(self):
        self.tmp.cleanup()

    def test_legacy_requests_counted(self):
        self.assertEqual(self.c.get("/api/health").json["legacy_clients"], 0)
        self.assertEqual(self.c.get("/api/likes").status_code, 200)
        h = self.c.get("/api/health").json
        self.assertEqual((h["legacy_clients"], h["legacy_requests"], h["enforce"]), (1, 1, False))

    def test_auth_routes_still_need_token_and_bad_token_rejected(self):
        self.assertEqual(self.c.post("/api/auth/codes").status_code, 401)
        self.assertEqual(self.c.get("/api/likes", headers={"Authorization": "Bearer bad"}).status_code, 401)


if __name__ == "__main__":
    unittest.main()
