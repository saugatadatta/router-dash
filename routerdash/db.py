"""RouterDash's SQLite database (stdlib sqlite3, one file, WAL mode).

Server mode keeps everything here: settings (kv), the activity log, the device timeline, the encrypted vault rows and
24 h of CPU / memory samples. Desktop mode only uses it for the CPU / memory history.
"""
from __future__ import annotations

import json
import sqlite3
import threading
from pathlib import Path

SCHEMA = """
CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS activity (id INTEGER PRIMARY KEY AUTOINCREMENT, time REAL, level TEXT, router TEXT,
                                     action TEXT, detail TEXT);
CREATE TABLE IF NOT EXISTS events (n INTEGER PRIMARY KEY, t REAL, kind TEXT, router TEXT, title TEXT, detail TEXT,
                                   mac TEXT, alert INTEGER, ack INTEGER);
CREATE INDEX IF NOT EXISTS events_open ON events (alert, ack);
CREATE TABLE IF NOT EXISTS metrics (t REAL, router TEXT, cpu REAL, mem REAL);
CREATE INDEX IF NOT EXISTS metrics_rt ON metrics (router, t);
CREATE TABLE IF NOT EXISTS vault (name TEXT PRIMARY KEY, nonce BLOB NOT NULL, data BLOB NOT NULL, updated REAL);
"""


class Db:
    def __init__(self, path: Path) -> None:
        self.path = path
        path.parent.mkdir(parents=True, exist_ok=True)
        self._lock = threading.Lock()
        self._con = sqlite3.connect(str(path), check_same_thread=False, timeout=30)
        self._con.row_factory = sqlite3.Row
        with self._lock:
            self._con.execute("PRAGMA journal_mode=WAL")
            self._con.execute("PRAGMA synchronous=NORMAL")
            self._con.executescript(SCHEMA)
            self._con.commit()

    def run(self, sql: str, args: tuple | list = ()) -> int:
        """A write; returns the last row id."""
        with self._lock:
            cur = self._con.execute(sql, args)
            self._con.commit()
            return cur.lastrowid

    def many(self, sql: str, rows: list) -> None:
        with self._lock:
            self._con.executemany(sql, rows)
            self._con.commit()

    def all(self, sql: str, args: tuple | list = ()) -> list:
        with self._lock:
            return [dict(r) for r in self._con.execute(sql, args).fetchall()]

    def one(self, sql: str, args: tuple | list = ()):
        rows = self.all(sql, args)
        return rows[0] if rows else None

    # ---- small JSON values ------------------------------------------------------------------------------------
    def kv_get(self, key: str, default=None):
        r = self.one("SELECT value FROM kv WHERE key = ?", (key,))
        if not r:
            return default
        try:
            return json.loads(r["value"])
        except ValueError:
            return default

    def kv_set(self, key: str, value) -> None:
        self.run("INSERT INTO kv (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                 (key, json.dumps(value)))

    def kv_del(self, key: str) -> None:
        self.run("DELETE FROM kv WHERE key = ?", (key,))


_DB: dict = {"db": None}
_DB_LOCK = threading.Lock()


def get() -> Db:
    """The one database of this RouterDash: ROUTERDASH_DATA/routerdash.db (server) or next to the settings (desktop)."""
    if _DB["db"] is None:
        with _DB_LOCK:
            if _DB["db"] is None:
                from . import runtime
                if runtime.SERVER:
                    path = runtime.DATA_DIR / "routerdash.db"
                else:
                    from .store import _config_dir
                    path = _config_dir() / "routerdash.db"
                _DB["db"] = Db(path)
    return _DB["db"]
