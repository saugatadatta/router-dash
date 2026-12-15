"""Traffic history: the home's download / upload and each device's, one point a minute, kept for the last 24 hours.

Averaged from the live TP-Link readings (every 2 s, page open or not) and stored in the database, so the Traffic page
can show 6 and 24 hours, and its 10-60 minute views are filled again straight after a restart. About 1,440 points a
day for the home and the same per device; anything older than KEEP is dropped.
"""
from __future__ import annotations

import threading
import time

from . import db as dbmod

KEEP = 25 * 3600              # a little over 24 h, so the chart's left edge is always filled
SCHEMA = (
    "CREATE TABLE IF NOT EXISTS traffic_min (t REAL PRIMARY KEY, down REAL, up REAL)",
    "CREATE TABLE IF NOT EXISTS client_min (t REAL, mac TEXT, down REAL, up REAL)",
    "CREATE INDEX IF NOT EXISTS client_min_t ON client_min (t)",
)
_acc: dict = {"m": None, "n": 0, "d": 0.0, "u": 0.0, "c": {}}   # the minute being averaged
_lock = threading.Lock()
_last_prune = {"t": 0.0}
_cache: dict = {}             # since-minute -> (when read, {mac: [(down, up, t), ...]})


def start() -> None:
    d = dbmod.get()
    for sql in SCHEMA:
        d.run(sql)


def add(t: float, down, up, rates: list) -> None:
    """One live reading: the home's bit rates and every device's. A finished minute is written as one point."""
    m, done = int(t // 60), None
    with _lock:
        if _acc["m"] is not None and _acc["m"] != m and _acc["n"]:
            done = {"m": _acc["m"], "n": _acc["n"], "d": _acc["d"], "u": _acc["u"], "c": _acc["c"]}
            _acc.update(n=0, d=0.0, u=0.0, c={})
        _acc["m"] = m
        _acc["n"] += 1
        _acc["d"] += float(down or 0)
        _acc["u"] += float(up or 0)
        for c in rates or []:
            mac = c.get("mac")
            if not mac:
                continue
            s = _acc["c"].setdefault(mac, [0.0, 0.0, 0])
            s[0] += float(c.get("down_bps") or 0)
            s[1] += float(c.get("up_bps") or 0)
            s[2] += 1
    if done:
        _write(done)


def _write(p: dict) -> None:
    try:
        t = p["m"] * 60 + 30                        # the middle of the minute
        d = dbmod.get()
        d.run("INSERT OR REPLACE INTO traffic_min (t, down, up) VALUES (?, ?, ?)",
              (t, round(p["d"] / p["n"]), round(p["u"] / p["n"])))
        d.many("INSERT INTO client_min (t, mac, down, up) VALUES (?, ?, ?, ?)",
               [(t, mac, round(s[0] / s[2]), round(s[1] / s[2])) for mac, s in p["c"].items() if s[2]])
        if t - _last_prune["t"] > 600:
            _last_prune["t"] = t
            d.run("DELETE FROM traffic_min WHERE t < ?", (t - KEEP,))
            d.run("DELETE FROM client_min WHERE t < ?", (t - KEEP,))
    except Exception:  # noqa: BLE001 - history is a bonus; never breaks the live view
        pass


def home(hours: float = 24) -> list:
    """[[t, down_bps, up_bps], ...] oldest first, one a minute."""
    since = time.time() - min(24.0, max(0.1, hours)) * 3600
    return [[r["t"], r["down"], r["up"]] for r in
            dbmod.get().all("SELECT t, down, up FROM traffic_min WHERE t >= ? ORDER BY t", (since,))]


def clients_since(since: float) -> dict:
    """{mac: [(down_bps, up_bps, t), ...]} since `since`, oldest first. Read at most once a minute per window, so the
    Traffic page's poll stays light."""
    key = int(since // 300)
    hit = _cache.get(key)
    if hit and time.time() - hit[0] < 60:
        return hit[1]
    out: dict = {}
    for r in dbmod.get().all("SELECT t, mac, down, up FROM client_min WHERE t >= ? ORDER BY t", (since,)):
        out.setdefault(r["mac"], []).append((r["down"], r["up"], r["t"]))
    _cache.clear()
    _cache[key] = (time.time(), out)
    return out


def merged(saved: list | None, recent) -> list:
    """A device's saved minute points from before its in-memory readings begin, then those readings."""
    recent = list(recent or [])
    if not saved:
        return recent
    first = recent[0][2] if recent else float("inf")
    return [p for p in saved if p[2] < first - 30] + recent
