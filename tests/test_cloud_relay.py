import json
import os
import tempfile
import threading
import time
import unittest
from pathlib import Path
from unittest import mock
from flask import Flask
from auth import register_auth
from cloud_api import register_cloud_api

URL = '/api/relay/errors'
KEY = {'X-Relay-Token': 'relay-secret'}
ERROR = {'title': 'Crash', 'message': 'boom', 'stack': 'at x', 'logs': 'private', 'other': 1}

class RelayTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)
        self.env = mock.patch.dict(os.environ, {'RELAY_TOKEN': 'relay-secret'})
        self.env.start()
        self.app = Flask(__name__)
        register_cloud_api(self.app, self.root, threading.Lock())
        self.client = self.app.test_client()
        self.file = self.root / '.wave-cloud/relay.json'
    def tearDown(self):
        self.env.stop()
        self.temp.cleanup()
    def test_without_relay_token_every_route_is_404(self):
        os.environ.pop('RELAY_TOKEN')
        self.assertEqual(self.client.post(URL, headers=KEY, json=ERROR).status_code, 404)
        self.assertEqual(self.client.get(URL, headers=KEY).status_code, 404)
        self.assertEqual(self.client.post(URL+'/ack', headers=KEY, json={'ids': []}).status_code, 404)
        (self.root/'.env').write_text('RELAY_TOKEN="relay-secret"\n')
        self.assertEqual(self.client.post(URL, headers=KEY, json=ERROR).status_code, 201)
    def test_wrong_or_missing_relay_header_is_401(self):
        for headers in ({}, {'X-Relay-Token': 'nope'}):
            self.assertEqual(self.client.post(URL, headers=headers, json=ERROR).status_code, 401)
            self.assertEqual(self.client.get(URL, headers=headers).status_code, 401)
            self.assertEqual(self.client.post(URL+'/ack', headers=headers, json={'ids': []}).status_code, 401)
        self.assertFalse(self.file.exists())
    def test_missing_fields_and_oversized_item_store_nothing(self):
        self.assertEqual(self.client.post(URL, headers=KEY, json={'title': 'Crash'}).status_code, 400)
        self.assertEqual(self.client.post(URL, headers=KEY, json={'message': 'boom', 'title': ' '}).status_code, 400)
        self.assertEqual(self.client.post(URL, headers=KEY, data=b'not json').status_code, 400)
        big = dict(ERROR, stack='x' * 256 * 1024)
        self.assertEqual(self.client.post(URL, headers=KEY, json=big).status_code, 413)
        self.assertFalse(self.file.exists())
    def test_capacity_by_items_and_bytes_is_429(self):
        now = time.time()
        self.file.write_text(json.dumps([{'id': str(i), 'received': now, 'payload': {}} for i in range(200)]))
        self.assertEqual(self.client.post(URL, headers=KEY, json=ERROR).status_code, 429)
        self.file.write_text(json.dumps([{'id': str(i), 'received': now, 'payload': {'stack': 'x' * 250 * 1024}} for i in range(33)]))
        self.assertEqual(self.client.post(URL, headers=KEY, json=ERROR).status_code, 429)
        self.assertEqual(len(json.loads(self.file.read_text())), 33)
    def test_expired_items_are_purged_on_write(self):
        self.file.write_text(json.dumps([{'id': 'old', 'received': time.time() - 8 * 86400, 'payload': {}}]))
        self.assertEqual(self.client.get(URL, headers=KEY).json['items'], [])
        self.assertEqual(self.client.post(URL, headers=KEY, json=ERROR).status_code, 201)
        self.assertNotIn('old', [i['id'] for i in json.loads(self.file.read_text())])
    def test_post_peek_ack_cycle(self):
        first = self.client.post(URL, headers=KEY, json=ERROR).json['id']
        second = self.client.post(URL, headers=KEY, json=ERROR).json['id']
        items = self.client.get(URL, headers=KEY).json['items']
        self.assertEqual([i['id'] for i in items], [first, second])
        self.assertEqual(items[0]['payload'], {'title': 'Crash', 'message': 'boom', 'stack': 'at x'})
        self.assertEqual(self.client.get(URL, headers=KEY).json['items'], items)
        self.assertEqual(self.client.post(URL+'/ack', headers=KEY, json={'ids': [first, 'unknown']}).json['removed'], 1)
        self.assertEqual([i['id'] for i in self.client.get(URL, headers=KEY).json['items']], [second])
        self.assertEqual(self.client.post(URL+'/ack', headers=KEY, json={}).status_code, 400)
    def test_enforced_auth_needs_device_bearer_and_relay_token(self):
        app = Flask('enforced')
        store = register_auth(app, self.root, enforce=True, db_path=self.root/'auth.db')
        register_cloud_api(app, self.root, threading.Lock())
        client = app.test_client()
        bearer = {'Authorization': 'Bearer ' + store.enroll(store.new_code(), 'iPhone')[1]}
        self.assertEqual(client.post(URL, headers=KEY, json=ERROR).status_code, 401)
        self.assertEqual(client.post(URL, headers=bearer, json=ERROR).status_code, 401)
        self.assertEqual(client.post(URL, headers={**bearer, **KEY}, json=ERROR).status_code, 201)
        self.assertEqual(client.get(URL, headers={**bearer, **KEY}).status_code, 200)
        os.environ.pop('RELAY_TOKEN')
        self.assertEqual(client.get(URL, headers={**bearer, **KEY}).status_code, 404)

if __name__ == '__main__':
    unittest.main()
