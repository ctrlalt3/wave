import multiprocessing
import tempfile
import time
import unittest
from pathlib import Path

from cloud_api import SharedRLock


def _hold(path, out, tag):
    lock = SharedRLock(path)
    with lock:
        with lock:  # re-entrant
            out.put((tag, "in", time.time()))
            time.sleep(0.4)
            out.put((tag, "out", time.time()))


class SharedLockTests(unittest.TestCase):
    def test_lock_excludes_other_processes_and_is_reentrant(self):
        with tempfile.TemporaryDirectory() as d:
            path, q = Path(d) / "l", multiprocessing.Queue()
            ps = [multiprocessing.Process(target=_hold, args=(path, q, t)) for t in "ab"]
            [p.start() for p in ps]
            [p.join(10) for p in ps]
            ev = [q.get(timeout=2) for _ in range(4)]
            spans = {t: [x[2] for x in ev if x[0] == t] for t in "ab"}
            first, second = sorted(spans.values())
            self.assertLessEqual(max(first), min(second))



if __name__ == "__main__":
    unittest.main()
