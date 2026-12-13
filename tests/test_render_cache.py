"""Cache invariants, including failures while duplicate requests are waiting."""

from __future__ import annotations

import threading
import time
import unittest
from concurrent.futures import ThreadPoolExecutor

from starweave.render_cache import CacheBusy, RenderCache


class RenderCacheTests(unittest.TestCase):
    def test_byte_budget_lru_and_oversized_bypass(self):
        cache = RenderCache(7)
        cache.get_or_compute(b"a", lambda: b"123")
        cache.get_or_compute(b"b", lambda: b"4567")
        self.assertEqual(cache.get_or_compute(b"a", lambda: b"x"), (b"123", "hit"))
        # Reading a promoted it. Inserting c only needs to evict b.
        cache.get_or_compute(b"c", lambda: b"89")
        self.assertEqual(cache.stats()["bytes"], 5)
        self.assertEqual(cache.stats()["evictions"], 1)
        for _ in range(2):
            self.assertEqual(
                cache.get_or_compute(b"big", lambda: b"12345678")[1], "miss"
            )
        self.assertEqual(cache.get_or_compute(b"a", lambda: b"x"), (b"123", "hit"))
        self.assertEqual(cache.stats()["entries"], 2)
        self.assertEqual(cache.stats()["bytes"], 5)

    def test_shared_producer_and_error_recovery(self):
        for fail in (False, True):
            with self.subTest(fail=fail), ThreadPoolExecutor(4) as pool:
                cache = RenderCache(100)
                release = threading.Event()
                producers = []

                def produce() -> bytes:
                    producers.append(True)
                    self.assertTrue(release.wait(5))
                    if fail:
                        raise ValueError("render failed")
                    return b"ok"

                futures = [
                    pool.submit(cache.get_or_compute, b"a", produce) for _ in range(4)
                ]
                try:
                    deadline = time.monotonic() + 3
                    while (
                        cache.stats()["coalesced"] < 3 and time.monotonic() < deadline
                    ):
                        time.sleep(0.005)
                    self.assertEqual(cache.stats()["coalesced"], 3)
                    self.assertEqual(cache.stats()["in_flight"], 1)
                    # An unrelated key can complete while a is still blocked.
                    self.assertEqual(
                        cache.get_or_compute(b"b", lambda: b"b"), (b"b", "miss")
                    )
                finally:
                    release.set()
                if fail:
                    for item in futures:
                        with self.assertRaisesRegex(ValueError, "render failed"):
                            item.result()
                    self.assertEqual(
                        cache.get_or_compute(b"a", lambda: b"retry"), (b"retry", "miss")
                    )
                else:
                    self.assertCountEqual(
                        [item.result() for item in futures],
                        [(b"ok", "miss")] + [(b"ok", "coalesced")] * 3,
                    )
                self.assertEqual(len(producers), 1)
                self.assertEqual(cache.stats()["in_flight"], 0)

    def test_capacity_and_wait_timeout_do_not_cancel_leader(self):
        cache = RenderCache(100, max_in_flight=1, timeout=0.01)
        started, release = threading.Event(), threading.Event()

        def produce() -> bytes:
            started.set()
            self.assertTrue(release.wait(5))
            return b"done"

        with ThreadPoolExecutor(1) as pool:
            leader = pool.submit(cache.get_or_compute, b"a", produce)
            try:
                self.assertTrue(started.wait(2))
                with self.assertRaisesRegex(CacheBusy, "busy"):
                    cache.get_or_compute(b"b", lambda: b"b")
                with self.assertRaisesRegex(CacheBusy, "Timed out"):
                    cache.get_or_compute(b"a", lambda: b"other")
            finally:
                release.set()
            self.assertEqual(leader.result(), (b"done", "miss"))
            self.assertEqual(
                cache.get_or_compute(b"a", lambda: b"other"), (b"done", "hit")
            )
