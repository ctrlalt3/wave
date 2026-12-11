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
PUB = {'X-Relay-Token': 'publish-secret'}
ERROR = {'title': 'Crash', 'message': 'boom', 'stack': 'at x', 'logs': 'private', 'other': 1}

class RelayTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)
        self.env = mock.patch.dict(os.environ, {'RELAY_TOKEN': 'relay-secret', 'RELAY_PUBLISH_TOKEN': 'publish-secret'})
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
        self.assertEqual(self.client.get(URL, headers=PUB).status_code, 200)
        os.environ.pop('RELAY_PUBLISH_TOKEN')
        self.assertEqual(self.client.get(URL, headers=PUB).status_code, 404)
        self.assertEqual(self.client.post(URL+'/ack', headers=PUB, json={'ids': []}).status_code, 404)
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
        self.assertEqual(self.client.get(URL, headers=PUB).json['items'], [])
        self.assertEqual(self.client.post(URL, headers=KEY, json=ERROR).status_code, 201)
        self.assertNotIn('old', [i['id'] for i in json.loads(self.file.read_text())])
    def test_post_peek_ack_cycle(self):
        first = self.client.post(URL, headers=KEY, json=ERROR).json['id']
        second = self.client.post(URL, headers=KEY, json=ERROR).json['id']
        items = self.client.get(URL, headers=PUB).json['items']
        self.assertEqual([i['id'] for i in items], [first, second])
        self.assertEqual(items[0]['payload'], {'title': 'Crash', 'message': 'boom', 'stack': 'at x'})
        self.assertEqual(self.client.get(URL, headers=PUB).json['items'], items)
        self.assertEqual(self.client.post(URL+'/ack', headers=PUB, json={'ids': [first, 'unknown']}).json['removed'], 1)
        self.assertEqual([i['id'] for i in self.client.get(URL, headers=PUB).json['items']], [second])
        self.assertEqual(self.client.post(URL+'/ack', headers=PUB, json={}).status_code, 400)
    def test_error_read_and_ack_routes_need_publish_token(self):
        self.client.post(URL, headers=KEY, json=ERROR)
        for call in (lambda h: self.client.get(URL, headers=h), lambda h: self.client.post(URL+'/ack', headers=h, json={'ids': ['x']})):
            self.assertEqual(call(KEY).status_code, 401)
            self.assertEqual(call(PUB).status_code, 200)
        self.assertEqual(len(json.loads(self.file.read_text())), 1)
        os.environ.pop('RELAY_PUBLISH_TOKEN')
        for call in (lambda h: self.client.get(URL, headers=h), lambda h: self.client.post(URL+'/ack', headers=h, json={'ids': ['x']})):
            self.assertEqual(call(PUB).status_code, 404)
            self.assertEqual(call(KEY).status_code, 404)
    def test_enforced_auth_needs_device_bearer_and_relay_token(self):
        app = Flask('enforced')
        store = register_auth(app, self.root, enforce=True, db_path=self.root/'auth.db')
        register_cloud_api(app, self.root, threading.Lock())
        client = app.test_client()
        bearer = {'Authorization': 'Bearer ' + store.enroll(store.new_code(), 'iPhone')[1]}
        self.assertEqual(client.post(URL, headers=KEY, json=ERROR).status_code, 401)
        self.assertEqual(client.post(URL, headers=bearer, json=ERROR).status_code, 401)
        self.assertEqual(client.post(URL, headers={**bearer, **KEY}, json=ERROR).status_code, 201)
        self.assertEqual(client.get(URL, headers={**bearer, **KEY}).status_code, 401)
        self.assertEqual(client.get(URL, headers={**bearer, **PUB}).status_code, 200)
        os.environ.pop('RELAY_PUBLISH_TOKEN')
        self.assertEqual(client.get(URL, headers={**bearer, **PUB}).status_code, 404)

UP = '/api/relay/updates'
NOTE = {'id': 'u1', 'title': 'Mejora', 'message': 'Texto', 'date': '2026-12-11'}

class RelayUpdatesTests(RelayTests):
    def setUp(self):
        super().setUp()
        self.store = self.root / '.wave-cloud/relay-updates.json'
    def put(self, *notes, headers=PUB):
        return self.client.put(UP, headers=headers, json={'updates': list(notes)})
    def test_publish_routes_need_their_own_token(self):
        self.assertEqual(self.put(NOTE, headers=KEY).status_code, 401)
        self.assertEqual(self.client.get(UP + '/acks', headers=KEY).status_code, 401)
        self.assertEqual(self.client.post(UP + '/acks/confirm', headers=KEY, json={'forwarded': [], 'rejected': []}).status_code, 401)
        self.assertEqual(self.client.get(UP, headers=PUB).status_code, 401)
        self.assertEqual(self.client.post(UP + '/ack', headers=PUB, json={'ids': ['u1']}).status_code, 401)
        os.environ.pop('RELAY_PUBLISH_TOKEN')
        self.assertEqual(self.put(NOTE).status_code, 404)
        self.assertFalse(self.store.exists())
    def test_put_limits_and_whitelist(self):
        for bad in ({'id': 'u', 'title': 't'}, dict(NOTE, extra='x'), dict(NOTE, id=''), dict(NOTE, id='x' * 129), dict(NOTE, title='x' * 121),
                    dict(NOTE, message='x' * 1001), dict(NOTE, date='x' * 41), dict(NOTE, title=3)):
            self.assertEqual(self.put(bad).status_code, 400, bad)
        self.assertEqual(self.client.put(UP, headers=PUB, json={'updates': [NOTE] * 51}).status_code, 400)
        self.assertEqual(self.client.put(UP, headers=PUB, json={'updates': [], 'x': 1}).status_code, 400)
        self.assertEqual(self.client.put(UP, headers=PUB, data=b'nope').status_code, 400)
        self.assertEqual(self.client.put(UP, headers=PUB, data=b'{"updates": []}' + b' ' * 65536).status_code, 413)
        self.assertFalse(self.store.exists())
        self.assertEqual(self.put(NOTE).json, {'count': 1})
    def test_updates_are_separate_from_errors_and_never_cached(self):
        response = self.put(NOTE)
        self.assertEqual(response.headers['Cache-Control'], 'no-store')
        self.assertEqual(self.client.get(URL, headers=PUB).json['items'], [])
        got = self.client.get(UP, headers=KEY)
        self.assertEqual(got.headers['Cache-Control'], 'no-store')
        self.assertEqual(got.json['updates'], [NOTE])
    def test_ack_validates_and_ignores_unknown_ids(self):
        self.put(NOTE)
        for body in ({}, {'ids': []}, {'ids': ['']}, {'ids': [1]}, {'ids': ['x' * 129]}, {'ids': ['a'] * 51}):
            self.assertEqual(self.client.post(UP + '/ack', headers=KEY, json=body).status_code, 400, body)
        self.assertEqual(self.client.post(UP + '/ack', headers=KEY, data=b'x' * 9000).status_code, 413)
        self.assertEqual(self.client.post(UP + '/ack', headers=KEY, json={'ids': ['ghost']}).json, {'accepted': 0})
        self.assertEqual(self.client.get(UP + '/acks', headers=PUB).json['acks'], [])
        self.assertEqual(self.client.get(UP, headers=KEY).json['updates'], [NOTE])
    def test_ack_hides_notice_and_desktop_confirms_it(self):
        self.put(NOTE, dict(NOTE, id='u2'))
        self.assertEqual(self.client.post(UP + '/ack', headers=KEY, json={'ids': ['u1', 'ghost']}).json, {'accepted': 1})
        self.assertEqual([i['id'] for i in self.client.get(UP, headers=KEY).json['updates']], ['u2'])
        self.assertEqual(self.client.get(UP + '/acks', headers=PUB).json['acks'], [{'id': 'u1'}])
        self.put(NOTE, dict(NOTE, id='u2'))  # republicar no resucita un ack
        self.assertEqual([i['id'] for i in self.client.get(UP, headers=KEY).json['updates']], ['u2'])
        self.assertEqual(self.client.post(UP + '/acks/confirm', headers=PUB, json={'forwarded': ['u1', 'zz'], 'rejected': []}).status_code, 200)
        self.assertEqual(self.client.get(UP + '/acks', headers=PUB).json['acks'], [])
        self.put(dict(NOTE, id='u2'))
        self.assertEqual([i['id'] for i in json.loads(self.store.read_text())], ['u2'])
        self.assertEqual(self.client.post(UP + '/acks/confirm', headers=PUB, json={'forwarded': 'u1'}).status_code, 400)

if __name__ == '__main__':
    unittest.main()
