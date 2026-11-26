"""Server-mode storage: the same interfaces as the desktop Store / ActivityLog / Tracker, kept in the SQLite database
(and the router passwords in the encrypted vault) instead of JSON files and the OS credential store."""
from __future__ import annotations

import json
import threading
import time

from . import db as dbmod
from . import runtime
from .activity import ActivityLog, MAX_LINES
from .events import MAX_EVENTS, Tracker, norm_mac
from .store import DEFAULTS, ROUTERS, Store
from .vault import Vault


class DbStore(Store):
    """Settings in the kv table (one JSON document, same shape as config.json); passwords in the vault."""

    def __init__(self) -> None:          # noqa: D107 - deliberately not calling Store.__init__ (no JSON file)
        self._lock = threading.Lock()
        self.db = dbmod.get()
        self.path = self.db.path          # its folder (ROUTERDASH_DATA) also holds the config backups
        self.vault = Vault(runtime.VAULT_DIR, self.db)

    def load(self) -> dict:
        data = json.loads(json.dumps(DEFAULTS))
        for k, v in (self.db.kv_get("config", {}) or {}).items():
            if isinstance(v, dict) and isinstance(data.get(k), dict):
                data[k].update(v)
            else:
                data[k] = v
        return data

    def save(self, data: dict) -> None:
        with self._lock:
            self.db.kv_set("config", data)

    def get_password(self, router: str) -> str | None:
        return self.vault.get(f"router:{router}")

    def set_password(self, router: str, password: str) -> None:
        old = self.get_password(router) if router in ROUTERS else None
        self.vault.set(f"router:{router}", password)
        if router in ROUTERS and password != old:   # for "password last changed" (never the password itself)
            self.set_value("password_set", {**(self.load().get("password_set") or {}), router: time.time()})


    def get_secret(self, name: str) -> str | None:
        return self.vault.get(name)

    def set_secret(self, name: str, secret: str) -> None:
        self.vault.set(name, secret)

    def delete_secret(self, name: str) -> None:
        self.vault.delete(name)


class DbActivityLog(ActivityLog):
    def __init__(self) -> None:          # noqa: D107
        self.db = dbmod.get()
        self.path = self.db.path
        self._lock = threading.Lock()
        self._writes = 0

    def add(self, level: str, router: str, action: str, detail: str = "") -> None:
        self.db.run("INSERT INTO activity (time, level, router, action, detail) VALUES (?, ?, ?, ?, ?)",
                    (time.time(), level, router, action, (detail or "")[:500]))
        self._writes += 1
        if self._writes % 200 == 0:
            self.db.run("DELETE FROM activity WHERE id <= (SELECT MAX(id) FROM activity) - ?", (MAX_LINES,))

    def read(self, limit: int = 500) -> list:
        rows = self.db.all("SELECT time, level, router, action, detail FROM activity ORDER BY id DESC LIMIT ?", (limit,))
        return rows

    def clear(self) -> None:
        self.db.run("DELETE FROM activity")


def _ev(row: dict) -> dict:
    row = dict(row)
    row["alert"], row["ack"] = bool(row["alert"]), bool(row["ack"])
    return row


class DbTracker(Tracker):
    """Devices as one JSON document in kv; the timeline as rows of the events table."""

    def __init__(self) -> None:          # noqa: D107
        self.db = dbmod.get()
        self.folder = self.db.path.parent
        self.lock = threading.Lock()
        self.data = self._load()
        self.last_obs: dict[str, float] = {}
        self.state: dict[str, object] = {}
        self._seq = self._last_seq()

    def _load(self) -> dict:
        d = self.db.kv_get("tracker", {}) or {}
        d.setdefault("devices", {})
        d.setdefault("baseline", {})
        return d

    def _save(self) -> None:
        self.db.kv_set("tracker", self.data)

    def _last_seq(self) -> int:
        r = self.db.one("SELECT MAX(n) AS n FROM events")
        return int(r["n"] or 0) if r else 0

    def _event(self, kind: str, router: str, title: str, detail: str = "", mac: str = "", alert: bool = False) -> None:
        self._seq += 1
        self.db.run("INSERT INTO events (n, t, kind, router, title, detail, mac, alert, ack) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
                    (self._seq, time.time(), kind, router, title, detail, mac, int(alert), int(not alert)))
        if self._seq % 100 == 0:
            self.db.run("DELETE FROM events WHERE n <= ?", (self._seq - MAX_EVENTS,))

    def events(self, since: int = 0, limit: int = 500) -> list:
        rows = self.db.all("SELECT * FROM events WHERE n > ? ORDER BY n DESC LIMIT ?", (since, limit))
        return [_ev(r) for r in reversed(rows)]

    def ack(self, mac: str = "") -> int:
        mac = norm_mac(mac)
        with self.lock:
            where, args = ("alert = 1 AND ack = 0 AND mac = ?", (mac,)) if mac else ("alert = 1 AND ack = 0", ())
            n = (self.db.one(f"SELECT COUNT(*) AS c FROM events WHERE {where}", args) or {}).get("c", 0)
            if n:
                self.db.run(f"UPDATE events SET ack = 1 WHERE {where}", args)
            return int(n)

    def open_alerts(self) -> list:
        return [_ev(r) for r in self.db.all("SELECT * FROM events WHERE alert = 1 AND ack = 0 ORDER BY n")]
