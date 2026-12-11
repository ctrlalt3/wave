import tempfile
import unittest
from pathlib import Path
from flask import Flask
import relay_api

H = {'X-Relay-Token': 'secret'}


class RelayTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)
        self.clock = [1000.0]
        self.client = self.make('secret')

    def make(self, token):
        app = Flask(__name__)
        relay_api.register_relay_api(app, self.root, token=token, now=lambda: self.clock[0])
        return app.test_client()

    def tearDown(self):
        self.temp.cleanup()

    def post(self, body=None, headers=H):
        return self.client.post('/api/relay/report', json=body or {'app': 'Wave iOS', 'message': 'boom', 'junk': 'x', 'log': ['a', 'b']}, headers=headers)

    def test_without_secret_everything_is_404(self):
        client = self.make('')
        self.assertEqual(client.get('/api/relay/reports', headers=H).status_code, 404)
        self.assertEqual(client.post('/api/relay/report', json={'message': 'x'}).status_code, 404)

    def test_wrong_or_missing_token_is_401(self):
        self.assertEqual(self.post(headers={}).status_code, 401)
        self.assertEqual(self.post(headers={'X-Relay-Token': 'nope'}).status_code, 401)
        self.assertEqual(self.client.get('/api/relay/reports').status_code, 401)
        self.assertEqual(self.client.post('/api/relay/ack', json={'ids': []}).status_code, 401)

    def test_full_cycle_peek_then_ack(self):
        sent = self.post().json['id']
        items = self.client.get('/api/relay/reports', headers=H).json['items']
        self.assertEqual([i['id'] for i in items], [sent])
        self.assertNotIn('junk', items[0])
        self.assertEqual(items[0]['logs'], 'a\nb')
        self.assertEqual(len(self.client.get('/api/relay/reports', headers=H).json['items']), 1)  # peek does not consume
        self.assertEqual(self.client.post('/api/relay/ack', json={'ids': [sent, 'other']}, headers=H).json['removed'], 1)
        self.assertEqual(self.client.get('/api/relay/reports', headers=H).json['items'], [])

    def test_invalid_body_is_400(self):
        self.assertEqual(self.post({'app': 'x'}).status_code, 400)

    def test_big_report_is_413(self):
        self.assertEqual(self.post({'message': 'x' * (256 * 1024 + 1)}).status_code, 413)

    def test_item_cap_is_429(self):
        for _ in range(relay_api.MAX_ITEMS):
            self.assertEqual(self.post().status_code, 201)
        self.assertEqual(self.post().status_code, 429)

    def test_byte_cap_is_429(self):
        big = {'message': 'x' * 200000}
        n = 0
        while self.post(big).status_code == 201:
            n += 1
            self.assertLess(n, 100)
        self.assertGreaterEqual(n, relay_api.MAX_BYTES // 200100 - 1)

    def test_ttl_purges_on_write_and_read(self):
        self.post()
        self.clock[0] += relay_api.TTL + 1
        self.assertEqual(self.client.get('/api/relay/reports', headers=H).json['items'], [])
        self.post()
        self.assertEqual(len(self.client.get('/api/relay/reports', headers=H).json['items']), 1)

    def test_persists_across_restart(self):
        self.post()
        self.assertEqual(len(self.make('secret').get('/api/relay/reports', headers=H).json['items']), 1)


if __name__ == '__main__':
    unittest.main()
