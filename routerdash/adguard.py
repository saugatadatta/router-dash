"""AdGuard Home - client for the SecureDNS page.

Reads /control/status, /control/stats, /control/querylog and /control/filtering/status (filter list names). The one
change it makes is turning protection off (for a while) and on, when asked: POST /control/protection, or
/control/dns_config on versions before v0.107.27. HTTP basic authentication, as the AdGuard Home API accepts. Nothing
read here is stored by RouterDash.

Known trackers: AdGuard's own public tracker list (companiesdb, the list AdGuard Home's web page uses), downloaded once
a day and kept in memory only.

Query log filters: v0.107.77+ take `reason` (repeatable), older versions `response_status` (removed in v1.0). Both are
sent, and the returned items are checked against the chosen reasons as well, so the filter is exact on any version.
"""
from __future__ import annotations

import threading
import time
from datetime import datetime

import requests

TIMEOUT = 6

# The page's filters -> (AdGuard filtering reasons, legacy response_status value). Status and Reason work together:
# the query log shows the queries whose reason is in both.
REWRITES = ["Rewrite", "RewriteEtcHosts", "RewriteRule"]
STATUSES = {
    "processed": (["NotFilteredNotFound", "NotFilteredError"], "processed"),
    "allowed": (["NotFilteredWhiteList"], "whitelisted"),
    "blocked": (["FilteredBlackList", "FilteredInvalid", "FilteredBlockedService", "FilteredSafeBrowsing", "FilteredParental"], "filtered"),
    "rewritten": (REWRITES + ["FilteredSafeSearch"], "filtered"),
}
REASONS = {
    "filtered": (["FilteredBlackList", "FilteredInvalid"], "blocked"),
    "services": (["FilteredBlockedService"], "blocked_services"),
    "threats": (["FilteredSafeBrowsing"], "blocked_safebrowsing"),
    "parental": (["FilteredParental"], "blocked_parental"),
    "rewritten": (REWRITES, "rewritten"),
    "safesearch": (["FilteredSafeSearch"], "safe_search"),
}
BLOCKED = {"FilteredBlackList", "FilteredInvalid", "FilteredBlockedService", "FilteredSafeBrowsing", "FilteredParental"}


class AdGuardError(Exception):
    pass


class AdGuard:
    _filters: dict = {}          # url -> (time, {filter_list_id: name}) - kept in memory for 10 min

    def __init__(self, name: str, url: str, username: str, password: str) -> None:
        self.name = name
        self.url = url.rstrip("/")
        self.s = requests.Session()
        self.s.auth = (username or "", password or "")
        self.s.headers["User-Agent"] = "RouterDash"

    def _get(self, path: str, params=None):
        try:
            r = self.s.get(f"{self.url}/control/{path}", params=params, timeout=TIMEOUT)
        except requests.RequestException as e:
            raise AdGuardError(f"{self.name}: can't reach {self.url} ({type(e).__name__})") from None
        if r.status_code in (401, 403):
            raise AdGuardError(f"{self.name}: AdGuard Home refused the username or password")
        if r.status_code >= 400:
            raise AdGuardError(f"{self.name}: AdGuard Home answered HTTP {r.status_code} for /control/{path}")
        try:
            return r.json()
        except ValueError:
            raise AdGuardError(f"{self.name}: {self.url} did not answer like AdGuard Home (no JSON)") from None

    def status(self) -> dict:
        s = self._get("status")
        return {"version": s.get("version", ""), "running": bool(s.get("running")),
                "protection": bool(s.get("protection_enabled")),
                "paused_ms": int(s.get("protection_disabled_duration") or 0)}   # time left on a pause; 0 = off until turned on

    def set_protection(self, enabled: bool, minutes: int = 0) -> None:
        """Protection on, or off - for `minutes`, or until turned on again (0)."""
        body: dict = {"enabled": bool(enabled)}
        if not enabled and minutes:
            body["duration"] = int(minutes) * 60_000
        try:
            r = self.s.post(f"{self.url}/control/protection", json=body, timeout=TIMEOUT)
            if r.status_code in (404, 405) and not minutes:          # older than v0.107.27
                r = self.s.post(f"{self.url}/control/dns_config", json={"protection_enabled": bool(enabled)}, timeout=TIMEOUT)
        except requests.RequestException as e:
            raise AdGuardError(f"{self.name}: can't reach {self.url} ({type(e).__name__})") from None
        if r.status_code in (401, 403):
            raise AdGuardError(f"{self.name}: AdGuard Home refused the username or password")
        if r.status_code in (404, 405):
            raise AdGuardError(f"{self.name}: this AdGuard Home version can't turn off for a set time - choose Until I turn it on")
        if r.status_code >= 400:
            raise AdGuardError(f"{self.name}: AdGuard Home answered HTTP {r.status_code}: {r.text.strip()[:120]}")

    def stats(self) -> dict:
        return self._get("stats")

    def filter_names(self) -> dict:
        hit = AdGuard._filters.get(self.url)
        if hit and time.time() - hit[0] < 600:
            return hit[1]
        names = {0: "Custom filtering rules"}
        try:
            f = self._get("filtering/status")
            for lst in (f.get("filters") or []) + (f.get("whitelist_filters") or []):
                names[lst.get("id")] = lst.get("name") or lst.get("url", "")
        except AdGuardError:
            pass
        AdGuard._filters[self.url] = (time.time(), names)
        return names

    def querylog(self, limit: int = 60, search: str = "", reason: str = "all", status: str = "all") -> list:
        params: list = [("limit", str(limit))]
        if search:
            params.append(("search", search))
        want, legacy = None, ""
        for chosen, table in ((status, STATUSES), (reason, REASONS)):
            if chosen in table:
                reasons, legacy = table[chosen]            # the Reason's legacy value is the narrower one
                want = set(reasons) if want is None else want & set(reasons)
        if want is not None:
            if not want:
                return []                                  # e.g. Allowed + Blocked threats: nothing can match
            params += [("reason", r) for r in sorted(want)] + [("response_status", legacy)]
        data = (self._get("querylog", params) or {}).get("data") or []
        names = self.filter_names()
        out = []
        for q in data:
            if want is not None and q.get("reason") not in want:
                continue
            item = _item(q, self.name, names)
            item["tracker"] = tracker_for(item["domain"])
            out.append(item)
        return out


# ---- Known trackers (AdGuard companiesdb), in memory only ----------------------------------------------------------
TRACKER_URLS = ("https://cdn.jsdelivr.net/gh/AdguardTeam/companiesdb@main/dist/trackers.json",
                "https://raw.githubusercontent.com/AdguardTeam/companiesdb/main/dist/trackers.json")
_trk: dict = {"t": 0.0, "db": None, "loading": False}
_trk_lock = threading.Lock()
CATEGORY = {"audio_video_player": "Audio / video player", "customer_interaction": "Customer interaction",
            "pornvertising": "Adult advertising", "site_analytics": "Site analytics", "social_media": "Social media",
            "cdn": "CDN", "mobile_analytics": "Mobile analytics", "misc": "Misc"}


def _load_trackers() -> None:
    db = None
    for url in TRACKER_URLS:
        try:
            r = requests.get(url, timeout=30, headers={"User-Agent": "RouterDash"})
            if r.ok:
                d = r.json()
                db = {"cats": d.get("categories") or {}, "trackers": d.get("trackers") or {},
                      "domains": d.get("trackerDomains") or {}}
                break
        except (requests.RequestException, ValueError):
            continue
    with _trk_lock:
        # a failed download is tried again in an hour; a good one is refreshed after a day
        _trk.update(t=time.time() - (0 if db else 23 * 3600), loading=False, db=db or _trk["db"])


def tracker_for(domain: str):
    """{name, category, url} when the domain (or a parent domain) is a known tracker, else None. The first call starts
    the download in the background, so the query log never waits for it."""
    with _trk_lock:
        if not _trk["loading"] and time.time() - _trk["t"] > 24 * 3600:
            _trk["loading"] = True
            threading.Thread(target=_load_trackers, daemon=True).start()
        db = _trk["db"]
    if not db or not domain:
        return None
    parts = domain.lower().rstrip(".").split(".")
    for i in range(len(parts) - 1):
        tid = db["domains"].get(".".join(parts[i:]))
        if tid:
            t = db["trackers"].get(tid) or {}
            cat = db["cats"].get(str(t.get("categoryId")), "")
            return {"name": t.get("name") or tid, "category": CATEGORY.get(cat, cat.replace("_", " ").capitalize()),
                    "url": t.get("url") or ""}
    return None


def _ts(v: str) -> float:
    try:
        return datetime.fromisoformat(str(v).replace("Z", "+00:00")).timestamp()
    except ValueError:
        return 0.0


def _item(q: dict, server: str, names: dict) -> dict:
    question = q.get("question") or {}
    rules = q.get("rules") or []
    info = q.get("client_info") or {}
    whois = info.get("whois") or {}
    reason = q.get("reason") or ""

    def ans(lst):
        return [{"type": a.get("type", ""), "value": str(a.get("value", "")), "ttl": a.get("ttl")} for a in (lst or [])][:6]
    return {
        "t": _ts(q.get("time")), "server": server,
        "domain": question.get("unicode_name") or question.get("name") or "", "type": question.get("type", ""),
        "client": q.get("client", ""), "client_name": info.get("name") or "", "client_id": q.get("client_id") or "",
        "reason": reason, "blocked": reason in BLOCKED, "service": q.get("service_name") or "",
        "rules": [{"text": r.get("text", ""), "list": names.get(r.get("filter_list_id"), "")} for r in rules],
        "status": q.get("status", ""), "elapsed": round(float(q.get("elapsedMs") or 0), 1),
        "upstream": q.get("upstream") or "", "proto": q.get("client_proto") or "", "cached": bool(q.get("cached")),
        "answer": ans(q.get("answer")), "original": ans(q.get("original_answer")),
        "dnssec": bool(q.get("answer_dnssec")), "ecs": q.get("ecs") or "", "qclass": question.get("class", ""),
        "puny": question.get("name", "") if question.get("unicode_name") else "",
        "whois": {k: whois.get(k, "") for k in ("country", "city", "orgname") if whois.get(k)},
        "disallowed": bool(info.get("disallowed")), "disallowed_rule": info.get("disallowed_rule") or "",
    }


def merge_stats(parts: list) -> dict:
    """Several servers' /control/stats added together (hourly arrays element by element, top lists by key)."""
    keys = ("num_dns_queries", "num_blocked_filtering", "num_replaced_safebrowsing", "num_replaced_safesearch",
            "num_replaced_parental")
    out: dict = {k: sum(int(p.get(k) or 0) for p in parts) for k in keys}
    q = out["num_dns_queries"] or 1
    out["avg_processing_ms"] = round(sum(float(p.get("avg_processing_time") or 0) * int(p.get("num_dns_queries") or 0)
                                         for p in parts) / q * 1000, 1)
    for k in ("dns_queries", "blocked_filtering", "replaced_safebrowsing", "replaced_parental"):
        arrays = [p.get(k) or [] for p in parts]
        n = max((len(a) for a in arrays), default=0)
        out[k] = [sum(int(a[i] or 0) for a in arrays if i < len(a)) for i in range(n)]
    for k in ("top_blocked_domains", "top_clients", "top_queried_domains"):
        acc: dict = {}
        for p in parts:
            for entry in p.get(k) or []:
                for name, v in entry.items():
                    acc[name] = acc.get(name, 0) + (v or 0)
        out[k] = sorted(([n, v] for n, v in acc.items()), key=lambda x: -x[1])[:8]
    out["time_units"] = next((p.get("time_units") for p in parts if p.get("time_units")), "hours")
    return out
