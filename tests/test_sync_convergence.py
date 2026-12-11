import time
from unittest import mock

import library_ops as O
from tests.test_sync_push import PushBase


def likes(t):
    state = {}
    for c in t.feed("like"):
        state[c["id"]] = c["op"] == "upsert"
    return state


class Likes(PushBase):
    def test_offline_unlike_not_lost(self):
        self.push(self.op("like.set", "t", {"liked": True}, client_seq=1), device="mac")
        # phone fetched the liked state earlier, then unliked offline; arrives later
        self.push(self.op("like.set", "t", {"liked": False}, client_seq=1), device="phone")
        self.assertFalse(likes(self)["t"])

    def test_two_devices_converge_to_last_applied(self):
        self.push(self.op("like.set", "t", {"liked": False}, client_seq=1), device="a")
        self.push(self.op("like.set", "t", {"liked": True}, client_seq=1), device="b")
        self.assertTrue(likes(self)["t"])
        self.assertEqual(len(self.feed("like")), 2)  # tombstone kept in the log

    def test_stale_client_seq_dropped(self):
        self.push(self.op("like.set", "t", {"liked": False}, client_seq=5), device="a")
        r = self.push(self.op("like.set", "t", {"liked": True}, client_seq=3), device="a")[0]
        self.assertEqual(r["status"], "conflict")
        self.assertEqual(r["error"], "stale_client_seq")
        self.assertFalse(r["current"]["liked"])
        self.assertFalse(likes(self)["t"])

    def test_ops_applied_in_device_order(self):
        res = self.push(self.op("like.set", "t", {"liked": True}, client_seq=1),
                        self.op("like.set", "t", {"liked": False}, client_seq=2))
        self.assertEqual([r["status"] for r in res], ["applied", "applied"])
        self.assertFalse(likes(self)["t"])


class Lww(PushBase):
    def test_hidden_crossed_edits_last_arrival_wins(self):
        self.push(self.op("hidden.set", "t", {"hidden": True}, base_ver=0), device="a")
        r = self.push(self.op("hidden.set", "t", {"hidden": False}, base_ver=0), device="b")[0]
        self.assertEqual(r["status"], "merged")
        self.assertEqual(self.feed("hidden")[-1]["data"], {"hidden": False})
        self.assertEqual(self.feed("hidden")[-1]["ver"], 2)

    def test_client_clock_ignored(self):
        now = time.time()
        self.push(self.op("hidden.set", "t", {"hidden": True}, ts=now + 86400 * 365))
        self.push(self.op("hidden.set", "t", {"hidden": False}, ts=now - 86400 * 365))
        last = self.feed("hidden")[-1]
        self.assertFalse(last["data"]["hidden"])
        self.assertLess(abs(last["ts"] - now), 60)

    def test_fields_are_independent(self):
        self.push(self.op("folder.label.set", "Rock", {"name": "A"}), device="a")
        self.push(self.op("hidden.set", "Rock", {"hidden": True}), device="b")
        self.assertEqual(self.feed("folder")[-1]["data"], {"name": "A"})

    def test_fractional_keys(self):
        a, b = O.key_between(None, None), None
        b = O.key_between(a, None)
        mid = O.key_between(a, b)
        self.assertTrue(a < mid < b)
        k = b
        for _ in range(50):  # repeated insertion before the same neighbour never collides
            k2 = O.key_between(a, k)
            self.assertTrue(a < k2 < k)
            k = k2
        with self.assertRaises(ValueError):
            O.key_between(b, a)

    def test_move_does_not_touch_other_items(self):
        self.push(self.op("order.set", "lib", {"item_id": "x", "key": "a"}))
        self.push(self.op("order.set", "lib", {"item_id": "y", "key": "c"}))
        r = self.push(self.op("order.set", "lib", {"item_id": "z", "after_key": "a", "before_key": "c"}))[0]
        self.assertTrue("a" < r["value"] < "c")
        self.assertEqual(sorted(c["id"] for c in self.feed("order")), ["lib/x", "lib/y", "lib/z"])


class Playlists(PushBase):
    def items(self, pid):
        s = {}
        for c in self.feed("playlist_item"):
            if c["id"].startswith(pid + "/"):
                s[c["id"].split("/", 1)[1]] = c["op"] == "upsert"
        return {k for k, v in s.items() if v}

    def add(self, pid, *tids, device="a", **kw):
        return self.push(self.op("playlist.items", pid, {"add": [{"track_id": t} for t in tids]}, **kw), device=device)[0]

    def test_concurrent_adds_union(self):
        self.push(self.op("playlist.create", "p", {"name": "P"}))
        self.add("p", "t1", device="a", base_ver=1)
        self.add("p", "t2", device="b", base_ver=1)
        self.assertEqual(self.items("p"), {"t1", "t2"})

    def test_remove_vs_add(self):
        self.push(self.op("playlist.create", "p", {"name": "P"}))
        self.add("p", "t1")
        v = self.push(self.op("playlist.items", "p", {"remove": ["t1"]}), device="b")[0]["ver"]
        r = self.add("p", "t1", device="a", base_ver=v - 1)  # older add, had not seen the removal
        self.assertEqual(r["status"], "merged")
        self.assertEqual(self.items("p"), set())
        self.add("p", "t1", device="a", base_ver=v)  # later, informed add re-adds
        self.assertEqual(self.items("p"), {"t1"})

    def test_delete_then_later_edit_restores(self):
        self.push(self.op("playlist.create", "p", {"name": "P"}))
        self.add("p", "t1")
        self.push(self.op("playlist.delete", "p"), device="a")
        self.assertEqual(self.feed("playlist")[-1]["op"], "delete")
        self.add("p", "t2", device="b")
        pl = [c for c in self.feed("playlist")]
        self.assertEqual(pl[-1]["op"], "upsert")
        self.assertEqual(self.items("p"), {"t1", "t2"})

    def test_delete_without_later_edit_stays_deleted(self):
        self.push(self.op("playlist.create", "p", {"name": "P"}))
        self.push(self.op("playlist.delete", "p"))
        self.assertEqual(self.feed("playlist")[-1]["op"], "delete")

    def test_rename_lww_and_duplicate_add_idempotent(self):
        self.push(self.op("playlist.create", "p", {"name": "P"}))
        self.push(self.op("playlist.rename", "p", {"name": "A"}), device="a")
        self.push(self.op("playlist.rename", "p", {"name": "B"}), device="b")
        self.assertEqual(self.feed("playlist")[-1]["data"], {"name": "B"})
        self.add("p", "t1")
        r = self.add("p", "t1", device="b")
        self.assertEqual(r["status"], "merged")
        self.assertEqual(len([c for c in self.feed("playlist_item")]), 1)
