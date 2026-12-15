"""Internet speed tests against speedtest.net (its current nearby-server list, the lowest-ping server) or Cloudflare
(speed.cloudflare.com, its nearest data centre), or the two in turn (Settings > Speed Test > Test With).

Tests run on a schedule from the machine RouterDash runs on (Settings > Speed Test) and on request. Each test runs
in its own Python process, like the browser test: 4 connections each way, the first 2 s of ramp-up left out. Each result is a
row in the speedtests table: Mbps down / up, idle ping, jitter, ping under load, the server and how much data it used.
Nothing personal is sent: the User-Agent is a plain "RouterDash-speedtest" and no IP address is stored.
"""
from __future__ import annotations

import datetime as dt
import socket
import statistics
import threading
import time
from urllib.parse import urlparse

import requests

from . import db as dbmod

UA = "RouterDash-speedtest"
LENGTHS = {"quick": 6, "standard": 10, "thorough": 15}       # seconds each way
EVERY = (30, 60, 120, 180, 360, 720, 1440)                    # minutes between tests
BUSY_RETRY = 600                                              # home busy: try again in 10 minutes (once)

DEFAULTS = {
    "enabled": True, "every_min": 60, "minute": 0, "from": "00:00", "to": "23:59", "days": [0, 1, 2, 3, 4, 5, 6],
    "ookla_server": "auto", "length": "standard", "skip_busy": True, "busy_mbps": 20,
    "plan_down": 100, "plan_up": 100, "keep_days": 90, "source": "ookla",
}
SOURCES = ("ookla", "cloudflare", "alternate")                # alternate: speedtest.net and Cloudflare in turn
NAMES = {"ookla": "speedtest.net", "cloudflare": "Cloudflare"}

SCHEMA = (
    """CREATE TABLE IF NOT EXISTS speedtests (id INTEGER PRIMARY KEY AUTOINCREMENT, t REAL, provider TEXT,
       status TEXT, error TEXT, down REAL, up REAL, ping REAL, jitter REAL, loaded REAL, server TEXT, server_id TEXT,
       km REAL, isp TEXT, via TEXT, bytes INTEGER, secs REAL, trigger TEXT)""",
    "CREATE INDEX IF NOT EXISTS speedtests_t ON speedtests (t)",
)

_state: dict = {"store": None, "busy": None, "started": False, "running": None, "next_t": None, "cfg_key": None,
                "retried": False, "servers": None, "servers_t": 0.0}
_run_lock = threading.Lock()


# ---- settings -------------------------------------------------------------------------------------------------
def settings() -> dict:
    saved = (_state["store"].load().get("speedtest") or {}) if _state["store"] else {}
    cfg = {**DEFAULTS, **{k: v for k, v in saved.items() if k in DEFAULTS}}
    return cfg


def _hhmm(s: str, fallback: int) -> int:
    try:
        h, m = (int(x) for x in str(s).split(":", 1))
        if 0 <= h < 24 and 0 <= m < 60:
            return h * 60 + m
    except ValueError:
        pass
    return fallback


def save_settings(data: dict) -> dict:
    cfg = settings()
    if "enabled" in data:
        cfg["enabled"] = bool(data["enabled"])
    if "every_min" in data:
        v = int(data["every_min"])
        if v not in EVERY:
            raise ValueError("Pick one of the listed intervals.")
        cfg["every_min"] = v
    if "minute" in data:
        v = int(data["minute"])
        if v not in (0, 15, 30, 45):
            raise ValueError("Tests start at :00, :15, :30 or :45.")
        cfg["minute"] = v
    for k in ("from", "to"):
        if k in data:
            m = _hhmm(data[k], -1)
            if m < 0:
                raise ValueError("Times are HH:MM.")
            cfg[k] = f"{m // 60:02d}:{m % 60:02d}"
    if "days" in data:
        days = sorted({int(d) for d in data["days"] if 0 <= int(d) <= 6})
        if not days:
            raise ValueError("Pick at least one day.")
        cfg["days"] = days
    if "ookla_server" in data:
        v = str(data["ookla_server"] or "auto").strip()
        if v != "auto" and not v.isdigit():
            raise ValueError("Unknown speedtest.net server.")
        cfg["ookla_server"] = v
    if "source" in data:
        if data["source"] not in SOURCES:
            raise ValueError("Test with speedtest.net, Cloudflare or both in turn.")
        cfg["source"] = data["source"]
    if "length" in data:
        if data["length"] not in LENGTHS:
            raise ValueError("Unknown test length.")
        cfg["length"] = data["length"]
    if "skip_busy" in data:
        cfg["skip_busy"] = bool(data["skip_busy"])
    if "busy_mbps" in data:
        v = float(data["busy_mbps"])
        if not 1 <= v <= 10000:
            raise ValueError("Busy threshold is 1 to 10000 Mbps.")
        cfg["busy_mbps"] = round(v, 1)
    for k in ("plan_down", "plan_up"):
        if k in data:
            v = float(data[k])
            if not 1 <= v <= 100000:
                raise ValueError("Plan speed is 1 to 100000 Mbps.")
            cfg[k] = round(v, 1)
    if "keep_days" in data:
        v = int(data["keep_days"])
        if v not in (30, 90, 365, 0):
            raise ValueError("Keep results for 30 days, 90 days, 1 year or forever.")
        cfg["keep_days"] = v
    _state["store"].set_value("speedtest", cfg)
    _state["next_t"] = None                     # the schedule is worked out again from the new settings
    return cfg


# ---- schedule -------------------------------------------------------------------------------------------------
def _slots_of_day(cfg: dict) -> list:
    """Minutes after midnight at which a test may start, inside the active hours."""
    every, minute = cfg["every_min"], cfg["minute"]
    lo, hi = _hhmm(cfg["from"], 0), _hhmm(cfg["to"], 1439)
    if every < 60:
        cands = [h * 60 + m for h in range(24) for m in range(minute % every, 60, every)]
    else:
        step = every // 60
        start_h = lo // 60
        cands = [h * 60 + minute for h in range(24) if (h - start_h) % step == 0]
    inside = (lambda m: lo <= m <= hi) if lo <= hi else (lambda m: m >= lo or m <= hi)
    return sorted(m for m in cands if inside(m))


def next_due(cfg: dict, after: float) -> float | None:
    slots = _slots_of_day(cfg)
    if not slots:
        return None
    base = dt.datetime.fromtimestamp(after).replace(hour=0, minute=0, second=0, microsecond=0)
    for d in range(0, 9):
        day = base + dt.timedelta(days=d)
        if day.weekday() not in cfg["days"]:
            continue
        for m in slots:
            t = (day + dt.timedelta(minutes=m)).timestamp()
            if t >= after:
                return t
    return None


def _loop() -> None:
    time.sleep(30)                                  # let start-up and the first router reads settle
    while True:
        try:
            cfg = settings()
            key = repr(sorted(cfg.items()))
            if not cfg["enabled"]:
                _state["next_t"] = None
            else:
                if _state["next_t"] is None or key != _state["cfg_key"]:
                    _state["next_t"], _state["retried"] = next_due(cfg, time.time() + 1), False
                _state["cfg_key"] = key
                if _state["next_t"] and time.time() >= _state["next_t"] and not _run_lock.locked():
                    _scheduled(cfg)
        except Exception:  # noqa: BLE001 - the scheduler never dies
            pass
        time.sleep(10)


def next_provider(cfg: dict | None = None) -> str:
    """The service the next test uses: the chosen one, or with "alternate" the one not used by the last test."""
    cfg = cfg or settings()
    if cfg["source"] != "alternate":
        return cfg["source"]
    last = dbmod.get().one("SELECT provider FROM speedtests WHERE status != 'skipped' AND provider IN ('ookla', 'cloudflare') "
                           "ORDER BY t DESC LIMIT 1") or {}
    return "ookla" if last.get("provider") == "cloudflare" else "cloudflare" if last.get("provider") == "ookla" else "ookla"


def _scheduled(cfg: dict) -> None:
    provider = next_provider(cfg)
    busy = _state["busy"]() if (cfg["skip_busy"] and _state["busy"]) else None
    if busy is not None and busy > cfg["busy_mbps"]:
        if not _state["retried"]:
            _state["retried"], _state["next_t"] = True, time.time() + BUSY_RETRY
            return
        _record({"provider": provider, "status": "skipped", "trigger": "schedule",
                 "error": f"The home was using {busy:.0f} Mbps (over {cfg['busy_mbps']:g})"})
    else:
        run_test(provider, trigger="schedule", cfg=cfg)
    _state["retried"] = False
    _state["next_t"] = next_due(cfg, time.time() + 60)


# ---- running a test -------------------------------------------------------------------------------------------
def _phase(phase: str, **kw) -> None:
    if _state["running"] is not None:
        _state["running"].update(phase=phase, **kw)


def run_test(provider: str, trigger: str = "manual", cfg: dict | None = None) -> dict | None:
    """Runs one test (blocking) and stores it. Returns the stored row, or None when a test is already running."""
    if not _run_lock.acquire(blocking=False):
        return None
    cfg = cfg or settings()
    try:
        _state["running"] = {"provider": provider, "phase": "starting", "t0": time.time(), "mbps": None}
        try:
            r = _child(provider, cfg)
            row = {"provider": provider, "status": "ok", "trigger": trigger, **r}
        except Exception as e:  # noqa: BLE001 - a failed test is a result too
            row = {"provider": provider, "status": "failed", "trigger": trigger,
                   "error": plain_error(f"{type(e).__name__}: {e}", provider), "secs": round(time.time() - _state["running"]["t0"], 1)}
        return _record(row)
    finally:
        _state["running"] = None
        _run_lock.release()


def run_async(providers: list, trigger: str = "manual") -> bool:
    if _run_lock.locked():
        return False

    def go():
        for p in providers:
            run_test(p, trigger)
    _state["running"] = {"provider": providers[0], "phase": "starting", "t0": time.time(), "mbps": None}
    threading.Thread(target=go, name="routerdash-speedtest", daemon=True).start()
    return True


def _record(row: dict) -> dict:
    row = {"t": time.time(), **row}
    cols = ("t", "provider", "status", "error", "down", "up", "ping", "jitter", "loaded", "server", "server_id", "km",
            "isp", "via", "bytes", "secs", "trigger")
    d = dbmod.get()
    d.run(f"INSERT INTO speedtests ({', '.join(cols)}) VALUES ({', '.join('?' * len(cols))})",
          [row.get(c) for c in cols])
    keep = settings()["keep_days"]
    if keep:
        d.run("DELETE FROM speedtests WHERE t < ?", (time.time() - keep * 86400,))
    return row


def _ping_tcp(host: str, port: int, n: int = 5) -> list:
    out = []
    for _ in range(n):
        a = time.perf_counter()
        try:
            with socket.create_connection((host, port), timeout=2):
                out.append((time.perf_counter() - a) * 1000)
        except OSError:
            pass
    return out


def _resolve(host: str, port: int) -> str:
    """The server's address, looked up once, so no ping ever times a name lookup (in a container each lookup can
    take longer than the ping itself). Falls back to the name if the lookup fails."""
    try:
        return socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)[0][4][0]
    except OSError:
        return host


def _jitter(p: list) -> float | None:
    return round(statistics.mean(abs(p[i] - p[i - 1]) for i in range(1, len(p))), 1) if len(p) > 1 else None


def servers(force: bool = False) -> list:
    """Nearby speedtest.net servers from its current list (kept for a day)."""
    if not force and _state["servers"] and time.time() - _state["servers_t"] < 86400:
        return _state["servers"]
    out = _server_list()
    _state["servers"], _state["servers_t"] = out, time.time()
    return out


def _server_list() -> list:
    api = requests.get("https://www.speedtest.net/api/js/servers",
                       params={"engine": "js", "limit": 10, "https_functional": "true"},
                       headers={"User-Agent": UA}, timeout=15).json()
    return [{"id": str(x["id"]), "host": x["host"], "sponsor": x.get("sponsor") or "", "name": x.get("name") or "",
             "country": x.get("country") or "", "km": round(float(x.get("distance") or 0), 1)} for x in api]


def _child(provider: str, cfg: dict) -> dict:
    """Runs the measurement in its own Python process, so RouterDash's other threads can't slow it down; its
    progress lines update the page while it runs."""
    import json
    import subprocess
    import sys
    args = [sys.executable, "-m", "routerdash.speedtests", "measure",
            json.dumps({"provider": provider, "length": LENGTHS[cfg["length"]], "server": cfg["ookla_server"]})]
    flags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
    from pathlib import Path
    proc = subprocess.Popen(args, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, encoding="utf-8",
                            creationflags=flags, cwd=str(Path(__file__).resolve().parent.parent))
    timer = threading.Timer(180, proc.kill)            # a stuck test never blocks the next one
    timer.start()
    result, err = None, None
    try:
        for line in proc.stdout:
            try:
                msg = json.loads(line)
            except ValueError:
                continue
            if "result" in msg:
                result = msg["result"]
            elif "error" in msg:
                err = msg["error"]
            elif "phase" in msg:
                _phase(msg.get("phase", ""), mbps=msg.get("mbps"))
        proc.wait()
    finally:
        timer.cancel()
    if result:
        return result
    raise RuntimeError(err or (proc.stderr.read().strip().splitlines() or ["The test stopped"])[-1][:200])


# ---- the measurement (runs in the child process) ----------------------------------------------------------------
STREAMS = 4                    # parallel connections each way, like the speedtest.net "Multi" test
WARMUP = 1.5                   # seconds of ramp-up left out of the result
SLICE = 5                      # marks are 0.1 s apart: half-second slices


class _Body:
    """An upload body that counts bytes as they are handed to the socket."""

    def __init__(self, blob: bytes, add) -> None:
        self.blob, self.pos, self.add = blob, 0, add

    def __len__(self) -> int:
        return len(self.blob)

    def read(self, n: int = -1) -> bytes:
        if self.pos >= len(self.blob):
            return b""
        n = len(self.blob) - self.pos if n is None or n < 0 else min(n, 65536)
        chunk = self.blob[self.pos:self.pos + n]
        self.pos += len(chunk)
        self.add(len(chunk))
        return chunk


def _flow(worker, seconds: float, emit, phase: str) -> tuple:
    """Runs worker(stop, add) on STREAMS connections for `seconds`. Returns (Mbps over the steady part, bytes)."""
    total, lock, marks, stop, errs = [0], threading.Lock(), [], threading.Event(), []

    def add(n):
        with lock:
            total[0] += n

    def run():
        try:
            worker(stop, add)
        except Exception as e:  # noqa: BLE001 - a stream that fails stops; the test fails only if none moved data
            errs.append(e)
    ths = [threading.Thread(target=run, daemon=True) for _ in range(STREAMS)]
    t0 = time.perf_counter()
    for t in ths:
        t.start()
    last_emit = 0.0
    while (now := time.perf_counter() - t0) < seconds:
        time.sleep(0.1)
        with lock:
            marks.append((time.perf_counter() - t0, total[0]))
        if now - last_emit >= 0.5 and len(marks) > 10:
            (ta, ba), (tb, bb) = marks[-11], marks[-1]
            emit({"phase": phase, "mbps": round((bb - ba) * 8 / (tb - ta) / 1e6, 1)})
            last_emit = now
    stop.set()
    for t in ths:
        t.join(3)
    if not total[0]:
        raise errs[0] if errs else RuntimeError(f"No data moved during the {phase}")
    # The result, the way speedtest.net works it out: the ramp-up is left out, the rest is cut into half-second
    # slices, the slowest 30% and the fastest 10% of slices are dropped (start-up stragglers, Wi-Fi hiccups, bursts)
    # and the remaining slices are averaged.
    warm = min(WARMUP, seconds / 3)
    steady = [m for m in marks if m[0] >= warm]
    if len(steady) < 2:
        return total[0] * 8 / seconds / 1e6, total[0]
    rates = sorted((b[1] - a[1]) * 8 / (b[0] - a[0]) / 1e6 for a, b in zip(steady[::SLICE], steady[SLICE::SLICE]))
    if len(rates) < 4:
        (ta, ba), (tb, bb) = steady[0], steady[-1]
        return (bb - ba) * 8 / (tb - ta) / 1e6, total[0]
    kept = rates[int(len(rates) * 0.3): len(rates) - int(len(rates) * 0.1)]
    return sum(kept) / len(kept), total[0]


def _measure(opts: dict, emit) -> dict:
    import os
    if opts.get("provider") == "cloudflare":
        return _measure_cf(opts, emit)
    seconds = float(opts.get("length") or 10)
    emit({"phase": "finding a server"})
    near = _server_list()
    want = [s for s in near if s["id"] == str(opts.get("server"))] if opts.get("server") not in (None, "", "auto") else []
    best, best_p, ip = None, None, None
    for s in want or near[:6]:
        host, port = s["host"].rsplit(":", 1)
        addr = _resolve(host, int(port))
        p = _ping_tcp(addr, int(port), 3)
        if p and (best_p is None or min(p) < best_p):
            best, best_p, ip = s, min(p), addr
    if not best:
        raise RuntimeError("No speedtest.net server answered")
    host, port = best["host"].rsplit(":", 1)
    port, base = int(port), f"https://{best['host']}/speedtest"
    emit({"phase": "ping"})
    pings = _ping_tcp(ip, port, 12)
    if not pings:
        raise RuntimeError("The server stopped answering")

    def session():
        ss = requests.Session()
        ss.headers["User-Agent"] = UA
        return ss

    def dl(stop, add):
        ss, n = session(), 0
        while not stop.is_set():
            n += 1
            with ss.get(f"{base}/random4000x4000.jpg?x={time.time()}.{n}", stream=True, timeout=15) as r:
                r.raise_for_status()
                for chunk in r.raw.stream(131072, decode_content=False):
                    add(len(chunk))
                    if stop.is_set():
                        break
    blob = b"content1=" + os.urandom(2_000_000)       # random, so nothing on the way can compress it

    def ul(stop, add):
        ss = session()
        while not stop.is_set():
            ss.post(f"{base}/upload.php", data=_Body(blob, add), timeout=15,
                    headers={"Content-Type": "application/x-www-form-urlencoded"})
    loaded, lstop = [], threading.Event()

    def pinger():
        lstop.wait(WARMUP)
        while not lstop.is_set():
            loaded.extend(_ping_tcp(ip, port, 1))
            lstop.wait(0.3)
    t0 = time.time()
    lp = threading.Thread(target=pinger, daemon=True)
    lp.start()
    try:
        down, bd = _flow(dl, seconds, emit, "download")
    finally:
        lstop.set()
        lp.join(3)
    up, bu = _flow(ul, seconds, emit, "upload")
    via = None
    try:                                         # the address family the test connections used
        with socket.create_connection((ip, port), timeout=3) as c:
            via = "IPv6" if c.family == socket.AF_INET6 else "IPv4"
    except OSError:
        pass
    return {"down": round(down, 2), "up": round(up, 2), "ping": round(statistics.median(pings), 1),
            "jitter": _jitter(pings), "loaded": round(statistics.median(loaded), 1) if loaded else None,
            "server": f"{best['sponsor']} · {best['name']}", "server_id": best["id"], "km": best["km"], "isp": None,
            "via": via, "bytes": int(bd + bu),
            "secs": round(time.time() - t0, 1)}


CF = "https://speed.cloudflare.com"
CF_HOST = "speed.cloudflare.com"
CF_CHUNK = 25_000_000          # bytes a download request asks for (Cloudflare refuses 100 MB and up)
# Cloudflare data centres by airport code, for a readable server name (anything else shows its code)
CF_CITY = {"BOM": "Mumbai", "DEL": "Delhi", "MAA": "Chennai", "CCU": "Kolkata", "BLR": "Bengaluru", "HYD": "Hyderabad",
           "AMD": "Ahmedabad", "COK": "Kochi", "PNQ": "Pune", "NAG": "Nagpur", "IXC": "Chandigarh", "PAT": "Patna",
           "BBI": "Bhubaneswar", "GAU": "Guwahati", "LKO": "Lucknow", "JAI": "Jaipur", "CMB": "Colombo", "KTM": "Kathmandu",
           "DAC": "Dhaka", "KHI": "Karachi", "DXB": "Dubai", "SIN": "Singapore", "HKG": "Hong Kong", "NRT": "Tokyo",
           "SYD": "Sydney", "FRA": "Frankfurt", "LHR": "London", "AMS": "Amsterdam", "CDG": "Paris", "IAD": "Ashburn",
           "SJC": "San Jose", "LAX": "Los Angeles", "ORD": "Chicago", "DFW": "Dallas", "EWR": "Newark", "SEA": "Seattle"}


def _measure_cf(opts: dict, emit) -> dict:
    """The same test against Cloudflare: idle ping, 4 download and 4 upload streams with the ramp-up left out, ping
    under load. Only a short User-Agent is sent; the address Cloudflare reports back is not read or kept."""
    import os
    seconds = float(opts.get("length") or 10)
    emit({"phase": "ping"})
    try:                                         # one address for every ping, so a name lookup is never timed
        addr = socket.getaddrinfo(CF_HOST, 443, type=socket.SOCK_STREAM)[0]
    except OSError as e:
        raise RuntimeError(f"NameResolution: {e}") from e
    ip, via = addr[4][0], "IPv6" if addr[0] == socket.AF_INET6 else "IPv4"
    _ping_tcp(ip, 443, 1)                        # the first connection warms the path; it isn't counted
    pings = _ping_tcp(ip, 443, 12)
    if not pings:
        raise RuntimeError("Cloudflare didn't answer")
    colo = []

    def session():
        ss = requests.Session()
        ss.headers["User-Agent"] = UA
        return ss

    def dl(stop, add):
        ss = session()
        while not stop.is_set():
            with ss.get(f"{CF}/__down", params={"bytes": CF_CHUNK}, stream=True, timeout=15) as r:
                r.raise_for_status()
                ray = r.headers.get("cf-ray", "")
                if "-" in ray and not colo:
                    colo.append(ray.rsplit("-", 1)[1].upper())
                for chunk in r.raw.stream(131072, decode_content=False):
                    add(len(chunk))
                    if stop.is_set():
                        break
    blob = os.urandom(8_000_000)                       # random, so nothing on the way can compress it

    def ul(stop, add):
        ss = session()
        while not stop.is_set():
            r = ss.post(f"{CF}/__up", data=_Body(blob, add), timeout=20,
                        headers={"Content-Type": "application/octet-stream"})
            r.raise_for_status()
    loaded, lstop = [], threading.Event()

    def pinger():
        lstop.wait(WARMUP)
        while not lstop.is_set():
            loaded.extend(_ping_tcp(ip, 443, 1))
            lstop.wait(0.3)
    t0 = time.time()
    lp = threading.Thread(target=pinger, daemon=True)
    lp.start()
    try:
        down, bd = _flow(dl, seconds, emit, "download")
    finally:
        lstop.set()
        lp.join(3)
    up, bu = _flow(ul, seconds, emit, "upload")
    code = colo[0] if colo else ""
    where = f"{CF_CITY[code]} ({code})" if code in CF_CITY else code or "Nearest data centre"
    return {"down": round(down, 2), "up": round(up, 2), "ping": round(statistics.median(pings), 1),
            "jitter": _jitter(pings), "loaded": round(statistics.median(loaded), 1) if loaded else None,
            "server": f"Cloudflare · {where}", "server_id": code or None, "km": None, "isp": None,
            "via": via, "bytes": int(bd + bu), "secs": round(time.time() - t0, 1)}


def plain_error(text: str, provider: str = "ookla") -> str:
    """A failed test's reason in plain words - not a Python exception. Applied when saving and again when reading, so
    results saved before this read the same way."""
    name = NAMES.get(provider, "speedtest.net")
    t = str(text or "")
    low = t.lower()
    if not t:
        return "The test failed"
    if any(k in low for k in ("nameresolution", "getaddrinfo", "name or service not known", "temporary failure in name resolution",
                              "nodename nor servname", "no address associated")):
        return f"Couldn't look up {name}: DNS didn't answer, so the internet (or DNS) was down at that moment"
    if any(k in low for k in ("timed out", "timeout")):
        return f"{name} didn't answer in time: the connection was down or very slow at that moment"
    if any(k in low for k in ("connectionerror", "max retries", "connection refused", "connection reset", "network is unreachable",
                              "no route to host", "connection aborted")):
        return f"Couldn't reach {name}: the internet connection was down at that moment"
    if ": " in t and t.split(": ", 1)[0].replace(".", "").isidentifier() and t.split(": ", 1)[0][:1].isupper():
        t = t.split(": ", 1)[1]                                # drop a leading "SomeError: "
    return t[:160]


# ---- reading ----------------------------------------------------------------------------------------------------
def results(days: float) -> list:
    rows = _results(days)
    for x in rows:
        if x.get("status") == "failed":
            x["error"] = plain_error(x.get("error"), x.get("provider") or "ookla")
    return rows


def _results(days: float) -> list:
    return dbmod.get().all("SELECT id, t, provider, status, error, down, up, ping, jitter, loaded, server, server_id, "
                           "km, isp, via, bytes, secs, trigger FROM speedtests WHERE t >= ? AND provider IN ('ookla', 'cloudflare') "
                           "ORDER BY t",
                           (time.time() - days * 86400,))


def clear(older_than_days: float | None = None) -> int:
    """Deletes saved results: all of them, or those older than the given number of days. Returns how many."""
    d = dbmod.get()
    where, args = ("WHERE t < ?", (time.time() - older_than_days * 86400,)) if older_than_days else ("", ())
    n = (d.one(f"SELECT COUNT(*) AS n FROM speedtests {where}", args) or {}).get("n", 0)
    d.run(f"DELETE FROM speedtests {where}", args)
    return n


def status() -> dict:
    run = _state["running"]
    return {"running": {**run, "elapsed": round(time.time() - run["t0"], 1)} if run else None,
            "next_t": _state["next_t"]}


def start(store, busy_fn) -> None:
    """busy_fn() -> the home's current Mbps (down + up) from the TP-Link's live reading, or None when unknown."""
    _state["store"], _state["busy"] = store, busy_fn
    d = dbmod.get()
    for sql in SCHEMA:
        d.run(sql)
    if not (store.load().get("speedtest_cf_v2")):
        # Cloudflare results from the early, since-replaced measurement were hidden; now that Cloudflare is back with
        # the same method as speedtest.net, drop those old rows once rather than show them
        d.run("DELETE FROM speedtests WHERE provider = 'cloudflare'")
        store.set_value("speedtest_cf_v2", True)
    if not _state["started"]:
        _state["started"] = True
        threading.Thread(target=_loop, name="routerdash-speedtests", daemon=True).start()


if __name__ == "__main__":                               # python -m routerdash.speedtests measure '{"length": 10}'
    import json as _json
    import sys as _sys

    def _emit(msg):
        print(_json.dumps(msg), flush=True)
    try:
        _emit({"result": _measure(_json.loads(_sys.argv[2]) if len(_sys.argv) > 2 else {}, _emit)})
    except Exception as _e:  # noqa: BLE001
        _emit({"error": f"{type(_e).__name__}: {_e}"[:200]})
