import io
import json
import os
import sys
import threading
import unittest
from contextlib import redirect_stdout
from http.server import BaseHTTPRequestHandler, HTTPServer

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "deploy", "relay"))
import check_relay  # noqa: E402

DEVICE, RELAY = "dev-secret", "relay-secret"


class FakeRelay(BaseHTTPRequestHandler):
    items = {}
    posts = 0
    rate_limit = 5
    next_id = 1

    def log_message(self, *a):
        pass

    def _send(self, status, body=None):
        raw = json.dumps(body or {}).encode()
        self.send_response(status)
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def _authed(self):
        return (self.headers.get("Authorization") == "Bearer " + DEVICE
                and self.headers.get("X-Relay-Token") == RELAY)

    def do_GET(self):
        if not self._authed():
            return self._send(401)
        self._send(200, {"items": [dict(v, id=i) for i, v in FakeRelay.items.items()]})

    def do_POST(self):
        raw = self.rfile.read(int(self.headers.get("Content-Length", 0)))
        if not self._authed():
            return self._send(401)
        if len(raw) > check_relay.MAX_BODY:
            return self._send(413)
        data = json.loads(raw or b"{}")
        if self.path.endswith("/ack"):
            for i in data.get("ids", []):
                FakeRelay.items.pop(i, None)
            return self._send(200)
        FakeRelay.posts += 1
        if FakeRelay.posts > FakeRelay.rate_limit:
            return self._send(429)
        if not data:
            return self._send(400)
        i = FakeRelay.next_id
        FakeRelay.next_id += 1
        FakeRelay.items[i] = data
        self._send(201, {"id": i})


class CheckRelayTest(unittest.TestCase):
    def setUp(self):
        FakeRelay.items, FakeRelay.posts, FakeRelay.rate_limit = {}, 0, 5
        self.srv = HTTPServer(("127.0.0.1", 0), FakeRelay)
        threading.Thread(target=self.srv.serve_forever, daemon=True).start()
        self.url = "http://127.0.0.1:%d/api/relay/errors" % self.srv.server_port

    def tearDown(self):
        self.srv.shutdown()
        self.srv.server_close()

    def run_check(self, **kw):
        buf = io.StringIO()
        with redirect_stdout(buf):
            ok = check_relay.run(self.url, DEVICE, RELAY, **kw)
        return ok, buf.getvalue()

    def test_pasa_y_no_imprime_tokens(self):
        ok, out = self.run_check()
        self.assertTrue(ok, out)
        self.assertNotIn(DEVICE, out)
        self.assertNotIn(RELAY, out)
        self.assertEqual(FakeRelay.items, {})

    def test_falla_sin_limite_de_frecuencia(self):
        FakeRelay.rate_limit = 10 ** 6
        ok, out = self.run_check()
        self.assertFalse(ok)
        self.assertIn("429", out)
        self.assertEqual(FakeRelay.items, {})

    def test_skip_rate(self):
        FakeRelay.rate_limit = 10 ** 6
        ok, _ = self.run_check(skip_rate=True)
        self.assertTrue(ok)

    def test_main_sin_tokens_sale_1(self):
        saved = {k: os.environ.pop(k, None) for k in ("WAVE_DEVICE_TOKEN", "RELAY_TOKEN")}
        try:
            self.assertEqual(check_relay.main(["--url", self.url]), 1)
        finally:
            os.environ.update({k: v for k, v in saved.items() if v})


if __name__ == "__main__":
    unittest.main()
