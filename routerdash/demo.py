"""Simulated data for RouterDash demo accounts.

While a demo account is signed in, app.py's demo gate answers every GET from here instead of from the routers, so a
visitor sees a complete, working dashboard of an invented home network and never any real data.

This module is deliberately self-contained: it imports nothing from RouterDash and only the standard library's
hashlib / json / math / time / datetime. It reads no file, no environment, no network and no database. Everything
it returns is invented:
  * public IPv4 addresses come from the documentation ranges 192.0.2.0/24, 198.51.100.0/24 and 203.0.113.0/24,
    private ones from the usual LAN / CGNAT ranges; IPv6 from 2001:db8::/32 (plus fd00::/8 and fe80::/10);
  * every host, DNS, DDNS, VPN and DNS-server name ends in .example - except the AdGuard query log and Parental
    Controls site lists, which use a fixed list of well-known public services (PUBLIC_DOMAINS);
  * MAC addresses are locally administered (second hex digit 2, 6, A or E); keys are derived from fixed seeds.

The scenario is fixed; the live numbers (speeds, CPU, DNS queries, who is home) are a deterministic function of the
clock - smooth hashed noise on top of daily patterns - so every visitor sees the same believable network, moving
second by second. The only state kept is a small cache of computed live samples.

Interface (used by app.py):
    get(path, args, now) -> (status, body)      every GET the pages make
    stream(path, args)   -> generator | None    the two Server-Sent-Events endpoints
"""
from __future__ import annotations

import hashlib
import json
import math
import time
from datetime import datetime, timedelta, timezone

__all__ = ["get", "stream", "PUBLIC_DOMAINS"]

NOT_AVAILABLE = (404, {"error": "Not available in the demo"})

# Well-known public services the AdGuard query log and Parental Controls may name (they say nothing about anyone).
# Any name ending in one of these (or in .example) may appear in a response; nothing else may.
PUBLIC_DOMAINS = (
    "amazon.com", "amazonaws.com", "app-measurement.com", "apple.com", "cloudflare.com", "discord.com",
    "doubleclick.net", "facebook.com", "fbcdn.net", "google.com", "googleapis.com", "googlesyndication.com",
    "googlevideo.com", "gstatic.com", "hotstar.com", "icloud.com", "instagram.com", "khanacademy.org", "live.com",
    "microsoft.com", "netflix.com", "nflxvideo.net", "office.com", "playstation.net", "primevideo.com", "roblox.com",
    "scdn.co", "spotify.com", "steampowered.com", "tiktok.com", "twitch.tv", "whatsapp.net", "wikipedia.org",
    "windowsupdate.com", "youtube.com", "ytimg.com", "zoom.us",
)

TZ_OFF = 19800                          # the demo home is in India (IST, UTC+05:30), like a real Jio Fiber line
TZ = timezone(timedelta(seconds=TZ_OFF))
DAY = 86400
LIVE_STEP = 2                           # a live sample every 2 s, like RouterDash's own capture pace
LIVE_KEEP = 3660                        # ...kept for the last hour

# ---- deterministic noise ------------------------------------------------------------------------------------------
_M64 = (1 << 64) - 1


def _seed(*parts) -> int:
    return int.from_bytes(hashlib.blake2b("|".join(map(str, parts)).encode(), digest_size=8).digest(), "big")


def _mix(x: int) -> int:
    """splitmix64: a fast, well-spread integer hash."""
    x = (x + 0x9E3779B97F4A7C15) & _M64
    x = ((x ^ (x >> 30)) * 0xBF58476D1CE4E5B9) & _M64
    x = ((x ^ (x >> 27)) * 0x94D049BB133111EB) & _M64
    return x ^ (x >> 31)


def _u(seed: int, n: int = 0) -> float:
    """A fixed pseudo-random number in [0, 1) for (seed, n): element n of the splitmix64 sequence started at seed."""
    x = (seed + n * 0x9E3779B97F4A7C15) & _M64
    x = ((x ^ (x >> 30)) * 0xBF58476D1CE4E5B9) & _M64
    x = ((x ^ (x >> 27)) * 0x94D049BB133111EB) & _M64
    return (x ^ (x >> 31)) / 18446744073709551616.0


def _smooth(seed: int, t: float, period: float) -> float:
    """Value noise in [0, 1): changes smoothly, with a new random level about every `period` seconds."""
    x = t / period
    i = math.floor(x)
    f = x - i
    f = f * f * (3 - 2 * f)
    a, b = _u(seed, i), _u(seed, i + 1)
    return a + (b - a) * f


def _pick(seed: int, n: int, weighted: list):
    """One item of [(item, weight), ...], chosen by (seed, n)."""
    total = sum(w for _, w in weighted)
    r = _u(seed, n) * total
    for item, w in weighted:
        r -= w
        if r < 0:
            return item
    return weighted[-1][0]


_B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"


def _b64(b: bytes) -> str:
    out = []
    for i in range(0, len(b), 3):
        chunk = b[i:i + 3]
        n = int.from_bytes(chunk + b"\0" * (3 - len(chunk)), "big")
        s = "".join(_B64[(n >> sh) & 63] for sh in (18, 12, 6, 0))
        out.append(s[:len(chunk) + 1] + "=" * (3 - len(chunk)))
    return "".join(out)


def _wg_key(name: str) -> str:
    """A WireGuard-style public key (32 bytes, base64) from a fixed seed."""
    return _b64(hashlib.blake2b(f"demo-wg-key|{name}".encode(), digest_size=32).digest())


def _hex_id(name: str, n: int = 32) -> str:
    return hashlib.blake2b(f"demo-id|{name}".encode(), digest_size=n // 2).hexdigest()


def _vpn_key(name: str) -> str:
    alpha = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-"
    return "".join(alpha[b & 63] for b in hashlib.blake2b(f"demo-vpn|{name}".encode(), digest_size=21).digest())


def _mac_for(name: str) -> str:
    """A locally administered unicast MAC (second hex digit 2, 6, A or E), fixed per name."""
    b = bytearray(hashlib.blake2b(f"demo-mac|{name}".encode(), digest_size=6).digest())
    b[0] = (b[0] & 0xF0) | (0x2, 0x6, 0xA, 0xE)[b[1] % 4]
    return ":".join(f"{x:02X}" for x in b)


def _dash(mac: str) -> str:
    return mac.replace(":", "-")


# ---- clock helpers (the home's local time) -----------------------------------------------------------------------
def _day(t: float) -> int:
    return int((t + TZ_OFF) // DAY)


def _day_start(d: int) -> float:
    return d * DAY - TZ_OFF


def _hod(t: float) -> float:
    return ((t + TZ_OFF) % DAY) / 3600.0


def _weekday(d: int) -> int:
    return (d + 3) % 7                  # 1970-01-01 was a Thursday; Monday = 0


def _fmt(t: float, f: str = "%Y-%m-%d %H:%M:%S") -> str:
    return datetime.fromtimestamp(t, TZ).strftime(f)


def _days_hms(s: float) -> str:
    s = int(max(0, s))
    return f"{s // DAY} Days {s % DAY // 3600:02d}:{s % 3600 // 60:02d}:{s % 60:02d}"


def _short_dur(s: float) -> str:
    s = int(max(0, s))
    d, h, m = s // DAY, s % DAY // 3600, s % 3600 // 60
    return f"{d}d {h}h {m}m" if d else f"{h}h {m}m" if h else f"{m}m"


def _r(x: float, n: int = 1) -> float:
    return round(float(x), n)


# ---- daily patterns ------------------------------------------------------------------------------------------------
_CURVES = {   # how busy each kind of device is through the day (value at the middle of each hour, 0-1)
    "work":    [.03, .02, .02, .02, .02, .03, .06, .15, .45, .85, .95, 1, .75, .9, 1, .95, .85, .6, .35, .3, .25, .18, .1, .05],
    "tv":      [.15, .05, 0, 0, 0, 0, 0, .04, .08, .08, .06, .06, .1, .12, .1, .1, .15, .3, .55, .85, 1, .95, .75, .4],
    "tv2":     [.3, .1, 0, 0, 0, 0, 0, 0, .02, .02, .02, .02, .02, .02, .02, .02, .05, .1, .2, .35, .6, .9, 1, .7],
    "kid":     [0, 0, 0, 0, 0, 0, .05, .15, .05, 0, 0, 0, 0, .05, .4, .8, .9, .85, .7, .5, .25, .05, 0, 0],
    "teen":    [.2, .05, 0, 0, 0, 0, .05, .2, .1, .05, .05, .05, .05, .1, .5, .7, .8, .75, .7, .75, .85, .9, .7, .45],
    "phone":   [.05, .02, .01, .01, .01, .03, .2, .45, .5, .35, .3, .35, .45, .4, .35, .35, .4, .5, .65, .8, .9, .85, .6, .25],
    "gaming":  [.15, .05, 0, 0, 0, 0, 0, 0, 0, 0, .02, .05, .1, .1, .15, .3, .5, .6, .7, .9, 1, .95, .6, .3],
    "nas":     [.9, 1, 1, .9, .6, .3, .15, .1, .1, .1, .1, .1, .1, .1, .1, .1, .1, .1, .1, .12, .15, .2, .35, .6],
    "speaker": [0, 0, 0, 0, 0, 0, .3, .7, .5, .2, .1, .1, .15, .1, .1, .1, .15, .3, .6, .8, .6, .3, .1, 0],
    "camera":  [1] * 24,
    "iot":     [1] * 24,
    "dns":     [.25, .15, .1, .08, .08, .12, .35, .6, .75, .85, .9, .95, .9, .9, .9, .85, .9, .95, 1, 1, 1, .95, .75, .45],
}


def _curve(name: str, hod: float) -> float:
    c = _CURVES[name]
    x = hod - 0.5
    i = math.floor(x)
    f = x - i
    return c[i % 24] * (1 - f) + c[(i + 1) % 24] * f


_DAYF = _seed("busy-day")


def _daymod(prof: str, t: float) -> float:
    """Weekends differ from weekdays, and some days are simply busier than others."""
    day = _day(t)
    f = 1.0 if prof in ("iot", "camera") else 0.75 + 0.5 * _u(_DAYF, day)
    if _weekday(day) >= 5:
        return f * (0.3 if prof == "work" else 1.2 if prof in ("kid", "teen", "tv", "gaming") else 1.0)
    return f


# ---- the apps the TP-Link Router's statistics name (id, name, categories) ----------------------------------------------
_APP_LIST = [
    (101, "YouTube", ["streaming_media"]), (102, "Netflix", ["streaming_media"]), (103, "Prime Video", ["streaming_media"]),
    (104, "Disney+ Hotstar", ["streaming_media"]), (105, "Spotify", ["streaming_media"]), (106, "Twitch", ["streaming_media"]),
    (201, "WhatsApp", ["chat_messaging"]), (202, "Telegram", ["chat_messaging"]), (203, "Gmail", ["chat_messaging"]),
    (301, "Instagram", ["social"]), (302, "Facebook", ["social"]), (303, "Reddit", ["social"]), (304, "Pinterest", ["social"]),
    (401, "Microsoft Teams", ["online_conferences", "productivity_finance"]), (402, "Zoom", ["online_conferences"]),
    (403, "Google Meet", ["online_conferences"]),
    (501, "OneDrive", ["file_sharing"]), (502, "Google Drive", ["file_sharing"]), (503, "Dropbox", ["file_sharing"]),
    (504, "iCloud", ["file_sharing"]),
    (601, "Steam", ["gaming"]), (602, "PlayStation Network", ["gaming"]), (603, "Xbox Live", ["gaming"]),
    (604, "Roblox", ["gaming"]), (605, "Minecraft", ["gaming"]),
    (701, "Windows Update", ["utilities"]), (702, "Speedtest", ["utilities"]), (703, "Alexa", ["utilities"]),
    (704, "Google Home", ["utilities"]),
    (751, "Google Play", ["app_stores"]), (752, "App Store", ["app_stores"]),
    (801, "Microsoft 365", ["productivity_finance"]), (802, "Slack", ["productivity_finance"]), (803, "GitHub", ["productivity_finance"]),
    (901, "Khan Academy", ["education"]), (902, "Duolingo", ["education"]), (951, "Wikipedia", ["information_reading"]),
    (961, "Amazon Shopping", ["online_shopping"]), (971, "Fitness Tracker", ["health_fitness"]),
]
_APP_BY_NAME = {n: (i, c) for i, n, c in _APP_LIST}
_APP_BY_ID = {i: (n, c) for i, n, c in _APP_LIST}
_QOS_CATS = ["streaming_media", "online_conferences", "gaming", "social", "file_sharing", "chat_messaging",
             "productivity_finance", "utilities", "app_stores", "education", "information_reading", "online_shopping",
             "health_fitness"]

# ---- the home: TP-Link Router devices, then Jio Gateway devices ----------------------------------------------------------
TP_LAN, JIO_LAN = "192.168.10", "192.168.31"
V6_PREFIX = "2001:db8:4a1c:2b10"            # the Jio Gateway's LAN /64
TP_LAN_IP, TP_WAN_IP, JIO_IP = TP_LAN + ".1", JIO_LAN + ".2", JIO_LAN + ".1"
TP_LAN_MAC, TP_WAN_MAC = _mac_for("tplink-lan"), _mac_for("tplink-wan")
TP_WAN_V6 = V6_PREFIX + ":a8b1:7cff:fe2d:41e6"
JIO_WAN_V6 = "2001:db8:4a1c:1000:58d2:9e01:b3c4:7a10"
DNS1, DNS2 = "dns1.home.example", "dns2.home.example"
DNS1_IP, DNS2_IP = "203.0.113.53", "198.51.100.53"
DDNS = "home-vpn.example"
WG_PORT = "51820"
ENDPOINT = f"{DDNS}:{WG_PORT}"
TP_FIRMWARE = "1.3.2 Build 20261020 rel.48213"
JIO_FIRMWARE = "JCO4032_R2.61.3"
DISK_UUID = "D3M0C0FFEE5A11D5B0A7D15C00000001"
DISK_SERIAL = "DEMO-SSD-000142"
VOLUME = "HOMEDISK"


_RATE_SCALE = 0.6      # tunes the whole home to roughly 80 GB a day


def _dev(name, typ, band, prof, down, upr, sig=None, link=None, **kw) -> dict:
    return {"name": name, "type": typ, "band": band, "prof": prof, "down": float(down) * _RATE_SCALE, "upr": upr, "sig": sig,
            "tx": link[0] if link else None, "rx": link[1] if link else None, "seed": _seed("dev", name),
            "burst": kw.get("burst", 0.0), "bx": kw.get("bx", 0.0), "floor": kw.get("floor", 6000.0),
            "roam": kw.get("roam"), "owner": kw.get("owner", "-1"), "guest": kw.get("guest", False),
            "apps": kw.get("apps", {}), "unknown": kw.get("unknown", 0.15), "fixed": kw.get("ip"),
            "mac": _mac_for(name), "router": "tplink", "vpn": kw.get("vpn")}


_TP = [
    _dev("Study Laptop", "Laptop", "MLO", "work", 1.5e6, .3, -56, (2882, 2402), burst=.15, bx=15, vpn="sg",
         apps={"Microsoft Teams": 5, "YouTube": 3, "OneDrive": 2, "Microsoft 365": 2, "Windows Update": 1, "Spotify": 1}),
    _dev("Office PC", "Computer", "Wired", "work", 1.2e6, .3, ip=11, burst=.12, bx=20, vpn="sg",
         apps={"Zoom": 4, "Microsoft Teams": 3, "GitHub": 2, "Slack": 2, "Windows Update": 2, "Google Drive": 1}),
    _dev("Living Room TV", "Television", "5G", "tv", 8e6, .02, -58, (1201, 1081), floor=12000,
         apps={"Netflix": 5, "YouTube": 4, "Prime Video": 3, "Disney+ Hotstar": 2}),
    _dev("Bedroom TV", "Television", "5G", "tv2", 3.5e6, .02, -69, (576, 432), vpn="de",
         apps={"YouTube": 5, "Netflix": 3, "Disney+ Hotstar": 2}),
    _dev("Media Streamer", "Television", "5G", "tv", 2.5e6, .02, -63, (866, 702), vpn="de",
         apps={"Prime Video": 4, "Netflix": 3, "Twitch": 1, "YouTube": 2}),
    _dev("Home NAS", "NAS", "Wired", "nas", .6e6, 3.0, ip=10, apps={"Dropbox": 3, "Google Drive": 4, "OneDrive": 1}, unknown=.3),
    _dev("Game Console", "Game Console", "Wired", "gaming", 2e6, .15, ip=13, burst=.1, bx=40, owner="0", vpn="jp",
         apps={"PlayStation Network": 5, "Steam": 2, "Roblox": 2, "Minecraft": 2, "YouTube": 1}),
    _dev("Kid's Tablet", "Tablet", "5G", "kid", 2.5e6, .06, -64, (866, 780), owner="0",
         apps={"YouTube": 6, "Roblox": 3, "Khan Academy": 2, "Duolingo": 1}),
    _dev("Teen Phone", "Mobile", "MLO", "teen", 1.8e6, .12, -61, (2041, 1729), owner="1", roam="school", burst=.12, bx=10,
         apps={"Instagram": 5, "YouTube": 4, "WhatsApp": 3, "Spotify": 2, "Reddit": 1}),
    _dev("Teen Laptop", "Laptop", "5G", "teen", 2e6, .1, -67, (1081, 866), owner="1", burst=.12, bx=15,
         apps={"YouTube": 4, "Twitch": 2, "Discord": 0, "Wikipedia": 1, "Google Meet": 2, "Spotify": 1}),
    _dev("Work Phone", "Mobile", "5G", "phone", 1.2e6, .12, -66, (1201, 866), roam="office", burst=.12, bx=10, vpn="sg",
         apps={"WhatsApp": 4, "Microsoft Teams": 3, "Gmail": 2, "Instagram": 1, "Google Play": 1}),
    _dev("Family Tablet", "Tablet", "MLO", "phone", 1.6e6, .08, -60, (2402, 2161), vpn="uk",
         apps={"YouTube": 4, "Netflix": 2, "Facebook": 2, "Amazon Shopping": 1, "Pinterest": 1}),
    _dev("Guest Phone", "Mobile", "2.4G", "phone", 1.5e6, .12, -71, (144, 72), roam="guest", guest=True, owner="2",
         apps={"Instagram": 4, "WhatsApp": 3, "YouTube": 3, "Telegram": 1}),
    _dev("Kitchen Speaker", "Voice Control", "2.4G", "speaker", 330e3, .05, -62, (144, 86), apps={"Spotify": 4, "Alexa": 2}),
    _dev("Living Room Speaker", "Voice Control", "5G", "speaker", 330e3, .05, -55, (433, 390), apps={"Spotify": 3, "Google Home": 2}),
    _dev("Doorbell Camera", "Camera", "2.4G", "camera", 40e3, 6, -67, (72, 58), burst=.12, bx=8, floor=9000, unknown=.85),
    _dev("Garden Camera", "Camera", "2.4G", "camera", 40e3, 5, -74, (58, 39), burst=.1, bx=8, floor=9000, unknown=.85, roam="flaky"),
    _dev("Office Printer", "Printer", "2.4G", "iot", 3e3, .5, -59, (144, 72), ip=12, unknown=1.0),
    _dev("Air Conditioner", "Air Conditioner", "2.4G", "iot", 8e3, .6, -63, (72, 65), unknown=1.0),
    _dev("Washing Machine", "Smart Washer", "2.4G", "iot", 6e3, .6, -70, (72, 58), unknown=1.0),
    _dev("Heater Plug", "Smart Plug", "2.4G", "iot", 4e3, .6, -52, (72, 72), unknown=1.0),
    _dev("Lamp Plug", "Smart Plug", "2.4G", "iot", 4e3, .6, -48, (72, 72), unknown=1.0),
    _dev("Robot Vacuum", "Smart Device", "2.4G", "iot", 10e3, .5, -72, (65, 58), unknown=1.0, roam="flaky"),
]
_n = 100
for _d in _TP:
    if _d["fixed"]:
        _d["ip"] = f"{TP_LAN}.{_d['fixed']}"
    else:
        _n += 1
        _d["ip"] = f"{TP_LAN}.{_n}"
del _n, _d
for _d in _TP:   # apps the router has no name for are left out of the per-app figures
    _d["apps"] = {k: v for k, v in _d["apps"].items() if k in _APP_BY_NAME and v}
del _d
_TP_BY_MAC = {d["mac"]: d for d in _TP}
HOST = next(d for d in _TP if d["name"] == "Office PC")          # the computer "running RouterDash" in the demo


def _jdev(name, band, ap, octet, roam=None, v6=True) -> dict:
    d = {"name": name, "band": band, "ap": ap, "ip": f"{JIO_LAN}.{octet}", "roam": roam, "seed": _seed("jio", name),
         "mac": _mac_for("jio|" + name), "router": "jio", "prof": "iot"}
    h = hashlib.blake2b(f"demo-v6|{name}".encode(), digest_size=8).hexdigest()
    d["ipv6"] = f"{V6_PREFIX}:{h[0:4]}:{h[4:8]}:{h[8:12]}:{h[12:16]}" if v6 else ""
    return d


_JIO = [
    _jdev("Set-Top Box", "5 GHz", "ap4", 23),
    _jdev("Solar Inverter", "2.4 GHz", "ap1", 31, v6=False),
    _jdev("Voice Adapter", "", "", 40),
    _jdev("Guest Laptop", "5 GHz", "ap4", 57, roam="visitor"),
]

# ---- who is home: weekday routines, guests on some evenings ------------------------------------------------------------
def _presence(d: dict, day: int) -> list:
    """The (start, end) stretches of `day` a roaming device is connected."""
    ds, de = _day_start(day), _day_start(day + 1)
    r, s = d.get("roam"), d["seed"]
    if not r:
        return [(ds, de)]
    weekday = _weekday(day) < 5
    if r == "office" and weekday:
        return [(ds, ds + (9.25 + (_u(s, day * 3) - .5)) * 3600), (ds + (18.75 + (_u(s, day * 3 + 1) - .5) * 1.5) * 3600, de)]
    if r == "school" and weekday:
        return [(ds, ds + (7.4 + (_u(s, day * 3) - .5) * .5) * 3600), (ds + (14.6 + (_u(s, day * 3 + 1) - .5)) * 3600, de)]
    if r == "guest":
        if _u(s, day * 3) < .5:
            a = ds + (16.5 + _u(s, day * 3 + 1) * 2.5) * 3600
            return [(a, min(de - 60, a + (2.5 + _u(s, day * 3 + 2) * 2) * 3600))]
        return []
    if r == "flaky":                                        # a weak 2.4 GHz link: drops off for a few minutes now and then
        out, at = [], ds
        for j in range(3):
            if _u(s, day * 7 + j) < .55:
                a = ds + (j * 8 + 1 + _u(s, day * 7 + j + 3) * 6) * 3600
                out.append((at, a))
                at = a + (4 + _u(s, day * 7 + j + 5) * 21) * 60
        return out + [(at, de)]
    if r == "visitor":
        if _u(s, day * 3) < .3:
            a = ds + (10.5 + _u(s, day * 3 + 1) * 2) * 3600
            return [(a, a + (3 + _u(s, day * 3 + 2) * 3) * 3600)]
        return []
    return [(ds, de)]


def _online(d: dict, t: float) -> bool:
    if not d.get("roam"):
        return True
    return any(a <= t < b for a, b in _presence(d, _day(t)))


def _transitions(d: dict, t0: float, t1: float) -> list:
    """(time, "join" | "leave") of a roaming device between t0 and t1."""
    out = []
    if not d.get("roam"):
        return out
    for day in range(_day(t0), _day(t1) + 1):
        ds, de = _day_start(day), _day_start(day + 1)
        for a, b in _presence(d, day):
            if a != ds and t0 <= a <= t1:
                out.append((a, "join"))
            if b != de and t0 <= b <= t1:
                out.append((b, "leave"))
    return sorted(out)


def _last_reboot(t: float) -> float:
    """The TP-Link Router reboots itself every Sunday at 03:00 (its reboot schedule)."""
    d = _day(t)
    for k in range(9):
        if _weekday(d - k) == 6:
            rt = _day_start(d - k) + 3 * 3600
            if rt <= t:
                return rt
    return t - 7 * DAY


def _connected_since(d: dict, t: float) -> float:
    since = _last_reboot(t) + 90 + _u(d["seed"], 11) * 120
    if d.get("roam"):
        joins = [a for a, k in _transitions(d, t - 9 * DAY, t) if k == "join"]
        if joins:
            since = max(since, joins[-1])
    return min(since, t - 5)


def _outages(t0: float, t1: float) -> list:
    """Short Jio fibre outages: (start, end), about one day in six."""
    s, out = _seed("outages"), []
    for day in range(_day(t0) - 1, _day(t1) + 1):
        if _u(s, day) < .16:
            a = _day_start(day) + (1 + _u(s, day + 7919) * 22) * 3600
            b = a + 70 + _u(s, day + 104729) * 300
            if b >= t0 and a <= t1:
                out.append((a, b))
    return out


def _jio_v4(key: int) -> str:
    s = _seed("cgnat", key)
    return f"100.{72 + int(_u(s, 1) * 6)}.{int(_u(s, 2) * 250) + 2}.{int(_u(s, 3) * 250) + 2}"


def _jio_wan_state(t: float) -> dict:
    past = [o for o in _outages(t - 60 * DAY, t) if o[0] <= t]
    down = bool(past and past[-1][1] > t)
    done = [o for o in past if o[1] <= t]
    key = int(done[-1][0]) if done else 0
    ip = _jio_v4(key)
    a = [int(x) for x in ip.split(".")]
    gw = f"{a[0]}.{a[1]}.{a[2] & 0xF8}.1"
    up_since = done[-1][1] if done else t - 40 * DAY
    return {"ip": ip, "gw": gw, "down": down, "up_since": up_since, "prev": _jio_v4(int(done[-2][0])) if len(done) > 1 else _jio_v4(0)}


def _jio_boot(t: float) -> float:
    anchor, cycle = 1790000000.0, 97 * DAY
    return anchor + math.floor((t - anchor) / cycle) * cycle


# ---- live traffic --------------------------------------------------------------------------------------------------
IDLE_SHARE, IDLE_SLOT = 0.5, 360          # about half the devices sit idle at any moment, in 6-minute stretches


def _idle(d: dict, t: float) -> bool:
    """Whether a device is idle (moving no data) at time t: a fixed coin toss per device per 6-minute stretch."""
    return _u(d["seed"] + 31, int(t // IDLE_SLOT)) < IDLE_SHARE


def _rate(d: dict, t: float, k: float | None = None) -> tuple:
    """A device's download / upload in bits/s at time t (k: its profile's busyness then, when already known and the
    device is known to be online)."""
    if k is None:
        if not _online(d, t):
            return 0, 0
        k = _curve(d["prof"], _hod(t)) * _daymod(d["prof"], t)
    if _idle(d, t):
        return 0, 0
    s = d["seed"]
    wob = (0.35 + 1.3 * _smooth(s + 1, t, 5.0)) * (0.55 + 0.9 * _smooth(s + 2, t, 90.0))
    core = d["down"] * k * wob
    if d["burst"]:
        slot = int(t // 300)
        if _u(s + 3, slot) < d["burst"] * min(1.0, k + .1):
            st = slot * 300 + _u(s + 4, slot) * 120
            ln = 40 + _u(s + 5, slot) * 140
            if st <= t < st + ln:
                core += d["down"] * d["bx"] * math.sin(math.pi * (t - st) / ln) * (0.8 + 0.4 * _smooth(s + 6, t, 4.0))
    fl = d["floor"] * (0.4 + 1.2 * _smooth(s + 7, t, 11.0))
    up = core * d["upr"] * (0.7 + 0.6 * _smooth(s + 8, t, 7.0)) + fl * 0.6
    return int((core + fl) / 8) * 8, int(up / 8) * 8


def _signal(d: dict, t: float):
    if d["sig"] is None:
        return None
    return int(round(d["sig"] - 2 + 4 * _smooth(d["seed"] + 21, t, 20.0)))


def _hour_bytes(d: dict, h: int) -> tuple:
    """(down, up) bytes a device used in local hour index h (whole hour)."""
    t0 = h * 3600 - TZ_OFF
    tm = t0 + 1800
    frac = 1.0 if not d.get("roam") else sum(_online(d, t0 + q * 900 + 450) for q in range(4)) / 4
    if not frac:
        return 0, 0
    k = _curve(d["prof"], _hod(tm)) * _daymod(d["prof"], tm)
    var = (0.7 + 0.6 * _u(d["seed"] + 9, h)) * frac * 450 * (1 - IDLE_SHARE)   # 3600 s / 8 bits, idle half the time
    core = d["down"] * (k + d["burst"] * min(1.0, k + .1) * d["bx"] * 0.233)     # same mean as _rate()
    return int((core + d["floor"]) * var), int((core * d["upr"] + d["floor"] * 0.6) * var)


_DAYCACHE: dict = {}


def _day_bytes(d: dict, day: int, now: float) -> tuple:
    """(down, up) bytes for a whole local day (today: so far)."""
    today = _day(now)
    if day > today:
        return 0, 0
    key = (d["name"], day)
    if day < today and key in _DAYCACHE:
        return _DAYCACHE[key]
    dn = up = 0
    for h, f in _day_hours(day, now):
        a, b = _hour_bytes(d, h)
        dn += int(a * f)
        up += int(b * f)
    if day < today:
        if len(_DAYCACHE) > 4000:
            _DAYCACHE.clear()
        _DAYCACHE[key] = (dn, up)
    return dn, up


def _day_hours(day: int, now: float) -> list:
    """(hour index, fraction elapsed) for the hours of `day` up to now."""
    out = []
    for i in range(24):
        h = day * 24 + i
        t0 = h * 3600 - TZ_OFF
        if t0 >= now:
            break
        out.append((h, min(1.0, (now - t0) / 3600)))
    return out


def _period_buckets(d: dict, period: str, now: float) -> list:
    """[(down, up)] bytes per bucket: 24 clock hours today, or the last 7 / 30 days ending today."""
    today = _day(now)
    if period == "today":
        got = dict(_day_hours(today, now))
        out = []
        for i in range(24):
            h = today * 24 + i
            if h in got:
                a, b = _hour_bytes(d, h)
                out.append((int(a * got[h]), int(b * got[h])))
            else:
                out.append((0, 0))
        return out
    n = 7 if period == "week" else 30
    return [_day_bytes(d, today - n + 1 + i, now) for i in range(n)]


def _app_split(d: dict, key: int) -> tuple:
    """A device's traffic shares per app for one bucket / period key: ({app name: share}, unknown share)."""
    apps = d["apps"]
    if not apps:
        return {}, 1.0
    raw = {a: w * (0.6 + 0.8 * _u(d["seed"] + 31, key * 131 + _APP_BY_NAME[a][0])) for a, w in apps.items()}
    tot = sum(raw.values())
    known = 1 - d["unknown"]
    return {a: v / tot * known for a, v in raw.items()}, d["unknown"]


# ---- live samples (cached: every visitor sees the same ones) ---------------------------------------------------------
_SAMPLES: dict = {}


def _wg_peers() -> list:
    return [
        {"name": "Travel-Laptop", "n": 2, "allowed": "0.0.0.0/0,::/0"},
        {"name": "Work-Desktop", "n": 3, "allowed": f"{TP_LAN}.0/24,10.8.0.1/32"},
        {"name": "Phone", "n": 4, "allowed": "0.0.0.0/0,::/0"},
        {"name": "Parents-Home", "n": 5, "allowed": f"{TP_LAN}.0/24,10.8.0.1/32"},
    ]


def _wg_connected(t: float) -> list:
    """Who is connected to the WireGuard server: Parents-Home always, the phone in the day, the travel laptop some days."""
    hod, day = _hod(t), _day(t)
    s = _seed("wg-conn")
    on = {"Parents-Home": True, "Phone": 8.5 <= hod < 23.0,
          "Travel-Laptop": _u(s, day) < .45 and 10 <= hod < 18, "Work-Desktop": False}
    out = []
    for p in _wg_peers():
        if on[p["name"]]:
            h = hashlib.blake2b(f"demo-wgep|{p['name']}|{day}".encode(), digest_size=4).hexdigest()
            out.append({"index": len(out), "key": _hex_id("wgpeer|" + p["name"]), "user": p["name"],
                        "tunnel_ip": f"10.8.0.{p['n']}", "endpoint": f"2001:db8:9c0:{h[:4]}::{h[4:]}"})
    return out


_VPN_PROFILES = [   # VPN Merge: the TP-Link Router's VPN client tunnels
    {"id": "sg", "name": "Singapore", "type": "wireguard", "server": "sg.vpn.example", "port": "51820", "on": True, "addr": "10.64.12.2/24"},
    {"id": "de", "name": "Frankfurt", "type": "wireguard", "server": "de.vpn.example", "port": "51820", "on": True, "addr": "10.64.31.7/24"},
    {"id": "jp", "name": "Tokyo", "type": "openvpn", "server": "jp.vpn.example", "port": "1194", "on": True},
    {"id": "uk", "name": "London", "type": "openvpn", "server": "uk.vpn.example", "port": "1194", "on": False},
]
for _p in _VPN_PROFILES:
    _p["key"] = _vpn_key(_p["id"])
del _p


def _vpn_status(p: dict, t: float) -> str:
    if not p["on"]:
        return "disconnected"
    # the Tokyo tunnel drops for a minute now and then, like a real far-away server
    if p["id"] == "jp" and _u(_seed("vpn-drop"), int(t // 900)) < .08 and (t % 900) < 60:
        return "connecting"
    return "connected"


def _vpn_rates(t: float, rates: dict) -> dict:
    out = {}
    for p in _VPN_PROFILES:
        st = _vpn_status(p, t)
        dn = up = 0
        if st == "connected":
            for d in _TP:
                if d.get("vpn") == p["id"]:
                    a, b = rates.get(d["mac"], (0, 0))
                    dn, up = dn + a, up + b
            dn, up = int(dn * 1.04 + 4000) // 8 * 8, int(up * 1.06 + 2400) // 8 * 8
        out[p["key"]] = (dn, up, st)
    return out


def _tp_load(t: float, down_bps: float) -> tuple:
    cpu = 9 + down_bps / 1e6 * 0.11 + 14 * _smooth(_seed("cpu"), t, 25.0) ** 2
    mem = 47 + 4 * _smooth(_seed("mem"), t, 1800.0) + (t - _last_reboot(t)) / (7 * DAY) * 5
    return int(min(92, cpu)), int(min(85, mem))


def _sample(tk: int) -> dict:
    hit = _SAMPLES.get(tk)
    if hit is not None:
        return hit
    rates, down, up, n, n5, n24 = {}, 0, 0, 0, 0, 0
    hod, ks = _hod(tk), {}
    for d in _TP:
        if not _online(d, tk):
            continue
        k = ks.get(d["prof"])
        if k is None:
            k = ks[d["prof"]] = _curve(d["prof"], hod) * _daymod(d["prof"], tk)
        a, b = _rate(d, tk, k)
        rates[d["mac"]] = (a, b)
        down, up, n = down + a, up + b, n + 1
        n5 += d["band"].startswith("5")
        n24 += d["band"].startswith("2.4")
    down, up = int(down * 1.02 + 16000) // 8 * 8, int(up * 1.03 + 9600) // 8 * 8
    cpu, mem = _tp_load(tk, down)
    s = {"t": float(tk), "down_bps": down, "up_bps": up, "cpu": cpu, "mem": mem, "clients": n, "clients_5g": n5,
         "clients_24g": n24, "wan_uptime_s": int(tk - _last_reboot(tk) - 75), "wg_connected": _wg_connected(tk),
         "vpn": {k: [v[0], v[1], v[2]] for k, v in _vpn_rates(tk, rates).items()}}
    if (tk // LIVE_STEP) % 3 == 0:
        s["full"] = 1
    if len(_SAMPLES) > 2400:
        cut = tk - LIVE_KEEP - 120
        fresh = {k: v for k, v in list(_SAMPLES.items()) if k >= cut}
        _SAMPLES.clear()
        _SAMPLES.update(fresh)
    _SAMPLES[tk] = s
    return s


_TH_CACHE: dict = {}


def _home_minute(m: int) -> list:
    """Traffic history: the home's average download / upload over minute m, like the saved one-a-minute points."""
    hit = _TH_CACHE.get(m)
    if hit is not None:
        return hit
    down = up = 0
    for f in (10, 30, 50):
        t, ks = m * 60 + f, {}
        for d in _TP:
            if not _online(d, t):
                continue
            k = ks.get(d["prof"])
            if k is None:
                k = ks[d["prof"]] = _curve(d["prof"], _hod(t)) * _daymod(d["prof"], t)
            a, b = _rate(d, t, k)
            down, up = down + a, up + b
    out = [m * 60 + 30, round((down * 1.02 + 16000 * 3) / 3), round((up * 1.03 + 9600 * 3) / 3)]
    if len(_TH_CACHE) > 3000:
        _TH_CACHE.clear()
    _TH_CACHE[m] = out
    return out


def _traffic_history(a: dict, now: float) -> dict:
    try:
        hours = min(24.0, max(0.1, float(a.get("hours", 24) or 24)))
    except ValueError:
        hours = 24.0
    last = int(now // 60) - 1                       # the minute in progress isn't saved yet
    return {"points": [_home_minute(m) for m in range(last - int(hours * 60) + 1, last + 1)], "hours": hours, "now": now}


def _grid(t: float) -> int:
    return int(t // LIVE_STEP) * LIVE_STEP


def _samples(since: float, now: float) -> list:
    end = _grid(now)
    start = max(since, now - LIVE_KEEP)
    tk = _grid(start) + LIVE_STEP
    out = []
    while tk <= end:
        if tk > since:
            out.append(_sample(tk))
        tk += LIVE_STEP
    return out


def _bytes_today(d: dict, now: float) -> int:
    a, b = _day_bytes(d, _day(now), now)
    return a + b


def _client_row(d: dict, t: float, now: float) -> dict:
    a, b = _rate(d, t)
    sig = _signal(d, t)
    lt = lr = None
    if d["tx"]:
        f = 0.85 + 0.15 * _smooth(d["seed"] + 23, t, 30.0)
        lt, lr = int(d["tx"] * f), int(d["rx"] * (0.85 + 0.15 * _smooth(d["seed"] + 24, t, 30.0)))
    return {"mac": _dash(d["mac"]), "name": d["name"], "ip": d["ip"], "type": d["type"], "band": d["band"],
            "guest": d["guest"], "down_bps": a, "up_bps": b, "usage": _bytes_today(d, now),
            "online_s": int(t - _connected_since(d, t)), "signal": sig, "link_tx_mbps": lt, "link_rx_mbps": lr}


def _client_rows(t: float, now: float) -> list:
    rows = [_client_row(d, t, now) for d in _TP if _online(d, t)]
    rows.sort(key=lambda c: -(c["down_bps"] + c["up_bps"]))
    return rows


def _client_hist(d: dict, end: float, window: float) -> list:
    pts, size = 60, window / 60
    start = end - window
    out = []
    for k in range(pts):
        a = start + k * size
        vals = [_rate(d, a + size * f) for f in (.17, .5, .83)]
        if not any(_online(d, a + size * f) for f in (.17, .5, .83)):
            continue
        out.append([round(sum(v[0] for v in vals) / 3), round(sum(v[1] for v in vals) / 3), round(a + size / 2, 1)])
    return out


# ---- TP-Link Router ---------------------------------------------------------------------------------------------------
def _tp_wifi_list() -> list:
    return [
        {"id": "mlo_host", "label": "MLO (2.4 GHz + 5 GHz)", "band": "MLO", "ssid": "HomeNet_MLO", "group": "main", "enabled": True,
         "channel": "", "mode": "", "width": "", "mac": "", "security": "psk_sae"},
        {"id": "wireless_2g", "label": "2.4 GHz", "band": "2.4 GHz", "ssid": "HomeNet", "group": "main", "enabled": True,
         "channel": "6", "mode": "bgnaxbe", "width": "auto", "mac": _dash(_mac_for("radio-2g")), "security": "psk_sae"},
        {"id": "wireless_5g", "label": "5 GHz", "band": "5 GHz", "ssid": "HomeNet_5G", "group": "main", "enabled": True,
         "channel": "36", "mode": "anacaxbe_5", "width": "160", "mac": _dash(_mac_for("radio-5g")), "security": "psk_sae"},
        {"id": "guest_2g", "label": "Guest 2.4 GHz", "band": "Guest 2.4 GHz", "ssid": "HomeNet-Guest", "group": "guest", "enabled": True,
         "channel": "", "mode": "", "width": "", "mac": "", "security": "psk_sae"},
        {"id": "guest_5g", "label": "Guest 5 GHz", "band": "Guest 5 GHz", "ssid": "HomeNet-Guest", "group": "guest", "enabled": False,
         "channel": "", "mode": "", "width": "", "mac": "", "security": "psk_sae"},
        {"id": "iot_2g", "label": "IoT 2.4 GHz", "band": "IoT 2.4 GHz", "ssid": "HomeNet-IoT", "group": "iot", "enabled": False,
         "channel": "", "mode": "", "width": "", "mac": "", "security": "psk"},
        {"id": "iot_5g", "label": "IoT 5 GHz", "band": "IoT 5 GHz", "ssid": "HomeNet-IoT_5G", "group": "iot", "enabled": False,
         "channel": "", "mode": "", "width": "", "mac": "", "security": "psk"},
    ]


def _wg_server(now: float) -> dict:
    return {"enabled": True, "running": True, "port": WG_PORT, "access": "internet",
            "address": "10.8.0.1/32,fd42:de30:7a11:1::1/128", "public_key": _wg_key("server"),
            "peers": [{"key": _hex_id("wgpeer|" + p["name"]), "index": i, "name": p["name"],
                       "address": f"10.8.0.{p['n']}/32,FD42:DE30:7A11:1::{p['n']}/128", "allowed": p["allowed"], "psk": True}
                      for i, p in enumerate(_wg_peers())],
            "connected": _wg_connected(now)}


def _routes() -> dict:
    sysr = [{"dest": "0.0.0.0/0", "gateway": JIO_IP, "interface": "wan"}]
    sysr += [{"dest": f"10.8.0.{p['n']}/32", "gateway": "0.0.0.0", "interface": "wg_s"} for p in _wg_peers()]
    sysr += [{"dest": "10.64.12.0/24", "gateway": "0.0.0.0", "interface": "vpn0"},
             {"dest": "10.64.31.0/24", "gateway": "0.0.0.0", "interface": "vpn1"},
             {"dest": f"{TP_LAN}.0/24", "gateway": "0.0.0.0", "interface": "lan"},
             {"dest": f"{JIO_LAN}.0/24", "gateway": "0.0.0.0", "interface": "wan"}]
    static = [{"index": 0, "name": "Lab", "target": "10.20.0.0/24", "gateway": f"{TP_LAN}.10", "interface": "lan", "enabled": True}]
    return {"system": sysr, "static": static, "max": 32}


def _storage_folders() -> list:
    return [f"{VOLUME}/Media", f"{VOLUME}/Backups"]


def _storage_services() -> list:
    return [{"protocol": "samba", "enabled": True, "link": f"\\\\{TP_LAN_IP}", "port": "---", "port_editable": False},
            {"protocol": "ftp", "enabled": False, "link": f"ftp://{TP_LAN_IP}:21", "port": 21, "port_editable": False},
            {"protocol": "ftpex", "enabled": False, "link": f"ftp://{TP_WAN_IP}:21", "port": "21", "port_editable": True}]


_DISK_CAP, _DISK_USED0 = 1000204886016, 412316860416


def _disk_used(now: float) -> int:
    return int(_DISK_USED0 + (now - 1796000000) * 6000 % 9e10)        # the backups grow slowly


def _gb(v: float) -> str:
    g = v / 1024 ** 3
    return f"{g:.1f} GB" if g < 1000 else f"{g / 1024:.2f} TB"


def _summary_tplink(now: float) -> dict:
    s = _sample(_grid(now))
    used = _disk_used(now)
    clients = [{"name": d["name"], "ip": d["ip"], "mac": _dash(d["mac"]), "link": "wired" if d["band"] == "Wired" else d["band"]}
               for d in _TP if _online(d, now)]
    clients.sort(key=lambda c: int(c["ip"].rsplit(".", 1)[1]))
    sp = _sample(_grid(now))
    return {
        "model": "Archer BE400", "hardware": "Archer BE400 v1.0", "firmware": TP_FIRMWARE,
        "lan_ip": TP_LAN_IP, "lan_mac": _dash(TP_LAN_MAC),
        "wan": {"ipv4": TP_WAN_IP, "gateway": JIO_IP, "dns": [DNS1_IP, DNS2_IP], "type": "dhcp", "mac": _dash(TP_WAN_MAC),
                "uptime_s": s["wan_uptime_s"], "ipv6_enabled": True, "ipv6": TP_WAN_V6, "ipv6_gateway": "fe80::1c4e:72ff:fe90:3b1d",
                "ipv6_type": "dhcp6c", "prefix_delegation": "non_temp"},
        "lan_ipv6": {"assign_type": "slaac", "prefix": ""},
        "cpu": s["cpu"], "mem": s["mem"], "speed": {"down_bps": sp["down_bps"], "up_bps": sp["up_bps"]},
        "secure_dns": {"mode": "dot", "strict": True, "servers": [DNS1, DNS2]},
        "wifi": [{"band": w["band"], "channel": "auto" if w["mac"] else "", "enabled": w["enabled"], "security": w["security"],
                  "ssid": w["ssid"]} for w in _tp_wifi_list()],
        "clients": clients,
        "storage": {"disks": ["SanDisk Extreme (932 GB)"], "available": round((_DISK_CAP - used) / 1024 ** 3, 1),
                    "available_unit": "GB", "auth": "on", "guest_access": False,
                    "services": [{k: v for k, v in x.items() if k != "port_editable"} for x in _storage_services()],
                    "folders": [{"volume": VOLUME, "path": p, "writable": True, "guest_network": False, "authentication": "on"}
                                for p in _storage_folders()]},
        "wireguard": _wg_server(now),
        "vpn_client": {"enabled": True, "endpoint": "sg.vpn.example:51820", "address": "10.64.12.2/24"},
        "traffic": _traffic("today", now),
        "routes": _routes(),
    }


# ---- traffic statistics --------------------------------------------------------------------------------------------
def _avg_div(period: str, now: float) -> float:
    if period == "today":
        return max(1.0, len(_day_hours(_day(now), now)))
    return 7.0 if period == "week" else 30.0


def _dev_period(period: str, now: float) -> dict:
    return {d["mac"]: _period_buckets(d, period, now) for d in _TP}


def _traffic(period: str, now: float) -> dict:
    per = _dev_period(period, now)
    n = len(next(iter(per.values())))
    buckets = []
    for i in range(n):
        rows = sorted(((sum(per[d["mac"]][i]), d["name"]) for d in _TP), reverse=True)
        total = sum(b for b, _ in rows)
        top = [{"name": nm, "bytes": b} for b, nm in rows[:2]] if total else [{"name": "", "bytes": 0}, {"name": "", "bytes": 0}]
        buckets.append({"total": total, "top": top, "other": total - sum(x["bytes"] for x in top)})
    total = sum(b["total"] for b in buckets)
    tops = []
    for d in _TP:
        dn, up = sum(x[0] for x in per[d["mac"]]), sum(x[1] for x in per[d["mac"]])
        if dn + up:
            tops.append({"mac": d["mac"], "name": d["name"], "type": d["type"], "bytes": dn + up, "down": dn, "up": up})
    tops.sort(key=lambda x: -x["bytes"])
    return {"enabled": True, "period": period, "total": total, "average": int(total / _avg_div(period, now)),
            "buckets": buckets, "notes": [], "top_devices": tops[:5], "top_exact": True}


def _bucket_key(period: str, now: float, i: int) -> int:
    return (_day(now) * 24 + i) if period == "today" else (_day(now) - (7 if period == "week" else 30) + 1 + i) * 1000


def _app_totals(d: dict, buckets: list, period: str, now: float) -> tuple:
    """A device's period use split into apps: ({app: [bytes, down, up]}, {bytes, down, up} unknown)."""
    apps, unk = {}, [0, 0, 0]
    for i, (dn, up) in enumerate(buckets):
        if not dn + up:
            continue
        shares, u = _app_split(d, _bucket_key(period, now, i))
        for a, sh in shares.items():
            x = apps.setdefault(a, [0, 0, 0])
            x[1] += int(dn * sh)
            x[2] += int(up * sh)
            x[0] = x[1] + x[2]
        unk[1] += int(dn * u)
        unk[2] += int(up * u)
    unk[0] = unk[1] + unk[2]
    return apps, {"bytes": unk[0], "down": unk[1], "up": unk[2]}


def _app_row(name: str, v: list) -> dict:
    i, cats = _APP_BY_NAME[name]
    return {"name": name, "appid": i, "bytes": v[0], "down": v[1], "up": v[2], "categories": list(cats)}


def _traffic_apps(period: str, now: float) -> dict:
    per = _dev_period(period, now)
    n = len(next(iter(per.values())))
    buckets = []
    for i in range(n):
        acc, unk, total = {}, 0, 0
        for d in _TP:
            dn, up = per[d["mac"]][i]
            b = dn + up
            if not b:
                continue
            total += b
            shares, u = _app_split(d, _bucket_key(period, now, i))
            for a, sh in shares.items():
                acc[a] = acc.get(a, 0) + int(b * sh)
            unk += int(b * u)
        top = sorted(acc.items(), key=lambda x: -x[1])[:2]
        buckets.append({"total": total, "top": [{"name": a, "bytes": v} for a, v in top if v], "unknown": unk,
                        "other": max(0, total - unk - sum(v for _, v in top))})
    all_apps, unk = {}, {"bytes": 0, "down": 0, "up": 0}
    for d in _TP:
        apps, u = _app_totals(d, per[d["mac"]], period, now)
        for a, v in apps.items():
            x = all_apps.setdefault(a, [0, 0, 0])
            for j in range(3):
                x[j] += v[j]
        unk = {k: unk[k] + u[k] for k in unk}
    total = sum(b["total"] for b in buckets)
    return {"enabled": True, "available": True, "period": period, "total": total, "average": int(total / _avg_div(period, now)),
            "buckets": buckets, "top_apps": sorted((_app_row(a, v) for a, v in all_apps.items() if v[0]), key=lambda x: -x["bytes"]),
            "unknown": unk}


def _device_apps(d: dict | None, period: str, now: float, full: bool) -> dict:
    if d is None:
        out = {"apps": [], "unknown": {"bytes": 0, "down": 0, "up": 0}}
        return out | ({"full": True, "top": 0, "parts_read": 0, "t": now} if full else {})
    buckets = _period_buckets(d, period, now)
    apps, unk = _app_totals(d, buckets, period, now)
    rows = sorted((_app_row(a, v) for a, v in apps.items() if v[0]), key=lambda x: -x["bytes"])
    if not full:
        return {"apps": rows[:5], "unknown": unk}
    extra = [dict(r, min=True) for r in rows[5:]]
    return {"apps": rows[:5] + extra, "unknown": unk, "full": True, "top": len(rows[:5]),
            "parts_read": sum(1 for b in buckets if b[0] + b[1]), "t": now}


def _device_usage(d: dict | None, period: str, now: float) -> dict:
    n = {"today": 24, "week": 7, "month": 30}[period]
    if d is None:
        return {"total": 0, "average": 0, "buckets": [{"total": 0, "down": 0, "up": 0} for _ in range(n)]}
    b = _period_buckets(d, period, now)
    total = sum(x[0] + x[1] for x in b)
    return {"total": total, "average": int(total / _avg_div(period, now)),
            "buckets": [{"total": x[0] + x[1], "down": x[0], "up": x[1]} for x in b]}


def _usage_all(period: str, now: float) -> dict:
    devices, apps = [], {}
    for d in _TP:
        b = _period_buckets(d, period, now)
        dn, up = sum(x[0] for x in b), sum(x[1] for x in b)
        row = {"mac": d["mac"], "name": d["name"], "type": d["type"], "online": _online(d, now),
               "bytes": dn + up, "down": dn, "up": up, "apps": []}
        if dn + up:
            for a in _device_apps(d, period, now, False)["apps"]:
                row["apps"].append(a["name"])
                x = apps.setdefault(a["appid"], {"name": a["name"], "appid": a["appid"], "categories": a["categories"],
                                                 "bytes": 0, "down": 0, "up": 0, "devices": 0})
                x["bytes"] += a["bytes"]
                x["down"] += a["down"]
                x["up"] += a["up"]
                x["devices"] += 1
        devices.append(row)
    return {"period": period, "t": now, "devices": sorted(devices, key=lambda x: (-x["bytes"], x["name"].lower())),
            "apps": sorted(apps.values(), key=lambda x: -x["bytes"])}


def _app_devices(appid: int, period: str, now: float) -> list:
    name = _APP_BY_ID.get(appid, ("", []))[0]
    out = []
    for d in _TP:
        if name not in d["apps"]:
            continue
        apps, _ = _app_totals(d, _period_buckets(d, period, now), period, now)
        v = apps.get(name)
        if v and v[0]:
            out.append({"mac": d["mac"], "name": d["name"], "type": d["type"], "bytes": v[0], "down": v[1], "up": v[2]})
    return sorted(out, key=lambda x: -x["bytes"])[:5]


# ---- Jio Gateway ------------------------------------------------------------------------------------------------------
_JIO_SERVICES = [
    {"id": "customServices21", "name": "TCPDOT", "ports": "853-853", "protocol": "TCP"},
    {"id": "customServices22", "name": "WireGuard", "ports": "51820-51820", "protocol": "UDP"},
    {"id": "customServices23", "name": "Media-Server", "ports": "32400-32400", "protocol": "TCP"},
]


def _jio_rules() -> dict:
    def rule(i, action, dest, service, src=TP_WAN_IP):
        return {"id": f"firewallRules{i}", "action": action, "destination": dest, "direction": "Outbound",
                "schedule": "No Schedule", "service": service, "source": src, "status": "Enabled"}
    return {"ipv4": [rule(1, "Allow Always", DNS1_IP, "TCPDOT"), rule(2, "Allow Always", DNS2_IP, "TCPDOT"),
                     rule(3, "Block Always", "ANY", "TCPDOT", f"{JIO_LAN}.57")],
            "ipv6": [{"id": "3", "action": "Allow Always", "destination": "ANY", "direction": "Inbound", "schedule": "No Schedule",
                      "service": "WireGuard", "source": "ANY", "status": "Enabled"}]}


def _jio_wifi() -> list:
    return [{"security": "WPA2", "ssid": s} for s in ("HomeNet-Jio-2.4G", "JioAP_2", "JioAP_3", "HomeNet-Jio-5G", "JioAP_5", "JioAP_6")]


def _jio_client_rows(now: float) -> list:
    rows = []
    for d in _JIO:
        if not _online(d, now):
            continue
        since = _connected_since(d, now) if d["roam"] else _jio_boot(now) + 300 + _u(d["seed"], 3) * 40 * DAY
        since = min(since, now - 60)
        row = {"auto_name": True, "blocked": False, "gw_name": d["name"], "in_access": True, "ipv4": d["ip"], "ipv6": d["ipv6"],
               "is_tplink": False, "mac": d["mac"], "name": d["name"], "private_mac": d["name"] == "Guest Laptop"}
        if d["band"]:
            row |= {"ap": d["ap"], "band": d["band"], "connected": _short_dur(now - since), "connected_s": int(now - since),
                    "link": "wifi", "security": "WPA2 PSK", "ssid": "HomeNet-Jio-5G" if d["band"].startswith("5") else "HomeNet-Jio-2.4G"}
        else:
            row["link"] = "lease"
        rows.append(row)
    rows.append({"auto_name": True, "blocked": False, "gw_name": "ArcherBE400", "in_access": True, "ipv4": TP_WAN_IP,
                 "ipv6": TP_WAN_V6, "is_tplink": True, "link": "lease", "mac": TP_WAN_MAC, "name": "TP-Link Router",
                 "private_mac": False})
    rows.sort(key=lambda c: (c["link"] != "wifi", c.get("connected_s") or 0))
    return rows


def _jio_access() -> dict:
    rows = [{"id": "1", "mac": TP_WAN_MAC, "action": "Allow", "name": "ArcherBE400", "descr": "", "blocked": False}]
    rows += [{"id": str(i + 2), "mac": d["mac"], "action": "Allow", "name": d["name"].replace(" ", "-"), "descr": "", "blocked": False}
             for i, d in enumerate(_JIO)]
    return {"enabled": True, "clients": rows}


def _jio_lan_clients(now: float) -> list:
    out = [{"ipv4": TP_WAN_IP, "ipv6": TP_WAN_V6, "mac": TP_WAN_MAC.lower()}]
    out += [{"ipv4": d["ip"], "ipv6": d["ipv6"], "mac": d["mac"].lower()} for d in _JIO if _online(d, now)]
    return out


def _jio_wan(now: float) -> dict:
    w = _jio_wan_state(now)
    return {"cgnat": True, "dns4": "198.51.100.10", "dns6": "2001:db8:ffff::53", "gpon": "O1" if w["down"] else "O5",
            "ipv4": "" if w["down"] else w["ip"], "ipv4_mask": "255.255.248.0",
            "ipv4_state": "DISCONNECTED" if w["down"] else "CONNECTED",
            "ipv6": [] if w["down"] else [JIO_WAN_V6 + "/128"], "ipv6_state": "DISCONNECTED" if w["down"] else "CONNECTED",
            "ipv6_type": "IPv6 DHCP (Stateful)"}


def _jio_stats(now: float) -> dict:
    w = _jio_wan_state(now)
    up_wan, up_lan = now - w["up_since"], now - _jio_boot(now)

    def port(name, up, rate, seed):
        rx = int(up * rate * (0.55 + 0.02 * math.sin(now / 977)))
        tx = int(up * rate * 0.09)
        return {"port": name, "rx_bytes": rx % 2 ** 32, "tx_bytes": tx % 2 ** 32, "rx_pkts": rx // 1100 % 2 ** 32,
                "tx_pkts": tx // 160 % 2 ** 32, "err_rx": 0, "err_tx": 0, "drop_rx": int(_u(seed, 1) * 40), "drop_tx": 0,
                "uptime": _days_hms(up)}
    wifi = []
    for ap, rate in (("ap1", 9000), ("ap4", 210000)):
        rx = int(up_lan * rate)
        wifi.append({"ap": ap, "rx_bytes": rx % 2 ** 32, "tx_bytes": rx * 3 % 2 ** 32, "rx_pkts": rx // 400 % 2 ** 32,
                     "tx_pkts": rx // 140 % 2 ** 32, "err_rx": int(up_lan / 50), "err_tx": int(up_lan / 9)})
    return {"ports": [port("WAN", up_wan, 2.6e6, 1), port("LAN", up_lan, 2.4e6, 2)], "wifi": wifi}


def _summary_jio(now: float) -> dict:
    r = _jio_rules()
    return {"firmware": JIO_FIRMWARE, "model": "JCO4032", "serial": "DEMO-JCO-000318", "mapt_enabled": False,
            "wan": _jio_wan(now), "lan_ipv6": {"address": V6_PREFIX + "::1", "prefix_delegation": True, "prefix_len": "64"},
            "lan_clients": _jio_lan_clients(now), "stats": _jio_stats(now), "wifi": _jio_wifi(),
            "ipv4_rules": r["ipv4"], "ipv6_rules": r["ipv6"], "services": list(_JIO_SERVICES)}


def _jio_cpu(t: float) -> tuple:
    cpu = 6 + 22 * _smooth(_seed("jcpu"), t, 45.0) ** 2 + 6 * _curve("dns", _hod(t))
    mem = 66.5 + 3 * _smooth(_seed("jmem"), t, 3600.0)
    return _r(cpu, 0), _r(mem, 1)


# ---- checks shown on the Overview, Remote Access and Security pages ------------------------------------------------------
def _summary_checks(now: float) -> list:
    w = _jio_wan_state(now)
    conn = _wg_connected(now)
    def c(area, icon, level, title, detail):
        return {"area": area, "icon": icon, "level": level, "title": title, "detail": detail, "fix": None}
    return [
        c("internet", "globe", "info", "IPv4 is behind CGNAT",
          f"Jio gives a shared private IPv4 ({w['ip']}); nothing can reach you over IPv4. Remote access uses IPv6."),
        c("internet", "fiber", "ok", "Jio Gateway IPv6 connected", JIO_WAN_V6 + "/128"),
        c("internet", "router", "ok", "TP-Link Router has a public IPv6", TP_WAN_V6),
        c("internet", "home", "ok", "Home devices stay IPv4-only", "Prefix delegation is off, so nothing on the LAN gets public IPv6."),
        c("remote", "key", "ok", "WireGuard server running",
          f"UDP {WG_PORT}, {len(_wg_peers())} device(s), {len(conn)} connected now, access: internet"),
        c("remote", "globe", "ok", "DDNS name points at the router", f"{DDNS} → {TP_WAN_V6} (AAAA only)"),
        c("privacy", "lock", "ok", "Secure DNS (DOT, strict)", f"{DNS1}, {DNS2}"),
        c("privacy", "route", "info", "VPN client is on", "Selected devices go out through WireGuard to sg.vpn.example:51820."),
        c("remote", "shield", "ok", "Jio Gateway lets WireGuard in", f"IPv6 inbound rule for UDP {WG_PORT} (WireGuard -> ANY)"),
    ]


def _issued(name: str) -> float:
    return 1795800000 + _u(_seed("issued", name)) * 9 * DAY


def _remote_check(now: float) -> dict:
    t = now - (now % 600) + 3
    if t > now:
        t -= 600
    conn = _wg_connected(t)
    checks = [
        {"id": "jio-ipv6", "level": "ok", "title": "Jio Gateway has IPv6", "detail": JIO_WAN_V6 + "/128", "fix": None, "fix_label": None},
        {"id": "tp-ipv6", "level": "ok", "title": "TP-Link Router has a public IPv6", "detail": TP_WAN_V6, "fix": None, "fix_label": None},
        {"id": "jio-rule", "level": "ok", "title": "Jio Gateway lets WireGuard in", "detail": f"Inbound IPv6 UDP {WG_PORT} → ANY",
         "fix": None, "fix_label": "Add the rule"},
        {"id": "wg-on", "level": "ok", "title": "WireGuard server is running", "detail": f"UDP {WG_PORT}, {len(_wg_peers())} device(s)",
         "fix": None, "fix_label": "Restart it"},
        {"id": "ddns-name", "level": "ok", "title": "DDNS name points at the router", "detail": f"{DDNS} → {TP_WAN_V6} (AAAA only)",
         "fix": None, "fix_label": None},
    ]
    for p in _wg_peers():
        checks.append({"id": "dev-" + _hex_id("wgpeer|" + p["name"]), "level": "ok", "title": f"{p['name']}: config up to date",
                       "detail": f"Issued {_fmt(_issued(p['name']), '%d %b %H:%M')} with endpoint {ENDPOINT}", "fix": None, "fix_label": None})
    checks.append({"id": "wg-sessions", "level": "ok" if conn else "info",
                   "title": f"{len(conn)} device(s) connected right now" if conn else "No device connected right now",
                   "detail": ", ".join(c["user"] for c in conn) if conn else
                   "If a phone can't connect while every check above is OK: make sure it uses mobile data with IPv6 and the tunnel from the latest QR.",
                   "fix": None, "fix_label": None})
    return {"t": t, "status": "ok", "problems": 0, "endpoint": ENDPOINT, "checks": checks, "auto_repair": False}


def _security(now: float) -> dict:
    jio_wifi_n = sum(1 for d in _JIO if d["band"] and _online(d, now))
    pw_days = 12

    def f(router, tab, area, level, title, detail="", fix=None, acked=None, go=None):
        return {"router": router, "tab": tab, "area": area, "level": level, "title": title, "detail": detail, "fix": fix,
                "acked": acked, "key": f"{router}|{title}", "go": go}
    gc = next(d for d in _TP if d["name"] == "Game Console")
    rem = int(3600 - now % 3600)
    lease = f"{rem // 3600:02d}:{rem % 3600 // 60:02d}:{rem % 60:02d}"
    findings = [
        f("tplink", "", "exposure", "ok", "Remote management off", "The admin page is reachable from the home network only."),
        f("tplink", "tplink", "exposure", "warn", "UPnP on", "Devices can open ports on the router by themselves - 1 open right now.",
          {"id": "tp-upnp-off", "label": "Turn off", "undo": False,
           "confirm": "Devices will no longer open ports by themselves. Some game consoles and video-call apps use UPnP for the best "
                      "connection; they still work, sometimes with a 'strict NAT' warning."}, 1796500000.0),
        f("tplink", "tplink", "exposure", "warn", "UPnP opening: Game Console", f"UDP 3074 → {gc['ip']}:3074"),
        f("tplink", "", "exposure", "ok", "DMZ off", "No device takes all inbound traffic."),
        f("tplink", "tplink", "exposure", "ok", "Port forwarding: Media-Server off", "Defined but not opening 32400."),
        f("tplink", "", "exposure", "ok", "Ping from the internet ignored", "The router stays silent to pings from outside."),
        f("tplink", "", "exposure", "ok", "SPI firewall on", "Unrequested inbound traffic is dropped."),
        f("tplink", "", "wifi", "ok", "WPS is off", "", {"id": "tp-wps-on", "label": "Turn on", "undo": True,
                                                          "confirm": "The router's WPS button and PIN pairing will work again."}),
        f("tplink", "tplink", "wifi", "ok", "Wi-Fi password (2.4G): strength 88/100", "The router rates it strong."),
        f("tplink", "tplink", "wifi", "ok", "Wi-Fi password (5G): strength 88/100", "The router rates it strong."),
        f("tplink", "tplink", "wifi", "info", "Guest Wi-Fi on", "HomeNet-Guest (2.4 GHz) - its password strength is 71/100."),
        f("tplink", "tplink", "wifi", "ok", "Guests kept off your home network",
          f"Guest Wi-Fi reaches the internet only, not your devices or {VOLUME}.",
          {"id": "tp-guest-access-on", "label": "Allow", "undo": True,
           "confirm": "Guests will be able to reach your computers, printers and the USB share."}),
        f("tplink", "tplink", "exposure", "ok", "USB share needs a password", f"{VOLUME}: only the share accounts can open it."),
        f("tplink", "", "wifi", "ok", "IoT isolation on", "Smart devices on the IoT network can't reach your computers and phones."),
        f("tplink", "", "firmware", "info", f"Firmware {TP_FIRMWARE}", "Automatic updates are off - check Firmware Update on the router now and then."),
        f("tplink", "", "firmware", "info", "Scheduled reboot", "Every week (Sun) at 03:00."),
        f("jio", "jio", "exposure", "ok", "DMZ (IPv4) off"),
        f("jio", "jio", "exposure", "ok", "DMZ (IPv6) off"),
        f("jio", "jio", "exposure", "ok", "UPnP off"),
        f("jio", "jio", "exposure", "ok", "Ping from the internet ignored"),
        f("jio", "jio", "exposure", "ok", "Attack filters all on"),
        f("jio", "jio", "wifi", "info", "Jio Gateway Wi-Fi on",
          f"A second Wi-Fi network next to the TP-Link Router's. Devices on it are outside the TP-Link Router's protection - "
          f"{jio_wifi_n} connected now.",
          {"id": "jio-wifi-off", "label": "Turn off", "undo": True,
           "confirm": f"All of the Jio Gateway's Wi-Fi networks go off. {jio_wifi_n} device(s) on them lose their connection - "
                      "connect them to the TP-Link Router's Wi-Fi first. Wired devices are not affected."}, 1796400000.0),
        f("jio", "firewall", "exposure", "info", "IPv6 inbound allowed: WireGuard", "to ANY from ANY", None, 1796400100.0),
        f("jio", "", "firmware", "info", f"Firmware {JIO_FIRMWARE}", "Jio updates the gateway itself."),
        f("tplink", "settings", "admin", "ok", f"TP-Link Router admin password changed {pw_days} days ago",
          f"Next change due in {45 - pw_days} days (policy: every 45 days)."),
        f("jio", "settings", "admin", "bad", "Jio Gateway admin password overdue by 3 days",
          "Last changed 48 days ago. Your policy is a new password every 45 days.", go={"kind": "password", "router": "jio", "label": "Change Now"}),
    ]
    tp = {
        "checkup": {"DMZ": "safe", "UPnP": "unsafe", "WPS": "safe", "firmwareVer": "safe", "guestNetwork": "safe", "pingViaWAN": "safe",
                    "portForwarding": "safe", "portTrigger": "safe", "viewPageViaWAN": "safe"},
        "dmz": False, "dmz_host": "",
        "firmware": {"auto_time": "3", "auto_upgrade": False, "hardware": "Archer BE400 v1.0", "model": "Archer BE400", "version": TP_FIRMWARE},
        "guest_access": False,
        "guest_password": [{"band": "2.4G", "enabled": True, "encryption": "safe", "score": 71},
                           {"band": "5G", "enabled": False, "encryption": "safe", "score": 71}],
        "guest_wifi_on": True, "iot_isolation": True, "ipv6_openings": [],
        "port_forwards": [{"index": 0, "name": "Media-Server", "ip": f"{TP_LAN}.10", "external_port": "32400", "internal_port": "32400",
                           "protocol": "TCP", "enabled": False}],
        "port_triggers": [],
        "reboot_schedule": {"cycle": "week", "day": "Sun", "enabled": True, "time": "03:00"},
        "remote_address": f"https://{TP_WAN_IP}:443", "remote_admin": False, "secure_sharing": True, "shares": [VOLUME],
        "spi_firewall": True, "upnp": True,
        "upnp_mappings": [{"external_port": "3074", "internal_port": "3074", "ipaddr": gc["ip"], "leasetime": lease,
                           "name": "Game Console", "protocol": "UDP"}],
        "wan_ping": False,
        "wifi_password": [{"band": "2.4G", "enabled": True, "encryption": "safe", "score": 88},
                          {"band": "5G", "enabled": True, "encryption": "safe", "score": 88}],
    }
    return {"findings": findings, "tp": tp, "tp_error": None, "jio_complete": True, "jio_error": None, "t": now}


# ---- WireGuard watchdog ---------------------------------------------------------------------------------------------
def _watchdog(now: float) -> dict:
    every, anchor = 3 * 3600, 1796000000 + 1432
    last_t = anchor + math.floor((now - anchor) / every) * every
    hist = []
    for k in range(12):
        t = last_t - k * every
        back = 6 + int(_u(_seed("wd"), int(t)) * 6)
        waited = 0 if _u(_seed("wdw"), int(t)) < .8 else int(60 + _u(_seed("wdw2"), int(t)) * 600)
        hist.append({"t": float(t), "how": "auto", "ok": True, "back": back, "waited": waited, "steps": [
            {"name": "WireGuard server off", "ok": True, "detail": ""},
            {"name": "WireGuard server on", "ok": True, "detail": f"interface back in {back} s"},
            {"name": "Jio IPv6 rule off and on", "ok": True, "detail": "Jio rule refreshed"},
            {"name": "Remote access confirmed", "ok": True, "detail": "Jio IPv6, router IPv6, Jio rule and WireGuard server all OK"}]})
    return {"enabled": True, "hours": 3, "jio_rule": True, "history": hist, "last": hist[0], "next": float(last_t + every),
            "waiting_since": None, "waiting_for": "", "busy": False, "step": "", "connected": _wg_connected(now)}


# ---- SecureDNS (AdGuard Home) ------------------------------------------------------------------------------------------
_AG = [{"id": "d1a7c3e9", "name": "Home DNS 1", "url": f"https://{DNS1}", "share": .58, "ms": 4.1, "version": "v0.107.57"},
       {"id": "5b2f80c4", "name": "Home DNS 2", "url": f"https://{DNS2}", "share": .42, "ms": 6.8, "version": "v0.107.57"}]
_UPSTREAM = "https://dns-upstream.example:443/dns-query"
_MS = {"name": "Microsoft Services", "category": "Misc", "url": "http://www.microsoft.com/"}
_GOOG = {"name": "Google", "category": "Advertising", "url": "https://www.google.com/"}
_META = {"name": "Facebook", "category": "Social media", "url": "https://www.facebook.com/"}
# (domain, kind, tracker); kind: ok, block, allow, svc (blocked service), nx, sb (Safe Browsing)
_DOMAINS = {
    "tv": [("www.youtube.com", "ok", None), ("rr4.googlevideo.com", "ok", None), ("i.ytimg.com", "ok", None),
           ("www.netflix.com", "ok", None), ("ipv4-c051.nflxvideo.net", "ok", None), ("api-global.netflix.com", "ok", None),
           ("atv-ext.primevideo.com", "ok", None), ("www.hotstar.com", "ok", None), ("securepubads.g.doubleclick.net", "block", _GOOG)],
    "work": [("teams.microsoft.com", "ok", None), ("outlook.office.com", "ok", None), ("login.live.com", "ok", None),
             ("zoom.us", "ok", None), ("www.google.com", "ok", None), ("ctldl.windowsupdate.com", "ok", None),
             ("mobile.events.data.microsoft.com", "block", _MS), ("browser.events.data.microsoft.com", "block", _MS),
             ("s3.amazonaws.com", "ok", None), ("api.github.example", "ok", None)],
    "phone": [("g.whatsapp.net", "ok", None), ("graph.instagram.com", "ok", None), ("i.instagram.com", "ok", None),
              ("scontent.fbcdn.net", "ok", None), ("www.google.com", "ok", None), ("open.spotify.com", "ok", None),
              ("app-measurement.com", "block", _GOOG), ("graph.facebook.com", "block", _META), ("gateway.icloud.com", "ok", None),
              ("www.tiktok.com", "svc", None)],
    "kid": [("www.youtube.com", "ok", None), ("www.roblox.com", "ok", None), ("www.khanacademy.org", "ok", None),
            ("pagead2.googlesyndication.com", "block", _GOOG), ("i.ytimg.com", "ok", None), ("www.tiktok.com", "svc", None)],
    "gaming": [("psn-rsc.playstation.net", "ok", None), ("store.steampowered.com", "ok", None), ("www.twitch.tv", "ok", None),
               ("discord.com", "ok", None), ("www.roblox.com", "ok", None)],
    "iot": [("time.cloudflare.com", "ok", None), ("connectivitycheck.gstatic.com", "ok", None), ("device-api.vendor.example", "ok", None),
            ("telemetry.vendor.example", "block", None)],
    "camera": [("cam-relay.vendor.example", "ok", None), ("time.cloudflare.com", "ok", None)],
    "speaker": [("audio-ak.scdn.co", "ok", None), ("spclient.spotify.com", "ok", None), ("alexa.amazon.com", "ok", None)],
    "nas": [("s3.amazonaws.com", "ok", None), ("backup-api.vendor.example", "ok", None), ("time.cloudflare.com", "ok", None)],
    "any": [("www.google.com", "ok", None), ("time.apple.com", "ok", None), ("ad.doubleclick.net", "block", _GOOG),
            (DNS1, "allow", None), (DDNS, "allow", None), ("wpad.home.example", "nx", None), ("free-prizes.example", "sb", None),
            ("en.wikipedia.org", "ok", None), ("www.amazon.com", "ok", None), ("cloudflare.com", "ok", None)],
}
_DOM_GROUP = {"work": "work", "tv": "tv", "tv2": "tv", "kid": "kid", "teen": "phone", "phone": "phone", "gaming": "gaming",
              "nas": "nas", "speaker": "speaker", "camera": "camera", "iot": "iot"}
_DNS_CHATTER = {"iot": .12, "camera": .2, "speaker": .3, "nas": .3}     # how many lookups a device makes, relatively
_STATUSES = {
    "processed": ["NotFilteredNotFound", "NotFilteredError"],
    "allowed": ["NotFilteredWhiteList"],
    "blocked": ["FilteredBlackList", "FilteredInvalid", "FilteredBlockedService", "FilteredSafeBrowsing", "FilteredParental"],
    "rewritten": ["Rewrite", "RewriteEtcHosts", "RewriteRule", "FilteredSafeSearch"],
}
_REASONS = {
    "filtered": ["FilteredBlackList", "FilteredInvalid"], "services": ["FilteredBlockedService"],
    "threats": ["FilteredSafeBrowsing"], "parental": ["FilteredParental"],
    "rewritten": ["Rewrite", "RewriteEtcHosts", "RewriteRule"], "safesearch": ["FilteredSafeSearch"],
}
_BLOCKED = {"FilteredBlackList", "FilteredInvalid", "FilteredBlockedService", "FilteredSafeBrowsing", "FilteredParental"}


def _qps(t: float) -> float:
    """DNS queries a second for the whole home."""
    return 0.25 + 1.55 * _curve("dns", _hod(t)) * (0.8 + 0.4 * _smooth(_seed("qps"), t, 300.0))


def _doc_v4(name: str) -> str:
    h = _seed("a", name)
    return f"{('192.0.2', '198.51.100', '203.0.113')[h % 3]}.{h // 3 % 250 + 3}"


def _doc_v6(name: str) -> str:
    h = hashlib.blake2b(f"aaaa|{name}".encode(), digest_size=6).hexdigest()
    return f"2001:db8:{h[:4]}:{h[4:8]}::{h[8:]}"


def _ql_slot(si: int, k: int) -> list:
    """The queries server si answered in second k."""
    srv = _AG[si]
    s = _seed("ql", srv["id"])
    lam = _qps(k) * srv["share"]
    n = int(lam + _u(s, k))
    if _u(s + 1, k // 6) < .05 and k % 6 == 2:
        n += 2 + int(_u(s + 2, k) * 4)                     # a page load: a burst of lookups
    out = []
    for j in range(n):
        q = k * 16 + j
        t = k + _u(s + 3, q)
        weights = [(d, max(.02, _curve(d["prof"], _hod(t))) * _DNS_CHATTER.get(d["prof"], 1.0)) for d in _TP if _online(d, t)]
        d = _pick(s + 4, q, weights) if weights else _TP[0]
        own = _DOMAINS[_DOM_GROUP[d["prof"]]]
        grp = own if d["prof"] in _DNS_CHATTER or _u(s + 5, q) < .72 else _DOMAINS["any"]
        dom, kind, tracker = _pick(s + 6, q, [(x, 1.0) for x in grp])
        if kind == "sb" and _u(s + 7, q) > .03:
            dom, kind, tracker = "www.google.com", "ok", None
        out.append(_ql_item(srv, d, t, dom, kind, tracker, s, q))
    return out


def _ql_item(srv, d, t, dom, kind, tracker, s, q) -> dict:
    qtype = "AAAA" if _u(s + 8, q) < .3 else "HTTPS" if _u(s + 9, q) < .08 else "A"
    cached = kind == "ok" and _u(s + 10, q) < .45
    reason, status, rules, answer, original, service = "NotFilteredNotFound", "NOERROR", [], [], [], ""
    if kind in ("block", "svc", "sb"):
        reason = {"block": "FilteredBlackList", "svc": "FilteredBlockedService", "sb": "FilteredSafeBrowsing"}[kind]
        if kind == "block":
            rules = [{"text": f"||{dom}^", "list": "AdGuard DNS filter"}]
        if kind == "svc":
            service = "tiktok"
            rules = [{"text": "||tiktok.com^", "list": ""}]
        answer = [{"type": "A", "value": "0.0.0.0", "ttl": 10}] if qtype == "A" else [{"type": "AAAA", "value": "::", "ttl": 10}] if qtype == "AAAA" else []
    elif kind == "allow":
        reason = "NotFilteredWhiteList"
        rules = [{"text": "@@||home.example^$important", "list": "Custom filtering rules"}]
    elif kind == "nx":
        status = "NXDOMAIN"
    if kind in ("ok", "allow") and qtype != "HTTPS":
        answer = [{"type": qtype, "value": _doc_v4(dom) if qtype == "A" else _doc_v6(dom), "ttl": 60 + int(_u(s + 11, q) * 240)}]
        if kind == "ok" and not cached and _u(s + 13, q) < .3:       # served through a CDN: the CNAME chain AdGuard saw
            original = [{"type": "CNAME", "value": f"edge-{int(_u(s + 14, q) * 90) + 10}.cdn.example.", "ttl": 30}] + answer
    blocked = reason in _BLOCKED
    elapsed = 0.1 + _u(s + 12, q) * .3 if cached or blocked else 6 + _u(s + 12, q) * 38
    return {"t": t, "server": srv["name"], "domain": dom, "type": qtype, "client": d["ip"], "client_name": d["name"],
            "client_id": "", "reason": reason, "blocked": blocked, "service": service, "rules": rules, "status": status,
            "elapsed": _r(elapsed), "upstream": "" if cached or blocked else _UPSTREAM, "proto": "", "cached": cached,
            "answer": answer, "original": original, "dnssec": False, "ecs": "", "qclass": "IN", "puny": "", "whois": {},
            "disallowed": False, "disallowed_rule": "", "tracker": tracker}


def _ag_pick(sel: str) -> list:
    if sel in ("", "all"):
        return [0, 1]
    got = [i for i, s in enumerate(_AG) if s["id"] == sel]
    return got or [0, 1]


def _ql_matcher(servers: list, a: dict):
    one = _AG[servers[0]]["name"] if a.get("server", "all") not in ("", "all") and len(servers) == 1 else None
    want = None
    for chosen, table in ((a.get("status", "all"), _STATUSES), (a.get("reason", "all"), _REASONS)):
        if chosen in table:
            rs = set(table[chosen])
            want = rs if want is None else want & rs
    s = (a.get("search") or "").strip().lower()[:200]

    def ok(i: dict) -> bool:
        if one and i["server"] != one:
            return False
        if want is not None and i["reason"] not in want:
            return False
        if s and not any(s in str(i.get(k) or "").lower() for k in ("domain", "client", "client_name", "client_id")):
            return False
        return True
    return ok


def _querylog(a: dict, now: float) -> dict:
    try:
        limit = min(200, max(10, int(a.get("limit", 60) or 60)))
    except ValueError:
        limit = 60
    servers = _ag_pick(a.get("server", "all"))
    ok = _ql_matcher(servers, a)
    items, k = [], int(now)
    stop = k - 1800                                         # a search that matches little looks back 30 minutes
    while len(items) < limit and k > stop:
        for si in servers:
            items.extend(i for i in _ql_slot(si, k) if i["t"] <= now and ok(i))
        k -= 1
    items.sort(key=lambda i: -i["t"])
    return {"items": items[:limit], "errors": [], "t": now}


def _ag_hourly(si: int, now: float) -> tuple:
    """Last 24 hours, oldest first: (queries, blocked, safebrowsing) per hour for server si."""
    srv = _AG[si]
    s = _seed("agh", srv["id"])
    h_now = int((now + TZ_OFF) // 3600)
    q, b, sb = [], [], []
    for h in range(h_now - 23, h_now + 1):
        t0 = h * 3600 - TZ_OFF
        frac = min(1.0, (now - t0) / 3600)
        n = int((0.25 + 1.55 * _curve("dns", _hod(t0 + 1800))) * 3600 * srv["share"] * (0.85 + 0.3 * _u(s, h)) * frac)
        q.append(n)
        b.append(int(n * (0.17 + 0.08 * _u(s + 1, h))))
        sb.append(1 if _u(s + 2, h) < .04 * frac else 0)
    return q, b, sb


def _ag_tops(n_q: int, n_b: int, si: int) -> dict:
    s = _seed("agtop", si)
    queried = ["www.google.com", "g.whatsapp.net", "www.youtube.com", "i.instagram.com", "teams.microsoft.com",
               "rr4.googlevideo.com", "api-global.netflix.com", "time.cloudflare.com", "connectivitycheck.gstatic.com"]
    blocked = ["mobile.events.data.microsoft.com", "app-measurement.com", "securepubads.g.doubleclick.net", "graph.facebook.com",
               "ad.doubleclick.net", "browser.events.data.microsoft.com", "pagead2.googlesyndication.com", "telemetry.vendor.example"]
    clients = sorted(_TP, key=lambda d: -(d["down"] * sum(_CURVES[d["prof"]])))[:8]

    def spread(names, total, key):
        w = [(1 / (i + 1.6)) * (0.8 + 0.4 * _u(s + key, i)) for i in range(len(names))]
        tw = sum(w)
        return [{nm: int(total * x / tw * 0.6)} for nm, x in zip(names, w)]
    return {"top_queried_domains": spread(queried[:8], n_q, 1), "top_blocked_domains": spread(blocked, n_b, 2),
            "top_clients": spread([d["ip"] for d in clients], n_q, 3)}


def _ag_overview(a: dict, now: float) -> dict:
    chosen = set(_ag_pick(a.get("server", "all")))
    servers, parts = [], []
    for si, srv in enumerate(_AG):
        q, b, sb = _ag_hourly(si, now)
        st = {"num_dns_queries": sum(q), "num_blocked_filtering": sum(b), "num_replaced_safebrowsing": sum(sb),
              "num_replaced_safesearch": 0, "num_replaced_parental": 0,
              "avg_processing_time": (srv["ms"] + 0.6 * _smooth(_seed("agms", si), now, 120.0)) / 1000,
              "dns_queries": q, "blocked_filtering": b, "replaced_safebrowsing": sb, "replaced_parental": [0] * 24,
              "time_units": "hours", **_ag_tops(sum(q), sum(b), si)}
        servers.append({"id": srv["id"], "name": srv["name"], "error": None, "selected": si in chosen, "protection": True,
                        "running": True, "version": srv["version"], "paused_ms": 0, "queries": st["num_dns_queries"],
                        "blocked": st["num_blocked_filtering"], "avg_ms": _r(st["avg_processing_time"] * 1000)})
        if si in chosen:
            parts.append(st)
    return {"servers": servers, "stats": _merge_stats(parts), "t": now}


def _merge_stats(parts: list) -> dict:
    keys = ("num_dns_queries", "num_blocked_filtering", "num_replaced_safebrowsing", "num_replaced_safesearch", "num_replaced_parental")
    out: dict = {k: sum(int(p.get(k) or 0) for p in parts) for k in keys}
    q = out["num_dns_queries"] or 1
    out["avg_processing_ms"] = _r(sum(p["avg_processing_time"] * p["num_dns_queries"] for p in parts) / q * 1000)
    for k in ("dns_queries", "blocked_filtering", "replaced_safebrowsing", "replaced_parental"):
        out[k] = [sum(p[k][i] for p in parts) for i in range(24)]
    for k in ("top_blocked_domains", "top_clients", "top_queried_domains"):
        acc: dict = {}
        for p in parts:
            for entry in p[k]:
                for name, v in entry.items():
                    acc[name] = acc.get(name, 0) + v
        out[k] = sorted(([n, v] for n, v in acc.items()), key=lambda x: -x[1])[:8]
    out["time_units"] = "hours"
    return out


# ---- Speed Test -----------------------------------------------------------------------------------------------------
_ST_SERVERS = [
    {"id": "41021", "name": "Mumbai", "sponsor": "Demo Fibre", "country": "India", "host": "speedtest1.mum.isp.example:8080", "km": 3.4},
    {"id": "41022", "name": "Mumbai", "sponsor": "Metro Broadband", "country": "India", "host": "st.metro-bb.example:8080", "km": 6.1},
    {"id": "52310", "name": "Navi Mumbai", "sponsor": "Coastal Net", "country": "India", "host": "speed.coastal.example:8080", "km": 18.7},
    {"id": "52311", "name": "Thane", "sponsor": "Lakeview Telecom", "country": "India", "host": "ookla.lakeview.example:8080", "km": 21.2},
    {"id": "60877", "name": "Pune", "sponsor": "Deccan Fiber", "country": "India", "host": "speedtest.deccan.example:8080", "km": 118.5},
    {"id": "60890", "name": "Pune", "sponsor": "Western Lines", "country": "India", "host": "st1.westernlines.example:8080", "km": 121.9},
]
_PLAN = 300.0
_ST_SETTINGS = {"enabled": True, "every_min": 60, "minute": 0, "from": "00:00", "to": "23:59", "days": [0, 1, 2, 3, 4, 5, 6],
                "length": "thorough", "ookla_server": "auto", "plan_down": _PLAN, "plan_up": _PLAN, "skip_busy": True,
                "busy_mbps": 20.0, "keep_days": 30, "source": "alternate", "ookla_pin": None}


def _home_mbps(t: float) -> float:
    return sum(_rate(d, t)[0] for d in _TP if _online(d, t)) / 1e6


def _st_result(t0: float, rid: int, trigger: str) -> dict:
    s = _seed("st", int(t0))
    busy = _home_mbps(t0)
    cf = int(t0 // 3600) % 2 == 1                        # "alternate": speedtest.net and Cloudflare take turns
    base = {"id": rid, "provider": "cloudflare" if cf else "ookla", "trigger": trigger, "isp": None}
    if trigger == "schedule" and busy > _ST_SETTINGS["busy_mbps"]:
        return base | {"t": t0 + 1.2, "status": "skipped", "error": f"The home was using {int(busy)} Mbps (over {int(_ST_SETTINGS['busy_mbps'])})",
                       "down": None, "up": None, "ping": None, "jitter": None, "loaded": None, "secs": None, "bytes": None,
                       "km": None, "server": None, "server_id": None, "via": None}
    srv = ({"sponsor": "Cloudflare", "name": "Mumbai (BOM)", "id": "BOM", "km": None} if cf
           else _pick(s, 1, [(x, 6 if i == 0 else 3 if i < 2 else 1) for i, x in enumerate(_ST_SERVERS)]))
    evening = 0.12 * _curve("tv", _hod(t0))
    down = _PLAN * (0.97 - evening - 0.10 * _u(s, 2) - busy / _PLAN * 0.6) + (6 if _u(s, 3) < .5 else 0)
    if _u(s, 4) < .03:
        down *= 0.55                                     # now and then a slow run
    up = _PLAN * (0.965 - 0.05 * _u(s, 5) - evening * .3)
    secs = 20.4 + _u(s, 6) * 10.8
    if cf:
        down *= 0.97                                     # Cloudflare's edge reads a touch lower than a local server
    ping = 3.1 + _u(s, 7) * 5 + (srv["km"] or 4) / 40
    # now and then the router queues too much while the line is full: ping under load 12-26x idle (bufferbloat)
    loaded = ping * (12 + _u(s, 10) * 14) if _u(s, 11) < .12 else ping + 9 + _u(s, 9) * 24
    return base | {"t": t0 + secs + 2, "status": "ok", "error": None, "down": _r(down, 2), "up": _r(up, 2), "ping": _r(ping),
                   "jitter": _r(0.3 + _u(s, 8) * 2.4), "loaded": _r(loaded), "secs": _r(secs),
                   "bytes": int((down + up) * 1e6 / 8 * secs * 0.42), "km": srv["km"],
                   "server": f"{srv['sponsor']} · {srv['name']}", "server_id": srv["id"], "via": "IPv4",
                   "method": "https", **_st_curves(s, down, up)}


def _st_curves(s: int, down: float, up: float) -> dict:
    """Half-second speeds of the steady part of a thorough test (27 slices each way), around the result."""
    out = {}
    for k, v, o in (("down", down, 30), ("up", up, 90)):
        wobble = 0.03 + 0.09 * _u(s, o)                  # some tests hold steady, some wander
        dip = int(_u(s, o + 1) * 27) if _u(s, o + 2) < .3 else -1
        c = [v * (1 + wobble * (2 * _u(s, o + 3 + i) - 1)) * (0.7 if i == dip else 1) for i in range(27)]
        out[f"{k}_curve"], out[f"{k}_peak"] = [_r(x) for x in c], _r(max(c))
    return out


def _speedtest(a: dict, now: float) -> dict:
    try:
        days = min(max(float(a.get("days", 62) or 62), 0.5), 400)
    except ValueError:
        days = 62
    days = min(days, float(_ST_SETTINGS["keep_days"]))
    first_h = int((now - days * DAY + TZ_OFF) // 3600) + 1
    last_h = int((now + TZ_OFF) // 3600)
    out = []
    for h in range(first_h, last_h + 1):
        if h * 3600 - TZ_OFF + 3 > now:
            break
        out += [dict(r) for r in _st_hour(h) if r["t"] <= now]
    out.sort(key=lambda r: r["t"])
    return {"settings": dict(_ST_SETTINGS), "results": out, **_st_status(now), "t": now}


_ST_CACHE: dict = {}


def _st_hour(h: int) -> list:
    """The tests of local hour h: the scheduled one, and now and then a manual one (fixed, so kept once made)."""
    hit = _ST_CACHE.get(h)
    if hit is not None:
        return hit
    t0 = h * 3600 - TZ_OFF + 3
    out = [_st_result(t0, h - 400000, "schedule")]
    s = _seed("st-manual")
    if _u(s, h) < .03:
        out.append(_st_result(t0 + 600 + _u(s, h + 1) * 2400, h - 400000 + 500000, "manual"))
    if len(_ST_CACHE) > 1500:
        _ST_CACHE.clear()
    _ST_CACHE[h] = out
    return out


def _st_status(now: float) -> dict:
    return {"running": None, "next_t": float(math.floor((now + TZ_OFF) / 3600) * 3600 + 3600 - TZ_OFF)}


# ---- Parental Controls ----------------------------------------------------------------------------------------------
_PC_PROFILES = [
    {"id": "0", "name": "Kids", "age": 9, "cats": ["mature_content", "chat_messaging", "social", "online_shopping", "file_sharing"],
     "websites": ["tiktok.com"], "allowed": ["khanacademy.org", "wikipedia.org"], "bed": ("20:30", "07:00"), "allow_min": 120,
     "prof": "kid", "sites": [("www.youtube.com", 6), ("i.ytimg.com", 3), ("www.roblox.com", 4), ("www.khanacademy.org", 3),
                              ("en.wikipedia.org", 1), ("connectivitycheck.gstatic.com", 1)],
     "blocks": [("www.tiktok.com", "website"), ("www.instagram.com", "social"), ("discord.com", "chat_messaging"),
                ("www.amazon.com", "online_shopping")]},
    {"id": "1", "name": "Teen", "age": 15, "cats": ["mature_content", "online_shopping"], "websites": [], "allowed": [],
     "bed": ("23:00", "06:30"), "allow_min": 240, "prof": "teen",
     "sites": [("www.instagram.com", 5), ("www.youtube.com", 6), ("g.whatsapp.net", 2), ("open.spotify.com", 3),
               ("www.twitch.tv", 2), ("discord.com", 2), ("en.wikipedia.org", 1)],
     "blocks": [("www.amazon.com", "online_shopping")]},
    {"id": "2", "name": "Guests", "age": 18, "cats": ["mature_content"], "websites": [], "allowed": [],
     "bed": ("00:00", "06:00"), "allow_min": 0, "prof": "phone", "bedoff": True,
     "sites": [("www.instagram.com", 3), ("g.whatsapp.net", 2), ("www.youtube.com", 2), ("www.google.com", 1)], "blocks": []},
]


def _pc_today_min(p: dict, now: float) -> int:
    ds = _day_start(_day(now))
    mins = 0.0
    for h, f in _day_hours(_day(now), now):
        mins += 60 * f * min(1.0, _curve(p["prof"], _hod(h * 3600 - TZ_OFF + 1800)) * 1.1)
    if p["id"] == "2":
        g = next(d for d in _TP if d["name"] == "Guest Phone")
        on = [(a, b) for a, b in _presence(g, _day(now))]
        mins = sum(max(0.0, min(b, now) - max(a, ds)) for a, b in on) / 60 * 0.6
    cap = p["allow_min"] or 10 ** 6
    return int(min(mins, cap))


def _parental(now: float) -> dict:
    profiles = []
    for p in _PC_PROFILES:
        devs = [d for d in _TP if d["owner"] == p["id"]]
        profiles.append({"id": p["id"], "name": p["name"], "age": p["age"], "blocked": False,
                         "today_online_min": _pc_today_min(p, now), "devices": [d["mac"] for d in devs],
                         "device_count": len(devs), "online_count": sum(1 for d in devs if _online(d, now)),
                         "categories": list(p["cats"]), "websites": list(p["websites"]), "allowed": list(p["allowed"]),
                         "bedtime": {"on": not p.get("bedoff"), "mode": "everyday", "from": p["bed"][0], "to": p["bed"][1]}})
    return {"state": "free", "limits": {"profiles": 16, "active": 16, "devices": 32, "websites": 128, "allowed": 64},
            "profiles": profiles,
            "devices": [{"mac": d["mac"], "name": d["name"], "type": d["type"], "online": _online(d, now), "owner": d["owner"]}
                        for d in _TP]}


def _parental_guest(now: float) -> dict:
    """Parental Controls for the guest Wi-Fi as a demo visitor sees it: on, filling the Guests profile."""
    gp = next((d for d in _TP if d["name"] == "Guest Phone"), None)
    rows = [{"mac": gp["mac"], "name": gp["name"], "state": "in", "other": "", "added": now - 3 * 3600}] if gp else []
    rows.append({"mac": "8E:21:4B:00:5A:13", "name": "Visitor Laptop", "state": "adding", "other": "", "added": None})
    H = [(40, "ok", "Added Visitor Laptop (8E:21:4B:00:5A:13) to Guests - it joined the guest Wi-Fi"),
         (3 * 3600, "ok", "Added Guest Phone to Guests - it joined the guest Wi-Fi"),
         (26 * 3600, "info", "Kids Tablet is on the guest Wi-Fi but already in Kids - left there"),
         (3 * 86400, "ok", "Removed Old Visitor Phone from Guests - not on the guest Wi-Fi for 14 days"),
         (21 * 86400, "info", "Switched on: everyone on the guest Wi-Fi goes into Guests; devices not seen for 14 days are removed")]
    away = [{"mac": "5A:90:12:C4:07:3E", "name": "Grandma's Tablet", "last": now - 5 * 3600, "in": True, "other": ""},
            {"mac": "AE:33:71:0B:9D:52", "name": "Plumber Phone", "last": now - 2 * 86400, "in": True, "other": ""},
            {"mac": "7C:14:E8:61:2A:F0", "name": "Kids Tablet", "last": now - 26 * 3600, "in": False, "other": "Kids"}]
    return {"on": True, "profile": "2", "profile_name": "Guests", "keep_days": 14, "guests": rows, "away": away, "kept": len(rows) + 2,
            "history": [{"t": now - a, "level": lv, "text": tx} for a, lv, tx in H], "every": 20}


def _parental_follow(now: float) -> dict:
    """Parental Controls > Follow by Name as a demo visitor sees it: a tablet came back with a new private address."""
    H = [(9 * 60, "ok", "Removed Kids Tablet's old 5G address 7C:14:E8:61:2A:F0 from Kids - on 5G Wi-Fi it now uses 9A:3D:52:E0:14:6B (offline 10 min)"),
         (19 * 60, "ok", "Kids Tablet came back with a new private address 9A:3D:52:E0:14:6B on 5G Wi-Fi - added it to Kids, like 7C:14:E8:61:2A:F0"),
         (2 * 86400, "ok", "Teen Phone came back with a new private address 6E:81:0C:3F:A2:D7 on 2.4G Wi-Fi - added it to Teen, like 5E:22:91:B0:7C:44"),
         (9 * 86400, "info", "Switched on: devices that come back with a new private address join their profile again")]
    return {"on": True, "history": [{"t": now - a, "level": lv, "text": tx} for a, lv, tx in H], "waiting": {}, "aps": {}}


def _parental_details(oid: str, now: float):
    p = next((x for x in _PC_PROFILES if x["id"] == oid), None)
    if p is None:
        return {"id": oid, "online_min": 0, "allow_min": 0, "visited": [], "blocked": [], "errors": []}
    used = _pc_today_min(p, now)
    s = _seed("pc", p["id"], _day(now))
    tw = sum(w for _, w in p["sites"])
    visited = []
    for i, (url, w) in enumerate(p["sites"]):
        m = int(used * w / tw * (0.7 + 0.6 * _u(s, i)))
        if m or used:
            visited.append({"url": url, "minutes": m, "count": max(1, int(m * (1.5 + _u(s, i + 50) * 3))), "blocked": False})
    blocked = []
    ds = _day_start(_day(now))
    for i, (url, cat) in enumerate(p["blocks"]):
        for j in range(1 + int(_u(s, 100 + i) * 3)):
            at = ds + (9 + _u(s, 200 + i * 7 + j) * 13) * 3600
            if at <= now and used:
                blocked.append({"url": url, "at": int(at), "category": cat, "blocked": True})
    blocked.sort(key=lambda x: -x["at"])
    return {"id": p["id"], "online_min": used, "allow_min": p["allow_min"], "visited": visited, "blocked": blocked, "errors": []}


# ---- VPN Merge ------------------------------------------------------------------------------------------------------
def _vpn_fields(p: dict) -> dict:
    f = {"key": p["key"], "des": p["name"], "type": p["type"], "enable": "on" if p["on"] else "off", "server": p["server"],
         "kill_switch": "on"}
    if p["type"] == "wireguard":
        f |= {"nat": True, "nat_ipv6": True, "address": p["addr"], "wg_dns": "10.64.0.1", "mtu": "1420",
              "public_key": _wg_key("vpn|" + p["id"]), "allowed_ips": "0.0.0.0/0", "endpoint_address": p["server"],
              "endpoint_port": p["port"], "persistent_keepalive": "25"}
    else:
        f |= {"username": "demo-" + p["id"], "manual": False, "proto": "udp"}
    return f


def _vpn(now: float) -> dict:
    s = _sample(_grid(now))
    profiles = []
    for i, p in enumerate(_VPN_PROFILES):
        dn, up, st = s["vpn"][p["key"]]
        profiles.append({"key": p["key"], "index": i, "name": p["name"], "type": p["type"],
                         "type_label": "WireGuard" if p["type"] == "wireguard" else "OpenVPN", "enabled": p["on"], "status": st,
                         "server": p["server"], "port": p["port"], "kill_switch": True, "up_bps": up, "down_bps": dn,
                         "vendor": "manual", "fields": _vpn_fields(p),
                         "has": ["preshared_key", "private_key"] if p["type"] == "wireguard" else ["password"]})
    by_id = {p["id"]: p for p in _VPN_PROFILES}
    assigned = []
    for d in _TP:
        if d.get("vpn"):
            p = by_id[d["vpn"]]
            assigned.append({"index": len(assigned), "mac": d["mac"], "raw_mac": d["mac"], "name": d["name"], "type": d["type"],
                             "enabled": p["on"], "server_key": p["key"], "server_name": p["name"], "stale": False})
    cands = [{"mac": d["mac"], "raw_mac": _dash(d["mac"]), "name": d["name"], "type": d["type"], "online": _online(d, now), "ip": d["ip"]}
             for d in _TP]
    # Follow Devices by Name: Work Phone uses one private address on 5G (now) and one on 2.4G (kept); an older 5G
    # address it no longer uses waits to be removed
    wp = next(a for a in assigned if a["name"] == "Work Phone")
    for old in (_VF_OLD, _VF_RETIRED):
        assigned.insert(assigned.index(wp) + 1, wp | {"mac": old, "raw_mac": old, "index": 0})
        cands.append({"mac": old, "raw_mac": _dash(old), "name": "Work Phone", "type": "Mobile", "online": False, "ip": ""})
    for i, a in enumerate(assigned):
        a["index"] = i
    return {"enabled": True, "mode": "custom", "mode_server_key": "", "mode_server_des": "", "profiles": profiles,
            "assigned": assigned, "candidates": cands}


_VF_OLD = _mac_for("Work Phone|before")      # Work Phone's 2.4G private address, kept while it uses 5G
_VF_RETIRED = _mac_for("Work Phone|old-5g")   # an older 5G address it no longer uses, waiting to be removed
_VF_OLDER = _mac_for("Work Phone|long-ago")   # the one before that, already removed


def _vpn_speeds(now: float) -> dict:
    s = _sample(_grid(now))
    return {"profiles": [{"key": p["key"], "name": p["name"], "status": s["vpn"][p["key"]][2], "enabled": p["on"],
                          "up_bps": s["vpn"][p["key"]][1], "down_bps": s["vpn"][p["key"]][0]} for p in _VPN_PROFILES], "t": now}


# ---- Storage --------------------------------------------------------------------------------------------------------
def _scan_t(now: float) -> int:
    d = _day(now)
    for k in range(8):
        if _weekday(d - k) == 2:                     # weekly scan, Wednesdays 04:10
            t = _day_start(d - k) + 4 * 3600 + 600
            if t <= now:
                return int(t)
    return int(now - 3 * DAY)


def _scan_timeline(t: int) -> list:
    disk = "SanDisk Extreme (932 GB)"
    return [{"t": t, "text": f"Scan task of {disk} created."}, {"t": t + 9, "text": f"Scanning partition {VOLUME}(sda1)"},
            {"t": t + 131, "text": f"Partition {VOLUME}(sda1) scan completed, status: healthy."},
            {"t": t + 133, "text": f"All partitions scan finished, {disk} all partitions are healthy."}]


def _storage(now: float) -> dict:
    used = _disk_used(now)
    free = _DISK_CAP - used
    boot = _last_reboot(now) + 70
    st = _scan_t(now)
    log = []
    for i, (msg, lvl) in enumerate((("Samba start", "NOTICE"), ("ProFTPd start", "NOTICE"), ("MiniDLNA start", "NOTICE"),
                                    ("Disk sda mounted", "INFO"), ("Partition sda1 checked", "INFO"))):
        log.append({"time": _fmt(boot + 5 - i), "type": "USBSHARE", "level": lvl, "message": f"[1203] {msg}"})
    for k in range(1, 4):
        t = st - k * 7 * DAY
        log.append({"time": _fmt(t), "type": "USBSHARE", "level": "INFO", "message": "[877] Disk health scan finished, healthy"})
    part = {"uuid": DISK_UUID, "volume": f"{VOLUME}(sda1)", "enabled": True, "capacity": _DISK_CAP, "used": used, "free": free,
            "capacity_text": _gb(_DISK_CAP), "used_text": _gb(used), "free_text": _gb(free)}
    return {
        "server": "share", "secure_sharing": True, "media_sharing": True,
        "accounts": [{"username": "admin", "role": "admin", "permission": "read & write"},
                     {"username": "family", "role": "visitor", "permission": "read only"}],
        "disks": [{"name": "SanDisk Extreme (932 GB)", "serial": DISK_SERIAL, "scan_frequency": "weekly", "partitions": [part]}],
        "folders": _storage_folders(),
        "services": _storage_services(),
        "format": {"running": False, "state": "success", "types": ["exFAT", "NTFS", "HFS+", "EXT4", "BTRFS", "FAT"]},
        "scan": {"frequency": "weekly", "running": False, "state": "success",
                 "history": [{"disk": "SanDisk Extreme (932 GB)", "healthy": True, "t": st - k * 7 * DAY} for k in range(3)],
                 "timeline": _scan_timeline(st)},
        "time_machine": {"enabled": False, "uuid": "", "label": "", "capacity": 0, "free": 0, "limit": 0,
                         "partitions": [{"uuid": DISK_UUID, "label": VOLUME, "capacity": _DISK_CAP, "free": free}]},
        "log": log,
    }


def _storage_tree(a: dict) -> dict:
    uuid_, path = a.get("uuid", ""), a.get("path", "")
    if uuid_ != DISK_UUID:
        return {"name": "", "path": "", "folders": []}
    if path in ("", VOLUME):
        names = ["Media", "Backups", "Documents", "Photos", "Music"]
        return {"name": VOLUME, "path": VOLUME, "folders": [{"name": n, "path": f"{VOLUME}/{n}"} for n in names]}
    sub = {f"{VOLUME}/Media": ["Movies", "Shows", "Home Videos"], f"{VOLUME}/Backups": ["Study Laptop", "Office PC"],
           f"{VOLUME}/Photos": ["2025", "2026"]}.get(path, [])
    return {"name": path.rsplit("/", 1)[-1], "path": path, "folders": [{"name": n, "path": f"{path}/{n}"} for n in sub]}


# ---- activity, logs, metrics -----------------------------------------------------------------------------------------------
def _evn(t: float, i: int = 0) -> int:
    return int((t - 1790000000) * 10) + i


def _activity(now: float) -> dict:
    t0 = now - 7 * DAY
    ev = []
    roamers = [d for d in _TP + _JIO if d.get("roam")]
    for d in roamers:
        router = d["router"]
        label = "TP-Link Router" if router == "tplink" else "Jio Gateway"
        first = True
        for t, kind in _transitions(d, t0, now):
            if kind == "join":
                if first and d["name"] == "Guest Phone":
                    ev.append({"t": t, "kind": "new", "router": router, "title": f"New device on the {label}: {d['name']}",
                               "detail": f"{d['ip']} · {d['mac']}", "mac": d["mac"], "alert": True, "ack": True})
                else:
                    ev.append({"t": t, "kind": "join", "router": router, "title": f"{d['name']} joined",
                               "detail": f"{d['ip']} · {label}", "mac": d["mac"], "alert": False, "ack": True})
                first = False
            else:
                ev.append({"t": t, "kind": "leave", "router": router, "title": f"{d['name']} left",
                           "detail": f"{d['ip']} · {label}", "mac": d["mac"], "alert": False, "ack": True})
    # the weekly scheduled reboot
    rb = _last_reboot(now)
    while rb > t0:
        prev = _last_reboot(rb - 1)
        ev.append({"t": rb + 140, "kind": "network", "router": "tplink", "title": "TP-Link Router's internet connection restarted",
                   "detail": f"WAN connection up for 65 s (was {int((rb - prev) // 60)} min)", "mac": "", "alert": False, "ack": True})
        rb = prev
    # short fibre outages: the fibre link drops, comes back, and Jio hands out a new CGNAT address
    for a, b in _outages(t0, now):
        if a > now:
            continue
        ev.append({"t": a + 20, "kind": "network", "router": "jio", "title": "Fibre (GPON) state: O5 → O1",
                   "detail": "O5 is in service; anything else means the fibre link is down or re-registering.", "mac": "",
                   "alert": False, "ack": True})
        if b <= now:
            ev.append({"t": b + 15, "kind": "network", "router": "jio", "title": "Fibre (GPON) state: O1 → O5",
                       "detail": "O5 is in service; anything else means the fibre link is down or re-registering.", "mac": "",
                       "alert": False, "ack": True})
            w = _jio_wan_state(b + 1)
            ev.append({"t": b + 35, "kind": "network", "router": "jio", "title": f"Jio Gateway's IPv4 changed: {w['prev']} → {w['ip']}",
                       "detail": "", "mac": "", "alert": False, "ack": True})
    ev = [e for e in ev if t0 <= e["t"] <= now]
    ev.sort(key=lambda e: e["t"])
    for i, e in enumerate(ev):
        e["n"] = _evn(e["t"], i % 10)
    devices = []
    for d in _TP + _JIO:
        on = _online(d, now)
        last = now - 2 if on else max([t for t, k in _transitions(d, now - 9 * DAY, now) if k == "leave"] or [now - 9 * DAY])
        devices.append({"mac": d["mac"], "name": d["name"], "ip": d["ip"], "router": d["router"], "online": on,
                        "first": 1795400000 + _u(d["seed"], 77) * 20 * DAY, "last": last, "trusted": True})
    return {"events": ev[-1000:], "alerts": [], "devices": devices,
            "watching": {"tplink": now - (now % 5), "jio": now - (now % 20)}, "t": now}


def _activity_log(limit: int, now: float) -> list:
    out = []
    wd = _watchdog(now)
    for h in wd["history"]:
        steps = "; ".join(f"{s['name']} - {s['detail']}" for s in h["steps"][1:])
        out.append({"time": h["t"] + h["back"] + 12, "level": "ok", "router": "tplink", "action": "WireGuard watchdog",
                    "detail": f"restarted (auto): {steps}"})
    s = _seed("applog")
    for k in range(int(now // 3600) - 72, int(now // 3600) + 1):
        if _u(s, k) < .06:
            t = k * 3600 + _u(s, k + 1) * 3000
            if t + 7 <= now:
                out.append({"time": t, "level": "error", "router": "tplink", "action": "Live read failed",
                            "detail": "TP-Link session lost during sampling - reconnecting"})
                out.append({"time": t + 6.5, "level": "ok", "router": "tplink", "action": "Connection restored",
                            "detail": "reading again after 1 failed attempt(s)"})
    for r in _speedtest({"days": "3"}, now)["results"][-30:]:
        if r["trigger"] == "manual":
            out.append({"time": r["t"], "level": "ok" if r["status"] == "ok" else "info", "router": "app", "action": "Speed Test",
                        "detail": f"{r['down']} Mbps down, {r['up']} Mbps up, {r['ping']} ms"})
    for r in _firmware_log(now):           # the firmware events also go to the Activity Log
        names = {"jio": "Jio Gateway", "tplink": "TP-Link Router"}
        if r["kind"] == "changed":
            out.append({"time": r["time"], "level": "warn", "router": r["router"], "action": "Firmware changed",
                        "detail": f"{names[r['router']]}: {r['detail'][13:]} → {r['version']}. What changes over the next 7 days is kept in Logs › Firmware."})
        elif r["kind"] != "first":
            out.append({"time": r["time"], "level": "warn", "router": r["router"], "action": "Firmware", "detail": f"{r['version']}: {r['detail']}"})
    out = [e for e in out if e["time"] <= now]
    out.sort(key=lambda e: -e["time"])
    return out[:max(1, limit)]


def _system_log(now: float) -> list:
    out = []
    s = _seed("syslog")
    for k in range(60):
        t = now - k * 97 - _u(s, k) * 60
        d = _TP[int(_u(s, k + 100) * len(_TP))]
        kind = _pick(s, k + 200, [("dhcp", 5), ("wifi", 4), ("wg", 1), ("dns", 1)])
        if kind == "dhcp":
            row = ("DHCPD", "INFO", f"DHCPD sends ACK to {d['ip']}")
        elif kind == "wifi" and d["band"] != "Wired":
            row = ("WIRELESS", "INFO", f"{_dash(d['mac'])} associated on {d['band']}")
        elif kind == "wg":
            row = ("VPN", "NOTICE", "WireGuard peer handshake completed")
        else:
            row = ("DNS", "INFO", "DNS over TLS session to resolver re-established")
        out.append({"time": _fmt(t), "type": row[0], "level": row[1], "message": row[2]})
    return out


def _metrics(a: dict, now: float) -> dict:
    try:
        hours = min(24.0, max(1.0, float(a.get("hours", 24) or 24)))
    except ValueError:
        hours = 24.0
    start = now - hours * 3600
    tp, jio = [], []
    by_prof: dict = {}
    for d in _TP:
        by_prof[d["prof"]] = by_prof.get(d["prof"], 0.0) + d["down"]
    ms = _seed("mcpu")
    for tm in range(int(start // 60) * 60 + 60, int(now) + 1, 60):
        hod = _hod(tm)
        mean = sum(v * _curve(p, hod) * _daymod(p, tm) for p, v in by_prof.items())
        cpu, mem = _tp_load(tm, mean * (0.6 + 0.8 * _smooth(ms, tm, 300.0)))
        tp.append([tm, float(cpu), float(mem)])
    for tm in range(int(start // 300) * 300 + 300, int(now) + 1, 300):
        c, m = _jio_cpu(tm)
        jio.append([tm, c, m])
    return {"tplink": tp, "jio": jio, "hours": hours, "now": now}


def _jio_load(now: float) -> dict:
    t = now - (now % 30)
    cpu, mem = _jio_cpu(t)
    s = _seed("jload")
    user = _r(cpu * (0.25 + 0.1 * _u(s, int(t))), 0)
    io = _r(1 if _u(s + 1, int(t)) < .2 else 0, 0)
    data = {"cpu": cpu, "idle": _r(100 - cpu, 1), "io": io, "kernel": _r(max(0, cpu - user - io), 0), "user": user,
            "mem_used": mem, "mem_free": _r(100 - mem, 1)}
    hist = []
    for k in range(39, -1, -1):
        tk = t - k * 30
        c, m = _jio_cpu(tk)
        hist.append({"t": tk + 0.4, "cpu": c, "mem": m})
    return {"data": data, "t": t + 9.2, "history": hist, "running": False, "error": None}


# ---- endpoints ----------------------------------------------------------------------------------------------------------
def _mac_arg(v: str):
    m = (v or "").strip().upper().replace("-", ":")
    parts = m.split(":")
    if len(parts) != 6 or any(len(p) != 2 or any(c not in "0123456789ABCDEF" for c in p) for p in parts):
        return None
    return m


def _period_arg(v: str):
    return v if v in ("today", "week", "month") else None


def _ep_summary(a, now):
    return {"time": now, "timing": {"tplink": 4.6, "jio": 7.9}, "suggested_endpoint": ENDPOINT, "checks": _summary_checks(now),
            "tplink": _summary_tplink(now), "jio": _summary_jio(now)}


def _ep_live(a, now):
    try:
        since = float(a.get("since", 0) or 0)
        tr_since = float(a.get("traffic_since", 0) or 0)
    except ValueError:
        return 400, {"error": "since must be a number"}
    samples = _samples(since, now)
    last = _grid(now)
    clients = None
    if a.get("clients") == "1":
        try:
            window = int(a.get("window", 30) or 30)
            window = (window if window in (360, 1440) else min(60, max(10, window))) * 60
        except ValueError:
            window = 1800
        clients = [r | {"hist": _client_hist(_TP_BY_MAC[r["mac"].replace("-", ":")], last, window)} for r in _client_rows(last, now)]
    tr_t = now - (now % 30)
    traffic = (_traffic("today", now) | {"t": tr_t}) if tr_t > tr_since else None
    return {"samples": samples, "error": None, "every": 5, "rate": LIVE_STEP, "clients": clients, "clients_t": float(last),
            "traffic": traffic, "jio": {"alive": True, "last": now - (now % 60), "session": True}, "tplink": {"session": True},
            "remote": {"status": "ok", "problems": 0, "t": _remote_check(now)["t"]}}


def _ep_jio_live(a, now):
    t = now - (now % 20)
    return {"data": {"clients": _jio_client_rows(t), "lan_clients": _jio_lan_clients(t), "stats": _jio_stats(t), "wan": _jio_wan(t)},
            "t": t + 6.1, "running": False, "error": None, "every": 20}


def _ep_jio_clients(a, now):
    return {"clients": _jio_client_rows(now), "t": now, "access": _jio_access(), "tp_mac": TP_WAN_MAC,
            "tp_macs": sorted([TP_LAN_MAC, TP_WAN_MAC]), "tp_ips": sorted([TP_WAN_IP, TP_WAN_V6])}


def _ep_jio_details(a, now):
    up = now - _jio_boot(now)
    wifi = [{"ap": c["ap"], "connected": c["connected"], "mac": c["mac"], "security": "WPA2"}
            for c in _jio_client_rows(now) if c["link"] == "wifi"]
    return {"cached_at": now - (now % 300),
            "lan": {"dhcp4": "Enabled", "dhcp6": "Enabled", "dhcp_range": f"{JIO_LAN}.2 – {JIO_LAN}.254", "dhcp_relay": "Disabled",
                    "ipv4": f"{JIO_IP} / 255.255.255.0", "ipv6": [V6_PREFIX + "::1/64", "fe80::1c4e:72ff:fe90:3b1d/64"],
                    "lease_hours": "24", "mac": _mac_for("jio-lan").lower()},
            "security": {"dmz4": False, "dmz4_host": "", "dmz6": False, "dmz6_host": "", "upnp": False, "wan_ping": False,
                         "protections": {"DNS amplification": True, "Fraggle": True, "Ping of death": True, "Smurf": True}},
            "system": {"hardware": "0003", "model": "JCO4032", "uptime": _days_hms(up), "wifi_enabled": True},
            "time": {"now": datetime.fromtimestamp(now, TZ).strftime("%A, %B %d, %Y, %H:%M:%S (GMT +0530)"), "ntp": True,
                     "resync_min": "1440", "servers": ["ntp1.isp.example", "ntp2.isp.example"],
                     "zone": "(GMT+05:30) Bombay, Calcutta, Madras, Delhi"},
            "wifi_clients": wifi}


def _ep_jio_routing(a, now):
    w = _jio_wan_state(now)
    net = w["gw"].rsplit(".", 1)[0] + ".0"
    return {"mode": "nat", "t": now,
            "static4": [{"id": "route1", "name": "tplink-lan", "destination": f"{TP_LAN}.0", "mask": "255.255.255.0", "gateway": TP_WAN_IP,
                         "metric": "2", "network": "Local", "active": True}],
            "static6": [],
            "table4": [{"destination": "0.0.0.0", "gateway": w["gw"], "mask": "0.0.0.0", "flags": "UG", "metric": "0", "iface": "bdg1"},
                       {"destination": net, "gateway": "", "mask": "255.255.248.0", "flags": "U", "metric": "0", "iface": "bdg1"},
                       {"destination": "127.0.0.0", "gateway": "", "mask": "255.255.0.0", "flags": "U", "metric": "0", "iface": "lo"},
                       {"destination": f"{TP_LAN}.0", "gateway": TP_WAN_IP, "mask": "255.255.255.0", "flags": "UG", "metric": "2", "iface": "bdg2"},
                       {"destination": f"{JIO_LAN}.0", "gateway": "", "mask": "255.255.255.0", "flags": "U", "metric": "0", "iface": "bdg2"}],
            "table6": [{"destination": "::/96", "gateway": "", "iface": "sit0", "metric": "256", "proto": "kernel"},
                       {"destination": JIO_WAN_V6, "gateway": "", "iface": "bdg1", "metric": "256", "proto": "kernel"},
                       {"destination": V6_PREFIX + "::/64", "gateway": "", "iface": "bdg2", "metric": "256", "proto": "kernel"},
                       {"destination": "::/0", "gateway": "fe80::4a:1cff:fe00:1", "iface": "bdg1", "metric": "1024", "proto": "ra"}]}


def _ep_device(a, now):
    mac, period = _mac_arg(a.get("mac", "")), _period_arg(a.get("period", "today"))
    if not mac:
        return 400, {"error": "Not a MAC address"}
    if not period:
        return 400, {"error": "period must be today, week or month"}
    d = _TP_BY_MAC.get(mac)
    controls = {"online": bool(d and _online(d, now)), "limit_max_kbps": {"down": 2560000, "up": 2560000}, "limit_rules_max": 64}
    if controls["online"]:
        r = _client_row(d, now, now)
        limited = d["name"] == "Guest Phone"
        prio = {"Game Console": ("-1", 0), "Study Laptop": ("2", 7200 - int(now % 7200))}.get(d["name"])
        controls |= {"name": d["name"], "ip": d["ip"], "type": d["type"], "band": d["band"], "guest": d["guest"],
                     "host": d is HOST, "down_bps": r["down_bps"], "up_bps": r["up_bps"], "usage": r["usage"],
                     "online_s": r["online_s"], "signal": r["signal"], "link_tx_mbps": r["link_tx_mbps"], "link_rx_mbps": r["link_rx_mbps"],
                     "limit": {"on": limited, "down_kbps": 10240 if limited else -1, "up_kbps": 2048 if limited else -1},
                     "limits_in_use": 1,
                     "priority": {"on": bool(prio), "period": prio[0] if prio else "-1", "remain_s": prio[1] if prio else 0}}
    iso = _isolation()
    return {"mac": mac, "period": period, "controls": controls, "usage": _device_usage(d, period, now),
            "apps": _device_apps(d, period, now, False),
            "isolation": {"enabled": iso["enabled"], "isolated": any(x["mac"] == mac for x in iso["isolated"]),
                          "can": any(x["mac"] == mac for x in iso["candidates"]), "host": mac == iso["host_mac"]},
            "access": {"blocked": any(x["mac"] == mac for x in _blocked()["list"]), "mode": "black", "enabled": True},
            "qos": {"enabled": True, "set_up": True},
            "names": {x["mac"]: x["name"] for x in sorted(_TP, key=lambda x: x["name"].lower())}}


def _ep_device_apps(a, now):
    mac, period = _mac_arg(a.get("mac", "")), _period_arg(a.get("period", "today"))
    if not mac:
        return 400, {"error": "Not a MAC address"}
    if not period:
        return 400, {"error": "period must be today, week or month"}
    return _device_apps(_TP_BY_MAC.get(mac), period, now, a.get("full") == "1")


def _ep_traffic(a, now):
    period = a.get("period", "today")
    if period not in ("today", "week", "month"):
        return 400, {"error": "period must be today, week or month"}
    return _traffic_apps(period, now) if a.get("view") == "apps" else _traffic(period, now)


def _ep_traffic_all(a, now):
    period = _period_arg(a.get("period", "today"))
    if not period:
        return 400, {"error": "period must be today, week or month"}
    return _usage_all(period, now - (now % 300))


def _ep_traffic_progress(a, now):
    if not _period_arg(a.get("period", "today")):
        return 400, {"error": "period must be today, week or month"}
    return {"done": len(_TP), "total": len(_TP), "name": _TP[-1]["name"], "running": False, "since": now - (now % 300) - 6.4}


def _ep_traffic_app(a, now):
    try:
        appid = int(a.get("appid", ""))
    except ValueError:
        return 400, {"error": "appid must be a number"}
    period = _period_arg(a.get("period", "today"))
    if not period:
        return 400, {"error": "period must be today, week or month"}
    return {"devices": _app_devices(appid, period, now), "categories": list(_APP_BY_ID.get(appid, ("", []))[1])}


def _isolation() -> dict:
    iot = [d for d in _TP if d["prof"] in ("iot", "camera", "speaker") or d["type"] in ("Television",)]
    row = lambda d, net: {"mac": d["mac"], "name": d["name"], "type": d["type"], "online": None, "network": net}  # noqa: E731
    return {"enabled": True, "host_mac": HOST["mac"],
            "isolated": [row(d, "") for d in _TP if d["prof"] == "camera"],
            "candidates": [row(d, "main") for d in iot if d is not HOST]}


def _blocked() -> dict:
    return {"enabled": True, "host_mac": HOST["mac"], "mode": "black",
            "list": [{"index": 0, "name": "Unknown-Device", "mac": _mac_for("blocked-unknown"), "type": "other"}]}


def _qos(now: float) -> dict:
    cat = _qos_catalog()
    by_cat = {c["name"]: [x["id"] for x in c["apps"]] for c in cat}
    s = _sample(_grid(now))
    busy = s["down_bps"] > 20e6
    meeting = 9 <= _hod(now) < 18 and _weekday(_day(now)) < 5
    scenes = [
        {"id": "4", "mode": "online_conferences", "icon": "meeting", "name": "", "selected": True, "priority": 1,
         "accelerating": meeting, "all_apps": True, "accelerating_apps": ["Microsoft Teams"] if meeting else [],
         "apps": by_cat["online_conferences"]},
        {"id": "5", "mode": "gaming", "icon": "game", "name": "", "selected": True, "priority": 2, "accelerating": busy and _hod(now) >= 17,
         "all_apps": True, "accelerating_apps": ["PlayStation Network"] if busy and _hod(now) >= 17 else [], "apps": by_cat["gaming"]},
        {"id": "1", "mode": "streaming_media", "icon": "media", "name": "", "selected": False, "priority": 0, "accelerating": False,
         "all_apps": True, "accelerating_apps": [], "apps": by_cat["streaming_media"]},
        {"id": "2", "mode": "social", "icon": "social", "name": "", "selected": False, "priority": 0, "accelerating": False,
         "all_apps": True, "accelerating_apps": [], "apps": by_cat["social"]},
        {"id": "3", "mode": "file_sharing", "icon": "file", "name": "", "selected": False, "priority": 0, "accelerating": False,
         "all_apps": True, "accelerating_apps": [], "apps": by_cat["file_sharing"]},
        {"id": "6", "mode": "custom", "icon": "light", "name": "Work Apps", "selected": True, "priority": 3, "accelerating": False,
         "all_apps": False, "accelerating_apps": [], "apps": [401, 801, 802, 803]},
    ]
    gc = next(d for d in _TP if d["name"] == "Game Console")
    sl = next(d for d in _TP if d["name"] == "Study Laptop")
    clients = [{"mac": gc["mac"], "name": gc["name"], "type": gc["type"], "online": True, "timing": "-1", "remain_s": -1, "accelerating": True},
               {"mac": sl["mac"], "name": sl["name"], "type": sl["type"], "online": True, "timing": "2",
                "remain_s": 7200 - int(now % 7200), "accelerating": True}]
    devices = sorted(({"mac": d["mac"], "name": d["name"], "type": d["type"], "online": _online(d, now),
                       "limit": d["name"] == "Guest Phone", "gaming": d["prof"] == "gaming"} for d in _TP),
                     key=lambda d: (not d["online"], d["name"].lower()))
    return {"set_up": True, "enabled": True,
            "bandwidth": {"down": 300, "up": 300, "down_unit": "mbps", "up_unit": "mbps", "max_down": 2500, "max_up": 2500},
            "limits": {"scenes": 4, "custom": 20, "apps": 3000}, "scenes": scenes, "clients": clients, "devices": devices}


def _qos_catalog() -> list:
    out = []
    for i, c in enumerate(_QOS_CATS):
        apps = [{"id": a, "name": n} for a, n, cats in _APP_LIST if c in cats]
        if apps:
            out.append({"name": c, "id": i + 1, "apps": apps})
    return out


def _ep_internet(a, now):
    return {
        "ipv4": {"type": "dhcp", "type_name": "Dynamic IP", "status": "connected", "link": "plugged", "ip": TP_WAN_IP,
                 "netmask": "255.255.255.0", "gateway": JIO_IP, "dns": [DNS1_IP, DNS2_IP], "dns_mode": "static",
                 "manual_dns": [DNS1_IP, DNS2_IP], "auto_dns": [], "mtu": "1500", "hostname": "ArcherBE400", "unicast": False,
                 "types": {"dhcp": "Dynamic IP", "static": "Static IP", "pppoe": "PPPoE", "l2tp": "L2TP", "pptp": "PPTP"}},
        "ipv6": {"enabled": True, "type": "dhcp6c", "type_name": "Dynamic IP (DHCPv6)", "status": "connected", "address": TP_WAN_V6,
                 "dns": [V6_PREFIX + "::1", "::"], "dns_mode": "dynamic", "manual_dns": ["", ""], "ip_mode": "non_temp",
                 "ip_config": "auto", "lan_assign": "slaac", "prefix": "", "prefix_len": "64",
                 "types": {"dhcp6c": "Dynamic IP (DHCPv6)", "staticv6": "Static IP", "pppoev6": "PPPoE", "6to4": "6to4 Tunnel",
                           "passthrough": "Pass-Through (Bridge)", "6rd": "6rd"}},
        "mac": {"type": "default", "default": _dash(TP_WAN_MAC), "computer": _dash(HOST["mac"]), "custom": ""},
        "secure_dns": {"privacy": "dot", "mode": "strict", "servers": [DNS1, DNS2],
                       "presets": {"doh": ["https://doh.resolver-one.example/dns-query", "https://doh.resolver-two.example/dns-query",
                                           "https://family.resolver-one.example/dns-query", "https://secure.resolver-three.example/dns-query"],
                                   "dot": ["192.0.2.1", "192.0.2.2", "dot.resolver-one.example", "dot.resolver-two.example",
                                           "family.resolver-one.example"]}},
    }


def _ep_wg(a, now):
    return {"server": _wg_server(now), "suggested_endpoint": ENDPOINT, "wan_ipv6": TP_WAN_V6, "issued_endpoint": ENDPOINT,
            "hostname": DDNS, "hostname_check": {"level": "ok", "title": "DDNS name points at the router",
                                                 "detail": f"{DDNS} → {TP_WAN_V6} (AAAA only)"}}


def _ep_settings(a, now):
    def r(host, days):
        return {"host": host, "username": "admin", "has_password": True, "password_set": 1795700000.0 + days * DAY}
    note = "Demo - nothing is saved"
    return {"tplink": {**r(f"http://{TP_LAN_IP}", 0), "password_set": now - 12 * DAY}, "jio": {**r(f"http://{JIO_IP}", 0), "password_set": now - 48 * DAY},
            "password_days": 45, "server": True,
            "config_path": note, "activity_path": note, "vault": "Demo - no passwords or keys are kept"}


def _ep_progress(a, now):
    t = now - (now % 60)
    return {"tplink": {"state": "done", "since": t, "took": 4.6, "elapsed": None, "expected": 4.6},
            "jio": {"state": "done", "since": t, "took": 7.9, "elapsed": None, "expected": 7.9}}


def _ep_logs(a, now):
    src = a.get("source", "activity")
    if src == "activity":
        try:
            limit = int(a.get("limit", 500) or 500)
        except ValueError:
            limit = 500
        return {"entries": _activity_log(limit, now)}
    if src == "tplink":
        return {"entries": _system_log(now)}
    if src == "firmware":
        return {"entries": _firmware_log(now)}
    return 400, {"error": "source must be activity, tplink or firmware"}


def _firmware_log(now: float) -> list:
    """Logs > Firmware: the Jio Gateway updated itself two days ago and stopped showing two pages."""
    day = 86400
    t_first, t_new = _day_start(_day(now) - 27) + 15.2 * 3600, _day_start(_day(now) - 2) + 1.04 * 3600
    rows = [
        {"time": t_first, "router": "jio", "version": "JCO4032_R2.59.1", "kind": "first", "level": "info",
         "detail": "First version RouterDash saw (when it arrived isn't known)"},
        {"time": t_first + 9, "router": "tplink", "version": TP_FIRMWARE, "kind": "first", "level": "info",
         "detail": "First version RouterDash saw (when it arrived isn't known)"},
        {"time": t_new, "router": "jio", "version": JIO_FIRMWARE, "kind": "changed", "level": "warn", "detail": "Changed from JCO4032_R2.59.1"},
        {"time": t_new + 4, "router": "jio", "version": JIO_FIRMWARE, "kind": "refused", "level": "warn",
         "detail": "Doesn't show maptConfiguration.html (MAP-T) - RouterDash shows it as unknown"},
        {"time": t_new + 191, "router": "jio", "version": JIO_FIRMWARE, "kind": "refused", "level": "warn",
         "detail": "Doesn't show upnpConfig.html (UPnP) - RouterDash shows it as unknown"},
        {"time": t_new + 0.6 * day, "router": "jio", "version": JIO_FIRMWARE, "kind": "error", "level": "error",
         "detail": "Jio router not reachable at http://192.168.29.1: connection timed out"},
    ]
    return sorted((r for r in rows if r["time"] <= now), key=lambda r: -r["time"])


def _ep_storage_scan(ts: str, now: float):
    try:
        t = int(ts)
    except ValueError:
        return NOT_AVAILABLE
    st = _scan_t(now)
    known = {st - k * 7 * DAY for k in range(3)}
    return {"entries": _scan_timeline(t) if t in known else []}


def _vpn_watchdog(now: float) -> dict:
    """The VPN Merge watchdog as a demo visitor sees it: on for every tunnel, tunnels in their states, a day of its log."""
    v = _vpn(now)
    by = {p["name"]: p for p in v["profiles"]}
    st = {"Singapore": ("healthy", 2, now - 40, None), "Frankfurt": ("healthy", 2, now - 25, now - 2 * 3600 - 300),
          "Tokyo": ("healthy", 1, now - 60, None), "London": ("off", 0, None, None)}
    tunnels = []
    for p in v["profiles"]:
        ph, n, good, act = st.get(p["name"], ("idle", 0, None, None))
        if p["status"] != "connected" and ph == "healthy":
            ph = "suspect"
        tunnels.append({"key": p["key"], "name": p["name"], "type": p["type"], "enabled": p["enabled"], "watch": True,
                        "status": p["status"], "phase": ph, "fails": 0, "last_action": act, "last_good": good, "cool_until": None, "users_online": n,
                        "watch_who": "", "keepalive": ("" if p["name"] == "Frankfurt" else "25") if p["type"] == "wireguard" else None})
    k = lambda n: by[n]["key"] if n in by else ""   # noqa: E731
    wp = next(d["mac"] for d in _TP if d["name"] == "Work Phone")
    H = [  # (seconds ago, level, tunnel, text) - newest first
        (170, "ok", "Singapore", f"Work Phone came back with a new private address {wp} on 5G Wi-Fi - added it here, like {_VF_OLD}"),
        (180, "ok", "Tokyo", "Verified for Game Console: traffic flows (8.4 Mbps down, 0.6 Mbps up)"),
        (200, "info", "Tokyo", "Game Console started using it - checking that traffic flows"),
        (2 * 3600 + 210, "ok", "Frankfurt", "Reconnect worked - traffic is back (4.2 Mbps down)"),
        (2 * 3600 + 236, "ok", "Frankfurt", "Connected again after 9 s - now checking that traffic flows"),
        (2 * 3600 + 248, "info", "Frankfurt", "Switched the tunnel back on"),
        (2 * 3600 + 251, "info", "Frankfurt", "Switched the tunnel off"),
        (2 * 3600 + 256, "info", "Frankfurt", "VPN server de.vpn.example answers over the normal internet (3 of 3 replies, 24 ms) - the tunnel itself is stuck"),
        (2 * 3600 + 262, "error", "Frankfurt", "Dead: devices sent up to 46.2 kbps into the tunnel for 46 s and nothing came back"),
        (2 * 3600 + 306, "warn", "Frankfurt", "Devices are sending (12.8 kbps into the tunnel) but nothing is coming back - watching"),
        (6 * 3600 + 30, "info", "Singapore", "No traffic from Work Phone yet - will check when it is used"),
        (6 * 3600 + 120, "info", "Singapore", "Work Phone started using it - checking that traffic flows"),
        (7 * 3600, "ok", "Singapore", f"Removed Work Phone's old 2.4G address {_VF_OLDER} - on 2.4G Wi-Fi it now uses {_VF_OLD} (offline 10 min)"),
        (7 * 3600 + 600, "ok", "Singapore", f"Work Phone came back with a new private address {_VF_OLD} on 2.4G Wi-Fi - added it here, like {_VF_OLDER}"),
        (9 * 3600, "warn", "Tokyo", "Tunnel disconnected"),
        (9 * 3600 - 45, "ok", "Tokyo", "Tunnel connected"),
    ]
    hist = [{"t": now - a, "level": lv, "key": k(n), "tunnel": n, "text": tx} for a, lv, n, tx in H]
    hist.sort(key=lambda e: -e["t"])
    return {"merge_on": True, "tunnels": tunnels, "history": hist, "busy": "", "step": "",
            "follow": {"on": True, "added": [wp], "waiting": {_VF_RETIRED: int(600 - (now - 170) % 600) or 600},
                       "aps": {wp: "5G", _VF_OLD: "2.4G", _VF_RETIRED: "5G"}},
            "max_tries": 3, "cooldown": 600, "dead_after": 45}


_ROUTES = {
    "/api/summary": _ep_summary,
    "/api/live": _ep_live,
    "/api/traffic/history": lambda a, now: _traffic_history(a, now),
    "/api/jio/live": _ep_jio_live,
    "/api/jio/load": lambda a, now: _jio_load(now),
    "/api/jio/clients": _ep_jio_clients,
    "/api/jio/access": lambda a, now: _jio_access(),
    "/api/jio/details": _ep_jio_details,
    "/api/jio/firewall": lambda a, now: {"rules": _jio_rules(), "services": list(_JIO_SERVICES)},
    "/api/jio/forwards": lambda a, now: {"forwards": [], "services": list(_JIO_SERVICES), "t": now},
    "/api/jio/reservations": lambda a, now: {"reservations": [{"id": "1", "name": "MESH-ROUTER", "ip": TP_WAN_IP, "mac": TP_WAN_MAC},
                                                              {"id": "2", "name": "SET-TOP-BOX", "ip": _JIO[0]["ip"], "mac": _JIO[0]["mac"]}],
                                             "tp_mac": TP_WAN_MAC},
    "/api/jio/routing": _ep_jio_routing,
    "/api/activity": lambda a, now: _activity(now),
    "/api/activity/alerts": lambda a, now: {"count": 0, "latest": []},
    "/api/logs": _ep_logs,
    "/api/adguard/servers": lambda a, now: {"servers": [{"id": s["id"], "name": s["name"], "url": s["url"], "username": "admin",
                                                         "has_password": True} for s in _AG]},
    "/api/adguard/overview": lambda a, now: _ag_overview(a, now),
    "/api/adguard/querylog": lambda a, now: _querylog(a, now),
    "/api/metrics": lambda a, now: _metrics(a, now),
    "/api/netmap/distance": lambda a, now: {"settings": {"on": True, "g24": {"ref": -35.0, "n": 3.0, "cal": ""},
                                                         "g5": {"ref": -42.0, "n": 3.3, "cal": ""}}},
    "/api/parental": lambda a, now: _parental(now),
    "/api/parental/guest": lambda a, now: _parental_guest(now),
    "/api/parental/follow": lambda a, now: _parental_follow(now),
    "/api/security": lambda a, now: _security(now),
    "/api/settings": _ep_settings,
    "/api/speedtest": lambda a, now: _speedtest(a, now),
    "/api/speedtest/status": lambda a, now: _st_status(now),
    "/api/speedtest/servers": lambda a, now: {"servers": [dict(s) for s in _ST_SERVERS]},
    "/api/storage": lambda a, now: _storage(now),
    "/api/storage/tree": lambda a, now: _storage_tree(a) if a.get("uuid") else (400, {"error": "Which partition?"}),
    "/api/tplink/blocked": lambda a, now: _blocked(),
    "/api/tplink/forwards": lambda a, now: {"forwards": [{"index": 0, "name": "Media-Server", "ip": f"{TP_LAN}.10",
                                                          "external_port": "32400", "internal_port": "32400", "protocol": "TCP",
                                                          "enabled": False}], "t": now},
    "/api/tplink/internet": _ep_internet,
    "/api/tplink/isolation": lambda a, now: _isolation(),
    "/api/tplink/qos": lambda a, now: _qos(now),
    "/api/tplink/qos/apps": lambda a, now: _qos_catalog(),
    "/api/tplink/reservations": lambda a, now: {"reservations": [{"index": i, "mac": d["mac"], "ip": d["ip"], "name": d["name"].replace(" ", "-"),
                                                                  "enabled": True} for i, d in enumerate(x for x in _TP if x["fixed"])],
                                                "t": now},
    "/api/tplink/routes": lambda a, now: _routes(),
    "/api/tplink/wifi": lambda a, now: {"networks": [{k: v for k, v in w.items() if k != "band"} | {"held_off": False, "hidden": False,
                                                                                                   "radio_off": False} for w in _tp_wifi_list()],
                                        "pc": {"ip": HOST["ip"], "link": "wired", "name": HOST["name"]}},
    "/api/tplink/wifi-extra": lambda a, now: {"settings": {"wmm": True, "isolate": False, "airtime_fairness": True, "zerowait_dfs": True,
                                                          "beacon_int": 100, "rts": 2346, "dtim_period": 1, "wpa_group_rekey": 0}},
    "/api/tplink/device": _ep_device,
    "/api/tplink/device/apps": _ep_device_apps,
    "/api/traffic": _ep_traffic,
    "/api/traffic/all": _ep_traffic_all,
    "/api/traffic/all/progress": _ep_traffic_progress,
    "/api/traffic/app": _ep_traffic_app,
    "/api/vpn": lambda a, now: _vpn(now),
    "/api/vpn/speeds": lambda a, now: _vpn_speeds(now),
    "/api/vpn/watchdog": lambda a, now: _vpn_watchdog(now),
    "/api/wg": _ep_wg,
    "/api/wg/watchdog": lambda a, now: _watchdog(now),
    "/api/progress": _ep_progress,
    "/api/backups": lambda a, now: {"backups": []},
    "/api/remote/check": lambda a, now: _remote_check(now),
    "/api/collect": lambda a, now: {"paused": False, "since": None, "until": None, "server": True},
    "/api/health": lambda a, now: {"ok": True, "paused": False, "server": True, "last_sample": float(_grid(now)), "live_error": None},
}


def get(path: str, args: dict, now: float) -> tuple:
    """Simulated JSON body for GET `path` (e.g. "/api/summary") with query `args`: (status, body).
    (200, body) for every page endpoint; (404, {"error": "Not available in the demo"}) for anything else."""
    p = "/" + str(path or "").split("?", 1)[0].strip("/")
    a = {str(k): str(v) for k, v in (args or {}).items()}
    now = float(now)
    fn = _ROUTES.get(p)
    if fn is None:
        parts = p.split("/")
        if len(parts) == 5 and parts[1:3] == ["api", "parental"] and parts[4] == "details":
            if not (parts[3].isdigit() and len(parts[3]) <= 6):
                return 400, {"error": "Not a profile id"}
            return 200, _parental_details(parts[3], now)
        if len(parts) == 5 and parts[1:4] == ["api", "storage", "scan"]:
            out = _ep_storage_scan(parts[4], now)
            return out if isinstance(out, tuple) else (200, out)
        return NOT_AVAILABLE
    out = fn(a, now)
    if isinstance(out, tuple):
        return out
    return 200, out


# ---- Server-Sent Events -------------------------------------------------------------------------------------------------
def _live_stream(args: dict):
    try:
        since = float(args.get("since", 0) or 0)
    except ValueError:
        since = 0.0
    yield "retry: 3000\n\n"
    last = since
    while True:
        now = time.time()
        new = _samples(last, now)
        if new:
            last = new[-1]["t"]
            msg = {"samples": new, "error": None, "rate": LIVE_STEP, "clients": _client_rows(last, now), "clients_t": last}
            yield f"data: {json.dumps(msg, separators=(',', ':'))}\n\n"
        nxt = _grid(time.time()) + LIVE_STEP + 0.05
        time.sleep(min(LIVE_STEP, max(0.05, nxt - time.time())))


def _ql_stream(args: dict):
    a = {str(k): str(v) for k, v in (args or {}).items()}
    servers = _ag_pick(a.get("server", "all"))
    ok = _ql_matcher(servers, a)
    delay = 2.0
    yield "retry: 3000\n\n"
    yield "event: errors\ndata: []\n\n"
    last = time.time() - delay
    last_ping = time.time()
    while True:
        now = time.time()
        upto = now - delay
        due = []
        for k in range(int(last), int(upto) + 1):
            for si in servers:
                due.extend(i for i in _ql_slot(si, k) if last < i["t"] <= upto and ok(i))
        for i in sorted(due, key=lambda x: x["t"]):
            yield f"data: {json.dumps(i, separators=(',', ':'))}\n\n"
        last = upto
        if now - last_ping > 15:
            last_ping = now
            yield ": ping\n\n"
        time.sleep(0.1)


def stream(path: str, args: dict):
    """A generator of the exact text chunks the real Server-Sent-Events endpoint yields, forever; None for other paths."""
    p = "/" + str(path or "").split("?", 1)[0].strip("/")
    if p == "/api/live/stream":
        return _live_stream(dict(args or {}))
    if p == "/api/adguard/querylog/stream":
        return _ql_stream(dict(args or {}))
    return None
