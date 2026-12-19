"""Follow a device by its name when it comes back with a new random MAC - for VPN Merge and Parental Controls.

Phones, tablets and many newer devices use a private (random) MAC address, often a different one for each Wi-Fi
network or a new one every so often. VPN Merge lists devices by MAC, so a phone that reconnects with a new one drops
out of its tunnel. This module works out, from one VPN Merge read, what to do about that:

- add:    a device that is online with a private MAC that isn't listed, whose name matches a listed device - added with
          that entry's tunnel and VPN Access (on or off);
- remove: a listed private-MAC entry that has been offline for GRACE seconds, while another entry with its name is
          online, and either the device now uses a newer address on the same Wi-Fi network (the old one is retired), or
          the name has more than KEEP entries (the one unused longest goes first).

Android and others keep one private address per Wi-Fi network, so a phone that moves between the 5 GHz and 2.4 GHz
networks has two addresses, both still in use: each address's network is remembered (aps) and one per network is kept.

Only private MACs are ever added or removed: a real hardware MAC is a different device even with the same name. Blank,
"Unknown" and MAC-like names are never matched, nor two devices of different known types (a phone and a laptop that
share a name). Pure functions: the caller reads the router and applies the plan. Parental Controls uses the same plan,
with its profiles in place of tunnels (server_key = profile id, enabled always True).
"""
from __future__ import annotations

import re

GRACE = 600              # an old address must be offline this long before it is removed
KEEP = 3                 # addresses kept per name - one per Wi-Fi network the device uses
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


_GENERIC_TYPE = {"", "other", "others", "unknown", "--"}


def same_type(a: str, b: str) -> bool:
    """Types agree, or one of them isn't known (a new address is often typed later than its name)."""
    a, b = (a or "").strip().casefold(), (b or "").strip().casefold()
    return a in _GENERIC_TYPE or b in _GENERIC_TYPE or a == b


def name_key(name: str) -> str:
    """The name as matched: trimmed and case-folded; '' for names that can't identify a device."""
    n = " ".join((name or "").split()).casefold()
    if n in _GENERIC or _MAC_LIKE.match(n.replace(" ", "")):
        return ""
    return n


def plan(assigned: list, candidates: list, seen: dict, now: float, dismissed: dict | None = None,
         profiles: set | None = None, grace: float = GRACE, aps: dict | None = None, keep: int = KEEP) -> dict:
    """What to change. assigned / candidates as tplink.vpn_merge() returns them (a candidate may carry "ap": the Wi-Fi
    network it is on); seen: {MAC: last time online} and aps: {MAC: Wi-Fi network} (both updated here); dismissed:
    {MAC: time} you removed yourself; profiles: the tunnel keys that exist.

    Returns {"add": [{"raw_mac", "name", "type", "online", "server_key", "enabled", "from_mac", "ap"}],
             "remove": [{"raw_mac", "mac", "name", "server_key", "offline_for", "ap", "why", "newer"}],
             "waiting": {MAC: seconds until it would be removed}}.  why: "replaced" (a newer address on the same
    network, named in newer) or "extra" (more than keep entries for the name)."""
    dismissed = dismissed or {}
    aps = aps if aps is not None else {}
    online = {}
    for c in candidates or []:
        m = norm_mac(c.get("mac") or c.get("raw_mac"))
        if c.get("online"):
            online[m] = c
            seen[m] = now
            if c.get("ap"):
                aps[m] = c["ap"]
    listed = {norm_mac(a.get("mac") or a.get("raw_mac")): a for a in assigned or []}
    for m in listed:                                  # first time we see an offline entry: its offline clock starts now
        seen.setdefault(m, now)

    groups: dict[str, list] = {}
    for m, a in listed.items():
        k = name_key(a.get("name", ""))
        if k:
            groups.setdefault(k, []).append((m, a))

    add, adding_names = [], {}
    for m, c in online.items():
        if m in listed or not private(m) or m in dismissed:
            continue
        k = name_key(c.get("name", ""))
        if not k or k not in groups:
            continue
        # the tunnel to copy: from the entry with this name that was online most recently (a listed one still online wins)
        ok = [(mm, a) for mm, a in groups[k] if not a.get("stale") and (profiles is None or a.get("server_key") in profiles)
              and same_type(c.get("type", ""), a.get("type", ""))]
        if not ok:
            continue
        src_mac, src = max(ok, key=lambda x: (x[0] in online, seen.get(x[0], 0)))
        add.append({"raw_mac": c.get("raw_mac") or m, "mac": m, "name": src.get("name") or c.get("name", ""),
                    "type": c.get("type") or src.get("type", ""), "online": True, "server_key": src.get("server_key", ""),
                    "enabled": bool(src.get("enabled")), "from_mac": src_mac, "ap": aps.get(m, "")})
        adding_names.setdefault(k, []).append(m)

    remove, waiting = [], {}
    last = lambda m: now if m in online else seen.get(m, 0)   # noqa: E731 - when an address was last in use
    for k, members in groups.items():
        live = any(m in online for m, _ in members) or k in adding_names
        if not live:
            continue
        everyone = [m for m, _ in members] + adding_names.get(k, [])
        newest = {}                                   # Wi-Fi network -> the address the device uses there now
        for m in everyone:
            ap = aps.get(m)
            if ap and (ap not in newest or last(m) > last(newest[ap])):
                newest[ap] = m
        why = {}
        for m, _ in members:
            ap = aps.get(m)
            if m not in online and private(m) and ap and newest.get(ap, m) != m:
                why[m] = "replaced"
        kept = sorted((m for m in everyone if m not in why), key=lambda m: (m in online, last(m)), reverse=True)
        for m in kept[keep:]:                         # over the limit: the ones unused longest
            if m not in online and private(m) and m not in adding_names.get(k, []):
                why[m] = "extra"
        for m, a in members:
            if m not in why:
                continue
            off_for = now - seen.get(m, now)
            if off_for >= grace:
                remove.append({"raw_mac": a.get("raw_mac") or m, "mac": m, "name": a.get("name", ""),
                               "server_key": a.get("server_key", ""), "offline_for": off_for, "ap": aps.get(m, ""),
                               "why": why[m], "newer": newest.get(aps.get(m, ""), "") if why[m] == "replaced" else ""})
            else:
                waiting[m] = round(grace - off_for)
    return {"add": add, "remove": remove, "waiting": waiting}


def prune_dismissed(dismissed: dict, now: float) -> dict:
    return {m: t for m, t in (dismissed or {}).items() if now - t < DISMISS_KEEP}
