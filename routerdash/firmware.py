"""Firmware tracking: which firmware each router runs, when that changed, and what changed after it.

The history is kept in the settings store under "firmware", apart from the Activity Log, so clearing the log keeps
it. Per router, newest last:

    {"version": "R2.61", "first_seen": 1797620000.0, "prev": "R2.59.1" | None, "notes": [{"t", "kind", "text"}]}

prev is None for the first version RouterDash saw: it can't know when that one arrived. Notes:
- "refused": a page this firmware no longer shows. Recorded whenever it is first seen.
- "error": a new kind of read error in the WATCH_DAYS after a change, so the next update's effects are on record.
Each kind of note is kept once per version (numbers in the text are ignored when comparing), never every cycle.
"""
from __future__ import annotations

import re
import threading
import time

WATCH_DAYS = 7
MAX_VERSIONS = 12
MAX_NOTES = 40
NAMES = {"jio": "Jio Gateway", "tplink": "TP-Link Router"}

_lock = threading.Lock()
_store = None
_activity = None


def init(store, activity) -> None:
    global _store, _activity
    _store, _activity = store, activity


def _load() -> dict:
    return {k: [dict(v, notes=list(v.get("notes") or [])) for v in h] for k, h in dict(_store.load().get("firmware") or {}).items()}


def _same(a: str, b: str) -> bool:
    key = lambda s: re.sub(r"\d+", "#", s.lower())[:90]  # noqa: E731
    return key(a) == key(b)


def observe(router: str, version: str) -> None:
    """Called after every complete read of a router with the firmware version it reported."""
    version = (version or "").strip()
    if not version or _store is None or router not in NAMES:
        return
    with _lock:
        d = _load()
        h = d.get(router) or []
        if h and h[-1]["version"] == version:
            return
        prev = h[-1]["version"] if h else None
        h.append({"version": version, "first_seen": time.time(), "prev": prev, "notes": []})
        d[router] = h[-MAX_VERSIONS:]
        _store.set_value("firmware", d)
    if prev:
        _activity.add("warn", router, "Firmware changed", f"{NAMES[router]}: {prev} → {version}. What changes over the next "
                      f"{WATCH_DAYS} days is kept in Logs › Firmware.")
    else:
        _activity.add("info", router, "Firmware", f"{NAMES[router]} runs {version} (first seen by RouterDash)")


def note(router: str, text: str, kind: str = "error") -> None:
    """Attach what changed to the router's current firmware, once. Errors only in the WATCH_DAYS after a change;
    refused pages always."""
    text = (text or "").strip()
    if not text or _store is None:
        return
    with _lock:
        d = _load()
        h = d.get(router) or []
        if not h:
            return
        cur = h[-1]
        if kind == "error" and (not cur.get("prev") or time.time() - cur["first_seen"] > WATCH_DAYS * 86400):
            return
        if len(cur["notes"]) >= MAX_NOTES or any(_same(n["text"], text) for n in cur["notes"]):
            return
        cur["notes"].append({"t": time.time(), "kind": kind, "text": text[:300]})
        _store.set_value("firmware", d)
    _activity.add("warn", router, "Firmware", f"{cur['version']}: {text[:300]}")


def entries() -> list:
    """The history as rows for Logs › Firmware, newest first."""
    out = []
    for router, h in _load().items():
        for v in h:
            out.append({"time": v["first_seen"], "router": router, "version": v["version"], "kind": "changed" if v.get("prev") else "first",
                        "level": "warn" if v.get("prev") else "info",
                        "detail": f"Changed from {v['prev']}" if v.get("prev") else "First version RouterDash saw (when it arrived isn't known)"})
            for n in v["notes"]:
                out.append({"time": n["t"], "router": router, "version": v["version"], "kind": n["kind"],
                            "level": "error" if n["kind"] == "error" else "warn", "detail": n["text"]})
    out.sort(key=lambda e: -e["time"])
    return out
