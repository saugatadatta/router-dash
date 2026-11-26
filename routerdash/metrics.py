"""CPU / memory history of both routers, kept for the last 24 hours (Overview > CPU and memory).

TP-Link Router: the live samples (every 5-30 s) averaged into one point a minute. Jio Gateway: one point per reading
(~9 s on the gateway, so every 5 min in the background). Stored in the database; points older than KEEP are dropped.
"""
from __future__ import annotations

import threading
import time

from . import db as dbmod

KEEP = 25 * 3600              # a little over 24 h, so the chart's left edge is always filled
_pending: dict = {}           # router -> sums being averaged into the next point
_last_write: dict = {}        # router -> when its last point was written
_lock = threading.Lock()
_last_prune = {"t": 0.0}


def _num(v):
    try:
        return float(v)
    except (TypeError, ValueError):
        return None


def add(router: str, cpu, mem, every: float = 0) -> None:
    """One reading. With every > 0, readings are averaged and written as one point per `every` seconds."""
    cpu, mem = _num(cpu), _num(mem)
    if cpu is None and mem is None:
        return
    now = time.time()
    if every <= 0:
        _write(router, now, cpu, mem)
        return
    with _lock:
        p = _pending.setdefault(router, {"cpu": 0.0, "mem": 0.0, "nc": 0, "nm": 0})
        if cpu is not None:
            p["cpu"] += cpu
            p["nc"] += 1
        if mem is not None:
            p["mem"] += mem
            p["nm"] += 1
        if now - _last_write.get(router, 0) < every:     # the first reading is written at once, then one per interval
            return
        point = (p["cpu"] / p["nc"] if p["nc"] else None, p["mem"] / p["nm"] if p["nm"] else None)
        del _pending[router]
        _last_write[router] = now
    _write(router, now, *point)


def _write(router: str, t: float, cpu, mem) -> None:
    try:
        d = dbmod.get()
        d.run("INSERT INTO metrics (t, router, cpu, mem) VALUES (?, ?, ?, ?)",
              (t, router, None if cpu is None else round(cpu, 1), None if mem is None else round(mem, 1)))
        if t - _last_prune["t"] > 600:
            _last_prune["t"] = t
            d.run("DELETE FROM metrics WHERE t < ?", (t - KEEP,))
    except Exception:  # noqa: BLE001 - history is a bonus; never breaks the live view
        pass


def history(hours: float = 24) -> dict:
    since = time.time() - hours * 3600
    rows = dbmod.get().all("SELECT t, router, cpu, mem FROM metrics WHERE t >= ? ORDER BY t", (since,))
    out: dict = {"tplink": [], "jio": []}
    for r in rows:
        if r["router"] in out:
            out[r["router"]].append([round(r["t"]), r["cpu"], r["mem"]])
    return out
