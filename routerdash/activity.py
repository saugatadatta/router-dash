"""RouterDash's own activity log (what the app did, and what failed).

Append-only JSON lines in %APPDATA%\\RouterDash\\activity.jsonl, trimmed to the newest
MAX_LINES entries. Never contains passwords or WireGuard keys.
"""
from __future__ import annotations

import json
import threading
import time
from collections import deque
from pathlib import Path

MAX_LINES = 5000


class ActivityLog:
    def __init__(self, path: Path) -> None:
        self.path = path
        self._lock = threading.Lock()
        self._writes = 0

    def add(self, level: str, router: str, action: str, detail: str = "") -> None:
        entry = {"time": time.time(), "level": level, "router": router, "action": action, "detail": detail[:500]}
        with self._lock:
            with self.path.open("a", encoding="utf-8") as f:
                f.write(json.dumps(entry) + "\n")
            self._writes += 1
            if self._writes % 200 == 0:
                self._trim()

    def ok(self, router: str, action: str, detail: str = "") -> None:
        self.add("ok", router, action, detail)

    def error(self, router: str, action: str, detail: str = "") -> None:
        self.add("error", router, action, detail)

    def info(self, router: str, action: str, detail: str = "") -> None:
        self.add("info", router, action, detail)

    def read(self, limit: int = 500) -> list:
        if not self.path.exists():
            return []
        with self._lock, self.path.open(encoding="utf-8") as f:
            lines = deque(f, maxlen=limit)
        out = []
        for line in reversed(lines):
            try:
                out.append(json.loads(line))
            except ValueError:
                continue
        return out

    def clear(self) -> None:
        with self._lock:
            self.path.write_text("", encoding="utf-8")

    def _trim(self) -> None:
        with self.path.open(encoding="utf-8") as f:
            lines = deque(f, maxlen=MAX_LINES)
        self.path.write_text("".join(lines), encoding="utf-8")
