"""VPN Merge: follow a device by its name when it comes back with a new random MAC.

Phones, tablets and many newer devices use a private (random) MAC address, often a different one for each Wi-Fi
network or a new one every so often. VPN Merge lists devices by MAC, so a phone that reconnects with a new one drops
out of its tunnel. This module works out, from one VPN Merge read, what to do about that:

- add:    a device that is online with a private MAC that isn't listed, whose name matches a listed device - added with
          that entry's tunnel and VPN Access (on or off);
- remove: a listed private-MAC entry that has been offline for GRACE seconds, while another entry with its name is
          online - the old address it no longer uses.

Only private MACs are ever added or removed: a real hardware MAC is a different device even with the same name. Blank,
"Unknown" and MAC-like names are never matched. Pure functions: the caller reads the router and applies the plan.
"""
from __future__ import annotations

import re

GRACE = 600              # an old address must be offline this long before it is removed
DISMISS_KEEP = 30 * 86400  # a MAC you removed yourself is not added back by name for this long

_MAC_LIKE = re.compile(r"^[0-9a-f]{2}([:\-]?[0-9a-f]{2}){5}$", re.I)
_GENERIC = {"", "unknown", "unknown device", "localhost", "android", "--"}


def norm_mac(mac: str) -> str:
    return (mac or "").replace("-", ":").upper()


def private(mac: str) -> bool:
    """A locally administered (random / private) MAC: the first byte has its 0x02 bit set (x2, x6, xA, xE)."""
    m = norm_mac(mac)
    try:
        return bool(int(m[:2], 16) & 0x02)
    except ValueError:
        return False


def name_key(name: str) -> str:
    """The name as matched: trimmed and case-folded; '' for names that can't identify a device."""
    n = " ".join((name or "").split()).casefold()
    if n in _GENERIC or _MAC_LIKE.match(n.replace(" ", "")):
        return ""
    return n


def plan(assigned: list, candidates: list, seen: dict, now: float, dismissed: dict | None = None,
         profiles: set | None = None, grace: float = GRACE) -> dict:
    """What to change. assigned / candidates as tplink.vpn_merge() returns them; seen: {MAC: last time online} (updated
    here); dismissed: {MAC: time} you removed yourself; profiles: the tunnel keys that exist.

    Returns {"add": [{"raw_mac", "name", "type", "online", "server_key", "enabled", "from_mac"}],
             "remove": [{"raw_mac", "mac", "name", "server_key", "offline_for"}],
             "waiting": {MAC: seconds until it would be removed}}."""
    dismissed = dismissed or {}
    online = {}
    for c in candidates or []:
        m = norm_mac(c.get("mac") or c.get("raw_mac"))
        if c.get("online"):
            online[m] = c
            seen[m] = now
    listed = {norm_mac(a.get("mac") or a.get("raw_mac")): a for a in assigned or []}
    for m in listed:                                  # first time we see an offline entry: its offline clock starts now
        seen.setdefault(m, now)

    groups: dict[str, list] = {}
    for m, a in listed.items():
        k = name_key(a.get("name", ""))
        if k:
            groups.setdefault(k, []).append((m, a))

    add, adding_names = [], set()
    for m, c in online.items():
        if m in listed or not private(m) or m in dismissed:
            continue
        k = name_key(c.get("name", ""))
        if not k or k not in groups:
            continue
        # the tunnel to copy: from the entry with this name that was online most recently (a listed one still online wins)
        ok = [(mm, a) for mm, a in groups[k] if not a.get("stale") and (profiles is None or a.get("server_key") in profiles)]
        if not ok:
            continue
        src_mac, src = max(ok, key=lambda x: (x[0] in online, seen.get(x[0], 0)))
        add.append({"raw_mac": c.get("raw_mac") or m, "mac": m, "name": src.get("name") or c.get("name", ""),
                    "type": c.get("type") or src.get("type", ""), "online": True, "server_key": src.get("server_key", ""),
                    "enabled": bool(src.get("enabled")), "from_mac": src_mac})
        adding_names.add(k)

    remove, waiting = [], {}
    for k, members in groups.items():
        live = any(m in online for m, _ in members) or k in adding_names
        if not live:
            continue
        for m, a in members:
            if m in online or not private(m):
                continue
            off_for = now - seen.get(m, now)
            if off_for >= grace:
                remove.append({"raw_mac": a.get("raw_mac") or m, "mac": m, "name": a.get("name", ""),
                               "server_key": a.get("server_key", ""), "offline_for": off_for})
            else:
                waiting[m] = round(grace - off_for)
    return {"add": add, "remove": remove, "waiting": waiting}


def prune_dismissed(dismissed: dict, now: float) -> dict:
    return {m: t for m, t in (dismissed or {}).items() if now - t < DISMISS_KEEP}
