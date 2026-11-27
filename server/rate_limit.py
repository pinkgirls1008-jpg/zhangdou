from __future__ import annotations

from collections import defaultdict, deque
from datetime import date
from threading import Lock
import time


class OcrRateLimiter:
    def __init__(self, per_minute: int = 20, daily_limit: int = 500):
        self.per_minute = max(1, int(per_minute))
        self.daily_limit = max(1, int(daily_limit))
        self._events: dict[str, deque[float]] = defaultdict(deque)
        self._day = date.today()
        self._daily_count = 0
        self._lock = Lock()

    def allow(self, client_id: str, now: float | None = None) -> tuple[bool, str]:
        timestamp = time.monotonic() if now is None else now
        with self._lock:
            today = date.today()
            if today != self._day:
                self._day = today
                self._daily_count = 0
            if self._daily_count >= self.daily_limit:
                return False, "OCR_DAILY_LIMIT"
            events = self._events[client_id]
            while events and timestamp - events[0] >= 60:
                events.popleft()
            if len(events) >= self.per_minute:
                return False, "OCR_RATE_LIMITED"
            events.append(timestamp)
            self._daily_count += 1
            return True, ""
