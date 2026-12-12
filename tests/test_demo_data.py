"""Demo accounts: routerdash/demo.py must answer every page's GET with invented, safe, moving data.

Run with:  .venv\\Scripts\\python.exe -m pytest tests -q
(or, without pytest installed:  .venv\\Scripts\\python.exe tests\\test_demo_data.py)

demo.py is loaded straight from its file, so these tests also prove it needs nothing else from RouterDash.
"""
from __future__ import annotations

import ast
import importlib.util
import ipaddress
import os
import json
import pathlib
import re

ROOT = pathlib.Path(__file__).resolve().parents[1]
SRC = ROOT / "routerdash" / "demo.py"


def _load():
    spec = importlib.util.spec_from_file_location("routerdash_demo_under_test", SRC)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


demo = _load()

T1 = 1797053000.0            # Saturday 12 Dec 2026, 10:13 in the demo home (IST)
T2 = T1 + 2 * 86400 + 9.5 * 3600   # the Monday evening after

# Well-known public services the DNS query log / Parental Controls may name. Anything else must end in .example.
PUBLIC = {
    "amazon.com", "amazonaws.com", "app-measurement.com", "apple.com", "cloudflare.com", "discord.com",
    "doubleclick.net", "facebook.com", "fbcdn.net", "google.com", "googleapis.com", "googlesyndication.com",
    "googlevideo.com", "gstatic.com", "hotstar.com", "icloud.com", "instagram.com", "khanacademy.org", "live.com",
    "microsoft.com", "netflix.com", "nflxvideo.net", "office.com", "playstation.net", "primevideo.com", "roblox.com",
    "scdn.co", "spotify.com", "steampowered.com", "tiktok.com", "twitch.tv", "whatsapp.net", "wikipedia.org",
    "windowsupdate.com", "youtube.com", "ytimg.com", "zoom.us",
}

# Values from your own network that must never show up in the demo. Kept OUT of the repository: point
# ROUTERDASH_REAL_TOKENS at a local text file with one value per line (names, SSIDs, addresses, MAC prefixes).
_tok_file = os.environ.get("ROUTERDASH_REAL_TOKENS", "")
REAL_TOKENS = [t.strip() for t in open(_tok_file, encoding="utf-8").read().splitlines() if t.strip()] if _tok_file else []

V4_OK = [ipaddress.ip_network(n) for n in (
    "192.0.2.0/24", "198.51.100.0/24", "203.0.113.0/24",                       # documentation
    "10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "100.64.0.0/10",          # LAN, CGNAT
    "127.0.0.0/8", "0.0.0.0/32", "224.0.0.0/4")]                               # loopback, "any", multicast
V6_OK = [ipaddress.ip_network(n) for n in ("2001:db8::/32", "fd00::/8", "fe80::/10", "::/128", "::/96", "::1/128")]

V4_RE = re.compile(r"(?<![\d.])(\d{1,3}(?:\.\d{1,3}){3})(?:/(\d{1,2}))?(?!\d)")
V6_RE = re.compile(r"(?<![0-9A-Za-z:])([0-9A-Fa-f]{0,4}(?::[0-9A-Fa-f]{0,4}){2,7})(?:/(\d{1,3}))?(?![0-9A-Za-z])")
HOST_RE = re.compile(r"(?<![\w.-])((?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]*[a-z])(?![\w-])", re.I)
MAC_RE = re.compile(r"(?<![0-9A-Fa-f:-])([0-9A-Fa-f]{2})([:-])[0-9A-Fa-f]{2}(?:\2[0-9A-Fa-f]{2}){4}(?![0-9A-Fa-f:-])")


def _is_mask(a: ipaddress.IPv4Address) -> bool:
    n = int(a)
    inv = (~n) & 0xFFFFFFFF
    return n != 0 and (inv & (inv + 1)) == 0


def _strings(obj):
    if isinstance(obj, str):
        yield obj
    elif isinstance(obj, dict):
        for k, v in obj.items():
            yield str(k)
            yield from _strings(v)
    elif isinstance(obj, (list, tuple)):
        for v in obj:
            yield from _strings(v)


def _problems(s: str) -> list:
    bad = []
    for m in V4_RE.finditer(s):
        try:
            a = ipaddress.IPv4Address(m.group(1))
        except ValueError:
            bad.append(f"not an IPv4 address: {m.group(1)!r} in {s!r}")
            continue
        if not (any(a in n for n in V4_OK) or _is_mask(a)):
            bad.append(f"public IPv4 outside the documentation ranges: {a} in {s!r}")
    for m in V6_RE.finditer(s):
        tok = m.group(1)
        if "::" not in tok and tok.count(":") != 7:
            continue                                    # a time (10:57:32) or a MAC, not IPv6
        try:
            a = ipaddress.IPv6Address(tok)
        except ValueError:
            bad.append(f"not an IPv6 address: {tok!r} in {s!r}")
            continue
        if not any(a in n for n in V6_OK):
            bad.append(f"IPv6 outside 2001:db8::/32, fd00::/8, fe80::/10: {a} in {s!r}")
    for m in HOST_RE.finditer(s):
        h = m.group(1).lower()
        if h.endswith(".example") or any(h == d or h.endswith("." + d) for d in PUBLIC):
            continue
        bad.append(f"host name not under .example nor a listed public service: {h!r} in {s!r}")
    for m in MAC_RE.finditer(s):
        if m.group(1)[1].upper() not in "26AE":
            bad.append(f"MAC is not locally administered: {m.group(0)!r} in {s!r}")
    low = s.lower()
    for tok in REAL_TOKENS:
        if tok.lower() in low:
            bad.append(f"real-network token {tok!r} in {s!r}")
    return bad


def _calls(now: float) -> list:
    """Every GET the pages make, with realistic query strings (some taken from other demo answers)."""
    st, s1 = demo.get("/api/summary", {}, now)
    assert st == 200
    mac = s1["tplink"]["clients"][0]["mac"]
    storage = demo.get("/api/storage", {}, now)[1]
    uuid = storage["disks"][0]["partitions"][0]["uuid"]
    scan_t = storage["scan"]["history"][0]["t"]
    ag = demo.get("/api/adguard/servers", {}, now)[1]["servers"][0]["id"]
    appid = demo.get("/api/traffic", {"period": "today", "view": "apps"}, now)[1]["top_apps"][0]["appid"]
    pids = [p["id"] for p in demo.get("/api/parental", {}, now)[1]["profiles"]]
    calls = [
        ("/api/summary", {}), ("/api/summary", {"fresh": "1", "only": "tplink"}),
        ("/api/live", {}), ("/api/live", {"since": str(now - 30), "traffic_since": "0", "clients": "1", "window": "30"}),
        ("/api/live", {"since": str(now - 10), "traffic_since": str(now), "clients": "1", "window": "10"}),
        ("/api/jio/live", {}), ("/api/jio/load", {}), ("/api/jio/clients", {}), ("/api/jio/details", {}),
        ("/api/jio/firewall", {}), ("/api/jio/forwards", {}), ("/api/jio/reservations", {}), ("/api/jio/routing", {}),
        ("/api/jio/access", {}),
        ("/api/activity", {}), ("/api/activity/alerts", {}),
        ("/api/logs", {"source": "activity", "limit": "1000"}), ("/api/logs", {"source": "tplink", "limit": "1000"}),
        ("/api/adguard/servers", {}), ("/api/adguard/overview", {}), ("/api/adguard/overview", {"server": ag}),
        ("/api/adguard/querylog", {"server": "all", "status": "all", "reason": "all", "search": "", "limit": "60"}),
        ("/api/adguard/querylog", {"server": ag, "status": "blocked", "reason": "all", "search": "", "limit": "60"}),
        ("/api/adguard/querylog", {"server": "all", "status": "all", "reason": "all", "search": "youtube", "limit": "60"}),
        ("/api/metrics", {"hours": "6"}), ("/api/metrics", {"hours": "24"}),
        ("/api/netmap/distance", {}), ("/api/parental", {}),
        *[(f"/api/parental/{p}/details", {}) for p in pids],
        ("/api/security", {}), ("/api/settings", {}),
        ("/api/speedtest", {"days": "62"}), ("/api/speedtest/status", {}), ("/api/speedtest/servers", {}),
        ("/api/storage", {}), ("/api/storage/tree", {"uuid": uuid}), (f"/api/storage/scan/{scan_t}", {}),
        ("/api/tplink/blocked", {}), ("/api/tplink/forwards", {}), ("/api/tplink/internet", {}), ("/api/tplink/isolation", {}),
        ("/api/tplink/qos", {}), ("/api/tplink/qos/apps", {}), ("/api/tplink/reservations", {}), ("/api/tplink/routes", {}),
        ("/api/tplink/wifi", {}),
        *[("/api/tplink/device", {"mac": mac, "period": p}) for p in ("today", "week", "month")],
        ("/api/tplink/device/apps", {"mac": mac, "period": "today"}),
        ("/api/tplink/device/apps", {"mac": mac, "period": "week", "full": "1"}),
        *[("/api/traffic", {"period": p}) for p in ("today", "week", "month")],
        *[("/api/traffic", {"period": p, "view": "apps"}) for p in ("today", "week", "month")],
        *[("/api/traffic/all", {"period": p}) for p in ("today", "week", "month")],
        ("/api/traffic/all/progress", {"period": "today"}),
        ("/api/traffic/app", {"appid": str(appid), "period": "today"}),
        ("/api/vpn", {}), ("/api/vpn/speeds", {}), ("/api/wg", {}), ("/api/wg/watchdog", {}),
        ("/api/progress", {}), ("/api/backups", {}), ("/api/remote/check", {}), ("/api/remote/check", {"fresh": "1"}),
        ("/api/collect", {}), ("/api/health", {}),
    ]
    return calls


_CACHE: dict = {}


def _answers(now: float) -> list:
    if now not in _CACHE:
        _CACHE[now] = [(p, a, *demo.get(p, a, now)) for p, a in _calls(now)]
    return _CACHE[now]


# ---- tests -----------------------------------------------------------------------------------------------------------
def test_every_endpoint_answers_with_json():
    for now in (T1, T2):
        for path, args, status, body in _answers(now):
            assert status == 200, (path, args, status, body)
            json.dumps(body, allow_nan=False)
            assert isinstance(body, (dict, list)), path


def test_unknown_paths_are_refused():
    for path in ("/api/nope", "/api/auth", "/api/wg/peers", "/api/backups/tplink-1.bin", "/api/favicon", "/",
                 "/api/storage/scan/abc", "/api/../etc/passwd"):
        status, body = demo.get(path, {}, T1)
        assert status == 404 and body == {"error": "Not available in the demo"}, path
    assert demo.stream("/api/summary", {}) is None
    assert demo.stream("/api/nope", {}) is None


def test_answers_are_safe():
    problems = []
    for now in (T1, T2):
        for path, args, _, body in _answers(now):
            for s in _strings(body):
                problems += [f"{path} {args}: {p}" for p in _problems(s)]
    assert not problems, "\n".join(problems[:40])


def test_checker_catches_real_looking_values():
    """The safety walk itself must flag what it is meant to flag."""
    for s in ("8.8.8.8", "gateway.realdomain.in", "2405:200:1::1", "00-11-22-33-44-55", "dns.google",
              "00:1A:2B:3C:4D:5E", "https://doh.example.org/dns-query"):
        assert _problems(s), s
    for s in ("203.0.113.53", "dns1.home.example", "2001:db8::1", "fe80::1", "10:57:32", "255.255.248.0",
              "A6:12:34:56:78:9A", "https://www.youtube.com/", "v1.0.2", "1.3.2 Build 20261020 rel.48213"):
        assert not _problems(s), s


def test_public_domain_list_is_fixed():
    assert set(demo.PUBLIC_DOMAINS) <= PUBLIC


def test_live_values_move():
    a = demo.get("/api/live", {"clients": "1"}, T2)[1]
    b = demo.get("/api/live", {"clients": "1"}, T2 + 4)[1]
    assert a["samples"] and b["samples"]
    assert b["samples"][-1]["t"] > a["samples"][-1]["t"]
    pick = lambda r: [(c["mac"], c["down_bps"], c["up_bps"]) for c in r["clients"]]  # noqa: E731
    assert pick(a) != pick(b)
    sa, sb = (demo.get("/api/summary", {}, t)[1]["tplink"]["speed"] for t in (T2, T2 + 4))
    assert sa != sb
    va, vb = (demo.get("/api/vpn/speeds", {}, t)[1]["profiles"] for t in (T2, T2 + 4))
    assert va != vb
    qa, qb = (demo.get("/api/adguard/overview", {}, t)[1]["stats"]["num_dns_queries"] for t in (T2, T2 + 4))
    assert qb > qa
    la, lb = (demo.get("/api/adguard/querylog", {"limit": "20"}, t)[1]["items"] for t in (T2, T2 + 30))
    assert la != lb


def test_same_moment_same_answer():
    for path, args in (("/api/summary", {}), ("/api/adguard/querylog", {}), ("/api/activity", {}), ("/api/traffic", {"period": "week"})):
        a = json.dumps(demo.get(path, args, T1)[1], sort_keys=True)
        b = json.dumps(demo.get(path, args, T1)[1], sort_keys=True)
        assert a == b, path


def test_scenario_size():
    s = demo.get("/api/summary", {}, T2)[1]
    tp = len(s["tplink"]["clients"])
    jio = len([c for c in demo.get("/api/jio/clients", {}, T2)[1]["clients"] if not c["is_tplink"]])
    assert 18 <= tp <= 24 and 3 <= jio <= 5 and 24 <= tp + jio <= 30, (tp, jio)
    wg = demo.get("/api/wg", {}, T2)[1]["server"]
    assert len(wg["peers"]) == 4 and 1 <= len(wg["connected"]) <= 3
    vpn = demo.get("/api/vpn", {}, T2)[1]
    assert len(vpn["profiles"]) == 4 and sum(p["status"] == "connected" for p in vpn["profiles"]) >= 2
    assert len(demo.get("/api/parental", {}, T2)[1]["profiles"]) == 3
    st = demo.get("/api/speedtest", {"days": "62"}, T2)[1]
    assert len(st["results"]) > 500 and st["settings"]["enabled"]
    ql = demo.get("/api/adguard/querylog", {"limit": "100"}, T2)[1]["items"]
    assert len(ql) == 100 and any(i["blocked"] for i in ql) and all(i["t"] <= T2 for i in ql)


def test_source_is_self_contained():
    text = SRC.read_text(encoding="utf-8")
    tree = ast.parse(text)
    allowed = {"__future__", "hashlib", "json", "math", "time", "datetime", "random", "itertools"}
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            for n in node.names:
                assert n.name.split(".")[0] in allowed, n.name
        elif isinstance(node, ast.ImportFrom):
            assert node.level == 0, "relative import"
            assert (node.module or "").split(".")[0] in allowed, node.module
        elif isinstance(node, ast.Call) and isinstance(node.func, ast.Name):
            assert node.func.id not in ("open", "eval", "exec", "__import__", "compile"), node.func.id
    for bad in ("open(", "os.environ", "getenv", "importlib", "__import__", "import routerdash", "from routerdash",
                "from .", "requests", "urllib", "socket", "subprocess", "sqlite3", "pathlib"):
        assert bad not in text, bad


def test_streams():
    g = demo.stream("/api/live/stream", {"since": "0"})
    assert next(g) == "retry: 3000\n\n"
    chunk = next(g)
    assert chunk.startswith("data: ") and chunk.endswith("\n\n")
    msg = json.loads(chunk[6:])
    assert msg["samples"] and msg["clients"] and msg["rate"] == 2
    assert not [p for s in _strings(msg) for p in _problems(s)]
    g.close()
    q = demo.stream("/api/adguard/querylog/stream", {"server": "all", "status": "all", "reason": "all", "search": ""})
    assert next(q) == "retry: 3000\n\n"
    assert next(q) == "event: errors\ndata: []\n\n"
    for _ in range(200):                          # a query arrives within a few seconds
        chunk = next(q)
        if chunk.startswith("data: "):
            item = json.loads(chunk[6:])
            assert item["domain"] and not [p for s in _strings(item) for p in _problems(s)]
            break
    else:
        raise AssertionError("no query streamed")
    q.close()


if __name__ == "__main__":
    import sys
    import time as _time
    failed = 0
    for name, fn in list(globals().items()):
        if name.startswith("test_") and callable(fn):
            t0 = _time.time()
            try:
                fn()
                print(f"ok    {name} ({_time.time() - t0:.1f} s)")
            except Exception as e:  # noqa: BLE001
                failed += 1
                print(f"FAIL  {name}: {type(e).__name__}: {str(e)[:2000]}")
    sys.exit(1 if failed else 0)
