"""Website icons for Parental Controls' visited / blocked lists.

RouterDash fetches each icon itself, straight from the website (never through a third-party icon service, so no
one else learns which sites were visited), and keeps it on disk next to its other data:
  1. a site's own CDN / API domains are looked up under the brand they belong to (gstatic.com -> google.com,
     pinimg.com -> pinterest.com ...), since those domains seldom have an icon of their own;
  2. https://<site>/favicon.ico, then https://www.<site>/favicon.ico;
  3. failing that, the icons the site's home page links to (<link rel="icon" | "apple-touch-icon" ...>).
Safety: https only; every address (redirects included) must be a public one, so nothing on the home network can be
reached through it; pages and icons are read up to 512 KB; only bitmap formats are kept (PNG, ICO, GIF, JPEG,
WebP - never SVG), recognised by their bytes, not by what the server says.
Found icons are kept 30 days; a site with none is asked again after 6 hours.
"""
from __future__ import annotations

import ipaddress
import json
import re
import socket
import threading
import time
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urljoin, urlsplit

import requests

KEEP_FOUND, KEEP_MISSING = 30 * 86400, 6 * 3600
MAX_BYTES = 512 * 1024
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36"
DOMAIN_RE = re.compile(r"(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}")
MAGIC = ((b"\x89PNG\r\n\x1a\n", "image/png", "png"), (b"\x00\x00\x01\x00", "image/x-icon", "ico"),
         (b"GIF8", "image/gif", "gif"), (b"\xff\xd8\xff", "image/jpeg", "jpg"))

# service / CDN domains -> the site whose icon stands for them
ALIAS = {
    **dict.fromkeys(["googleapis.com", "gstatic.com", "gvt1.com", "gvt2.com", "googleusercontent.com", "ggpht.com",
                     "google-analytics.com", "googletagmanager.com", "doubleclick.net", "googlesyndication.com",
                     "googleadservices.com", "app-measurement.com", "firebaseio.com", "crashlytics.com",
                     "android.com", "googlezip.net", "1e100.net"], "google.com"),
    **dict.fromkeys(["googlevideo.com", "ytimg.com", "youtu.be", "youtube-nocookie.com"], "youtube.com"),
    "pinimg.com": "pinterest.com",
    **dict.fromkeys(["fbcdn.net", "facebook.net", "fb.com"], "facebook.com"),
    "cdninstagram.com": "instagram.com",
    **dict.fromkeys(["whatsapp.net", "wa.me"], "whatsapp.com"),
    **dict.fromkeys(["samsungapps.com", "samsungcloud.com", "samsungosp.com", "samsungcloudsolution.com",
                     "samsungcloudsolution.net", "samsungqbe.com", "samsungelectronics.com", "samsungdm.com",
                     "samsungknox.com", "samsunghealth.com", "samsungiotcloud.com", "samsungcloudcdn.com",
                     "secb2b.com", "samsungrs.com", "samsungotn.net"], "samsung.com"),
    **dict.fromkeys(["skype.com", "live.com", "live.net", "msn.com", "office.com", "office.net", "office365.com",
                     "microsoftonline.com", "msftconnecttest.com", "msftncsi.com", "windows.com", "windows.net",
                     "windowsupdate.com", "msedge.net", "azureedge.net", "azure.com", "microsoft365.com",
                     "sharepoint.com", "onedrive.com", "xboxlive.com", "msauth.net", "msauthimages.net",
                     "trafficmanager.net", "aka.ms"], "microsoft.com"),
    **dict.fromkeys(["bing.net"], "bing.com"),
    **dict.fromkeys(["icloud.com", "mzstatic.com", "apple-cloudkit.com", "aaplimg.com", "cdn-apple.com", "me.com"], "apple.com"),
    **dict.fromkeys(["nflxvideo.net", "nflximg.net", "nflxso.net", "nflxext.com"], "netflix.com"),
    **dict.fromkeys(["spotifycdn.com", "scdn.co", "spotify.net"], "spotify.com"),
    **dict.fromkeys(["tiktokcdn.com", "tiktokv.com", "byteoversea.com", "ibytedtos.com", "tiktokcdn-us.com"], "tiktok.com"),
    **dict.fromkeys(["sc-cdn.net", "snapkit.com", "sc-static.net"], "snapchat.com"),
    **dict.fromkeys(["twimg.com", "twitter.com", "t.co"], "x.com"),
    **dict.fromkeys(["discordapp.com", "discordapp.net", "discord.gg", "discord.media"], "discord.com"),
    "rbxcdn.com": "roblox.com",
    **dict.fromkeys(["amazonvideo.com", "aiv-cdn.net", "media-amazon.com", "ssl-images-amazon.com", "primevideo.com"], "amazon.com"),
    **dict.fromkeys(["hotstarext.com"], "hotstar.com"),
    **dict.fromkeys(["redditmedia.com", "redditstatic.com", "redd.it"], "reddit.com"),
    **dict.fromkeys(["licdn.com"], "linkedin.com"),
    **dict.fromkeys(["epicgames.dev", "unrealengine.com"], "epicgames.com"),
    **dict.fromkeys(["steamstatic.com", "steamcontent.com", "steampowered.com"], "steamcommunity.com"),
    **dict.fromkeys(["jiocinema.com", "jiosaavn.com"], "jio.com"),
    **dict.fromkeys(["argotunnel.com", "trycloudflare.com", "cloudflare-dns.com", "cloudflareinsights.com", "cloudflare.net",
                     "cloudflareclient.com", "cfargotunnel.com", "workers.dev", "pages.dev"], "cloudflare.com"),
    **dict.fromkeys(["datadoghq.eu", "ddog-gov.com", "datadog.com"], "datadoghq.com"),
    **dict.fromkeys(["nexthink.cloud", "nexthink.net"], "nexthink.com"),
    **dict.fromkeys(["walkme.net", "walkmeusercontent.com"], "walkme.com"),
    **dict.fromkeys(["olacabs.com", "olakrutrim.com"], "olaelectric.com"),
}


def _public(host: str) -> bool:
    try:
        infos = socket.getaddrinfo(host, 443, proto=socket.IPPROTO_TCP)
    except OSError:
        return False
    return bool(infos) and all(ipaddress.ip_address(i[4][0].split("%")[0]).is_global for i in infos)


def _get(url: str, page: bool = False):
    """GET over https with every hop checked; returns (final url, bytes) or None. A page may be longer than MAX_BYTES:
    only its start is kept (the icon links are in its <head>)."""
    for _ in range(5):
        parts = urlsplit(url)
        if parts.scheme != "https" or not parts.hostname or not _public(parts.hostname):
            return None
        try:
            r = requests.get(url, timeout=5, allow_redirects=False, stream=True, headers={"User-Agent": UA, "Accept": "*/*"})
        except requests.RequestException:
            return None
        if r.is_redirect and r.headers.get("Location"):
            url = urljoin(url, r.headers["Location"]); r.close(); continue
        if r.status_code != 200:
            r.close(); return None
        try:
            data = r.raw.read(MAX_BYTES + 1, decode_content=True)
        except Exception:  # noqa: BLE001
            data = b""
        r.close()
        if page:
            data = data[:MAX_BYTES]
        return (url, data) if 0 < len(data) <= MAX_BYTES else None
    return None


def _kind(data: bytes):
    for magic, mime, ext in MAGIC:
        if data.startswith(magic):
            return mime, ext
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp", "webp"
    return None


class _Links(HTMLParser):
    def __init__(self) -> None:
        super().__init__(); self.icons: list[tuple[int, str]] = []

    def handle_starttag(self, tag, attrs):
        if tag != "link":
            return
        a = {k.lower(): (v or "") for k, v in attrs}
        rel, href = a.get("rel", "").lower(), a.get("href", "")
        if not href or href.startswith("data:") or "icon" not in rel or a.get("type", "").lower() == "image/svg+xml" or href.lower().split("?")[0].endswith(".svg"):
            return
        size = max([int(x) for x in re.findall(r"(\d+)x\d+", a.get("sizes", ""))] or [0])
        # rank: a 32-192 px icon first, then apple-touch-icon, then whatever else
        rank = 0 if 32 <= size <= 192 else 1 if "apple-touch-icon" in rel else 2
        self.icons.append((rank, href))


def _fetch(domain: str):
    site = ALIAS.get(domain, domain)
    got = _fetch_site(site)
    if not got and site == domain and not site.endswith(".com"):
        # a service on another ending (nexthink.cloud, something.io) is often the same brand's .com site
        got = _fetch_site(f"{site.split('.')[0]}.com")
    return got


def _fetch_site(site: str):
    for host in (site, f"www.{site}") if not site.startswith("www.") else (site,):
        got = _get(f"https://{host}/favicon.ico")
        if got and (k := _kind(got[1])):
            return got[1], k
    for host in (f"www.{site}", site):
        page = _get(f"https://{host}/", page=True)
        if not page:
            continue
        p = _Links()
        try:
            p.feed(page[1].decode("utf-8", "replace"))
        except Exception:  # noqa: BLE001
            continue
        for _, href in sorted(p.icons)[:4]:
            got = _get(urljoin(page[0], href))
            if got and (k := _kind(got[1])):
                return got[1], k
        break
    return None


class FaviconCache:
    def __init__(self, folder: Path) -> None:
        self.dir = folder
        self._lock = threading.Lock()
        self._busy: dict[str, threading.Lock] = {}
        self._index: dict[str, dict] = {}
        try:
            self._index = json.loads((folder / "index.json").read_text(encoding="utf-8"))
        except (OSError, ValueError):
            self._index = {}

    def _save(self) -> None:
        try:
            self.dir.mkdir(parents=True, exist_ok=True)
            tmp = self.dir / "index.json.tmp"
            tmp.write_text(json.dumps(self._index), encoding="utf-8")
            tmp.replace(self.dir / "index.json")
        except OSError:
            pass

    def get(self, domain: str):
        """(bytes, mime) for the site's icon, or None. Blocks while it is fetched for the first time."""
        domain = domain.strip().lower().rstrip(".")
        if not DOMAIN_RE.fullmatch(domain):
            return None
        with self._lock:
            lk = self._busy.setdefault(domain, threading.Lock())
        with lk:                                  # one fetch per site at a time; the others wait for its answer
            e = self._index.get(domain)
            if e and (e.get("file") or e.get("v") == 2) and time.time() - e["t"] < (KEEP_FOUND if e.get("file") else KEEP_MISSING):
                if not e.get("file"):
                    return None
                try:
                    return (self.dir / e["file"]).read_bytes(), e["type"]
                except OSError:
                    pass
            got = _fetch(domain)
            with self._lock:
                if got:
                    data, (mime, ext) = got
                    name = f"{domain}.{ext}"
                    try:
                        self.dir.mkdir(parents=True, exist_ok=True)
                        (self.dir / name).write_bytes(data)
                        self._index[domain] = {"t": time.time(), "file": name, "type": mime}
                    except OSError:
                        pass
                else:
                    self._index[domain] = {"t": time.time(), "v": 2}
                self._save()
            return (got[0], got[1][0]) if got else None
