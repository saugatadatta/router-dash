"""Optional app sign-in (Settings -> App Sign-In). Off by default.

- The password is never stored: only a salted scrypt hash (N=2^15, r=8, p=1, 64-byte key, 16-byte random salt).
- A signed-in browser holds an HttpOnly, SameSite=Strict cookie signed with HMAC-SHA256. The signing key lives with
  the other secrets (Windows Credential Manager on the desktop, the encrypted vault in Docker), never in settings.
- Changing or turning off the password signs every browser out (each password gets a new random version id).
- Failed sign-ins: 5 from one address within 15 minutes locks that address for 15 minutes.
- Every refused request and failed sign-in is printed to the console (Docker logs).
There is no recovery: forgetting the password means being locked out of RouterDash.
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import secrets
import threading
import time

COOKIE = "rd_auth"
LIFETIME = 7 * 86400            # a sign-in lasts 7 days
MIN_LEN, MAX_LEN = 10, 128
MAX_FAILS, WINDOW, LOCK = 5, 15 * 60, 15 * 60
_N, _R, _P, _DK = 2 ** 15, 8, 1, 64
_KEY_NAME = "app-auth-key"


def _b64(b: bytes) -> str:
    return base64.urlsafe_b64encode(b).decode().rstrip("=")


def _unb64(s: str) -> bytes:
    return base64.urlsafe_b64decode(s + "=" * (-len(s) % 4))


def hash_password(pw: str) -> str:
    salt = secrets.token_bytes(16)
    dk = hashlib.scrypt(pw.encode("utf-8"), salt=salt, n=_N, r=_R, p=_P, dklen=_DK, maxmem=64 * 1024 * 1024)
    return f"scrypt${_N}${_R}${_P}${_b64(salt)}${_b64(dk)}"


def check_password(pw: str, stored: str) -> bool:
    try:
        kind, n, r, p, salt, dk = stored.split("$")
        if kind != "scrypt":
            return False
        want = _unb64(dk)
        got = hashlib.scrypt(pw.encode("utf-8"), salt=_unb64(salt), n=int(n), r=int(r), p=int(p), dklen=len(want),
                             maxmem=64 * 1024 * 1024)
        return hmac.compare_digest(got, want)
    except Exception:  # noqa: BLE001 - a malformed hash never signs anyone in
        return False


def stamp() -> str:
    return time.strftime("%d/%b/%Y %H:%M:%S")


def say(msg: str) -> None:
    print(f"[auth] [{stamp()}] {msg}", flush=True)


class Auth:
    def __init__(self, store) -> None:
        self.store = store
        self._lock = threading.Lock()
        self._fails: dict[str, list[float]] = {}
        self._locked: dict[str, float] = {}
        self._key: bytes | None = None

    # ---- settings ---------------------------------------------------------
    def cfg(self) -> dict:
        return self.store.load().get("app_auth") or {}

    def enabled(self) -> bool:
        return bool(self.cfg().get("hash"))

    def _signing_key(self) -> bytes:
        if self._key is None:
            k = self.store.get_secret(_KEY_NAME)
            if not k:
                k = secrets.token_hex(32)
                self.store.set_secret(_KEY_NAME, k)
            self._key = bytes.fromhex(k)
        return self._key

    def set_password(self, pw: str) -> None:
        self.store.set_value("app_auth", {"hash": hash_password(pw), "ver": secrets.token_hex(8), "since": time.time()})

    def turn_off(self) -> None:
        self.store.set_value("app_auth", {})

    def verify(self, pw: str) -> bool:
        h = self.cfg().get("hash")
        return bool(h) and check_password(pw or "", h)

    # ---- the signed-in cookie --------------------------------------------
    def _sign(self, payload: str) -> str:
        return _b64(hmac.new(self._signing_key(), payload.encode(), hashlib.sha256).digest())

    def issue(self, resp, secure: bool) -> None:
        payload = f"{int(time.time()) + LIFETIME}.{self.cfg().get('ver', '')}"
        resp.set_cookie(COOKIE, f"{_b64(payload.encode())}.{self._sign(payload)}", max_age=LIFETIME,
                        httponly=True, samesite="Strict", secure=secure, path="/")

    @staticmethod
    def clear(resp) -> None:
        resp.delete_cookie(COOKIE, path="/", samesite="Strict")

    def signed_in(self, cookie: str | None) -> bool:
        if not cookie or "." not in cookie:
            return False
        try:
            body, sig = cookie.rsplit(".", 1)
            payload = _unb64(body).decode()
            if not hmac.compare_digest(sig, self._sign(payload)):
                return False
            exp, ver = payload.split(".", 1)
            return int(exp) > time.time() and hmac.compare_digest(ver, self.cfg().get("ver", "") or "-")
        except Exception:  # noqa: BLE001
            return False

    # ---- failed sign-ins --------------------------------------------------
    def locked_for(self, who: str) -> int:
        with self._lock:
            until = self._locked.get(who, 0)
            return max(0, int(until - time.time()))

    def failed(self, who: str) -> int:
        """Record a failed sign-in; returns how many tries are left before the lock."""
        now = time.time()
        with self._lock:
            tries = [t for t in self._fails.get(who, []) if now - t < WINDOW] + [now]
            self._fails[who] = tries
            if len(tries) >= MAX_FAILS:
                self._locked[who] = now + LOCK
                self._fails[who] = []
                return 0
            return MAX_FAILS - len(tries)

    def succeeded(self, who: str) -> None:
        with self._lock:
            self._fails.pop(who, None)
