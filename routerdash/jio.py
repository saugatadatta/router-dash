"""Jio Centrum home gateway (TeamF1 firmware, e.g. JCO4032) client.

The web UI is server-rendered HTML behind a cookie session (TeamF1Login) plus a per-page
CSRF token. Only one admin session is allowed, so every operation logs in, does its work and
logs out again.
"""
from __future__ import annotations

import hashlib
import html
import ipaddress
import json
import re
import time
import threading
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from html.parser import HTMLParser

import requests

_LOCK = threading.Lock()
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) RouterDash"
# Logging in costs ~10 s, each page after that ~1-3 s, and an idle session stays valid for minutes,
# so one logged-in session is kept and reused. It is logged out after IDLE_LOGOUT seconds unused,
# which frees the gateway's single admin slot for its own web page.
IDLE_LOGOUT = 120
_SHARED: dict = {"s": None, "key": None, "last": 0.0}
# Called with the page name when the gateway refuses an optional page while the session is fine (set by app.py to
# record it against the gateway's firmware).
ON_REFUSED = None


class JioError(Exception):
    pass


# ---- login stop after a refusal ------------------------------------------------------------
# The gateway locks every login for ~10 minutes after a few wrong passwords, and attempts made during the lock
# keep it going. So after ONE refused login, no more attempts: none at all while the gateway's lock lasts
# ("retry after N seconds"), and none with that same password for LOGIN_HOLD seconds (saving a different
# password ends that early). Kept in a file so the RouterDash app and any script importing this module
# (probes, tests) all respect it. Holds a hash of the password, never the password.
LOGIN_HOLD = 900


def _block_file():
    from .store import _config_dir   # local import: store has no dependency on this module
    return _config_dir() / "jio_login_block.json"


def _pw_id(pw: str) -> str:
    return hashlib.sha256(("routerdash-jio:" + (pw or "")).encode()).hexdigest()[:16]


def _block_read() -> dict | None:
    from . import runtime
    if runtime.SERVER:                     # server mode keeps it in the database with everything else
        from . import db
        return db.get().kv_get("jio_login_block")
    try:
        return json.loads(_block_file().read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None


def login_block(host: str, user: str, pw: str) -> str:
    """Why Jio logins are paused right now; "" = go ahead."""
    b = _block_read()
    if not b:
        return ""
    left = int(b.get("until", 0) - time.time())
    if b.get("host") != host or left <= 0:
        return ""
    if b.get("scope") == "password" and (b.get("user"), b.get("pw")) != (user, _pw_id(pw)):
        return ""
    until = time.strftime("%H:%M:%S", time.localtime(b["until"]))
    tail = " or until a different password is saved in Settings" if b.get("scope") == "password" else ""
    return f"{b.get('reason', 'Jio login refused')}. RouterDash makes no Jio login attempt until {until}{tail}."


def _set_login_block(host: str, user: str, pw: str, scope: str, seconds: int, reason: str) -> None:
    b = {"host": host, "user": user, "pw": _pw_id(pw), "scope": scope, "until": time.time() + seconds, "reason": reason}
    from . import runtime
    if runtime.SERVER:
        from . import db
        db.get().kv_set("jio_login_block", b)
        return
    f = _block_file()
    try:
        f.parent.mkdir(parents=True, exist_ok=True)
        tmp = f.with_suffix(".tmp")
        tmp.write_text(json.dumps(b), encoding="utf-8")
        tmp.replace(f)
    except OSError:
        pass


def clear_login_block() -> None:
    from . import runtime
    if runtime.SERVER:
        from . import db
        db.get().kv_del("jio_login_block")
        return
    try:
        _block_file().unlink()
    except OSError:
        pass


def _logout(s, cgi: str) -> None:
    try:
        s.get(cgi, params={"page": "index.html"}, headers={"Referer": cgi}, timeout=10)
    except requests.RequestException:
        pass
    s.close()


def drop_shared() -> None:
    s, key = _SHARED["s"], _SHARED["key"]
    _SHARED.update(s=None, key=None, last=0.0)
    if s is not None and key:
        _logout(s, key[0] + "/platform.cgi")


def reap_idle() -> None:
    if _SHARED["s"] is None or time.time() - _SHARED["last"] < IDLE_LOGOUT:
        return
    if _LOCK.acquire(blocking=False):
        try:
            if _SHARED["s"] is not None and time.time() - _SHARED["last"] >= IDLE_LOGOUT:
                drop_shared()
        finally:
            _LOCK.release()


def forget_session() -> None:
    with _LOCK:
        drop_shared()


class Jio:
    def __init__(self, host: str, username: str, password: str) -> None:
        if not password:
            raise JioError("No Jio password saved yet - add it under Settings.")
        self.host, self.username, self.password = host.rstrip("/"), username, password
        self.s: requests.Session | None = None

    @property
    def cgi(self) -> str:
        return self.host + "/platform.cgi"

    # ---- session ------------------------------------------------------------
    @contextmanager
    def session(self):
        with _LOCK:
            key = (self.host, self.username, self.password)
            if _SHARED["s"] is not None and _SHARED["key"] == key and time.time() - _SHARED["last"] < IDLE_LOGOUT:
                self.s, self._reused = _SHARED["s"], True      # validated lazily: page() re-logs in on a 401
            else:
                drop_shared()
                self.s, self._reused = requests.Session(), False
                self.s.headers.update({"User-Agent": UA})
                self._login()
                _SHARED.update(s=self.s, key=key, last=time.time())
            self._cache = {}
            try:
                yield self
            finally:
                _SHARED["last"] = time.time()
                self.s, self._cache = None, {}

    def _relogin(self) -> None:
        self.s.cookies.clear()
        self._login()
        self._reused = False

    def _login(self) -> None:
        why = login_block(self.host, self.username, self.password)
        if why:
            raise JioError(why)
        form = {"thispage": "index.html", "users.username": self.username, "users.password": self.password,
                "button.login.users.dashboard": "Login"}
        try:
            # Straight to the login form: loading the login page first adds 1-4 s and isn't needed (measured:
            # 9.9 s instead of 13.6 s). Should a firmware ever want that page's cookie first, a reply that is
            # neither logged in nor a refusal is retried once the old way - never after a refusal.
            r = self.s.post(self.cgi, timeout=30, headers={"Referer": self.host + "/"}, data=form)
            refusal = (_first(re.findall(r'class="loginError"[^>]*>([^<]*)', r.text)) or "").strip()
            if not _logged_in(r.text) and not refusal and "Active Session already exists" not in r.text:
                self.s.get(self.host + "/", timeout=10)
                r = self.s.post(self.cgi, timeout=30, headers={"Referer": self.host + "/"}, data=form)
            # Another admin session exists (e.g. the gateway's own web page, or a RouterDash process that
            # didn't log out): the UI then shows "Forced Login" and the session only becomes valid after
            # Continue. Send the same request its continueValidate() does, so this login takes over.
            m = re.search(r"An Active Session already exists for the User '([^']+)'", r.text)
            if m:
                r = self.s.post(self.cgi, timeout=20, headers={"Referer": self.cgi, "X-Requested-With": "XMLHttpRequest"}, data={
                    "button.continue.index": "Continue", "thispage": "index.html",
                    "tf1_hTmp1": "1", "tf1_hTmp2": "1", "loginSession.username": m.group(1),
                })
                r = self.s.get(self.cgi, params={"page": "wanStatus.html"}, headers={"Referer": self.cgi}, timeout=20)
        except requests.RequestException as e:
            raise JioError(f"Jio router not reachable at {self.host}: {e}") from e
        if "logOut" not in r.text and "tf1_logoutAnchor" not in r.text:
            msg = (_first(re.findall(r'class="loginError"[^>]*>([^<]+)', r.text)) or "check username/password").strip()
            lock = re.search(r"retry after (\d+) seconds", msg)
            if lock:   # the gateway's own lock: nobody may try until it ends
                _set_login_block(self.host, self.username, self.password, "host", int(lock.group(1)) + 15,
                                 f"Jio Gateway locked logins ({msg})")
            else:      # this password was refused: don't try it again for a while
                _set_login_block(self.host, self.username, self.password, "password", LOGIN_HOLD,
                                 f"Jio login refused ({msg})")
            raise JioError(f"Jio login failed: {msg}")
        clear_login_block()

    # The gateway answers several requests at once: reading 4 pages in parallel took 13 s instead of 33 s for
    # the 19 pages RouterDash uses (8 at a time was slower again). Each worker gets its own copy of the session
    # cookies; a page that fails there is simply read again by page(), which knows how to log in again.
    PARALLEL = 4

    def prefetch(self, names) -> None:
        """Read these pages in parallel; page() then returns them without another request."""
        cache = self.__dict__.setdefault("_cache", {})
        todo = [n for n in dict.fromkeys(names) if n not in cache]
        if len(todo) < 2:
            return
        cookies, headers = self.s.cookies.copy(), dict(self.s.headers)

        def get(name):
            with requests.Session() as s:
                s.headers.update(headers)
                s.cookies.update(cookies)
                try:
                    r = s.get(self.cgi, params={"page": name}, headers={"Referer": self.cgi}, timeout=20)
                except requests.RequestException:
                    return name, None
                return name, (r.text if _logged_in(r.text) else None)

        with ThreadPoolExecutor(self.PARALLEL) as ex:
            for name, text in ex.map(get, todo):
                if text is not None:
                    cache[name] = text

    def page(self, name: str, fresh: bool = False, optional: bool = False) -> str:
        """fresh=True for reads that come right before a change: their form token must be the newest one.
        optional=True for a page some firmware refuses while the session is fine (Jio R2.61 answers 401 for
        maptConfiguration.html and upnpConfig.html): when a known-good page still reads, the refusal returns ""
        instead of logging in again and failing the whole read. A session that really dropped logs in again as usual."""
        cached = self.__dict__.get("_cache", {}).pop(name, None)
        if cached is not None and not fresh:
            return cached
        r = self.s.get(self.cgi, params={"page": name}, headers={"Referer": self.cgi}, timeout=20)
        if optional and not _logged_in(r.text) and self._session_ok():
            if ON_REFUSED:
                ON_REFUSED(name)
            return ""
        if not _logged_in(r.text):
            # The kept session expired, or another admin login (the gateway's own page, another RouterDash) took
            # the single admin slot: the gateway then answers 401 or a logged-out page. Log in again once, retry.
            self._relogin()
            r = self.s.get(self.cgi, params={"page": name}, headers={"Referer": self.cgi}, timeout=20)
        if not _logged_in(r.text):
            if optional:
                return ""
            raise JioError(f"Jio session dropped while reading {name}")
        return r.text

    def _session_ok(self) -> bool:
        """Is the session still signed in? deviceStatus.html reads on every firmware seen so far."""
        try:
            return _logged_in(self.s.get(self.cgi, params={"page": "deviceStatus.html"}, headers={"Referer": self.cgi}, timeout=20).text)
        except requests.RequestException:
            return False

    def post(self, data: dict, referer_page: str, ajax: bool = False) -> str:
        self.__dict__.get("_cache", {}).clear()       # a change makes prefetched pages stale
        headers = {"Referer": f"{self.cgi}?page={referer_page}"}
        if ajax:
            headers["X-Requested-With"] = "XMLHttpRequest"
        r = self.s.post(self.cgi, data=data, headers=headers, timeout=25)
        if "401 Unauthorized" in r.text:
            raise JioError("Jio rejected the request (session/token)")
        return r.text

    # ---- dashboard data -------------------------------------------------------
    def summary(self) -> dict:
        self.prefetch(["wanStatus.html", "lanDhcpLeasedClients.html", "wirelessStatus.html",
                       self.RULE_PAGES["ipv4"]["page"], self.RULE_PAGES["ipv6"]["page"], "customServices.html",
                       "lanIPv6Config.html", "maptConfiguration.html", "deviceStatistics.html"])
        wan_html = self.page("wanStatus.html")
        wan = label_values(wan_html)
        # Firmware / serial are in every page header; the dashboard page itself takes ~8 s to render.
        firmware = _first(re.findall(r"Firmware Version<br>\s*<span>([^<]+)</span>", wan_html)) or ""
        serial = _first(re.findall(r"Serial Number<br>\s*<span>([^<]+)</span>", wan_html)) or ""
        model = _first(re.findall(r"_(JC[A-Z]?\d{3,5})_", firmware)) or "Jio Centrum"
        lan_clients = table_rows(self.page("lanDhcpLeasedClients.html"))
        wifi = table_rows(self.page("wirelessStatus.html"))
        rules = self.rules()
        services = self.services()
        lan6 = form_values(self.page("lanIPv6Config.html"))
        mapt_html = self.page("maptConfiguration.html", optional=True)
        mapt = form_values(mapt_html) if mapt_html else {}
        stats = self.statistics()

        return {
            "model": model,
            "firmware": firmware.strip(),
            "serial": serial.strip(),
            "wan": _wan_info(wan),
            "lan_ipv6": {"address": lan6.get("StaticIp", ""), "prefix_len": lan6.get("PrefixLength", ""),
                          "prefix_delegation": lan6.get("prefixDelegation") == "1"},
            "mapt_enabled": (mapt.get("enable") == "1") if mapt_html else None,     # None: the gateway didn't show it
            "lan_clients": _lease_rows(lan_clients),
            "wifi": [{"ssid": r[0], "security": r[1]} for r in wifi if r],
            "ipv4_rules": rules["ipv4"],
            "ipv6_rules": rules["ipv6"],
            "services": services,
            "stats": stats,
        }

    # ---- clients: DHCP leases + Wi-Fi associations, matched by MAC -----------------------
    def clients(self, ssids: list | None = None) -> list:
        """The gateway publishes no device names. Its Wi-Fi table has MAC, AP and time connected (no IP); its DHCP
        table has IPv4 / IPv6 / MAC. AP names ap1..ap6 are the SSIDs of wirelessStatus.html in order
        (ap1-3 = 2.4 GHz, ap4-6 = 5 GHz on this model, confirmed by per-AP traffic)."""
        self.prefetch(["lanDhcpLeasedClients.html", "wirelessClients.html"] + ([] if ssids is not None else ["wirelessStatus.html"]))
        leases = table_rows(self.page("lanDhcpLeasedClients.html"))
        assoc = table_rows(self.page("wirelessClients.html"))
        if ssids is None:
            ssids = [r[0] for r in table_rows(self.page("wirelessStatus.html")) if r]
        na = lambda v: "" if (v or "").strip() in ("", "Not Available") else v.strip()  # noqa: E731
        out: dict[str, dict] = {}
        for r in leases:
            if len(r) >= 3:
                mac = _norm_mac(r[2])
                out[mac] = {"mac": mac, "ipv4": na(r[0]), "ipv6": na(r[1]), "link": "lease"}
        for r in assoc:
            if len(r) < 2:
                continue
            mac = _norm_mac(r[1])
            n = int(r[0][2:]) if re.fullmatch(r"ap\d+", r[0] or "") else 0
            c = out.setdefault(mac, {"mac": mac, "ipv4": "", "ipv6": ""})
            c.update(link="wifi", ap=r[0], ssid=ssids[n - 1] if 0 < n <= len(ssids) else r[0],
                     band=("2.4 GHz" if n <= 3 else "5 GHz") if len(ssids) == 6 and n else "",
                     security=" ".join(x for x in (r[2] if len(r) > 2 else "", r[4] if len(r) > 4 else "") if x),
                     connected=_short_duration(r[5]) if len(r) > 5 else "", connected_s=_seconds(r[5] if len(r) > 5 else ""))
        for c in out.values():
            c["private_mac"] = bool(int(c["mac"][1], 16) & 2)   # locally administered = randomised (phones, laptops)
        return sorted(out.values(), key=lambda c: (c["link"] != "wifi", c.get("connected_s") or 0))

    # ---- statistics -------------------------------------------------------------
    def statistics(self) -> dict:
        """Port + Wi-Fi counters. Byte counters are 32-bit on this firmware and wrap at 4 GiB."""
        page = self.page("deviceStatistics.html")
        tables = [_all_rows(t) for t in re.findall(r"(?is)<table.*?</table>", page)]
        ports, aps = [], []
        for t in tables:
            if not t:
                continue
            head = [h.lower() for h in t[0]]
            if head and head[0] == "port":
                for r in t[1:]:
                    if len(r) >= 11:
                        ports.append({"port": r[0], "tx_pkts": _int(r[1]), "rx_pkts": _int(r[2]), "tx_bytes": _int(r[3]),
                                      "rx_bytes": _int(r[4]), "drop_tx": _int(r[5]), "drop_rx": _int(r[6]),
                                      "err_tx": _int(r[7]), "err_rx": _int(r[8]), "uptime": r[10]})
            elif head and head[0] == "ap name":
                for r in t[1:]:
                    if len(r) >= 10 and (_int(r[3]) or _int(r[4])):
                        aps.append({"ap": r[0], "rx_pkts": _int(r[1]), "tx_pkts": _int(r[2]),
                                    "rx_bytes": _int(r[3]), "tx_bytes": _int(r[4]), "err_rx": _int(r[5]), "err_tx": _int(r[6])})
        return {"ports": ports, "wifi": aps}

    # ---- extra details (Jio tab only; ~10 s once logged in) -----------------------------
    def details(self) -> dict:
        self.prefetch(["deviceStatus.html", "wirelessClients.html", "dmzHost.html", "dmzV6Host.html", "upnpConfig.html",
                       "dateAndTime.html", "lanStatus.html", "lanIPv4Config.html", "specificAttacks.html", "wifiOnOff.html"])
        dev = label_values(self.page("deviceStatus.html"))
        wifi_clients = table_rows(self.page("wirelessClients.html"))
        dmz4 = form_values(self.page("dmzHost.html"))
        dmz6 = form_values(self.page("dmzV6Host.html"))
        upnp_html = self.page("upnpConfig.html", optional=True)      # refused by firmware R2.61
        upnp = form_values(upnp_html) if upnp_html else {}
        tm_html = self.page("dateAndTime.html")
        tm, tmf = label_values(tm_html), form_values(tm_html)
        lan = label_values(self.page("lanStatus.html"))
        lan4 = form_values(self.page("lanIPv4Config.html"))
        atk = form_values(self.page("specificAttacks.html"))
        wifi_on = form_values(self.page("wifiOnOff.html")).get("wifiOn")
        first = lambda d, k: _first(_as_list(d.get(k))) or ""  # noqa: E731
        return {
            "system": {"model": first(dev, "Model Name"), "hardware": first(dev, "Hardware Version"),
                       "uptime": first(dev, "Uptime"), "wifi_enabled": wifi_on == "1"},
            "time": {"now": first(tm, "Current Router Time"), "zone": first(tm, "Time Zone"),
                     "ntp": tmf.get("enabled") == "1",
                     "servers": [s for s in (tmf.get("server1"), tmf.get("server2")) if s],
                     "resync_min": tmf.get("reSyncNtpVal")},
            "lan": {"mac": first(lan, "MAC Address"), "ipv4": first(lan, "IPv4 IP Address"),
                    "ipv6": [a for a in " ".join(_as_list(lan.get("IPv6 IP Address"))).split() if a],
                    "dhcp4": first(lan, "IPv4 DHCP Server"), "dhcp_relay": first(lan, "IPv4 DHCP Relay"),
                    "dhcp6": first(lan, "IPv6 DHCP Server"),
                    "dhcp_range": f"{lan4.get('dhcpStartIP', '')} – {lan4.get('dhcpStopIP', '')}".strip(" –"),
                    "lease_hours": lan4.get("dhcpLeaseTime")},
            "security": {
                "dmz4": dmz4.get("dmz.enableDmz") == "1", "dmz4_host": dmz4.get("dmz.ipAddr", ""),
                "dmz6": dmz6.get("dmz6.enableDmz") == "1", "dmz6_host": dmz6.get("dmz6.ipAddr", ""),
                "upnp": (upnp.get("upnpEnable") == "1") if upnp_html else None,   # None: the gateway didn't show it
                "wan_ping": atk.get("ExternalPing") == "1",
                "protections": {"Smurf": atk.get("SmurfAttack") == "1", "Ping of death": atk.get("PodAttack") == "1",
                                "Fraggle": atk.get("FraggleAttack") == "1", "DNS amplification": atk.get("DnsAmpAttack") == "1"},
            },
            "wifi_clients": [{"ap": r[0], "mac": r[1], "security": r[2], "connected": _short_duration(r[5]) if len(r) > 5 else ""}
                             for r in wifi_clients if len(r) >= 2],
        }

    # ---- firewall ------------------------------------------------------------------
    RULE_PAGES = {
        "ipv4": {"page": "firewallRules.html", "prefix": "firewallRules", "table": "firewallRules",
                 "add": "button.add.firewallRules.firewallRules", "edit": "button.edit.firewallRules.firewallRules",
                 "save": "button.config.firewallRules.firewallRules"},
        "ipv6": {"page": "firewallRulesIPv6.html", "prefix": "firewallRules6", "table": "firewallRulesIPv6",
                 "add": "button.add.firewallRules.firewallRulesIPv6", "edit": "button.edit.firewallRules6.firewallRulesIPv6",
                 "save": "button.config.firewallRulesIPv6.firewallRulesIPv6"},
    }

    def rules(self) -> dict:
        self.prefetch([cfg["page"] for cfg in self.RULE_PAGES.values()] + ["customServices.html"])
        out = {}
        for fam, cfg in self.RULE_PAGES.items():
            rows = table_rows(self.page(cfg["page"]), with_ids=True)
            items = []
            for rid, r in rows:
                if fam == "ipv6" and len(r) >= 7:
                    items.append({"id": rid, "status": r[0], "direction": r[1], "service": r[2], "action": r[3],
                                  "schedule": r[4], "source": r[5], "destination": r[6]})
                elif fam == "ipv4" and len(r) >= 6:
                    items.append({"id": rid, "status": r[0], "direction": "Outbound", "service": r[1], "action": r[2],
                                  "schedule": r[3], "source": r[4], "destination": r[5]})
            out[fam] = items
        return out

    def rule_options(self) -> dict:
        """Service names the rule dialogs accept (built-ins + custom services) and schedules."""
        cfg = self.RULE_PAGES["ipv6"]
        dialog = self.post({cfg["add"] + ".-1": "add", "thispage": cfg["page"], "id": "-1"}, cfg["page"], ajax=True)
        return {"services": _select_options(dialog, "ServiceName"), "schedules": _select_options(dialog, "ScheduleName")}

    def add_rule(self, family: str, service: str, action: str, direction: str = "Inbound",
                 source: tuple[str, str, str] = ("0", "", ""), destination: tuple[str, str, str] = ("0", "", ""),
                 schedule: str = "No Schedule") -> None:
        self._submit_rule(family, None, service, action, direction, source, destination, schedule)

    def edit_rule(self, family: str, rule_id: str, service: str, action: str, direction: str = "Inbound",
                  source: tuple[str, str, str] = ("0", "", ""), destination: tuple[str, str, str] = ("0", "", ""),
                  schedule: str = "No Schedule") -> None:
        self._submit_rule(family, rule_id, service, action, direction, source, destination, schedule)

    def _submit_rule(self, family, rule_id, service, action, direction, source, destination, schedule) -> None:
        """Opens the router's add/edit dialog (as its UI does), then posts the form back."""
        cfg = self._rule_cfg(family)
        if action not in ("ACCEPT", "DROP"):
            raise JioError("Action must be ACCEPT or DROP")
        if rule_id is None:
            n = "-1"
            self.page(cfg["page"], fresh=True)
            dialog = self.post({cfg["add"] + ".-1": "add", "thispage": cfg["page"], "id": "-1"}, cfg["page"], ajax=True)
        else:
            n = _row_num(rule_id, cfg["prefix"])
            self.page(cfg["page"], fresh=True)
            dialog = self.post({f"{cfg['edit']}.{n}": "edit", "thispage": cfg["page"], "configRowId": n}, cfg["page"], ajax=True)
        allowed = _select_options(dialog, "ServiceName")
        if service not in allowed:
            raise JioError(f"Unknown service '{service}'. Create it under Custom services first.")
        data = {"thispage": cfg["page"], "token": _popup_token(dialog), "ServiceName": service, "Action": action,
                "ScheduleName": schedule or "No Schedule", f"{cfg['save']}.{n}": "Save"}
        log_level = re.search(r'<input[^>]*type="radio"[^>]*checked[^>]*name="LogLevel"[^>]*value="(\d+)"', dialog)
        if log_level:  # IPv4 dialog only; keep whatever the rule had (new rules: the form default)
            data["LogLevel"] = log_level.group(1)
        if family == "ipv6":
            if direction not in ("Inbound", "Outbound"):
                raise JioError("Direction must be Inbound or Outbound")
            data["Direction"] = direction
        # The browser only submits address fields that are enabled for the chosen type.
        for prefix, (kind, start, end) in (("Source", source), ("Destination", destination)):
            if kind not in ("0", "1", "2"):
                raise JioError(f"{prefix} type must be any, single or range")
            data[f"{prefix}AddressType"] = kind
            if kind in ("1", "2"):
                _check_ip(start, family)
                data[f"{prefix}AddressStart"] = start
            if kind == "2":
                _check_ip(end, family)
                data[f"{prefix}AddressEnd"] = end
        self.post(data, cfg["page"])

    def delete_rule(self, family: str, rule_id: str) -> None:
        cfg = self._rule_cfg(family)
        self._row_action(cfg["page"], {f"{cfg['prefix']}.checkbox": _row_num(rule_id, cfg["prefix"]),
                                       f"button.delete.{cfg['prefix']}.{cfg['table']}": "delete"})

    def set_rule_enabled(self, family: str, rule_id: str, enabled: bool) -> None:
        cfg = self._rule_cfg(family)
        status = "enable" if enabled else "disable"
        self._row_action(cfg["page"], {f"{cfg['prefix']}.checkbox": _row_num(rule_id, cfg["prefix"]),
                                       f"button.{status}.{cfg['prefix']}.{cfg['table']}": status})

    def _rule_cfg(self, family: str) -> dict:
        if family not in self.RULE_PAGES:
            raise JioError("family must be ipv4 or ipv6")
        return self.RULE_PAGES[family]

    def _row_action(self, page_name: str, fields: dict) -> None:
        """Mimics the UI's deleteRows()/changeRowStauts(): row id + button name + the page's form token."""
        page = self.page(page_name, fresh=True)
        m = re.search(r'id="tf1_form_hid_token"\s+value="([a-z]+)"', page)
        if not m:
            raise JioError(f"Could not find the form token on {page_name}")
        self.post({"thispage": page_name, "token": m.group(1), **fields}, page_name)

    # ---- custom services ---------------------------------------------------------------
    def services(self) -> list:
        return [{"id": rid, "name": r[0], "protocol": r[1], "ports": r[2]}
                for rid, r in table_rows(self.page("customServices.html"), with_ids=True) if len(r) >= 3]

    def add_service(self, name: str, protocol: str, port_start: int, port_end: int | None = None) -> None:
        if not re.fullmatch(r"[A-Za-z0-9_-]{1,32}", name or ""):
            raise JioError("Service name: letters, digits, - or _ (max 32)")
        proto = {"TCP": "6", "UDP": "17"}.get((protocol or "").upper())
        if not proto:
            raise JioError("Protocol must be TCP or UDP")
        port_end = port_end or port_start
        if not (1 <= int(port_start) <= int(port_end) <= 65535):
            raise JioError("Ports must be 1-65535 and start <= end")
        if any(s["name"] == name for s in self.services()):
            raise JioError(f"A service called {name} already exists")
        dialog = self.post({"button.add.customServices.customServices.-1": "add", "thispage": "customServices.html", "id": "-1"},
                           "customServices.html", ajax=True)
        self.post({
            "thispage": "customServices.html", "token": _popup_token(dialog), "ServiceName": name, "oldServiceName": "",
            "Protocol": proto, "PortType": "1", "DestinationPortStart": str(port_start),
            "DestinationPortEnd": str(port_end), "MultiPort": "",
            "button.config.customServices.customServices.-1": "Save",
        }, "customServices.html")

    def ensure_service(self, name: str, protocol: str, port: int) -> None:
        if not any(s["name"] == name for s in self.services()):
            self.add_service(name, protocol, port)

    def delete_service(self, service_id: str) -> None:
        self._row_action("customServices.html", {"customServices.checkbox": _row_num(service_id, "customServices"),
                                                  "button.delete.customServices.customServices": "delete"})

    def add_inbound_ipv6_rule(self, service: str, destination: str = "") -> None:
        self.add_rule("ipv6", service, "ACCEPT", "Inbound",
                      destination=("1", destination, "") if destination else ("0", "", ""))

    # ---- admin password -----------------------------------------------------------
    def change_password(self, new: str) -> None:
        problem = jio_password_problem(new)
        if problem:
            raise JioError(problem)
        # Administration > Users > Edit (the logged-in user) > Save - the gateway's real password change.
        # (changePassword.html is its "password expired" screen: it answers "saved" but changes nothing,
        # with either of its forms - tried 24 Nov 2026.) Group and idle timeout are sent back unchanged.
        page = self.page("users.html", fresh=True)
        row = next((rid for rid, r in table_rows(page, with_ids=True) if r and r[0] == self.username), None)
        if not row:
            raise JioError(f"User {self.username} is not in the gateway's Users list")
        n = _row_num(row, "users")
        dialog = self.post({f"button.edit.users.users.{n}": "edit", "thispage": "users.html", "configRowId": n},
                           "users.html", ajax=True)
        group = re.search(r'(?is)<option\s+SELECTED\s+value="([^"]+)"', dialog)
        timeout = re.search(r'name="loginTimeout"[^>]*value="(\d+)"', dialog)
        access = re.search(r'name="enableAccess"\s+value="([^"]*)"', dialog)
        if not (group and timeout and f'name="button.config.users.users.{n}"' in dialog and 'name="cfmPassword"' in dialog):
            raise JioError("The gateway's Edit user dialog looks different than expected - nothing was changed")
        reply = self.post({
            "thispage": "users.html", "token": _popup_token(dialog),
            "username": self.username, "password": new, "cfmPassword": new,
            "groupname": group.group(1), "enableAccess": access.group(1) if access else "1",
            "loginTimeout": timeout.group(1),
            f"button.config.users.users.{n}": "Save",
        }, "users.html")
        self.last_reply = reply   # kept for diagnostics
        # The gateway shows its result in a "msgError" box even on success. Only its explicit success text counts:
        # a password it doesn't like (e.g. no special character) gets NO message at all and is not saved.
        msg = " ".join(_plain_text(m) for m in re.findall(r'(?is)class="msg(?:Error|Success)"[^>]*>(.*?)</div>', reply))
        msg = " ".join(msg.split())
        if "updated successfully" not in msg.lower():
            raise JioError("The Jio Gateway did not save the new password" + (f": {msg[:200]}" if msg else
                           " (no confirmation - it silently refuses passwords it doesn't accept: use upper and lower "
                           "case letters, a digit and a special character such as @ # $ !, and not a password it had before)"))

    # ---- routing -------------------------------------------------------------------------
    # Live tables come from Diagnostics (the gateway's "Display the IPv4 / IPv6 Routing Table" buttons - no
    # settings change); static routes from staticRouting.html / ipv6Routing.html; routing mode (NAT or
    # classical routing of its own WAN side) from routingMode.html - read only here.
    def _diag(self, data: dict) -> str:
        r = self.s.post(self.cgi, data={**data, "thispage": "diagnostics.html"},
                        headers={"Referer": self.cgi + "?page=diagnostics.html", "X-Requested-With": "XMLHttpRequest"}, timeout=60)
        if "users.username" in r.text or "401 Unauthorized" in r.text:
            raise JioError("Jio session expired during diagnostics")
        return _plain_text(r.text)

    # Diagnostics page tools that only report (no settings change). Button names are the gateway's own.
    # tool -> (button, the field that carries the target or None). Ping / traceroute take "ip" (IPv4 form and IPv6
    # form alike); DNS lookup takes "nslookup".
    DIAG_TOOLS = {
        "ping": ({"button.ping.diagDisplay": "ping"}, "ip"),
        "ping6": ({"button.ping6.diagDisplay": "ping6"}, "ip"),
        "traceroute": ({"button.traceroute.diagDisplay": "traceroute"}, "ip"),
        "traceroute6": ({"button.traceroute6.diagDisplay": "traceroute6"}, "ip"),
        "dns": ({"button.dnslookup.diagDisplay": "dnslookup"}, "nslookup"),
        "route4": ({"button.ipv4RouteDisplay.diagDisplay": "ipv4Routing"}, None),
        "route6": ({"button.ipv6RouteDisplay.diagDisplay": "ipv6Routing"}, None),
    }

    def diagnose(self, tool: str, target: str = "") -> str:
        data, field = self.DIAG_TOOLS[tool]
        self.page("diagnostics.html", fresh=True)      # the UI opens the page before its buttons
        text = self._diag({**data, **({field: target} if field else {})})
        # the gateway indents its result with tabs and ends lines with CR
        return "\n".join(line.lstrip("\t") for line in text.replace("\r", "").splitlines()).strip()

    def routing(self) -> dict:
        self.prefetch(["staticRouting.html", "ipv6Routing.html", "routingMode.html"])
        v4_rows = _table_cells(self.page("staticRouting.html"))
        v6_rows = _table_cells(self.page("ipv6Routing.html"))
        mode = form_values(self.page("routingMode.html")).get("natSetting", "")
        static4 = [{"id": rid, "name": c[0], "destination": c[1], "mask": c[2], "gateway": c[3], "network": c[4],
                    "metric": c[5], "active": c[6].lower() == "yes"} for rid, c in v4_rows if len(c) >= 7]
        static6 = [{"id": rid, "name": c[0], "destination": c[1], "gateway": c[2], "network": c[3],
                    "metric": c[4], "active": c[5].lower() == "yes"} for rid, c in v6_rows if len(c) >= 6]
        self.page("diagnostics.html")      # the UI opens this page before its Display buttons
        table4 = _parse_route4(self._diag({"button.ipv4RouteDisplay.diagDisplay": "ipv4Routing"}))
        table6 = _parse_route6(self._diag({"button.ipv6RouteDisplay.diagDisplay": "ipv6Routing"}))
        return {"mode": {"1": "nat", "2": "routing"}.get(mode, mode), "static4": static4, "static6": static6,
                "table4": table4, "table6": table6}

    def add_static_route(self, name: str, destination: str, mask: str, gateway: str, metric: int = 2,
                         network: str = "Local", active: bool = True) -> None:
        """The gateway's own Add dialog (staticRouting.html -> + Add new), filled and saved."""
        if not re.fullmatch(r"[A-Za-z0-9_-]{1,32}", name or ""):
            raise JioError("Route name: letters, digits, - or _ (max 32)")
        for v, what in ((destination, "Destination"), (mask, "Subnet mask"), (gateway, "Gateway")):
            try:
                ipaddress.IPv4Address(v)
            except ValueError:
                raise JioError(f"{what} must be an IPv4 address") from None
        try:
            ipaddress.IPv4Network(f"{destination}/{mask}")
        except ValueError:
            raise JioError("Destination is not the start of that subnet (e.g. 192.168.0.0 / 255.255.255.0)") from None
        if network not in ("Local", "Internet"):
            raise JioError("Network must be Local or Internet")
        if not 1 <= int(metric) <= 15:
            raise JioError("Metric must be 1-15")
        if any(r["name"] == name for r in self.routing_static()):
            raise JioError(f"A route named {name} already exists")
        self.page("staticRouting.html", fresh=True)
        dialog = self.post({"button.add.route.staticRouting.-1": "add", "thispage": "staticRouting.html", "id": "-1"},
                           "staticRouting.html", ajax=True)
        reply = self.post({"thispage": "staticRouting.html", "token": _popup_token(dialog), "routeName": name,
                           "active": "1" if active else "0", "dstIpAddr": destination, "ipSNetMask": mask,
                           "interfaceName": network, "gwIpAddr": gateway, "metric": str(int(metric)),
                           "button.config.route.staticRouting.-1": "Save"}, "staticRouting.html")
        if not any(r["name"] == name for r in self.routing_static()):
            msg = _first(re.findall(r'(?is)class="msgError"[^>]*>\s*<p>(.*?)</p>', reply)) or "the route is not in the table afterwards"
            raise JioError(f"The Jio Gateway did not add the route: {_plain_text(msg)[:200]}")

    ROUTE_FIELDS = ("routeName", "active", "dstIpAddr", "ipSNetMask", "interfaceName", "gwIpAddr", "metric")

    def static_route_dialog(self, route_id: str) -> dict:
        """Opens the row's Edit dialog the way the gateway's page does (Edit, then Cancel: nothing is saved) and
        returns what it holds. Used before a save, and on its own to check the request format."""
        if not any(r["id"] == route_id for r in self.routing_static()):
            raise JioError("That route is not in the table")
        n = _row_num(route_id, "route")
        dialog = self.post({f"button.edit.route.staticRouting.{n}": "edit", "thispage": "staticRouting.html", "configRowId": n},
                           "staticRouting.html", ajax=True)
        values = form_values(dialog)
        for sel in ("interfaceName", "active"):
            m = re.search(rf'(?is)<select[^>]*name="{sel}"[^>]*>(.*?)</select>', dialog)
            if m:
                chosen = re.search(r'(?is)<option[^>]*selected[^>]*value="([^"]*)"|<option[^>]*value="([^"]*)"[^>]*selected', m.group(1))
                if chosen:
                    values[sel] = chosen.group(1) or chosen.group(2)
        active_box = re.search(r'(?is)<input[^>]*name="active"[^>]*>', dialog)
        if active_box and 'type="checkbox"' in active_box.group(0).lower():
            values["active"] = "1" if re.search(r"\bchecked\b", active_box.group(0), re.I) else "0"
        save = f"button.config.route.staticRouting.{n}"
        return {"row": n, "save_button": save, "has_save": f'name="{save}"' in dialog,
                "token": bool(re.search(r'id="tf1_popupform_hid_token"', dialog)),
                "fields": {k: values.get(k) for k in self.ROUTE_FIELDS}, "missing": [k for k in self.ROUTE_FIELDS if k not in values],
                "_html": dialog}

    def edit_static_route(self, route_id: str, name: str, destination: str, mask: str, gateway: str, metric: int,
                          network: str, active: bool) -> None:
        """The gateway's own Edit dialog for the row, filled and saved, then read back."""
        if not re.fullmatch(r"[A-Za-z0-9_-]{1,32}", name or ""):
            raise JioError("Route name: letters, digits, - or _ (max 32)")
        for v, what in ((destination, "Destination"), (mask, "Subnet mask")) + (((gateway, "Gateway"),) if gateway else ()):
            try:
                ipaddress.IPv4Address(v)
            except ValueError:
                raise JioError(f"{what} must be an IPv4 address") from None
        try:
            ipaddress.IPv4Network(f"{destination}/{mask}")
        except ValueError:
            raise JioError("Destination is not the start of that subnet (e.g. 192.168.0.0 / 255.255.255.0)") from None
        if network not in ("Local", "Internet"):
            raise JioError("Network must be Local or Internet")
        if not 1 <= int(metric) <= 15:
            raise JioError("Metric must be 1-15")
        if any(r["name"] == name and r["id"] != route_id for r in self.routing_static()):
            raise JioError(f"A route named {name} already exists")
        self.page("staticRouting.html", fresh=True)
        d = self.static_route_dialog(route_id)
        if not d["has_save"] or not d["token"] or d["missing"]:
            raise JioError("The Jio Gateway's Edit dialog is not the expected one, so nothing was saved"
                           + (f" (missing: {', '.join(d['missing'])})" if d["missing"] else ""))
        if not gateway and d["fields"].get("gwIpAddr"):
            raise JioError("Gateway must be an IPv4 address")
        reply = self.post({"thispage": "staticRouting.html", "token": _popup_token(d["_html"]), "routeName": name,
                           "active": "1" if active else "0", "dstIpAddr": destination, "ipSNetMask": mask,
                           "interfaceName": network, "gwIpAddr": gateway, "metric": str(int(metric)),
                           d["save_button"]: "Save"}, "staticRouting.html")
        row = next((r for r in self.routing()["static4"] if r["name"] == name), None)
        if not row or row["active"] != bool(active) or row["destination"] != destination or str(row["metric"]) != str(int(metric)):
            msg = _first(re.findall(r'(?is)class="msgError"[^>]*>\s*<p>(.*?)</p>', reply)) or "the table does not show the change"
            raise JioError(f"The Jio Gateway did not save the route: {_plain_text(msg)[:200]}")

    def delete_static_route(self, route_id: str) -> None:
        if not any(r["id"] == route_id for r in self.routing_static()):
            raise JioError("That route is not in the table")
        self._row_action("staticRouting.html", {"route.checkbox": _row_num(route_id, "route"),
                                                "button.delete.route.staticRouting": "delete"})
        if any(r["id"] == route_id for r in self.routing_static()):
            raise JioError("The Jio Gateway did not delete the route")

    # ---- Wi-Fi on / off (Advanced > Wi-Fi On/Off) -------------------------------------------------
    def wifi_enabled(self) -> bool:
        m = re.search(r'name="wifiOn"\s+value="(\d)"', self.page("wifiOnOff.html", fresh=True))
        if not m:
            raise JioError("Could not read the Jio Gateway's Wi-Fi switch")
        return m.group(1) == "1"

    def set_wifi_enabled(self, on: bool) -> None:
        """The page's own form: wifiOn 1/0 + its token + Save. Every SSID of the gateway goes on or off together."""
        page = self.page("wifiOnOff.html", fresh=True)
        form = re.search(r'(?is)<form[^>]*id="tf1_frmWifiOnOff".*?</form>', page)
        token = re.search(r'name="token"\s+value="([a-z]+)"', form.group(0)) if form else None
        if not token or 'name="wifiOn"' not in form.group(0):
            raise JioError("The Jio Gateway's Wi-Fi page looks different than expected - nothing was changed")
        self.post({"thispage": "wifiOnOff.html", "token": token.group(1), "wifiOn": "1" if on else "0",
                   "button.config.wifiOnOff.wifiOnOff": "Save"}, "wifiOnOff.html")
        if self.wifi_enabled() != on:
            raise JioError("The Jio Gateway did not change its Wi-Fi")

    def routing_static(self) -> list:
        rows = _table_cells(self.page("staticRouting.html", fresh=True))
        return [{"id": rid, "name": c[0], "destination": c[1], "mask": c[2]} for rid, c in rows if len(c) >= 7]

    # ---- port forwarding (Security > Firewall > Port Forwarding) ------------------------------
    # The gateway forwards a *service* (built-in or custom: protocol + external port) to a LAN address and
    # internal port. RouterDash names the custom service after the forward, so one form covers both.
    def port_forwards(self, fresh: bool = False) -> dict:
        if not fresh:
            self.prefetch(["portForwarding.html", "customServices.html"])
        rows = _table_cells(self.page("portForwarding.html", fresh=fresh))
        svc = {s["name"]: s for s in self.services()}
        items = []
        for rid, c in rows:
            if len(c) < 6:
                continue
            s = svc.get(c[1])
            items.append({"id": rid, "action": c[0], "service": c[1], "enabled": c[2].lower() in ("enabled", "enable", "yes", "on"),
                          "status": c[2], "source": c[3], "destination": c[4], "internal_port": c[5],
                          "protocol": s["protocol"] if s else "", "external_port": s["ports"] if s else ""})
        return {"forwards": items, "services": list(svc.values())}

    def add_port_forward(self, name: str, protocol: str, port: int, ip: str, internal_port: int | None = None,
                         source: str = "") -> None:
        """Custom service `name` (protocol / external port; reused when it already matches) + the gateway's own
        Port Forwarding Add dialog, filled and saved, then read back."""
        if not re.fullmatch(r"[A-Za-z0-9_-]{1,32}", name or ""):
            raise JioError("Name: letters, digits, - or _ (max 32) - it becomes the gateway's service name")
        protocol = (protocol or "").upper()
        if protocol not in ("TCP", "UDP"):
            raise JioError("Protocol must be TCP or UDP")
        port, internal_port = int(port), int(internal_port or port)
        if not (1 <= port <= 65535 and 1 <= internal_port <= 65535):
            raise JioError("Ports must be 1-65535")
        _check_ip(ip, "ipv4")
        if source:
            _check_ip(source, "ipv4")
        current = self.port_forwards(fresh=True)
        existing = next((s for s in current["services"] if s["name"] == name), None)
        if existing and (existing["protocol"].upper() != protocol or existing["ports"] != f"{port}-{port}"):
            raise JioError(f"A service called {name} already exists ({existing['protocol']} {existing['ports']}) - pick another name")
        if any(f["service"] == name for f in current["forwards"]):
            raise JioError(f"{name} is already forwarded")
        self.page("portForwarding.html", fresh=True)
        dialog = self.post({"button.add.portForwarding.portForwarding.-1": "add", "thispage": "portForwarding.html", "id": "-1"},
                           "portForwarding.html", ajax=True)
        if not existing:
            if name in _select_options(dialog, "ServiceName"):
                raise JioError(f"{name} is a built-in service name on the gateway - pick another name")
            self.add_service(name, protocol, port)
            self.page("portForwarding.html", fresh=True)
            dialog = self.post({"button.add.portForwarding.portForwarding.-1": "add", "thispage": "portForwarding.html", "id": "-1"},
                               "portForwarding.html", ajax=True)
        if name not in _select_options(dialog, "ServiceName"):
            raise JioError(f"The service {name} is not offered by the gateway's Port Forwarding dialog")
        log_level = re.search(r'<input[^>]*type="radio"[^>]*checked[^>]*name="LogLevel"[^>]*value="(\d+)"', dialog)
        data = {"thispage": "portForwarding.html", "token": _popup_token(dialog), "Action": "ACCEPT", "ServiceName": name,
                "LogLevel": log_level.group(1) if log_level else "1",
                "SourceAddressType": "1" if source else "0", "DNATAddress": ip,
                "DestinationAddressType": "0", "DNATPort": str(internal_port),
                "button.config.portForwarding.portForwarding.-1": "Save"}
        if source:
            data["SourceAddressStart"] = source
        reply = self.post(data, "portForwarding.html")
        if not any(f["service"] == name for f in self.port_forwards(fresh=True)["forwards"]):
            msg = _first(re.findall(r'(?is)class="msgError"[^>]*>\s*<p>(.*?)</p>', reply)) or "it is not in the table afterwards"
            raise JioError(f"The Jio Gateway did not add the port forward: {_plain_text(msg)[:200]}")

    def delete_port_forward(self, rule_id: str) -> None:
        """Deletes the forward only; its custom service stays (Firewall > Custom services) - other rules may use it."""
        rule = next((f for f in self.port_forwards(fresh=True)["forwards"] if f["id"] == rule_id), None)
        if not rule:
            raise JioError("That port forward is not in the table")
        self._row_action("portForwarding.html", {"portForwarding.checkbox": _row_num(rule_id, "portForwarding"),
                                                 "button.delete.portForwarding.portForwarding": "delete"})
        if any(f["id"] == rule_id and f["service"] == rule["service"] for f in self.port_forwards(fresh=True)["forwards"]):
            raise JioError("The Jio Gateway did not delete the port forward")

    # ---- Client Access Control (Security > Firewall): the gateway's own client list ------------------------
    # One row per client it has seen: MAC, Action (Allow / Block), Alias (the device name), Description. The row's
    # Edit dialog changes Alias + Description; Block / Allow is the row's Disable / Enable action (changeRowStauts).
    CAC_PAGE = "clientAccessControl.html"

    def access_clients(self, fresh: bool = False) -> dict:
        page = self.page(self.CAC_PAGE, fresh=fresh)
        rows = []
        for tr in re.finditer(r'(?is)<tr class="gradeA" id="(\d+)" status="(\d)">(.*?)</tr>', page):
            cells = [html.unescape(" ".join(re.sub(r"(?s)<[^>]+>", " ", c).split()))
                     for c in re.findall(r"(?is)<td[^>]*>(.*?)</td>", tr.group(3))]
            if len(cells) >= 3:
                rows.append({"id": tr.group(1), "mac": cells[0].upper(), "action": cells[1], "name": cells[2],
                             "descr": cells[3] if len(cells) > 3 else "", "blocked": cells[1].lower() != "allow"})
        on = re.search(r'name="ClientAccessControlStatus"\s+value="(\d)"', page)
        return {"enabled": bool(on and on.group(1) == "1"), "clients": rows}

    def _cac_row(self, mac: str) -> dict:
        mac = (mac or "").upper().replace("-", ":")
        row = next((c for c in self.access_clients(fresh=True)["clients"] if c["mac"] == mac), None)
        if not row:
            raise JioError("That device is not in the Jio Gateway's client list (Security > Client Access Control)")
        return row

    def rename_client(self, mac: str, name: str) -> None:
        """Client Access Control > Edit: the gateway's own name for the device (letters, digits, space - .)."""
        name = (name or "").strip()
        if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9 .-]{0,63}", name):
            raise JioError("Name: letters, digits, spaces, - or . (max 64)")
        row = self._cac_row(mac)
        n = row["id"]
        dialog = self.post({f"button.edit.clientAccessControl.clientAccessControl.{n}": "edit", "thispage": self.CAC_PAGE,
                            "configRowId": n}, self.CAC_PAGE, ajax=True)
        self.post({"thispage": self.CAC_PAGE, "token": _popup_token(dialog), "alias": name, "descr": row["descr"],
                   f"button.config.clientAccessControl.clientAccessControl.{n}": "Save"}, self.CAC_PAGE)
        if self._cac_row(mac)["name"] != name:
            raise JioError("The Jio Gateway did not save the new name")

    def set_client_blocked(self, mac: str, blocked: bool) -> None:
        """The row's Disable (block) / Enable (allow) action, then read back."""
        row = self._cac_row(mac)
        if row["blocked"] == blocked:
            return
        op = "disable" if blocked else "enable"
        self._row_action(self.CAC_PAGE, {"clientAccessControl.checkbox": row["id"],
                                         f"button.{op}.clientAccessControl.clientAccessControl": op})
        if self._cac_row(mac)["blocked"] != blocked:
            raise JioError(f"The Jio Gateway did not {'block' if blocked else 'allow'} the device")

    # ---- LAN IPv4 Reserved IPs (fixed addresses) -----------------------------------------------------------
    RES_PAGE = "lanIPv4ReservedIPs.html"

    def reservations(self, fresh: bool = False) -> list:
        return [{"id": _row_num(rid, "lanIPv4ReservedIPs"), "name": c[0], "ip": c[1], "mac": c[2].upper()}
                for rid, c in _table_cells(self.page(self.RES_PAGE, fresh=fresh)) if len(c) >= 3]

    def save_reservation(self, name: str, ip: str, mac: str, row_id: str = "-1") -> None:
        """Add (row_id -1) or edit a reserved address with the gateway's own dialog, then read back."""
        name, mac = (name or "").strip(), (mac or "").strip().upper().replace("-", ":")
        if not name or len(name) > 32 or name[0] == " " or re.search(r"['\";|]", name):
            raise JioError("Name: up to 32 characters, no quotes, | or ;")
        _check_ip(ip, "ipv4")
        if not ip.startswith("192.168.29."):
            raise JioError("The address must be on the Jio Gateway's network (192.168.29.x)")
        if not re.fullmatch(r"([0-9A-F]{2}:){5}[0-9A-F]{2}", mac):
            raise JioError("MAC address looks like AA:BB:CC:DD:EE:FF")
        others = [r for r in self.reservations(fresh=True) if r["id"] != row_id]
        if any(r["ip"] == ip for r in others):
            raise JioError(f"{ip} is already reserved")
        if any(r["mac"] == mac for r in others):
            raise JioError(f"{mac} already has a fixed address")
        if row_id == "-1":
            dialog = self.post({"button.add.lanIPv4ReservedIPs.lanIPv4ReservedIPs.-1": "add", "thispage": self.RES_PAGE, "id": "-1"},
                               self.RES_PAGE, ajax=True)
        else:
            dialog = self.post({f"button.edit.lanIPv4ReservedIPs.lanIPv4ReservedIPs.{row_id}": "edit", "thispage": self.RES_PAGE,
                                "configRowId": row_id}, self.RES_PAGE, ajax=True)
        reply = self.post({"thispage": self.RES_PAGE, "token": _popup_token(dialog), "Cname": name, "startAddr": ip,
                           "macAddr": mac.lower(), f"button.config.lanIPv4ReservedIPs.lanIPv4ReservedIPs.{row_id}": "Save"},
                          self.RES_PAGE)
        if not any(r["ip"] == ip and r["mac"] == mac and r["name"] == name for r in self.reservations(fresh=True)):
            why = _first(re.findall(r'(?is)class="msgError"[^>]*>(.*?)</', reply))
            raise JioError(f"The Jio Gateway did not save the fixed address{': ' + _plain_text(why).strip() if why else ''}")

    def delete_reservation(self, row_id: str) -> None:
        if not any(r["id"] == row_id for r in self.reservations(fresh=True)):
            raise JioError("That fixed address is not in the table")
        self._row_action(self.RES_PAGE, {"lanIPv4ReservedIPs.checkbox": row_id,
                                         "button.delete.lanIPv4ReservedIPs.lanIPv4ReservedIPs": "delete"})
        if any(r["id"] == row_id for r in self.reservations(fresh=True)):
            raise JioError("The Jio Gateway did not delete the fixed address")

    # ---- CPU / memory -----------------------------------------------------------------
    def session_copy(self) -> tuple:
        """What a side request needs to use this login without holding the session lock."""
        return self.cgi, self.s.cookies.copy(), dict(self.s.headers)

    # ---- live view: the often-changing part of the Jio page ---------------------------------
    LIVE_PAGES = ("wanStatus.html", "lanDhcpLeasedClients.html", "wirelessClients.html", "deviceStatistics.html")

    @classmethod
    def live_from_pages(cls, pages: dict, ssids: list) -> dict:
        """WAN state, leases, clients and port counters from pages read by fetch_pages() - same parsing as summary()."""
        view = cls.__new__(cls)               # no session: page() only serves the pages handed in
        view._cache = dict(pages)
        wan = _wan_info(label_values(pages["wanStatus.html"]))
        leases = _lease_rows(table_rows(pages["lanDhcpLeasedClients.html"]))
        clients = view.clients(ssids)         # uses lanDhcpLeasedClients + wirelessClients from the cache
        stats = view.statistics()             # uses deviceStatistics from the cache
        return {"wan": wan, "lan_clients": leases, "clients": clients, "stats": stats}


def fetch_pages(cgi: str, cookies, headers: dict, names, parallel: int = 4) -> dict | None:
    """Reads pages with a copy of a kept login, without holding the session lock (so button actions never wait
    behind a background read). None when any page comes back logged out - the caller then logs in again once."""
    def get(name):
        with requests.Session() as s:
            s.headers.update(headers)
            s.cookies.update(cookies)
            try:
                r = s.get(cgi, params={"page": name}, headers={"Referer": cgi}, timeout=20)
            except requests.RequestException:
                return name, None
            return name, (r.text if _logged_in(r.text) else None)

    with ThreadPoolExecutor(parallel) as ex:
        out = dict(ex.map(get, names))
    return out if all(v is not None for v in out.values()) else None


def _wan_info(wan: dict) -> dict:
    ipv6 = [a for a in _as_list(wan.get("IPv6 IP Address")) if not a.lower().startswith("fe80")]
    v4 = _first(_as_list(wan.get("IPv4 IP Address"))) or ""
    v4_ip = v4.split("/")[0].strip()
    return {
        "ipv4": v4_ip,
        "ipv4_mask": v4.split("/")[1].strip() if "/" in v4 else "",
        "cgnat": is_cgnat(v4_ip),
        "ipv4_state": _first(_as_list(wan.get("IPv4 Connection State"))) or "",
        "ipv6": ipv6,
        "ipv6_state": _first(_as_list(wan.get("IPv6 Connection State"))) or "",
        "ipv6_type": _first(_as_list(wan.get("IPv6 Connection Type"))) or "",
        "gpon": _first(_as_list(wan.get("GPON State"))) or "",
        "dns4": _first(_as_list(wan.get("IPv4 Primary DNS"))) or "",
        "dns6": _first(_as_list(wan.get("IPv6 Primary DNS"))) or "",
    }


def _lease_rows(rows: list) -> list:
    return [{"ipv4": r[0], "ipv6": "" if r[1] == "Not Available" else r[1], "mac": r[2]} for r in rows if len(r) >= 3]


def read_utilization(cgi: str, cookies, headers: dict) -> dict:
    """CPU and memory use, from the request the gateway's own dashboard sends for its Refresh button
    (POST dashboard.html&getmemory=getmemory -> {"User":2,"Kernel":9,"IdleTime":89,"IOs":0,"Free":36.1,"Occupied":63.9}).
    Read-only. The gateway measures before it answers, so this takes ~8-10 s; other pages load meanwhile."""
    with requests.Session() as s:
        s.headers.update(headers)
        s.cookies.update(cookies)
        try:
            r = s.post(cgi, params={"page": "dashboard.html", "getmemory": "getmemory"}, data={"temp": "temp"},
                       headers={"Referer": cgi + "?page=dashboard.html", "X-Requested-With": "XMLHttpRequest"}, timeout=30)
        except requests.RequestException as e:
            raise JioError(f"Jio Gateway not reachable: {e}") from e
    m = re.search(r"\{[^{}]*\}", r.text)
    if not m or "users.username" in r.text:
        raise JioError("Jio session expired while reading CPU / memory")
    try:
        d = json.loads(m.group(0))
        user, kernel, idle, io = (float(d[k]) for k in ("User", "Kernel", "IdleTime", "IOs"))
        free, used = float(d["Free"]), float(d["Occupied"])
    except (ValueError, KeyError, TypeError) as e:
        raise JioError(f"Unexpected CPU / memory reply: {m.group(0)[:80]}") from e
    return {"cpu": round(100 - idle, 1), "user": user, "kernel": kernel, "io": io, "idle": idle,
            "mem_used": used, "mem_free": free}


def jio_password_problem(pw: str) -> str:
    if not 8 <= len(pw) <= 32:
        return "Jio passwords must be 8-32 characters."
    if any(c in pw for c in "'\" |;"):
        return "Jio passwords cannot contain spaces, quotes, | or ;"
    if "jiocentrum" in pw.lower():
        return "Jio does not allow passwords containing 'jiocentrum'."
    if pw.isalnum():   # the gateway silently keeps the old password then (tested 24 Nov 2026)
        return "Jio passwords need a special character, such as @ # $ !"
    return ""


# ---- HTML parsing helpers ---------------------------------------------------------
class _LabelParser(HTMLParser):
    """Collects <label>text</label> followed by one or more <p>value</p> siblings."""

    def __init__(self) -> None:
        super().__init__()
        self.out: dict[str, list[str]] = {}
        self._in, self._buf, self._label = None, [], None

    def handle_starttag(self, tag, attrs):
        if tag in ("label", "p"):
            self._in, self._buf = tag, []

    def handle_endtag(self, tag):
        if tag != self._in:
            return
        text = " ".join("".join(self._buf).split())
        if tag == "label":
            self._label = text or None
        elif tag == "p" and self._label and text:
            self.out.setdefault(self._label, []).append(text)
        self._in = None

    def handle_data(self, data):
        if self._in:
            self._buf.append(data)


def label_values(page: str) -> dict:
    p = _LabelParser()
    p.feed(re.sub(r"(?is)<script\b.*?</script>", "", page))
    return p.out


def _logged_in(page: str) -> bool:
    """Every page of a valid admin session carries the logout link; a dropped / taken-over one does not."""
    return "401 Unauthorized" not in page and ("tf1_logoutAnchor" in page or "logOut" in page)


def _table_cells(page: str) -> list:
    """Rows of the records table with empty cells KEPT (table_rows drops them): positions then match the headers.
    The leading checkbox column is cut off by matching the header count."""
    m = re.search(r'(?is)<table[^>]*id="recordsData".*?</table>', page)
    if not m:
        return []
    heads = re.findall(r"(?is)<th[^>]*>(.*?)</th>", m.group(0))
    n = len([h for h in heads if re.sub(r"<[^>]+>|&nbsp;|\s", "", h)])
    out = []
    for tr in re.finditer(r'(?is)<tr([^>]*)>(.*?)</tr>', m.group(0)):
        cells = [html.unescape(" ".join(re.sub(r"(?s)<[^>]+>", " ", c).split()))
                 for c in re.findall(r'(?is)<td[^>]*>(.*?)</td>', tr.group(2))]
        if not any(cells):
            continue
        rid = _first(re.findall(r'\bid="([^"]+)"', tr.group(1))) or ""
        out.append((rid, cells[-n:] if n and len(cells) > n else cells))
    return out


def _plain_text(s: str) -> str:
    s = re.sub(r"(?is)<(script|style).*?</\1>", "", s)
    s = re.sub(r"(?i)<br\s*/?>|</tr>|</p>|</div>|</pre>", "\n", s)
    s = html.unescape(re.sub(r"<[^>]+>", "", s))
    return "\n".join(l.rstrip() for l in s.splitlines() if l.strip())


def _parse_route4(text: str) -> list:
    """`route -n`-style lines: Destination Gateway Genmask Flags Metric Ref Use Iface."""
    rows = []
    for line in text.splitlines():
        p = line.split()
        if len(p) == 8 and p[4].isdigit() and (p[0] == "default" or re.match(r"\d+\.\d+\.\d+\.\d+$", p[0])):
            rows.append({"destination": "0.0.0.0" if p[0] == "default" else p[0], "gateway": "" if p[1] in ("*", "0.0.0.0") else p[1],
                         "mask": p[2], "flags": p[3], "metric": p[4], "iface": p[7]})
    return rows


def _parse_route6(text: str) -> list:
    """`ip -6 route` lines; link-local fe80::/64 entries (one per interface) are left out."""
    rows = []
    for line in text.splitlines():
        p = line.split()
        if not p or not re.match(r"^(default|[0-9a-f:]+(/\d+)?)$", p[0], re.I) or p[0].lower().startswith("fe80"):
            continue
        kv = {p[i]: p[i + 1] for i in range(1, len(p) - 1)}
        if "dev" not in kv:
            continue
        rows.append({"destination": "::/0" if p[0] == "default" else p[0], "gateway": kv.get("via", ""), "iface": kv["dev"],
                     "metric": kv.get("metric", ""), "proto": kv.get("proto", "")})
    return rows


def table_rows(page: str, with_ids: bool = False):
    m = re.search(r'(?is)<table[^>]*id="recordsData".*?</table>', page)
    if not m:
        return []
    rows = []
    for tr in re.finditer(r'(?is)<tr([^>]*)>(.*?)</tr>', m.group(0)):
        cells = [html.unescape(" ".join(re.sub(r"(?s)<[^>]+>", " ", c).split()))
                 for c in re.findall(r'(?is)<td[^>]*>(.*?)</td>', tr.group(2))]
        cells = [c for c in cells if c]  # drops the empty checkbox column
        if not cells:
            continue
        if with_ids:
            rows.append((_first(re.findall(r'\bid="([^"]+)"', tr.group(1))) or "", cells))
        else:
            rows.append(cells)
    return rows


def form_values(page: str) -> dict:
    out = {}
    for tag in re.findall(r"(?is)<input\b[^>]*>", page):
        n = re.search(r'name="([^"]+)"', tag)
        v = re.search(r'value="([^"]*)"', tag)
        if n and n.group(1) not in out:
            out[n.group(1)] = html.unescape(v.group(1)) if v else ""
    return out


def _all_rows(table_html: str) -> list:
    return [[html.unescape(" ".join(re.sub(r"(?s)<[^>]+>", " ", c).replace("&nbsp;", " ").split()))
             for c in re.findall(r"(?is)<t[hd][^>]*>(.*?)</t[hd]>", tr)]
            for tr in re.findall(r"(?is)<tr[^>]*>(.*?)</tr>", table_html)]


def _select_options(page: str, name: str) -> list:
    m = re.search(rf'(?is)<select[^>]*name="{re.escape(name)}"[^>]*>(.*?)</select>', page)
    return [html.unescape(v) for v in re.findall(r'(?is)<option[^>]*value="([^"]*)"', m.group(1))] if m else []


def _check_ip(value: str, family: str) -> None:
    try:
        ip = ipaddress.ip_address((value or "").strip())
    except ValueError as e:
        raise JioError(f"'{value}' is not a valid IP address") from e
    if (family == "ipv4") != (ip.version == 4):
        raise JioError(f"{value} is not an {family.upper()} address")


def _norm_mac(m: str) -> str:
    return (m or "").strip().upper().replace("-", ":")


def _seconds(text: str) -> int:
    """'0 days, 0 hours, 7 minutes, 56 seconds' -> 476."""
    mult = {"day": 86400, "hour": 3600, "minute": 60, "second": 1}
    return sum(int(n) * mult[u] for n, u in re.findall(r"(\d+)\s*(day|hour|minute|second)", text or ""))


def _short_duration(text: str) -> str:
    """'1 days, 2 hours, 14 minutes, 28 seconds' -> '1d 2h 14m'."""
    parts = dict((u[0], int(n)) for n, u in re.findall(r"(\d+)\s*(day|hour|minute|second)", text or ""))
    d, h, m = parts.get("d", 0), parts.get("h", 0), parts.get("m", 0)
    return (f"{d}d " if d else "") + (f"{h}h " if d or h else "") + f"{m}m" if parts else text


def _row_num(row_id: str, prefix: str) -> str:
    """Table rows carry ids like 'firewallRules13'; the UI's deleteRows()/changeRowStauts()
    strip the row prefix and submit just '13' (IPv6 rows have bare ids already)."""
    rid = str(row_id)
    return rid[len(prefix):] if rid.startswith(prefix) and rid[len(prefix):].isdigit() else rid


def _int(v) -> int:
    try:
        return int(str(v).replace(",", ""))
    except ValueError:
        return 0


def _popup_token(dialog_html: str) -> str:
    m = re.search(r'name="token"\s+value="([a-z]+)"\s+id="tf1_popupform_hid_token"', dialog_html)
    if not m:
        raise JioError("Could not open the Jio dialog (no form token)")
    return m.group(1)


def is_cgnat(ip: str) -> bool:
    parts = ip.split(".")
    if len(parts) != 4 or not all(p.isdigit() for p in parts):
        return False
    a, b = int(parts[0]), int(parts[1])
    return a == 10 or (a == 100 and 64 <= b <= 127) or (a == 172 and 16 <= b <= 31) or (a == 192 and b == 168)


def _as_list(v):
    return v if isinstance(v, list) else ([v] if v else [])


def _first(v):
    return v[0] if v else None
