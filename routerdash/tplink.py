"""TP-Link (Archer, new "SG" web UI) client.

Login and request encryption is handled by the `tplinkrouterc6u` library; this module only
knows which forms to read/write. Endpoints were mapped from the router's own web UI
(Archer BE400, firmware 1.4.x) and should hold for other Archer models on the same UI.

Two request styles exist on this UI:
  * classic forms  - urlencoded body, `self.call(path, operation, **fields)`
  * "/v2/" forms   - JSON body (routing table, static routes), `self.v2(path, body)`
Both are AES-encrypted + signed the same way; only the body encoding differs.
"""
from __future__ import annotations

import base64
import ipaddress
import json
import re
import threading
import time
import urllib.parse
import uuid
from contextlib import contextmanager
from hashlib import sha256

import requests
from tplinkrouterc6u import TplinkRouterProvider, TplinkRouterSG

_LOCK = threading.Lock()  # the router allows one admin session at a time
# One logged-in client is kept and reused (login costs ~4 s, a request ~0.2-0.6 s). It is logged
# out after IDLE_LOGOUT seconds without use, so the router's own web page is only blocked while
# RouterDash is actively in use.
IDLE_LOGOUT = 60
_SHARED: dict = {"c": None, "key": None, "last": 0.0}


class TplinkError(Exception):
    pass


def drop_shared() -> None:
    """Log out the kept session (call with _LOCK held, or from reap_idle)."""
    c = _SHARED["c"]
    _SHARED.update(c=None, key=None, last=0.0)
    if c is not None:
        try:
            c.logout()
        except Exception:  # noqa: BLE001
            pass


def reap_idle() -> None:
    """Called periodically: log out once the kept session has been idle long enough."""
    if _SHARED["c"] is None or time.time() - _SHARED["last"] < IDLE_LOGOUT:
        return
    if _LOCK.acquire(blocking=False):
        try:
            if _SHARED["c"] is not None and time.time() - _SHARED["last"] >= IDLE_LOGOUT:
                drop_shared()
        finally:
            _LOCK.release()


def forget_session() -> None:
    """Drop the kept session (after a password change or settings change)."""
    with _LOCK:
        drop_shared()


class Repeat(list):
    """A list sent the way the router's own web UI sends arrays: one key=value pair per item
    (server_list=a&server_list=b&server_list=). A plain list is sent as one JSON value instead."""


def _enc(fields: dict) -> str:
    out: list[tuple[str, str]] = []
    for k, v in fields.items():
        if isinstance(v, Repeat):
            out += [(k, x if isinstance(x, str) else json.dumps(x, separators=(",", ":"))) for x in v]
        elif isinstance(v, (dict, list)):
            out.append((k, json.dumps(v)))
        elif isinstance(v, bool):
            out.append((k, str(v).lower()))
        else:
            out.append((k, v))
    return urllib.parse.urlencode(out)


def _js(v) -> str:
    """JSON the way the router UI's JSON.stringify writes it (no spaces)."""
    return json.dumps(v, separators=(",", ":"))


class TpLink:
    def __init__(self, host: str, password: str, username: str = "admin") -> None:
        if not password:
            raise TplinkError("No TP-Link password saved yet - add it under Settings.")
        self.host, self.password, self.username = host, password, username
        self._c = None

    # ---- session ----------------------------------------------------------
    def _client(self):
        try:
            c = TplinkRouterSG(self.host, self.password)
            c.authorize()
            return c
        except Exception:
            c = TplinkRouterProvider.get_client(self.host, self.password)
            c.authorize()
            return c

    def _shared_client(self):
        key = (self.host, self.password)
        c = _SHARED["c"]
        if c is not None and _SHARED["key"] == key and time.time() - _SHARED["last"] < IDLE_LOGOUT:
            try:  # cheap check that the router still accepts this session
                c.request("admin/network?form=status_ipv4", "operation=read")
                return c
            except Exception:  # noqa: BLE001 - expired / kicked by another login
                pass
        drop_shared()
        try:
            c = self._client()
        except Exception as e:  # noqa: BLE001
            raise TplinkError(f"Could not log in to TP-Link at {self.host}: {_short(e)}") from e
        _SHARED.update(c=c, key=key, last=time.time())
        return c

    @contextmanager
    def session(self):
        with _LOCK:
            self._c = self._shared_client()
            try:
                yield self
            finally:
                _SHARED["last"] = time.time()
                self._c = None

    # ---- live status (cheap, polled every few seconds) ------------------------
    def live(self) -> dict:
        st = self.safe("admin/status?form=all") or {}
        speed = self.safe("admin/status?form=wan_speed") or {}
        v4 = self.safe("admin/network?form=status_ipv4") or {}
        rates = self.client_rates()
        if not speed or rates is None:
            # session was taken over mid-sample (e.g. the router's own web page logged in):
            # drop it so the next tick logs in again, and record nothing rather than zeros
            drop_shared()
            raise TplinkError("TP-Link session lost during sampling - reconnecting")
        return {
            "t": time.time(),
            "down_bps": _bps(speed.get("down_speed")), "up_bps": _bps(speed.get("up_speed")),
            "cpu": _pct(st.get("cpu_usage")), "mem": _pct(st.get("mem_usage")),
            "clients": len(rates),
            "clients_5g": sum(1 for c in rates if c["band"].startswith("5")),
            "clients_24g": sum(1 for c in rates if c["band"].startswith("2.4")),
            "wan_uptime_s": v4.get("wan_ipv4_uptime"),
            "wg_connected": self.vpn_connections("wireguard"),
            "client_rates": rates,
        }

    def speeds(self) -> dict:
        """Only the two speed reads (WAN + per-client, ~0.4 s): the fast 2 s updates on the Traffic page."""
        speed = self.safe("admin/status?form=wan_speed") or {}
        rates = self.client_rates()
        if not speed or rates is None:
            drop_shared()
            raise TplinkError("TP-Link session lost during sampling - reconnecting")
        return {"t": time.time(), "down_bps": _bps(speed.get("down_speed")), "up_bps": _bps(speed.get("up_speed")),
                "clients": len(rates), "clients_5g": sum(1 for c in rates if c["band"].startswith("5")),
                "clients_24g": sum(1 for c in rates if c["band"].startswith("2.4")), "client_rates": rates}

    def client_rates(self) -> list | None:
        """Real-time per-client rates - the same call the TP-Link app's client list uses.
        Speeds come as bytes/s (they sum to the WAN speed); trafficUsage is bytes;
        txrate/rxrate are the Wi-Fi link rates in kbit/s; signal in dBm."""
        raw = self.safe("admin/smart_network?form=game_accelerator", "loadSpeed")
        if raw is None:
            return None
        rows = raw if isinstance(raw, list) else raw.get("list", []) if isinstance(raw, dict) else []
        out = []
        for r in rows:
            if r.get("ip") in (None, "", "0.0.0.0") or str(r.get("deviceTag", "")).lower() == "offline":
                continue
            band = str(r.get("deviceTag", ""))
            out.append({
                "mac": r.get("mac", ""), "name": r.get("deviceName") or r.get("mac", ""), "ip": r.get("ip", ""),
                "type": r.get("deviceType", ""), "band": {"wired": "Wired", "mlo": "MLO"}.get(band.lower(), band),
                "guest": bool(r.get("isGuest")),
                "down_bps": _bps(r.get("downloadSpeed")) or 0, "up_bps": _bps(r.get("uploadSpeed")) or 0,
                "usage": int(r.get("trafficUsage") or 0), "online_s": int(float(r.get("onlineTime") or 0)),
                "signal": r.get("signal") if isinstance(r.get("signal"), (int, float)) and r.get("signal") < 0 else None,
                "link_tx_mbps": round((r.get("txrate") or 0) / 1000) or None, "link_rx_mbps": round((r.get("rxrate") or 0) / 1000) or None,
            })
        out.sort(key=lambda c: -(c["down_bps"] + c["up_bps"]))
        return out

    def call(self, path: str, operation: str = "read", **fields):
        return self.call_body(path, {"operation": operation, **fields})

    def call_body(self, path: str, body: dict):
        """call() with the form fields as a dict - for forms whose fields clash with call()'s own names (e.g. "path")."""
        try:
            return self._c.request(path, _enc(body))
        except TplinkError:
            raise
        except Exception as e:  # noqa: BLE001 - turn the library's encrypted error into a readable one
            raise TplinkError(self._router_error(e, path)) from e

    # The router answers refusals with an encrypted {"errorcode": ...}; decrypt it and say it plainly.
    FRIENDLY_ERRORS = {
        "cant remove the last wireguard account when wireguard enable":
            "This is the last WireGuard device. The TP-Link Router only lets you delete it after the WireGuard server is turned off.",
        "exceeded max attempts": "Too many failed logins - the TP-Link Router has locked logins for a while.",
    }

    def _router_error(self, e: Exception, path: str) -> str:
        m = re.search(r'"data":"([^"]*)"', str(e))
        if not m or not m.group(1):
            return "The TP-Link Router session was interrupted (another login took over) - please try again."
        try:
            code = json.loads(self._c._aes_decrypt(m.group(1))).get("errorcode", "")
        except Exception:  # noqa: BLE001
            return "The TP-Link Router session was interrupted (another login took over) - please try again."
        return self.FRIENDLY_ERRORS.get(code) or f"The TP-Link Router refused the request ({path.split('?')[-1]}): {code or 'unknown error'}"

    def safe(self, path: str, operation: str = "read", **fields):
        try:
            return self.call(path, operation, **fields)
        except Exception:  # noqa: BLE001
            return None

    def v2(self, path: str, body: dict):
        """JSON-bodied request (the UI's "/v2/admin/..." endpoints; the /v2 prefix is dropped on the wire)."""
        c = self._c
        enc = c._aes_encrypt(json.dumps(body))
        c._hash = sha256(enc.encode()).hexdigest()
        sign = c._build_request_signature(len(enc))
        url = f"{c.host}/cgi-bin/luci/;stok={c._stok}/{path.lstrip('/').removeprefix('v2/')}"
        hdrs = c._headers_request.copy()
        hdrs["Content-Type"] = "application/json"
        r = requests.post(url, data=json.dumps({"sign": sign, "data": enc}), headers=hdrs,
                          cookies={"sysauth": c._sysauth}, timeout=20)
        text = r.text.strip()
        try:
            text = json.loads(text).get("data", text)
        except (ValueError, AttributeError):
            pass
        out = json.loads(c._aes_decrypt(text))
        if not out.get("success"):
            raise TplinkError(f"Router refused {path}: {out.get('errorcode', 'error')}")
        return out

    def v2_safe(self, path: str, body: dict):
        try:
            return self.v2(path, body)
        except Exception:  # noqa: BLE001
            return None

    def config_backup(self) -> tuple[bytes, str]:
        """The router's own configuration backup file (System > Backup & Restore > Back Up): the same multipart request
        as the web UI's backup() - operation=backup, unencrypted, session cookie. ONLY "backup" is ever sent to this
        form: the same endpoint also restores a file, and its sibling form resets to factory defaults."""
        c = self._c
        url = f"{c.host}/cgi-bin/luci/;stok={c._stok}/admin/firmware?form=config_multipart"
        hdrs = {k: v for k, v in c._headers_request.items() if k.lower() != "content-type"}
        hdrs["Cache-Control"] = "no-cache"
        r = requests.post(url, files={"operation": (None, "backup")}, headers=hdrs, cookies={"sysauth": c._sysauth}, timeout=90)
        body = r.content
        if r.status_code != 200 or len(body) < 64 or body[:1] in (b"{", b"["):
            raise TplinkError(f"The TP-Link Router did not return a backup file (HTTP {r.status_code}, {len(body)} bytes)")
        m = re.search(r'filename="?([^";]+)', r.headers.get("Content-Disposition", ""))
        return body, (m.group(1) if m else "config.bin")

    # ---- dashboard data -----------------------------------------------------
    def summary(self) -> dict:
        s = self.safe
        fw = s("admin/firmware?form=upgrade") or {}
        st = s("admin/status?form=all") or {}
        v4 = s("admin/network?form=status_ipv4") or {}
        v6 = s("admin/network?form=status_ipv6") or {}
        v6dyn = s("admin/network?form=wan_ipv6_dynamic") or {}
        lan6 = s("admin/network?form=lan_ipv6") or {}
        clients_raw = s("admin/status?form=client_status") or {}
        share_settings = s("admin/folder_sharing?form=settings") or []
        share_folders = s("admin/folder_sharing?form=partial") or []
        share_auth = s("admin/folder_sharing?form=auth") or {}
        guest_perm = s("admin/wireless?form=guest") or {}
        disks = s("admin/disk_setting?form=metadata") or {}
        wg_cfg = s("admin/wireguard?form=config") or {}
        wg_peers = s("admin/wireguard?form=account", "load") or []
        vpn_client_on = (s("admin/vpn?form=enable") or {}).get("enable")
        vpn_client = s("admin/vpn?form=wireguard") or {}
        dns = s("admin/network?form=wan_dohdot") or {}
        speed = s("admin/status?form=wan_speed") or {}

        clients = []
        for key, items in (clients_raw or {}).items():
            if isinstance(items, list):
                for c in items:
                    clients.append({
                        "name": c.get("hostname") or "",
                        "ip": c.get("ipaddr") or "",
                        "mac": c.get("macaddr") or "",
                        "link": c.get("wire_type") or ("wired" if "wired" in key else ""),
                    })
        # client_status leaves out Wi-Fi 7 MLO (multi-link) devices; the TP-Link app's own list (loadSpeed) has them
        known = {_mac(c["mac"]) for c in clients}
        for r in self.client_rates() or []:
            if _mac(r["mac"]) not in known:
                clients.append({"name": r["name"], "ip": r["ip"], "mac": _mac(r["mac"]).replace(":", "-"), "link": r["band"] or ""})
        clients.sort(key=lambda c: _ip_sort(c["ip"]))

        wan6 = (v6.get("wan_ipv6_ip6addr") or "").split("/")[0]
        lan6_prefix = lan6.get("slaac_prefix") or lan6.get("dhcp_prefix") or lan6.get("ndp_prefix") or ""

        return {
            "model": fw.get("model") or st.get("model") or "TP-Link",
            "hardware": fw.get("hardware_version", ""),
            "firmware": fw.get("firmware_version", ""),
            "lan_ip": v4.get("lan_ipv4_ipaddr", ""),
            "lan_mac": v4.get("lan_macaddr", ""),
            "wan": {
                "ipv4": v4.get("wan_ipv4_ipaddr", ""),
                "gateway": v4.get("wan_ipv4_gateway", ""),
                "dns": [d for d in (v4.get("wan_ipv4_pridns"), v4.get("wan_ipv4_snddns")) if d and d != "0.0.0.0"],
                "type": v4.get("wan_ipv4_conntype", ""),
                "mac": v4.get("wan_macaddr", ""),
                "uptime_s": v4.get("wan_ipv4_uptime"),
                "ipv6_enabled": v6.get("wan_ipv6_enable") == "on",
                "ipv6": "" if wan6 in ("", "::") else wan6.lower(),
                "ipv6_gateway": v6.get("wan_ipv6_gateway", ""),
                "ipv6_type": v6.get("wan_ipv6_conntype", ""),
                "prefix_delegation": v6dyn.get("ip_mode", ""),  # "prefix" = on, "non_temp" = off
            },
            "lan_ipv6": {"assign_type": lan6.get("assign_type", ""), "prefix": lan6_prefix},
            "cpu": _pct(st.get("cpu_usage")),
            "mem": _pct(st.get("mem_usage")),
            # wan_speed is live WAN throughput in BYTES/s (the router UI shows 8*value as bit/s)
            "speed": {"down_bps": _bps(speed.get("down_speed")), "up_bps": _bps(speed.get("up_speed"))},
            "secure_dns": {
                "mode": dns.get("dns_privacy", ""),       # dot / doh / none
                "strict": dns.get("dns_mode") == "strict",  # strict = no fallback to plain DNS
                "servers": [x for x in dns.get("server_list", []) if x],
            },
            "wifi": _wifi(st),
            "clients": clients,
            "storage": {
                "disks": [d.get("name", "").strip() for d in disks.get("list", [])],
                "available": st.get("storage_available"),
                "available_unit": st.get("storage_available_unit", ""),
                "auth": share_auth.get("authentication"),
                # Guest Network > Guest Permissions "Allow guests to access your local network" - on this firmware that
                # (not the folders' old guest_network field) decides whether guest Wi-Fi reaches the USB share
                "guest_access": guest_perm.get("access") == "on",
                "services": [
                    {"protocol": x.get("protocol"), "enabled": x.get("enable") == "on", "link": x.get("link"), "port": x.get("port")}
                    for x in share_settings if isinstance(x, dict)
                ],
                "folders": [
                    {"volume": f.get("volumn"), "path": f.get("path"), "writable": f.get("writable") == "on",
                     "guest_network": f.get("guest_network") == "on", "authentication": f.get("authentication")}
                    for f in share_folders if isinstance(f, dict)
                ],
            },
            "wireguard": {
                "enabled": bool(wg_cfg.get("enable")),
                # The router has no "is running" read-out ("wg_status" only tracks key
                # generation), so enabled is the best signal available.
                "running": bool(wg_cfg.get("enable")),
                "port": wg_cfg.get("listen_port", ""),
                "access": wg_cfg.get("access", ""),
                "address": wg_cfg.get("address", ""),
                "public_key": wg_cfg.get("public_key", ""),
                "peers": [_peer(p, i) for i, p in enumerate(wg_peers if isinstance(wg_peers, list) else [])],
                "connected": self.vpn_connections("wireguard"),
            },
            "vpn_client": {
                "enabled": vpn_client_on == "on",
                "endpoint": f'{vpn_client.get("endpoint_address", "")}:{vpn_client.get("endpoint_port", "")}'.strip(":"),
                "address": vpn_client.get("address", ""),
            },
            "traffic": self._traffic_or_none("today"),
            "routes": self.routes(),
        }

    # ---- traffic statistics ------------------------------------------------------
    def traffic(self, period: str = "today") -> dict:
        """Router-wide traffic history, returned in bytes (the router reports KiB).
        today = 24 clock-hour buckets from midnight; week / month = the last 7 / 30 days
        ending today (oldest first) - same as the router's own Traffic Statistics page."""
        en = self.safe("admin/traffic?form=traffic_enable")
        data = self.safe("admin/traffic?form=traffic_data", "get_device_traffic", mac="all", period_type=period)
        if en is None or (en.get("enable") and data is None):
            # a failed read (e.g. the session was taken over) must not look like "statistics off"
            raise TplinkError("Could not read traffic statistics from the TP-Link Router - try again")
        enabled, data = en.get("enable"), data or {}
        n = {"today": 24, "week": 7, "month": 30}.get(period, 24)
        kib = lambda v: int(v or 0) * 1024  # noqa: E731
        buckets = []
        for b in (data.get("traffic_list", []) or [])[:n]:
            buckets.append({
                "total": kib(b.get("total")),
                "top": [{"name": b.get("first_device_name", ""), "bytes": kib(b.get("first_device_total"))},
                        {"name": b.get("second_device_name", ""), "bytes": kib(b.get("second_device_total"))}],
                "other": kib(b.get("other_device_total")),
            })
        # shown exactly as the router reports it (its own Traffic Statistics page is the source of truth)
        total, average, notes = kib(data.get("total_traffic")), kib(data.get("average_traffic")), []
        top: dict[str, int] = {}
        for b in buckets:
            for t in b["top"]:
                if t["name"] and t["bytes"] and t["name"] != "unknow":
                    top[t["name"]] = top.get(t["name"], 0) + t["bytes"]
        exact = self.top_devices(period) if enabled else None
        return {
            "enabled": bool(enabled), "period": period,
            "total": total, "average": average,
            "buckets": buckets, "notes": notes,
            # the router's own top-5 per period (exact, with MACs); if it can't be read, the per-hour top-two sums
            "top_devices": exact if exact is not None else
            sorted(({"name": k, "bytes": v} for k, v in top.items()), key=lambda x: -x["bytes"])[:8],
            "top_exact": exact is not None,
        }

    def traffic_apps(self, period: str = "today") -> dict:
        """The same history by app (the router's Traffic Statistics > App view), in bytes. Each bucket names its top
        two apps; traffic the router could not match to an app ("unknown", appid 0) is kept apart from the named ones.
        available is False when this firmware has no app statistics, so the UI can leave the switch out."""
        en = self.safe("admin/traffic?form=traffic_enable")
        data = self.safe("admin/traffic?form=traffic_data", "get_app_traffic", appid="all", period_index="all", period_type=period)
        top = self.safe("admin/traffic?form=top_list", "get_app_list", mac="all", period_index="all", period_type=period)
        if en is None or data is None:          # a failed read (busy router, e.g. at start-up) is not "no app statistics"
            raise TplinkError("Could not read traffic statistics from the TP-Link Router - try again")
        if not isinstance(data, dict) or "traffic_list" not in data:
            return {"enabled": bool(en.get("enable")), "available": False, "period": period}
        n = {"today": 24, "week": 7, "month": 30}.get(period, 24)
        kib = lambda v: int(v or 0) * 1024  # noqa: E731
        unknown = lambda name: str(name or "").lower() in ("unknown", "unknow", "")  # noqa: E731  ("unknow" = empty slot)
        buckets = []
        for b in (data.get("traffic_list") or [])[:n]:
            slots = [(b.get("first_app_name"), kib(b.get("first_app_total"))), (b.get("second_app_name"), kib(b.get("second_app_total")))]
            buckets.append({
                "total": kib(b.get("total")),
                "top": [{"name": nm, "bytes": v} for nm, v in slots if not unknown(nm) and v],
                "unknown": sum(v for nm, v in slots if str(nm or "").lower() == "unknown"),
                "other": kib(b.get("other_app_total")),
            })
        apps, unk = [], {"bytes": 0, "down": 0, "up": 0}
        cats = self.app_categories()
        for a in ((top or {}).get("app_list") or []) if isinstance(top, dict) else []:
            row = {"name": a.get("name", ""), "bytes": kib(a.get("total")), "down": kib(a.get("downs")), "up": kib(a.get("ups")),
                   "appid": a.get("appid"), "categories": cats.get(a.get("appid"), [])}
            if a.get("appid") == 0 or unknown(row["name"]):
                unk = {k: unk[k] + row[k] for k in unk}
            elif row["bytes"]:
                apps.append(row)
        return {
            "enabled": bool(en.get("enable")), "available": True, "period": period,
            "total": kib(data.get("total_traffic")), "average": kib(data.get("average_traffic")),
            "buckets": buckets, "top_apps": sorted(apps, key=lambda x: -x["bytes"]), "unknown": unk,
        }

    # ---- per-device details (Traffic > a device) -------------------------------------------------------------
    # All from the router's own Traffic Statistics / Clients / Device Isolation / Parental Controls pages; the
    # write formats are the ones its web UI sends (see the notes on each method).
    @staticmethod
    def _kib(v) -> int:
        return int(v or 0) * 1024

    def top_devices(self, period: str) -> list | None:
        """The router's own top devices for a period (it lists 5), with MAC, download and upload, in bytes."""
        d = self.safe("admin/traffic?form=top_list", "get_device_list", appid="all", period_index="all", period_type=period)
        if not isinstance(d, dict) or not isinstance(d.get("dev_list"), list):
            return None
        out = []
        for x in d["dev_list"]:
            if not int(x.get("total") or 0):
                continue
            out.append({"mac": _mac(x.get("mac", "")), "name": "" if x.get("name") in (None, "unknow") else x.get("name", ""),
                        "type": "" if x.get("device_type") in (None, "unknow") else x.get("device_type", ""),
                        "bytes": self._kib(x.get("total")), "down": self._kib(x.get("downs")), "up": self._kib(x.get("ups"))})
        return sorted(out, key=lambda x: -x["bytes"])

    def known_devices(self) -> list:
        """Every device in the router's traffic statistics (online or not) - the device picker."""
        d = self.call("admin/traffic?form=list", "get_device_list") or {}
        seen, out = set(), []
        for x in d.get("dev_list") or []:
            m = _mac(x.get("mac", ""))
            if m and m not in seen:
                seen.add(m)
                out.append({"mac": m, "name": "" if x.get("name") in (None, "unknow") else x.get("name", "")})
        return sorted(out, key=lambda x: (x["name"] or "~").lower())

    def device_usage(self, mac: str, period: str) -> dict:
        n = {"today": 24, "week": 7, "month": 30}[period]
        d = self.call("admin/traffic?form=traffic_data", "get_device_traffic", mac=_dash(mac), period_type=period) or {}
        return {"total": self._kib(d.get("total_traffic")), "average": self._kib(d.get("average_traffic")),
                "buckets": [{"total": self._kib(b.get("total")), "down": self._kib(b.get("downs")), "up": self._kib(b.get("ups"))}
                            for b in (d.get("traffic_list") or [])[:n]]}

    def _app_rows(self, mac: str, period: str, index) -> tuple[list, dict]:
        """One top-5 app list (period_index "all", or one hour / day of the period), split into named apps and the
        router's "unknown"."""
        d = self.call("admin/traffic?form=top_list", "get_app_list", mac=_dash(mac), period_index=index, period_type=period) or {}
        cats = self.app_categories()
        apps, unk = [], {"bytes": 0, "down": 0, "up": 0}
        for a in d.get("app_list") or []:
            row = {"name": a.get("name", ""), "appid": a.get("appid"), "bytes": self._kib(a.get("total")),
                   "down": self._kib(a.get("downs")), "up": self._kib(a.get("ups")), "categories": cats.get(a.get("appid"), [])}
            if a.get("appid") == 0 or str(row["name"]).lower() in ("unknown", "unknow", ""):
                unk = {k: unk[k] + row[k] for k in unk}
            elif row["bytes"]:
                apps.append(row)
        return apps, unk

    def device_apps(self, mac: str, period: str, full: bool = False) -> dict:
        """The apps one device used in the period, with categories. The router names only its top 5 for a period, but
        it also keeps a top 5 for each hour (today) or day (week, month) - what its own Traffic page shows when a bar
        is clicked. full=True reads those too (one read per hour or day that had traffic) and adds up every app named
        in any of them. The top 5 keep the router's exact totals; an app found only in the hourly / daily lists has
        "min": True, since hours where it wasn't in the top 5 aren't counted."""
        apps, unk = self._app_rows(mac, period, "all")
        if not full:
            return {"apps": sorted(apps, key=lambda x: -x["bytes"]), "unknown": unk}
        exact = {a["appid"] or a["name"] for a in apps}
        extra: dict = {}
        usage = self.device_usage(mac, period)["buckets"]
        read = 0
        for i, b in enumerate(usage):
            if not b["total"]:
                continue
            read += 1
            for a in self._app_rows(mac, period, i)[0]:
                k = a["appid"] or a["name"]
                if k in exact:
                    continue
                x = extra.setdefault(k, dict(a, bytes=0, down=0, up=0, min=True))
                x["bytes"] += a["bytes"]; x["down"] += a["down"]; x["up"] += a["up"]  # noqa: E702
        return {"apps": sorted(apps + list(extra.values()), key=lambda x: -x["bytes"]), "unknown": unk, "full": True,
                "top": len(apps), "parts_read": read}

    def usage_all(self, period: str, progress=None) -> dict:
        """Every device the router has traffic statistics for, with its use in the period, and every app the router
        named for any of them (each device's top 5 apps, added up) - Traffic's "All devices" / "All apps". The router
        has no full list of either, so this reads one usage + one app list per device (a few seconds); cache it.
        progress(done, total, name), when given, is called before each device is read (the report's loading bar)."""
        live = {_mac(c["mac"]): c for c in self.client_rates() or []}
        devices, apps = [], {}
        known = self.known_devices()
        for i, d in enumerate(known):
            c = live.get(d["mac"]) or {}
            if progress:
                progress(i, len(known), c.get("name") or d["name"] or d["mac"])
            u = self.device_usage(d["mac"], period)
            down, up = sum(b["down"] for b in u["buckets"]), sum(b["up"] for b in u["buckets"])
            row = {"mac": d["mac"], "name": c.get("name") or d["name"], "type": c.get("type", ""), "online": bool(c),
                   "bytes": down + up, "down": down, "up": up, "apps": []}
            if down + up:
                for a in self.device_apps(d["mac"], period)["apps"]:
                    row["apps"].append(a["name"])
                    x = apps.setdefault(a["appid"] or a["name"], {"name": a["name"], "appid": a["appid"], "categories": a["categories"],
                                                                 "bytes": 0, "down": 0, "up": 0, "devices": 0})
                    x["bytes"] += a["bytes"]; x["down"] += a["down"]; x["up"] += a["up"]; x["devices"] += 1  # noqa: E702
            devices.append(row)
        return {"period": period, "t": time.time(), "devices": sorted(devices, key=lambda x: (-x["bytes"], (x["name"] or "~").lower())),
                "apps": sorted(apps.values(), key=lambda x: -x["bytes"])}

    def app_devices(self, appid: int, period: str) -> list:
        """Which devices used one app in the period (the router lists its top 5)."""
        d = self.call("admin/traffic?form=top_list", "get_device_list", appid=int(appid), period_index="all", period_type=period) or {}
        return [{"mac": _mac(x.get("mac", "")), "name": "" if x.get("name") in (None, "unknow") else x.get("name", ""),
                 "type": "" if x.get("device_type") in (None, "unknow") else x.get("device_type", ""),
                 "bytes": self._kib(x.get("total")), "down": self._kib(x.get("downs")), "up": self._kib(x.get("ups"))}
                for x in d.get("dev_list") or [] if int(x.get("total") or 0)]

    def app_categories(self) -> dict:
        """app id -> the router's categories for it (its app database, ~2100 apps in 14 categories). Read once a day."""
        if time.time() - _APP_CATS["t"] < 86400 and _APP_CATS["by_id"]:
            return _APP_CATS["by_id"]
        cats = self.safe("admin/smart_network?form=app_qos", "get_app_list")
        if not isinstance(cats, list):
            return _APP_CATS["by_id"]
        by_id: dict = {}
        for c in cats:
            for a in c.get("app_list") or []:
                by_id.setdefault(a.get("app_id"), [])
                if c.get("name") not in by_id[a.get("app_id")]:
                    by_id[a.get("app_id")].append(c.get("name"))
        _APP_CATS.update(t=time.time(), by_id=by_id)
        return by_id

    def _client_rows(self) -> list:
        raw = self.call("admin/smart_network?form=game_accelerator", "loadDevice")
        return raw if isinstance(raw, list) else (raw or {}).get("list", []) if isinstance(raw, dict) else []

    def client_controls(self, mac: str) -> dict:
        """One device's live row from the router's client list: speed limit, priority, link, speeds."""
        m = _mac(mac)
        rows = self._client_rows()
        row = next((r for r in rows if _mac(r.get("mac", "")) == m), None)
        mx = self.call("admin/smart_network?form=client_speed_limit", "read_max") or {}
        out = {"online": row is not None,
               "limit_max_kbps": {"down": int(mx.get("downloadLimitMax") or 0), "up": int(mx.get("uploadLimitMax") or 0)},
               "limit_rules_max": int(mx.get("max_rules") or 0)}
        if row:
            out.update({
                "name": row.get("deviceName", ""), "ip": row.get("ip", ""), "type": row.get("deviceType", ""),
                "band": {"wired": "Wired", "mlo": "MLO"}.get(str(row.get("deviceTag", "")).lower(), row.get("deviceTag", "")),
                "guest": bool(row.get("isGuest")), "host": row.get("host") == "HOST",
                "down_bps": _bps(row.get("downloadSpeed")) or 0, "up_bps": _bps(row.get("uploadSpeed")) or 0,
                "usage": int(row.get("trafficUsage") or 0), "online_s": int(float(row.get("onlineTime") or 0)),
                "signal": row.get("signal") if isinstance(row.get("signal"), (int, float)) and row.get("signal") < 0 else None,
                "link_tx_mbps": round((row.get("txrate") or 0) / 1000) or None, "link_rx_mbps": round((row.get("rxrate") or 0) / 1000) or None,
                "limit": {"on": row.get("enableLimit") == "on", "down_kbps": int(row.get("downloadLimit") or -1),
                          "up_kbps": int(row.get("uploadLimit") or -1)},
                "limits_in_use": sum(1 for r in rows if r.get("enableLimit") == "on"),
                "priority": {"on": bool(row.get("enablePriority")), "period": str(row.get("timePeriod") or "-1"),
                             "remain_s": int(row.get("remainTime") or 0)},
            })
        return out

    LIMIT_PRESETS = {"down": (1024, 10240), "up": (200, 2048)}   # the router page's quick choices, in Kbps

    def set_speed_limit(self, mac: str, on: bool, down_kbps: int, up_kbps: int) -> None:
        """Clients > a device > Speed limit. The web UI writes {mac, enableLimit on/off, downloadLimit, uploadLimit}
        in Kbps, -1 meaning no limit in that direction."""
        mx = self.call("admin/smart_network?form=client_speed_limit", "read_max") or {}
        for v, cap, what in ((down_kbps, int(mx.get("downloadLimitMax") or 0), "Download"), (up_kbps, int(mx.get("uploadLimitMax") or 0), "Upload")):
            if v != -1 and not (1 <= v <= (cap or 10 ** 7)):
                raise TplinkError(f"{what} limit must be between 1 Kbps and {cap // 1024} Mbps")
        if on and down_kbps == -1 and up_kbps == -1:
            raise TplinkError("Set a download or an upload limit (or turn the limit off)")
        rows = self._client_rows()
        row = next((r for r in rows if _mac(r.get("mac", "")) == _mac(mac)), None)
        if row is None:
            raise TplinkError("That device is not connected - the router sets speed limits on connected devices")
        if on and row.get("enableLimit") != "on" and sum(1 for r in rows if r.get("enableLimit") == "on") >= int(mx.get("max_rules") or 64):
            raise TplinkError(f"The router allows speed limits on {mx.get('max_rules')} devices at most")
        self.call("admin/smart_network?form=client_speed_limit", "write", mac=row.get("mac"),
                  enableLimit="on" if on else "off", downloadLimit=int(down_kbps), uploadLimit=int(up_kbps))

    PRIORITY_PERIODS = {"1": "1 hour", "2": "2 hours", "4": "4 hours", "-1": "Always"}

    @staticmethod
    def _priority_im(r: dict, enable: bool, period: str, mode: str = "period") -> dict:
        """The row the router UI sends for device priority (its QoS client table's toIM, timing = a period)."""
        tag = r.get("deviceTag", "")
        if r.get("isGuest") and re.fullmatch(r"2\.4G|5G|5G-1|5G-2|6G", str(tag)):
            tag = f"guest_{tag}"
        im = {"key": r.get("key"), "deviceType": r.get("deviceType"), "deviceName": r.get("deviceName"), "deviceTag": tag,
              "mac": r.get("mac"), "downloadSpeed": r.get("downloadSpeed"), "uploadSpeed": r.get("uploadSpeed"),
              "trafficUsage": r.get("trafficUsage"), "enablePriority": enable}
        if r.get("status") is not None:
            im["status"] = r.get("status")
        im.update({"timePeriod": period, "remainTime": r.get("remainTime"), "time_mode": mode,
                   "time_begin": r.get("time_begin") or "10:00", "time_end": r.get("time_end") or "18:00",
                   "repeat_weeks": r.get("repeat_weeks") or "Mon,Tue,Wed,Thu,Fri", "enableLimit": r.get("enableLimit")})
        return im

    def set_priority(self, mac: str, on: bool, period: str = "-1") -> None:
        """QoS > device priority, the way the router's own page does it:
        - which devices have priority: batch_set_device with the WHOLE list [{mac, name, type}] (adding = the list
          plus this device, removing = the list without it; offline priority devices stay in it);
        - how long it lasts (1, 2, 4 hours or always): update {key, new, old} on a device that already has priority."""
        if period not in self.PRIORITY_PERIODS:
            raise TplinkError("Priority lasts 1, 2 or 4 hours, or always")
        rows = self._client_rows()
        m = _mac(mac)
        row = next((r for r in rows if _mac(r.get("mac", "")) == m), None)
        if row is None:
            raise TplinkError("That device is not connected - the router sets priority on connected devices")
        has = [r for r in rows if r.get("enablePriority")]
        if bool(row.get("enablePriority")) != on:
            keep = [r for r in has if _mac(r.get("mac", "")) != m] + ([row] if on else [])
            self.call("admin/smart_network?form=game_accelerator", "batch_set_device",
                      client_list=_js([{"mac": r.get("mac"), "name": r.get("deviceName", ""), "type": str(r.get("deviceType") or "").lower()} for r in keep]))
        if not on:
            return
        row = next((r for r in self._client_rows() if _mac(r.get("mac", "")) == m), None)
        if row is None or not row.get("enablePriority"):
            raise TplinkError("The TP-Link Router did not turn priority on for this device - try again, or check QoS on the router")
        cur = str(row.get("timePeriod") or "-1")
        if row.get("time_mode") == "period" and cur == period:
            return
        old = self._priority_im(row, True, cur, row.get("time_mode") or "period")   # as the router has it now
        new = self._priority_im(row, True, period)
        self.call("admin/smart_network?form=device_priority", "update", key=row.get("key"), new=_js(new), old=_js(old))

    # ---- QoS (HomeShield > QoS) ----------------------------------------------------------------------------
    # Read and written exactly as the router's own QoS page does (its saved web code):
    #  - form=qos: read / write {enable on|off, up_band, max_up_band, up_unit, down_band, max_down_band, down_unit};
    #    the write passes enable through as read - QoS is switched by set_app_qos {enable: true|false};
    #  - form=app_qos: app_qos_info (limits, has_set_dpi_qos, qos_scene_info), get_app_list (the app catalog),
    #    set_app_qos {qos_scene_info: JSON list} (any subset of scenes), delete_scene {scene_list: JSON [id]};
    #  - scene: {id, name (base64 of UTF-8), priority (1.. for chosen, 0 otherwise), selected, icon, mode,
    #    is_accelerating, category_list (a category whose every app is chosen), app_list (the other app ids),
    #    accelerating_apps, is_all_apply}; a new custom scene gets a temporary id like "-48213957";
    #  - clients: game_accelerator batch_set_device {client_list: JSON [{mac, name, type}]} = the WHOLE list,
    #    then device_priority update {key, new, old} for how long (see set_priority).
    QOS_BW = "admin/smart_network?form=qos"
    QOS_APP = "admin/smart_network?form=app_qos"
    QOS_ICONS = ("audio", "file", "game", "home", "light", "like", "media", "meeting", "music", "read", "sleep", "social")

    def qos_catalog(self) -> list:
        """The apps QoS knows, by category: [{name, id, apps: [{id, name}]}]. Read once a day."""
        if time.time() - _QOS_CAT["t"] < 86400 and _QOS_CAT["list"]:
            return _QOS_CAT["list"]
        cats = self.call(self.QOS_APP, "get_app_list")
        out = [{"name": c.get("name", ""), "id": c.get("category_id"),
                "apps": [{"id": a.get("app_id"), "name": a.get("name", "")} for a in c.get("app_list") or []]}
               for c in (cats if isinstance(cats, list) else [])]
        if out:
            _QOS_CAT.update(t=time.time(), list=out)
        return out

    @staticmethod
    def _unb64(v: str) -> str:
        try:
            return base64.b64decode(str(v)).decode("utf-8")
        except Exception:  # noqa: BLE001 - not base64: show it as it is
            return str(v or "")

    @staticmethod
    def _qos_online(r: dict) -> bool:
        return str(r.get("deviceTag", "")).lower() != "offline" and r.get("ip") not in (None, "", "0.0.0.0")

    def qos(self) -> dict:
        bw = self.call(self.QOS_BW) or {}
        info = self.call(self.QOS_APP, "app_qos_info") or {}
        cat = self.qos_catalog()
        by_cat = {c["id"]: [a["id"] for a in c["apps"]] for c in cat}
        names = {a["id"]: a["name"] for c in cat for a in c["apps"]}
        scenes = []
        for x in info.get("qos_scene_info") or []:
            apps = list(x.get("app_list") or [])
            for cid in x.get("category_list") or []:
                apps += [a for a in by_cat.get(cid, []) if a not in apps]
            scenes.append({"id": str(x.get("id")), "mode": x.get("mode", ""), "icon": x.get("icon", ""),
                           "name": self._unb64(x.get("name", "")) if x.get("mode") == "custom" else "",
                           "selected": bool(x.get("selected")), "priority": int(x.get("priority") or 0),
                           "accelerating": bool(x.get("is_accelerating")), "all_apps": bool(x.get("is_all_apply")),
                           "accelerating_apps": [names.get(a, a if isinstance(a, str) else str(a)) for a in x.get("accelerating_apps") or []],
                           "apps": apps})
        rows = self._client_rows()
        clients = []
        for r in rows:
            if not r.get("enablePriority"):
                continue
            online, sched = self._qos_online(r), r.get("time_mode") == "schedule"
            period, remain = str(r.get("timePeriod") or "-1"), int(r.get("remainTime") or 0)
            clients.append({"mac": _mac(r.get("mac", "")), "name": r.get("deviceName", ""), "type": r.get("deviceType", ""),
                            "online": online, "timing": "schedule" if sched else period, "remain_s": remain,
                            "accelerating": online and (sched or period == "-1" or remain > 0)})
        devs: dict = {}
        for d in (self.safe(self.PCTRL, "getDevicesList") or {}).get("clientList") or []:
            m = _mac(d.get("mac", ""))
            if m:
                devs[m] = {"mac": m, "name": d.get("name") or m, "type": d.get("clientType", ""), "online": bool(d.get("online")),
                           "limit": False, "gaming": d.get("feature") == "gaming"}
        for r in rows:
            m = _mac(r.get("mac", ""))
            d = devs.setdefault(m, {"mac": m, "name": r.get("deviceName") or m, "type": r.get("deviceType", ""), "online": False,
                                    "limit": False, "gaming": False})
            d["online"] = d["online"] or self._qos_online(r)
            d["limit"] = r.get("enableLimit") == "on"
        num = lambda v, d=0: int(float(v)) if str(v or "").replace(".", "", 1).isdigit() else d  # noqa: E731
        return {"set_up": bool(info.get("has_set_dpi_qos")), "enabled": bw.get("enable") == "on",
                "bandwidth": {"down": num(bw.get("down_band"), 1), "up": num(bw.get("up_band"), 1),
                              "down_unit": bw.get("down_unit") or "mbps", "up_unit": bw.get("up_unit") or "mbps",
                              "max_down": num(bw.get("max_down_band"), 1000), "max_up": num(bw.get("max_up_band"), 1000)},
                "limits": {"scenes": num(info.get("selected_max_count"), 3), "custom": num(info.get("custom_scene_max_count"), 3),
                           "apps": num(info.get("app_max_count"), 0)},
                "scenes": scenes, "clients": clients,
                "devices": sorted(devs.values(), key=lambda d: (not d["online"], (d["name"] or "~").lower()))}

    def qos_state(self) -> dict:
        """Just on / set up, for the device page's Priority row."""
        bw = self.safe(self.QOS_BW) or {}
        info = self.safe(self.QOS_APP, "app_qos_info") or {}
        return {"enabled": bw.get("enable") == "on", "set_up": bool(info.get("has_set_dpi_qos"))}

    def qos_enable(self, on: bool) -> None:
        self.call(self.QOS_APP, "set_app_qos", enable=bool(on))

    def qos_bandwidth(self, down, up, down_unit: str, up_unit: str) -> None:
        cur = self.call(self.QOS_BW) or {}
        for v, unit, mx, what in ((down, down_unit, cur.get("max_down_band"), "Download"), (up, up_unit, cur.get("max_up_band"), "Upload")):
            if unit not in ("mbps", "kbps"):
                raise TplinkError("Bandwidth is in Mbps or Kbps")
            cap = int(float(mx or 1000)) * (1024 if unit == "kbps" else 1)
            if not (isinstance(v, int) and 1 <= v <= cap):
                raise TplinkError(f"{what} bandwidth must be 1 to {cap} {'Kbps' if unit == 'kbps' else 'Mbps'}")
        self.call(self.QOS_BW, "write", enable=cur.get("enable", "off"), up_band=up, max_up_band=cur.get("max_up_band"), up_unit=up_unit,
                  down_band=down, max_down_band=cur.get("max_down_band"), down_unit=down_unit)

    def qos_scenes(self, scenes: list, deleted: list | None = None) -> None:
        """Save the scene list: which are chosen and in what order, plus custom scenes made, changed or deleted."""
        info = self.call(self.QOS_APP, "app_qos_info") or {}
        raw = {str(x.get("id")): x for x in info.get("qos_scene_info") or []}
        dels = [i for i in (str(d) for d in deleted or []) if raw.get(i, {}).get("mode") == "custom"]
        chosen = sorted((x for x in scenes if x.get("selected") and str(x.get("id")) not in dels), key=lambda x: int(x.get("priority") or 99))
        if len(chosen) > int(info.get("selected_max_count") or 3):
            raise TplinkError(f"QoS speeds up {info.get('selected_max_count') or 3} scenes at most")
        rank = {str(x.get("id")): i + 1 for i, x in enumerate(chosen)}
        cat = self.qos_catalog()
        out, custom = [], 0
        for x in scenes:
            sid = str(x.get("id"))
            if sid in dels:
                continue
            if sid in raw:
                y = dict(raw[sid])
            elif re.fullmatch(r"-\d{1,9}", sid) and x.get("mode") == "custom":
                y = {"id": sid, "name": "", "priority": 0, "selected": False, "icon": "audio", "mode": "custom", "is_accelerating": False,
                     "category_list": [], "app_list": [], "accelerating_apps": [], "is_all_apply": False}
            else:
                continue
            y["selected"], y["priority"] = sid in rank, rank.get(sid, 0)
            if y.get("mode") == "custom":
                custom += 1
                name = str(x.get("name", "")).strip()
                if not 1 <= len(name) <= 20:
                    raise TplinkError("A scene name is 1 to 20 characters")
                if x.get("icon") not in self.QOS_ICONS:
                    raise TplinkError("Unknown scene icon")
                apps = [int(a) for a in x.get("apps") or [] if str(a).lstrip("-").isdigit()]
                if not apps:
                    raise TplinkError(f"Choose at least one app for {name}")
                mx = int(info.get("app_max_count") or 0)
                if mx and len(apps) > mx:
                    raise TplinkError(f"A scene holds {mx} apps at most")
                cats, rest = [], list(apps)
                for c in cat:                      # a category whose every app is chosen is sent as the category
                    ids = [a["id"] for a in c["apps"]]
                    if ids and all(a in apps for a in ids):
                        rest = [a for a in rest if a not in ids]
                        cats.append(c["id"])
                y.update(name=base64.b64encode(name.encode("utf-8")).decode("ascii"), icon=x["icon"], category_list=cats, app_list=rest)
            out.append(y)
        if custom > int(info.get("custom_scene_max_count") or 3):
            raise TplinkError(f"The router keeps {info.get('custom_scene_max_count') or 3} custom scenes at most")
        if dels:
            self.call(self.QOS_APP, "delete_scene", scene_list=_js([raw[i].get("id") for i in dels]))
        self.call(self.QOS_APP, "set_app_qos", qos_scene_info=_js(out))

    def qos_clients(self, clients: list) -> None:
        """Which devices go first (the whole list, as the router's page sends it), then how long for each."""
        want: dict = {}
        for c in clients:
            m, t = _mac(c.get("mac", "")), str(c.get("timing") or "-1")
            if not m:
                continue
            if t not in self.PRIORITY_PERIODS and t != "schedule":
                raise TplinkError("A client goes first for 1, 2 or 4 hours, or always")
            want[m] = t
        rows = self._client_rows()
        by = {_mac(r.get("mac", "")): r for r in rows}
        devs = {_mac(d.get("mac", "")): d for d in (self.safe(self.PCTRL, "getDevicesList") or {}).get("clientList") or []}
        if set(want) != {m for m, r in by.items() if r.get("enablePriority")}:
            lst = []
            for m in want:
                r, d = by.get(m), devs.get(m)
                if r:
                    lst.append({"mac": r.get("mac"), "name": r.get("deviceName", ""), "type": str(r.get("deviceType") or "").lower()})
                elif d:
                    lst.append({"mac": d.get("mac"), "name": d.get("name", ""), "type": str(d.get("clientType") or "").lower()})
                else:
                    raise TplinkError("The TP-Link Router doesn't know one of those devices any more - reload and try again")
            self.call("admin/smart_network?form=game_accelerator", "batch_set_device", client_list=_js(lst))
            by = {_mac(r.get("mac", "")): r for r in self._client_rows()}
        for m, t in want.items():
            r = by.get(m)
            if t == "schedule" or not r or not r.get("enablePriority"):
                continue
            cur = str(r.get("timePeriod") or "-1")
            if r.get("time_mode") == "period" and cur == t:
                continue
            old = self._priority_im(r, True, cur, r.get("time_mode") or "period")
            self.call("admin/smart_network?form=device_priority", "update", key=r.get("key"), new=_js(self._priority_im(r, True, t)), old=_js(old))

    def qos_setup(self, bandwidth: dict, scene_ids: list, clients: list) -> None:
        """First-time setup, in the router's own order: bandwidth, QoS on, scenes, clients."""
        self.qos_bandwidth(bandwidth.get("down"), bandwidth.get("up"), bandwidth.get("down_unit"), bandwidth.get("up_unit"))
        self.qos_enable(True)
        if scene_ids:
            info = self.call(self.QOS_APP, "app_qos_info") or {}
            ids = [str(i) for i in scene_ids]
            have = [x for x in info.get("qos_scene_info") or []]
            todo = [{"id": str(x.get("id")), "mode": x.get("mode"), "selected": str(x.get("id")) in ids,
                     "priority": ids.index(str(x.get("id"))) + 1 if str(x.get("id")) in ids else 0,
                     "name": self._unb64(x.get("name", "")), "icon": x.get("icon"),
                     "apps": list(x.get("app_list") or []) + [a for c in self.qos_catalog() if c["id"] in (x.get("category_list") or []) for a in (y["id"] for y in c["apps"])]}
                    for x in have]
            self.qos_scenes(todo)
        if clients:
            self.qos_clients(clients)

    # ---- Device isolation (Security > IoT / device isolation) ---------------------------------------------
    def isolation(self) -> dict:
        en = self.call("admin/iot_security?form=enable") or {}
        lst = self.call("admin/iot_security?form=isolated_list", "load") or []
        main = self.safe("admin/iot_security?form=isolated_devices_main", "load") or []
        iot = self.safe("admin/iot_security?form=isolated_devices_iot", "load") or {}
        host = _mac((self.safe("admin/smart_network?form=get_host_info") or {}).get("host_mac", ""))
        row = lambda x, net: {"mac": _mac(x.get("mac", "")), "name": x.get("name", ""), "type": x.get("device_type", ""),  # noqa: E731
                              "online": x.get("online"), "network": net}
        cands = [row(x, "main") for x in (main if isinstance(main, list) else [])]
        if isinstance(iot, dict) and iot.get("iot_network_status"):
            cands += [row(x, "iot") for x in iot.get("iot_device") or []]
        return {"enabled": bool(en.get("enable")), "host_mac": host,
                "isolated": [row(x, "") for x in (lst if isinstance(lst, list) else [])],
                "candidates": [c for c in cands if c["mac"] != host]}

    def set_isolation_enabled(self, on: bool) -> None:
        self.call("admin/iot_security?form=enable", "write", enable=bool(on))

    def isolate(self, macs: list) -> None:
        """Add devices to the isolated list: write {mac (one per device), totalNum}, as the router page does."""
        a = self.isolation()
        if not a["enabled"]:
            raise TplinkError("Turn Device Isolation on first")
        allowed = {c["mac"] for c in a["candidates"]}
        pick = [_mac(m) for m in macs if _mac(m) not in {x["mac"] for x in a["isolated"]}]
        if any(m == a["host_mac"] for m in pick):
            raise TplinkError("That is the computer running RouterDash - isolating it would cut this dashboard off.")
        bad = [m for m in pick if m not in allowed]
        if bad:
            raise TplinkError("The router can't isolate " + ", ".join(bad) + " (not on its list of devices to isolate)")
        if not pick:
            return
        try:
            self.call("admin/iot_security?form=isolated_list", "write", mac=Repeat([_dash(m) for m in pick]), totalNum=len(pick))
        except TplinkError as e:
            if "E22011" in str(e):
                raise TplinkError("The router's isolation list is full") from e
            if "E22012" in str(e):
                raise TplinkError("The router is busy - try again in a moment") from e
            raise

    def unisolate(self, mac: str) -> None:
        self.call("admin/iot_security?form=isolated_list", "remove", mac=_dash(mac))

    # ---- Parental Controls (HomeShield basic) ----------------------------------------------------------------
    PCTRL = "admin/avira_parental_control?form=avira_pactrl"
    PC_CATEGORIES = ["mature_content", "chat_messaging", "social", "online_shopping", "streaming_media", "file_sharing", "gaming"]

    @staticmethod
    def _hm(minutes) -> str:
        v = int(minutes or 0)
        return f"{v // 60:02d}:{v % 60:02d}"

    @staticmethod
    def _min(hm: str) -> str:
        m = re.fullmatch(r"([01]?\d|2[0-3]):([0-5]\d)", str(hm or ""))
        if not m:
            raise TplinkError(f"Not a time (HH:MM): {hm}")
        return str(int(m.group(1)) * 60 + int(m.group(2)))

    def parental(self) -> dict:
        tot = self.call(self.PCTRL, "getOwnerTotalData") or {}
        devs = self.call(self.PCTRL, "getDevicesList") or {}
        owners = tot.get("ownerList") or []
        owners = list(owners.values()) if isinstance(owners, dict) else owners
        out = []
        for o in owners:
            bt = o.get("bedtime") or {}
            ev = bt.get("everyday") or {}
            oid = str(o.get("ownerId"))
            free = self.safe(self.PCTRL, "getFreeWebsite", ownerId=oid) or {}
            out.append({
                "id": oid, "name": o.get("name", ""), "age": int(o.get("age") or 0),
                "blocked": bool(o.get("internetBlocked")), "today_online_min": int(o.get("todayOnlineTime") or 0),
                "devices": [_mac(c.get("mac", "")) for c in (o.get("clientList") or [])],
                "device_count": int(o.get("allDeviceCount") or len(o.get("clientList") or [])),
                "online_count": int(o.get("onlineDeviceCount") or 0),
                "categories": list(o.get("filterCategoriesList") or []),
                "websites": list(o.get("filterWebsiteList") or []),
                "allowed": list((free or {}).get("filterFreeWebsiteList") or []),
                "bedtime": {"on": bool(bt.get("enable")), "mode": bt.get("mode", "everyday"),
                            "from": self._hm(ev.get("bedtimeBegin")), "to": self._hm(ev.get("bedtimeEnd"))},
            })
        clients = devs.get("clientList") if isinstance(devs, dict) else devs
        return {
            "state": tot.get("state", ""),
            "limits": {"profiles": int(tot.get("totalOwnerMax") or 16), "active": int(tot.get("availableOwnerMax") or 16),
                       "devices": int(tot.get("clientPerOwnerMax") or 16), "websites": int(tot.get("filterWebsiteMax") or 32),
                       "allowed": int(tot.get("filterFreeWebsiteMax") or 32)},
            "profiles": out,
            "devices": [{"mac": _mac(c.get("mac", "")), "name": c.get("name", ""), "type": c.get("clientType", ""),
                         "online": bool(c.get("online")), "owner": str(c.get("ownerId"))} for c in clients or []],
        }

    def parental_details(self, oid: str) -> dict:
        """One profile's activity today, read the way the router's own page reads it (getTodayVisitSites and
        getBlockHistory - both read only). HomeShield Basic keeps today only; week and month reports are kept in
        TP-Link's cloud for the Tether app (HomeShield Pro), not on the router."""
        oid = str(oid)

        def num(v) -> int:
            try:
                return int(float(v or 0))
            except (TypeError, ValueError):
                return 0

        def items(v) -> list:
            return list(v.values()) if isinstance(v, dict) else list(v or [])

        errs, got = [], {}
        for key, op in (("vis", "getTodayVisitSites"), ("hist", "getBlockHistory")):
            try:
                got[key] = self.call(self.PCTRL, op, ownerId=oid) or {}
            except Exception as e:  # noqa: BLE001 - one part failing still shows the other
                got[key] = {}
                errs.append(f"{'Visited websites' if key == 'vis' else 'Blocked history'}: {e}")
        if len(errs) == 2:
            raise TplinkError(errs[0])
        vis, hist = got["vis"], got["hist"]
        return {
            "id": oid, "online_min": num(vis.get("todayOnlineTime")), "allow_min": num(vis.get("todayTotalAllowTime")),
            "visited": [{"url": str(w.get("url", "")), "minutes": num(w.get("spendTime")), "count": num(w.get("count")),
                         "blocked": bool(w.get("blocked"))} for w in items(vis.get("visitWebsiteList"))],
            "blocked": [{"url": str(w.get("url", "")), "at": num(w.get("blockTime")), "category": str(w.get("category") or ""),
                         "blocked": bool(w.get("blocked"))} for w in items(hist.get("websiteList"))],
            "errors": errs,
        }

    def parental_save(self, p: dict) -> None:
        """Add or edit a profile. The router page sends one addOwnerInList with the whole profile (ownerId -1 = new);
        lists go as JSON, the bedtime as minutes since midnight (the web page sets one every-day bedtime)."""
        cur = self.parental()
        oid = str(p.get("id") or "-1")
        if oid != "-1" and oid not in {x["id"] for x in cur["profiles"]}:
            raise TplinkError("That profile is no longer on the router - reload the page")
        if oid == "-1" and len(cur["profiles"]) >= cur["limits"]["profiles"]:
            raise TplinkError(f"The router keeps {cur['limits']['profiles']} profiles at most")
        name = str(p.get("name") or "").strip()
        if not 1 <= len(name) <= 64:
            raise TplinkError("Give the profile a name (up to 64 characters)")
        age = int(p.get("age") or 0)
        if not 0 <= age <= 18:
            raise TplinkError("Age is 1-17, 18+ or prefer not to say")
        known = {d["mac"]: d for d in cur["devices"]}
        macs = [_mac(m) for m in p.get("devices") or []]
        if any(m not in known for m in macs):
            raise TplinkError("A chosen device is no longer on the router's list - reload the page")
        if len(macs) > cur["limits"]["devices"]:
            raise TplinkError(f"A profile holds {cur['limits']['devices']} devices at most")
        cats = [c for c in p.get("categories") or [] if c in self.PC_CATEGORIES]

        def sites(v, cap, what):
            lst = [x.strip().lower() for x in (v or []) if str(x).strip()]
            for x in lst:
                if len(x) > 64 or re.search(r"[\s,]", x):
                    raise TplinkError(f"Not a website or keyword: {x}")
            lst = list(dict.fromkeys(lst))
            if len(lst) > cap:
                raise TplinkError(f"{what}: {cap} entries at most")
            return lst
        blocked = sites(p.get("websites"), cur["limits"]["websites"], "Blocked websites")
        allowed = sites(p.get("allowed"), cur["limits"]["allowed"], "Always allowed websites")
        both = set(blocked) & set(allowed)
        if both:
            raise TplinkError("A website can't be both blocked and always allowed: " + ", ".join(sorted(both)))
        bt = p.get("bedtime") or {}
        bedtime = {"enable": bool(bt.get("on")), "everyday": {"bedtimeBegin": self._min(bt.get("from") or "21:00"),
                                                             "bedtimeEnd": self._min(bt.get("to") or "07:00")}}
        self.call(self.PCTRL, "addOwnerInList", ownerId=oid, name=name, age=age, internetBlocked=bool(p.get("blocked")),
                  allDeviceMac=_js([known[m]["mac"].replace(":", "-") for m in macs]),
                  filterCategoriesList=_js(cats), filterWebsiteList=_js(blocked), bedtime=_js(bedtime),
                  filterFreeWebsiteList=_js(allowed))

    def parental_block(self, oid: str, blocked: bool) -> None:
        self.call(self.PCTRL, "internetBlock", ownerId=str(oid), internetBlocked=bool(blocked))

    def parental_delete(self, oid: str) -> None:
        self.call(self.PCTRL, "delOwnerInList", ownerList=_js([str(oid)]))

    # ---- Diagnostics (System Tools > Diagnostics): ping / traceroute run on the router itself -------------
    # Same requests as the router's page: start, then "continue" about once a second until finish == 1, then stop.
    DIAG_PATH = "admin/diag?form=diag"

    def diag(self, op: str, tool: str, target: str, count: int = 4, size: int = 64, ttl: int = 20) -> dict:
        kind = {"ping": 0, "traceroute": 1}[tool]
        fields: dict = {"type": kind, "ipaddr": target}
        if op == "start":
            fields.update({"ipaddr_ping": target, "count": count, "pktsize": size} if kind == 0
                          else {"ipaddr_trace": target, "ttl": ttl})
        r = self.call(self.DIAG_PATH, op, **fields) or {}
        fin = r.get("finish")
        return {"finish": str(fin) == "1", "result": r.get("result") or ""}

    def _traffic_or_none(self, period: str):
        try:
            return self.traffic(period)
        except TplinkError:
            return None

    # ---- Internet Config: WAN IPv4 / IPv6, Secure DNS, MAC address -------------------------------
    # Saves follow the router's own web UI exactly (its Internet / Quick Setup pages): the dynamic-IP write
    # sends back every field it read plus the manual DNS pair only when DNS is manual; Secure DNS writes
    # dns_privacy / dns_mode / server_list (lists are JSON-encoded, as the UI does); MAC clone writes
    # mac_clone_type (+ mac_custom).
    def internet(self) -> dict:
        s = self.safe
        st4 = s("admin/network?form=wan_ipv4_status") or {}
        st6 = s("admin/network?form=wan_ipv6_status") or {}
        dyn4 = s("admin/network?form=wan_ipv4_dynamic") or {}
        dyn6 = s("admin/network?form=wan_ipv6_dynamic") or {}
        if not dyn4:
            raise TplinkError("Could not read the TP-Link Router's internet settings - try again")
        protos4 = {p["value"]: p["name"] for p in (s("admin/network?form=wan_ipv4_protos") or [])}
        v6_names = {"dhcp6c": "Dynamic IP (DHCPv6)", "staticv6": "Static IP", "pppoev6": "PPPoE", "6to4": "6to4 Tunnel",
                    "6rd": "6rd", "passthrough": "Pass-Through (Bridge)"}   # the router lists internal codes
        protos6 = {p["value"]: v6_names.get(p["value"], p["name"]) for p in (s("admin/network?form=wan_ipv6_protos") or [])}
        dot = s("admin/network?form=wan_dohdot") or {}
        presets = {p: [x for x in ((s("admin/network?form=wan_dohdot", "get_list", dns_privacy=p) or {}).get("server_list") or [])
                       if isinstance(x, str) and x] for p in ("dot", "doh")}
        mac = s("admin/network?form=mac_clone_advanced") or {}
        lan6 = s("admin/network?form=lan_ipv6") or {}
        v6addr = (dyn6.get("ip6addr") or "").split("/")
        return {
            "ipv4": {
                "type": st4.get("conntype") or dyn4.get("conntype", ""), "type_name": protos4.get(st4.get("conntype") or dyn4.get("conntype", ""), ""),
                "types": protos4, "status": dyn4.get("conn_status", ""), "link": dyn4.get("link_status", ""),
                "ip": dyn4.get("ipaddr", ""), "netmask": dyn4.get("netmask", ""), "gateway": dyn4.get("gateway", ""),
                "dns_mode": dyn4.get("dns_mode", ""), "dns": [dyn4.get("pri_dns", ""), dyn4.get("snd_dns", "")],
                "manual_dns": [dyn4.get("manual_pridns", ""), dyn4.get("manual_snddns", "")],
                "auto_dns": [d for d in (dyn4.get("dyn_pridns"), dyn4.get("dyn_snddns")) if d and d != "0.0.0.0"],
                "mtu": dyn4.get("mtu", ""), "hostname": dyn4.get("hostname", ""), "unicast": dyn4.get("unicast") == "on",
            },
            "ipv6": {
                "enabled": st6.get("enable") == "on", "type": st6.get("conntype") or dyn6.get("conntype", ""),
                "type_name": protos6.get(st6.get("conntype") or dyn6.get("conntype", ""), ""), "types": protos6,
                "status": dyn6.get("conn_status", ""), "address": v6addr[0], "prefix_len": v6addr[1] if len(v6addr) > 1 else "",
                "ip_config": dyn6.get("ip_config", ""), "ip_mode": dyn6.get("ip_mode", ""), "prefix": dyn6.get("prefix", ""),
                "dns_mode": dyn6.get("dns_mode", ""), "dns": [dyn6.get("pri_dns", ""), dyn6.get("snd_dns", "")],
                "manual_dns": [dyn6.get("static_pridns", ""), dyn6.get("static_snddns", "")],
                "lan_assign": lan6.get("assign_type", ""),
            },
            "secure_dns": {"privacy": dot.get("dns_privacy", "none"), "mode": dot.get("dns_mode", "default"),
                           "servers": [x for x in dot.get("server_list", []) if x], "presets": presets},
            "mac": {"type": mac.get("mac_clone_type", "default"), "default": mac.get("mac_default", ""),
                    "custom": mac.get("mac_custom", ""), "computer": mac.get("mac_computer", "")},
        }

    def set_ipv4_dynamic(self, dns_mode: str, dns: list, mtu: str, hostname: str) -> None:
        cur = self.call("admin/network?form=wan_ipv4_dynamic")
        if (cur.get("conntype") or "") != "dhcp":
            raise TplinkError("The TP-Link Router isn't on Dynamic IP - change the connection type on the router itself.")
        if dns_mode not in ("dynamic", "static"):
            raise TplinkError("DNS must be automatic or manual")
        if dns_mode == "static":
            if not dns or not dns[0]:
                raise TplinkError("Enter at least a primary DNS server")
            for a in dns:
                if a:
                    _check_ipv4(a)
        if not re.fullmatch(r"\d{3,4}", str(mtu)) or not 576 <= int(mtu) <= 1500:
            raise TplinkError("MTU must be a number from 576 to 1500")
        if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9-]{0,62}", hostname or ""):
            raise TplinkError("Host name: letters, digits and - only (up to 63)")
        body = {k: cur.get(k, "") for k in ("conn_status", "link_status", "ipaddr", "netmask", "gateway", "pri_dns",
                                             "snd_dns", "dyn_pridns", "dyn_snddns", "unicast")}
        body.update(conntype="dhcp", dns_mode=dns_mode, mtu=str(mtu), hostname=hostname)
        if dns_mode != "dynamic":
            body.update(manual_pridns=dns[0], manual_snddns=(dns[1] if len(dns) > 1 and dns[1] else dns[0]))
        self.call("admin/network?form=wan_ipv4_dynamic", "write", **body)

    def set_ipv6_dynamic(self, dns_mode: str, dns: list, ip_mode: str, ip_config: str) -> None:
        cur = self.call("admin/network?form=wan_ipv6_dynamic")
        if (cur.get("conntype") or "") != "dhcp6c":
            raise TplinkError("The TP-Link Router's IPv6 isn't on Dynamic IP - change the IPv6 type on the router itself.")
        if dns_mode not in ("dynamic", "static"):
            raise TplinkError("IPv6 DNS must be automatic or manual")
        if ip_mode not in ("prefix", "non_temp"):
            raise TplinkError("Address mode must be prefix delegation or non-temporary address")
        if ip_config not in ("auto", "slaac", "dhcpv6", "non_address"):
            raise TplinkError("Address assignment must be auto, SLAAC, DHCPv6 or none")
        if dns_mode == "static":
            if not dns or not dns[0]:
                raise TplinkError("Enter at least a primary IPv6 DNS server")
            for a in dns:
                if a:
                    try:
                        if ipaddress.ip_address(a).version != 6:
                            raise ValueError
                    except ValueError:
                        raise TplinkError(f"Not an IPv6 address: {a}") from None
        body = {"conntype": "dhcp6c", "ip6addr": cur.get("ip6addr", ""), "prefix": cur.get("prefix", ""),
                "pri_dns": cur.get("pri_dns", ""), "snd_dns": cur.get("snd_dns", ""), "ip_config": ip_config,
                "ip_mode": ip_mode, "dns_mode": dns_mode, "conn_status": cur.get("conn_status", "")}
        if dns_mode == "static":
            body.update(static_pridns=dns[0], static_snddns=dns[1] if len(dns) > 1 else "")
        self.call("admin/network?form=wan_ipv6_dynamic", "write", **body)

    # Secure DNS lessons (live, 21 Nov 2026): server_list must go as repeated keys (server_list=a&server_list=b&
    # server_list=) - sent as one JSON list the router read it as empty and, in strict mode, cut DNS for the whole
    # LAN. Its own page also runs "detect" (polled 1/s, up to 5x) and only saves when every server answers.
    SECURE_DNS_SAVE = True    # supervised live save test passed 21 Nov 2026 (unchanged values, read back identical)

    def detect_secure_dns(self, privacy: str, mode: str, servers: list) -> list:
        """The router's reachability test for each server (saves nothing). Returns True / False / None per slot."""
        res: list = []
        for _ in range(5):
            res = self.call("admin/network?form=wan_dohdot", "detect", dns_privacy=privacy, dns_mode=mode,
                            server_list=Repeat(servers)) or []
            if all("status" in r for r, s in zip(res, servers) if s):
                break
            time.sleep(1)
        return [r.get("status") if s else None for r, s in zip(res, servers)] if res else [None] * len(servers)

    @staticmethod
    def secure_dns_slots(privacy: str, mode: str, servers: list) -> tuple[list, list]:
        """Check the input like the router's page: DoT = host name or IP; DoH = https:// URL (max 128 chars).
        Returns (entered names, the 3 slots the router expects)."""
        if privacy not in ("dot", "doh", "none"):
            raise TplinkError("Secure DNS must be DoT, DoH or off")
        if mode not in ("default", "strict"):
            raise TplinkError("Mode must be default or strict")
        names = [x.strip() for x in servers if x and x.strip()][:3]
        if privacy == "none":
            return names, names + [""] * (3 - len(names))
        if not names:
            raise TplinkError("Enter at least one secure DNS server")
        if len(set(n.lower() for n in names)) != len(names):
            raise TplinkError("The same server is entered twice")
        for x in names:
            if privacy == "doh":
                if len(x) > 128 or not re.fullmatch(r"https://[A-Za-z0-9.-]+(:\d{1,5})?(/[A-Za-z0-9._~/-]*)?", x):
                    raise TplinkError(f"DoH servers are https:// addresses, e.g. https://dns.example.com/dns-query - not: {x}")
            else:
                try:
                    ipaddress.ip_address(x)
                except ValueError:
                    if not re.fullmatch(r"(?=.{3,253}$)[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+", x):
                        raise TplinkError(f"DoT servers are a host name or IP address, e.g. dns.example.com - not: {x}") from None
        return names, names + [""] * (3 - len(names))

    def check_secure_dns(self, privacy: str, mode: str, servers: list) -> dict:
        """Run the router's detect test for the entered servers (saves nothing)."""
        names, slots = self.secure_dns_slots(privacy, mode, servers)
        if privacy == "none":
            return {"servers": slots, "status": [None, None, None], "ok": True}
        status = self.detect_secure_dns(privacy, mode, slots)
        return {"servers": slots, "status": status, "ok": all(ok is True for s, ok in zip(slots, status) if s)}

    def set_secure_dns(self, privacy: str, mode: str, servers: list) -> None:
        if not self.SECURE_DNS_SAVE:
            raise TplinkError("Saving Secure DNS from RouterDash is turned off for now - change it on the TP-Link Router's own page.")
        names, slots = self.secure_dns_slots(privacy, mode, servers)
        if privacy == "none":
            self.call("admin/network?form=wan_dohdot", "write", dns_privacy="none")
            return
        status = self.detect_secure_dns(privacy, mode, slots)   # again, server-side: never save untested servers
        failed = [s for s, ok in zip(slots, status) if s and ok is not True]
        if failed:
            raise TplinkError("The TP-Link Router couldn't reach " + ", ".join(failed) + " - nothing was saved.")
        self.call("admin/network?form=wan_dohdot", "write", dns_privacy=privacy, dns_mode=mode, server_list=Repeat(slots))
        saved = self.call("admin/network?form=wan_dohdot")
        if [x for x in saved.get("server_list", []) if x] != names or saved.get("dns_privacy") != privacy:
            raise TplinkError("The TP-Link Router did not keep the servers you entered - check Secure DNS on its own page now"
                              + (" (strict mode without servers blocks all DNS)." if mode == "strict" else "."))

    def set_mac_clone(self, kind: str, custom: str = "") -> None:
        if kind not in ("default", "computer", "custom"):
            raise TplinkError("MAC address must be default, this computer's or custom")
        body = {"mac_clone_type": kind}
        if kind == "custom":
            m = (custom or "").strip().upper().replace(":", "-")
            if not re.fullmatch(r"[0-9A-F]{2}(-[0-9A-F]{2}){5}", m) or int(m[:2], 16) & 1:
                raise TplinkError("Enter a unicast MAC address like AA-BB-CC-11-22-33")
            body["mac_custom"] = m
        self.call("admin/network?form=mac_clone_advanced", "write", **body)

    # ---- routing --------------------------------------------------------------------
    def routes(self) -> dict:
        sysr = self.v2_safe("v2/admin/network?form=routes_system", {"operation": "load"}) or {}
        static = self.v2_safe("v2/admin/network?form=routes_static", {"operation": "load"}) or {}
        static_list = (static.get("data") or {}).get("list") or []
        if isinstance(static_list, dict):
            static_list = list(static_list.values())
        return {
            "system": [{"dest": r.get("dest", ""), "gateway": r.get("gateway", ""), "interface": r.get("interface", "")}
                       for r in ((sysr.get("data") or {}).get("list") or [])],
            "static": [{"index": i, "name": r.get("name", ""), "target": r.get("target", ""), "gateway": r.get("gateway", ""),
                        "interface": r.get("interface", ""), "enabled": r.get("enable") in ("on", True, "true")}
                       for i, r in enumerate(static_list)],
            "max": (static.get("others") or {}).get("max_rules"),
        }

    def add_static_route(self, name: str, target: str, gateway: str, interface: str) -> None:
        net = ipaddress.ip_network(target, strict=False)  # raises ValueError on bad input
        ipaddress.ip_address(gateway)
        if interface.upper() not in ("LAN", "WAN"):
            raise TplinkError("Interface must be LAN or WAN")
        self.v2("v2/admin/network?form=routes_static", {
            "operation": "insert", "index": 0,
            "new": {"enable": "on", "name": name, "target": str(net), "gateway": gateway, "interface": interface.upper()},
        })

    def delete_static_route(self, index: int) -> None:
        current = self.routes()["static"]
        if not 0 <= index < len(current):
            raise TplinkError("Route not found")
        self.call("admin/network?form=routes_static", "remove", key=uuid.uuid4().hex, index=index)

    # ---- security overview (read only) --------------------------------------------------------------
    # The router's own "Network Check" (avira_network_check: networkScanInfoGet - a plain read, nothing is scanned or
    # changed) plus the settings behind each item.
    CHECKUP = "admin/avira_network_check?form=avira_network_scan"

    def security_info(self) -> dict:
        s = self.safe

        def v2_list(form):
            r = self.v2_safe(form, {"operation": "load"}) or {}
            lst = (r.get("data") or {}).get("list") or []
            return list(lst.values()) if isinstance(lst, dict) else lst

        net = s(self.CHECKUP, "networkScanInfoGet") or {}
        remote = s("admin/administration?form=remote") or {}
        sec = s("admin/security_settings?form=new_enable") or {}
        dmz = s("admin/nat?form=dmz") or {}
        pt = (s("admin/nat?form=pt", "load") or {}).get("list") or []
        fw = s("admin/firmware?form=upgrade") or {}
        auto = s("admin/firmware?form=auto_upgrade") or {}
        guest_perm = s("admin/wireless?form=guest") or {}
        guest_on = any((s(f"admin/wireless?form={b}") or {}).get("enable") == "on" for b in ("guest_2g", "guest_5g"))
        share_auth = (s("admin/folder_sharing?form=auth") or {}).get("authentication")
        shares = [f.get("volumn", "") for f in (s("admin/folder_sharing?form=partial") or []) if isinstance(f, dict)]
        reboot = s("admin/reboot?form=set") or {}
        try:
            forwards = self.port_forwards()
        except TplinkError:
            forwards = None
        strength = lambda lst: [{"band": x.get("connType", ""), "score": int(x.get("pwdStrength") or 0),   # noqa: E731
                                 "encryption": x.get("encryption", ""), "enabled": x.get("enable", True) is not False}
                                for x in lst or []]
        return {
            "checkup": {k: v for k, v in net.items() if isinstance(v, str)},   # safe / unsafe per item, the router's own rating
            "wifi_password": strength(net.get("wifiPwdStrengthList")),
            "guest_password": strength(net.get("wifiGuestPwdStrengthList")),
            "upnp": (s("admin/upnp?form=enable") or {}).get("enable") == "on",
            "upnp_mappings": v2_list("v2/admin/upnp?form=service"),
            "remote_admin": remote.get("enable") == "on" or bool(remote.get("remote")),
            "remote_address": remote.get("web_address", ""),
            "wan_ping": sec.get("wan_ping") == "on",
            "spi_firewall": sec.get("enable") == "on",
            "dmz": dmz.get("enable") == "on", "dmz_host": dmz.get("ipaddr", ""),
            "port_triggers": [{"name": x.get("name", ""), "trigger": x.get("trigger_port", ""), "open": x.get("external_port", ""),
                               "protocol": x.get("external_protocol", ""), "enabled": x.get("enable") == "on"} for x in pt],
            "ipv6_openings": v2_list("v2/admin/nat?form=fr6"),
            "port_forwards": forwards,
            "firmware": {"version": fw.get("firmware_version", ""), "model": fw.get("model", ""), "hardware": fw.get("hardware_version", ""),
                         "auto_upgrade": auto.get("enable") == "on", "auto_time": auto.get("time", "")},
            "reboot_schedule": {"enabled": reboot.get("enable") == "on", "cycle": reboot.get("cycle", ""),
                                "day": reboot.get("day", ""), "time": reboot.get("time", "")},
            "iot_isolation": bool((s("admin/iot_security?form=enable") or {}).get("enable")),
            "guest_access": guest_perm.get("access") == "on", "guest_wifi_on": guest_on,
            "secure_sharing": share_auth == "on" if share_auth else None, "shares": [x for x in shares if x],
        }

    # ---- security fixes (each one setting, read back afterwards) -----------------------------------
    # Request formats from the router UI's own scripts: UPnP enable (classic write), WPS syspara_wps (classic write,
    # wait_time sent back unchanged), port triggering v2 update {key, new, old} with a throwaway key like the UI.
    def guest_permissions(self) -> dict:
        return self.call("admin/wireless?form=guest") or {}

    def set_guest_access(self, on: bool) -> None:
        """Guest Network > Guest Permissions: "Allow guests to access your local network". The UI sends access and
        isolate together; isolate is sent back unchanged."""
        cur = self.guest_permissions()
        if "access" not in cur:
            raise TplinkError("Could not read the guest permissions")
        self.call("admin/wireless?form=guest", "write", access="on" if on else "off", isolate=cur.get("isolate", "off"))
        after = self.guest_permissions()
        if (after.get("access") == "on") != on or after.get("isolate") != cur.get("isolate"):
            raise TplinkError("The TP-Link Router did not change the guest permissions as expected")

    def set_upnp(self, on: bool) -> None:
        self.call("admin/upnp?form=enable", "write", enable="on" if on else "off")
        if ((self.call("admin/upnp?form=enable") or {}).get("enable") == "on") != on:
            raise TplinkError("The TP-Link Router did not change UPnP")

    def wps(self) -> dict:
        return self.call("admin/wireless?form=syspara_wps") or {}

    def set_wps(self, on: bool) -> None:
        cur = self.wps()
        if "wps" not in cur:
            raise TplinkError("Could not read the WPS setting")
        self.call("admin/wireless?form=syspara_wps", "write", wait_time=cur.get("wait_time", ""), wps="on" if on else "off")
        after = self.wps()
        if (after.get("wps") == "on") != on or after.get("wait_time") != cur.get("wait_time"):
            raise TplinkError("The TP-Link Router did not change WPS as expected")

    PT = "v2/admin/nat?form=pt"

    def port_triggers(self) -> list:
        r = self.v2(self.PT, {"operation": "load"})
        lst = (r.get("data") or {}).get("list") or []
        return list(lst.values()) if isinstance(lst, dict) else lst

    @staticmethod
    def _pt_record(x: dict, key: str, enable: str | None = None) -> dict:
        return {"key": key, "name": x.get("name", ""), "trigger_port": x.get("trigger_port", ""),
                "trigger_protocol": x.get("trigger_protocol", ""), "external_port": x.get("external_port", ""),
                "external_protocol": x.get("external_protocol", ""), "enable": enable or x.get("enable", "off")}

    def set_port_trigger_enabled(self, name: str, on: bool) -> None:
        before = self.port_triggers()
        rec = next((x for x in before if x.get("name") == name), None)
        if not rec:
            raise TplinkError(f"No port trigger called {name}")
        key = uuid.uuid4().hex[:21]
        self.v2(self.PT, {"operation": "update", "key": key, "new": self._pt_record(rec, key, "on" if on else "off"),
                          "old": self._pt_record(rec, key)})
        after = self.port_triggers()
        new = next((x for x in after if x.get("name") == name), None)
        strip = lambda x: {k: v for k, v in x.items() if k not in ("enable", "key")}   # noqa: E731
        if not new or (new.get("enable") == "on") != on or strip(new) != strip(rec) or len(after) != len(before):
            raise TplinkError("The TP-Link Router did not change the port trigger as expected")

    # ---- DHCP reservations (fixed addresses) ------------------------------------------------------
    # The UI's dhcp module: v2 load / insert {index: 0, new: [record]}; classic remove {key, index}.
    RES = "v2/admin/dhcps?form=reservation"

    def reservations(self) -> list:
        r = self.v2(self.RES, {"operation": "load"})
        lst = (r.get("data") or {}).get("list") or []
        lst = list(lst.values()) if isinstance(lst, dict) else lst
        return [{"index": i, "mac": _mac(x.get("mac", "")), "ip": x.get("ip", ""), "name": x.get("hostname") or x.get("comment") or "",
                 "enabled": x.get("enable") == "on"} for i, x in enumerate(lst)]

    def add_reservation(self, mac: str, ip: str, name: str = "") -> None:
        mac = _mac(mac)
        if not re.fullmatch(r"([0-9A-F]{2}:){5}[0-9A-F]{2}", mac) or int(mac[:2], 16) & 1:
            raise TplinkError("Enter the device's MAC address, like AA:BB:CC:11:22:33")
        dhcp = self.call("admin/dhcps?form=setting") or {}
        try:
            addr = ipaddress.IPv4Address(ip.strip())
            lan = ipaddress.IPv4Network(f"{dhcp.get('gateway', '192.168.0.1')}/24", strict=False)
        except ValueError:
            raise TplinkError("Enter an IPv4 address on the home network") from None
        if addr not in lan or str(addr) in (dhcp.get("gateway"), str(lan.network_address), str(lan.broadcast_address)):
            raise TplinkError(f"The address must be in {lan} (not the router's own or the network/broadcast address)")
        current = self.reservations()
        if any(r["mac"] == mac for r in current):
            raise TplinkError("That device already has a fixed address - remove it first")
        if any(r["ip"] == str(addr) for r in current):
            raise TplinkError(f"{addr} is already reserved for another device")
        name = re.sub(r"[^A-Za-z0-9 _.-]", "", name or "")[:32] or mac.replace(":", "")
        self.v2(self.RES, {"operation": "insert", "index": 0, "new": [
            {"key": uuid.uuid4().hex[:21], "hostname": name, "enable": "on", "ip": str(addr), "mac": mac.replace(":", "-")}]})
        if not any(r["mac"] == mac and r["ip"] == str(addr) for r in self.reservations()):
            raise TplinkError("The TP-Link Router did not add the fixed address")

    def delete_reservation(self, mac: str) -> None:
        mac = _mac(mac)
        r = next((x for x in self.reservations() if x["mac"] == mac), None)
        if not r:
            raise TplinkError("No fixed address for that device")
        self.call("admin/dhcps?form=reservation", "remove", key=uuid.uuid4().hex[:21], index=r["index"])
        try:
            after = self.reservations()
        except Exception:  # noqa: BLE001 - the router ends the session after removing a reservation (seen 25 Nov 2026)
            drop_shared()
            self._c = self._shared_client()   # one new login, only to confirm
            after = self.reservations()
        if any(x["mac"] == mac for x in after):
            raise TplinkError("The TP-Link Router did not remove the fixed address")

    # ---- port forwarding (NAT > Virtual Servers) -------------------------------------------------
    # Same requests as the router UI (index-*.js: load / insert {index:0, new: JSON} / remove {key, index} /
    # update {key, new, old}). Rows carry no stable id: the UI addresses them by list index and a throwaway key.
    VS = "admin/nat?form=vs"

    def port_forwards(self) -> list:
        raw = self.call(self.VS, "load")
        rows = raw if isinstance(raw, list) else list(raw.values()) if isinstance(raw, dict) and all(isinstance(v, dict) for v in raw.values()) else []
        return [{"index": i, "name": r.get("name", ""), "ip": r.get("ipaddr", ""), "external_port": str(r.get("external_port", "")),
                 "internal_port": str(r.get("internal_port", "") or ""), "protocol": r.get("protocol", "ALL"),
                 "enabled": r.get("enable") == "on"} for i, r in enumerate(rows)]

    @staticmethod
    def _vs_record(f: dict, key: str) -> dict:
        return {"key": key, "internal_port": f["internal_port"], "ipaddr": f["ip"], "external_port": f["external_port"],
                "protocol": f["protocol"], "name": f["name"], "enable": "on" if f["enabled"] else "off"}

    def add_port_forward(self, name: str, ip: str, external_port: str, internal_port: str = "", protocol: str = "ALL",
                         enabled: bool = True) -> None:
        name = (name or "").strip()
        if not 1 <= len(name) <= 64:
            raise TplinkError("Name: 1-64 characters")
        try:
            addr = ipaddress.IPv4Address((ip or "").strip())
        except ValueError:
            raise TplinkError("Device IP must be an IPv4 address on the home network") from None
        ext = str(external_port or "").replace(" ", "")
        m = re.fullmatch(r"(\d{1,5})(?:-(\d{1,5}))?", ext)
        if not m or not 1 <= int(m.group(1)) <= int(m.group(2) or m.group(1)) <= 65535:
            raise TplinkError("External port: a port (8080) or a range (8000-8010), 1-65535")
        if m.group(2) == m.group(1):
            ext = m.group(1)
        internal = str(internal_port or "").strip()
        if internal and not (internal.isdigit() and 1 <= int(internal) <= 65535):
            raise TplinkError("Internal port: 1-65535, or empty for the same as external")
        if internal and "-" in ext:
            raise TplinkError("A port range is forwarded to the same ports - leave the internal port empty")
        protocol = (protocol or "ALL").upper()
        if protocol not in ("ALL", "TCP", "UDP"):
            raise TplinkError("Protocol must be ALL, TCP or UDP")
        current = self.port_forwards()
        if any(f["name"] == name for f in current):
            raise TplinkError(f"A port forward called {name} already exists")
        rec = {"name": name, "ip": str(addr), "external_port": ext, "internal_port": internal, "protocol": protocol, "enabled": enabled}
        self.call(self.VS, "insert", index=0, new=_js(self._vs_record(rec, uuid.uuid4().hex[:21])))
        if not any(f["name"] == name and f["ip"] == str(addr) for f in self.port_forwards()):
            raise TplinkError("The TP-Link Router did not add the port forward")

    def _vs_find(self, index: int, name: str) -> dict:
        current = self.port_forwards()
        if not 0 <= index < len(current) or current[index]["name"] != name:
            raise TplinkError("The port forward list changed - reload and try again")
        return current[index]

    def delete_port_forward(self, index: int, name: str) -> None:
        self._vs_find(index, name)
        self.call(self.VS, "remove", key=uuid.uuid4().hex[:21], index=index)
        if any(f["name"] == name for f in self.port_forwards()):
            raise TplinkError("The TP-Link Router did not delete the port forward")

    def set_port_forward_enabled(self, index: int, name: str, on: bool) -> None:
        old = self._vs_find(index, name)
        key = uuid.uuid4().hex[:21]
        self.call(self.VS, "update", key=key, new=_js(self._vs_record({**old, "enabled": on}, key)),
                  old=_js(self._vs_record(old, key)))
        after = self.port_forwards()
        if not 0 <= index < len(after) or after[index]["enabled"] != on or after[index]["name"] != name:
            raise TplinkError("The TP-Link Router did not change the port forward")

    # ---- VPN connections --------------------------------------------------------------
    def vpn_connections(self, vpntype: str = "wireguard") -> list:
        r = self.safe("admin/vpnconn?form=config", "list", vpntype=vpntype)
        items = r if isinstance(r, list) else (list(r.values()) if isinstance(r, dict) and r and all(isinstance(v, dict) for v in r.values()) else [])
        return [{"index": i, "key": x.get("key", ""), "user": x.get("username", ""),
                 "tunnel_ip": x.get("ipaddr", ""), "endpoint": x.get("remote_ip", "")} for i, x in enumerate(items)]

    def vpn_disconnect(self, vpntype: str, key: str, index: int) -> None:
        self.call("admin/vpnconn?form=config", "disconnect", vpntype=vpntype, key=key, index=index)

    # ---- client rename / block -----------------------------------------------------------
    def rename_client(self, mac: str, name: str) -> None:
        if not re.fullmatch(r"[A-Za-z0-9_-]{1,32}", name or ""):
            raise TplinkError("Device names may only use letters, digits, - and _ (max 32).")
        self.call("admin/traffic?form=dev_name", "write", mac=mac, alias=name)

    def access_state(self) -> dict:
        en = self.call("admin/access_control?form=enable")
        mode = (self.call("admin/access_control?form=mode") or {}).get("access_mode", "black")
        lst = self.call("admin/access_control?form=black_list" if mode == "black" else "admin/access_control?form=white_list", "load")
        rows = lst if isinstance(lst, list) else []
        return {"enabled": en.get("enable") == "on", "host_mac": _mac(en.get("host_mac", "")), "mode": mode,
                "list": [{"index": i, "name": r.get("name", ""), "mac": _mac(r.get("mac", "")), "type": r.get("deviceType", "")}
                         for i, r in enumerate(rows)]}

    def blocked_clients(self) -> list:
        a = self.access_state()
        return a["list"] if a["enabled"] and a["mode"] == "black" else []

    def set_blocked(self, mac: str, name: str, ip: str = "", dev_type: str = "", blocked: bool = True) -> str:
        """Block = put on the deny list (or take off the allow list, if the router runs an allow list).
        Never blocks the PC RouterDash itself runs on (the router's 'host' device)."""
        mac = _mac(mac)
        a = self.access_state()
        if blocked and mac == a["host_mac"]:
            raise TplinkError("That is the computer running RouterDash - blocking it would cut this dashboard off.")
        on_list = next((x for x in a["list"] if x["mac"] == mac), None)
        entry = {"name": name or mac, "deviceType": dev_type or "Other", "mac": mac.replace(":", "-"), "ipaddr": ip,
                 "host": "NOT HOST", "conn_type": "", "key": uuid.uuid4().hex}
        if a["mode"] == "white" and a["enabled"]:
            # allow-list mode: blocking = removing from the allow list, unblocking = adding back
            if blocked and on_list:
                self.call("admin/access_control?form=white_list", "remove", key=uuid.uuid4().hex, index=on_list["index"])
            elif not blocked and not on_list:
                self.call("admin/access_control?form=white_list", "insert", index=0, new=entry)
            return "allow list"
        if a["mode"] != "black":
            self.call("admin/access_control?form=mode", "write", access_mode="black")
        if blocked and not on_list:
            self.call("admin/access_control?form=black_list", "insert", index=0, new=entry)
        elif not blocked and on_list:
            self.call("admin/access_control?form=black_list", "remove", key=uuid.uuid4().hex, index=on_list["index"])
        if blocked and not a["enabled"]:  # deny list only takes effect with access control on
            self.call("admin/access_control?form=enable", "write", enable="on")
        return "deny list"

    # ---- VPN Merge (multi VPN clients) --------------------------------------------------------
    VPN_TYPES = {"openvpn": "OpenVPN", "pptpvpn": "PPTP", "l2tpvpn": "L2TP/IPsec", "wireguard": "WireGuard"}
    _VPN_FIELDS = {  # what the router UI sends per profile type (from its own model code)
        "openvpn": ["server", "username", "password", "manual", "proto"],
        "pptpvpn": ["server", "username", "password", "encryption"],
        "l2tpvpn": ["server", "username", "password", "psk"],
        "wireguard": ["server", "nat", "nat_ipv6", "private_key", "address", "wg_dns", "wg_dns_bk", "mtu", "public_key",
                      "preshared_key", "allowed_ips", "endpoint_address", "endpoint_port", "persistent_keepalive"],
    }
    _VPN_SECRETS = {"password", "psk", "private_key", "preshared_key"}

    def _vpn_profiles_raw(self) -> list:
        r = self.call("admin/vpn?form=server", "load")
        return r if isinstance(r, list) else []

    def _vpn_im(self, p: dict) -> dict:
        t = p.get("type", "")
        im = {"key": p.get("key"), "des": p.get("des", ""), "type": t, "enable": p.get("enable", "off")}
        for f in self._VPN_FIELDS.get(t, []):
            if f in p:
                im[f] = p[f]
        if "kill_switch" in p:
            im["kill_switch"] = p["kill_switch"]
        return im

    def vpn_speeds(self) -> list:
        """VPN Merge profiles' live tunnel speeds only (one cheap read)."""
        return [{"key": p.get("key"), "name": p.get("des", ""), "status": p.get("status", "disconnected"),
                 "enabled": p.get("enable") == "on",
                 "up_bps": _speed_bps(p.get("upload_speed")), "down_bps": _speed_bps(p.get("download_speed"))}
                for p in self._vpn_profiles_raw()]

    def vpn_merge(self) -> dict:
        en = self.call("admin/vpn?form=enable")
        profiles = self._vpn_profiles_raw()
        mode = self.call("admin/vpn?form=vpn_user_list", "get_mode") or {}
        users = self.call("admin/vpn?form=vpn_user_list", "load")
        cands = self.call("admin/vpn?form=vpn_user_devices", "load")
        by_key = {p.get("key"): p.get("des", "") for p in profiles}
        return {
            "enabled": en.get("enable") == "on",
            "mode": mode.get("mode", "custom"), "mode_server_key": mode.get("server_key", ""),
            "mode_server_des": by_key.get(mode.get("server_key"), mode.get("server_des", "")),
            "profiles": [{
                "key": p.get("key"), "index": i, "name": p.get("des", ""), "type": p.get("type", ""),
                "type_label": self.VPN_TYPES.get(p.get("type", ""), p.get("type", "")),
                "enabled": p.get("enable") == "on", "status": p.get("status", "disconnected"),
                "server": p.get("endpoint_address") or p.get("server", ""), "port": p.get("endpoint_port", ""),
                "kill_switch": p.get("kill_switch") == "on" if "kill_switch" in p else None,
                # live tunnel speed; the router sends bytes/s as strings (its page multiplies by 8)
                "up_bps": _speed_bps(p.get("upload_speed")), "down_bps": _speed_bps(p.get("download_speed")),
                "vendor": p.get("vendor", "manual"),
                # editable, non-secret fields (secrets are never sent to the browser)
                "fields": {k: v for k, v in self._vpn_im(p).items() if k not in self._VPN_SECRETS},
                "has": sorted(k for k in self._VPN_SECRETS if p.get(k)),
            } for i, p in enumerate(profiles)],
            "assigned": [{
                "index": i, "mac": _mac(u.get("mac", "")), "raw_mac": u.get("mac", ""), "name": u.get("name", ""),
                "type": u.get("client_type", ""), "enabled": u.get("access") == "on", "server_key": u.get("server_key", ""),
                "server_name": by_key.get(u.get("server_key"), ""), "stale": u.get("server_key") not in by_key,
            } for i, u in enumerate(users if isinstance(users, list) else [])],
            "candidates": [{
                "mac": _mac(c.get("mac", "")), "raw_mac": c.get("mac", ""), "name": c.get("name") or c.get("hostname", ""),
                "type": c.get("client_type") or c.get("device_type", ""), "online": c.get("online") == 1, "ip": c.get("ip", ""),
            } for c in (cands if isinstance(cands, list) else [])],
        }

    def vpn_merge_enable(self, on: bool) -> None:
        self.call("admin/vpn?form=enable", "write", enable="on" if on else "off")

    def vpn_profile_save(self, fields: dict, key: str | None = None) -> str:
        """Create (key=None) or update a VPN client profile. Blank secret fields keep the stored value."""
        t = fields.get("type")
        if t not in self._VPN_FIELDS:
            raise TplinkError("Unknown VPN type")
        if not re.fullmatch(r"[A-Za-z0-9 _.-]{1,32}", fields.get("des", "") or ""):
            raise TplinkError("Profile name: letters, digits, space, . - _ (max 32)")
        old = None
        if key:
            old_raw = next((p for p in self._vpn_profiles_raw() if p.get("key") == key), None)
            if not old_raw:
                raise TplinkError("Profile not found")
            old = self._vpn_im(old_raw)
        new = {"key": key or uuid.uuid4().hex[:21], "des": fields["des"], "type": t,
               "enable": "on" if fields.get("enable") in (True, "on", "true", "1") else "off"}
        for f in self._VPN_FIELDS[t]:
            v = fields.get(f)
            if old is not None and (v is None or (f in self._VPN_SECRETS and v == "")):
                v = old.get(f, "" if f in self._VPN_SECRETS else None)   # keep what the form didn't send / blank secrets
            if f in ("nat", "nat_ipv6", "manual"):
                v = v in (True, "true", "on", "1")
            if v is not None:
                new[f] = v
        if t == "wireguard":
            for req in ("private_key", "address", "public_key", "endpoint_address", "endpoint_port"):
                if not new.get(req):
                    raise TplinkError(f"WireGuard profile needs {req.replace('_', ' ')}")
            new["server"] = new["endpoint_address"]
            new.setdefault("mtu", "1420"); new.setdefault("persistent_keepalive", "25"); new.setdefault("allowed_ips", "0.0.0.0/0")
        elif t == "openvpn":
            new.setdefault("manual", False)   # server/port come from the uploaded .ovpn
        elif not new.get("server"):
            raise TplinkError("Server address is required")
        if "kill_switch" in fields or (old and "kill_switch" in old):
            new["kill_switch"] = "on" if fields.get("kill_switch", old.get("kill_switch") if old else "off") in (True, "on", "true", "1") else "off"
        if key:
            self.call("admin/vpn?form=server", "update", key=key, new=new, old=old)
        else:
            self.call("admin/vpn?form=server", "insert", index=0, new=new)
        return new["key"]

    def vpn_profile_set_enabled(self, key: str, on: bool) -> None:
        raw = next((p for p in self._vpn_profiles_raw() if p.get("key") == key), None)
        if not raw:
            raise TplinkError("Profile not found")
        old = self._vpn_im(raw)
        self.call("admin/vpn?form=server", "update", key=key, new=old | {"enable": "on" if on else "off"}, old=old)

    def vpn_profile_delete(self, key: str) -> None:
        profiles = self._vpn_profiles_raw()
        idx = next((i for i, p in enumerate(profiles) if p.get("key") == key), None)
        if idx is None:
            raise TplinkError("Profile not found")
        self.call("admin/vpn?form=server", "remove", key=key, index=idx)

    def vpn_profile_status(self, key: str) -> dict:
        return self.call("admin/vpn?form=server", "connected_status", key=key) or {}

    def vpn_upload_ovpn(self, filename: str, content: bytes) -> None:
        """OpenVPN profiles need their .ovpn uploaded first (multipart, unencrypted - as the router UI does)."""
        c = self._c
        url = f"{c.host}/cgi-bin/luci/;stok={c._stok}/admin/vpn?form=ovpn"
        r = requests.post(url, files={"file": (filename, content, "application/octet-stream")},
                          data={"file_name": filename, "file_type": "ovpn"}, cookies={"sysauth": c._sysauth}, timeout=20)
        if r.status_code != 200:
            raise TplinkError(f"Router refused the .ovpn upload (HTTP {r.status_code})")

    def vpn_set_mode(self, mode: str, server_key: str = "") -> None:
        if mode == "all":
            des = next((p.get("des", "") for p in self._vpn_profiles_raw() if p.get("key") == server_key), None)
            if des is None:
                raise TplinkError("Pick the VPN profile all devices should use")
            self.call("admin/vpn?form=vpn_user_list", "set_mode", mode="all", server_key=server_key, server_des=des)
        else:
            self.call("admin/vpn?form=vpn_user_list", "set_mode", mode="custom")

    def vpn_assign(self, devices: list, server_key: str, enabled: bool = True) -> None:
        """Add devices to VPN Merge, routed through the given profile."""
        des = next((p.get("des", "") for p in self._vpn_profiles_raw() if p.get("key") == server_key), None)
        if des is None:
            raise TplinkError("VPN profile not found")
        items = [{"key": d["raw_mac"], "name": d.get("name", ""), "mac": d["raw_mac"], "client_type": d.get("type", ""),
                  "online": 1 if d.get("online") else 0, "server_des": des, "server_key": server_key} for d in devices]
        if items:
            self.call("admin/vpn?form=vpn_user_list", "insert", list=items)
            # the router decides the initial on/off itself (it turned new entries on in testing),
            # so set the state that was asked for explicitly
            for d in devices:
                self.vpn_assignment_update(d["raw_mac"], server_key=server_key, enabled=enabled)

    def vpn_assignment_update(self, raw_mac: str, server_key: str | None = None, enabled: bool | None = None) -> None:
        users = self.call("admin/vpn?form=vpn_user_list", "load") or []
        u = next((x for x in users if x.get("mac") == raw_mac or _mac(x.get("mac", "")) == _mac(raw_mac)), None)
        if not u:
            raise TplinkError("Device is not assigned")
        key = server_key or u.get("server_key", "")
        des = next((p.get("des", "") for p in self._vpn_profiles_raw() if p.get("key") == key), u.get("server_des", ""))
        self.call("admin/vpn?form=vpn_user_list", "update", key=u.get("mac"), name=u.get("name", ""), mac=u.get("mac"),
                  access=("on" if enabled else "off") if enabled is not None else u.get("access", "off"),
                  client_type=u.get("client_type", ""), server_des=des, server_key=key)

    def vpn_unassign(self, raw_mac: str) -> None:
        users = self.call("admin/vpn?form=vpn_user_list", "load") or []
        idx = next((i for i, x in enumerate(users) if x.get("mac") == raw_mac or _mac(x.get("mac", "")) == _mac(raw_mac)), None)
        if idx is None:
            raise TplinkError("Device is not assigned")
        self.call("admin/vpn?form=vpn_user_list", "remove", key=users[idx].get("mac"), index=idx)

    # ---- USB storage (the router's USB > Sharing Access, Media Sharing, Disk Scan and Time Machine pages) -------------
    # Every write below is the exact request the router's own web UI sends (webpages/js, storageSharing / timeMachine).
    SCAN_FREQUENCIES = ("disable", "weekly", "monthly")
    _STORAGE_LOG = ("usb", "disk", "samba", "smb", "ftp", "dlna", "media", "storage", "mount", "time machine", "timemachine")

    def storage(self) -> dict:
        s = self.safe
        meta = s("admin/disk_setting?form=metadata") or {}
        tm_parts = s("admin/time_machine?form=contents") or []
        bytes_by_uuid = {p.get("uuid"): p for p in tm_parts if isinstance(p, dict)}
        disks = []
        for d in (meta.get("list") or []) if isinstance(meta, dict) else []:
            serial = d.get("serial", "")
            parts = []
            for p in s(f"admin/disk_setting?form=contents&serial={serial}") or []:
                if not isinstance(p, dict):
                    continue
                b = bytes_by_uuid.get(p.get("uuid"), {})
                cap = _size_bytes(b.get("capacity")) or _size_bytes(p.get("capacity"))
                free = _size_bytes(b.get("free")) or _size_bytes(p.get("free"))
                parts.append({"volume": p.get("volumn", ""), "uuid": p.get("uuid", ""), "enabled": p.get("enable") == "on",
                              "capacity": cap, "free": free, "used": max(0, cap - free) if cap and free is not None else _size_bytes(p.get("used")),
                              "capacity_text": p.get("capacity", ""), "free_text": p.get("free", ""), "used_text": p.get("used", "")})
            disks.append({"name": " ".join((d.get("name") or "").split()), "serial": serial,
                          "scan_frequency": d.get("scan_frequency", ""), "partitions": parts})
        services = s("admin/folder_sharing?form=settings", "load") or []
        accounts = s("admin/folder_sharing?form=partial", "load") or []
        folders = s("admin/folder_sharing?form=mode") or []
        tm = s("admin/time_machine?form=settings") or {}
        scan_state = (s("admin/disk_setting?form=security_scan") or {}).get("result", "")
        fmt_state = (s("admin/disk_setting?form=format") or {}).get("result", "")
        fmt_types = (s("admin/disk_setting?form=format", "load") or {}).get("list") or []
        history = s("admin/disk_setting?form=security_scan", "get_timestamp") or []
        timeline = s("admin/disk_setting?form=timeline") or []
        return {
            "disks": disks,
            "server": (s("admin/folder_sharing?form=server") or {}).get("server", ""),
            "services": [{"protocol": x.get("protocol", ""), "enabled": x.get("enable") == "on", "link": x.get("link", ""),
                          "port": x.get("port", ""), "port_editable": bool(x.get("edit"))}
                         for x in services if isinstance(x, dict)],
            "secure_sharing": (s("admin/folder_sharing?form=auth") or {}).get("authentication") == "on",
            # the share logins; their passwords stay on the router (never sent to the browser)
            "accounts": [{"username": a.get("username", ""), "role": "admin" if a.get("type") == 0 else "visitor",
                          "permission": "read & write" if a.get("permission") == "rw" else "read only"}
                         for a in accounts if isinstance(a, dict)],
            "folders": [f for group in folders if isinstance(group, list) for f in group if isinstance(f, str)],
            "media_sharing": (s("admin/folder_sharing?form=media") or {}).get("media_sharing") == "on",
            "time_machine": {"enabled": tm.get("enable") == "on", "label": tm.get("label", ""), "uuid": tm.get("uuid", ""),
                             "limit": _size_bytes(tm.get("limitsize")), "free": _size_bytes(tm.get("free")),
                             "capacity": _size_bytes(tm.get("capacity")),
                             "partitions": [{"uuid": p.get("uuid", ""), "label": p.get("label", ""), "free": _size_bytes(p.get("free")),
                                             "capacity": _size_bytes(p.get("capacity"))} for p in tm_parts if isinstance(p, dict)]},
            "scan": {"frequency": (s("admin/disk_setting?form=security_scan", "read_scan_frequency") or {}).get("scan_frequency", ""),
                     "running": scan_state == "progressing", "state": scan_state,
                     "history": [{"t": int(h.get("timestamp") or 0), "healthy": bool(h.get("healthy")), "disk": " ".join((h.get("dev_name") or "").split())}
                                 for h in history if isinstance(h, dict)],
                     "timeline": [{"t": int(x.get("timestamp") or 0), "text": " ".join((x.get("content") or "").split())}
                                  for x in timeline if isinstance(x, dict)]},
            "format": {"running": fmt_state == "progressing", "state": fmt_state,
                       "types": [x for x in fmt_types if isinstance(x, str)]},
            "log": [x for x in self.system_log() if x["type"].upper() != "NAT"
                    and any(k in f"{x['type']} {x['message']}".lower() for k in self._STORAGE_LOG)],
        }

    def storage_services(self, enabled: dict, server: str | None = None, ftpex_port=None) -> None:
        """Turn the sharing methods on / off (Samba, FTP, FTP via Internet ...). The router saves them together, so the
        current list is read first and only the ones named in `enabled` change - like the router UI's Save."""
        cur = self.call("admin/folder_sharing?form=settings", "load") or []
        if not cur:
            raise TplinkError("The TP-Link Router did not list its sharing methods")
        on = lambda x: enabled.get(x.get("protocol"), x.get("enable") == "on")   # noqa: E731
        body = {"server": server if server is not None else (self.call("admin/folder_sharing?form=server") or {}).get("server", ""),
                "enable": ",".join("on" if on(x) else "off" for x in cur[:3])}
        ex = next((x for x in cur if x.get("protocol") == "ftpex"), None)
        if ex and ex.get("edit"):
            body["port"] = str(ftpex_port if ftpex_port is not None else ex.get("port", ""))
        for proto, key in (("sftp", "sftpenable"), ("sftpex", "sftpexenable")):
            x = next((x for x in cur if x.get("protocol") == proto), None)
            if x:
                body[key] = "on" if on(x) else "off"
        self.call("admin/folder_sharing?form=settings", "save", **body)

    def storage_secure_sharing(self, on: bool) -> None:
        self.call("admin/folder_sharing?form=auth", "write", authentication="on" if on else "off")

    def storage_media_sharing(self, on: bool) -> None:
        self.call("admin/folder_sharing?form=media", "write", media_sharing="on" if on else "off")

    def storage_scan(self, serial: str) -> None:
        self.call("admin/disk_setting?form=security_scan", "scan", serial=serial)

    def storage_scan_frequency(self, frequency: str) -> None:
        if frequency not in self.SCAN_FREQUENCIES:
            raise TplinkError("Scan frequency must be disable, weekly or monthly")
        self.call("admin/disk_setting?form=security_scan", "scan_frequency", frequency=frequency)

    def storage_scan_log(self, timestamp: int) -> list:
        r = self.call("admin/disk_setting?form=security_scan", "read_log", timestamp=str(int(timestamp))) or []
        return [{"t": int(x.get("timestamp") or 0), "text": " ".join((x.get("content") or "").split())} for x in r if isinstance(x, dict)]

    def storage_clear_scans(self) -> None:
        self.call("admin/disk_setting?form=security_scan", "clear_all")

    def storage_remove(self, serial: str) -> None:
        """Safely remove (unmount) the disk - its shares stop until it is plugged in again."""
        self.call("admin/disk_setting?form=remove", "remove", serial=serial)

    def storage_format(self, serial: str, uuid: str, fstype: str, confirm: str) -> str:
        """Format one partition (ERASES it). The caller must pass the partition's exact name as `confirm`; it is
        checked here against what the router reports, so a stale page or a mistyped name never formats anything."""
        types = (self.call("admin/disk_setting?form=format", "load") or {}).get("list") or []
        if fstype not in types:
            raise TplinkError(f"The TP-Link Router can't format as {fstype}")
        parts = self.call(f"admin/disk_setting?form=contents&serial={serial}") or []
        part = next((x for x in parts if isinstance(x, dict) and x.get("uuid") == uuid), None)
        if not part or not uuid:
            raise TplinkError("That partition is no longer on the disk - reload the page")
        name = part.get("volumn", "")
        if confirm != name:
            raise TplinkError(f"Type the partition name exactly ({name}) to format it")
        self.call("admin/disk_setting?form=format", "write", type=fstype, uuid=uuid)
        return name

    def storage_tree(self, uuid_: str, path: str = "") -> dict:
        """One level of a partition's folders (the router UI's folder picker)."""
        r = self.call_body("admin/folder_sharing?form=tree", {"operation": "load", "uuid": uuid_, "path": path}) or {}
        return {"name": r.get("name", ""), "path": r.get("path", path),
                "folders": [{"name": b.get("name", ""), "path": b.get("path", "")} for b in r.get("branches") or [] if isinstance(b, dict)]}

    def storage_set_folders(self, paths: list) -> None:
        """Which folders are shared: the router UI sends them as one JSON list of paths."""
        paths = sorted({str(p) for p in paths if str(p).strip()})
        if not paths:
            raise TplinkError("Pick at least one folder to share")
        self.call("admin/folder_sharing?form=mode", "write", folder=json.dumps(paths, separators=(",", ":")))

    def storage_login_update(self, old_name: str, username: str, password: str = "") -> None:
        """Rename a share login and/or set its password (blank = keep). Sent as the router UI's update (new / old)."""
        cur = self.call("admin/folder_sharing?form=partial", "load") or []
        a = next((x for x in cur if isinstance(x, dict) and x.get("username") == old_name), None)
        if not a:
            raise TplinkError("That login is no longer on the router - reload the page")
        if not re.fullmatch(r"[A-Za-z0-9_-]{1,15}", username or ""):
            raise TplinkError("User name: letters, digits, _ and - (1-15)")
        if any(x is not a and x.get("username", "").lower() == username.lower() for x in cur if isinstance(x, dict)):
            raise TplinkError(f"Another login is already called {username}")
        if password and not re.fullmatch(r"[!-~]{6,32}", password):
            raise TplinkError("Password: 6-32 characters, no spaces")
        key = uuid.uuid4().hex
        old = {**a, "key": key}
        new = {**a, "username": username, "password": password or a.get("password", ""), "key": key}
        self.call("admin/folder_sharing?form=partial", "update", key=key,
                  new=json.dumps(new, separators=(",", ":")), old=json.dumps(old, separators=(",", ":")))

    def storage_login_password(self, username: str) -> str:
        """A share login's current password - the router's own Sharing Access page shows it too. Only read on request."""
        cur = self.call("admin/folder_sharing?form=partial", "load") or []
        a = next((x for x in cur if isinstance(x, dict) and x.get("username") == username), None)
        if not a:
            raise TplinkError("That login is no longer on the router - reload the page")
        return a.get("password", "")

    def storage_time_machine(self, on: bool, uuid: str = "", limit_gb: float = 0) -> None:
        cur = self.call("admin/time_machine?form=settings") or {}
        if on:
            part = next((p for p in self.call("admin/time_machine?form=contents") or [] if p.get("uuid") == uuid), None)
            if not part:
                raise TplinkError("Pick the partition Time Machine should back up to")
            if limit_gb < 0 or limit_gb * 1024 ** 3 > int(part.get("free") or 0):
                raise TplinkError("The size limit is more than the free space on that partition")
            body = {"enable": "on", "uuid": part["uuid"], "mntdir": part.get("mntdir", ""), "limitsize": str(int(limit_gb * 1024 ** 3)),
                    "label": part.get("label", ""), "disk_status": "0", "free": part.get("free", 0), "capacity": part.get("capacity", 0)}
        else:
            body = {"enable": "off", "uuid": cur.get("uuid", ""), "mntdir": cur.get("mntdir", ""), "limitsize": str(cur.get("limitsize", "0")),
                    "disk_status": cur.get("disk_status", ""), "free": cur.get("free", 0), "capacity": cur.get("capacity", 0)}
            if cur.get("label"):
                body["label"] = cur["label"]
        self.call("admin/time_machine?form=settings", "write", **body)

    # ---- logs ---------------------------------------------------------------------------
    def system_log(self) -> list:
        r = self.safe("admin/syslog?form=log", "load") or []
        return [{"time": x.get("time", ""), "type": x.get("type", ""), "level": x.get("level", ""),
                 "message": (x.get("content") or "").strip()} for x in r if isinstance(x, dict)]

    # ---- WireGuard ------------------------------------------------------------------------
    def wg_peers(self) -> list:
        peers = self.call("admin/wireguard?form=account", "load") or []
        return [_peer(p, i) for i, p in enumerate(peers if isinstance(peers, list) else [])]

    def wg_add_peer(self, name: str, allowed_client: str) -> dict:
        defaults = self.call("admin/wireguard?form=account", "get_default")
        new = {
            "key": uuid.uuid4().hex,
            "username": name,
            "client_address": defaults["client_address"],
            "allowed_client": allowed_client,
            "allowed_server": defaults["allowed_server"],
            "psk_enabled": True,
        }
        r = self.call("admin/wireguard?form=account", "insert", index=0, new=new)
        return {"key": r.get("key", new["key"]), "name": name}

    def wg_export(self, key: str) -> str:
        peers = self.call("admin/wireguard?form=account", "load") or []
        index = next((i for i, p in enumerate(peers) if p.get("key") == key), None)
        if index is None:
            raise TplinkError("Peer not found")
        # The router only exports while the WireGuard server is on.
        if not (self.safe("admin/wireguard?form=config") or {}).get("enable"):
            raise TplinkError("The WireGuard server is off - turn it on (WireGuard Server page) to get this device's config.")
        # Right after a peer is created the router is still applying it in the background
        # and export fails for a second or two, so retry briefly.
        deadline = time.time() + 20
        while True:
            try:
                r = self.call("admin/wireguard?form=account", "export", key=key, index=index)
                return (r.get("content") or "").replace("\\u000a", "\n")
            except Exception as e:  # noqa: BLE001
                if time.time() > deadline:
                    raise TplinkError("The TP-Link Router did not return the config - try 'QR / config' again in a moment.") from e
                time.sleep(1.5)

    def wg_delete(self, key: str) -> None:
        peers = self.call("admin/wireguard?form=account", "load") or []
        index = next((i for i, p in enumerate(peers) if p.get("key") == key), None)
        if index is None:
            raise TplinkError("Peer not found")
        self.call("admin/wireguard?form=account", "remove", key=key, index=index)

    def wg_set_server(self, enable: bool | None = None, access: str | None = None) -> None:
        cfg = self.call("admin/wireguard?form=config")
        body = {k: cfg.get(k) for k in ("enable", "address", "listen_port", "persistent_keepalive",
                                       "private_key", "public_key", "access", "dns", "nat_ipv6")}
        if enable is not None:
            body["enable"] = enable
        if access in ("home", "internet"):
            body["access"] = access
        self.call("admin/wireguard?form=config", "write", **body)

    # ---- admin password -------------------------------------------------------
    def change_password(self, old: str, new: str) -> None:
        keys = self.call("admin/administration?form=account")
        rsa = TplinkRouterSG._rsa_v15_encrypt
        body = {
            "old_pwd": rsa(old, *keys["old_pwd"]),
            "new_pwd": rsa(new, *keys["new_pwd"]),
            "cfm_pwd": rsa(new, *keys["cfm_pwd"]),
        }
        self.call("admin/administration?form=account", "write", **body)

    # ---- Wi-Fi networks (access points) ------------------------------------------------
    def wifi_networks(self) -> list:
        out = []
        for form, label, group in WIFI_NETWORKS:
            n = _wifi_network(form, label, group, self.safe(f"admin/wireless?form={form}"))
            if n:
                out.append(n)
        return out

    def set_wifi_enabled(self, form: str, on: bool) -> dict:
        """Switch one network on or off. Writes only `enable` (what tplinkrouterc6u's set_wifi does for an
        on/off switch), then reads the form back: the change counts only if the router reports it."""
        if form not in WIFI_IDS:
            raise TplinkError(f"Unknown Wi-Fi network: {form}")
        before = self.call(f"admin/wireless?form={form}")
        if not before or not before.get("ssid"):
            raise TplinkError(f"{form} is not set up on this router")
        self.call(f"admin/wireless?form={form}", "write", enable="on" if on else "off")
        after = self.call(f"admin/wireless?form={form}")
        if (after.get("enable") == "on") != on:
            raise TplinkError(f"The router did not switch {before['ssid']} {'on' if on else 'off'}")
        changed = [k for k in ("ssid", "encryption", "hidden", "psk_key", "hwmode", "htmode", "channel")
                   if k in before and before.get(k) != after.get(k)]
        if changed:   # an enable-only write must leave everything else as it was
            raise TplinkError(f"Switching {before['ssid']} also changed: {', '.join(changed)} - check it on the router")
        label, group = next((lb, g) for f, lb, g in WIFI_NETWORKS if f == form)
        return _wifi_network(form, label, group, after)

    # Wireless > Additional Settings. The router's page (index-B9Z_7yZP / AdditionalSettings) reads and writes
    # "admin/wireless?form=wireless_addition_setting" with every field at once: wmm, shortgi, isolate,
    # airtime_fairness, zerowait_dfs (on|off), beacon_int, rts, dtim_period, wpa_group_rekey (numbers).
    WIFI_EXTRA = "admin/wireless?form=wireless_addition_setting"
    EXTRA_SWITCHES = ("wmm", "shortgi", "isolate", "airtime_fairness", "zerowait_dfs")
    EXTRA_NUMBERS = {"beacon_int": (40, 1000), "rts": (1, 2346), "dtim_period": (1, 15), "wpa_group_rekey": (0, 86400)}

    def wifi_extra(self) -> dict:
        """The Additional Settings, as switches (True/False) and numbers. A switch the router leaves out isn't offered."""
        r = self.call(self.WIFI_EXTRA) or {}
        out = {k: r[k] == "on" for k in self.EXTRA_SWITCHES if r.get(k) in ("on", "off")}
        for k in self.EXTRA_NUMBERS:
            try:
                out[k] = int(r[k])
            except (KeyError, TypeError, ValueError):
                pass
        return out

    def set_wifi_extra(self, changes: dict) -> dict:
        """Save Additional Settings the way the router's page does: every field in one write, the changed ones
        replaced. Then read back: each change must have taken and nothing else may have moved."""
        before = self.call(self.WIFI_EXTRA) or {}
        if not before:
            raise TplinkError("The TP-Link Router did not return its additional Wi-Fi settings")
        body = {k: before[k] for k in (*self.EXTRA_SWITCHES, *self.EXTRA_NUMBERS) if k in before}
        want = {}
        for k, v in changes.items():
            if k in self.EXTRA_SWITCHES:
                if k not in before:
                    raise TplinkError(f"This router has no {k} setting")
                if not isinstance(v, bool):
                    raise TplinkError(f"{k} must be on or off")
                want[k] = "on" if v else "off"
            elif k in self.EXTRA_NUMBERS:
                lo, hi = self.EXTRA_NUMBERS[k]
                try:
                    n = int(v)
                except (TypeError, ValueError):
                    raise TplinkError(f"{k} must be a whole number") from None
                if isinstance(v, bool) or str(v).strip() != str(n) or not lo <= n <= hi or (k == "wpa_group_rekey" and 0 < n < 30):
                    rng = "0, or 30-86400" if k == "wpa_group_rekey" else f"{lo}-{hi}"
                    raise TplinkError(f"{k} must be {rng}")
                want[k] = n
            else:
                raise TplinkError(f"Unknown setting: {k}")
        if want.get("wmm") == "off":
            raise TplinkError("WMM stays on: Wi-Fi 6 and 7 need it")
        want = {k: v for k, v in want.items() if str(before.get(k)) != str(v)}   # already so: nothing to send
        if not want:
            return self.wifi_extra()
        body.update(want)
        self.call(self.WIFI_EXTRA, "write", **body)
        after = self.call(self.WIFI_EXTRA) or {}
        missed = [k for k, v in want.items() if str(after.get(k)) != str(v)]
        if missed:
            raise TplinkError(f"The router did not save: {', '.join(missed)}")
        moved = [k for k in body if k not in want and str(after.get(k)) != str(before.get(k))]
        if moved:
            raise TplinkError(f"Saving also changed: {', '.join(moved)} - check it on the router")
        return self.wifi_extra()

    # The router's own Guest Network switch saves guest_<band>_enable to this combined form (its web page,
    # GuestNetworkCard: write "admin/wireless?form=guest_2g&form=guest_5g&form=guest_2g5g" {guest_2g_enable: on|off}).
    GUEST_ALL = "admin/wireless?form=guest_2g&form=guest_5g&form=guest_2g5g"

    def set_guest_wifi(self, on: bool) -> list:
        """Switch every guest network on or off in one save (so one Wi-Fi restart), then read each back.
        A band the combined save left as it was is switched on its own; anything else changing is an error."""
        forms = [f for f, _, g in WIFI_NETWORKS if g == "guest"]
        before = {f: self.safe(f"admin/wireless?form={f}") or {} for f in forms}
        forms = [f for f in forms if before[f].get("ssid")]
        if not forms:
            raise TplinkError("No guest Wi-Fi is set up on this router")
        todo = [f for f in forms if (before[f].get("enable") == "on") != on]
        if todo:
            self.call(self.GUEST_ALL, "write", **{f"{f}_enable": "on" if on else "off" for f in todo})
            for f in todo:
                after = self.call(f"admin/wireless?form={f}") or {}
                if (after.get("enable") == "on") != on:
                    self.set_wifi_enabled(f, on)          # not taken by the combined save: the one-band switch
                    continue
                changed = [k for k in ("ssid", "encryption", "hidden", "psk_key", "hwmode", "htmode", "channel")
                           if k in before[f] and before[f].get(k) != after.get(k)]
                if changed:
                    raise TplinkError(f"Switching {before[f]['ssid']} also changed: {', '.join(changed)} - check it on the router")
        out = []
        for f in forms:
            d = self.call(f"admin/wireless?form={f}") or {}
            if (d.get("enable") == "on") != on:
                raise TplinkError(f"The router did not switch {before[f]['ssid']} {'on' if on else 'off'}")
            label, group = next((lb, g) for x, lb, g in WIFI_NETWORKS if x == f)
            out.append(_wifi_network(f, label, group, d))
        return [n for n in out if n]


# Wi-Fi networks (access points) the router can switch on and off: admin/wireless?form=<id>, field "enable".
# Read-only probe 22 Nov 2026 (BE400 1.5.4): mlo_host, wireless_2g/5g, guest_2g/5g and iot_2g/5g exist;
# wireless_6g is empty on this dual-band model and is skipped.
WIFI_NETWORKS = [
    ("mlo_host", "MLO", "main"), ("wireless_2g", "2.4 GHz", "main"), ("wireless_5g", "5 GHz", "main"),
    ("wireless_6g", "6 GHz", "main"), ("guest_2g", "Guest 2.4 GHz", "guest"), ("guest_5g", "Guest 5 GHz", "guest"),
    ("iot_2g", "IoT 2.4 GHz", "iot"), ("iot_5g", "IoT 5 GHz", "iot"),
]
WIFI_IDS = {w[0] for w in WIFI_NETWORKS}


def _wifi_network(form: str, label: str, group: str, d: dict) -> dict | None:
    if not d or not d.get("ssid"):
        return None
    if form == "wireless_6g" and (d.get("macaddr") or "").startswith("00-00"):
        return None
    bands = d.get("selected_bands") or []
    return {
        "id": form, "label": label if form != "mlo_host" else
        f"MLO ({' + '.join({'2g': '2.4 GHz', '5g': '5 GHz', '6g': '6 GHz'}.get(b, b) for b in bands) or 'multi-link'})",
        "group": group, "ssid": d["ssid"], "enabled": d.get("enable") == "on", "hidden": d.get("hidden") == "on",
        "security": d.get("encryption", ""), "channel": d.get("current_channel") or "", "width": d.get("htmode", ""),
        "mode": d.get("hwmode", ""), "mac": d.get("macaddr", ""),
        # disabled_by: set when something else (schedule, LED/Wi-Fi button) holds it off
        "held_off": str(d.get("disabled_by") or "0") not in ("0", ""), "radio_off": d.get("disabled_all") == "on",
    }


def _wifi(st: dict) -> list:
    """Main + guest SSIDs from status?form=all (no keys)."""
    out = []
    seen = set()
    for prefix, label in (("mlo_host_2g", "MLO"), ("wireless_2g", "2.4 GHz"), ("wireless_5g", "5 GHz"),
                          ("wireless_6g", "6 GHz"), ("guest_2g", "Guest 2.4 GHz"), ("guest_5g", "Guest 5 GHz"),
                          ("iot_2g", "IoT 2.4 GHz"), ("iot_5g", "IoT 5 GHz")):
        ssid = st.get(f"{prefix}_ssid")
        if not ssid:
            continue
        disabled = st.get(f"{prefix}_disabled") == "on" or st.get(f"{prefix}_enable") == "off"
        key = (ssid, label)
        if key in seen:
            continue
        seen.add(key)
        out.append({"band": label, "ssid": ssid, "enabled": not disabled,
                    "security": st.get(f"{prefix}_encryption", ""), "channel": st.get(f"{prefix}_channel", "")})
    return out


def _peer(p: dict, index: int) -> dict:
    return {
        "key": p.get("key"), "index": index, "name": p.get("username", ""),
        "address": p.get("client_address", ""), "allowed": p.get("allowed_client", ""),
        "psk": bool(p.get("psk_enabled")),
    }


def _check_ipv4(a: str) -> None:
    try:
        if ipaddress.ip_address(a).version != 4:
            raise ValueError
    except ValueError:
        raise TplinkError(f"Not an IPv4 address: {a}") from None


_APP_CATS: dict = {"t": 0.0, "by_id": {}}
_QOS_CAT: dict = {"t": 0.0, "list": []}   # QoS app catalog (get_app_list), read once a day


def _dash(m: str) -> str:
    """MAC the way the router's traffic / client forms take it: 'A8-77-E5-..'."""
    return _mac(m).replace(":", "-")


def _speed_bps(v) -> int:
    """Router speed string in bytes/s -> bits/s (0 when missing or not a number)."""
    try:
        return max(0, int(float(v or 0))) * 8
    except (TypeError, ValueError):
        return 0


def _mac(m: str) -> str:
    """Normalise MACs ('a8-77-e5-..' / 'A8:77:E5:..') to 'A8:77:E5:..' for comparisons."""
    return (m or "").strip().upper().replace("-", ":")


def _bps(v):
    """wan_speed bytes/s -> bits/s."""
    try:
        return int(v) * 8
    except (TypeError, ValueError):
        return None


def _size_bytes(v):
    """Disk sizes come as bytes (int or digit string) or as text like "307.7 GB" (the router's GB = 1024^3)."""
    if isinstance(v, (int, float)):
        return int(v)
    m = re.fullmatch(r"\s*([\d.]+)\s*([KMGT]?)B?\s*", str(v or ""), re.I)
    if not m:
        return None
    try:
        return int(float(m.group(1)) * 1024 ** "_KMGT".index((m.group(2) or "_").upper()))
    except ValueError:
        return None


def _pct(v):
    """Router reports load as a 0-1 fraction."""
    try:
        f = float(v)
    except (TypeError, ValueError):
        return None
    return round(f * 100) if f <= 1 else round(f)


def _ip_sort(ip: str):
    try:
        return tuple(int(x) for x in ip.split("."))
    except ValueError:
        return (999,)


def _short(e: Exception) -> str:
    msg = str(e)
    msg = re.sub(r"Response \{.*", "", msg)
    return msg[:200]


def rewrite_endpoint(conf: str, endpoint: str) -> str:
    """Replace the Endpoint line of an exported peer config."""
    if re.search(r"(?m)^Endpoint\s*=", conf):
        return re.sub(r"(?m)^Endpoint\s*=.*$", f"Endpoint = {endpoint}", conf)
    return conf.rstrip() + f"\nEndpoint = {endpoint}\n"
