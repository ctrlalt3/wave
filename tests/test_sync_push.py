import uuid
from unittest import mock

import library_ops as O
from tests.test_library_sync import Base


class PushBase(Base):
    def push(self, *ops, device="d1"):
        if not hasattr(self, "_dev"):
            self._dev = {}
        if device not in self._dev:
            self._dev[device] = {"Authorization": "Bearer " + self.store.enroll(self.store.new_code(), device)[1]}
        r = self.c.post("/api/sync/push", json={"device_id": device, "ops": list(ops)}, headers=self._dev[device])
        self.assertEqual(r.status_code, 200, r.data)
        return r.json["results"]

    def op(self, type, eid, payload=None, **kw):
        return {"op_id": str(uuid.uuid4()), "type": type, "entity_id": eid, "payload": payload or {}, **kw}

    def feed(self, entity=None):
        ch = self.changes().json["changes"]
        return [c for c in ch if entity is None or c["entity"] == entity]


class PushTests(PushBase):
    def test_requires_token_and_valid_body(self):
        self.assertEqual(self.c.post("/api/sync/push", json={"ops": []}).status_code, 401)
        self.assertEqual(self.c.post("/api/sync/push", json={}, headers=self.h).status_code, 400)

    def test_replay_returns_original_without_reapplying(self):
        o = self.op("like.set", "t1", {"liked": True})
        r1 = self.push(o)[0]
        n = len(self.feed("like"))
        r2 = self.push(o)[0]
        self.assertEqual(r1["status"], "applied")
        self.assertEqual((r2["op_id"], r2["status"], r2["ver"]), (r1["op_id"], "applied", r1["ver"]))
        self.assertEqual(len(self.feed("like")), n)

    def test_batch_replay_after_partial(self):
        a, b = self.op("like.set", "t1", {"liked": True}), self.op("hidden.set", "t2", {"hidden": True})
        self.push(a)
        res = self.push(a, b)
        self.assertEqual([r["op_id"] for r in res], [a["op_id"], b["op_id"]])
        self.assertEqual(len(self.feed("like")), 1)
        self.assertEqual(len(self.feed("hidden")), 1)

    def test_failing_op_is_omitted_and_rest_applies(self):
        a, b, c = (self.op("like.set", t, {"liked": True}) for t in ("a", "b", "c"))
        real = O.op_like_set

        def boom(db, dev, op):
            if op["entity_id"] == "b":
                raise RuntimeError("x")
            return real(db, dev, op)
        with mock.patch.dict(O.OPS, {"like.set": boom}):
            res = self.push(a, b, c)
        self.assertEqual([r["op_id"] for r in res], [a["op_id"], c["op_id"]])
        with mock.patch.dict(O.OPS, {"like.set": real}):
            res = self.push(a, b, c)  # retry: a, c duplicates, b now applied
        self.assertEqual(len(res), 3)
        self.assertEqual(sorted(c["id"] for c in self.feed("like")), ["a", "b", "c"])

    def test_invalid_ops_report_conflict(self):
        res = self.push(self.op("nope", "x"), self.op("like.set", "x", {"liked": "yes"}), {"type": "like.set"})
        self.assertEqual([r["status"] for r in res], ["conflict"] * 3)
        self.assertEqual(self.feed("like"), [])

    def test_new_changes_share_row_format(self):
        self.push(self.op("like.set", "t1", {"liked": True}))
        row = self.feed("like")[0]
        self.assertTrue({"seq", "entity", "id", "op", "ver", "ts", "device_id", "data"} <= set(row))
