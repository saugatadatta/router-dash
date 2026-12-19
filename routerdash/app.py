"""RouterDash - one page for the Jio Gateway + TP-Link router pair.

Runs on 127.0.0.1 only. Every state-changing call needs the per-run token that is embedded
in the page, and the Host header must be the local address, so other websites open in the
same browser cannot drive the routers (CSRF / DNS-rebinding).
"""
from __future__ import annotations

import io
import ipaddress
import json
import os
import re
import secrets
import socket
import threading
import time
from collections import deque
from functools import wraps

import qrcode
import qrcode.image.svg
from flask import Flask, Response, abort, jsonify, redirect, render_template, request, send_file, stream_with_context

from . import adguard as adguard_mod
from . import auth as auth_mod
from . import demo as demo_mod
from .activity import ActivityLog
from .events import Tracker, norm_mac
from . import jio as jio_mod
from .jio import Jio, JioError, jio_password_problem
from . import metrics
from . import trafhist
from . import vpnfollow
from . import runtime
from .store import ROUTERS, Store
from . import security as security_mod
from . import speedtests
from . import qlstream
from . import firmware as firmware_mod
from . import tplink as tplink_mod
from . import vpnwatch
from .tplink import TpLink, TplinkError, rewrite_endpoint

if runtime.SERVER:       # Docker: everything in the SQLite database, router passwords in the encrypted vault
    from .serverstore import DbActivityLog, DbStore, DbTracker
    store = DbStore()
    activity = DbActivityLog()
    tracker = DbTracker()
else:
    store = Store()
    activity = ActivityLog(store.path.parent / "activity.jsonl")
    tracker = Tracker(store.path.parent)     # devices seen + the event timeline (see events.py)
AUTH = auth_mod.Auth(store)                  # optional app sign-in (Settings -> App Sign-In)
firmware_mod.init(store, activity)           # firmware versions and what changed after each (Logs -> Firmware)
_JIO_PAGE_NAMES = {"maptConfiguration.html": "MAP-T", "upnpConfig.html": "UPnP"}
jio_mod.ON_REFUSED = lambda page: firmware_mod.note(
    "jio", f"Doesn't show {page}" + (f" ({_JIO_PAGE_NAMES[page]})" if page in _JIO_PAGE_NAMES else "")
    + " - RouterDash shows it as unknown", kind="refused")


def _demo_started(ip: str) -> None:
    """Count every demo turn (kept across restarts) for the badge in Settings -> Sign-In."""
    d = dict(store.load().get("demo_stats") or {})
    d["count"] = int(d.get("count") or 0) + 1
    d["last"] = time.time()
    store.set_value("demo_stats", d)


DEMO = auth_mod.DemoQueue(on_start=_demo_started)   # one demo visitor at a time (Settings -> Sign-In)
_OPEN_PATHS = frozenset({"/login", "/api/auth/login", "/api/demo/queue", "/static/style.css", "/static/theme.js", "/static/login.js"})  # reachable signed out


# ---- Stop / Start: RouterDash can be told to leave both routers alone (the red button in the header) -------------
class RoutersPaused(Exception):
    """Raised instead of contacting a router while collection is stopped."""


_saved_pause = store.load().get("collect_paused") or {}
_pause: dict = {"since": _saved_pause.get("since"), "until": _saved_pause.get("until")}   # until: start again by itself
_pause_lock = threading.Lock()
PAUSE_MINUTES = (5, 15, 30, 60, 0)          # 0 = until Start is pressed


def paused() -> bool:
    if _pause["since"] and _pause["until"] and time.time() >= _pause["until"]:
        with _pause_lock:                    # many threads ask; only the first one starts collecting again and logs it
            if _pause["since"] and _pause["until"] and time.time() >= _pause["until"]:
                mins = round((_pause["until"] - _pause["since"]) / 60)
                set_paused(False)
                _cache.update(t=0.0)
                activity.info("app", "Collection started", f"automatically, {mins} min after Stop - reading both routers again")
    return bool(_pause["since"])


def set_paused(on: bool, minutes: int = 0) -> None:
    _pause["since"] = time.time() if on else None
    _pause["until"] = _pause["since"] + minutes * 60 if on and minutes else None
    store.set_value("collect_paused", {"since": _pause["since"], "until": _pause["until"]} if on else None)
    if on:                                   # log out of both routers now, so their own pages and apps are free
        tplink_mod.forget_session()
        jio_mod.forget_session()


TOKEN = secrets.token_urlsafe(32)
# The sign-in page and demo dashboards get their own page tokens, so nobody outside learns the Admin page's TOKEN.
# Each is accepted only for the few requests those pages make.
LOGIN_TOKEN = secrets.token_urlsafe(32)
DEMO_TOKEN = secrets.token_urlsafe(32)
DEMO_MAX_STREAMS = 2          # live streams one demo visitor may hold open at once
_TOKEN_PATHS = {LOGIN_TOKEN: frozenset({"/api/auth/login", "/api/auth/logout"}),
                DEMO_TOKEN: frozenset({"/api/auth/logout"})}
_cache: dict = {"t": 0.0, "data": None}
# While the first read waits on the Jio Gateway's login (often ~10 s), the TP-Link half is already here: pages open
# with it and fill in the Jio Gateway when its read finishes.
_partial: dict = {"data": None}
JIO_PENDING = "Signing in to the Jio Gateway…"
_cache_lock = threading.Lock()
_collect_lock = threading.Lock()
CACHE_SECONDS = 60  # the Jio Gateway is slow (~10 s just to log in); Refresh forces a new read
NAMES = {"tplink": "TP-Link", "jio": "Jio"}
# Live read progress for the loading screen: {router: {"state": idle|reading|done|error, "since": ts, "took": s}}
_progress: dict = {r: {"state": "idle", "since": 0.0, "took": None} for r in ROUTERS}
_last_timing: dict = {"tplink": 8.0, "jio": 28.0}  # seed estimates; replaced by real timings

# Live TP-Link status: a background thread captures from start-up, page open or not - the full sample every
# LIVE_EVERY seconds, and with the "2 s" pace (default) the two speed reads every 2 s in between. LIVE_WATCH: how long
# after the last /api/live request a page counts as open (it only keeps the Jio session warm).
LIVE_EVERY, LIVE_WATCH = 5, 30
# While the app is open the Jio session is kept warm with one small page request a minute
# (logging in again costs ~10 s). TP-Link stays warm through the 5 s live sampling.
JIO_KEEPALIVE = 60
# The live samples and each device's rates are kept for the last hour (by time): the Traffic page shows 10, 15, 30 or
# 60 minutes of them. 2 s pace = 1800 points an hour, so the buffers are capped a little above that.
LIVE_KEEP = 3660
_live: dict = {"samples": deque(maxlen=2000), "last_req": 0.0, "error": None, "started": False,
               "rate": 2,   # speeds every 2 s, streamed live (the old 2 s / 5 s choice is gone) "last_full": None,
               "jio_alive": None, "jio_last": 0.0, "traffic": None,
               # latest per-client rates + each client's history (last hour) for the row trend lines
               "clients": [], "clients_t": 0.0, "client_hist": {},
               "vpn_next": 0.0}   # VPN Merge tunnel speeds: when to read them next (paused for a while if the read fails)
CLIENT_HIST = 2000
CLIENT_POINTS = 60         # a row's trend line: the chosen window averaged into this many points
# A rename is held for 2 minutes so a live sample read just before the router applied it can't bring the old name back.
RENAME_HOLD = 120
_usage_all: dict = {}   # period -> Traffic's All devices / All apps reading (kept 5 min)
_usage_prog: dict = {}  # period -> how far that reading has got, for the report's loading bar
_renamed: dict = {}   # normalised MAC -> (new name, time)


def _apply_renames(clients) -> None:
    now = time.time()
    for k in [k for k, (_, t) in _renamed.items() if now - t > RENAME_HOLD]:
        del _renamed[k]
    for c in clients or []:
        hit = _renamed.get(tplink_mod._mac(c.get("mac", "")))
        if hit:
            c["name"] = hit[0]
TRAFFIC_EVERY = 6  # also read today's traffic statistics every 6th sample (30 s), in the same session


def _jio_keepalive() -> None:
    try:
        with jio_client().session() as j:
            j.page("wifiOnOff.html")  # smallest page that needs a login
        _live["jio_alive"], _live["jio_last"] = True, time.time()
    except Exception:  # noqa: BLE001
        _live["jio_alive"], _live["jio_last"] = False, time.time()


FAST_EVERY = 2   # capture pace "2 s": the two speed reads every 2 s (the full sample stays at LIVE_EVERY = 5 s)


def _live_loop() -> None:
    next_at = next_jio = last_full = 0.0
    n = fails = 0
    while True:
        time.sleep(0.25)       # fine enough for the 2 s pace without drifting
        if paused():           # Stop pressed: no router contact at all (sessions were logged out when it was pressed)
            continue
        # Capture never depends on a page being open: from start-up, at the chosen pace (2 s speeds + 5 s full
        # sample, or 5 s), in both versions. Stop (the power button) is the only thing that pauses it.
        watching = time.time() - _live["last_req"] <= LIVE_WATCH
        if watching and time.time() >= next_jio:
            next_jio = time.time() + JIO_KEEPALIVE
            threading.Thread(target=_jio_keepalive, name="routerdash-jio-keepalive", daemon=True).start()
        if not watching:
            jio_mod.reap_idle()                  # no page in view: the Jio session is not kept warm
        if time.time() - _remote["t"] >= REMOTE_EVERY and not _remote["running"]:
            _remote["t"] = time.time()   # claim the slot so the check isn't started twice
            threading.Thread(target=run_remote_check, kwargs={"auto_fix": True}, name="routerdash-remote-check", daemon=True).start()
        if time.time() < next_at:
            continue
        # pace "2 s": only the two speed reads every 2 s, the full sample (CPU, memory, tracking, WireGuard ...)
        # every 5 s; pace "5 s": the full sample every 5 s
        fast = _live["rate"] == FAST_EVERY
        every = FAST_EVERY if fast else LIVE_EVERY
        next_at = time.time() + every
        full = not fast or time.time() - last_full >= LIVE_EVERY - 0.5
        try:
            with tplink_client().session() as t:
                if full:
                    sample = t.live()
                    last_full = time.time()
                    _live["last_full"] = {k: v for k, v in sample.items() if k != "client_rates"}
                    sample["full"] = 1           # a real CPU / memory reading (the 2 s samples repeat the last one)
                else:
                    sample = {**(_live["last_full"] or {}), **t.speeds()}   # CPU / memory etc. from the last full sample
                # VPN Merge tunnel speeds go with each reading while a page is open (one small read), so the Network
                # Map and VPN Merge play them back like every other live number: {profile key: [down, up, status]}
                if (watching or _vwi["enabled"]) and time.time() >= _live["vpn_next"]:
                    try:
                        sample["vpn"] = {x["key"]: [x["down_bps"] or 0, x["up_bps"] or 0, x["status"]]
                                         for x in t.vpn_speeds() if x["enabled"] or x["status"] == "connected"}
                    except Exception:  # noqa: BLE001 - VPN Merge unreadable (older firmware, busy): keep the speeds without it
                        _live["vpn_next"] = time.time() + 300
                rates = sample.pop("client_rates", [])   # kept apart so the sample history stays small
                _apply_renames(rates)
                if full:
                    _track_tplink(rates, sample)
                _live["samples"].append(sample)
                while _live["samples"] and sample["t"] - _live["samples"][0]["t"] > LIVE_KEEP:
                    _live["samples"].popleft()
                _live["clients"], _live["clients_t"] = rates, sample["t"]
                trafhist.add(sample["t"], sample.get("down_bps"), sample.get("up_bps"), rates)   # one point a minute, kept 24 h
                hist, now = _live["client_hist"], sample["t"]
                for c in rates:                          # each device's last hour, at whatever pace
                    h = hist.setdefault(c["mac"], deque(maxlen=CLIENT_HIST))
                    h.append((c["down_bps"], c["up_bps"], now))
                    while h and now - h[0][2] > LIVE_KEEP:
                        h.popleft()
                for mac in [m for m in hist if m not in {c["mac"] for c in rates}]:
                    del hist[mac]
                if full and n % TRAFFIC_EVERY == 0:
                    try:   # keep the last good traffic data if this read fails
                        _live["traffic"] = t.traffic("today") | {"t": time.time()}
                    except TplinkError:
                        pass
            if full:
                n += 1
                metrics.add("tplink", sample.get("cpu"), sample.get("mem"), every=60)   # one history point a minute
            _live["error"] = None
            if fails:
                activity.ok("tplink", "Connection restored", f"reading again after {fails} failed attempt(s)")
            fails = 0
        except RoutersPaused:
            pass
        except Exception as e:  # noqa: BLE001
            _live["error"] = str(e)[:200]
            fails += 1
            if fails == 1:
                activity.error("tplink", "Live read failed", _live["error"])
            # self-healing: start over with a fresh login, and back off (5 s, 10 s ... up to 5 min) while it keeps failing
            tplink_mod.forget_session()
            next_at = time.time() + min(300, every * 2 ** min(fails - 1, 6))


# ---- Server mode: keep everything current with no page open (summary, Jio clients, Jio CPU / memory) ----------------
SERVER_SUMMARY_EVERY = 300


def _server_collector() -> None:
    time.sleep(5)                                    # let the web server come up first
    wait = 0.0
    while True:
        if not paused():
            ok = True
            try:
                refresh_summary()                        # both routers: clients, WAN, tracking (+ Jio details)
                d = _cache["data"] or {}
                ok = not any("error" in (d.get(r) or {"error": 1}) for r in ROUTERS)
            except Exception as e:  # noqa: BLE001
                ok = False
                activity.error("app", "Background read", str(e)[:200])
            if not paused() and not _jio_load["running"]:
                _jio_load["running"] = True
                _refresh_jio_load()                      # Jio CPU / memory for the 24 h history
            wait = SERVER_SUMMARY_EVERY if ok else min(SERVER_SUMMARY_EVERY, max(60.0, wait * 2 or 60.0))
        else:
            wait = 15
        time.sleep(wait)


def refresh_summary(fresh: bool = True, asked: float | None = None, only: str | None = None) -> dict:
    """Read both routers into the summary cache (one read at a time; a caller that waited reuses a newer result).
    only="tplink": read just the TP-Link Router and keep the Jio Gateway's last reading (Refresh on a TP-Link page)."""
    asked = asked or time.time()
    with _collect_lock:
        with _cache_lock:
            d, t = _cache["data"], _cache["t"]
        if d and (t >= asked or (not fresh and time.time() - t < CACHE_SECONDS)):
            return d
        data = collect(only=only if d else None, prev=d)
        with _cache_lock:
            _cache.update(t=time.time(), data=data)
        return data


def _client_trend(h, window: float) -> list:
    """A device's rates over the last `window` seconds, averaged into CLIENT_POINTS even time slots (oldest first);
    a slot with no reading is skipped. Keeps the poll small whatever the pace."""
    if not h:
        return []
    h = list(h)
    end = h[-1][2]
    start, size = end - window, window / CLIENT_POINTS
    slots: dict = {}
    for d, u, t in list(h):          # a copy: the live thread may append while this runs
        if t < start:
            continue
        k = min(CLIENT_POINTS - 1, int((t - start) / size))
        s = slots.setdefault(k, [0, 0, 0])
        s[0] += d or 0
        s[1] += u or 0
        s[2] += 1
    return [[round(s[0] / s[2]), round(s[1] / s[2]), round(start + (k + .5) * size, 1)] for k, s in sorted(slots.items())]


def _track_tplink(rates: list, sample: dict) -> None:
    try:
        tracker.observe("tplink", rates)
        up = sample.get("wan_uptime_s")
        up = int(up) if str(up or "").isdigit() else None
        prev = tracker.state.get("tp_wan_uptime")
        if up is not None:
            if prev is not None and up + 30 < prev:
                tracker.note("network", "tplink", "TP-Link Router's internet connection restarted",
                             f"WAN connection up for {up} s (was {prev // 60} min)")
            tracker.state["tp_wan_uptime"] = up
    except Exception:  # noqa: BLE001 - tracking never breaks the live view
        pass


def _track_jio(clients: list, wan: dict | None = None) -> None:
    try:
        tracker.observe("jio", [{"mac": c.get("mac"), "ip": c.get("ipv4") or c.get("ip"), "name": c.get("name")} for c in clients])
        if wan:
            tracker.change("jio_wan4", wan.get("ipv4"), "jio", lambda a, b: f"Jio Gateway's IPv4 changed: {a} → {b}")
            v6 = ", ".join(sorted(wan.get("ipv6") or []))
            tracker.change("jio_wan6", v6, "jio", lambda a, b: "Jio Gateway's IPv6 changed", f"now {v6}")
            tracker.change("jio_gpon", wan.get("gpon"), "jio", lambda a, b: f"Fibre (GPON) state: {a} → {b}",
                           "O5 is in service; anything else means the fibre link is down or re-registering.")
    except Exception:  # noqa: BLE001
        pass


def _home_mbps():
    """The home's current internet use (TP-Link WAN, down + up) in Mbps, or None without a fresh live reading."""
    if not _live["samples"]:
        return None
    last = _live["samples"][-1]
    if time.time() - last.get("t", 0) > 60:
        return None
    return ((last.get("down_bps") or 0) + (last.get("up_bps") or 0)) / 1e6


# ---- AdGuard Home kept warm ----------------------------------------------------------------------------------
# Read once at start-up (without waiting for the Jio Gateway's login), then every AG_WARM_EVERY s while RouterDash is
# open in a browser: each server's status and statistics, and the query log reader keeps going at its slow pace. So
# SecureDNS opens at once. Memory only - nothing from AdGuard is stored.
AG_WARM_EVERY, AG_FRESH, AG_WATCH = 10, 15, 60
_ag_warm: dict = {"each": None, "feed": None}


def _ag_read_each(servers: list) -> list:
    res = _ag_each(servers, lambda c: {"status": c.status(), "stats": c.stats()})
    _ag_warm["each"] = (time.time(), [s["id"] for s in servers], res)
    return res


def _ag_warm_loop() -> None:
    first = True
    while True:
        try:
            if not paused() and (first or time.time() - _live["last_req"] <= AG_WATCH):
                servers = ag_servers()
                if servers:
                    if _ag_warm["feed"]:
                        _ag_warm["feed"].keep()
                    _ag_read_each(servers)
                first = False
        except Exception:  # noqa: BLE001 - warming is a nicety; SecureDNS reads for itself when it can't
            pass
        time.sleep(AG_WARM_EVERY)


def start_live() -> None:
    if not _live["started"]:
        _live["started"] = True
        threading.Thread(target=_live_loop, name="routerdash-live", daemon=True).start()
        threading.Thread(target=_ag_warm_loop, name="routerdash-adguard-warm", daemon=True).start()
        threading.Thread(target=_wg_watchdog_loop, name="routerdash-wg-watchdog", daemon=True).start()
        threading.Thread(target=_vpn_watchdog_loop, name="routerdash-vpn-watchdog", daemon=True).start()
        threading.Thread(target=_pc_guest_loop, name="routerdash-pc-guest", daemon=True).start()
        # both versions: read both routers at start-up and every 5 min (summary, Jio clients, Jio CPU / memory), so
        # the dashboard opens at once from what is already collected
        threading.Thread(target=_server_collector, name="routerdash-collector", daemon=True).start()


# ---- WireGuard watchdog --------------------------------------------------------------------------------------
# The TP-Link Router's WireGuard server sometimes stops completing handshakes until it is switched off and on (seen
# 25 Nov 2026; other TP-Link models report the same). The router can't tell us it is stuck, so the watchdog restarts
# it every N hours - only while nobody is connected (it waits, checking every 5 min), and never turns on a server that
# was switched off. Runs while RouterDash runs, page open or not.
WD_TICK, WD_WAIT_RECHECK, WD_HISTORY = 60, 300, 12
_wd: dict = {"next_check": 0.0, "waiting_since": None, "waiting_for": "", "busy": False, "step": ""}


def wd_settings() -> dict:
    s = dict(store.load().get("wg_watchdog") or {})
    s.setdefault("enabled", False)
    s.setdefault("hours", 6)
    s.setdefault("jio_rule", True)
    s.setdefault("since", 0)
    s.setdefault("history", [])
    return s


def wd_status(connected: list | None = None) -> dict:
    s = wd_settings()
    # one interval after the last restart, or after the watchdog was switched on if that is later
    last = max(s["history"][0]["t"] if s["history"] else 0, s["since"])
    return {"enabled": s["enabled"], "hours": s["hours"], "jio_rule": s["jio_rule"], "history": s["history"],
            "last": s["history"][0] if s["history"] else None,
            "next": (last + s["hours"] * 3600) if s["enabled"] else None,
            "waiting_since": _wd["waiting_since"], "waiting_for": _wd["waiting_for"], "busy": _wd["busy"], "step": _wd["step"],
            "connected": connected}


def _wd_record(entry: dict) -> None:
    s = wd_settings()
    s["history"] = ([entry] + s["history"])[:WD_HISTORY]
    store.set_value("wg_watchdog", s)


def _jio_wg_rule_refresh(port: str) -> str:
    """The Jio Gateway's inbound IPv6 allow rule for the WireGuard port, switched off and on again - the gateway can
    stop letting WireGuard in until that is done (seen 26 Nov 2026). Returns what happened, for the history."""
    with jio_client().session() as j:
        svc = {s["name"] for s in j.services() if s["protocol"].upper() == "UDP" and _port_in(port, s["ports"])}
        rules = [r for r in j.rules()["ipv6"] if r["service"] in svc and r["direction"] == "Inbound"
                 and r["action"].startswith("Allow") and r["status"] == "Enabled"]
        if not rules:
            return "no enabled Jio rule to refresh"
        for r in rules:
            j.set_rule_enabled("ipv6", r["id"], False)
        time.sleep(2)
        for r in rules:
            j.set_rule_enabled("ipv6", r["id"], True)
        now = {r["id"]: r["status"] for r in j.rules()["ipv6"]}
        off = [r["service"] for r in rules if now.get(r["id"]) != "Enabled"]
        if off:
            raise JioError(f"the Jio rule {', '.join(off)} did not come back on - turn it on in Gateway Firewall")
        return "Jio rule refreshed"


def _wg_force_on(tries: int = 4) -> None:
    """Switch the WireGuard server back on after a restart's "on" step failed (seen 19 Dec 2026: another login took
    the session between off and on, leaving the server off). Fresh session each try; raises if it never comes on."""
    last = None
    for _ in range(tries):
        time.sleep(3)
        try:
            with tplink_client().session() as t:
                if not (t.call("admin/wireguard?form=config") or {}).get("enable"):
                    t.wg_set_server(enable=True)
                if (t.call("admin/wireguard?form=config") or {}).get("enable"):
                    return
        except Exception as e:  # noqa: BLE001 - try again with a fresh session
            last = e
    raise TplinkError(f"The WireGuard server was switched off for a restart and could not be switched back on ({last}) - "
                      "turn it on on the WireGuard Server page")


WD_CONFIRM = ("jio-ipv6", "tp-ipv6", "jio-rule", "wg-on")   # remote-access checks that must all be OK afterwards


def wg_restart(how: str, waited: float = 0) -> dict:
    """1. WireGuard server off, 3 s, on, and its interface back (up to 20 s); 2. (when set) the Jio Gateway's IPv6
    WireGuard rule off and on, read back; 3. the remote-access check run again to confirm every link is OK.
    Each step is kept in the watchdog history (its log)."""
    _wd["busy"], steps = True, []

    def step(name: str, ok: bool, detail: str = "") -> None:
        steps.append({"name": name, "ok": ok, "detail": detail})
        _wd["step"] = name

    try:
        t0 = time.time()
        _wd["step"] = "Restarting the WireGuard server"
        with tplink_client().session() as t:
            cfg = t.call("admin/wireguard?form=config") or {}
            if not cfg.get("enable"):
                raise TplinkError("The WireGuard server is off - the watchdog never turns it on")
            t.wg_set_server(enable=False)
            step("WireGuard server off", True)
            try:
                time.sleep(3)
                t.wg_set_server(enable=True)
            except Exception:  # noqa: BLE001 - whatever went wrong, never leave the server off
                _wg_force_on()          # retry with a fresh session
            back = None
            for _ in range(10):
                if any(r["interface"].startswith("wg") for r in t.routes()["system"]):
                    back = round(time.time() - t0)
                    break
                time.sleep(2)
        step("WireGuard server on", back is not None, f"interface back in {back} s" if back is not None else "interface not back after 20 s")
        if wd_settings().get("jio_rule", True):
            _wd["step"] = "Refreshing the Jio Gateway's IPv6 rule"
            try:
                step("Jio IPv6 rule off and on", True, _jio_wg_rule_refresh(str(cfg.get("listen_port") or "51820")))
            except Exception as e:  # noqa: BLE001 - the TP-Link part is done; report the Jio part
                step("Jio IPv6 rule off and on", False, str(e)[:160])
        _wd["step"] = "Confirming with the remote-access check"
        _remote["result"] = None
        res = run_remote_check() or {}
        by_id = {c["id"]: c for c in res.get("checks") or []}
        bad = [by_id[k]["title"] for k in WD_CONFIRM if k in by_id and by_id[k]["level"] != "ok"]
        missing = [k for k in WD_CONFIRM if k not in by_id]
        confirmed = bool(by_id) and not bad and not missing
        step("Remote access confirmed" if confirmed else "Remote access not confirmed", confirmed,
             "Jio IPv6, router IPv6, Jio rule and WireGuard server all OK" if confirmed
             else "; ".join(bad) or "the check could not read both routers")
        entry = {"t": time.time(), "how": how, "waited": round(waited), "back": back, "steps": steps,
                 "ok": all(s["ok"] for s in steps)}
        _wd_record(entry)
        msg = (f"restarted ({how}){f' after waiting {round(waited / 60)} min' if waited >= 60 else ''}: "
               + "; ".join(f"{s['name']}{' - ' + s['detail'] if s['detail'] else ''}" for s in steps[1:]))
        (activity.ok if entry["ok"] else activity.error)("tplink", "WireGuard watchdog", msg)
        return entry
    finally:
        _wd["busy"], _wd["step"] = False, ""
        _wd["waiting_since"], _wd["waiting_for"] = None, ""


def _wg_watchdog_loop() -> None:
    while True:
        time.sleep(WD_TICK)
        try:
            st = wd_status()
            now = time.time()
            if paused() or not st["enabled"] or _wd["busy"] or now < _wd["next_check"]:
                continue
            due = now >= st["next"]
            if not due:                                  # between timed restarts: is the server still running?
                _wd["next_check"] = now + WD_WAIT_RECHECK
                with tplink_client().session() as t:
                    on = bool((t.call("admin/wireguard?form=config") or {}).get("enable"))
                    dead = on and not any(r["interface"].startswith("wg") for r in t.routes()["system"])
                if dead:                                 # on, but nothing answers: nobody can be connected, restart now
                    activity.error("tplink", "WireGuard watchdog", "the server is on but its interface is gone - restarting it now")
                    wg_restart("auto - server stopped")
                continue
            with tplink_client().session() as t:
                on = bool((t.call("admin/wireguard?form=config") or {}).get("enable"))
                sessions = t.vpn_connections("wireguard") if on else []
            if not on:                                   # switched off by the user: leave it, look again later
                _wd["next_check"] = now + WD_WAIT_RECHECK
                continue
            if sessions:                                 # never cut anyone off: wait and look again in 5 min
                _wd["waiting_since"] = _wd["waiting_since"] or now
                _wd["waiting_for"] = ", ".join(s["user"] for s in sessions)
                _wd["next_check"] = now + WD_WAIT_RECHECK
                continue
            wg_restart("auto", now - _wd["waiting_since"] if _wd["waiting_since"] else 0)
        except Exception as e:  # noqa: BLE001 - try again later
            _wd["next_check"] = time.time() + WD_WAIT_RECHECK
            activity.error("tplink", "WireGuard watchdog", str(e)[:200])


# ---- VPN Merge watchdog --------------------------------------------------------------------------------------------
# A VPN Merge tunnel can say Connected while carrying nothing. The router can't test traffic through its own tunnels,
# so vpnwatch decides from the readings RouterDash already takes (tunnel speeds + each device's speed); this part
# feeds it, does the reconnect it asks for (ping the VPN server over the normal internet, switch the tunnel off and
# on, wait for it to connect) and logs every step - to the activity log and to the watchdog's own history.
VW_INFO_EVERY, VW_HISTORY, VW_CONNECT_WAIT = 30, 80, 30
_vw = vpnwatch.VpnWatch()
_vwi: dict = {"enabled": True, "info": None, "t": 0.0, "busy": "", "step": "", "loaded": False}
_vf: dict = {"seen": {}, "waiting": {}}     # Follow Devices by Name: when each MAC was last online; old ones waiting to go
_VW_LEVEL = {"ok": "ok", "error": "error", "warn": "warn", "info": "info"}

# ---- Parental Controls for the guest Wi-Fi ----------------------------------------------------------------------
# The router's profiles hold devices, not networks. So RouterDash keeps one profile filled with whoever is on the guest
# Wi-Fi: a guest device joins -> it is added within about 20 s; not seen on the guest Wi-Fi for keep_days -> removed
# (only devices RouterDash added). A device already in another profile is left there. Every step is logged.
PCG_EVERY = 20
PCG_READ_EVERY = 300          # re-read the router's profiles at least this often (sooner when something is new)
PCG_HISTORY = 60
_pcg: dict = {"pc": None, "pc_t": 0.0, "seen": {}, "seen_saved": 0.0, "noted": set(), "error_until": 0.0, "kick": False, "moved": {}}


def pcg_settings() -> dict:
    s = dict(store.load().get("pc_guest") or {})
    s.setdefault("on", False)
    s.setdefault("profile", "")
    s.setdefault("keep_days", 14)
    s.setdefault("seen", {})        # guest device -> last time seen on the guest Wi-Fi
    s.setdefault("added", {})       # devices RouterDash put in the profile -> when (only these are ever removed)
    s.setdefault("history", [])
    return s


def _pcg_log(level: str, text: str, s: dict | None = None) -> None:
    activity.add(level, "tplink", "Parental Controls: Guest Wi-Fi", text)
    s = s if s is not None else pcg_settings()
    s["history"] = ([{"t": time.time(), "level": level, "text": text}] + s["history"])[:PCG_HISTORY]
    store.set_value("pc_guest", s)


def _pcg_guests() -> dict:
    """Devices on the guest Wi-Fi right now: {MAC: name}."""
    return {tplink_mod._mac(c["mac"]): c.get("name") or c["mac"] for c in (_live["clients"] or []) if c.get("guest")}


_MACLIKE = re.compile(r"^[0-9a-f]{2}([:-][0-9a-f]{2}){5}$", re.I)


def _pcg_where(c: dict) -> str:
    b = str(c.get("band") or "")
    return "a cable connection" if b == "Wired" else "the main Wi-Fi" + (f" ({b.replace('G', ' GHz')})" if b[:1].isdigit() else f" ({b})" if b else "")


def _pcg_moved(s: dict, members: list, guests: dict, listed: dict, seen: dict, now: float) -> dict:
    """Devices RouterDash added that are now online on another network of this router: {MAC: reason}.
    Same address seen off the guest Wi-Fi, or (phones use a new private address per network) a device
    with the same name that came online elsewhere after it left the guest Wi-Fi."""
    off = {tplink_mod._mac(c["mac"]): c for c in (_live["clients"] or []) if not c.get("guest")}
    named: dict = {}
    for c in off.values():
        n = (c.get("name") or "").strip().lower()
        if n and not _MACLIKE.match(n):
            named.setdefault(n, []).append(c)
    out = {}
    for m in members:
        if m not in s["added"] or m in guests:
            continue
        if m in off:
            out[m] = f"it moved to {_pcg_where(off[m])}"
            continue
        n = ((listed.get(m) or {}).get("name") or "").strip().lower()
        if not n or _MACLIKE.match(n):
            continue
        left = seen.get(m, s["added"][m])
        for c in named.get(n, []):
            if now - (c.get("online_s") or 0) >= left - 120:     # came online after it left the guest Wi-Fi
                out[m] = f"a device with the same name came online on {_pcg_where(c)} ({tplink_mod._mac(c['mac'])})"
                break
    return out


def _pcg_round() -> None:
    s = pcg_settings()
    if not s["on"] or not s["profile"] or time.time() < _pcg["error_until"]:
        return
    now = time.time()
    guests = _pcg_guests()
    _pcg["seen"].update({m: now for m in guests})
    seen = {**s["seen"], **_pcg["seen"]}
    known_new = [m for m in guests if m not in (s["seen"] or {})]
    pc = _pcg["pc"]
    if pc is None or now - _pcg["pc_t"] > PCG_READ_EVERY or _pcg["kick"] or any(
            m not in {d["mac"] for d in pc["devices"]} or m not in next((p["devices"] for p in pc["profiles"] if p["id"] == s["profile"]), [])
            for m in guests if m not in _pcg["noted"]):
        with tplink_client().session() as t:
            pc = t.parental()
        _pcg["pc"], _pcg["pc_t"], _pcg["kick"] = pc, now, False
    prof = next((p for p in pc["profiles"] if p["id"] == s["profile"]), None)
    if not prof:
        s["on"] = False
        _pcg_log("error", "The chosen profile is no longer on the router - switched off; pick a profile again", s)
        return
    listed = {d["mac"]: d for d in pc["devices"]}
    others = {p["id"]: p["name"] for p in pc["profiles"] if p["id"] != prof["id"]}
    members = list(prof["devices"])
    add, notes = [], []
    for m, name in guests.items():
        if m in members:
            continue
        d = listed.get(m)
        if not d:
            if m not in _pcg["noted"]:
                notes.append(("info", f"{name} ({m}) joined the guest Wi-Fi - waiting for the router to list it for Parental Controls"))
            continue
        if d.get("owner") in others:
            if m not in _pcg["noted"]:
                notes.append(("info", f"{name} ({m}) is on the guest Wi-Fi but already in {others[d['owner']]} - left there"))
            continue
        fo = _pcf_name_owner(d.get("name") or name, d.get("type", "")) if vpnfollow.private(m) else ""
        if fo and fo in others:
            if m not in _pcg["noted"]:
                notes.append(("info", f"{name} ({m}) is on the guest Wi-Fi, but a device with its name is in {others[fo]} - "
                                      "Follow by Name puts it there instead"))
            continue
        add.append(m)
    keep = s["keep_days"] * 86400
    why = {m: f"not on the guest Wi-Fi for {s['keep_days']} days"
           for m in members if m in s["added"] and m not in guests and now - seen.get(m, s["added"][m]) > keep}
    moved = _pcg_moved(s, members, guests, listed, seen, now)
    _pcg["moved"] = {m: _pcg["moved"].get(m, 0) + 1 for m in moved}    # must hold for 2 rounds in a row
    for m, r in moved.items():
        if _pcg["moved"][m] >= 2:
            why.setdefault(m, r)
    drop = [m for m in members if m in why]
    room = pc["limits"]["devices"] - (len(members) - len(drop))
    if len(add) > room:
        if "full" not in _pcg["noted"]:
            notes.append(("warn", f"{prof['name']} is full ({pc['limits']['devices']} devices) - {len(add) - max(room, 0)} guest device(s) not added"))
            _pcg["noted"].add("full")
        add = add[:max(room, 0)]
    for lv, tx in notes:
        _pcg_log(lv, tx, s)
    _pcg["noted"].update(m for m in guests if m not in add)
    if add or drop:
        new = [m for m in members if m not in drop] + add
        with tplink_client().session() as t:
            t.parental_save({**prof, "devices": new})
            _pcg["pc"], _pcg["pc_t"] = t.parental(), time.time()
        for m in add:
            s["added"][m] = now
            _pcg_log("ok", f"Added {guests[m]} ({m}) to {prof['name']} - it joined the guest Wi-Fi", s)
        for m in drop:
            s["added"].pop(m, None)
            nm = (listed.get(m) or {}).get("name") or m
            _pcg["moved"].pop(m, None)
            _pcg_log("ok", f"Removed {nm} ({m}) from {prof['name']} - {why[m]}", s)
        _pcg["noted"] -= set(add)
    if known_new or add or drop or now - _pcg["seen_saved"] > 600:
        s = pcg_settings() | {"seen": {m: t for m, t in seen.items() if now - t < keep + 86400}, "added": s["added"], "on": s["on"]}
        store.set_value("pc_guest", s)
        _pcg["seen_saved"] = now


# ---- Parental Controls: follow devices by name ----------------------------------------------------------------
# The same rules as VPN Merge's Follow by Name (vpnfollow.plan), with profiles in place of tunnels: a device in a profile
# that comes back with a new private MAC (same name, same type) is added to that profile, and its old offline address is
# removed 10 min after it starts using the new one on the same Wi-Fi network. The guest profile is left to the guest sync.
PCF_HISTORY = 60
_pcf: dict = {"seen": {}, "waiting": {}, "error_until": 0.0}


def pcf_settings() -> dict:
    s = dict(store.load().get("pc_follow") or {})
    s.setdefault("on", True)
    s.setdefault("dismissed", {})   # MAC -> when you took it out of a profile in RouterDash (not added back by name for 30 days)
    s.setdefault("added", {})       # MAC -> when RouterDash added it by name
    s.setdefault("aps", {})         # MAC -> the Wi-Fi network it was last used on
    s.setdefault("history", [])
    return s


def _pcf_log(level: str, text: str, s: dict) -> None:
    activity.add(level, "tplink", "Parental Controls: Follow by Name", text)
    s["history"] = ([{"t": time.time(), "level": level, "text": text}] + s["history"])[:PCF_HISTORY]


def _pcf_guest_profile() -> str:
    g = pcg_settings()
    return g["profile"] if g["on"] else ""


def _pcf_name_owner(name: str, type_: str = "") -> str:
    """The profile (not the guest one) that holds a device with this name and type, from the last read - '' if none."""
    k = vpnfollow.name_key(name)
    pc, gp = _pcg["pc"], _pcf_guest_profile()
    if not k or not pc or not pcf_settings()["on"]:
        return ""
    ids = {p["id"] for p in pc["profiles"]} - {gp}
    return next((d["owner"] for d in pc["devices"] if d.get("owner") in ids and vpnfollow.name_key(d.get("name", "")) == k
                 and vpnfollow.same_type(type_, d.get("type", ""))), "")


def _pcf_round() -> None:
    s = pcf_settings()
    now = time.time()
    if not s["on"] or now < _pcf["error_until"] or now - (_live.get("clients_t") or 0) > 60:
        _pcf["waiting"] = {} if not s["on"] else _pcf["waiting"]
        return
    pc = _pcg["pc"]
    if pc is None or now - _pcg["pc_t"] > PCG_READ_EVERY:
        with tplink_client().session() as t:
            pc = t.parental()
        _pcg["pc"], _pcg["pc_t"] = pc, now
    gp = _pcf_guest_profile()
    profs = {p["id"]: p for p in pc["profiles"] if p["id"] != gp}
    listed = {d["mac"]: d for d in pc["devices"]}
    assigned = [{"mac": d["mac"], "raw_mac": d["mac"].replace(":", "-"), "name": d.get("name", ""), "type": d.get("type", ""),
                 "server_key": d["owner"], "enabled": True} for d in pc["devices"] if d.get("owner") in profs]
    live = [{"mac": tplink_mod._mac(c["mac"]), "raw_mac": tplink_mod._mac(c["mac"]).replace(":", "-"), "name": c.get("name", ""),
             "type": c.get("type", ""), "online": True, "ap": _vf_ap(c)} for c in (_live["clients"] or []) if c.get("mac")]
    s["dismissed"] = vpnfollow.prune_dismissed(s["dismissed"], now)
    aps_before = dict(s["aps"])
    p = vpnfollow.plan(assigned, live, _pcf["seen"], now, s["dismissed"], set(profs), aps=s["aps"])
    in_any = {x["id"] for x in pc["profiles"]}
    # the router must list a device before a profile can hold it; one already in a profile (the guest one too) stays there
    p["add"] = [a for a in p["add"] if a["mac"] in listed and listed[a["mac"]].get("owner") not in in_any]
    _pcf["waiting"] = p["waiting"]
    mine = {a["mac"] for a in assigned} | {a["mac"] for a in p["add"]}
    s["aps"] = {m: v for m, v in s["aps"].items() if m in mine}
    if not p["add"] and not p["remove"]:
        if s["aps"] != aps_before:
            s2 = pcf_settings()
            s2["aps"] = s["aps"]
            store.set_value("pc_follow", s2)
        return
    changes: dict = {}
    for a in p["add"]:
        changes.setdefault(a["server_key"], {"add": [], "remove": []})["add"].append(a)
    for r in p["remove"]:
        changes.setdefault(r["server_key"], {"add": [], "remove": []})["remove"].append(r)
    with tplink_client().session() as t:
        for pid, ch in changes.items():
            prof = profs.get(pid)
            if not prof:
                continue
            drop = {r["mac"] for r in ch["remove"]}
            new = [m for m in prof["devices"] if m not in drop]
            room = pc["limits"]["devices"] - len(new)
            adds = ch["add"][:max(room, 0)]
            for a in ch["add"][len(adds):]:
                _pcf_log("warn", f"{prof['name']} is full ({pc['limits']['devices']} devices) - couldn't add {a['name']}'s new address {a['mac']}", s)
            new += [a["mac"] for a in adds if a["mac"] not in new]
            try:
                t.parental_save({**prof, "devices": new})
            except Exception as e:  # noqa: BLE001 - log it; the next round tries again
                _pcf_log("error", f"Couldn't update {prof['name']}: {str(e)[:160]}", s)
                continue
            for a in adds:
                s["added"][a["mac"]] = now
                on = f" on {a['ap']} Wi-Fi" if a.get("ap") else ""
                _pcf_log("ok", f"{a['name']} came back with a new private address {a['mac']}{on} - added it to {prof['name']}, like {a['from_mac']}", s)
            for r in ch["remove"]:
                s["added"].pop(r["mac"], None)
                mins = round(r["offline_for"] / 60)
                _pcf_log("ok", (f"Removed {r['name']}'s old {r['ap']} address {r['mac']} from {prof['name']} - on {r['ap']} Wi-Fi it now uses {r['newer']} (offline {mins} min)"
                                if r["why"] == "replaced" else
                                f"Removed {r['name']}'s address {r['mac']} from {prof['name']} - unused for {mins} min, and only the {vpnfollow.KEEP} most recent addresses per name are kept"), s)
        _pcg["pc"], _pcg["pc_t"] = t.parental(), time.time()
    s2 = pcf_settings()                   # keep a switch flipped meanwhile
    s2.update(added=s["added"], dismissed=s["dismissed"], aps=s["aps"], history=s["history"])
    store.set_value("pc_follow", s2)
    _invalidate()


def pcf_status() -> dict:
    s = pcf_settings()
    return {"on": s["on"], "history": s["history"][:20], "waiting": _pcf["waiting"] if s["on"] else {}, "aps": s["aps"]}


def _pc_guest_loop() -> None:
    time.sleep(15)
    while True:
        try:
            if not paused():
                _pcg_round()
        except Exception as e:  # noqa: BLE001 - log it, wait a while, try again
            _pcg["error_until"] = time.time() + 300
            _pcg_log("error", f"Couldn't update the profile: {str(e)[:160]} - trying again in 5 min")
        try:
            if not paused():
                _pcf_round()
        except Exception as e:  # noqa: BLE001 - log it, wait a while, try again
            _pcf["error_until"] = time.time() + 300
            s = pcf_settings()
            _pcf_log("error", f"Couldn't check profiles: {str(e)[:160]} - trying again in 5 min", s)
            store.set_value("pc_follow", s)
        for _ in range(PCG_EVERY):
            if _pcg["kick"]:
                break
            time.sleep(1)


def pcg_status() -> dict:
    s = pcg_settings()
    pc = _pcg["pc"]
    prof = next((p for p in (pc or {}).get("profiles", []) if p["id"] == s["profile"]), None)
    listed = {d["mac"]: d for d in (pc or {}).get("devices", [])}
    names = {p["id"]: p["name"] for p in (pc or {}).get("profiles", [])}
    rows = []
    for m, name in _pcg_guests().items():
        d = listed.get(m)
        state = ("in" if prof and m in prof["devices"] else "other" if d and d.get("owner") in names and d["owner"] != s["profile"]
                 else "unlisted" if pc and not d else "adding")
        rows.append({"mac": m, "name": name, "state": state, "other": names.get((d or {}).get("owner"), ""),
                     "added": s["added"].get(m)})
    online = {r["mac"] for r in rows}
    seen = {**(s.get("seen") or {}), **_pcg["seen"]}
    away = [{"mac": m, "name": (listed.get(m) or {}).get("name") or m, "last": t, "in": bool(prof and m in prof["devices"]),
             "other": names.get((listed.get(m) or {}).get("owner"), "") if (listed.get(m) or {}).get("owner") != s["profile"] else ""}
            for m, t in sorted(seen.items(), key=lambda x: -x[1]) if m not in online][:20]
    return {"on": s["on"], "profile": s["profile"], "profile_name": (prof or {}).get("name", ""), "keep_days": s["keep_days"],
            "guests": rows, "away": away, "kept": len([m for m in s["added"] if prof and m in prof["devices"]]),
            "history": s["history"][:30], "every": PCG_EVERY}



def password_days() -> int:
    """Settings > Routers: change each router's admin password every this many days (default 45)."""
    try:
        return max(15, min(365, int((store.load().get("password_policy") or {}).get("days") or security_mod.PASSWORD_DAYS)))
    except (TypeError, ValueError):
        return security_mod.PASSWORD_DAYS


def vw_settings() -> dict:
    s = dict(store.load().get("vpn_watchdog") or {})
    s.pop("enabled", None)                                # the old all-tunnels switch; now it is per tunnel
    s.setdefault("off", [])                               # tunnels you switched the watchdog off for (on by default)
    s.setdefault("history", [])
    s.setdefault("pending_on", "")
    return s


def _vw_log(ev: dict) -> None:
    """One watchdog step: into the activity log and the watchdog's own history (newest first)."""
    activity.add(_VW_LEVEL.get(ev["level"], "info"), "tplink", "VPN Merge watchdog", f"{ev['tunnel']}: {ev['text']}")
    s = vw_settings()
    s["history"] = ([{k: ev[k] for k in ("t", "level", "key", "tunnel", "text")}] + s["history"])[:VW_HISTORY]
    store.set_value("vpn_watchdog", s)


def _vw_event(level: str, key: str, tunnel: str, text: str) -> None:
    _vw_log({"t": time.time(), "level": level, "key": key, "tunnel": tunnel, "text": text})


def vf_settings() -> dict:
    """VPN Merge > Follow Devices by Name (on by default): devices you removed yourself, and the ones RouterDash added."""
    s = dict(store.load().get("vpn_follow") or {})
    s.setdefault("on", True)
    s.setdefault("dismissed", {})   # MAC -> when you removed it in RouterDash (not added back by name for 30 days)
    s.setdefault("added", {})       # MAC -> when RouterDash added it by name
    s.setdefault("aps", {})         # MAC -> the Wi-Fi network it was last used on (one address is kept per network)
    return s


def _vf_ap(c: dict) -> str:
    """The Wi-Fi network a live client is on, as Follow by Name tells them apart: its band, and Guest for guest Wi-Fi."""
    band = str(c.get("band") or "").strip()
    if not band or band.lower() == "wired":
        return ""
    return f"Guest {band}" if c.get("guest") else band


def _vf_online(info: dict, now: float) -> list:
    """Who is online: the router's VPN Merge picker lists only devices not yet in VPN Merge, so the live client list
    (read every 2 s) adds the listed ones - without it a device that was just added looks offline and its old
    addresses are never removed."""
    cands = [dict(c) for c in info.get("candidates") or []]
    by = {vpnfollow.norm_mac(c.get("mac") or c.get("raw_mac")): c for c in cands}
    if now - (_live.get("clients_t") or 0) < 60:
        for c in _live["clients"] or []:
            m = vpnfollow.norm_mac(c.get("mac", ""))
            if not m:
                continue
            if m in by:
                by[m]["online"] = True
                by[m]["ap"] = _vf_ap(c)
            else:
                cands.append({"mac": m, "raw_mac": m.replace(":", "-"), "name": c.get("name", ""), "type": c.get("type", ""), "online": True,
                              "ap": _vf_ap(c)})
    return cands


def _vf_round(t) -> None:
    """After each VPN Merge read: add a listed device's new private MAC by its name, remove its old offline ones.
    Every change goes to the Watchdog Log and the activity log."""
    info, s = _vwi["info"], vf_settings()
    if not s["on"] or not info or info.get("mode", "custom") != "custom":
        _vf["waiting"] = {}
        return
    now = time.time()
    names = {p["key"]: p["name"] for p in info.get("profiles") or []}
    s["dismissed"] = vpnfollow.prune_dismissed(s["dismissed"], now)
    s["added"] = {m: v for m, v in s["added"].items() if now - v < vpnfollow.DISMISS_KEEP}
    aps_before = dict(s["aps"])
    p = vpnfollow.plan(info.get("assigned"), _vf_online(info, now), _vf["seen"], now, s["dismissed"], set(names), aps=s["aps"])
    _vf["waiting"] = p["waiting"]
    listed = {vpnfollow.norm_mac(a.get("mac") or a.get("raw_mac")) for a in info.get("assigned") or []}
    s["aps"] = {m: v for m, v in s["aps"].items() if m in listed or any(a["mac"] == m for a in p["add"])}
    if not p["add"] and not p["remove"]:
        if s["aps"] != aps_before:              # a listed address seen on a (new) network: remember it
            s2 = vf_settings()
            s2["aps"] = s["aps"]
            store.set_value("vpn_follow", s2)
        return
    for a in p["add"]:
        tun = names.get(a["server_key"], "VPN Merge")
        try:
            t.vpn_assign([a], a["server_key"], enabled=a["enabled"])
            s["added"][a["mac"]] = now
            on = f" on {a['ap']} Wi-Fi" if a.get("ap") else ""
            _vw_event("ok", a["server_key"], tun, f"{a['name']} came back with a new private address {a['mac']}{on} - added it here, like "
                      f"{a['from_mac']}" + ("" if a["enabled"] else " (VPN Access off, as before)"))
        except Exception as e:  # noqa: BLE001
            _vw_event("error", a["server_key"], tun, f"Couldn't add {a['name']}'s new address {a['mac']}: {str(e)[:160]}")
    for r in p["remove"]:
        tun = names.get(r["server_key"], "VPN Merge")
        try:
            t.vpn_unassign(r["raw_mac"])
            s["added"].pop(r["mac"], None)
            mins = round(r["offline_for"] / 60)
            if r["why"] == "replaced":
                txt = f"Removed {r['name']}'s old {r['ap']} address {r['mac']} - on {r['ap']} Wi-Fi it now uses {r['newer']} (offline {mins} min)"
            else:
                txt = (f"Removed {r['name']}'s address {r['mac']} - unused for {mins} min, and only the {vpnfollow.KEEP} most recent "
                       "addresses per name are kept")
            _vw_event("ok", r["server_key"], tun, txt)
        except Exception as e:  # noqa: BLE001
            _vw_event("error", r["server_key"], tun, f"Couldn't remove {r['name']}'s old address {r['mac']}: {str(e)[:160]}")
    s2 = vf_settings()                    # keep a switch flipped meanwhile
    s2["added"], s2["dismissed"], s2["aps"] = s["added"], s["dismissed"], s["aps"]
    store.set_value("vpn_follow", s2)
    vw_take(t.vpn_merge())
    _invalidate()


def vw_take(vm: dict | None) -> None:
    """A fresh VPN Merge read (from the page or the watchdog's own read) - which tunnels exist and who uses them."""
    if vm and isinstance(vm.get("profiles"), list):
        _vwi["info"], _vwi["t"] = vm, time.time()


def _vw_watched(info: dict | None, off: list) -> bool:
    """Whether any tunnel needs watching: VPN Merge on, a tunnel switched on, and its watchdog not switched off."""
    return bool(info and info.get("enabled", True) and any(p["enabled"] and p["key"] not in off for p in info.get("profiles") or []))


def _vw_inputs(info: dict, sample: dict, off: list) -> tuple[dict, dict, dict]:
    live = sample.get("vpn") or {}
    tunnels = {}
    for p in info["profiles"]:
        dn, up, st = live.get(p["key"], [0, 0, p.get("status", "disconnected")])
        # a tunnel whose watchdog you switched off is treated like one switched off: no checks, no reconnects
        tunnels[p["key"]] = {"name": p["name"], "enabled": p["enabled"] and p["key"] not in off, "status": st,
                             "down": dn or 0, "up": up or 0}
    rates = {tplink_mod._mac(c["mac"]): (c.get("name") or c["mac"], c.get("down_bps") or 0, c.get("up_bps") or 0)
             for c in (_live["clients"] or [])}
    members: dict = {}
    if info.get("mode") == "all":
        members[info.get("mode_server_key", "")] = [(m, r[0]) for m, r in rates.items()]
    else:
        for a in info.get("assigned") or []:
            if a.get("enabled") and not a.get("stale"):
                members.setdefault(a["server_key"], []).append((a["mac"], a.get("name") or a["mac"]))
    return tunnels, members, rates


def _vw_ping(server: str) -> tuple[bool | None, str]:
    """Ping the tunnel's VPN server from the router, over the normal internet (the router's Diagnostics tool)."""
    try:
        target = diag_target(server)
    except Exception:  # noqa: BLE001 - not an address or host name we'd send to the router
        return None, f"server address '{server}' can't be pinged"
    out = ""
    try:
        with tplink_client().session() as t:
            r = t.diag("start", "ping", target, count=3)
        out = r["result"]
        for _ in range(15):
            if r["finish"]:
                break
            time.sleep(1)
            with tplink_client().session() as t:
                r = t.diag("continue", "ping", target)
            out = r["result"] or out
    finally:
        try:
            with tplink_client().session() as t:
                t.diag("stop", "ping", target)
        except Exception:  # noqa: BLE001
            pass
    m = re.search(r"(\d+)\s+packets? transmitted,\s*(\d+)\s+(?:packets? )?received", out or "")
    if m:
        got, sent = int(m.group(2)), int(m.group(1))
        avg = re.search(r"=\s*[\d.]+/([\d.]+)/", out)
        return got > 0, f"{got} of {sent} replies" + (f", {round(float(avg.group(1)))} ms" if avg and got else "")
    if "bytes from" in (out or ""):
        return True, "replied"
    return False, "no reply"


def _vw_reconnect(key: str) -> None:
    info = _vwi["info"] or {}
    prof = next((p for p in info.get("profiles") or [] if p["key"] == key), None)
    name = prof["name"] if prof else key
    _vwi["busy"] = name
    ok = False
    try:
        # 1. is the VPN server itself reachable? (some servers ignore ping, so this only informs the log)
        server = (prof or {}).get("server") or ""
        if server:
            _vwi["step"] = "Pinging the VPN server"
            answered, how = _vw_ping(server)
            if answered:
                _vw_event("info", key, name, f"VPN server {server} answers over the normal internet ({how}) - the tunnel itself is stuck")
            elif answered is False:
                _vw_event("warn", key, name, f"VPN server {server} didn't answer a ping ({how}); some servers ignore ping - reconnecting anyway")
            else:
                _vw_event("info", key, name, how)
        # 2. switch it off and on - only if it is still switched on right now (never turns on what you switched off)
        _vwi["step"] = "Switching the tunnel off and on"
        with tplink_client().session() as t:
            now_on = next((p for p in t.vpn_speeds() if p["key"] == key), None)
            if not now_on or not now_on["enabled"]:
                _vw_event("info", key, name, "Not reconnecting: the tunnel was switched off meanwhile")
                return
            s = vw_settings(); s["pending_on"] = key; store.set_value("vpn_watchdog", s)   # turned back on after a crash
            t.vpn_profile_set_enabled(key, False)
        _vw_event("info", key, name, "Switched the tunnel off")
        time.sleep(3)
        with tplink_client().session() as t:
            t.vpn_profile_set_enabled(key, True)
        s = vw_settings(); s["pending_on"] = ""; store.set_value("vpn_watchdog", s)
        _vw_event("info", key, name, "Switched the tunnel back on")
        # 3. wait for the router to say Connected
        _vwi["step"] = "Waiting for the tunnel to connect"
        t0 = time.time()
        while time.time() - t0 < VW_CONNECT_WAIT:
            time.sleep(3)
            with tplink_client().session() as t:
                st = next((p["status"] for p in t.vpn_speeds() if p["key"] == key), "")
            if st == "connected":
                ok = True
                break
        if ok:
            _vw_event("ok", key, name, f"Connected again after {round(time.time() - t0)} s - now checking that traffic flows")
        else:
            _vw_event("error", key, name, f"Not connected {VW_CONNECT_WAIT} s after switching it on")
    except Exception as e:  # noqa: BLE001
        _vw_event("error", key, name, f"Reconnect failed: {str(e)[:160]}")
    finally:
        _vw.reconnected(key, ok)
        _vwi["busy"], _vwi["step"] = "", ""
        _vwi["t"] = 0.0                                  # re-read VPN Merge next round


def _vw_restore_pending() -> None:
    """RouterDash stopped between switching a tunnel off and back on: switch it back on."""
    s = vw_settings()
    key = s.get("pending_on")
    if not key:
        return
    try:
        with tplink_client().session() as t:
            t.vpn_profile_set_enabled(key, True)
            name = next((p["name"] for p in t.vpn_speeds() if p["key"] == key), key)
        _vw_event("ok", key, name, "Switched back on: RouterDash had stopped in the middle of a reconnect")
    except Exception as e:  # noqa: BLE001
        _vw_event("error", key, key, f"Couldn't switch the tunnel back on after a stop mid-reconnect: {str(e)[:160]} - turn it on in VPN Merge")
    s = vw_settings(); s["pending_on"] = ""; store.set_value("vpn_watchdog", s)


def _vpn_watchdog_loop() -> None:
    time.sleep(10)
    if not paused():
        _vw_restore_pending()
    last_t = 0.0
    while True:
        time.sleep(2)
        try:
            if paused():
                continue
            now = time.time()
            if now - _vwi["t"] >= VW_INFO_EVERY or now - _vf.get("t", 0) >= VW_INFO_EVERY:   # page reads don't hold it off
                with tplink_client().session() as t:
                    vw_take(t.vpn_merge())
                    _vf["t"] = now
                    _vf_round(t)
            info = _vwi["info"]
            off = vw_settings()["off"]
            _vwi["enabled"] = _vw_watched(info, off)          # tunnel speeds are read only while something is watched
            if not _vwi["enabled"]:
                continue
            sample = _live["samples"][-1] if _live["samples"] else None
            if not info or not sample or sample["t"] <= last_t or "vpn" not in sample or now - sample["t"] > 20:
                continue
            last_t = sample["t"]
            events, act = _vw.observe(sample["t"], *_vw_inputs(info, sample, off), info.get("enabled", True))
            for ev in events:
                _vw_log(ev)
            for key in act:
                _vw_reconnect(key)
        except Exception as e:  # noqa: BLE001 - try again shortly
            activity.error("tplink", "VPN Merge watchdog", str(e)[:200])
            time.sleep(30)


def _vf_shown_aps(info: dict, fs: dict) -> dict:
    """The Wi-Fi network to show under each address of a name that has more than one entry here."""
    if not fs["on"]:
        return {}
    count = {}
    for a in info.get("assigned") or []:
        k = vpnfollow.name_key(a.get("name", ""))
        if k:
            count[k] = count.get(k, 0) + 1
    out = {}
    for a in info.get("assigned") or []:
        m = vpnfollow.norm_mac(a.get("mac") or a.get("raw_mac"))
        if count.get(vpnfollow.name_key(a.get("name", "")), 0) > 1 and fs["aps"].get(m):
            out[a.get("mac") or m] = fs["aps"][m]
    return out


def vw_status() -> dict:
    s = vw_settings()
    info = _vwi["info"] or {}
    snap = _vw.snapshot()
    tunnels = []
    for p in info.get("profiles") or []:
        st = snap.get(p["key"]) or {}
        f = p.get("fields") or {}
        watch = p["key"] not in s["off"]
        tunnels.append({"key": p["key"], "name": p["name"], "type": p.get("type", ""), "enabled": p["enabled"], "watch": watch,
                        "status": p.get("status", ""),
                        "phase": "unwatched" if not watch else st.get("phase", "off" if not p["enabled"] else "idle"),
                        "fails": st.get("fails", 0), "last_action": st.get("last_action"), "last_good": st.get("last_good"),
                        "cool_until": st.get("cool_until"), "users_online": st.get("users_online", 0), "watch_who": st.get("watch_who", ""),
                        "keepalive": (str(f.get("persistent_keepalive") or "") if p.get("type") == "wireguard" else None)})
    fs = vf_settings()
    return {"merge_on": info.get("enabled"), "tunnels": tunnels, "history": s["history"],
            "follow": {"on": fs["on"], "added": sorted(fs["added"]), "waiting": _vf["waiting"] if fs["on"] else {}, "aps": _vf_shown_aps(info, fs)},
            "busy": _vwi["busy"], "step": _vwi["step"], "max_tries": vpnwatch.MAX_TRIES, "cooldown": vpnwatch.COOLDOWN,
            "dead_after": vpnwatch.DEAD_AFTER}


def logged(router: str, action: str):
    """Record a state-changing call in the activity log (success or failure)."""
    def deco(fn):
        @wraps(fn)
        def inner(*a, **kw):
            try:
                resp = fn(*a, **kw)
            except Exception as e:  # noqa: BLE001
                detail = getattr(e, "description", None) or str(e)
                activity.error(router, action, str(detail)[:300])
                raise
            activity.ok(router, action, getattr(request, "_rd_detail", ""))
            _invalidate()
            return resp
        return inner
    return deco


def _ip() -> str:
    """The visitor's address (forwarding headers believed only from a proxy on the home network): lockouts, the demo
    queue and the logs all key on this."""
    return auth_mod.client_ip(request.remote_addr or "", request.headers)


def _who() -> str:
    peer, real = request.remote_addr or "?", _ip()
    return f"{real} (via {peer})" if real != peer else peer


def _home() -> bool:
    return auth_mod.from_home(request.remote_addr or "", request.headers)


def note(detail: str) -> None:
    request._rd_detail = detail  # picked up by @logged


def create_app(port: int) -> Flask:
    app = Flask(__name__)
    allowed_hosts = {f"127.0.0.1:{port}", f"localhost:{port}"}

    @app.before_request
    def guard():
        # desktop: only the local address (stops DNS-rebinding from other sites). Server: reached by its LAN name / IP
        # or through Cloudflare Access - ROUTERDASH_HOSTS can still pin the allowed Host names (comma-separated).
        pinned = {h.strip().lower() for h in os.environ.get("ROUTERDASH_HOSTS", "").split(",") if h.strip()}
        if runtime.SERVER:
            name = request.host.split(":")[0].lower()
            if pinned and request.host.lower() not in pinned and name not in pinned and name not in ("127.0.0.1", "localhost"):
                abort(403)
        elif request.host not in allowed_hosts:
            abort(403)
        if request.method != "GET":
            tok = request.headers.get("X-RouterDash-Token") or ""
            good = secrets.compare_digest(tok, TOKEN) or request.path in _TOKEN_PATHS.get(tok, ())
            if not good or not request.is_json:
                abort(403)
        # App sign-in (off until the first account is made in Settings -> Sign-In).
        if not AUTH.enabled():
            return None
        path = request.path
        sess = AUTH.session(request.cookies.get(auth_mod.COOKIE))
        request._rd_sess = sess
        if sess is None:
            # The container's own health check (Docker runs it inside the container, so it comes from 127.0.0.1 with no
            # proxy headers): a bare "ok", no data. Anything through a proxy or from another address still needs to sign in.
            if (path == "/api/health" and request.method in ("GET", "HEAD") and request.remote_addr in ("127.0.0.1", "::1")
                    and not any(request.headers.get(h) for h in ("CF-Connecting-IP", "X-Forwarded-For", "X-Real-IP", "Forwarded"))):
                return jsonify(ok=True)
            # signed out, only the sign-in page and the few files it draws with are served - never app.js or any data
            if path in _OPEN_PATHS or (path.startswith("/static/fonts/") and path.endswith(".woff2")):
                return None
            auth_mod.say(f"DENIED {_who()} {request.method} {request.full_path.rstrip('?')} - not signed in")
            return _need_signin(path)
        if sess["user"]["role"] == "demo":
            return _demo_gate(path)               # demo accounts never reach a real handler
        # Admin: always from the home network / VPN; from outside only when allowed AND signed in with the authenticator
        if not _home() and not (AUTH.remote_admin() and sess["mfa"] and sess["user"].get("totp")):
            auth_mod.say(f"DENIED {_who()} {request.method} {request.full_path.rstrip('?')} - Admin outside the home network")
            return _need_signin(path, clear=True)
        return None

    def _need_signin(path: str, clear: bool = False, msg: str = "Sign in to RouterDash", extra: dict | None = None):
        if path.startswith("/api/"):
            r = jsonify(error=msg, auth="required", **(extra or {}))
            r.status_code = 401
            r.headers["X-RouterDash-Auth"] = "required"
        else:
            r = redirect("/login")
        if clear:
            AUTH.clear(r)
        return r

    _demo_streams: dict[str, int] = {}
    _demo_streams_lock = threading.Lock()

    def _demo_stream_done(ip: str) -> None:
        with _demo_streams_lock:
            n = _demo_streams.get(ip, 0) - 1
            if n > 0:
                _demo_streams[ip] = n
            else:
                _demo_streams.pop(ip, None)

    def _demo_gate(path: str):
        """Everything a demo account asks for. Simulated data from demo.py only: this returns a response for every
        request except the dashboard page, its static files and the sign-in page/queue/sign-out, so no real handler
        (routers, AdGuard, database, settings, files) ever runs for a demo session."""
        method = request.method
        if path in _OPEN_PATHS or path in ("/api/auth/logout", "/api/demo/queue") or (
                path.startswith("/static/fonts/") and path.endswith(".woff2")):
            return None                           # sign-in page, its files, the queue and sign-out
        if method == "GET" and path.startswith("/static/") and ".." not in path:
            return None                           # the same public page code everyone gets
        st = DEMO.status(_ip())
        if st["state"] != "active":
            return _need_signin(path, msg="Your demo turn isn't active.", extra={"demo": st})
        if method != "GET":
            auth_mod.say(f"REFUSED {_who()} {method} {path} - demo account (nothing can be changed)")
            return jsonify(error="This is a demo: nothing can be changed.", demo=True), 403
        if path == "/":
            # the dashboard page, with a demo-only page token (good for sign-out only), never the Admin one
            return render_template("index.html", token=DEMO_TOKEN)
        if path == "/api/auth":
            u = request._rd_sess["user"]
            n = int((store.load().get("demo_stats") or {}).get("count") or 0)   # the bare count only, nothing else
            return jsonify(enabled=True, me={"name": u["name"], "role": "demo"}, demo=st, demo_count=n)
        if path in ("/api/live/stream", "/api/adguard/querylog/stream"):
            ip = _ip()
            with _demo_streams_lock:              # at most DEMO_MAX_STREAMS open at once per visitor
                if _demo_streams.get(ip, 0) >= DEMO_MAX_STREAMS:
                    auth_mod.say(f"REFUSED {_who()} {path} - demo already has {DEMO_MAX_STREAMS} live streams open")
                    return jsonify(error="Too many live streams open in the demo."), 429
                _demo_streams[ip] = _demo_streams.get(ip, 0) + 1
            gen = None
            try:
                gen = demo_mod.stream(path, request.args.to_dict())
            finally:
                if gen is None:
                    _demo_stream_done(ip)
            if gen is not None:

                def _turn(g=gen):                 # the stream stops the moment the demo turn ends
                    for chunk in g:
                        if DEMO.status(ip)["state"] != "active":
                            return
                        yield chunk
                resp = Response(stream_with_context(_turn()), mimetype="text/event-stream",
                                headers={"X-Accel-Buffering": "no", "Cache-Control": "no-cache"})
                resp.call_on_close(lambda: _demo_stream_done(ip))   # released however the stream ends
                return resp
        if path.startswith("/api/"):
            try:
                code, body = demo_mod.get(path, request.args.to_dict(), time.time())
            except Exception:  # noqa: BLE001 - a demo bug answers "not available", never anything else
                app.logger.exception("demo data failed: %s", path)
                code, body = 404, {"error": "Not available in the demo"}
            return jsonify(body), code
        return jsonify(error="Not available in the demo"), 404

    @app.after_request
    def headers(resp):
        resp.headers["Cache-Control"] = "no-store"
        resp.headers["X-Frame-Options"] = "DENY"
        resp.headers["Content-Security-Policy"] = (
            "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; frame-ancestors 'none'")
        resp.headers["Referrer-Policy"] = "no-referrer"
        return resp

    @app.errorhandler(Exception)
    def on_error(e):
        if isinstance(e, RoutersPaused):
            return jsonify(error=str(e), paused=True), 423
        code = getattr(e, "code", 500)
        if isinstance(code, int) and code < 500:
            return jsonify(error=getattr(e, "description", str(e))), code
        if isinstance(e, (TplinkError, JioError, ValueError)):
            return jsonify(error=str(e)[:300]), 400
        app.logger.exception("request failed")
        return jsonify(error=str(e)[:300]), 500

    # ---- pages ----------------------------------------------------------------
    @app.get("/")
    def index():
        return render_template("index.html", token=TOKEN)

    # ---- app sign-in ----------------------------------------------------------------
    def _secure() -> bool:
        return request.is_secure or request.headers.get("X-Forwarded-Proto", "").lower() == "https"

    def _me() -> dict | None:
        sess = getattr(request, "_rd_sess", None)
        return sess["user"] if sess else None

    def _wait_text(sec: int) -> str:
        h, m = sec // 3600, (sec % 3600) // 60 + (1 if sec % 60 else 0)
        if m == 60:
            h, m = h + 1, 0
        return f"{h} h {m} min" if h else f"{max(1, m)} min"

    @app.get("/login")
    def login_page():
        if not AUTH.enabled():
            return redirect("/")
        sess = AUTH.session(request.cookies.get(auth_mod.COOKIE))
        if sess and sess["user"]["role"] == "admin" and (_home() or (AUTH.remote_admin() and sess["mfa"])):
            return redirect("/")
        if sess and sess["user"]["role"] == "demo" and DEMO.status(_ip())["state"] == "active":
            return redirect("/")
        return render_template("login.html", token=LOGIN_TOKEN)

    @app.post("/api/auth/login")
    def auth_login():
        ip, who = _ip(), _who()
        if not AUTH.enabled():
            return jsonify(ok=True)
        wait = AUTH.locked_for(ip)
        if wait:
            auth_mod.say(f"REFUSED sign-in from {who} - locked for {wait // 60 + 1} more min")
            return jsonify(error=f"Too many failed tries. Try again in {wait // 60 + 1} min."), 429
        body = request.get_json(silent=True) or {}
        name, pw, code = str(body.get("username") or "")[:64], str(body.get("password") or "")[:256], str(body.get("code") or "")[:12]
        home = _home()
        u = AUTH.verify(name, pw)
        reason = "wrong username or password"
        if not home and AUTH.remote_admin() and not code.strip() and not (u and u["role"] == "demo"):
            # From outside, every sign-in that isn't a demo gets the same "enter your code" answer - right password or
            # wrong - so nobody can tell when they've guessed an Admin password. It counts as a try either way.
            left = AUTH.failed(ip)
            if left:
                auth_mod.say(f"sign-in for '{name}' from {who} - asking for the authenticator code"
                             f"{'' if u else ' (password wrong)'}")
                return jsonify(need_code=True)
            auth_mod.say(f"LOCKED {who} for {auth_mod.LOCK // 60} min after {auth_mod.MAX_FAILS} sign-in tries")
            activity.add("error", "app", "Sign-in locked", f"{who}: {auth_mod.MAX_FAILS} sign-in tries, locked for {auth_mod.LOCK // 60} min")
            return jsonify(error=f"Too many failed tries. Try again in {auth_mod.LOCK // 60} min."), 429
        if u and u["role"] == "admin" and not home and not (AUTH.remote_admin() and u.get("totp")):
            u, reason = None, f"Admin '{name}' outside the home network"
        if u and u["role"] == "admin" and not home:
            paused = AUTH.code_locked_for(u["name"])
            if paused:
                u, reason = None, f"'{name}' sign-in from outside paused for {paused // 60 + 1} more min (wrong codes)"
            elif not AUTH.totp_check(u["name"], code):
                if AUTH.code_failed(u["name"]):
                    auth_mod.say(f"PAUSED internet sign-in for Admin '{u['name']}' for {auth_mod.LOCK // 60} min after "
                                 f"{auth_mod.MAX_FAILS} wrong authenticator codes (last from {who}) - home sign-in still works")
                    activity.add("error", "app", f"Internet sign-in paused for '{u['name']}'",
                                 f"{auth_mod.MAX_FAILS} wrong authenticator codes; paused {auth_mod.LOCK // 60} min, home sign-in still works")
                u, reason = None, f"wrong or reused authenticator code for '{name}' (password was right)"
        if not u:
            left = AUTH.failed(ip)
            hint = "" if home else " Admin accounts can sign in from outside the home network only if that's turned on."
            if left:
                auth_mod.say(f"FAILED sign-in from {who} - {reason} ({left} {'try' if left == 1 else 'tries'} left)")
                return jsonify(error="Wrong username, password or code." + hint +
                               (f" {left} {'try' if left == 1 else 'tries'} left." if left <= 2 else "")), 401
            auth_mod.say(f"LOCKED {who} for {auth_mod.LOCK // 60} min after {auth_mod.MAX_FAILS} failed sign-ins ({reason})")
            activity.add("error", "app", "Sign-in locked", f"{who}: {auth_mod.MAX_FAILS} failed sign-ins, locked for {auth_mod.LOCK // 60} min")
            return jsonify(error=f"Too many failed tries. Try again in {auth_mod.LOCK // 60} min."), 429
        AUTH.succeeded(ip)
        r = jsonify(ok=True, role=u["role"])
        if u["role"] == "demo":
            st = DEMO.status(ip, join=True)
            if st["state"] == "cooldown":
                auth_mod.say(f"REFUSED demo sign-in from {who} - had a turn, {st['wait'] // 60} min to wait")
                return jsonify(error=f"You've had your demo turn. Come back in {_wait_text(st['wait'])}.", demo=st), 429
            if st["state"] == "full":
                return jsonify(error="The demo queue is full right now. Try again in a few minutes.", demo=st), 503
            auth_mod.say(f"demo sign-in: {u['name']} from {who} ({st['state']})")
            r = jsonify(ok=True, role="demo", demo=st)
            AUTH.issue(r, _secure(), u)
            return r
        auth_mod.say(f"signed in: {u['name']} (Admin) from {who}{'' if home else ' with authenticator code'}")
        AUTH.issue(r, _secure(), u, mfa=not home)
        return r

    @app.post("/api/auth/logout")
    def auth_logout():
        u = _me()
        if u and u["role"] == "demo":
            DEMO.leave(_ip())
        AUTH.revoke(request.cookies.get(auth_mod.COOKIE))
        auth_mod.say(f"signed out: {u['name'] if u else '?'} from {_who()}")
        r = jsonify(ok=True)
        AUTH.clear(r)
        return r

    @app.get("/api/demo/queue")
    def demo_queue():
        """A demo account's place: active (seconds left), queued (position, wait), cooldown (wait) or none."""
        u = _me()
        if not u or u["role"] != "demo":
            return jsonify(state="none")
        st = DEMO.status(_ip(), join=True)
        if st["state"] == "cooldown":
            st["text"] = f"You've had your demo turn. Come back in {_wait_text(st['wait'])}."
        return jsonify(st)

    @app.get("/api/auth")
    def auth_status():
        u = _me()
        out = dict(enabled=AUTH.enabled(), lifetime_days=auth_mod.LIFETIME // 86400, min_len=auth_mod.MIN_LEN,
                   max_fails=auth_mod.MAX_FAILS, lock_min=auth_mod.LOCK // 60, seen={"ip": _ip(), "home": _home()},
                   demo_minutes=auth_mod.DemoQueue.SLOT // 60, demo_wait_hours=auth_mod.DemoQueue.COOLDOWN // 3600)
        if AUTH.enabled():
            out.update(me={"name": u["name"], "role": u["role"], "totp": bool(u.get("totp"))} if u else None,
                       users=[{"name": x["name"], "role": x["role"], "totp": bool(x.get("totp")), "since": x.get("since")}
                              for x in AUTH.users()],
                       remote_admin=AUTH.remote_admin(), demo=DEMO.overview(), demo_stats=store.load().get("demo_stats") or {})
        return jsonify(out)

    def _check_current(body) -> None:
        """Re-check the signed-in Admin's own password before any change to sign-in."""
        u = _me()
        if not AUTH.enabled() or not u:
            return
        ip = _ip()
        wait = AUTH.locked_for(ip)
        if wait:
            raise ValueError(f"Too many wrong passwords. Try again in {wait // 60 + 1} min.")
        if not AUTH.verify(u["name"], str(body.get("current") or "")[:256]):
            left = AUTH.failed(ip)
            auth_mod.say(f"FAILED password check for {u['name']} from {_who()} in Settings ({left} {'try' if left == 1 else 'tries'} left)")
            raise ValueError("Your current password is wrong.")
        AUTH.succeeded(ip)

    @app.post("/api/auth/users")
    def auth_users():
        body = request.get_json(silent=True) or {}
        action, name = body.get("action"), str(body.get("name") or "").strip()
        was_on, me = AUTH.enabled(), _me()
        if was_on:
            _check_current(body)
        if action == "add":
            AUTH.check_new_password(body.get("password") or "", body.get("confirm") or "")
            role = body.get("role") if was_on else "admin"
            AUTH.add_user(name, role, body.get("password"))
            what = f"{'Admin' if role == 'admin' else 'Demo'} account '{name}' added" if was_on else f"Sign-in turned on with Admin '{name}'"
            auth_mod.say(f"{what} by {me['name'] if me else _who()}")
            activity.add("ok", "app", what, "Settings -> Sign-In")
            r = jsonify(ok=True)
            if not was_on:
                AUTH.issue(r, _secure(), AUTH.user(name))   # this browser stays signed in as the new Admin
            return r
        if not was_on:
            raise ValueError("Create the first Admin account first.")
        target = AUTH.user(name)
        if not target:
            raise ValueError("No such account.")
        if action == "password":
            AUTH.check_new_password(body.get("password") or "", body.get("confirm") or "")
            AUTH.set_user_password(target["name"], body.get("password"))
            auth_mod.say(f"password changed for '{target['name']}' by {me['name']} - that account is signed out everywhere")
            activity.add("ok", "app", f"Password changed for '{target['name']}'", "signed out everywhere")
            r = jsonify(ok=True)
            if target["name"].lower() == me["name"].lower():
                AUTH.issue(r, _secure(), AUTH.user(name), mfa=request._rd_sess["mfa"])
            return r
        if action == "delete":
            if target["name"].lower() == me["name"].lower():
                raise ValueError("You can't delete the account you're signed in with.")
            AUTH.delete_user(target["name"])
            auth_mod.say(f"account '{target['name']}' deleted by {me['name']}")
            activity.add("ok", "app", f"Account '{target['name']}' deleted", "Settings -> Sign-In")
            return jsonify(ok=True)
        raise ValueError("Unknown action.")

    @app.post("/api/auth/totp/start")
    def auth_totp_start():
        _check_current(request.get_json(silent=True) or {})
        me = _me()
        if not me:
            raise ValueError("Turn sign-in on first.")
        return jsonify(AUTH.totp_start(me["name"]))

    @app.post("/api/auth/totp/confirm")
    def auth_totp_confirm():
        me = _me()
        if not me:
            raise ValueError("Turn sign-in on first.")
        AUTH.totp_confirm(me["name"], str((request.get_json(silent=True) or {}).get("code") or ""))
        auth_mod.say(f"authenticator set up for '{me['name']}' from {_who()}")
        activity.add("ok", "app", f"Authenticator set up for '{me['name']}'", "Settings -> Sign-In")
        return jsonify(ok=True)

    @app.post("/api/auth/totp/off")
    def auth_totp_off():
        _check_current(request.get_json(silent=True) or {})
        me = _me()
        if not me:
            raise ValueError("Turn sign-in on first.")
        AUTH.totp_off(me["name"])
        auth_mod.say(f"authenticator removed for '{me['name']}' from {_who()}")
        activity.add("ok", "app", f"Authenticator removed for '{me['name']}'", "Settings -> Sign-In")
        return jsonify(ok=True)

    @app.post("/api/auth/remote")
    def auth_remote():
        body = request.get_json(silent=True) or {}
        _check_current(body)
        AUTH.set_remote_admin(bool(body.get("on")))
        what = "Admin sign-in from the internet turned " + ("on (authenticator code required)" if body.get("on") else "off")
        auth_mod.say(f"{what} by {_me()['name']} from {_who()}")
        activity.add("ok", "app", what, "Settings -> Sign-In")
        return jsonify(ok=True)

    @app.post("/api/auth/off")
    def auth_off():
        _check_current(request.get_json(silent=True) or {})
        AUTH.turn_off()
        auth_mod.say(f"App sign-in turned off by {_who()}")
        activity.add("ok", "app", "App sign-in turned off", "anyone who can reach RouterDash can use it")
        r = jsonify(ok=True)
        AUTH.clear(r)
        return r

    # ---- summary ------------------------------------------------------------------
    @app.get("/api/summary")
    def summary():
        if paused():
            raise RoutersPaused(PAUSED_MSG)
        fresh = request.args.get("fresh") == "1"
        only = "tplink" if request.args.get("only") == "tplink" else None
        # RouterDash has been reading in the background since start-up: answer at once from what it has, and refresh
        # behind the scenes when it is over a minute old. A real read waits only the first time, on Refresh, and
        # right after a change (which empties the cache).
        with _cache_lock:
            d, t = _cache["data"], _cache["t"]
        if d and t > 0 and not fresh:
            if time.time() - t >= CACHE_SECONDS and not _collect_lock.locked():
                threading.Thread(target=refresh_summary, name="routerdash-summary", daemon=True).start()
            return jsonify(d)
        if not d and not fresh:
            # Nothing read yet (start-up, or right after a change): start the read if it isn't running, and answer
            # with the TP-Link half as soon as it is in rather than waiting for the Jio Gateway's login.
            if not _collect_lock.locked():
                threading.Thread(target=refresh_summary, name="routerdash-summary", daemon=True).start()
            t0 = time.time()
            while time.time() - t0 < 120:
                with _cache_lock:
                    d = _cache["data"]
                if d:
                    return jsonify(d)
                if _partial["data"]:
                    return jsonify(_partial["data"])
                if time.time() - t0 > 1 and not _collect_lock.locked():
                    break                                # the read ended with nothing cached: read in this request
                time.sleep(0.15)
        return jsonify(refresh_summary(fresh=fresh, only=only))

    # ---- Stop / Start (the round button in the header), history, health ---------------------------------------
    @app.get("/api/collect")
    def collect_state():
        return jsonify(paused=paused(), since=_pause["since"], until=_pause["until"], server=runtime.SERVER)

    @app.post("/api/collect")
    def collect_set():
        b = request.get_json() or {}
        on = bool(b.get("paused"))
        try:
            minutes = int(b.get("minutes", 5))
        except (TypeError, ValueError):
            minutes = 5
        if minutes not in PAUSE_MINUTES:
            minutes = 5
        if on != paused():
            set_paused(on, minutes)
            activity.info("app", "Collection stopped" if on else "Collection started",
                          (f"logged out of both routers; starts again by itself in {minutes} min unless Start is pressed first"
                           if minutes else "logged out of both routers; no router is contacted until Start")
                          if on else "reading both routers again")
            if not on:
                _cache.update(t=0.0)
        return jsonify(paused=paused(), since=_pause["since"], until=_pause["until"], server=runtime.SERVER)

    @app.get("/api/metrics")
    def metrics_history():
        hours = min(24.0, max(1.0, float(request.args.get("hours", 24) or 24)))
        return jsonify(metrics.history(hours) | {"hours": hours, "now": time.time()})

    @app.get("/api/health")
    def health():
        """For the Docker health check: the web app answers. Router problems are reported, not failed on (the
        collector heals those itself; restarting the container would not help)."""
        last = _live["samples"][-1]["t"] if _live["samples"] else None
        return jsonify(ok=True, paused=paused(), server=runtime.SERVER, last_sample=last, live_error=_live["error"])

    @app.post("/api/live/rate")
    def live_rate():
        """Capture pace: 2 (speeds every 2 s, full sample every 5 s) or 5 - a RouterDash setting, kept across restarts."""
        rate = 5 if int((request.get_json() or {}).get("rate") or 2) == 5 else 2
        _live["rate"] = rate
        store.set_value("live_rate", rate)
        activity.info("app", "Live capture pace", f"every {rate} s")
        return jsonify(rate=rate)

    @app.get("/api/live")
    def live():
        _live["last_req"] = time.time()  # a page is open (keeps the Jio session warm)
        since = float(request.args.get("since", 0) or 0)
        samples = [s for s in list(_live["samples"]) if s["t"] > since]
        tr = _live["traffic"]
        clients = None
        if request.args.get("clients") == "1":  # only the Traffic tab asks for per-client rates
            window = int(request.args.get("window", 30) or 30)
            window = (window if window in (360, 1440) else min(60, max(10, window))) * 60
            try:      # saved minutes fill in what the last hour in memory doesn't cover (6 h, 24 h, or after a restart)
                saved = trafhist.clients_since(time.time() - window)
            except Exception:  # noqa: BLE001
                saved = {}
            clients = [c | {"hist": _client_trend(trafhist.merged(saved.get(c["mac"]), _live["client_hist"].get(c["mac"], [])), window)}
                       for c in _live["clients"]]
        return jsonify(samples=samples, error=_live["error"], every=LIVE_EVERY, rate=_live["rate"],
                       clients=clients, clients_t=_live["clients_t"],
                       traffic=tr if tr and tr["t"] > float(request.args.get("traffic_since", 0) or 0) else None,
                       jio={"alive": _live["jio_alive"], "last": _live["jio_last"], "session": jio_mod._SHARED["s"] is not None},
                       tplink={"session": tplink_mod._SHARED["c"] is not None},
                       remote=({"status": _remote["result"]["status"], "problems": _remote["result"]["problems"], "t": _remote["result"]["t"]}
                               if _remote["result"] else None))

    @app.get("/api/live/stream")
    def live_stream():
        """Server-sent events: each TP-Link reading (overall speeds, CPU, memory ... and every device's rates) the
        moment it is captured, so the Network Map and Traffic play it back smoothly instead of asking every second."""
        since = float(request.args.get("since", 0) or 0)

        def gen():
            last_t, last_ct, last_ping = since, 0.0, time.time()
            yield "retry: 3000\n\n"
            while True:
                now = time.time()
                _live["last_req"] = now                      # a page is open (keeps the Jio session and AdGuard warm)
                new = [x for x in list(_live["samples"]) if x["t"] > last_t]
                ct, clients = _live["clients_t"], _live["clients"]
                if new or ct > last_ct:
                    if new:
                        last_t = new[-1]["t"]
                    msg = {"samples": new, "error": _live["error"], "rate": _live["rate"]}
                    if ct > last_ct:
                        last_ct = ct
                        msg |= {"clients": clients, "clients_t": ct}
                    last_ping = now
                    yield f"data: {json.dumps(msg, separators=(',', ':'))}\n\n"
                elif now - last_ping > 15:
                    last_ping = now
                    yield ": ping\n\n"
                time.sleep(0.2)
        return Response(stream_with_context(gen()), mimetype="text/event-stream", headers={"X-Accel-Buffering": "no", "Cache-Control": "no-cache"})

    @app.get("/api/progress")
    def progress():
        now = time.time()
        return jsonify({r: {**p, "elapsed": round(now - p["since"], 1) if p["state"] == "reading" else None,
                            "expected": _last_timing.get(r)} for r, p in _progress.items()})

    @app.get("/api/traffic/history")
    def traffic_history():
        """The home's download / upload, one point a minute, for the last `hours` (up to 24)."""
        hours = min(24.0, max(0.1, float(request.args.get("hours", 24) or 24)))
        return jsonify(points=trafhist.home(hours), hours=hours, now=time.time())

    @app.get("/api/traffic")
    def traffic():
        period = request.args.get("period", "today")
        if period not in ("today", "week", "month"):
            abort(400, "period must be today, week or month")
        with tplink_client().session() as t:
            return jsonify(t.traffic_apps(period) if request.args.get("view") == "apps" else t.traffic(period))

    # ---- settings -------------------------------------------------------------------
    @app.get("/api/settings")
    def get_settings():
        cfg = store.load()
        changed = cfg.get("password_set") or {}
        out = {r: {"host": cfg[r]["host"], "username": cfg[r]["username"], "has_password": store.has_password(r),
                   "password_set": changed.get(r)} for r in ROUTERS}
        out["password_days"] = password_days()
        if runtime.SERVER:
            return jsonify(out | {"server": True, "config_path": f"{store.path} (SQLite)", "activity_path": f"{store.path} (SQLite)",
                                  "vault": f"{store.vault.key_file} (AES-256-GCM master key, its own volume)"})
        return jsonify(out | {"server": False, "config_path": str(store.path), "activity_path": str(activity.path)})

    @app.post("/api/settings")
    def save_settings():
        body = request.get_json()
        router = _router(body)
        store.update_router(router, host=body.get("host"), username=body.get("username"))
        if body.get("password"):
            store.set_password(router, body["password"])
        (tplink_mod if router == "tplink" else jio_mod).forget_session()
        result = test_login(router)
        activity.add("ok" if result["ok"] else "error", router, "Saved settings",
                     ("password updated; " if body.get("password") else "") + result["message"])
        _invalidate()
        return jsonify(ok=True, test=result)

    @app.post("/api/test")
    def test():
        router = _router(request.get_json())
        result = test_login(router)
        activity.add("ok" if result["ok"] else "error", router, "Test login", result["message"])
        return jsonify(result)

    @app.post("/api/settings/password-days")
    def save_password_days():
        try:
            days = int((request.get_json() or {}).get("days"))
        except (TypeError, ValueError):
            abort(400, "Days must be a whole number.")
        if not 15 <= days <= 365:
            abort(400, "Pick between 15 and 365 days.")
        store.set_value("password_policy", {"days": days})
        activity.info("app", "Password policy", f"admin passwords: a new one every {days} days")
        _security.update(t=0.0)                               # the Security page re-checks with the new policy
        return jsonify(ok=True, days=days)

    @app.post("/api/password")
    def change_password():
        body = request.get_json()
        router = _router(body)
        new, confirm = body.get("new") or "", body.get("confirm") or ""
        if new != confirm:
            abort(400, "New passwords do not match.")
        current = store.get_password(router)
        if not current:
            abort(400, "Save the current password under Settings first.")
        set_before = (store.load().get("password_set") or {}).get(router)   # put back if the change doesn't stick
        try:
            if router == "jio":
                problem = jio_password_problem(new)
                if problem:
                    abort(400, problem)
                with jio_client().session() as j:
                    j.change_password(new)
            else:
                if len(new) < 6 or len(new) > 32:
                    abort(400, "TP-Link passwords must be 6-32 characters.")
                with tplink_client().session() as t:
                    t.change_password(current, new)
        except Exception as e:
            activity.error(router, "Change admin password", str(getattr(e, "description", e))[:300])
            raise
        store.set_password(router, new)
        (tplink_mod if router == "tplink" else jio_mod).forget_session()  # old session = old password
        result = test_login(router)
        if not result["ok"]:
            store.set_password(router + "_previous", current)  # keep the old one so the user can recover
            if router == "jio":
                # The gateway can answer "saved" and keep the old password. Go straight back to the old one:
                # every background read would otherwise retry the refused new one and trigger its login lock.
                # (The refused new password is now on hold, so it isn't tried again by accident.)
                store.set_password(router, current)
                store.set_value("password_set", {**(store.load().get("password_set") or {}), router: set_before})
                result = {"ok": False, "message": "The Jio Gateway did not accept the new password, so RouterDash "
                          "went back to the old one. Your Jio password is unchanged. (" + result["message"] + ")"}
        activity.add("ok" if result["ok"] else "error", router, "Change admin password",
                     "re-login works" if result["ok"] else "re-login failed: " + result["message"])
        _invalidate()
        return jsonify(ok=True, test=result)

    # ---- WireGuard --------------------------------------------------------------------
    @app.get("/api/wg")
    def wg_info():
        with tplink_client().session() as t:
            wg = {
                "peers": t.wg_peers(),
                "connected": t.vpn_connections("wireguard"),
            }
            cfg = t.call("admin/wireguard?form=config")
            v6 = t.safe("admin/network?form=status_ipv6") or {}
        wan6 = (v6.get("wan_ipv6_ip6addr") or "").split("/")[0].lower()
        wan6 = "" if wan6 in ("", "::") else wan6
        server = {"enabled": bool(cfg.get("enable")), "running": bool(cfg.get("enable")), "port": cfg.get("listen_port", ""),
                  "access": cfg.get("access", ""), "address": cfg.get("address", ""), "public_key": cfg.get("public_key", ""),
                  **wg}
        tp = {"wan": {"ipv6": wan6}, "wireguard": server}
        host = wg_hostname()
        name = None
        if host:
            level, title, detail = name_check(host, wan6)
            name = {"level": level, "title": title, "detail": detail}
        return jsonify(server=server, suggested_endpoint=suggested_endpoint(tp), wan_ipv6=wan6,
                       issued_endpoint=store.load().get("issued_endpoint", ""), hostname=host, hostname_check=name)

    @app.post("/api/wg/hostname")
    def wg_set_hostname():
        host = ((request.get_json() or {}).get("hostname") or "").strip().lower().rstrip(".")
        if host and not re.fullmatch(r"(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}", host):
            abort(400, "Enter a DNS name like gateway.example.com, or leave it empty for the IPv6 literal.")
        store.set_value("wg_hostname", host)
        activity.add("ok", "app", "WireGuard endpoint name", host or "cleared - using the router's IPv6 literal")
        _remote["result"] = None      # the remote-access check depends on the endpoint: run it again
        return jsonify(ok=True, hostname=host)

    @app.post("/api/wg/peers")
    @logged("tplink", "WireGuard: create device")
    def wg_add():
        body = request.get_json()
        name = (body.get("name") or "").strip()
        if not re.fullmatch(r"[A-Za-z0-9_-]{1,32}", name):
            abort(400, "Use a short name: letters, digits, - or _ (max 32).")
        mode = body.get("mode", "lan")
        with tplink_client().session() as t:
            s = t.summary()
            lan = _lan_subnet(s["lan_ip"])
            server_ip = (s["wireguard"]["address"].split(",")[0] or "10.5.5.1/32").split("/")[0]
            allowed = "0.0.0.0/0,::/0" if mode == "all" else f"{lan},{server_ip}/32"
            if mode == "all" and s["wireguard"]["access"] != "internet":
                t.wg_set_server(access="internet")
            peer = t.wg_add_peer(name, allowed)
            started = False
            if not s["wireguard"]["enabled"]:
                # the router only exports configs while the server is on - a new device means you want it on
                t.wg_set_server(enable=True)
                started = True
            conf = t.wg_export(peer["key"])
        endpoint = (body.get("endpoint") or "").strip() or suggested_endpoint(s)
        note(f"{name} ({'all traffic' if mode == 'all' else 'home network'}), endpoint {endpoint}"
             + ("; WireGuard server turned on" if started else ""))
        return jsonify(peer=peer, **_conf_payload(conf, endpoint, name, peer["key"]))

    @app.post("/api/wg/peers/<key>/config")
    @logged("tplink", "WireGuard: show QR / config")
    def wg_config(key):
        body = request.get_json()
        with tplink_client().session() as t:
            peers = t.wg_peers()
            conf = t.wg_export(key)
            v6 = t.safe("admin/network?form=status_ipv6") or {}
            port = (t.safe("admin/wireguard?form=config") or {}).get("listen_port", "51820")
        name = next((p["name"] for p in peers if p["key"] == key), "peer")
        wan6 = (v6.get("wan_ipv6_ip6addr") or "").split("/")[0].lower()
        default = suggested_endpoint({"wan": {"ipv6": wan6 if wan6 != "::" else ""}, "wireguard": {"port": port}})
        endpoint = (body.get("endpoint") or "").strip() or default
        note(f"{name}, endpoint {endpoint}")
        return jsonify(**_conf_payload(conf, endpoint, name, key))

    @app.post("/api/wg/peers/<key>/delete")
    @logged("tplink", "WireGuard: delete device")
    def wg_delete(key):
        b = request.get_json() or {}
        with tplink_client().session() as t:
            peers = t.wg_peers()
            name = next((p["name"] for p in peers if p["key"] == key), key)
            turned_off = False
            if len(peers) == 1 and b.get("disable_server"):
                # the router refuses to delete its last WireGuard device while the server is on
                t.wg_set_server(enable=False)
                turned_off = True
            t.wg_delete(key)
        note(name + (" (WireGuard server turned off first - it was the last device)" if turned_off else ""))
        return jsonify(ok=True, server_off=turned_off)

    @app.post("/api/wg/server")
    @logged("tplink", "WireGuard: server settings")
    def wg_server():
        body = request.get_json()
        with tplink_client().session() as t:
            t.wg_set_server(enable=body.get("enable"), access=body.get("access"))
        note(", ".join(f"{k}={v}" for k, v in body.items() if k in ("enable", "access")))
        return jsonify(ok=True)

    @app.post("/api/wg/connections/disconnect")
    @logged("tplink", "WireGuard: disconnect client")
    def wg_disconnect():
        body = request.get_json()
        with tplink_client().session() as t:
            t.vpn_disconnect("wireguard", body.get("key", ""), int(body.get("index", 0)))
        note(f"{body.get('user', '')} {body.get('endpoint', '')}".strip())
        return jsonify(ok=True)

    # ---- Jio details (Jio tab; cached) -----------------------------------------------------------
    @app.get("/api/jio/details")
    def jio_details():
        d = read_jio_details(fresh=request.args.get("fresh") == "1")
        return jsonify(d["data"] | {"cached_at": d["t"]})

    # ---- Activity: devices seen and the event timeline (events.py) -----------------------------------------
    @app.get("/api/activity")
    def activity_feed():
        since = int(request.args.get("since") or 0)
        names = store.load().get("jio_names", {})
        gw = {c["mac"]: c["name"] for c in ((_jio_access["data"] or {}).get("clients") or []) if c.get("name")}
        devs = tracker.devices()
        for d in devs:
            if d["router"] == "jio" and (names.get(d["mac"]) or gw.get(d["mac"])):
                d["name"] = names.get(d["mac"]) or gw[d["mac"]]
        return jsonify(events=tracker.events(since=since, limit=1000), alerts=tracker.open_alerts(), devices=devs,
                       watching={r: tracker.last_obs.get(r, 0) for r in ("tplink", "jio")}, t=time.time())

    @app.get("/api/activity/alerts")
    def activity_alerts():
        a = tracker.open_alerts()
        return jsonify(count=len(a), latest=a[-5:])

    @app.post("/api/activity/ack")
    def activity_ack():
        b = request.get_json() or {}
        mac = norm_mac(b.get("mac") or "")
        n = tracker.ack(mac)
        if mac and b.get("trust"):
            tracker.set_trust(mac, True)
        return jsonify(ok=True, acked=n, alerts=tracker.open_alerts())

    # ---- Config backups (TP-Link Router; the Jio Gateway has no backup function) -------------------------
    @app.get("/api/backups")
    def backups_list():
        return jsonify(backups=list_backups())

    @app.post("/api/backup/tplink")
    @logged("tplink", "Config backup")
    def backup_tplink():
        with tplink_client().session() as t:
            data, router_name = t.config_backup()
        folder = BACKUP_DIR()
        folder.mkdir(parents=True, exist_ok=True)
        name = f"tplink-{time.strftime('%Y%m%d-%H%M%S')}.bin"
        (folder / name).write_bytes(data)
        for old in [b["name"] for b in list_backups()][BACKUP_KEEP:]:
            (folder / old).unlink(missing_ok=True)
        note(f"{name} ({len(data) // 1024} KB, router file {router_name})")
        return jsonify(ok=True, name=name, backups=list_backups())

    @app.get("/api/backups/<name>")
    def backup_file(name):
        if not re.fullmatch(r"tplink-\d{8}-\d{6}\.bin", name) or not (BACKUP_DIR() / name).is_file():
            abort(404)
        return send_file(BACKUP_DIR() / name, as_attachment=True, download_name=name, mimetype="application/octet-stream")

    # ---- Security fixes: one setting each, read back by the router module -------------------------------
    @app.post("/api/security/fix")
    @logged("tplink", "Security fix")
    def security_fix():
        fid = (request.get_json() or {}).get("fix", "")
        with tplink_client().session() as t:
            if fid in ("tp-upnp-off", "tp-upnp-on"):
                t.set_upnp(fid.endswith("on"))
            elif fid in ("tp-guest-access-off", "tp-guest-access-on"):
                t.set_guest_access(fid.endswith("on"))
            elif fid in ("tp-wps-off", "tp-wps-on"):
                t.set_wps(fid.endswith("on"))
            elif fid.startswith(("tp-pt-off:", "tp-pt-on:")):
                t.set_port_trigger_enabled(fid.split(":", 1)[1], fid.startswith("tp-pt-on:"))
            else:
                abort(400, "Unknown fix")
        note(fid)
        with _security_lock:
            _security.update(t=0.0)
        return jsonify(ok=True)

    @app.post("/api/security/fix-jio")
    @logged("jio", "Security fix")
    def security_fix_jio():
        fid = (request.get_json() or {}).get("fix", "")
        if fid not in ("jio-wifi-off", "jio-wifi-on"):
            abort(400, "Unknown fix")
        with jio_client().session() as j:
            j.set_wifi_enabled(fid == "jio-wifi-on")
        note(fid)
        with _details_lock:
            _details.update(t=0.0)          # the Jio details carry the Wi-Fi switch - read them again
        with _security_lock:
            _security.update(t=0.0)
        return jsonify(ok=True)

    # ---- Security overview (both routers, read only) ----------------------------------------------------
    @app.get("/api/security")
    def security_overview():
        return jsonify(with_acks(read_security(fresh=request.args.get("fresh") == "1")))

    # ---- Diagnostics: ping / traceroute run on the routers themselves (nothing is changed) ------------------
    @app.post("/api/diag/tplink/<op>")
    def diag_tplink(op):
        if op not in ("start", "continue", "stop"):
            abort(404)
        b = request.get_json() or {}
        tool, target = b.get("tool", "ping"), diag_target(b.get("target", ""))
        if tool not in ("ping", "traceroute"):
            abort(400, "Unknown tool")
        num = lambda k, lo, hi, d: max(lo, min(hi, int(b.get(k) or d)))  # noqa: E731  (the router page's limits)
        with tplink_client().session() as t:
            res = t.diag(op, tool, target, count=num("count", 1, 50, 4), size=num("size", 4, 1472, 64), ttl=num("ttl", 1, 30, 20))
        if op == "start":
            activity.add("info", "tplink", f"Diagnostics: {tool}", target)
        return jsonify(res)

    @app.post("/api/diag/jio")
    def diag_jio():
        b = request.get_json() or {}
        tool = b.get("tool", "ping")
        if tool not in jio_mod.Jio.DIAG_TOOLS:
            abort(400, "Unknown tool")
        target = diag_target(b.get("target", "")) if jio_mod.Jio.DIAG_TOOLS[tool][1] else ""
        if tool in ("ping6", "traceroute6") and ":" not in target and not re.search(r"[a-z]", target):
            abort(400, "IPv6 tools need an IPv6 address or a host name")
        with jio_client().session() as j:
            out = j.diagnose(tool, target)
        activity.add("info", "jio", f"Diagnostics: {tool}", target)
        return jsonify(result=out, finish=True)

    # ---- SecureDNS: AdGuard Home servers (read live; nothing from AdGuard is stored; protection on/off on request) ---------------------
    @app.get("/api/adguard/servers")
    def adguard_servers():
        return jsonify(servers=[{**_ag_public(s), "has_password": bool(store.get_secret(f"adguard:{s['id']}"))} for s in ag_servers()])

    @app.post("/api/adguard/test")
    def adguard_test():
        b = request.get_json() or {}
        client = _ag_from_body(b)
        return jsonify(ok=True, status=client.status())

    @app.post("/api/adguard/servers")
    def adguard_save():
        b = request.get_json() or {}
        client = _ag_from_body(b)
        st = client.status()                              # saved only once it answers with these details
        servers, sid = ag_servers(), str(b.get("id") or "")
        if not sid:
            sid = secrets.token_hex(4)
        entry = {"id": sid, "name": client.name, "url": client.url, "username": (b.get("username") or "").strip()}
        servers = [entry if s["id"] == sid else s for s in servers] if any(s["id"] == sid for s in servers) else servers + [entry]
        store.set_value("adguard", servers)
        if b.get("password"):
            store.set_secret(f"adguard:{sid}", b["password"])
        activity.ok("app", "AdGuard Home: server saved", f"{client.name} · {client.url} · v{str(st['version']).lstrip('v')}")
        return jsonify(ok=True, status=st, servers=[_ag_public(s) for s in servers])

    @app.post("/api/adguard/servers/delete")
    def adguard_delete():
        sid = str((request.get_json() or {}).get("id") or "")
        servers = ag_servers()
        gone = next((s for s in servers if s["id"] == sid), None)
        if not gone:
            abort(404, "That AdGuard Home server is not in the list")
        store.set_value("adguard", [s for s in servers if s["id"] != sid])
        store.delete_secret(f"adguard:{sid}")
        activity.info("app", "AdGuard Home: server removed", gone["name"])
        return jsonify(ok=True)

    @app.get("/api/adguard/overview")
    def adguard_overview():
        # Every server is read (the page lists them all, with their protection switches); the statistics are added
        # up for the chosen one(s) only.
        chosen = {s["id"] for s in _ag_pick(request.args.get("server", "all"))}
        everyone, w = ag_servers(), _ag_warm["each"]
        fresh = w and time.time() - w[0] < AG_FRESH and w[1] == [s["id"] for s in everyone]
        results = w[2] if fresh else _ag_read_each(everyone)
        servers, parts = [], []
        for s, r, err in results:
            row = {"id": s["id"], "name": s["name"], "error": err, "selected": s["id"] in chosen}
            if r:
                st = r["stats"]
                q = int(st.get("num_dns_queries") or 0)
                row |= {**r["status"], "queries": q, "blocked": int(st.get("num_blocked_filtering") or 0),
                        "avg_ms": round(float(st.get("avg_processing_time") or 0) * 1000, 1)}
                if s["id"] in chosen:
                    parts.append(st)
            servers.append(row)
        return jsonify(servers=servers, stats=adguard_mod.merge_stats(parts) if parts else None, t=time.time())

    @app.post("/api/adguard/protection")
    def adguard_protection():
        """Protection on, or off for a while (minutes; 0 = until turned on again), on one server or all of them."""
        b = request.get_json() or {}
        on = bool(b.get("enabled"))
        minutes = int(b.get("minutes") or 0)
        if not on and minutes not in AG_PAUSES:
            abort(400, "Choose how long protection stays off")
        results = _ag_each(_ag_pick(str(b.get("server") or "all")), lambda c: c.set_protection(on, minutes))
        done = [s["name"] for s, _, e in results if not e]
        errors = [e for _, _, e in results if e]
        if done:
            how = ("on" if on else "off until turned on" if not minutes
                   else f"off for {minutes} min" if minutes < 60 else f"off for {minutes // 60} h")
            (activity.ok if on else activity.info)("app", f"DNS protection {how}", " · ".join(done))
        if errors and not done:
            raise ValueError(" · ".join(errors))
        return jsonify(ok=True, done=done, errors=errors)

    @app.get("/api/adguard/querylog")
    def adguard_querylog():
        a = request.args
        limit = min(200, max(10, int(a.get("limit", 60) or 60)))
        search, reason, status = (a.get("search") or "").strip()[:200], a.get("reason", "all"), a.get("status", "all")
        picked = _ag_pick(a.get("server", "all"))
        late = ql_feed.latest
        if not search and reason == "all" and status == "all" and limit <= qlstream.FETCH and late and time.time() - late[0] < 6 \
                and {s["id"] for s in picked} <= {s["id"] for s, _, _ in late[1]}:
            ids = {s["id"] for s in picked}
            results = [(s, (r or [])[:limit], e) for s, r, e in late[1] if s["id"] in ids]
        else:
            results = _ag_each(picked, lambda c: c.querylog(limit, search, reason, status))
        items = sorted((i for _, r, _ in results for i in (r or [])), key=lambda i: -i["t"])[:limit]
        return jsonify(items=items, errors=[{"name": s["name"], "error": e} for s, _, e in results if e], t=time.time())

    ql_feed = qlstream.Feed(lambda: ag_servers(), _ag_each)
    _ag_warm["feed"] = ql_feed

    @app.get("/api/adguard/querylog/stream")
    def adguard_querylog_stream():
        """Server-sent events: each new query, 2 s after it happened (see qlstream.py). Same filters as above."""
        a = request.args
        try:
            servers = _ag_pick(a.get("server", "all"))
        except ValueError as e:
            return jsonify(error=str(e)), 400
        one = servers[0]["name"] if a.get("server", "all") not in ("", "all") and len(servers) == 1 else None
        ok = qlstream.matcher(one, a.get("status", "all"), a.get("reason", "all"), (a.get("search") or "")[:200])
        return Response(stream_with_context(ql_feed.stream(ok)), mimetype="text/event-stream",
                        headers={"X-Accel-Buffering": "no"})

    @app.post("/api/security/ack")
    def security_ack():
        """Acknowledge a finding (or undo). Keyed by router + title, so a finding whose title changes - a new
        password score, a new port - shows again by itself."""
        body = request.get_json() or {}
        key = str(body.get("key", ""))[:300]
        if "|" not in key:
            abort(400, "Unknown finding")
        acks = dict(store.load().get("security_ack") or {})
        if body.get("on", True):
            acks[key] = time.time()
        else:
            acks.pop(key, None)
        store.set_value("security_ack", acks)
        activity.add("info", key.split("|", 1)[0], "Security: " + ("acknowledged" if body.get("on", True) else "acknowledgement removed"),
                     key.split("|", 1)[1])
        return jsonify(with_acks(read_security()))

    # ---- Jio Gateway CPU / memory: always answers at once from the last reading; a reading takes ~9 s on
    # the gateway, so it is refreshed in the background - only while a page keeps asking (the Jio tab is open).
    @app.get("/api/jio/load")
    def jio_load():
        now = time.time()
        if (not _jio_load["running"] and now - _jio_load["t"] >= JIO_LOAD_EVERY
                and now - _jio_load["t_err"] >= JIO_LOAD_EVERY * 2):
            _jio_load["running"] = True
            threading.Thread(target=_refresh_jio_load, name="routerdash-jio-load", daemon=True).start()
        return jsonify(data=_jio_load["data"], t=_jio_load["t"], history=list(_jio_load["history"]),
                       running=_jio_load["running"], error=_jio_load["error"])

    # ---- TP-Link Router Wi-Fi networks (access points) ------------------------------------------------
    @app.get("/api/tplink/wifi")
    def tp_wifi():
        with tplink_client().session() as t:
            nets = t.wifi_networks()
        return jsonify(networks=nets, pc=pc_on_tplink())

    @app.post("/api/tplink/wifi/<form>")
    @logged("tplink", "Wi-Fi: switch a network")
    def tp_wifi_set(form):
        b = request.get_json() or {}
        on = bool(b.get("enable"))
        with tplink_client().session() as t:
            cur = next((n for n in t.wifi_networks() if n["id"] == form), None)
            if not cur:
                abort(404, "That Wi-Fi network is not set up on the TP-Link Router.")
            # a main network carries most devices (maybe this PC): switching it off must be confirmed on the page
            if not on and cur["group"] == "main" and not b.get("confirm"):
                abort(409, f"Switching off {cur['ssid']} disconnects every device on it - confirm first.")
            n = t.set_wifi_enabled(form, on)
            note(f"{n['ssid']} ({n['label']}) {'on' if on else 'off'}")
        _cache.update(t=0.0, data=None)       # the summary lists the networks too
        return jsonify(ok=True, network=n)

    @app.post("/api/tplink/wifi-guest")
    @logged("tplink", "Wi-Fi: switch all guest networks")
    def tp_wifi_guest():
        on = bool((request.get_json() or {}).get("enable"))
        with tplink_client().session() as t:
            nets = t.set_guest_wifi(on)
        note(f"All guest Wi-Fi {'on' if on else 'off'} ({', '.join(n['label'] for n in nets)})")
        _cache.update(t=0.0, data=None)
        return jsonify(ok=True, networks=nets)

    @app.get("/api/tplink/wifi-extra")
    def tp_wifi_extra():
        with tplink_client().session() as t:
            return jsonify(settings=t.wifi_extra())

    @app.post("/api/tplink/wifi-extra")
    @logged("tplink", "Wi-Fi: additional settings")
    def tp_wifi_extra_set():
        b = request.get_json() or {}
        changes = b.get("changes") or {}
        if not isinstance(changes, dict) or not changes:
            abort(400, "Nothing to save.")
        with tplink_client().session() as t:
            if not b.get("confirm"):
                abort(409, "Saving restarts the router's Wi-Fi - confirm first.")
            cur = t.wifi_extra()
            new = t.set_wifi_extra(changes)
        note("Wi-Fi additional settings: " + ", ".join(f"{k} {cur.get(k)} -> {new.get(k)}" for k in changes))
        _cache.update(t=0.0, data=None)
        return jsonify(ok=True, settings=new)

    # ---- TP-Link Router Internet Config ---------------------------------------------------------------
    @app.get("/api/tplink/internet")
    def tp_internet():
        with tplink_client().session() as t:
            return jsonify(t.internet())

    def _internet_after(t):
        _cache.update(t=0.0, data=None)    # the summary shows WAN / DNS too - read it fresh next time
        return jsonify(ok=True, internet=t.internet())

    @app.post("/api/tplink/internet/ipv4")
    @logged("tplink", "Internet: IPv4 settings")
    def tp_internet_ipv4():
        b = request.get_json()
        with tplink_client().session() as t:
            t.set_ipv4_dynamic(b.get("dns_mode", ""), b.get("dns") or [], str(b.get("mtu", "")), b.get("hostname", ""))
            note(f"DNS {b.get('dns_mode')} {', '.join(x for x in (b.get('dns') or []) if x)} · MTU {b.get('mtu')} · {b.get('hostname')}")
            return _internet_after(t)

    @app.post("/api/tplink/internet/ipv6")
    @logged("tplink", "Internet: IPv6 settings")
    def tp_internet_ipv6():
        b = request.get_json()
        with tplink_client().session() as t:
            t.set_ipv6_dynamic(b.get("dns_mode", ""), b.get("dns") or [], b.get("ip_mode", ""), b.get("ip_config", ""))
            note(f"DNS {b.get('dns_mode')} {', '.join(x for x in (b.get('dns') or []) if x)} · {b.get('ip_mode')} · {b.get('ip_config')}")
            return _internet_after(t)

    @app.post("/api/tplink/internet/secure-dns/detect")
    def tp_internet_dot_detect():
        b = request.get_json()
        with tplink_client().session() as t:
            return jsonify(t.check_secure_dns(b.get("privacy", ""), b.get("mode", ""), b.get("servers") or []))

    @app.post("/api/tplink/internet/secure-dns")
    @logged("tplink", "Internet: Secure DNS")
    def tp_internet_dot():
        b = request.get_json()
        with tplink_client().session() as t:
            t.set_secure_dns(b.get("privacy", ""), b.get("mode", ""), b.get("servers") or [])
            note(f"{b.get('privacy')} {b.get('mode')} {', '.join(b.get('servers') or [])}")
            return _internet_after(t)

    @app.post("/api/tplink/internet/mac")
    @logged("tplink", "Internet: WAN MAC address")
    def tp_internet_mac():
        b = request.get_json()
        with tplink_client().session() as t:
            t.set_mac_clone(b.get("type", ""), b.get("custom", ""))
            note(f"{b.get('type')} {b.get('custom', '')}".strip())
            return _internet_after(t)

    # ---- Jio Gateway clients: read fresh on demand (2 pages, ~3-6 s warm), names kept by RouterDash ----
    @app.get("/api/jio/clients")
    def jio_clients():
        with jio_client().session() as j:
            rows = j.clients(_jio_ssids() or None)
            if time.time() - _jio_access["t"] > JIO_ACCESS_EVERY:      # the gateway's names + blocked state
                try:
                    _jio_access.update(data=j.access_clients(fresh=True), t=time.time())
                except Exception:  # noqa: BLE001 - names are a bonus; the client list still works
                    pass
        rows = _name_jio_clients(rows)
        _track_jio(rows)
        ids = _tp_ids()
        return jsonify(clients=rows, t=time.time(), access=_jio_access["data"], tp_mac=_tp_wan_mac(),
                       tp_macs=sorted(ids[0]), tp_ips=sorted(ids[1]))

    @app.get("/api/jio/live")
    def jio_live():
        """Instant: the last background reading of the often-changing Jio data; starts a new one when it is older
        than JIO_LIVE_EVERY. Only asked while the Jio page is open, so nothing is read otherwise."""
        now = time.time()
        if (not _jio_live["running"] and now - _jio_live["t"] >= JIO_LIVE_EVERY
                and now - _jio_live["t_err"] >= JIO_LIVE_EVERY * 2):
            _jio_live["running"] = True
            threading.Thread(target=_refresh_jio_live, name="routerdash-jio-live", daemon=True).start()
        d = _jio_live["data"]
        if d and d.get("clients"):
            ids = _tp_ids()
            for c in d["clients"]:
                c["is_tplink"] = _is_tplink(c, ids)
        return jsonify(data=d, t=_jio_live["t"], running=_jio_live["running"], error=_jio_live["error"],
                       every=JIO_LIVE_EVERY)

    @app.post("/api/jio/clients/name")
    @logged("jio", "Clients: name a device")
    def jio_client_name():
        b = request.get_json()
        mac = (b.get("mac") or "").strip().upper().replace("-", ":")
        name = " ".join((b.get("name") or "").split())
        if not re.fullmatch(r"[0-9A-F]{2}(:[0-9A-F]{2}){5}", mac):
            raise ValueError("Not a MAC address")
        if len(name) > 40:
            raise ValueError("Names can be up to 40 characters")
        names = store.load().get("jio_names", {})
        if name:
            names[mac] = name
        else:
            names.pop(mac, None)
        store.set_value("jio_names", names)
        note(f"{mac} -> {name or '(name cleared)'}")
        return jsonify(ok=True)

    # ---- Jio Gateway: Client Access Control (names, block / allow) and fixed addresses ------------------------
    def _jio_access_read(j) -> dict:
        data = j.access_clients(fresh=True)
        _jio_access.update(data=data, t=time.time())
        return data

    @app.get("/api/jio/access")
    def jio_access():
        with jio_client().session() as j:
            return jsonify(_jio_access_read(j))

    @app.post("/api/jio/access/rename")
    @logged("jio", "Clients: rename on the gateway")
    def jio_access_rename():
        b = request.get_json() or {}
        mac, name = norm_mac(b.get("mac") or ""), " ".join((b.get("name") or "").split())
        with jio_client().session() as j:
            j.rename_client(mac, name)
            data = _jio_access_read(j)
        names = store.load().get("jio_names", {})
        if names.pop(mac, None) is not None:           # the gateway's name now applies everywhere
            store.set_value("jio_names", names)
        note(f"{mac} -> {name}")
        return jsonify(data)

    @app.post("/api/jio/access/block")
    @logged("jio", "Clients: block / allow")
    def jio_access_block():
        b = request.get_json() or {}
        mac, blocked = norm_mac(b.get("mac") or ""), bool(b.get("blocked", True))
        if blocked:
            tp_mac = _tp_wan_mac()
            if not tp_mac:
                raise ValueError("RouterDash doesn't know the TP-Link Router's WAN address yet - open the Overview once, then try again")
            if mac == tp_mac:
                raise ValueError("That is the TP-Link Router - blocking it would cut the internet for the whole home network")
        with jio_client().session() as j:
            j.set_client_blocked(mac, blocked)
            data = _jio_access_read(j)
        note(f"{'blocked' if blocked else 'allowed'} {mac}")
        return jsonify(data)

    @app.get("/api/jio/reservations")
    def jio_reservations():
        with jio_client().session() as j:
            return jsonify(reservations=j.reservations(fresh=True), tp_mac=_tp_wan_mac())

    @app.post("/api/jio/reservations")
    @logged("jio", "Fixed addresses: save")
    def jio_reservation_save():
        b = request.get_json() or {}
        rid = str(b.get("id") or "-1")
        with jio_client().session() as j:
            if rid != "-1":
                cur = next((r for r in j.reservations(fresh=True) if r["id"] == rid), None)
                if cur and cur["mac"] == _tp_wan_mac() and norm_mac(b.get("mac") or "") != cur["mac"]:
                    raise ValueError("The TP-Link Router's fixed address keeps its MAC")
            j.save_reservation(b.get("name", ""), (b.get("ip") or "").strip(), b.get("mac", ""), rid)
            rows = j.reservations(fresh=True)
        note(f"{b.get('name', '')} {b.get('ip', '')} {b.get('mac', '')}")
        return jsonify(reservations=rows, tp_mac=_tp_wan_mac())

    @app.post("/api/jio/reservations/delete")
    @logged("jio", "Fixed addresses: delete")
    def jio_reservation_delete():
        rid = str((request.get_json() or {}).get("id") or "")
        with jio_client().session() as j:
            cur = next((r for r in j.reservations(fresh=True) if r["id"] == rid), None)
            if cur and cur["mac"] == _tp_wan_mac():
                raise ValueError("That is the TP-Link Router's fixed address - keep it, or its WAN address can change")
            j.delete_reservation(rid)
            rows = j.reservations(fresh=True)
        note(f"deleted {cur['name'] if cur else rid}")
        return jsonify(reservations=rows, tp_mac=_tp_wan_mac())

    # ---- Jio firewall -------------------------------------------------------------------------
    @app.get("/api/jio/firewall")
    def jio_firewall():
        with jio_client().session() as j:
            rules = j.rules()
            services = j.services()
        return jsonify(rules=rules, services=services)

    def _rule_args(b: dict) -> dict:
        return {
            "service": b.get("service", ""), "action": b.get("action", "ACCEPT"), "direction": b.get("direction", "Inbound"),
            "source": (str(b.get("source_type", "0")), (b.get("source_start") or "").strip(), (b.get("source_end") or "").strip()),
            "destination": (str(b.get("dest_type", "0")), (b.get("dest_start") or "").strip(), (b.get("dest_end") or "").strip()),
            "schedule": b.get("schedule") or "No Schedule",
        }

    def _rule_note(family: str, a: dict) -> str:
        return (f"{family} {a['direction'] if family == 'ipv6' else 'Outbound'} {a['service']} {a['action']} "
                f"{_addr(a['source'])} -> {_addr(a['destination'])}")

    @app.post("/api/jio/rules")
    @logged("jio", "Firewall: add rule")
    def jio_add_rule():
        b = request.get_json()
        family, a = b.get("family", "ipv6"), _rule_args(b)
        with jio_client().session() as j:
            j.add_rule(family, **a)
            fresh = _fw(j)
        note(_rule_note(family, a))
        return jsonify(ok=True, **fresh)

    @app.post("/api/jio/rules/<family>/<rule_id>/edit")
    @logged("jio", "Firewall: edit rule")
    def jio_edit_rule(family, rule_id):
        a = _rule_args(request.get_json())
        with jio_client().session() as j:
            j.edit_rule(family, rule_id, **a)
            fresh = _fw(j)
        note(f"#{rule_id}: " + _rule_note(family, a))
        return jsonify(ok=True, **fresh)

    @app.post("/api/jio/rules/<family>/<rule_id>/<op>")
    @logged("jio", "Firewall: change rule")
    def jio_rule_op(family, rule_id, op):
        b = request.get_json() or {}
        with jio_client().session() as j:
            if op == "delete":
                j.delete_rule(family, rule_id)
            elif op in ("enable", "disable"):
                j.set_rule_enabled(family, rule_id, op == "enable")
            else:
                abort(400, "op must be delete, enable or disable")
            fresh = _fw(j)
        note(f"{op} {family} rule #{rule_id} {b.get('label', '')}".strip())
        return jsonify(ok=True, **fresh)

    @app.post("/api/jio/services")
    @logged("jio", "Firewall: add custom service")
    def jio_add_service():
        b = request.get_json()
        start = int(b.get("port_start") or 0)
        end = int(b.get("port_end") or start)
        with jio_client().session() as j:
            j.add_service((b.get("name") or "").strip(), b.get("protocol", "TCP"), start, end)
            fresh = _fw(j)
        note(f"{b.get('name')} {b.get('protocol')} {start}-{end}")
        return jsonify(ok=True, **fresh)

    @app.post("/api/jio/services/<service_id>/delete")
    @logged("jio", "Firewall: delete custom service")
    def jio_delete_service(service_id):
        b = request.get_json() or {}
        with jio_client().session() as j:
            j.delete_service(service_id)
            fresh = _fw(j)
        note(b.get("label", service_id))
        return jsonify(ok=True, **fresh)

    # ---- TP-Link routing ------------------------------------------------------------------------
    @app.get("/api/tplink/routes")
    def tp_routes():
        with tplink_client().session() as t:
            return jsonify(t.routes())

    @app.post("/api/tplink/routes")
    @logged("tplink", "Routing: add static route")
    def tp_add_route():
        b = request.get_json()
        name = (b.get("name") or "").strip()
        if not re.fullmatch(r"[A-Za-z0-9 _-]{1,32}", name):
            abort(400, "Route name: letters, digits, space, - or _ (max 32)")
        with tplink_client().session() as t:
            t.add_static_route(name, (b.get("target") or "").strip(), (b.get("gateway") or "").strip(), b.get("interface", "LAN"))
        note(f"{name}: {b.get('target')} via {b.get('gateway')} ({b.get('interface')})")
        return jsonify(ok=True)

    @app.post("/api/tplink/routes/<int:index>/delete")
    @logged("tplink", "Routing: delete static route")
    def tp_delete_route(index):
        b = request.get_json() or {}
        with tplink_client().session() as t:
            t.delete_static_route(index)
        note(b.get("label", f"#{index}"))
        return jsonify(ok=True)

    # ---- Jio Gateway routing ----------------------------------------------------------------------
    @app.get("/api/jio/routing")
    def jio_routing():
        with jio_client().session() as j:
            return jsonify(j.routing() | {"t": time.time()})

    @app.post("/api/jio/routes")
    @logged("jio", "Routing: add static route")
    def jio_add_route():
        b = request.get_json() or {}
        try:
            net = ipaddress.IPv4Network((b.get("destination") or "").strip(), strict=True)
        except ValueError:
            abort(400, "Destination: a network like 192.168.0.0/24 (the address must be the start of the network)")
        name, gw = (b.get("name") or "").strip(), (b.get("gateway") or "").strip()
        with jio_client().session() as j:
            j.add_static_route(name, str(net.network_address), str(net.netmask), gw, int(b.get("metric") or 2),
                               b.get("network") or "Local", bool(b.get("active", True)))
            note(f"{name}: {net} via {gw} ({b.get('network') or 'Local'})")
            return jsonify(ok=True, routing=j.routing() | {"t": time.time()})

    @app.get("/api/jio/routes/<route_id>/dialog")
    def jio_route_dialog(route_id):
        """Read-only check: what the gateway's Edit dialog for this route holds (opened, never saved)."""
        with jio_client().session() as j:
            d = j.static_route_dialog(route_id)
            d.pop("_html", None)
            return jsonify(d)

    @app.post("/api/jio/routes/<route_id>")
    @logged("jio", "Routing: edit static route")
    def jio_edit_route(route_id):
        b = request.get_json() or {}
        try:
            net = ipaddress.IPv4Network((b.get("destination") or "").strip(), strict=True)
        except ValueError:
            abort(400, "Destination: a network like 192.168.0.0/24 (the address must be the start of the network)")
        name, gw = (b.get("name") or "").strip(), (b.get("gateway") or "").strip()
        active = bool(b.get("active", True))
        with jio_client().session() as j:
            j.edit_static_route(route_id, name, str(net.network_address), str(net.netmask), gw, int(b.get("metric") or 2),
                                b.get("network") or "Local", active)
            note(f"{name}: {net} via {gw or 'direct'} ({b.get('network') or 'Local'}, {'active' if active else 'inactive'})")
            return jsonify(ok=True, routing=j.routing() | {"t": time.time()})

    @app.post("/api/jio/routes/<route_id>/delete")
    @logged("jio", "Routing: delete static route")
    def jio_delete_route(route_id):
        b = request.get_json() or {}
        with jio_client().session() as j:
            j.delete_static_route(route_id)
            note(b.get("label", route_id))
            return jsonify(ok=True, routing=j.routing() | {"t": time.time()})

    # ---- Port forwarding (LAN Config) ------------------------------------------------------------------
    @app.get("/api/tplink/forwards")
    def tp_forwards():
        with tplink_client().session() as t:
            return jsonify(forwards=t.port_forwards(), t=time.time())

    @app.post("/api/tplink/forwards")
    @logged("tplink", "Port forwarding: add")
    def tp_add_forward():
        b = request.get_json() or {}
        with tplink_client().session() as t:
            t.add_port_forward(b.get("name", ""), b.get("ip", ""), b.get("external_port", ""), b.get("internal_port", ""),
                               b.get("protocol", "ALL"), bool(b.get("enabled", True)))
            note(f"{b.get('name')}: {b.get('protocol', 'ALL')} {b.get('external_port')} -> {b.get('ip')}"
                 + (f":{b['internal_port']}" if b.get("internal_port") else ""))
            return jsonify(ok=True, forwards=t.port_forwards(), t=time.time())

    @app.post("/api/tplink/forwards/<int:index>/<op>")
    @logged("tplink", "Port forwarding: change")
    def tp_change_forward(index, op):
        b = request.get_json() or {}
        name = b.get("name", "")
        if op not in ("delete", "enable", "disable"):
            abort(404)
        with tplink_client().session() as t:
            if op == "delete":
                t.delete_port_forward(index, name)
            else:
                t.set_port_forward_enabled(index, name, op == "enable")
            note(f"{name}: {op}d")
            return jsonify(ok=True, forwards=t.port_forwards(), t=time.time())

    # ---- Fixed addresses (TP-Link Router DHCP reservations) --------------------------------------------
    @app.get("/api/tplink/reservations")
    def tp_reservations():
        with tplink_client().session() as t:
            return jsonify(reservations=t.reservations(), t=time.time())

    @app.post("/api/tplink/reservations")
    @logged("tplink", "Fixed address: add")
    def tp_add_reservation():
        b = request.get_json() or {}
        with tplink_client().session() as t:
            t.add_reservation(b.get("mac", ""), b.get("ip", ""), b.get("name", ""))
            note(f"{b.get('name') or b.get('mac')}: {b.get('mac')} -> {b.get('ip')}")
            return jsonify(ok=True, reservations=t.reservations(), t=time.time())

    @app.post("/api/tplink/reservations/delete")
    @logged("tplink", "Fixed address: remove")
    def tp_delete_reservation():
        b = request.get_json() or {}
        with tplink_client().session() as t:
            t.delete_reservation(b.get("mac", ""))
            note(f"{b.get('name') or b.get('mac')} ({b.get('mac')})")
            return jsonify(ok=True, reservations=t.reservations(), t=time.time())

    @app.get("/api/jio/forwards")
    def jio_forwards():
        with jio_client().session() as j:
            return jsonify(j.port_forwards() | {"t": time.time()})

    @app.post("/api/jio/forwards")
    @logged("jio", "Port forwarding: add")
    def jio_add_forward():
        b = request.get_json() or {}
        name = (b.get("name") or "").strip()
        try:
            ext, internal = int(b.get("external_port") or 0), int(b.get("internal_port") or 0)
        except ValueError:
            abort(400, "Ports must be numbers")
        with jio_client().session() as j:
            j.add_port_forward(name, b.get("protocol", "TCP"), ext, (b.get("ip") or "").strip(), internal or None,
                               (b.get("source") or "").strip())
            note(f"{name}: {b.get('protocol')} {ext} -> {b.get('ip')}:{internal or ext}")
            return jsonify(ok=True, **j.port_forwards(fresh=True), t=time.time())

    @app.post("/api/jio/forwards/<rule_id>/delete")
    @logged("jio", "Port forwarding: delete")
    def jio_delete_forward(rule_id):
        b = request.get_json() or {}
        with jio_client().session() as j:
            j.delete_port_forward(rule_id)
            note(b.get("label", rule_id))
            return jsonify(ok=True, **j.port_forwards(fresh=True), t=time.time())

    # ---- TP-Link Router clients: rename / block -----------------------------------------------------
    @app.get("/api/tplink/blocked")
    def tp_blocked():
        with tplink_client().session() as t:
            a = t.access_state()
        return jsonify(a)

    @app.post("/api/tplink/clients/rename")
    @logged("tplink", "Clients: rename")
    def tp_rename():
        b = request.get_json()
        name = (b.get("name") or "").strip()
        with tplink_client().session() as t:
            t.rename_client(b.get("mac", ""), name)
        _renamed[tplink_mod._mac(b.get("mac", ""))] = (name, time.time())
        _apply_renames(_live["clients"])
        cached = (_cache["data"] or {}).get("tplink") or {}
        _apply_renames(cached.get("clients"))
        note(f"{b.get('old', '')} -> {name} ({b.get('mac', '')})")
        return jsonify(ok=True)

    @app.post("/api/tplink/clients/block")
    @logged("tplink", "Clients: block / unblock")
    def tp_block():
        b = request.get_json()
        blocked = bool(b.get("blocked", True))
        with tplink_client().session() as t:
            how = t.set_blocked(b.get("mac", ""), b.get("name", ""), b.get("ip", ""), b.get("type", ""), blocked)
            a = t.access_state()
        note(f"{'blocked' if blocked else 'unblocked'} {b.get('name', '')} ({b.get('mac', '')}) via {how}")
        return jsonify(ok=True, access=a)

    # ---- one device: usage, apps, speed limit, priority, isolation (opened from Traffic) ------------------
    def _mac_arg(v) -> str:
        m = str(v or "").strip().upper().replace("-", ":")
        if not re.fullmatch(r"([0-9A-F]{2}:){5}[0-9A-F]{2}", m):
            abort(400, "Not a MAC address")
        return m

    def _period_arg(v) -> str:
        if v not in ("today", "week", "month"):
            abort(400, "period must be today, week or month")
        return v

    def _device_payload(t, mac: str, period: str) -> dict:
        iso = t.isolation()
        acc = t.access_state()
        blocked = acc["enabled"] and acc["mode"] == "black" and any(x["mac"] == mac for x in acc["list"])
        return {"mac": mac, "period": period, "controls": t.client_controls(mac), "usage": t.device_usage(mac, period),
                "apps": t.device_apps(mac, period),
                "isolation": {"enabled": iso["enabled"], "isolated": any(x["mac"] == mac for x in iso["isolated"]),
                              "can": any(x["mac"] == mac for x in iso["candidates"]), "host": mac == iso["host_mac"]},
                "access": {"blocked": blocked, "mode": acc["mode"], "enabled": acc["enabled"]},
                "qos": t.qos_state(),
                "names": {d["mac"]: d["name"] for d in t.known_devices()}}

    @app.get("/api/tplink/device")
    def tp_device():
        mac, period = _mac_arg(request.args.get("mac")), _period_arg(request.args.get("period", "today"))
        with tplink_client().session() as t:
            return jsonify(_device_payload(t, mac, period))

    @app.get("/api/tplink/device/apps")
    def tp_device_apps():
        """The apps one device used: its top 5 (one router read - the Network Map's popup), or with full=1 every app
        named in any hour / day of the period (one read per busy hour or day; kept 5 minutes)."""
        mac, period = _mac_arg(request.args.get("mac")), _period_arg(request.args.get("period", "today"))
        if request.args.get("full") != "1":
            with tplink_client().session() as t:
                return jsonify(t.device_apps(mac, period))
        key = (mac, period)
        hit = _apps_full.get(key)
        if hit and time.time() - hit[0] < 300 and request.args.get("fresh") != "1":
            return jsonify(hit[1])
        with tplink_client().session() as t:
            r = t.device_apps(mac, period, full=True)
        r["t"] = time.time()
        _apps_full[key] = (r["t"], r)
        return jsonify(r)

    _apps_full: dict = {}

    @app.get("/api/traffic/all")
    def traffic_all():
        """Every device and every app the router knows for the period (Traffic > All devices / All apps), kept 5 min."""
        period = _period_arg(request.args.get("period", "today"))
        hit = _usage_all.get(period)
        if hit and time.time() - hit["t"] < 300 and request.args.get("fresh") != "1":
            return jsonify(hit)
        prog = _usage_prog[period] = {"done": 0, "total": 0, "name": "", "running": True, "since": time.time()}
        try:
            with tplink_client().session() as t:
                _usage_all[period] = t.usage_all(period, lambda i, n, name: prog.update(done=i, total=n, name=name))
        finally:
            prog.update(running=False, done=prog["total"])
        return jsonify(_usage_all[period])

    @app.get("/api/traffic/all/progress")
    def traffic_all_progress():
        """How far the reading above has got (no router call): the usage report's loading bar."""
        period = _period_arg(request.args.get("period", "today"))
        return jsonify(_usage_prog.get(period) or {"done": 0, "total": 0, "name": "", "running": False})

    @app.get("/api/traffic/app")
    def traffic_app():
        try:
            appid = int(request.args.get("appid", ""))
        except ValueError:
            abort(400, "appid must be a number")
        period = _period_arg(request.args.get("period", "today"))
        with tplink_client().session() as t:
            return jsonify(devices=t.app_devices(appid, period), categories=t.app_categories().get(appid, []))

    @app.post("/api/tplink/device/limit")
    @logged("tplink", "Device: speed limit")
    def tp_device_limit():
        b = request.get_json() or {}
        mac = _mac_arg(b.get("mac"))
        try:
            down, up = int(b.get("down_kbps", -1)), int(b.get("up_kbps", -1))
        except (TypeError, ValueError):
            abort(400, "Limits are numbers in Kbps")
        on = bool(b.get("on"))
        with tplink_client().session() as t:
            t.set_speed_limit(mac, on, down, up)
            out = _device_payload(t, mac, _period_arg(b.get("period", "today")))
        fmt = lambda v: "no limit" if v == -1 else f"{v / 1024:g} Mbps" if v >= 1024 else f"{v} Kbps"  # noqa: E731
        note(f"{b.get('name') or mac}: {'on - down ' + fmt(down) + ', up ' + fmt(up) if on else 'off'}")
        return jsonify(out)

    @app.post("/api/tplink/device/priority")
    @logged("tplink", "Device: priority")
    def tp_device_priority():
        b = request.get_json() or {}
        mac, on, period = _mac_arg(b.get("mac")), bool(b.get("on")), str(b.get("lasts", "-1"))
        with tplink_client().session() as t:
            t.set_priority(mac, on, period)
            out = _device_payload(t, mac, _period_arg(b.get("period", "today")))
        note(f"{b.get('name') or mac}: {'on, ' + tplink_mod.TpLink.PRIORITY_PERIODS.get(period, period).lower() if on else 'off'}")
        return jsonify(out)

    # ---- QoS (Internet Config > QoS) ---------------------------------------------------------------------
    @app.get("/api/tplink/qos")
    def tp_qos():
        with tplink_client().session() as t:
            return jsonify(t.qos())

    @app.get("/api/tplink/qos/apps")
    def tp_qos_apps():
        """The app catalog for custom scenes (about 2100 apps), only when a scene is being made or changed."""
        with tplink_client().session() as t:
            return jsonify(t.qos_catalog())

    @app.post("/api/tplink/qos/enable")
    @logged("tplink", "QoS: on / off")
    def tp_qos_enable():
        on = bool((request.get_json() or {}).get("on"))
        with tplink_client().session() as t:
            t.qos_enable(on)
            out = t.qos()
        note("on" if on else "off")
        return jsonify(out)

    def _qos_bw(b: dict) -> dict:
        try:
            return {"down": int(b.get("down")), "up": int(b.get("up")), "down_unit": str(b.get("down_unit")), "up_unit": str(b.get("up_unit"))}
        except (TypeError, ValueError):
            abort(400, "Bandwidth must be whole numbers")

    @app.post("/api/tplink/qos/bandwidth")
    @logged("tplink", "QoS: bandwidth")
    def tp_qos_bandwidth():
        bw = _qos_bw(request.get_json() or {})
        with tplink_client().session() as t:
            t.qos_bandwidth(bw["down"], bw["up"], bw["down_unit"], bw["up_unit"])
            out = t.qos()
        note(f"down {bw['down']} {bw['down_unit']}, up {bw['up']} {bw['up_unit']}")
        return jsonify(out)

    @app.post("/api/tplink/qos/scenes")
    @logged("tplink", "QoS: scenes")
    def tp_qos_scenes():
        b = request.get_json() or {}
        scenes, deleted = b.get("scenes"), b.get("deleted") or []
        if not isinstance(scenes, list) or not isinstance(deleted, list):
            abort(400, "scenes must be a list")
        with tplink_client().session() as t:
            t.qos_scenes(scenes, deleted)
            out = t.qos()
        names = lambda x: x["name"] or x["mode"].replace("_", " ")  # noqa: E731
        sel = sorted((x for x in out["scenes"] if x["selected"]), key=lambda x: x["priority"])
        note(", ".join(names(x) for x in sel) or "none chosen")
        return jsonify(out)

    @app.post("/api/tplink/qos/clients")
    @logged("tplink", "QoS: clients")
    def tp_qos_clients():
        clients = (request.get_json() or {}).get("clients")
        if not isinstance(clients, list):
            abort(400, "clients must be a list")
        with tplink_client().session() as t:
            t.qos_clients(clients)
            out = t.qos()
        note(", ".join(c["name"] for c in out["clients"]) or "none")
        return jsonify(out)

    @app.post("/api/tplink/qos/setup")
    @logged("tplink", "QoS: set up")
    def tp_qos_setup():
        b = request.get_json() or {}
        bw, scenes, clients = _qos_bw(b.get("bandwidth") or {}), b.get("scenes") or [], b.get("clients") or []
        if not isinstance(scenes, list) or not isinstance(clients, list):
            abort(400, "scenes and clients must be lists")
        with tplink_client().session() as t:
            t.qos_setup(bw, scenes, clients)
            out = t.qos()
        note(f"{len(scenes)} scene(s), {len(clients)} client(s)")
        return jsonify(out)

    @app.get("/api/tplink/isolation")
    def tp_isolation():
        with tplink_client().session() as t:
            return jsonify(t.isolation())

    @app.post("/api/tplink/isolation")
    @logged("tplink", "Device isolation: on / off")
    def tp_isolation_set():
        on = bool((request.get_json() or {}).get("on"))
        with tplink_client().session() as t:
            t.set_isolation_enabled(on)
            out = t.isolation()
        note("on" if on else "off - isolated devices can reach the home network again")
        return jsonify(out)

    @app.post("/api/tplink/isolation/add")
    @logged("tplink", "Device isolation: add")
    def tp_isolation_add():
        b = request.get_json() or {}
        macs = [_mac_arg(m) for m in b.get("macs") or []]
        if not macs:
            abort(400, "Choose at least one device")
        with tplink_client().session() as t:
            t.isolate(macs)
            out = t.isolation()
        note(", ".join(b.get("names") or macs))
        return jsonify(out)

    @app.post("/api/tplink/isolation/remove")
    @logged("tplink", "Device isolation: remove")
    def tp_isolation_remove():
        b = request.get_json() or {}
        mac = _mac_arg(b.get("mac"))
        with tplink_client().session() as t:
            t.unisolate(mac)
            out = t.isolation()
        note(b.get("name") or mac)
        return jsonify(out)

    # ---- Parental Controls (TP-Link HomeShield basic) ------------------------------------------------------
    @app.get("/api/parental")
    def parental_get():
        with tplink_client().session() as t:
            return jsonify(t.parental())

    # ---- website icons for Parental Controls' visited / blocked lists (see favicons.py) ----------------------------
    from .favicons import FaviconCache
    from .store import _config_dir
    favs = FaviconCache(_config_dir() / "favicons")

    @app.get("/api/favicon")
    def favicon():
        got = favs.get(request.args.get("d") or "")
        if not got:
            abort(404)
        resp = app.response_class(got[0], mimetype=got[1])
        resp.headers["Cache-Control"] = "private, max-age=604800"
        return resp

    @app.get("/api/parental/guest")
    def parental_guest_get():
        return jsonify(pcg_status())

    @app.post("/api/parental/guest")
    def parental_guest_set():
        b = request.get_json() or {}
        on, prof = bool(b.get("on")), str(b.get("profile") or "")
        try:
            keep = int(b.get("keep_days") or 14)
        except (TypeError, ValueError):
            keep = 14
        if not 1 <= keep <= 90:
            return jsonify(error="Keep devices for 1 to 90 days"), 400
        if on and not re.fullmatch(r"\d{1,6}", prof):
            return jsonify(error="Pick a profile first"), 400
        if on:
            with tplink_client().session() as t:
                pc = t.parental()
            _pcg["pc"], _pcg["pc_t"] = pc, time.time()
            name = next((p["name"] for p in pc["profiles"] if p["id"] == prof), None)
            if not name:
                return jsonify(error="That profile is no longer on the router - reload the page"), 400
        s = pcg_settings()
        was = (s["on"], s["profile"], s["keep_days"])
        s.update(on=on, profile=prof if on else s["profile"], keep_days=keep)
        if (on, s["profile"], keep) != was:
            _pcg_log("info", (f"Switched on: everyone on the guest Wi-Fi goes into {name}; devices not seen for {keep} days are removed"
                              if on else "Switched off by you - devices already added stay in the profile"), s)
        store.set_value("pc_guest", s)
        _pcg["noted"].clear()
        _pcg["kick"] = on
        return jsonify(pcg_status())

    @app.get("/api/parental/follow")
    def parental_follow_get():
        return jsonify(pcf_status())

    @app.post("/api/parental/follow")
    def parental_follow_set():
        on = bool((request.get_json() or {}).get("on"))
        s = pcf_settings()
        if s["on"] != on:
            s["on"] = on
            _pcf_log("info", "Switched on: devices that come back with a new private address join their profile again" if on
                     else "Switched off by you - addresses already added stay in their profiles", s)
            store.set_value("pc_follow", s)
        return jsonify(pcf_status())

    @app.get("/api/parental/<oid>/details")
    def parental_details(oid):
        if not re.fullmatch(r"\d{1,6}", oid):
            return jsonify(error="Not a profile id"), 400
        with tplink_client().session() as t:
            return jsonify(t.parental_details(oid))

    @app.post("/api/parental/save")
    @logged("tplink", "Parental Controls: profile saved")
    def parental_save():
        prof = (request.get_json() or {}).get("profile") or {}
        with tplink_client().session() as t:
            before = next((p["devices"] for p in t.parental()["profiles"] if p["id"] == str(prof.get("id") or "-1")), [])
            t.parental_save(prof)
            out = t.parental()
        taken = set(before) - {tplink_mod._mac(m) for m in prof.get("devices") or []}
        if taken:                                   # taken out by you: Follow by Name won't add them back by name
            fs = pcf_settings()
            fs["dismissed"].update({m: time.time() for m in taken})
            fs["added"] = {m: v for m, v in fs["added"].items() if m not in taken}
            store.set_value("pc_follow", fs)
        _pcg["pc"], _pcg["pc_t"] = out, time.time()
        bt = prof.get("bedtime") or {}
        note(f"{prof.get('name', '')} ({'new' if str(prof.get('id') or '-1') == '-1' else 'edited'}) · "
             f"{len(prof.get('devices') or [])} device(s) · {len(prof.get('categories') or [])} filter(s) · "
             f"bedtime {bt.get('from')}-{bt.get('to') if bt.get('on') else 'off'}")
        return jsonify(out)

    @app.post("/api/parental/block")
    @logged("tplink", "Parental Controls: internet access")
    def parental_block():
        b = request.get_json() or {}
        with tplink_client().session() as t:
            t.parental_block(str(b.get("id")), bool(b.get("blocked")))
            out = t.parental()
        note(f"{b.get('name', '')}: {'blocked' if b.get('blocked') else 'allowed'}")
        return jsonify(out)

    @app.post("/api/parental/delete")
    @logged("tplink", "Parental Controls: profile deleted")
    def parental_delete():
        b = request.get_json() or {}
        with tplink_client().session() as t:
            t.parental_delete(str(b.get("id")))
            out = t.parental()
        note(b.get("name", ""))
        return jsonify(out)

    # ---- VPN Merge (multi-VPN clients) on the TP-Link Router ------------------------------------------
    @app.get("/api/vpn")
    def vpn_get():
        with tplink_client().session() as t:
            vm = t.vpn_merge()
        vw_take(vm)
        return jsonify(vm)

    @app.get("/api/vpn/speeds")
    def vpn_speeds():
        with tplink_client().session() as t:
            return jsonify(profiles=t.vpn_speeds(), t=time.time())

    def _vpn_done(t):
        vm = t.vpn_merge()
        vw_take(vm)                       # a device added or moved here is checked by the watchdog straight away
        return jsonify(ok=True, vpn=vm)

    @app.post("/api/vpn/enable")
    @logged("tplink", "VPN Merge: on / off")
    def vpn_enable():
        on = bool(request.get_json().get("on"))
        with tplink_client().session() as t:
            t.vpn_merge_enable(on)
            out = _vpn_done(t)
        note("on" if on else "off")
        return out

    @app.post("/api/vpn/profiles")
    @logged("tplink", "VPN Merge: add profile")
    def vpn_add_profile():
        b = request.get_json()
        with tplink_client().session() as t:
            if b.get("type") == "openvpn":
                import base64
                if not b.get("ovpn_b64"):
                    abort(400, "Choose the .ovpn file from your VPN provider.")
                data = base64.b64decode(b["ovpn_b64"])
                if len(data) > 256 * 1024:
                    abort(400, "That .ovpn file is too large (max 256 KB).")
                t.vpn_upload_ovpn(b.get("ovpn_name") or "client.ovpn", data)
            t.vpn_profile_save({k: v for k, v in b.items() if k not in ("ovpn_b64", "ovpn_name")})
            out = _vpn_done(t)
        note(f"{b.get('des')} ({b.get('type')}) {b.get('endpoint_address') or b.get('server') or ''}".strip())
        return out

    @app.post("/api/vpn/profiles/<key>")
    @logged("tplink", "VPN Merge: edit profile")
    def vpn_edit_profile(key):
        b = request.get_json()
        with tplink_client().session() as t:
            t.vpn_profile_save(b, key=key)
            out = _vpn_done(t)
        note(f"{b.get('des')} ({b.get('type')})")
        return out

    @app.post("/api/vpn/profiles/<key>/<op>")
    @logged("tplink", "VPN Merge: profile on / off / delete")
    def vpn_profile_op(key, op):
        b = request.get_json() or {}
        with tplink_client().session() as t:
            if op == "enable":
                t.vpn_profile_set_enabled(key, True)
            elif op == "disable":
                t.vpn_profile_set_enabled(key, False)
            elif op == "delete":
                t.vpn_profile_delete(key)
            else:
                abort(400, "op must be enable, disable or delete")
            out = _vpn_done(t)
        note(f"{op} {b.get('label', key)}")
        return out

    @app.post("/api/vpn/mode")
    @logged("tplink", "VPN Merge: device mode")
    def vpn_mode():
        b = request.get_json()
        with tplink_client().session() as t:
            t.vpn_set_mode(b.get("mode", "custom"), b.get("server_key", ""))
            out = _vpn_done(t)
        note(f"{b.get('mode')} {b.get('label', '')}".strip())
        return out

    @app.post("/api/vpn/assign")
    @logged("tplink", "VPN Merge: assign devices")
    def vpn_assign():
        b = request.get_json()
        devices = b.get("devices") or []
        if not devices:
            abort(400, "Pick at least one device.")
        with tplink_client().session() as t:
            t.vpn_assign(devices, b.get("server_key", ""), enabled=True)
            out = _vpn_done(t)
        fs = vf_settings()                                   # added back by you: may be followed again
        for d in devices:
            fs["dismissed"].pop(vpnfollow.norm_mac(d.get("raw_mac") or d.get("mac", "")), None)
        store.set_value("vpn_follow", fs)
        note(f"{', '.join(d.get('name', d.get('raw_mac', '')) for d in devices)} -> {b.get('label', '')}")
        return out

    @app.post("/api/vpn/assign/<path:raw_mac>/<op>")
    @logged("tplink", "VPN Merge: change device")
    def vpn_assign_op(raw_mac, op):
        b = request.get_json() or {}
        with tplink_client().session() as t:
            if op == "update":
                t.vpn_assignment_update(raw_mac, server_key=b.get("server_key") or None,
                                        enabled=b.get("enabled") if "enabled" in b else None)
            elif op == "delete":
                t.vpn_unassign(raw_mac)
                fs = vf_settings()                           # removed by you: never added back by its name
                fs["dismissed"][vpnfollow.norm_mac(raw_mac)] = time.time()
                fs["added"].pop(vpnfollow.norm_mac(raw_mac), None)
                store.set_value("vpn_follow", fs)
            else:
                abort(400, "op must be update or delete")
            out = _vpn_done(t)
        note(f"{op} {b.get('label', raw_mac)}")
        return out


    # ---- VPN Merge watchdog ---------------------------------------------------------------------------------
    @app.get("/api/vpn/watchdog")
    def vpn_watchdog_get():
        if not _vwi["info"]:
            with tplink_client().session() as t:
                vw_take(t.vpn_merge())
        return jsonify(vw_status())

    @app.post("/api/vpn/watchdog/tunnel/<key>")
    def vpn_watchdog_set(key):
        on = bool((request.get_json() or {}).get("enabled"))
        info = _vwi["info"] or {}
        p = next((x for x in info.get("profiles") or [] if x["key"] == key), None)
        if not p:
            return jsonify(error="No such tunnel - reload VPN Merge"), 404
        s = vw_settings()
        s["off"] = [k for k in s["off"] if k != key] + ([] if on else [key])
        store.set_value("vpn_watchdog", s)
        if on:
            _vw.reset(key)                                    # start clean: no old suspicion, cooldown or tries
        _vwi["enabled"] = _vw_watched(info, s["off"])
        _vw_event("info", key, p["name"], "Watchdog switched on by you - checks it while devices use it, and when one starts"
                  if on else "Watchdog switched off by you - this tunnel won't be checked or reconnected")
        return jsonify(vw_status())

    @app.post("/api/vpn/follow")
    def vpn_follow_set():
        on = bool((request.get_json() or {}).get("enabled"))
        fs = vf_settings(); fs["on"] = on; store.set_value("vpn_follow", fs)
        _vf["waiting"] = {}
        _vw_event("info", "", "All tunnels", "Follow Devices by Name switched on by you - a device back with a new private address is "
                  "added to its tunnel, its old offline address removed after 10 min" if on
                  else "Follow Devices by Name switched off by you - new addresses are no longer added")
        if on:
            _vf["t"] = 0.0                                    # look now rather than in up to 30 s
        return jsonify(vw_status())

    @app.post("/api/vpn/watchdog/reset/<key>")
    def vpn_watchdog_reset(key):
        for ev in _vw.reset(key):
            _vw_log(ev)
        return jsonify(vw_status())

    @app.post("/api/vpn/watchdog/keepalive/<key>")
    @logged("tplink", "VPN Merge watchdog: keepalive")
    def vpn_watchdog_keepalive(key):
        with tplink_client().session() as t:
            raw = next((p for p in t._vpn_profiles_raw() if p.get("key") == key), None)
            if not raw or raw.get("type") != "wireguard":
                abort(400, "Keepalive applies to WireGuard tunnels only")
            old = t._vpn_im(raw)
            t.vpn_profile_save(old | {"persistent_keepalive": "25"}, key=key)
            vw_take(t.vpn_merge())
        name = raw.get("des", key)
        _vw_event("ok", key, name, "Keepalive set to 25 s (was " + (f"{old.get('persistent_keepalive')} s" if old.get("persistent_keepalive") else "off") + ")")
        note(f"{name}: 25 s")
        return jsonify(vw_status())

    # ---- USB storage on the TP-Link Router ---------------------------------------------------------------
    @app.get("/api/storage")
    def storage_get():
        with tplink_client().session() as t:
            return jsonify(t.storage())

    def _storage_done(t):
        return jsonify(ok=True, storage=t.storage())

    SHARE_NAMES = {"samba": "Samba (SMB)", "ftp": "FTP", "ftpex": "FTP via Internet", "sftp": "SFTP", "sftpex": "SFTP via Internet"}

    @app.post("/api/storage/services")
    @logged("tplink", "Storage: sharing methods")
    def storage_services():
        b = request.get_json() or {}
        enabled = {k: bool(v) for k, v in (b.get("enabled") or {}).items() if k in SHARE_NAMES}
        server = b.get("server")
        if server is not None and not re.fullmatch(r"[A-Za-z0-9-]{1,15}", str(server)):
            abort(400, "Network name: letters, digits and - (max 15)")
        port = b.get("ftpex_port")
        if port is not None:
            try:
                port = int(port)
            except (TypeError, ValueError):
                abort(400, "Port must be a number")
            if not (port == 21 or 1024 <= port <= 65535):
                abort(400, "FTP via Internet port: 21 or 1024-65535")
        if not enabled and server is None and port is None:
            abort(400, "Nothing to change")
        with tplink_client().session() as t:
            t.storage_services(enabled, server=server, ftpex_port=port)
            out = _storage_done(t)
        note(", ".join([f"{SHARE_NAMES[k]} {'on' if v else 'off'}" for k, v in enabled.items()]
                       + ([f"network name {server}"] if server is not None else []) + ([f"internet FTP port {port}"] if port is not None else [])))
        return out

    @app.post("/api/storage/secure")
    @logged("tplink", "Storage: secure sharing")
    def storage_secure():
        on = bool((request.get_json() or {}).get("on"))
        with tplink_client().session() as t:
            t.storage_secure_sharing(on)
            out = _storage_done(t)
        note("on - share logins required" if on else "off - anyone on the home network can open the shares")
        return out

    @app.post("/api/storage/media")
    @logged("tplink", "Storage: media sharing (DLNA)")
    def storage_media():
        on = bool((request.get_json() or {}).get("on"))
        with tplink_client().session() as t:
            t.storage_media_sharing(on)
            out = _storage_done(t)
        note("on" if on else "off")
        return out

    @app.post("/api/storage/scan")
    @logged("tplink", "Storage: disk health scan")
    def storage_scan():
        b = request.get_json() or {}
        with tplink_client().session() as t:
            if b.get("frequency") is not None:
                t.storage_scan_frequency(str(b["frequency"]))
                note(f"automatic scan: {b['frequency']}")
            elif b.get("clear"):
                t.storage_clear_scans()
                note("scan history cleared")
            else:
                serial = str(b.get("serial") or "")
                if not serial:
                    abort(400, "Which disk?")
                t.storage_scan(serial)
                note(f"scan started: {b.get('label') or serial}")
            out = _storage_done(t)
        return out

    @app.get("/api/storage/scan/<int:ts>")
    def storage_scan_log(ts):
        with tplink_client().session() as t:
            return jsonify(entries=t.storage_scan_log(ts))

    @app.post("/api/storage/remove")
    @logged("tplink", "Storage: safely remove disk")
    def storage_remove():
        b = request.get_json() or {}
        serial = str(b.get("serial") or "")
        if not serial:
            abort(400, "Which disk?")
        with tplink_client().session() as t:
            t.storage_remove(serial)
            out = _storage_done(t)
        note(b.get("label") or serial)
        return out

    @app.post("/api/storage/format")
    @logged("tplink", "Storage: format partition")
    def storage_format():
        b = request.get_json() or {}
        serial, uuid, fstype, confirm = (str(b.get(k) or "") for k in ("serial", "uuid", "type", "confirm"))
        if not (serial and uuid and fstype and confirm):
            abort(400, "Pick the partition and file system, and type the partition name")
        with tplink_client().session() as t:
            name = t.storage_format(serial, uuid, fstype, confirm)
            out = _storage_done(t)
        note(f"{name} as {fstype} ({b.get('label') or serial}) - everything on it erased")
        return out

    @app.get("/api/storage/tree")
    def storage_tree():
        uuid_ = request.args.get("uuid", "")
        if not uuid_:
            abort(400, "Which partition?")
        with tplink_client().session() as t:
            return jsonify(t.storage_tree(uuid_, request.args.get("path", "")))

    @app.post("/api/storage/folders")
    @logged("tplink", "Storage: shared folders")
    def storage_folders():
        paths = (request.get_json() or {}).get("paths") or []
        if not isinstance(paths, list):
            abort(400, "paths must be a list")
        with tplink_client().session() as t:
            t.storage_set_folders(paths)
            out = _storage_done(t)
        note(", ".join(str(p) for p in paths))
        return out

    @app.post("/api/storage/logins")
    @logged("tplink", "Storage: share login")
    def storage_login():
        b = request.get_json() or {}
        old, new = str(b.get("old") or ""), str(b.get("username") or "").strip()
        with tplink_client().session() as t:
            t.storage_login_update(old, new, str(b.get("password") or ""))
            out = _storage_done(t)
        note((f"{old} renamed to {new}" if new != old else old) + (" · password changed" if b.get("password") else ""))
        return out

    @app.post("/api/storage/logins/reveal")
    @logged("tplink", "Storage: share password viewed")
    def storage_login_reveal():
        user = str((request.get_json() or {}).get("username") or "")
        with tplink_client().session() as t:
            pw = t.storage_login_password(user)
        note(user)                                   # who was looked at - never the password itself
        return jsonify(password=pw)

    @app.post("/api/storage/timemachine")
    @logged("tplink", "Storage: Time Machine")
    def storage_tm():
        b = request.get_json() or {}
        on = bool(b.get("on"))
        try:
            limit = float(b.get("limit_gb") or 0)
        except (TypeError, ValueError):
            abort(400, "Size limit must be a number of GB")
        with tplink_client().session() as t:
            t.storage_time_machine(on, str(b.get("uuid") or ""), limit)
            out = _storage_done(t)
        note(f"on - {b.get('label', '')}{f', up to {limit:g} GB' if limit else ', no size limit'}" if on else "off")
        return out

    # ---- logs -------------------------------------------------------------------------------------
    @app.get("/api/logs")
    def logs():
        source = request.args.get("source", "activity")
        if source == "activity":
            return jsonify(entries=activity.read(int(request.args.get("limit", 500))))
        if source == "tplink":
            with tplink_client().session() as t:
                return jsonify(entries=t.system_log())
        if source == "firmware":
            return jsonify(entries=firmware_mod.entries())
        abort(400, "source must be activity, tplink or firmware")

    @app.post("/api/logs/clear")
    def logs_clear():
        activity.clear()
        activity.info("app", "Activity log cleared")
        return jsonify(ok=True)

    # ---- Remote Access check ----------------------------------------------------------------------
    @app.get("/api/remote/check")
    def remote_get():
        fresh = request.args.get("fresh") == "1"
        asked = time.time()
        deadline = asked + 90
        while _remote["running"] and time.time() < deadline:   # a background check is mid-way: wait for it
            time.sleep(0.5)
        res = _remote["result"]
        recent = res and res["t"] >= asked - (0 if fresh else REMOTE_EVERY)
        if not recent:
            res = run_remote_check(auto_fix=False) or res
        if not res:
            abort(503, "Remote access check could not run - see Logs")
        return jsonify(res | {"auto_repair": bool(store.load().get("auto_repair"))})

    @app.post("/api/remote/fix/<fix>")
    @logged("app", "Remote access: fix")
    def remote_fix_ep(fix):
        msg = remote_fix(fix)
        note(msg)
        res = run_remote_check(auto_fix=False)
        return jsonify(ok=True, message=msg, check=res | {"auto_repair": bool(store.load().get("auto_repair"))})

    @app.get("/api/wg/watchdog")
    def wg_watchdog_get():
        if _wd["busy"]:                     # a restart holds the routers: answer at once with its progress
            return jsonify(wd_status())
        with tplink_client().session() as t:
            connected = t.vpn_connections("wireguard")
        return jsonify(wd_status(connected))

    @app.post("/api/wg/watchdog")
    def wg_watchdog_set():
        b = request.get_json() or {}
        s = wd_settings()
        if "hours" in b:
            if int(b["hours"]) not in (3, 6, 12, 24):
                abort(400, "Choose 3, 6, 12 or 24 hours")
            s["hours"] = int(b["hours"])
        if "jio_rule" in b:
            s["jio_rule"] = bool(b["jio_rule"])
        if "enabled" in b:
            on = bool(b["enabled"])
            if on and not s["enabled"]:
                s["since"] = time.time()                  # the first restart is one interval from now
            s["enabled"] = on
        store.set_value("wg_watchdog", s)
        activity.info("tplink", "WireGuard watchdog", f"{'on' if s['enabled'] else 'off'} · every {s['hours']} h")
        return jsonify(wd_status())

    @app.post("/api/wg/watchdog/restart")
    @logged("tplink", "WireGuard: restart now")
    def wg_watchdog_restart():
        b = request.get_json() or {}
        with tplink_client().session() as t:
            connected = t.vpn_connections("wireguard")
        if connected and not b.get("force"):
            return jsonify(error="connected", connected=connected), 409
        entry = wg_restart("manual")
        note(f"back in {entry['back']} s" if entry["ok"] else "interface not back after 20 s")
        return jsonify(wd_status([]) | {"entry": entry})

    @app.post("/api/remote/auto-repair")
    def remote_auto_repair():
        on = bool(request.get_json().get("on"))
        store.set_value("auto_repair", on)
        activity.info("app", "Remote access: auto-repair", "on" if on else "off")
        return jsonify(ok=True, auto_repair=on)

    # ---- one-click fixes -------------------------------------------------------------------
    @app.post("/api/fix/jio-wireguard-rule")
    @logged("jio", "Fix: allow WireGuard inbound")
    def fix_jio_rule():
        with tplink_client().session() as t:
            port = int((t.safe("admin/wireguard?form=config") or {}).get("listen_port") or 51820)
        with jio_client().session() as j:
            j.ensure_service("WireGuard", "UDP", port)
            j.add_inbound_ipv6_rule("WireGuard")
        note(f"UDP {port} inbound, any destination")
        return jsonify(ok=True)

    # ---- Speed Test ------------------------------------------------------------------------------------------
    @app.get("/api/speedtest")
    def speedtest_get():
        days = min(max(float(request.args.get("days", 62)), 0.5), 400)
        return jsonify(settings=speedtests.settings(), results=speedtests.results(days), **speedtests.status(),
                       t=time.time())

    @app.get("/api/speedtest/status")
    def speedtest_status():
        return jsonify(**speedtests.status())

    @app.get("/api/speedtest/servers")
    def speedtest_servers():
        return jsonify(servers=speedtests.servers())

    @app.post("/api/speedtest/run")
    def speedtest_run():
        if not speedtests.run_async([speedtests.next_provider()]):
            return jsonify(error="A test is already running."), 409
        return jsonify(ok=True, **speedtests.status())

    @app.post("/api/speedtest/clear")
    @logged("app", "Speed Test results cleared")
    def speedtest_clear():
        days = (request.get_json(silent=True) or {}).get("older_than_days")
        n = speedtests.clear(float(days) if days not in (None, "", 0) else None)
        note(f"{n} result{'s' if n != 1 else ''}" + (f" older than {days} days" if days else ""))
        return jsonify(cleared=n)

    @app.post("/api/speedtest/settings")
    @logged("app", "Speed Test settings")
    def speedtest_settings():
        cfg = speedtests.save_settings(request.get_json() or {})
        note("on" if cfg["enabled"] else "off")
        return jsonify(settings=cfg, **speedtests.status())

    # ---- Network Map distance: the per-band model that turns Wi-Fi signal into metres --------------------------
    @app.get("/api/netmap/distance")
    def netmap_distance():
        return jsonify(settings=_nm_distance(store))

    @app.post("/api/netmap/distance")
    @logged("app", "Network Map distance settings")
    def netmap_distance_save():
        data, cfg = request.get_json(silent=True) or {}, _nm_distance(store)
        if "on" in data:
            cfg["on"] = bool(data["on"])
        for b in ("g24", "g5"):
            if b not in data:
                continue
            v = data[b] if isinstance(data[b], dict) else {}
            try:
                ref, n = round(float(v.get("ref")), 1), round(float(v.get("n")), 2)
            except (TypeError, ValueError):
                return jsonify(error="Signal at 1 m and fall-off must be numbers."), 400
            if not (-80 <= ref <= -10 and 1.5 <= n <= 6):
                return jsonify(error="Signal at 1 m must be -80 to -10 dBm, fall-off 1.5 to 6."), 400
            cfg[b] = {"ref": ref, "n": n, "cal": str(v.get("cal") or "")[:40]}
        store.set_value("netmap_distance", cfg)
        note(("on" if cfg["on"] else "off") + f" · 2.4 GHz {cfg['g24']['ref']} dBm / {cfg['g24']['n']} · 5 GHz {cfg['g5']['ref']} dBm / {cfg['g5']['n']}")
        return jsonify(settings=cfg)

    activity.info("app", "RouterDash started", f"port {port}")
    trafhist.start()                         # its table exists before the first reading is saved
    start_live()
    speedtests.start(store, _home_mbps)
    return app


# ---- helpers ------------------------------------------------------------------------------
NM_DISTANCE = {"on": True, "g24": {"ref": -35.0, "n": 3.0, "cal": ""}, "g5": {"ref": -42.0, "n": 3.3, "cal": ""}}


def _nm_distance(store) -> dict:
    """Network Map distance model: typical values unless this home's own have been saved."""
    saved = store.load().get("netmap_distance") or {}
    cfg = {"on": bool(saved.get("on", True))}
    for b in ("g24", "g5"):
        v = saved.get(b) if isinstance(saved.get(b), dict) else {}
        cfg[b] = {**NM_DISTANCE[b], **{k: v[k] for k in ("ref", "n", "cal") if k in v}}
    return cfg


PAUSED_MSG = "RouterDash is stopped - press the power button (top right) to read the routers again"


def tplink_client() -> TpLink:
    if paused():
        raise RoutersPaused(PAUSED_MSG)
    r = store.router("tplink")
    return TpLink(r["host"], r["password"], r["username"])


def jio_client() -> Jio:
    if paused():
        raise RoutersPaused(PAUSED_MSG)
    r = store.router("jio")
    return Jio(r["host"], r["username"], r["password"])


def test_login(router: str) -> dict:
    try:
        client = tplink_client() if router == "tplink" else jio_client()
        with client.session():
            pass
        return {"ok": True, "message": "Login works"}
    except (TplinkError, JioError) as e:
        return {"ok": False, "message": str(e)}


# Jio Gateway details (9 more pages, ~5-10 s). Read in the background right after each summary, in the same
# kept session, so they are ready when the Jio Gateway tab opens; the tab waits for a read already under way.
_details: dict = {"t": 0.0, "data": None}
_details_lock = threading.Lock()
DETAILS_TTL = 300

# Jio Gateway CPU / memory (see /api/jio/load): last reading, a short history for the trend line, and errors.
JIO_LOAD_EVERY = 15
_jio_load: dict = {"t": 0.0, "data": None, "history": deque(maxlen=40), "running": False, "error": None, "t_err": 0.0}


# Jio Gateway live view (see /api/jio/live): WAN state, clients and port counters, every JIO_LIVE_EVERY seconds while
# the Jio page is open. 4 pages in parallel, ~3.5 s, read with a copy of the kept login outside the session lock.
JIO_LIVE_EVERY = 20
_jio_live: dict = {"t": 0.0, "data": None, "running": False, "error": None, "t_err": 0.0}
# The gateway's Client Access Control list (device names, blocked or not): read with the client list, at most every 5 min
JIO_ACCESS_EVERY = 300
_jio_access: dict = {"t": 0.0, "data": None}


def _jio_ssids() -> list:
    return [w["ssid"] for w in (((_cache["data"] or {}).get("jio") or {}).get("wifi") or [])]


def _name_jio_clients(rows: list) -> list:
    """Names kept by RouterDash (matched by MAC); the TP-Link Router is recognised by its MAC or IP (_is_tplink)."""
    names = store.load().get("jio_names", {})
    ids = _tp_ids()
    access = {c["mac"]: c for c in ((_jio_access["data"] or {}).get("clients") or [])}
    for c in rows:
        a = access.get(c["mac"]) or {}
        gw = a.get("name", "")
        tp = _is_tplink(c, ids)
        c["name"] = names.get(c["mac"]) or ("TP-Link Router" if tp else "") or gw
        c["auto_name"] = not names.get(c["mac"])           # not named in RouterDash (gateway / TP-Link name or none)
        c["gw_name"], c["in_access"], c["blocked"] = gw, bool(a), bool(a.get("blocked"))
        c["is_tplink"] = tp
    return rows


def _tp_wan_mac() -> str:
    m = (((_cache["data"] or {}).get("tplink") or {}).get("wan") or {}).get("mac", "")
    return m.upper().replace("-", ":")


def _tp_ids() -> tuple[set, set]:
    """The TP-Link Router as the Jio Gateway sees it: its MACs (WAN and LAN) and its WAN addresses (IPv4, IPv6).
    Saved once seen, so it is recognised straight after a restart, before the TP-Link has been read."""
    tp = (_cache["data"] or {}).get("tplink") or {}
    wan = tp.get("wan") or {}
    mac = lambda v: (v or "").upper().replace("-", ":")
    cur = {"macs": sorted({m for m in (mac(wan.get("mac")), mac(tp.get("lan_mac"))) if m}),
           "ips": sorted({i for i in ((wan.get("ipv4") or "").strip(), (wan.get("ipv6") or "").lower()) if i and i != "0.0.0.0"})}
    saved = store.load().get("tp_ids") or {}
    if cur["macs"] and cur != saved:
        try:
            store.set_value("tp_ids", cur)
        except Exception:  # noqa: BLE001 - only a hint for the next start
            pass
    use = cur if cur["macs"] else saved
    return set(use.get("macs") or []), set(use.get("ips") or [])


def _is_tplink(c: dict, ids: tuple[set, set] | None = None) -> bool:
    """A Jio Gateway client is the TP-Link Router itself when its MAC or any of its addresses match."""
    macs, ips = ids or _tp_ids()
    return (c.get("mac", "").upper() in macs
            or any((c.get(k) or "").lower() in ips for k in ("ipv4", "ipv6", "ip") if c.get(k)))


def _refresh_jio_live() -> None:
    try:
        pages = None
        for attempt in (1, 2):
            with jio_client().session() as j:
                if attempt == 2:
                    j.page("lanStatus.html")          # logs in again if the kept session was dropped (once)
                cgi, cookies, headers = j.session_copy()
            pages = jio_mod.fetch_pages(cgi, cookies, headers, jio_mod.Jio.LIVE_PAGES)
            if pages is not None:
                break
        if pages is None:
            raise JioError("the Jio Gateway session dropped during the live read")
        data = jio_mod.Jio.live_from_pages(pages, _jio_ssids())
        data["clients"] = _name_jio_clients(data["clients"])
        _track_jio(data["clients"], data["wan"])
        now = time.time()
        _jio_live.update(t=now, data=data, error=None)
        with _cache_lock:                              # keep the summary current too (other tabs, the next render)
            jio = (_cache["data"] or {}).get("jio")
            if jio and "error" not in jio:
                jio.update(wan=data["wan"], lan_clients=data["lan_clients"], stats=data["stats"])
    except Exception as e:   # never surfaces as a page error - the page just keeps the last reading
        _jio_live.update(error=str(e)[:200], t_err=time.time())
    finally:
        _jio_live["running"] = False


def _refresh_jio_load() -> None:
    """One reading. The kept login is borrowed only for a moment; the ~9 s request runs without the lock,
    so other Jio Gateway reads go on meanwhile. If the login has expired, check it once and retry."""
    try:
        for attempt in (1, 2):
            with jio_client().session() as j:
                if attempt == 2:
                    j.page("lanStatus.html")          # logs in again if the kept session was dropped
                cgi, cookies, headers = j.session_copy()
            try:
                data = jio_mod.read_utilization(cgi, cookies, headers)
                break
            except JioError:
                if attempt == 2:
                    raise
        now = time.time()
        _jio_load.update(t=now, data=data, error=None)
        _jio_load["history"].append({"t": now, "cpu": data["cpu"], "mem": data["mem_used"]})
        # history: a point a minute while the Overview / Jio page reads every 15 s, else one per 5-min background read
        metrics.add("jio", data.get("cpu"), data.get("mem_used"), every=60)
    except Exception as e:   # never surfaces as a page error - the card just keeps the last reading
        _jio_load.update(error=str(e)[:200], t_err=time.time())
    finally:
        _jio_load["running"] = False


# Config backups: the router's own encrypted backup file, kept next to the settings (newest BACKUP_KEEP).
BACKUP_KEEP = 10


def BACKUP_DIR():  # noqa: N802 - reads like a constant at the call sites
    return store.path.parent / "backups"


def list_backups() -> list:
    try:
        files = sorted(BACKUP_DIR().glob("tplink-*.bin"), reverse=True)
    except OSError:
        return []
    return [{"name": f.name, "size": f.stat().st_size, "t": f.stat().st_mtime} for f in files]


# Security overview: both routers read in parallel (TP-Link ~3 s; Jio details are reused when fresh), kept 2 minutes.
SECURITY_TTL = 120
_security: dict = {"t": 0.0, "data": None}
_security_lock = threading.Lock()


def read_security(fresh: bool = False) -> dict:
    with _security_lock:
        if not fresh and _security["data"] and time.time() - _security["t"] < SECURITY_TTL:
            return _security["data"]
        got: dict = {}

        def tp_part():
            try:
                with tplink_client().session() as t:
                    got["tp"] = t.security_info()
            except Exception as e:  # noqa: BLE001
                got["tp_error"] = str(e)[:200]

        def jio_part():
            try:
                got["jio_details"] = read_jio_details()["data"]
            except Exception as e:  # noqa: BLE001
                got["jio_error"] = str(e)[:200]
            try:
                with jio_client().session() as j:
                    got["jio_forwards"] = j.port_forwards()
            except Exception as e:  # noqa: BLE001
                got.setdefault("jio_error", str(e)[:200])

        threads = [threading.Thread(target=f) for f in (tp_part, jio_part)]
        for th in threads:
            th.start()
        for th in threads:
            th.join()
        jio_sum = (_cache["data"] or {}).get("jio") or {}
        jio_sum = jio_sum if "error" not in jio_sum else {}
        items = security_mod.findings(
            got.get("tp"), got.get("tp_error", ""), got.get("jio_details"), got.get("jio_forwards"),
            {"ipv6": jio_sum.get("ipv6_rules") or []} if jio_sum else None, jio_sum or None,
            store.load().get("password_set") or {}, password_days=password_days(),
            tp_wan_ipv4=(((_cache["data"] or {}).get("tplink") or {}).get("wan") or {}).get("ipv4")
            or re.sub(r"^https?://|:\d+$", "", (got.get("tp") or {}).get("remote_address", "")))
        data = {"t": time.time(), "findings": items, "tp": got.get("tp"), "tp_error": got.get("tp_error"),
                "jio_error": got.get("jio_error"), "jio_complete": bool(jio_sum) and not got.get("jio_error")}
        _security.update(t=data["t"], data=data)
        return data


def diag_target(v: str) -> str:
    """An IPv4 / IPv6 address or a host name - nothing else reaches the routers' diagnostics."""
    v = str(v or "").strip()
    try:
        return str(ipaddress.ip_address(v))
    except ValueError:
        pass
    if re.fullmatch(r"(?=.{1,253}$)([A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)*[A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?", v):
        return v.lower()
    abort(400, "Enter an IP address or a host name, such as 1.1.1.1 or google.com")


AG_PAUSES = (0, 1, 5, 10, 30, 60, 480, 1440)     # minutes protection can be turned off for; 0 = until turned on


def ag_servers() -> list:
    return list(store.load().get("adguard") or [])


def _ag_public(s: dict) -> dict:
    return {k: s.get(k, "") for k in ("id", "name", "url", "username")}


_ag_clients: dict = {}            # server id -> (details, client): one kept-open connection per AdGuard Home server
_ag_clients_lock = threading.Lock()


def _ag_client(s: dict) -> adguard_mod.AdGuard:
    key = (s["name"], s["url"], s.get("username", ""), store.get_secret(f"adguard:{s['id']}") or "")
    with _ag_clients_lock:
        hit = _ag_clients.get(s["id"])
        if hit and hit[0] == key:      # same server, same login: reuse its connection (no new HTTPS handshake)
            return hit[1]
        client = adguard_mod.AdGuard(*key)
        _ag_clients[s["id"]] = (key, client)
        return client


def _ag_from_body(b: dict) -> adguard_mod.AdGuard:
    """A client from the Settings form: the typed password, or the saved one when editing and left blank."""
    name, url = " ".join((b.get("name") or "").split())[:40], (b.get("url") or "").strip().rstrip("/")
    if not name:
        raise ValueError("Give the server a name, e.g. Cloud server")
    if not re.fullmatch(r"https?://[A-Za-z0-9.\-\[\]:]+(:\d+)?(/[\w.\-/]*)?", url):
        raise ValueError("Address: http:// or https:// followed by the AdGuard Home host (and port), e.g. https://dns.example.com")
    pw = b.get("password") or (store.get_secret(f"adguard:{b['id']}") if b.get("id") else "") or ""
    return adguard_mod.AdGuard(name, url, (b.get("username") or "").strip(), pw)


def _ag_pick(sel: str) -> list:
    servers = ag_servers()
    if not servers:
        raise ValueError("No AdGuard Home server yet - add one under Settings")
    return servers if sel in ("", "all") else [s for s in servers if s["id"] == sel] or servers


def _ag_each(servers: list, fn) -> list:
    """fn(client) on every chosen server at the same time; [(server, result or None, error or None)]."""
    out: list = [None] * len(servers)

    def one(i, s):
        try:
            out[i] = (s, fn(_ag_client(s)), None)
        except adguard_mod.AdGuardError as e:
            out[i] = (s, None, str(e))
        except Exception as e:  # noqa: BLE001
            out[i] = (s, None, f"{s['name']}: {type(e).__name__}: {str(e)[:120]}")

    threads = [threading.Thread(target=one, args=(i, s)) for i, s in enumerate(servers)]
    for th in threads:
        th.start()
    for th in threads:
        th.join()
    return out


def with_acks(data: dict) -> dict:
    """The security findings with the user's acknowledgements applied (a copy - the cached read stays as read).
    An acknowledgement is dropped once its finding is gone (fixed), but only after a complete read of that router,
    so a failed read never clears it."""
    acks = dict(store.load().get("security_ack") or {})
    items = []
    for f in data.get("findings") or []:
        key = f"{f.get('router')}|{f.get('title')}"
        items.append({**f, "key": key, "acked": acks.get(key) if f.get("level") != "ok" and key in acks else None})
    present = {x["key"] for x in items if x["acked"]}
    complete = {"tplink": not data.get("tp_error"), "jio": bool(data.get("jio_complete"))}
    keep = {k: v for k, v in acks.items() if k in present or not complete.get(k.split("|", 1)[0], False)}
    if keep != acks:
        store.set_value("security_ack", keep)
    return {**data, "findings": items}


def read_jio_details(fresh: bool = False) -> dict:
    with _details_lock:
        if not fresh and _details["data"] and time.time() - _details["t"] < DETAILS_TTL:
            return _details
        for _ in range(2):
            with jio_client().session() as j:
                data = j.details()
            if data["system"]["model"] and data["time"]["now"]:
                _details.update(t=time.time(), data=data)
                return _details
            jio_mod.forget_session()   # pages came back empty: the session was taken over mid-read - log in again, retry once
        if _details["data"]:
            return _details         # keep the last complete read rather than show blanks
        raise JioError("The Jio Gateway returned incomplete details - another admin session may be signed in. Try Reload.")


def _prefetch_details() -> None:
    try:
        read_jio_details(fresh=True)
    except Exception as e:  # noqa: BLE001 - the tab shows the error if it is opened
        activity.error("jio", "Read gateway details", str(e)[:200])
        firmware_mod.note("jio", f"Gateway details: {str(e)[:200]}")


def collect(only: str | None = None, prev: dict | None = None) -> dict:
    out: dict = {"time": time.time()}
    if only == "tplink" and prev:                       # the Jio Gateway's last reading stays as it is
        out["jio"] = prev.get("jio", {})
        out["timing"] = {"jio": (prev.get("timing") or {}).get("jio")}

    def read(name, fn):
        t0 = time.time()
        _progress[name] = {"state": "reading", "since": t0, "took": None}
        try:
            with fn().session() as c:
                out[name] = c.summary()
        except (TplinkError, JioError) as e:
            out[name] = {"error": str(e)}
        except Exception as e:  # noqa: BLE001
            out[name] = {"error": f"{type(e).__name__}: {str(e)[:200]}"}
        took = round(time.time() - t0, 1)
        out.setdefault("timing", {})[name] = took
        failed = "error" in out[name]
        _progress[name] = {"state": "error" if failed else "done", "since": t0, "took": took}
        if failed:
            activity.error(name, "Read router", out[name]["error"])
            firmware_mod.note(name, out[name]["error"])
        else:
            _last_timing[name] = took
            firmware_mod.observe(name, out[name].get("firmware") or "")

    # The two routers are independent, so read them at the same time.
    which = (("tplink", tplink_client),) if only == "tplink" and prev else (("tplink", tplink_client), ("jio", jio_client))
    threads = [threading.Thread(target=read, args=a) for a in which]
    for th in threads:
        th.start()
    threads[0].join()                                   # the TP-Link Router: usually the quicker one
    tp0 = out.get("tplink") or {"error": 1}
    if len(which) == 2 and threads[1].is_alive() and "error" not in tp0:
        _partial["data"] = {"time": time.time(), "tplink": tp0, "jio": {"error": JIO_PENDING, "pending": True},
                            "timing": {"tplink": (out.get("timing") or {}).get("tplink")}, "checks": [],
                            "suggested_endpoint": suggested_endpoint(tp0), "partial": True}
    for th in threads:
        th.join()
    _partial["data"] = None
    if len(which) == 2 and "error" not in out.get("jio", {"error": 1}):
        threading.Thread(target=_prefetch_details, name="routerdash-jio-details", daemon=True).start()
    tp, jio = out.get("tplink", {}), out.get("jio", {})
    if tp and "error" not in tp:
        try:
            tracker.observe("tplink", tp.get("clients") or [])
            tracker.change("tp_wan6", tp.get("wan", {}).get("ipv6"), "tplink", lambda a, b: f"TP-Link Router's IPv6 changed: {a} → {b}",
                           "Phones using the IPv6 literal (not the DDNS name) need their WireGuard config re-issued.")
        except Exception:  # noqa: BLE001
            pass
    if len(which) == 2 and jio and "error" not in jio:
        _track_jio(_name_jio_clients([{"mac": c["mac"], "ipv4": c["ipv4"]} for c in jio.get("lan_clients") or []]), jio.get("wan"))
    out["checks"] = health_checks(out.get("tplink", {}), out.get("jio", {}))
    out["suggested_endpoint"] = suggested_endpoint(out.get("tplink", {}))
    return out


# ---- Remote Access check: every link a phone needs to reach the NAS over WireGuard ----------------
_remote: dict = {"result": None, "t": 0.0, "running": False}
REMOTE_EVERY = 300          # background re-check every 5 min while the app is open
SAFE_AUTO_FIXES = ("wg-restart", "jio-wireguard-rule")   # never auto-turns on a server you switched off


def remote_check() -> dict:
    checks = []

    def add(cid, level, title, detail="", fix=None, fix_label=None):
        checks.append({"id": cid, "level": level, "title": title, "detail": detail, "fix": fix, "fix_label": fix_label})

    with tplink_client().session() as t:
        cfg = t.call("admin/wireguard?form=config")
        peers = t.wg_peers()
        sessions = t.vpn_connections("wireguard")
        v6 = (t.safe("admin/network?form=status_ipv6") or {})
        routes = t.routes()["system"]
    wan6 = (v6.get("wan_ipv6_ip6addr") or "").split("/")[0].lower()
    wan6 = "" if wan6 in ("", "::") else wan6
    port = str(cfg.get("listen_port") or "51820")
    on = bool(cfg.get("enable"))
    with jio_client().session() as j:
        wan_html = j.page("wanStatus.html")
        rules, services = j.rules()["ipv6"], j.services()
    jio_v6 = [a for a in jio_mod.label_values(wan_html).get("IPv6 IP Address", []) if not a.lower().startswith("fe80")]

    # 1. the internet side
    add("jio-ipv6", "ok" if jio_v6 else "bad", "Jio Gateway has IPv6" if jio_v6 else "Jio Gateway has no IPv6",
        jio_v6[0] if jio_v6 else "Remote access needs IPv6 (IPv4 is CGNAT). Check the fibre / Jio service.")
    add("tp-ipv6", "ok" if wan6 else "bad", "TP-Link Router has a public IPv6" if wan6 else "TP-Link Router has no public IPv6",
        wan6 or "Advanced > Network > IPv6 on the TP-Link Router must be on (Dynamic IP).")
    # 2. the gateway firewall
    svc = {s["name"] for s in services if s["protocol"].upper() == "UDP" and _port_in(port, s["ports"])}
    rule = [r for r in rules if r["service"] in svc and r["direction"] == "Inbound" and r["action"].startswith("Allow")
            and r["status"] == "Enabled" and (r["destination"] == "ANY" or r["destination"].lower() == wan6)]
    add("jio-rule", "ok" if rule else "bad", "Jio Gateway lets WireGuard in" if rule else "Jio Gateway blocks WireGuard",
        f"Inbound IPv6 UDP {port} → {rule[0]['destination']}" if rule else f"No enabled inbound IPv6 rule for UDP {port}.",
        None if rule else "jio-wireguard-rule", "Add the rule")
    # 3. the WireGuard server
    if not on:
        add("wg-on", "bad", "WireGuard server is off", "Nobody can connect until it is on.",
            "wg-start" if peers else None, "Turn it on" if peers else None)
    else:
        iface = any(r["interface"].startswith("wg") for r in routes)
        add("wg-on", "ok" if iface else "bad", "WireGuard server is running" if iface else "WireGuard server is on but not running",
            f"UDP {port}, {len(peers)} device(s)" if iface else "Enabled, but its interface is missing - a restart usually fixes this.",
            None if iface else "wg-restart", "Restart it")
    if not peers:
        add("wg-devices", "bad", "No WireGuard devices", "Create a device on this page and scan its QR code.")
    # 4. each device's config on the phone
    issued = store.load().get("issued_configs", {})
    literal_ep = f"[{wan6}]:{port}" if wan6 else ""
    host = wg_hostname()
    name_ep = f"{host}:{port}" if host else ""
    want_ep = name_ep or literal_ep
    if host:                      # the DDNS name must point at the router, AAAA only
        level, title, detail = name_check(host, wan6)
        add("ddns-name", level, title, detail)
    for p in peers:
        i = issued.get(p["key"])
        ep = (i or {}).get("endpoint", "").lower()
        if not i:
            add(f"dev-{p['key']}", "warn", f"{p['name']}: config never shown here",
                "RouterDash has not issued this device's QR. A config exported by the TP-Link app/web page points at "
                "all.ddnskey.com, which cannot work - scan the QR from here.", f"qr:{p['key']}", "Show QR")
        elif host and ep.startswith("[") and (not literal_ep or literal_ep.lower() in ep):
            add(f"dev-{p['key']}", "warn", f"{p['name']}: uses the IPv6 literal",
                f"Works today, but stops when Jio changes the prefix. Re-scan the QR to switch it to {host}.",
                f"qr:{p['key']}", "Show new QR")
        elif ep.startswith("[") and literal_ep and literal_ep.lower() not in ep:
            add(f"dev-{p['key']}", "bad", f"{p['name']}: router address changed",
                f"Its phone was given {i['endpoint']}, but the TP-Link Router is now {literal_ep}. Re-scan the QR.", f"qr:{p['key']}", "Show new QR")
        elif i.get("server_pub") and cfg.get("public_key") and i["server_pub"] != cfg.get("public_key"):
            add(f"dev-{p['key']}", "bad", f"{p['name']}: server key changed",
                "The WireGuard server has a new key since this QR was issued. Re-scan the QR.", f"qr:{p['key']}", "Show new QR")
        else:
            add(f"dev-{p['key']}", "ok", f"{p['name']}: config up to date",
                f"Issued {time.strftime('%d %b %H:%M', time.localtime(i['t']))} with endpoint {i.get('endpoint', '?')}")
    # 5. who is actually connected
    add("wg-sessions", "ok" if sessions else "info", f"{len(sessions)} device(s) connected now" if sessions else "No device connected right now",
        ", ".join(f"{s['user']} from {s['endpoint']}" for s in sessions) if sessions else
        "If a phone can't connect while every check above is OK: make sure it uses mobile data with IPv6 and the tunnel from the latest QR.")
    worst = "bad" if any(c["level"] == "bad" for c in checks) else "warn" if any(c["level"] == "warn" for c in checks) else "ok"
    return {"t": time.time(), "status": worst, "checks": checks,
            "problems": sum(c["level"] in ("bad", "warn") for c in checks), "endpoint": want_ep}


def remote_fix(fix: str) -> str:
    if fix == "wg-start":
        with tplink_client().session() as t:
            t.wg_set_server(enable=True)
        return "WireGuard server turned on"
    if fix == "wg-restart":
        with tplink_client().session() as t:
            t.wg_set_server(enable=False)
            try:
                time.sleep(3)
                t.wg_set_server(enable=True)
            except Exception:  # noqa: BLE001 - never leave the server off
                _wg_force_on()
        return "WireGuard server restarted"
    if fix == "jio-wireguard-rule":
        return fix_jio_wireguard_rule()
    raise ValueError("Unknown fix")


def fix_jio_wireguard_rule() -> str:
    """Let WireGuard in through the Jio Gateway, starting from what the routers say right now (not the last check):
    - a working rule is already there: change nothing;
    - an old WireGuard rule is there (disabled, blocking, or for an earlier IPv6 address): add a fresh rule first,
      then delete the old one, and say so - the gateway is never left without a rule in between;
    - none at all: add one."""
    with tplink_client().session() as t:
        port = int((t.safe("admin/wireguard?form=config") or {}).get("listen_port") or 51820)
        v6 = t.safe("admin/network?form=status_ipv6") or {}
    wan6 = (v6.get("wan_ipv6_ip6addr") or "").split("/")[0].lower()
    wan6 = "" if wan6 in ("", "::") else wan6
    sig = lambda r: (r["status"], r["direction"], r["service"], r["action"], r["source"], r["destination"])  # noqa: E731
    with jio_client().session() as j:
        services = j.services()
        svc = {s["name"] for s in services if s["protocol"].upper() == "UDP" and _port_in(str(port), s["ports"])}
        rules = j.rules()["ipv6"]
        mine = [r for r in rules if r["service"] in svc and r["direction"] == "Inbound"]
        good = [r for r in mine if r["action"].startswith("Allow") and r["status"] == "Enabled"
                and (r["destination"] == "ANY" or r["destination"].lower() == wan6)]
        if good:
            return f"Jio Gateway already lets UDP {port} in (rule for {good[0]['service']} → {good[0]['destination']}) - nothing changed"
        j.ensure_service("WireGuard", "UDP", port)
        j.add_inbound_ipv6_rule("WireGuard")
        if not mine:
            return f"Jio Gateway now allows UDP {port} in"
        # the new rule is in: now remove the old ones, re-reading after each delete (row ids move up)
        old = [sig(r) for r in mine]
        removed, left = [], []
        for s in old:
            now = next((r for r in j.rules()["ipv6"] if sig(r) == s), None)
            if not now:
                continue
            try:
                j.delete_rule("ipv6", now["id"])
                removed.append(f"{s[2]} → {s[5]} ({s[0].lower()}, {s[3]})")
            except Exception as e:  # noqa: BLE001
                left.append(f"{s[2]} → {s[5]}: {e}")
    msg = f"Found an existing WireGuard rule on the Jio Gateway that didn't work: added a new rule for UDP {port}"
    msg += f" and deleted the old one ({'; '.join(removed)})" if removed else ""
    if left:
        msg += f". Could not delete: {'; '.join(left)} - remove it under Gateway Firewall"
    activity.add("error" if left else "ok", "jio", "WireGuard rule replaced", msg)
    return msg


_remote_lock = threading.Lock()


def run_remote_check(auto_fix: bool = False) -> dict | None:
    if not _remote_lock.acquire(blocking=False):   # one check at a time; a second caller waits for it
        with _remote_lock:
            return _remote["result"]
    _remote["running"] = True
    try:
        res = remote_check()
        if auto_fix and store.load().get("auto_repair"):
            fixes = [c["fix"] for c in res["checks"] if c["fix"] in SAFE_AUTO_FIXES and c["level"] == "bad"]
            for f in fixes:
                try:
                    msg = remote_fix(f)
                    activity.ok("app", "Remote access: auto-repair", msg)
                except Exception as e:  # noqa: BLE001
                    activity.error("app", "Remote access: auto-repair", f"{f}: {e}")
            if fixes:
                res = remote_check()
        prev = (_remote["result"] or {}).get("status")
        _remote.update(result=res, t=time.time())
        if (prev and prev != res["status"]) or (not prev and res["status"] == "bad"):
            activity.add("ok" if res["status"] == "ok" else "error", "app", "Remote access check",
                         "all links OK" if res["status"] == "ok" else
                         "; ".join(c["title"] for c in res["checks"] if c["level"] in ("bad", "warn")))
        return res
    except Exception as e:  # noqa: BLE001
        activity.error("app", "Remote access check", str(e)[:200])
        return _remote["result"]
    finally:
        _remote["running"] = False
        _remote_lock.release()


def pc_on_tplink() -> dict:
    """This PC's address towards the TP-Link Router and, from the last client list, how it is connected
    (so the page can warn before switching off the network RouterDash itself uses)."""
    host = re.sub(r"^https?://", "", store.load()["tplink"]["host"]).split("/")[0].split(":")[0]
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
            s.connect((host, 80))          # UDP: no packet is sent, this only picks the local address
            ip = s.getsockname()[0]
    except OSError:
        return {}
    clients = (((_cache["data"] or {}).get("tplink") or {}).get("clients") or [])
    c = next((c for c in clients if c.get("ip") == ip), {})
    return {"ip": ip, "link": c.get("link", ""), "name": c.get("name", "")}


def wg_hostname() -> str:
    return (store.load().get("wg_hostname") or "").strip().lower()


def suggested_endpoint(tp: dict) -> str:
    """The DDNS name when one is set (survives a Jio prefix change), else the router's IPv6 literal."""
    v6 = (tp.get("wan") or {}).get("ipv6")
    port = (tp.get("wireguard") or {}).get("port") or "51820"
    host = wg_hostname()
    if host:
        return f"{host}:{port}"
    return f"[{v6}]:{port}" if v6 else ""


def _dns_query(server: str, host: str, qtype: int, timeout: float = 3.0) -> list:
    """Addresses of one record type from a plain DNS query (follows CNAMEs in the answer)."""
    qid = secrets.randbelow(65536)
    q = qid.to_bytes(2, "big") + b"\x01\x00\x00\x01\x00\x00\x00\x00\x00\x00"
    for label in host.split("."):
        q += bytes([len(label)]) + label.encode("ascii")
    q += b"\x00" + qtype.to_bytes(2, "big") + b"\x00\x01"
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
        s.settimeout(timeout)
        s.sendto(q, (server, 53))
        resp = s.recv(4096)
    if resp[:2] != q[:2]:
        raise OSError("DNS reply did not match the query")

    def skip_name(i):
        while True:
            n = resp[i]
            if n == 0:
                return i + 1
            if n & 0xC0 == 0xC0:
                return i + 2
            i += n + 1

    qd, an = int.from_bytes(resp[4:6], "big"), int.from_bytes(resp[6:8], "big")
    i = 12
    for _ in range(qd):
        i = skip_name(i) + 4
    out = []
    for _ in range(an):
        i = skip_name(i)
        rtype, rdlen = int.from_bytes(resp[i:i + 2], "big"), int.from_bytes(resp[i + 8:i + 10], "big")
        rdata = resp[i + 10:i + 10 + rdlen]
        i += 10 + rdlen
        if rtype == qtype == 1 and rdlen == 4:
            out.append(socket.inet_ntop(socket.AF_INET, rdata))
        elif rtype == qtype == 28 and rdlen == 16:
            out.append(socket.inet_ntop(socket.AF_INET6, rdata).lower())
    return sorted(set(out))


def resolve_name(host: str) -> dict:
    """A and AAAA records of `host`, asked from the TP-Link Router's DNS (what the home devices use).
    A direct query, because Windows hides AAAA answers when the PC itself has no IPv6."""
    server = re.sub(r"^https?://", "", store.load()["tplink"]["host"]).split("/")[0].split(":")[0]
    out = {"aaaa": [], "a": [], "error": ""}
    for qtype, key in ((28, "aaaa"), (1, "a")):
        try:
            out[key] = _dns_query(server, host, qtype)
        except (OSError, IndexError, UnicodeError) as e:
            out["error"] = f"DNS query to {server} failed: {e}"
    return out


def name_check(host: str, wan6: str) -> tuple:
    """(level, title, detail) for the WireGuard endpoint name."""
    r = resolve_name(host)
    if not r["aaaa"] and not r["a"]:
        if r["error"]:
            return "warn", "DDNS name could not be checked", r["error"]
        return "bad", "DDNS name does not resolve", f"{host} has no address. Check the Home DDNS service and the Cloudflare record."
    if wan6 and wan6 not in r["aaaa"]:
        return ("bad", "DDNS name is out of date",
                f"{host} → {', '.join(r['aaaa']) or 'no AAAA'}, but the router is {wan6}. The router's No-IP client "
                "updates it hourly; Login and Save on its DDNS page forces an update.")
    if r["a"]:
        return ("warn", "DDNS name also has an IPv4 address",
                f"{host} → A {', '.join(r['a'])}. The WireGuard Android app prefers IPv4, which is CGNAT here - keep the name AAAA-only.")
    return "ok", "DDNS name points at the router", f"{host} → {wan6 or ', '.join(r['aaaa'])} (AAAA only)"


# At a Glance groups each check under a topic, with a topic icon (first matching title prefix wins).
CHECK_TOPICS = [
    ("TP-Link Router not readable", "routers", "router"), ("Jio Gateway not readable", "routers", "fiber"),
    ("IPv4 is behind", "internet", "globe"), ("Jio Gateway IPv6", "internet", "fiber"),
    ("TP-Link Router has", "internet", "router"), ("Home devices", "internet", "home"), ("LAN devices", "internet", "home"),
    ("WireGuard server", "remote", "key"), ("Router IPv6 changed", "remote", "qr"), ("DDNS name", "remote", "globe"),
    ("Jio Gateway lets", "remote", "shield"), ("Jio Gateway blocks", "remote", "shield"),
    ("Secure DNS", "privacy", "lock"), ("VPN client", "privacy", "route"), ("Traffic statistics", "privacy", "chart"),
    ("FTP", "storage", "disk"), ("Share ", "storage", "disk"),
]


def health_checks(tp: dict, jio: dict) -> list:
    checks = []

    def add(level, title, detail="", fix=None):
        area, icon = next(((a, i) for p, a, i in CHECK_TOPICS if title.startswith(p)), ("routers", "info"))
        checks.append({"level": level, "title": title, "detail": detail, "fix": fix, "area": area, "icon": icon})

    tp_ok, jio_ok = "error" not in tp and tp, "error" not in jio and jio
    if not tp_ok:
        add("bad", "TP-Link Router not readable", tp.get("error", ""))
    if not jio_ok:
        add("bad", "Jio Gateway not readable", jio.get("error", ""))

    if jio_ok:
        w = jio["wan"]
        if w["cgnat"]:
            add("info", "IPv4 is behind CGNAT", f"Jio gives a shared private IPv4 ({w['ipv4']}); nothing can reach you over IPv4. Remote access uses IPv6.")
        if w["ipv6"] and w["ipv6_state"].upper() == "CONNECTED":
            add("ok", "Jio Gateway IPv6 connected", w["ipv6"][0])
        else:
            add("bad", "Jio Gateway IPv6 not connected", w["ipv6_state"])

    if tp_ok:
        w = tp["wan"]
        if w["ipv6"]:
            add("ok", "TP-Link Router has a public IPv6", w["ipv6"])
        else:
            add("bad", "TP-Link Router has no public IPv6", "Advanced > Network > IPv6 must be on (Dynamic IP).")
        if w["prefix_delegation"] == "non_temp" and not tp["lan_ipv6"]["prefix"]:
            add("ok", "Home devices stay IPv4-only", "Prefix delegation is off, so nothing on the LAN gets public IPv6.")
        elif w["ipv6_enabled"]:
            add("warn", "LAN devices may get IPv6", f"Prefix delegation: {w['prefix_delegation'] or 'unknown'}")

        wg = tp["wireguard"]
        if wg["enabled"]:
            n = len(wg.get("connected") or [])
            add("ok", "WireGuard server running",
                f"UDP {wg['port']}, {len(wg['peers'])} device(s), {n} connected now, access: {wg['access']}")
        else:
            add("bad", "WireGuard server is off")

        issued = store.load().get("issued_endpoint", "")
        host = wg_hostname()
        if host:                  # phones use the DDNS name: it must follow the router's IPv6
            level, title, detail = name_check(host, w["ipv6"])
            add(level, title, detail)
        if issued.startswith("[") and w["ipv6"] and w["ipv6"] not in issued.lower():
            add("warn", "Router IPv6 changed since configs were issued",
                f"Phones use {issued}; router is now [{w['ipv6']}]. Re-issue configs on the WireGuard tab.")

        sd = tp.get("secure_dns") or {}
        if sd.get("mode") in ("dot", "doh"):
            add("ok", f"Secure DNS ({sd['mode'].upper()}{', strict' if sd.get('strict') else ''})",
                ", ".join(sd.get("servers") or []))
        else:
            add("info", "Secure DNS is off", "DNS queries leave the router unencrypted.")

        st = tp["storage"]
        ftpex = next((x for x in st["services"] if x["protocol"] == "ftpex"), None)
        if ftpex and ftpex["enabled"]:
            add("warn", "FTP via Internet is on", "Plain FTP reachable from outside. Turn it off in USB > Sharing.")
        guest_wifi = any(w.get("enabled") and "guest" in str(w.get("band", "")).lower() for w in tp.get("wifi") or [])
        if st["folders"] and st.get("guest_access") and guest_wifi:
            add("warn", "Guest Wi-Fi can reach the USB share", "Guests may access your home network. Turn it off on the Security page.")
        for f in st["folders"]:
            if f["authentication"] == "off" and st["auth"] != "on":
                add("warn", f"Share {f['volume']} has no password")

        vc = tp["vpn_client"]
        if vc["enabled"]:
            add("info", "VPN client is on", f"Selected devices go out through WireGuard to {vc['endpoint']}.")
        tr = tp.get("traffic")
        if tr is not None and not tr.get("enabled"):  # None = read failed, not "off"
            add("info", "Traffic statistics are off", "Turn on Advanced > Traffic Statistics on the TP-Link Router to see usage.")

    if tp_ok and jio_ok:
        port = str(tp["wireguard"]["port"] or "51820")
        svc_names = {s["name"] for s in jio["services"]
                     if s["protocol"].upper() == "UDP" and _port_in(port, s["ports"])}
        ok_rule = [r for r in jio["ipv6_rules"]
                   if r["service"] in svc_names and r["direction"] == "Inbound" and r["action"].startswith("Allow")
                   and r["status"] == "Enabled"
                   and (r["destination"] == "ANY" or r["destination"].lower() == tp["wan"]["ipv6"])]
        if ok_rule:
            add("ok", "Jio Gateway lets WireGuard in", f"IPv6 inbound rule for UDP {port} ({ok_rule[0]['service']} -> {ok_rule[0]['destination']})")
        else:
            add("bad", "Jio Gateway blocks WireGuard", f"No enabled inbound IPv6 rule for UDP {port}.", fix="jio-wireguard-rule")
    return checks


def _fw(j: Jio) -> dict:
    """Current rules + services, read in the same Jio session as a change (saves a ~10 s login)."""
    return {"rules": j.rules(), "services": j.services()}


def _addr(t: tuple) -> str:
    kind, start, end = t
    return {"0": "any", "1": start, "2": f"{start}-{end}"}.get(kind, "?")


def _port_in(port: str, ports: str) -> bool:
    for part in ports.replace(" ", "").split(","):
        if "-" in part:
            a, b = part.split("-", 1)
            if a.isdigit() and b.isdigit() and int(a) <= int(port) <= int(b):
                return True
        elif part == port:
            return True
    return False


def _lan_subnet(lan_ip: str) -> str:
    parts = (lan_ip or "192.168.0.1").split(".")
    return ".".join(parts[:3] + ["0"]) + "/24"


def _conf_payload(conf: str, endpoint: str, name: str, key: str = "") -> dict:
    if endpoint:
        conf = rewrite_endpoint(conf, endpoint)
        store.set_value("issued_endpoint", endpoint)
    if key:
        # remember what each device was given, so the Remote Access check can tell when a phone's
        # config is missing or out of date (router IPv6 changed, server key changed, wrong endpoint)
        server_pub = (re.search(r"(?m)^PublicKey\s*=\s*(\S+)", conf) or [None, ""])[1]
        issued = store.load().get("issued_configs", {})
        issued[key] = {"name": name, "endpoint": endpoint, "server_pub": server_pub, "t": time.time()}
        store.set_value("issued_configs", issued)
    img = qrcode.make(conf, image_factory=qrcode.image.svg.SvgPathImage, box_size=10, border=2)
    buf = io.BytesIO()
    img.save(buf)
    svg = re.sub(r"^<\?xml[^>]*\?>\s*", "", buf.getvalue().decode())
    return {"conf": conf, "qr_svg": svg, "filename": f"{name}.conf", "endpoint": endpoint}


def _router(body: dict) -> str:
    router = (body or {}).get("router")
    if router not in ROUTERS:
        abort(400, "router must be tplink or jio")
    return router


def _invalidate() -> None:
    with _cache_lock:
        _cache.update(t=0.0, data=None)
