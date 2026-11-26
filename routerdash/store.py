"""Settings storage.

Hosts / usernames / small bits of state live in a JSON file under %APPDATA%\\RouterDash
(or ~/.config/routerdash elsewhere). Router passwords never touch that file: they go to the
OS credential store via `keyring` (Windows Credential Manager on Windows).
"""
from __future__ import annotations

import json
import os
import threading
import time
from pathlib import Path

import keyring

SERVICE = "RouterDash"
ROUTERS = ("jio", "tplink")

DEFAULTS = {
    "tplink": {"host": "http://192.168.0.1", "username": "admin"},
    "jio": {"host": "http://192.168.29.1", "username": "admin"},
    # Endpoint written into the last WireGuard peer configs this app issued. Used to warn
    # when the router's public IPv6 changes and phones need a new config.
    "issued_endpoint": "",
    # DNS name used as the WireGuard endpoint instead of the IPv6 literal (AAAA only, kept current
    # by the self-hosted DDNS). Empty = use the router's IPv6 literal.
    "wg_hostname": "",
}


def _config_dir() -> Path:
    from . import runtime
    if runtime.SERVER:
        return runtime.DATA_DIR
    base = os.environ.get("APPDATA")
    if base:
        return Path(base) / "RouterDash"
    return Path.home() / ".config" / "routerdash"


class Store:
    def __init__(self) -> None:
        self._lock = threading.Lock()
        self.path = _config_dir() / "config.json"
        self.path.parent.mkdir(parents=True, exist_ok=True)

    # ---- plain settings -------------------------------------------------
    def load(self) -> dict:
        data = json.loads(json.dumps(DEFAULTS))
        if self.path.exists():
            try:
                saved = json.loads(self.path.read_text(encoding="utf-8"))
                for k, v in saved.items():
                    if isinstance(v, dict) and isinstance(data.get(k), dict):
                        data[k].update(v)
                    else:
                        data[k] = v
            except (OSError, ValueError):
                pass
        return data

    def save(self, data: dict) -> None:
        with self._lock:
            tmp = self.path.with_suffix(".tmp")
            tmp.write_text(json.dumps(data, indent=2), encoding="utf-8")
            tmp.replace(self.path)

    def update_router(self, router: str, host: str | None = None, username: str | None = None) -> None:
        data = self.load()
        if host:
            data[router]["host"] = normalise_host(host)
        if username:
            data[router]["username"] = username.strip()
        self.save(data)

    def set_value(self, key: str, value) -> None:
        data = self.load()
        data[key] = value
        self.save(data)

    # ---- secrets ----------------------------------------------------------
    def get_password(self, router: str) -> str | None:
        return keyring.get_password(SERVICE, router)

    def set_password(self, router: str, password: str) -> None:
        old = keyring.get_password(SERVICE, router) if router in ROUTERS else None
        keyring.set_password(SERVICE, router, password)
        if router in ROUTERS and password != old:     # for the Security page's "admin password age" (never the password)
            self.set_value("password_set", {**(self.load().get("password_set") or {}), router: time.time()})

    # other secrets (AdGuard Home passwords): same store, their own names ("adguard:<id>")
    def get_secret(self, name: str) -> str | None:
        return keyring.get_password(SERVICE, name)

    def set_secret(self, name: str, secret: str) -> None:
        keyring.set_password(SERVICE, name, secret)

    def delete_secret(self, name: str) -> None:
        try:
            keyring.delete_password(SERVICE, name)
        except keyring.errors.PasswordDeleteError:
            pass

    def has_password(self, router: str) -> bool:
        return bool(self.get_password(router))

    def router(self, router: str) -> dict:
        cfg = self.load()[router]
        return {"host": cfg["host"], "username": cfg["username"], "password": self.get_password(router)}


def normalise_host(host: str) -> str:
    host = host.strip().rstrip("/")
    if not host.startswith(("http://", "https://")):
        host = "http://" + host
    return host
