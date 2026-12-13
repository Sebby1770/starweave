"""A byte-budgeted LRU for Studio responses, with one producer per cache key."""

from __future__ import annotations

from collections import OrderedDict
from collections.abc import Callable
from concurrent.futures import Future, TimeoutError as FutureTimeout
from threading import Lock


class CacheBusy(Exception):
    """Too much work is in flight, or a shared result took too long."""


class RenderCache:
    """Cache immutable response bytes. Only producers count toward the work limit.

    Both the LRU and the in-flight map are protected by the same lock. No
    rendering or waiting happens under that lock, so distinct keys can progress
    independently. Entries are charged by payload length, excluding Python
    object overhead.
    """

    def __init__(self, max_bytes: int, *, max_in_flight: int = 4, timeout: float = 15):
        self._max_bytes = max_bytes
        self._max_in_flight = max_in_flight
        self._timeout = timeout
        self._lock = Lock()
        self._entries: OrderedDict[bytes, bytes] = OrderedDict()
        self._pending: dict[bytes, Future[bytes]] = {}
        self._bytes = self._hits = self._misses = self._coalesced = self._evictions = 0

    def stats(self) -> dict[str, int]:
        with self._lock:
            return {
                "hits": self._hits,
                "misses": self._misses,
                "coalesced": self._coalesced,
                "evictions": self._evictions,
                "entries": len(self._entries),
                "bytes": self._bytes,
                "max_bytes": self._max_bytes,
                "in_flight": len(self._pending),
            }

    def get_or_compute(
        self, key: bytes, produce: Callable[[], bytes]
    ) -> tuple[bytes, str]:
        with self._lock:
            if key in self._entries:
                self._hits += 1
                self._entries.move_to_end(key)
                return self._entries[key], "hit"

            leader = key not in self._pending
            if leader:
                if len(self._pending) >= self._max_in_flight:
                    raise CacheBusy("Studio is busy. Retry shortly.")
                self._misses += 1
                self._pending[key] = Future()
            else:
                self._coalesced += 1
            future = self._pending[key]

        if not leader:
            try:
                return future.result(timeout=self._timeout), "coalesced"
            except FutureTimeout as exc:
                raise CacheBusy(
                    "Timed out waiting for this render. Retry shortly."
                ) from exc

        try:
            result = produce()
        except BaseException as exc:
            # Wake every waiter, then allow a fresh request to retry.
            with self._lock:
                self._pending.pop(key).set_exception(exc)
            raise

        with self._lock:
            if len(result) <= self._max_bytes:
                while self._bytes + len(result) > self._max_bytes:
                    _, oldest = self._entries.popitem(last=False)
                    self._bytes -= len(oldest)
                    self._evictions += 1
                self._entries[key] = result
                self._bytes += len(result)
            self._pending.pop(key).set_result(result)
        return result, "miss"
