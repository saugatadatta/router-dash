"""Device tracking and the event timeline.

RouterDash already reads both routers' client lists while it is open (TP-Link every 5 s, Jio Gateway every ~20 s on its
page). Each list goes through observe(): devices seen for the first time raise a "new device" alert, devices that
come back or go away become timeline events. Network changes (WAN address, IPv6, fibre state, reconnects) are noted
the same way. Everything is kept in the RouterDash settings folder:

  devices.json   every device ever seen: router, first / last seen, IP, name, trusted
  events.jsonl   the timeline (newest last), trimmed to the last MAX_EVENTS

The first list from a router after an empty start is the baseline: those devices are recorded without alerts.
Nothing is observed while RouterDash is closed - the timeline says so when there is a gap.
"""
from __future__ import annotations

import json
import threading
import time
from pathlib import Path

LEAVE_AFTER = 180        # a device missing this long (in consecutive reads) has left
GAP_AFTER = 600          # no read of a router for this long: RouterDash was closed - don't guess what happened
MAX_EVENTS = 3000
ROUTER_LABEL = {"tplink": "TP-Link Router", "jio": "Jio Gateway"}


def norm_mac(mac: str) -> str:
    return (mac or "").strip().upper().replace("-", ":")


class Tracker:
    def __init__(self, folder: Path) -> None:
        self.folder = folder
        self.dev_file = folder / "devices.json"
        self.ev_file = folder / "events.jsonl"
        self.lock = threading.Lock()
        self.data = self._load()
        self.last_obs: dict[str, float] = {}       # router -> time of its last client list (this run)
        self.state: dict[str, object] = {}         # last network values, for change events
        self._seq = self._last_seq()

    # ---- storage ---------------------------------------------------------------------------------
    def _load(self) -> dict:
        try:
            d = json.loads(self.dev_file.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            d = {}
        d.setdefault("devices", {})
        d.setdefault("baseline", {})
        return d

    def _save(self) -> None:
        try:
            self.folder.mkdir(parents=True, exist_ok=True)
            tmp = self.dev_file.with_suffix(".tmp")
            tmp.write_text(json.dumps(self.data, indent=1), encoding="utf-8")
            tmp.replace(self.dev_file)
        except OSError:
            pass

    def _last_seq(self) -> int:
        ev = self.events(limit=1)
        return ev[-1]["n"] if ev else 0

    def _event(self, kind: str, router: str, title: str, detail: str = "", mac: str = "", alert: bool = False) -> None:
        self._seq += 1
        e = {"n": self._seq, "t": time.time(), "kind": kind, "router": router, "title": title, "detail": detail,
             "mac": mac, "alert": alert, "ack": not alert}
        try:
            self.folder.mkdir(parents=True, exist_ok=True)
            with self.ev_file.open("a", encoding="utf-8") as f:
                f.write(json.dumps(e) + "\n")
            if self.ev_file.stat().st_size > MAX_EVENTS * 400:      # trim now and then, keep the newest
                lines = self.ev_file.read_text(encoding="utf-8").splitlines()[-MAX_EVENTS:]
                self.ev_file.write_text("\n".join(lines) + "\n", encoding="utf-8")
        except OSError:
            pass

    def events(self, since: int = 0, limit: int = 500) -> list:
        try:
            lines = self.ev_file.read_text(encoding="utf-8").splitlines()
        except OSError:
            return []
        out = []
        for line in lines[-max(limit * 4, 2000):]:
            try:
                e = json.loads(line)
            except ValueError:
                continue
            if e.get("n", 0) > since:
                out.append(e)
        return out[-limit:]

    # ---- devices ---------------------------------------------------------------------------------
    def observe(self, router: str, clients: list) -> None:
        """clients: [{mac, ip, name, ...}] - one router's complete current list."""
        now = time.time()
        with self.lock:
            devs = self.data["devices"]
            gap = now - self.last_obs.get(router, 0) > GAP_AFTER
            first_ever = router not in self.data["baseline"]
            seen = set()
            for c in clients:
                mac = norm_mac(c.get("mac"))
                if not mac or mac in seen:
                    continue
                seen.add(mac)
                key = f"{router}|{mac}"
                d = devs.get(key)
                name = (c.get("name") or "").strip()
                name = "" if norm_mac(name) == mac else name
                ip = c.get("ip") or c.get("ipv4") or ""
                if d is None:
                    # Phones and tablets use private (randomised) MACs and may change them: a private MAC whose device
                    # name is already known on this router is that device again, not a stranger.
                    private = int(mac[:2], 16) & 2 if len(mac) == 17 else 0
                    same = next((x for x in devs.values() if private and name and x["router"] == router
                                 and x.get("name") == name and x.get("trusted")), None)
                    devs[key] = d = {"router": router, "mac": mac, "first": now, "last": now, "ip": ip, "name": name,
                                     "trusted": first_ever or bool(same), "online": True}
                    if same:
                        self._event("join", router, f"{name} joined with a new private MAC", f"{ip} · {mac} (was {same['mac']})", mac)
                    elif not first_ever:
                        self._event("new", router, f"New device on the {ROUTER_LABEL[router]}: {name or mac}",
                                    f"{ip} · {mac}", mac, alert=True)
                    continue
                if not d.get("online") and not gap:
                    self._event("join", router, f"{d.get('alias') or name or d.get('name') or mac} joined", f"{ip} · {ROUTER_LABEL[router]}", mac)
                d.update(last=now, ip=ip or d.get("ip", ""), online=True)
                if name:
                    d["name"] = name
            if first_ever:
                self.data["baseline"][router] = now
                self._event("baseline", router, f"Started tracking the {ROUTER_LABEL[router]}",
                            f"{len(seen)} device(s) recorded as known - from now on, new ones raise an alert")
            for key, d in devs.items():
                if d["router"] != router or not d.get("online") or d["mac"] in seen:
                    continue
                if gap:                      # we weren't watching: mark offline quietly
                    d["online"] = False
                elif now - d["last"] > LEAVE_AFTER:
                    d["online"] = False
                    self._event("leave", router, f"{d.get('alias') or d.get('name') or d['mac']} left", f"{d.get('ip', '')} · {ROUTER_LABEL[router]}", d["mac"])
            self.last_obs[router] = now
            self._save()

    def devices(self) -> list:
        with self.lock:
            return sorted(self.data["devices"].values(), key=lambda d: -d.get("last", 0))

    def set_trust(self, mac: str, trusted: bool = True) -> None:
        mac = norm_mac(mac)
        with self.lock:
            for d in self.data["devices"].values():
                if d["mac"] == mac:
                    d["trusted"] = trusted
            self._save()

    def ack(self, mac: str = "") -> int:
        """Mark alerts as seen (one device's, or all). Returns how many were changed."""
        mac = norm_mac(mac)
        with self.lock:
            try:
                lines = self.ev_file.read_text(encoding="utf-8").splitlines()
            except OSError:
                return 0
            n, out = 0, []
            for line in lines:
                try:
                    e = json.loads(line)
                except ValueError:
                    continue
                if e.get("alert") and not e.get("ack") and (not mac or e.get("mac") == mac):
                    e["ack"] = True
                    n += 1
                out.append(json.dumps(e))
            if n:
                try:
                    self.ev_file.write_text("\n".join(out) + "\n", encoding="utf-8")
                except OSError:
                    return 0
            return n

    def open_alerts(self) -> list:
        return [e for e in self.events(limit=MAX_EVENTS) if e.get("alert") and not e.get("ack")]

    # ---- network changes -------------------------------------------------------------------------
    def note(self, kind: str, router: str, title: str, detail: str = "") -> None:
        with self.lock:
            self._event(kind, router, title, detail)

    def change(self, key: str, value, router: str, title_fn, detail: str = "") -> None:
        """Notes an event when a watched value changes (the first value only sets the baseline)."""
        if value in (None, "", [], {}):
            return
        with self.lock:
            old = self.state.get(key)
            self.state[key] = value
            if old is not None and old != value:
                self._event("network", router, title_fn(old, value), detail)
