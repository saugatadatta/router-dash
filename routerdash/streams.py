"""Likely sources of the traffic the TP-Link Router couldn't name ("Not recognised").

The router's app recognition misses many services (SonyLIV, ZEE5 ... and anything over encrypted QUIC), and the
AdGuard Home servers see the whole home as one public address, so nothing records which device fetched what. This
makes an estimate from two things RouterDash does see:
  1. when each device is busy - from the live per-device speeds, kept here as "busy windows" (from when RouterDash
     started recording them; 35 days);
  2. which streaming services the home looked up in AdGuard's query log.
A service looked up during (or just before) a device's busy windows is a likely source of that device's traffic;
the busier the windows it lines up with, the likelier. Services the router already recognised for the device are
left out, since their traffic is already named. An estimate - another device streaming at the same time muddies it.
"""
from __future__ import annotations

import re
import threading
import time

from . import db as dbmod
from .events import norm_mac

BUSY_BPS = 100_000          # bytes/s, down + up (about 0.8 Mbit/s): streaming video, big downloads
GAP = 90                    # seconds below that still count as the same session
MIN_LEN = 60                # sessions shorter than this aren't kept
KEEP = 35 * 86400
LEAD, TAIL = 180, 30        # a lookup up to 3 min before a session (or 30 s after its last reading) counts for it

# name, AdGuard search terms (each a piece of the looked-up domain), words that mean the router already named it
SERVICES = [
    ("SonyLIV", ["sonyliv"], ["sonyliv", "sony liv"]),
    ("ZEE5", ["zee5"], ["zee5"]),
    ("JioHotstar", ["hotstar"], ["hotstar"]),
    ("JioCinema", ["jiocinema"], ["jiocinema", "jio cinema"]),
    ("Netflix", ["netflix", "nflxvideo", "nflxso"], ["netflix"]),
    ("Prime Video", ["primevideo", "aiv-cdn", "aiv-delivery", "amazonvideo"], ["prime video", "primevideo", "amazon video"]),
    ("YouTube", ["googlevideo", "youtube"], ["youtube"]),
    ("MX Player", ["mxplay"], ["mx player", "mxplayer"]),
    ("Sun NXT", ["sunnxt"], ["sun nxt", "sunnxt"]),
    ("aha", ["aha.video", "ahavideo"], ["aha"]),
    ("hoichoi", ["hoichoi"], ["hoichoi"]),
    ("Klikk", ["klikk"], ["klikk"]),
    ("Addatimes", ["addatimes"], ["addatimes"]),
    ("ALTT", ["altbalaji", "altt.co"], ["altbalaji", "altt"]),
    ("Eros Now", ["erosnow"], ["eros"]),
    ("discovery+", ["discoveryplus"], ["discovery"]),
    ("Lionsgate Play", ["lionsgateplay"], ["lionsgate"]),
    ("ShemarooMe", ["shemaroo"], ["shemaroo"]),
    ("Chaupal", ["chaupal"], ["chaupal"]),
    ("Airtel Xstream", ["airtelxstream"], ["xstream"]),
    ("Tata Play", ["tataplay", "tatasky"], ["tata play", "tata sky"]),
    ("Apple TV", ["tv.apple.com", "hls.itunes"], ["apple tv"]),
    ("Spotify", ["spotify", "scdn.co"], ["spotify"]),
    ("JioSaavn", ["jiosaavn", "saavn"], ["saavn"]),
    ("Twitch", ["twitch", "ttvnw"], ["twitch"]),
    ("VIDAA (Hisense TV)", ["vidaa", "hismarttv"], ["vidaa"]),
]

_open: dict = {}            # mac -> [start, last busy reading, bytes, last reading]
_lock = threading.Lock()
_ready = {"done": False, "pruned": 0.0}


def _db():
    d = dbmod.get()
    if not _ready["done"]:
        d.run("CREATE TABLE IF NOT EXISTS busy (mac TEXT, t0 REAL, t1 REAL, bytes REAL)")
        d.run("CREATE INDEX IF NOT EXISTS busy_mt ON busy (mac, t0)")
        if d.kv_get("busy_since") is None:
            d.kv_set("busy_since", time.time())
        _ready["done"] = True
    return d


def _close(mac: str, w: list) -> None:
    if w[1] - w[0] >= MIN_LEN:
        _db().run("INSERT INTO busy (mac, t0, t1, bytes) VALUES (?, ?, ?, ?)", (mac, w[0], w[1], w[2]))


def observe(rates: list, now: float) -> None:
    """One live reading of every device's speed (bytes/s)."""
    try:
        with _lock:
            seen = set()
            for c in rates:
                mac = norm_mac(str(c.get("mac") or ""))
                if not mac:
                    continue
                seen.add(mac)
                bps = float(c.get("down_bps") or 0) + float(c.get("up_bps") or 0)
                w = _open.get(mac)
                if bps >= BUSY_BPS:
                    if w and now - w[1] <= GAP:
                        w[2] += bps * max(0.0, min(now - w[3], GAP)); w[1] = now; w[3] = now
                    else:
                        if w:
                            _close(mac, w)
                        _open[mac] = [now, now, 0.0, now]
                elif w:
                    w[3] = now
                    if now - w[1] > GAP:
                        _close(mac, w); del _open[mac]
            for mac in [m for m, w in _open.items() if m not in seen and now - w[1] > GAP]:
                _close(mac, _open.pop(mac))
            if now - _ready["pruned"] > 3600:
                _ready["pruned"] = now
                _db().run("DELETE FROM busy WHERE t1 < ?", (now - KEEP,))
    except Exception:  # noqa: BLE001 - recording never breaks the live view
        pass


def windows(mac: str | None, since: float) -> list:
    """Busy windows from `since` on: [(mac, t0, t1, bytes)], the ones still open included."""
    d = _db()
    q, args = "SELECT mac, t0, t1, bytes FROM busy WHERE t1 >= ?", [since]
    if mac:
        mac = norm_mac(mac)
        q += " AND mac = ?"; args.append(mac)
    out = [(r["mac"], r["t0"], r["t1"], r["bytes"]) for r in d.all(q, args)]
    with _lock:
        out += [(m, w[0], w[1], w[2]) for m, w in _open.items() if w[1] >= since and (not mac or m == mac) and w[1] - w[0] >= 1]
    return sorted(out, key=lambda x: x[1])


def recorded_since() -> float:
    return float(_db().kv_get("busy_since") or time.time())


def _norm(s: str) -> str:
    return re.sub(r"[^a-z0-9 ]+", " ", str(s or "").lower())


def estimate(mac: str | None, since: float, lookups_for, known: list) -> dict:
    """lookups_for(term) -> [timestamps] (the home's AdGuard lookups whose domain contains term, from `since`).
    Returns the services lined up with the busy windows, likeliest first."""
    ws = windows(mac, since)
    total_b = sum(w[3] for w in ws) or 0.0
    total_s = sum(w[2] - w[1] for w in ws)
    named = " | ".join(_norm(k) for k in known)
    out = []
    for name, terms, words in SERVICES:
        if named and any(_norm(w).strip() and _norm(w).strip() in named for w in words):
            continue                                              # the router already names this one for the device
        ts = sorted({t for term in terms for t in lookups_for(term)})
        if not ts:
            continue
        hit_b = hit_s = 0.0
        hits = 0
        for _, t0, t1, b in ws:
            n = sum(1 for t in ts if t0 - LEAD <= t <= t1 + TAIL)
            if n:
                hit_b += b; hit_s += t1 - t0; hits += n
        if hits:
            out.append({"name": name, "bytes": round(hit_b), "seconds": round(hit_s), "lookups": hits,
                        "share": round(hit_b / total_b, 3) if total_b else 0})
    out.sort(key=lambda x: (-x["bytes"], -x["lookups"]))
    return {"busy": {"sessions": len(ws), "seconds": round(total_s), "bytes": round(total_b)}, "services": out}
