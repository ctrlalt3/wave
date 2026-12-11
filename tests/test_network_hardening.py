import tempfile
import unittest

from flask import Flask
from werkzeug.middleware.proxy_fix import ProxyFix

import appenv
from appenv import wave_app
from desktop_api import register_desktop_api


class CorsTests(unittest.TestCase):
    def test_foreign_origin_gets_no_cors_headers(self):
        c = wave_app.app.test_client()
        r = c.get("/api/health", headers={"Origin": "https://evil.example"})
        self.assertNotIn("Access-Control-Allow-Origin", r.headers)
        r = c.options("/api/likes", headers={"Origin": "https://evil.example", "Access-Control-Request-Method": "POST"})
        self.assertNotIn("Access-Control-Allow-Origin", r.headers)


class ProxyRateLimitTests(unittest.TestCase):
    def test_rate_limit_is_per_real_ip(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        app = Flask(__name__)
        app.wsgi_app = ProxyFix(app.wsgi_app, x_for=1)
        register_desktop_api(app, tmp.name)
        c = app.test_client()  # unconfigured Spotify -> 503, but the limiter runs first
        hit = lambda ip: c.post("/api/spotify/search-token", headers={"X-Forwarded-For": ip}).status_code
        for _ in range(20):
            self.assertEqual(hit("1.1.1.1"), 503)
        self.assertEqual(hit("1.1.1.1"), 429)
        self.assertEqual(hit("2.2.2.2"), 503)

    def test_app_uses_proxyfix(self):
        self.assertIsInstance(wave_app.app.wsgi_app, ProxyFix)


if __name__ == "__main__":
    unittest.main()
