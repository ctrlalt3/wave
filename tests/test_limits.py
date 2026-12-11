import unittest

from flask import Flask, jsonify, request
from werkzeug.middleware.proxy_fix import ProxyFix

from wave_security import BODY_MAX, UPLOAD_MAX, register_limits


def make_app(per_minute=3):
    app = Flask(__name__)
    app.wsgi_app = ProxyFix(app.wsgi_app, x_for=1)
    register_limits(app, per_minute)

    @app.post("/api/json")
    def json_route():
        return jsonify(n=len(request.get_data()))

    @app.patch("/api/uploads/abc")
    def chunk():
        return jsonify(n=len(request.stream.read()))

    return app


class LimitTests(unittest.TestCase):
    def test_max_content_length_is_defined(self):
        self.assertEqual(make_app().config["MAX_CONTENT_LENGTH"], UPLOAD_MAX)

    def test_json_route_rejects_big_body_with_413(self):
        c = make_app().test_client()
        r = c.post("/api/json", data=b"x" * (BODY_MAX + 1), environ_base={"REMOTE_ADDR": "127.0.0.1"})
        self.assertEqual(r.status_code, 413)
        r = c.post("/api/json", data=b"x" * 1024, environ_base={"REMOTE_ADDR": "127.0.0.1"})
        self.assertEqual(r.status_code, 200)

    def test_upload_chunk_keeps_larger_limit(self):
        c = make_app().test_client()
        r = c.patch("/api/uploads/abc", data=b"x" * (BODY_MAX + 1), environ_base={"REMOTE_ADDR": "127.0.0.1"})
        self.assertEqual(r.status_code, 200)
        r = c.patch("/api/uploads/abc", data=b"x", environ_base={"REMOTE_ADDR": "127.0.0.1"}, environ_overrides={"CONTENT_LENGTH": str(UPLOAD_MAX + 1)})
        self.assertEqual(r.status_code, 413)

    def test_rate_limit_429_per_ip_and_loopback_exempt(self):
        c = make_app(3).test_client()
        hit = lambda ip: c.post("/api/json", headers={"X-Forwarded-For": ip}).status_code
        self.assertEqual([hit("9.9.9.9") for _ in range(3)], [200, 200, 200])
        r = c.post("/api/json", headers={"X-Forwarded-For": "9.9.9.9"})
        self.assertEqual(r.status_code, 429)
        self.assertEqual(r.headers["Retry-After"], "60")
        self.assertEqual(hit("8.8.8.8"), 200)
        for _ in range(10):
            self.assertEqual(c.post("/api/json").status_code, 200)  # 127.0.0.1


if __name__ == "__main__":
    unittest.main()
