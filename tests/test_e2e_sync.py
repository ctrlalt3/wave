"""End to end over HTTP against a real Flask process with a throwaway data directory.

The "Mac" and "iPhone" here are Python simulators of the sync protocol, not the Swift/Electron clients.
"""
import hashlib
import os
import socket
import subprocess
import sys
import tempfile
import time
import unittest
import uuid
from pathlib import Path

import requests

ROOT = Path(__file__).resolve().parent.parent


class Server:
    def __init__(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.base = Path(self.tmp.name).resolve()
        self.env = {**os.environ, "WAVE_BASE_DIR": str(self.base), "WAVE_SYNC_BACKGROUND": "0",
                    "WAVE_AUTH_DB": str(self.base / "wave_auth.db"),
                    "WAVE_LIBRARY_DB": str(self.base / "library.db")}
        self.env.pop("WAVE_AUTH_ENFORCE", None)
        self.env.pop("REMOTE_TOKEN", None)
        with socket.socket() as s:
            s.bind(("127.0.0.1", 0))
            self.port = s.getsockname()[1]
        self.url = f"http://127.0.0.1:{self.port}"
        self.proc = None

    def start(self, **env):
        self.stop()
        self.proc = subprocess.Popen(
            [sys.executable, "-c", f"import app; app.app.run(port={self.port}, threaded=True)"],
            cwd=ROOT, env={**self.env, **env}, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        for _ in range(200):
            try:
                requests.get(self.url + "/api/health", timeout=1).raise_for_status()
                return
            except requests.RequestException:
                time.sleep(0.05)
        raise RuntimeError("server did not start")

    def stop(self):
        if self.proc:
            self.proc.terminate()
            self.proc.wait(10)
            self.proc = None

    def close(self):
        self.stop()
        self.tmp.cleanup()

    def new_code(self):
        """Same command the README tells the admin to run."""
        out = subprocess.check_output([sys.executable, "auth.py", "new-code"], cwd=ROOT, env=self.env, text=True)
        return out.split()[0]

    def enroll(self, name):
        r = requests.post(self.url + "/api/auth/enroll", json={"code": self.new_code(), "name": name}, timeout=5)
        r.raise_for_status()
        return {"Authorization": "Bearer " + r.json()["token"]}


class Device:
    """Pull, apply, push; keeps its own files, likes and playlists from the change feed only."""

    def __init__(self, server, name):
        self.url = server.url
        self.http = requests.Session()
        self.http.headers.update(server.enroll(name))
        self.cursor = self.seq = 0
        self.queue = []
        self.tracks = {}      # sha -> path, as last synced
        self.files = {}       # path -> bytes on this device
        self.likes = set()
        self.playlists = {}   # id -> name
        self.items = set()    # "playlist/track"

    def call(self, method, path, **kw):
        r = self.http.request(method, self.url + path, timeout=10, **kw)
        r.raise_for_status()
        return r

    def upload(self, path, data):
        sha = hashlib.sha256(data).hexdigest()
        up = self.call("POST", "/api/uploads", json={"sha256": sha, "size": len(data), "path": path}).json()
        self.call("PATCH", f"/api/uploads/{up['upload_id']}", data=data, headers={"Upload-Offset": "0"})
        self.call("POST", f"/api/uploads/{up['upload_id']}/commit")
        self.files[path] = data
        return sha

    def edit(self, type, entity_id, **payload):
        """Queue an operation, as a client does while offline."""
        self.seq += 1
        self.queue.append({"op_id": str(uuid.uuid4()), "type": type, "entity_id": entity_id,
                           "payload": payload, "client_seq": self.seq})

    def pull(self):
        more = True
        while more:
            body = self.call("GET", "/api/sync/changes", params={"since": self.cursor, "limit": 3}).json()
            for change in body["changes"]:
                self.apply(change)
            self.cursor, more = body["next"], body["has_more"]

    def apply(self, c):
        key, present = c["id"], c["op"] == "upsert"
        if c["entity"] == "like":
            (self.likes.add if present else self.likes.discard)(key)
        elif c["entity"] == "playlist_item":
            (self.items.add if present else self.items.discard)(key)
        elif c["entity"] == "playlist":
            if present:
                self.playlists[key] = c["data"]["name"]
            else:
                self.playlists.pop(key, None)
        elif c["entity"] == "track":
            old = self.tracks.pop(key, None)
            local = self.files.get(old)
            intact = local is not None and hashlib.sha256(local).hexdigest() == key
            if not present:
                if intact:  # a locally modified copy is never deleted
                    del self.files[old]
                return
            new = self.tracks[key] = c["data"]["path"]
            if old and old != new and local is not None:
                self.files[new] = self.files.pop(old)
            elif new not in self.files:
                self.files[new] = self.call("GET", f"/api/blob/{key}").content

    def sync(self):
        self.pull()
        if self.queue:
            results = self.call("POST", "/api/sync/push", json={"ops": self.queue}).json()["results"]
            bad = [r for r in results if r["status"] == "conflict"]
            assert len(results) == len(self.queue) and not bad, results
            self.queue = []
        self.pull()

    def state(self):
        return {"tracks": self.tracks, "likes": self.likes, "playlists": self.playlists, "items": self.items}


class Rollout(unittest.TestCase):
    """README «Acceso por dispositivo»: grace mode, enroll, enforce, with an old and a new client."""

    def test_old_and_new_client_through_the_sequence(self):
        server = Server()
        self.addCleanup(server.close)

        def old(method, path, **kw):  # pre-auth app: no Authorization header
            return requests.request(method, server.url + path, timeout=5, **kw)

        def health():
            return old("GET", "/api/health").json()

        # 1. updated server, enforcement off
        server.start()
        self.assertFalse(health()["enforce"])
        self.assertEqual(old("GET", "/api/likes").status_code, 200)
        self.assertEqual(old("POST", "/api/like", json={"track": "a/b.mp3", "liked": True}).status_code, 200)
        self.assertEqual(health()["legacy_requests"], 2)

        # 2-3. new client enrolls and does not count as legacy
        new = server.enroll("mac")
        self.assertEqual(requests.get(server.url + "/api/likes", headers=new, timeout=5).status_code, 200)
        self.assertEqual(requests.get(server.url + "/api/sync/changes", headers=new, timeout=5).status_code, 200)
        self.assertEqual(health()["legacy_requests"], 2)
        self.assertEqual(old("GET", "/api/sync/changes").status_code, 401)  # sync always needs a token

        # 4-5. restart with enforcement: the old client is out, the enrolled one keeps working
        server.start(WAVE_AUTH_ENFORCE="1")
        self.assertTrue(health()["enforce"])
        self.assertEqual(old("GET", "/api/likes").status_code, 401)
        self.assertEqual(requests.get(server.url + "/api/likes", headers=new, timeout=5).json(), {"a/b.mp3": True})

        # revert: restart without the variable
        server.start()
        self.assertEqual(old("GET", "/api/likes").status_code, 200)


class Convergence(unittest.TestCase):
    def test_mac_iphone_and_server_end_up_equal(self):
        server = Server()
        self.addCleanup(server.close)
        server.start(WAVE_AUTH_ENFORCE="1")
        mac, phone = Device(server, "mac"), Device(server, "iphone")

        one, two, three, edited, intact = (
            mac.upload(f"Set/{n}.mp3", n.encode() * 100) for n in ("one", "two", "three", "edited", "intact"))
        mac.edit("like.set", two, liked=True)
        mac.edit("playlist.create", "p", name="Noche")
        mac.sync()
        phone.sync()
        self.assertEqual(phone.state(), mac.state())
        self.assertEqual(phone.files, mac.files)

        # both offline: crossed likes, concurrent playlist additions
        mac.edit("like.set", one, liked=True)
        mac.edit("like.set", two, liked=False)
        mac.edit("playlist.items", "p", add=[{"track_id": one}])
        phone.edit("like.set", three, liked=True)
        phone.edit("like.set", one, liked=True)
        phone.edit("like.set", one, liked=False)
        phone.edit("playlist.items", "p", add=[{"track_id": three}])
        # the Mac renames and deletes while the phone has modified one of those files
        mac.edit("track.rename", two, name="two (edit).mp3")
        mac.edit("track.delete", edited)
        mac.edit("track.delete", intact)
        phone.files["Set/edited.mp3"] = b"changed on the phone"

        mac.sync()
        phone.sync()  # arrives last, so its like on `one` wins
        mac.sync()

        fresh = Device(server, "fresh")  # server truth: a full read from cursor 0
        fresh.pull()
        expected = {"tracks": {one: "Set/one.mp3", two: "Set/two (edit).mp3", three: "Set/three.mp3"},
                    "likes": {three}, "playlists": {"p": "Noche"}, "items": {f"p/{one}", f"p/{three}"}}
        self.assertEqual(fresh.state(), expected)
        self.assertEqual(mac.state(), expected)
        self.assertEqual(phone.state(), expected)

        on_server = {p.relative_to(server.base / "downloads").as_posix(): p.read_bytes()
                     for p in (server.base / "downloads").rglob("*.mp3")}
        self.assertEqual(on_server, fresh.files)
        # the Mac deleted these itself; its simulator drops the intact copies when the tombstone arrives
        self.assertEqual(mac.files, on_server)
        self.assertEqual(phone.files, {**on_server, "Set/edited.mp3": b"changed on the phone"})
        trashed = {p.name for p in (server.base / "downloads").parent.rglob("*") if p.name in (edited, intact)}
        self.assertEqual(trashed, {edited, intact})


if __name__ == "__main__":
    unittest.main()
