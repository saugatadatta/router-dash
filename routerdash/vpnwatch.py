"""VPN Merge watchdog: notices a tunnel that says Connected but carries nothing, and reconnects it.

The TP-Link Router can't test traffic through its own tunnels (its Test Ping only reaches a provider's server over
the normal internet), so the watchdog watches traffic instead, from readings RouterDash already takes:

* a tunnel in use: devices keep pushing data into it (its upload) while nothing comes back (its download stays at
  zero) for DEAD_AFTER seconds -> the tunnel is dead;
* an idle tunnel is left alone; the moment a device is added to it, or a device on it comes online, a short check
  starts and the result is logged (verified, dead, or "no traffic yet");
* a tunnel that is switched on but hasn't connected for NOT_CONNECTED_AFTER while a device needs it -> dead too.

A dead tunnel is switched off and on again (the caller does that and reports back), then verified: traffic must
come back within VERIFY_WINDOW. Safeguards: only tunnels the user switched on, one reconnect per COOLDOWN per
tunnel, and after MAX_TRIES failed reconnects in a row the watchdog stops acting on that tunnel and says so
(it resumes by itself once traffic flows again, or when the user resets it).

This module only decides; it never talks to a router. Every step it takes comes back as an event to be logged.
"""
from __future__ import annotations

import time

PUSH_MIN = 1000          # bit/s into the tunnel that counts as devices pushing data
BACK_MAX = 500           # bit/s out of the tunnel below which "nothing came back"
ALIVE_MIN = 2000         # bit/s out of the tunnel that proves it carries traffic
DEAD_AFTER = 45          # s of pushing with nothing back
DEAD_SAMPLES = 5         # ... seen in at least this many readings
QUIET_RESET = 30         # s with no pushing ends a suspicion (devices went quiet)
JOIN_WATCH = 90          # s a "device joined" check waits for traffic
VERIFY_WINDOW = 90       # s after a reconnect for traffic to come back
NOT_CONNECTED_AFTER = 180
COOLDOWN = 600           # s between reconnects of one tunnel
MAX_TRIES = 3


def _mbps(bps: float) -> str:
    v = (bps or 0) / 1e6
    return f"{v:.2f}" if v < 10 else f"{v:.1f}"


def _rate(bps: float) -> str:
    return f"{_mbps(bps)} Mbps" if bps >= 100_000 else f"{round((bps or 0) / 1000, 1)} kbps"


class VpnWatch:
    def __init__(self) -> None:
        self.t: dict = {}            # per tunnel key: state
        self._now = 0.0              # the reading being handled (events carry its time)

    def _st(self, key: str) -> dict:
        return self.t.setdefault(key, {
            "phase": "idle", "online": set(), "status": None, "bad_since": None, "bad_n": 0, "pushed": 0.0,
            "quiet_since": None, "watch_until": None, "watch_who": "", "verify_until": None, "verify_pushed": False,
            "nc_since": None, "nc_logged": False, "fails": 0, "last_action": 0.0, "cool_logged": False,
            "last_good": None, "down": 0, "up": 0, "users_online": 0, "name": key,
        })

    # ---- what the caller sees ---------------------------------------------------------------------------------
    def snapshot(self) -> dict:
        now = time.time()
        out = {}
        for k, s in self.t.items():
            out[k] = {"phase": s["phase"], "fails": s["fails"], "last_action": s["last_action"] or None,
                      "last_good": s["last_good"], "down": s["down"], "up": s["up"], "users_online": s["users_online"],
                      "cool_until": (s["last_action"] + COOLDOWN) if s["last_action"] and now < s["last_action"] + COOLDOWN else None,
                      "watch_who": s["watch_who"] if s["phase"] in ("checking",) else ""}
        return out

    def reset(self, key: str) -> list:
        self._now = time.time()
        s = self._st(key)
        was = s["phase"]
        s.update(fails=0, phase="idle", bad_since=None, bad_n=0, cool_logged=False, verify_until=None)
        return [self._ev("info", key, "Reset by you" + (" - the watchdog acts on this tunnel again" if was == "gave_up" else ""))]

    def forget(self, keys: set) -> None:
        for k in [k for k in self.t if k not in keys]:
            del self.t[k]

    # ---- one reading -----------------------------------------------------------------------------------------
    def observe(self, now: float, tunnels: dict, members: dict, rates: dict, merge_on: bool = True) -> tuple[list, list]:
        """tunnels: {key: {name, enabled, status, down, up}} (bit/s); members: {key: [(mac, name), ...]} devices that
        go through each tunnel; rates: {mac: (name, down, up)} devices online now. Returns (events, keys to reconnect)."""
        events, act = [], []
        self._now = now
        self.forget(set(tunnels))
        for key, tun in tunnels.items():
            s = self._st(key)
            s["name"] = tun.get("name") or key
            name = s["name"]
            on_now = {m: rates[m] for m, _ in members.get(key, []) if m in rates}
            s["users_online"] = len(on_now)
            if not merge_on or not tun.get("enabled"):
                if s["phase"] != "off":
                    s.update(phase="off", bad_since=None, bad_n=0, watch_until=None, verify_until=None, nc_since=None,
                             online=set(on_now))
                continue
            if s["phase"] == "off":
                s["phase"] = "idle"
            down, up, status = tun.get("down") or 0, tun.get("up") or 0, tun.get("status") or "disconnected"
            s["down"], s["up"] = down, up

            # connection state changes (the router's own word for it)
            if s["status"] is not None and status != s["status"]:
                if status == "connected":
                    events.append(self._ev("ok", key, "Tunnel connected"))
                elif s["status"] == "connected":
                    events.append(self._ev("warn", key, f"Tunnel {'connecting' if status == 'connecting' else 'disconnected'}"))
            s["status"] = status

            # devices joining: added to the tunnel, or online again -> a short check
            joined = [rates[m][0] or m for m in on_now if m not in s["online"]]
            s["online"] = set(on_now)
            if joined and s["phase"] not in ("gave_up", "verifying"):
                who = ", ".join(joined[:3]) + (f" +{len(joined) - 3}" if len(joined) > 3 else "")
                s.update(watch_until=now + JOIN_WATCH, watch_who=who)
                if s["phase"] in ("idle", "healthy"):
                    s["phase"] = "checking"
                events.append(self._ev("info", key, f"{who} started using it - checking that traffic flows"))

            # switched on but not connected while a device needs it
            if status != "connected":
                s["nc_since"] = s["nc_since"] or now
                if on_now and now - s["nc_since"] >= NOT_CONNECTED_AFTER and s["phase"] != "gave_up":
                    if not s["nc_logged"]:
                        s["nc_logged"] = True
                        events.append(self._ev("error", key, f"Switched on but not connected for {round((now - s['nc_since']) / 60)} min "
                                                             f"while {len(on_now)} device(s) need it"))
                    self._dead(now, key, s, events, act)
                continue
            s["nc_since"], s["nc_logged"] = None, False

            # traffic coming back: the tunnel works
            if down >= ALIVE_MIN:
                if s["phase"] == "verifying":
                    events.append(self._ev("ok", key, f"Reconnect worked - traffic is back ({_rate(down)} down)"))
                    s["fails"] = 0
                elif s["phase"] == "gave_up":
                    events.append(self._ev("ok", key, f"Traffic is flowing again ({_rate(down)} down) - the watchdog acts on this tunnel again"))
                    s["fails"] = 0
                elif s["phase"] == "suspect":
                    events.append(self._ev("ok", key, f"Traffic came back by itself ({_rate(down)} down)"))
                elif s["phase"] == "checking":
                    events.append(self._ev("ok", key, f"Verified for {s['watch_who']}: traffic flows ({_rate(down)} down, {_rate(up)} up)"))
                s.update(phase="healthy", last_good=now, bad_since=None, bad_n=0, quiet_since=None, watch_until=None,
                         verify_until=None, cool_logged=False)
                continue

            pushing = up >= PUSH_MIN and down < BACK_MAX
            if s["phase"] == "verifying":
                s["verify_pushed"] = s["verify_pushed"] or pushing
                if now >= s["verify_until"]:
                    if s["verify_pushed"]:
                        s["fails"] += 1
                        if s["fails"] >= MAX_TRIES:
                            s["phase"] = "gave_up"
                            events.append(self._ev("error", key, f"Reconnect didn't bring traffic back ({s['fails']} tries in a row) - "
                                                                 "stopping here; the VPN server or provider is probably down. "
                                                                 "The watchdog acts again once traffic flows, or when you reset it"))
                        else:
                            s.update(phase="suspect", bad_since=now, bad_n=0, pushed=0.0)
                            events.append(self._ev("error", key, f"Reconnect didn't bring traffic back (try {s['fails']} of {MAX_TRIES})"))
                    else:
                        s["phase"] = "idle"
                        events.append(self._ev("info", key, "Reconnected; no device sent anything since, so nothing to verify yet"))
                    s["verify_until"] = None
                continue

            if pushing:
                s["quiet_since"] = None
                if s["bad_since"] is None:
                    s.update(bad_since=now, bad_n=0, pushed=0.0)
                s["bad_n"] += 1
                s["pushed"] = max(s["pushed"], up)
                if s["phase"] not in ("suspect", "gave_up") and s["bad_n"] == 2:
                    s["phase"] = "suspect"
                    events.append(self._ev("warn", key, f"Devices are sending ({_rate(up)} into the tunnel) but nothing is coming back - watching"))
                if s["phase"] != "gave_up" and now - s["bad_since"] >= DEAD_AFTER and s["bad_n"] >= DEAD_SAMPLES:
                    events.append(self._ev("error", key, f"Dead: devices sent up to {_rate(s['pushed'])} into the tunnel for "
                                                         f"{round(now - s['bad_since'])} s and nothing came back"))
                    self._dead(now, key, s, events, act)
            else:
                if s["bad_since"] is not None:
                    s["quiet_since"] = s["quiet_since"] or now
                    if now - s["quiet_since"] >= QUIET_RESET:
                        if s["phase"] == "suspect":
                            events.append(self._ev("info", key, "Devices went quiet before a verdict - will look again when they send"))
                            s["phase"] = "idle"
                        s.update(bad_since=None, bad_n=0, quiet_since=None)

            if s["watch_until"] and now >= s["watch_until"]:
                if s["phase"] == "checking":
                    events.append(self._ev("info", key, f"No traffic from {s['watch_who']} yet - will check when it is used"))
                    s["phase"] = "idle"
                s["watch_until"] = None
        return events, act

    def _dead(self, now: float, key: str, s: dict, events: list, act: list) -> None:
        if s["phase"] in ("gave_up", "reconnecting", "verifying"):
            return
        if s["last_action"] and now - s["last_action"] < COOLDOWN:
            if not s["cool_logged"]:
                s["cool_logged"] = True
                wait = round((s["last_action"] + COOLDOWN - now) / 60)
                events.append(self._ev("warn", key, f"Not reconnecting yet: last reconnect was under {COOLDOWN // 60} min ago (next allowed in about {max(1, wait)} min)"))
            return
        s["phase"] = "reconnecting"
        act.append(key)

    # ---- the caller reports what the reconnect did -------------------------------------------------------------
    def reconnected(self, key: str, ok: bool, now: float | None = None) -> None:
        now = now or time.time()
        s = self._st(key)
        s.update(last_action=now, cool_logged=False, bad_since=None, bad_n=0, quiet_since=None, nc_since=None, nc_logged=False)
        if ok:
            s.update(phase="verifying", verify_until=now + VERIFY_WINDOW, verify_pushed=False)
        else:
            s["fails"] += 1
            s["phase"] = "gave_up" if s["fails"] >= MAX_TRIES else "suspect"

    def _ev(self, level: str, key: str, text: str) -> dict:
        return {"t": self._now or time.time(), "level": level, "key": key, "tunnel": self._st(key)["name"], "text": text}
