"""Security overview for both routers: everything reachable from outside, the Wi-Fi settings that matter, firmware
and admin hygiene - one list of findings, each with a level, a plain explanation and where to change it.

Built from read-only data: the TP-Link Router's own Network Check plus its settings (TpLink.security_info), the Jio
Gateway's details and firewall/port-forward tables. Nothing here changes a router.
"""
from __future__ import annotations

import ipaddress
import time

# Services that should never face the internet (file sharing, remote desktop, databases, plain-text logins).
RISKY_PORTS = {21: "FTP", 22: "SSH", 23: "Telnet", 135: "Windows RPC", 139: "NetBIOS", 445: "Windows file sharing (SMB)",
               1433: "SQL Server", 3306: "MySQL", 3389: "Remote Desktop", 5432: "PostgreSQL", 5900: "VNC", 8291: "Winbox"}
PASSWORD_DAYS = 45          # default: change each router's admin password every 45 days (Settings can change it)
PASSWORD_DUE_SOON = 7       # "due in N days" from this many days before


def _ports(text) -> list[int]:
    out = []
    for part in str(text or "").replace(" ", "").split(","):
        a, _, b = part.partition("-")
        if a.isdigit():
            lo, hi = int(a), int(b) if b.isdigit() else int(a)
            out += [p for p in RISKY_PORTS if lo <= p <= hi]
    return out


def _all_ports(text) -> list[int]:
    out = []
    for part in str(text or "").replace(" ", "").split(","):
        a, _, b = part.partition("-")
        if a.isdigit():
            lo, hi = int(a), int(b) if b.isdigit() else int(a)
            out += range(lo, min(hi, lo + 2000) + 1)
    return out


def _risky(text) -> str:
    hits = _ports(text)
    return ", ".join(f"{p} ({RISKY_PORTS[p]})" for p in hits)


def _private(ip: str) -> bool:
    try:
        return ipaddress.IPv4Address(ip).is_private
    except ValueError:
        return False


def findings(tp: dict | None, tp_error: str, jio_details: dict | None, jio_forwards: dict | None, jio_rules: dict | None,
             jio_summary: dict | None, password_set: dict, tp_wan_ipv4: str = "", password_days: int = PASSWORD_DAYS) -> list[dict]:
    out: list[dict] = []

    # Who can reach the TP-Link Router's WAN side over IPv4? Behind the Jio Gateway (double NAT) only devices on the
    # Jio network - unless the Jio Gateway forwards that port to it and has a public IPv4 (not CGNAT).
    behind_jio = _private(tp_wan_ipv4)
    jio_public_v4 = bool(jio_summary) and not (jio_summary.get("wan") or {}).get("cgnat", True)
    jio_to_tp = [f for f in ((jio_forwards or {}).get("forwards") or []) if f.get("destination") == tp_wan_ipv4]

    def reach(ports_text) -> tuple[bool, str]:
        """(reachable from the internet, plain words for who can reach it)"""
        if not behind_jio:
            return True, "the internet"
        wanted = set(_all_ports(ports_text))
        if jio_public_v4 and any(wanted & set(_all_ports(f.get("external_port"))) for f in jio_to_tp):
            return True, "the internet (the Jio Gateway forwards it here)"
        return False, "devices on the Jio Gateway's network (192.168.29.x) only - not the internet"

    def add(router, area, level, title, detail="", tab="", fix=None, go=None):
        out.append({"router": router, "area": area, "level": level, "title": title, "detail": detail, "tab": tab, "fix": fix, "go": go})

    def fix(fid, label, confirm, undo=False):
        return {"id": fid, "label": label, "confirm": confirm, "undo": undo}

    # ---- TP-Link Router ----------------------------------------------------------------------------
    if tp is None:
        add("tplink", "exposure", "bad", "TP-Link Router not readable", tp_error)
    else:
        c = tp.get("checkup") or {}
        add("tplink", "exposure", "bad" if tp["remote_admin"] else "ok", "Remote management " + ("on" if tp["remote_admin"] else "off"),
            f"The router's admin page is reachable from the internet at {tp['remote_address']}." if tp["remote_admin"]
            else "The admin page is reachable from the home network only.")
        add("tplink", "exposure", "warn" if tp["upnp"] else "ok", "UPnP " + ("on" if tp["upnp"] else "off"),
            (f"Devices can open ports on the router by themselves - {len(tp['upnp_mappings'])} open right now."
             if tp["upnp"] else "Devices can't open ports by themselves."), "tplink",
            fix("tp-upnp-off", "Turn off", "Devices will no longer open ports by themselves. Some game consoles and "
                "video-call apps use UPnP for the best connection; they still work, sometimes with a 'strict NAT' warning.")
            if tp["upnp"] else fix("tp-upnp-on", "Turn on", "Devices will be able to open ports on the router by themselves again.", undo=True))
        for m in tp["upnp_mappings"]:
            add("tplink", "exposure", "warn", f"UPnP opening: {m.get('name') or m.get('description') or 'unnamed'}",
                f"{m.get('protocol', '')} {m.get('external_port', '')} → {m.get('ipaddr') or m.get('ip', '')}:{m.get('internal_port', '')}", "tplink")
        add("tplink", "exposure", ("bad" if reach("1-65535")[0] else "warn") if tp["dmz"] else "ok", "DMZ " + ("on" if tp["dmz"] else "off"),
            f"Every inbound connection from {reach('1-65535')[1]} goes to {tp['dmz_host']}." if tp["dmz"] else "No device takes all inbound traffic.")
        for t in tp["port_triggers"]:
            if not t["enabled"]:
                continue
            risky = _risky(t["open"])
            internet, who = reach(t["open"])
            add("tplink", "exposure", ("bad" if internet else "warn") if risky else "warn", f"Port triggering: {t['name']}",
                f"Outgoing traffic on {t['trigger']} opens {t['protocol']} {t['open']} to {who}."
                + (f" {risky} should not be open to other networks." if risky else ""), "tplink",
                fix(f"tp-pt-off:{t['name']}", "Turn off", f"The port trigger {t['name']} stays defined on the router but stops "
                    f"opening {t['open']}. Turn it on again here or on the router at any time."))
        for t in tp["port_triggers"]:
            if not t["enabled"]:
                add("tplink", "exposure", "ok", f"Port triggering: {t['name']} off", f"Defined but not opening {t['open']}.", "tplink",
                    fix(f"tp-pt-on:{t['name']}", "Turn on", f"The port trigger {t['name']} will open {t['protocol']} {t['open']} again "
                        "when its trigger port is used.", undo=True))
        for f in tp["port_forwards"] or []:
            if not f["enabled"]:
                continue
            risky = _risky(f["external_port"])
            internet, who = reach(f["external_port"])
            add("tplink", "exposure", ("bad" if internet else "warn") if risky else "info", f"Port forward: {f['name']}",
                f"{f['protocol']} {f['external_port']} → {f['ip']}, reachable from {who}."
                + (f" {risky} should not be open to other networks." if risky else ""), "routing:forward")
        for o in tp["ipv6_openings"]:
            add("tplink", "exposure", "warn", f"IPv6 opening: {o.get('name') or 'unnamed'}",
                f"{o.get('protocol', '')} {o.get('external_port') or o.get('port', '')} to {o.get('ipaddr') or o.get('mac', '')}", "tplink")
        add("tplink", "exposure", "warn" if tp["wan_ping"] else "ok", "Ping from the internet " + ("answered" if tp["wan_ping"] else "ignored"),
            "Answering pings makes the router easy to find." if tp["wan_ping"] else "The router stays silent to pings from outside.")
        add("tplink", "exposure", "ok" if tp["spi_firewall"] else "bad", "SPI firewall " + ("on" if tp["spi_firewall"] else "off"),
            "Unrequested inbound traffic is dropped." if tp["spi_firewall"] else "The firewall that drops unrequested traffic is off.")

        # Wi-Fi
        if c.get("WPS") == "unsafe":
            add("tplink", "wifi", "warn", "WPS is on", "WPS PINs can be guessed; turn WPS off unless you pair devices with the button.", "tplink",
                fix("tp-wps-off", "Turn off", "New devices then join with the Wi-Fi password only (no WPS button or PIN). "
                    "Devices already connected are not affected."))
        elif c.get("WPS") == "safe":
            add("tplink", "wifi", "ok", "WPS is off", "", "", fix("tp-wps-on", "Turn on", "The router's WPS button and PIN pairing will work again.", undo=True))
        for w in tp["wifi_password"]:
            weak = w["score"] < 60
            add("tplink", "wifi", "warn" if weak else "ok", f"Wi-Fi password ({w['band']}): strength {w['score']}/100",
                "The router rates it weak - use 12+ characters mixing words, digits and symbols." if weak else "The router rates it strong.", "tplink")
        for w in tp["wifi_password"]:
            if w["encryption"] and w["encryption"] != "safe":
                add("tplink", "wifi", "bad", f"Weak Wi-Fi encryption ({w['band']})", "Use WPA2 or WPA3 (AES).", "tplink")
        if c.get("guestNetwork") == "unsafe":
            add("tplink", "wifi", "warn", "Guest network is not isolated or protected", "", "tplink")
        if tp.get("guest_access") is not None:
            shares = ", ".join(tp.get("shares") or []) or "the USB share"
            add("tplink", "wifi", ("warn" if tp.get("guest_wifi_on") else "info") if tp["guest_access"] else "ok",
                "Guests can reach your home network" if tp["guest_access"] else "Guests kept off your home network",
                (f"Devices on guest Wi-Fi can reach your computers and {shares}." if tp.get("guest_wifi_on")
                 else f"Guest Wi-Fi is off now - once it's on, guests could reach your computers and {shares}.")
                if tp["guest_access"] else f"Guest Wi-Fi reaches the internet only, not your devices or {shares}.", "tplink",
                fix("tp-guest-access-off", "Turn off", "Guests keep internet access but can no longer reach your computers, "
                    "printers or the USB share.") if tp["guest_access"]
                else fix("tp-guest-access-on", "Allow", "Guests will be able to reach your computers, printers and the USB share.", undo=True))
        if tp.get("secure_sharing") is not None and tp.get("shares"):
            add("tplink", "exposure", "ok" if tp["secure_sharing"] else "bad",
                "USB share needs a password" if tp["secure_sharing"] else "USB share open without a password",
                f"{', '.join(tp['shares'])}: only the share accounts can open it." if tp["secure_sharing"]
                else f"Anyone on the home network can open {', '.join(tp['shares'])}. Turn on Secure Sharing (USB > Sharing Access).", "tplink")
        add("tplink", "wifi", "ok" if tp["iot_isolation"] else "info", "IoT isolation " + ("on" if tp["iot_isolation"] else "off"),
            "Smart devices on the IoT network can't reach your computers and phones." if tp["iot_isolation"] else "")

        # firmware
        fw = tp["firmware"]
        add("tplink", "firmware", "ok" if fw["auto_upgrade"] else "info", f"Firmware {fw['version']}",
            ("Installs updates by itself." if fw["auto_upgrade"] else "Automatic updates are off - check Firmware Update on the router now and then.")
            + (" The router's checkup rates this version out of date." if c.get("firmwareVer") == "unsafe" else ""))
        r = tp["reboot_schedule"]
        if r["enabled"]:
            add("tplink", "firmware", "info", "Scheduled reboot", f"Every {r['cycle']} ({r['day']}) at {r['time']}.")

    # ---- Jio Gateway -------------------------------------------------------------------------------
    if jio_details is None:
        add("jio", "exposure", "warn", "Jio Gateway details not read yet", "Open the Jio Gateway page once, then Reload here.")
    else:
        sec = jio_details.get("security") or {}
        add("jio", "exposure", "bad" if sec.get("dmz4") else "ok", "DMZ (IPv4) " + ("on" if sec.get("dmz4") else "off"),
            f"Every inbound IPv4 connection goes to {sec.get('dmz4_host') or 'one device'}." if sec.get("dmz4") else "", "jio")
        add("jio", "exposure", "bad" if sec.get("dmz6") else "ok", "DMZ (IPv6) " + ("on" if sec.get("dmz6") else "off"),
            f"{sec.get('dmz6_host') or 'One device'} is open to all inbound IPv6." if sec.get("dmz6") else "", "jio")
        if sec.get("upnp") is None:   # newer firmware hides the UPnP page
            add("jio", "exposure", "info", "UPnP unknown", "The Jio Gateway's firmware doesn't show its UPnP setting.", "jio")
        else:
            add("jio", "exposure", "warn" if sec.get("upnp") else "ok", "UPnP " + ("on" if sec.get("upnp") else "off"),
                "Devices can open ports on the gateway by themselves." if sec.get("upnp") else "", "jio")
        add("jio", "exposure", "warn" if sec.get("wan_ping") else "ok", "Ping from the internet " + ("answered" if sec.get("wan_ping") else "ignored"), "", "jio")
        off = [k for k, v in (sec.get("protections") or {}).items() if not v]
        add("jio", "exposure", "warn" if off else "ok", "Attack filters " + ("partly off" if off else "all on"),
            ("Off: " + ", ".join(off)) if off else "", "jio")
        wifi_on = (jio_details.get("system") or {}).get("wifi_enabled")
        on_jio_wifi = len(jio_details.get("wifi_clients") or [])
        if wifi_on is not None:
            add("jio", "wifi", "info", "Jio Gateway Wi-Fi " + ("on" if wifi_on else "off"),
                ("A second Wi-Fi network next to the TP-Link Router's. Devices on it are outside the TP-Link Router's protection"
                 f" - {on_jio_wifi} connected now." if wifi_on else "Only the TP-Link Router's Wi-Fi is on."), "jio",
                fix("jio-wifi-off", "Turn off", f"All of the Jio Gateway's Wi-Fi networks go off. {on_jio_wifi} device(s) on them "
                    "lose their connection - connect them to the TP-Link Router's Wi-Fi first. Wired devices are not affected.", undo=True)
                if wifi_on else fix("jio-wifi-on", "Turn on", "The Jio Gateway's Wi-Fi networks come back with their saved names and passwords.", undo=True))
    if jio_forwards is not None:
        for f in jio_forwards.get("forwards") or []:
            risky = _risky(f.get("external_port"))
            add("jio", "exposure", "bad" if risky else "info", f"Port forward: {f['service']}",
                f"{f.get('protocol') or ''} {f.get('external_port') or ''} → {f['destination']}" + (f" - {risky} should never face the internet." if risky else ""), "routing-jio:forward")
    if jio_rules is not None:
        for r in jio_rules.get("ipv6") or []:
            if r.get("direction") == "Inbound" and r.get("action", "").upper().startswith(("ALLOW", "ACCEPT")) and r.get("status") == "Enabled":
                add("jio", "exposure", "info", f"IPv6 inbound allowed: {r['service']}", f"to {r.get('destination') or 'any'} from {r.get('source') or 'any'}", "firewall")
    if jio_summary:
        add("jio", "firmware", "info", f"Firmware {jio_summary.get('firmware', '')}", "Jio updates the gateway itself.")

    # ---- admin passwords: changed within the policy (default 45 days)? -------------------------------
    for router, label in (("tplink", "TP-Link Router"), ("jio", "Jio Gateway")):
        t = (password_set or {}).get(router)
        go = {"kind": "password", "router": router, "label": "Change Now"}
        if not t:
            add(router, "admin", "warn", f"{label} admin password: last change unknown",
                f"Change it once from RouterDash and it's tracked from then on (policy: every {password_days} days).", "settings", go=go)
            continue
        days = int((time.time() - t) / 86400)
        left = password_days - days
        when = time.strftime("%d %b %Y", time.localtime(t))
        if left < 0:
            add(router, "admin", "bad", f"{label} admin password overdue by {-left} day{'s' if -left != 1 else ''}",
                f"Last changed {when} ({days} days ago). Your policy is a new password every {password_days} days.", "settings", go=go)
        elif left <= PASSWORD_DUE_SOON:
            add(router, "admin", "warn", f"{label} admin password due {'today' if left == 0 else f'in {left} day' + ('s' if left != 1 else '')}",
                f"Last changed {when} ({days} days ago). Your policy is a new password every {password_days} days.", "settings", go=go)
        else:
            add(router, "admin", "ok", f"{label} admin password changed {days} day{'s' if days != 1 else ''} ago",
                f"Next change due in {left} days (policy: every {password_days} days).", "settings")
    return out
