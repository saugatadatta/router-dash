"""Optional app sign-in (Settings -> Sign-In). Off until the first account is created.

Accounts
- Each account has a username, a role and a password. Passwords are never stored: only a salted scrypt hash
  (N=2^15, r=8, p=1, 64-byte key, 16-byte random salt). At most 4 hashes are worked out at once, so a flood of
  sign-in attempts can't tie up the machine.
- Admin: full access. By default only from the home network or a VPN (private addresses). The owner can allow Admin
  sign-in from the internet; then an authenticator code (TOTP, RFC 6238) is required on top of the password for every
  sign-in from outside, so a stolen password alone is never enough.
- Demo: sees simulated data only (demo.py) - never real data - with 5 minutes per visitor address, then a 24-hour
  wait, and a first-come-first-served queue (DemoQueue below).

Sessions
- A signed-in browser holds an HttpOnly, SameSite=Strict cookie signed with HMAC-SHA256 (key kept with the other
  secrets - Windows Credential Manager on the desktop, the encrypted vault in Docker - never in settings).
- The cookie names the account and its password version; changing the password or deleting the account signs that
  account out everywhere. Admin cookies record whether the authenticator was used; one issued without it is refused
  outside the home network.
- Failed sign-ins: 5 from one address within 15 minutes locks that address for 15 minutes.
- Every refused request and failed sign-in is printed to the console (Docker logs).
There is no recovery: forgetting the only Admin password means being locked out of RouterDash.
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import ipaddress
import re
import secrets
import struct
import threading
import time

COOKIE = "rd_auth"
LIFETIME = 7 * 86400            # an Admin sign-in lasts 7 days
DEMO_LIFETIME = 3600            # a Demo cookie lasts an hour (the queue limits the actual time)
MIN_LEN, MAX_LEN = 10, 128
MAX_FAILS, WINDOW, LOCK = 5, 15 * 60, 15 * 60
ROLES = ("admin", "demo")
NAME_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{1,31}$")
_N, _R, _P, _DK = 2 ** 15, 8, 1, 64
_KEY_NAME = "app-auth-key"
_HASH_SLOTS = threading.BoundedSemaphore(4)
_DUMMY: str | None = None       # a real hash to check against when the username doesn't exist (same timing)


def _b64(b: bytes) -> str:
    return base64.urlsafe_b64encode(b).decode().rstrip("=")


def _unb64(s: str) -> bytes:
    return base64.urlsafe_b64decode(s + "=" * (-len(s) % 4))


def hash_password(pw: str) -> str:
    salt = secrets.token_bytes(16)
    with _HASH_SLOTS:
        dk = hashlib.scrypt(pw.encode("utf-8"), salt=salt, n=_N, r=_R, p=_P, dklen=_DK, maxmem=64 * 1024 * 1024)
    return f"scrypt${_N}${_R}${_P}${_b64(salt)}${_b64(dk)}"


def check_password(pw: str, stored: str) -> bool:
    try:
        kind, n, r, p, salt, dk = stored.split("$")
        if kind != "scrypt":
            return False
        want = _unb64(dk)
        with _HASH_SLOTS:
            got = hashlib.scrypt(pw.encode("utf-8"), salt=_unb64(salt), n=int(n), r=int(r), p=int(p), dklen=len(want),
                                 maxmem=64 * 1024 * 1024)
        return hmac.compare_digest(got, want)
    except Exception:  # noqa: BLE001 - a malformed hash never signs anyone in
        return False


def stamp() -> str:
    return time.strftime("%d/%b/%Y %H:%M:%S")


def say(msg: str) -> None:
    print(f"[auth] [{stamp()}] {msg}", flush=True)


# ---- where a request comes from -----------------------------------------------------------------------------------
_HOME_NETS = [ipaddress.ip_network(n) for n in (
    "127.0.0.0/8", "10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "100.64.0.0/10", "169.254.0.0/16",
    "::1/128", "fc00::/7", "fe80::/10")]


def _ip(s: str):
    s = (s or "").strip().strip('"')
    if s.startswith("[") and "]" in s:
        s = s[1:s.index("]")]
    elif s.count(":") == 1:          # "1.2.3.4:5678"
        s = s.split(":")[0]
    try:
        ip = ipaddress.ip_address(s)
    except ValueError:
        return None
    return (ip.ipv4_mapped or ip) if ip.version == 6 else ip


def is_home(ip) -> bool:
    return ip is not None and any(ip.version == n.version and ip in n for n in _HOME_NETS)


def _forwarded(headers) -> list:
    out = []
    for h in ("CF-Connecting-IP", "X-Real-IP"):
        if headers.get(h):
            out.append(_ip(headers.get(h)))
    out += [_ip(x) for x in (headers.get("X-Forwarded-For") or "").split(",") if x.strip()]
    for part in (headers.get("Forwarded") or "").split(","):
        for kv in part.split(";"):
            if kv.strip().lower().startswith("for="):
                out.append(_ip(kv.strip()[4:]))
    return out


def client_ip(remote_addr: str, headers) -> str:
    """The visitor's address. Forwarding headers are believed only when the connection itself comes from a private
    address (a proxy on the home network such as cloudflared); otherwise anyone could set them."""
    peer = _ip(remote_addr)
    if is_home(peer):
        cf = _ip(headers.get("CF-Connecting-IP") or "")
        if cf:
            return str(cf)
        chain = [x for x in (_ip(x) for x in (headers.get("X-Forwarded-For") or "").split(",")) if x]
        if chain:
            return str(chain[-1])        # the entry the nearest proxy added
        real = _ip(headers.get("X-Real-IP") or "")
        if real:
            return str(real)
    return str(peer) if peer else (remote_addr or "?")


def from_home(remote_addr: str, headers) -> bool:
    """True only if the connection AND every address a proxy reports are private. A visitor can add fake private
    addresses to these headers but can't remove the real one a proxy appends, so a forged header never helps; an
    unreadable address counts as outside."""
    peer = _ip(remote_addr)
    if not is_home(peer):
        return False
    return all(is_home(x) for x in _forwarded(headers))


# ---- authenticator codes (TOTP, RFC 6238: SHA-1, 30 s, 6 digits) ----------------------------------------------------
def totp_new_secret() -> str:
    return base64.b32encode(secrets.token_bytes(20)).decode().rstrip("=")


def totp_at(secret: str, counter: int) -> str:
    key = base64.b32decode(secret + "=" * (-len(secret) % 8), casefold=True)
    h = hmac.new(key, struct.pack(">Q", counter), hashlib.sha1).digest()
    o = h[-1] & 0x0F
    return f"{(struct.unpack('>I', h[o:o + 4])[0] & 0x7FFFFFFF) % 1_000_000:06d}"


def totp_match(secret: str, code: str, now: float | None = None) -> int | None:
    """The time step the code belongs to (one step either side allowed for clock drift), or None."""
    code = re.sub(r"\s", "", code or "")
    if not re.fullmatch(r"\d{6}", code):
        return None
    step = int((now or time.time()) // 30)
    for c in (step - 1, step, step + 1):
        if hmac.compare_digest(totp_at(secret, c), code):
            return c
    return None


def totp_uri(secret: str, account: str) -> str:
    from urllib.parse import quote
    return f"otpauth://totp/RouterDash:{quote(account)}?secret={secret}&issuer=RouterDash&digits=6&period=30"


def qr_svg(text: str) -> str:
    """A QR code as a small SVG (no inline styles: RouterDash's CSP)."""
    import qrcode
    q = qrcode.QRCode(border=2, error_correction=qrcode.constants.ERROR_CORRECT_M)
    q.add_data(text)
    q.make(fit=True)
    m = q.get_matrix()
    n = len(m)
    d = "".join(f"M{x} {y}h1v1h-1z" for y, row in enumerate(m) for x, on in enumerate(row) if on)
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {n} {n}" shape-rendering="crispEdges">'
            f'<rect width="{n}" height="{n}" fill="#fff"/><path d="{d}" fill="#000"/></svg>')


class Auth:
    def __init__(self, store) -> None:
        self.store = store
        self._lock = threading.Lock()
        self._fails: dict[str, list[float]] = {}
        self._locked: dict[str, float] = {}
        self._key: bytes | None = None
        self._totp_used: dict[str, int] = {}          # name -> last time step used (no code works twice)
        self._totp_pending: dict[str, tuple[str, float]] = {}
        self._code_fails: dict[str, list[float]] = {}     # account -> recent wrong codes
        self._code_locked: dict[str, float] = {}         # account -> when its sign-in from outside resumes

    # ---- settings ---------------------------------------------------------
    def cfg(self) -> dict:
        c = dict(self.store.load().get("app_auth") or {})
        if c.get("hash") and not c.get("users"):      # one shared password (before accounts): it becomes "admin"
            c = {"users": [{"name": "admin", "role": "admin", "hash": c["hash"], "ver": c.get("ver") or secrets.token_hex(8),
                            "since": c.get("since") or time.time()}]}
            self.store.set_value("app_auth", c)
        return c

    def _save(self, c: dict) -> None:
        self.store.set_value("app_auth", c)

    def users(self) -> list[dict]:
        return list(self.cfg().get("users") or [])

    def user(self, name: str) -> dict | None:
        name = (name or "").strip().lower()
        return next((u for u in self.users() if u["name"].lower() == name), None)

    def enabled(self) -> bool:
        return any(u.get("role") == "admin" for u in self.users())

    def remote_admin(self) -> bool:
        return bool(self.cfg().get("remote_admin"))

    def set_remote_admin(self, on: bool) -> None:
        c = self.cfg()
        if on and not any(u.get("role") == "admin" and u.get("totp") for u in c.get("users") or []):
            raise ValueError("Set up an authenticator for at least one Admin account first.")
        c["remote_admin"] = bool(on)
        self._save(c)

    def _signing_key(self) -> bytes:
        if self._key is None:
            k = self.store.get_secret(_KEY_NAME)
            if not k:
                k = secrets.token_hex(32)
                self.store.set_secret(_KEY_NAME, k)
            self._key = bytes.fromhex(k)
        return self._key

    # ---- accounts ---------------------------------------------------------
    @staticmethod
    def check_new_password(pw: str, confirm: str) -> None:
        if not MIN_LEN <= len(pw or "") <= MAX_LEN:
            raise ValueError(f"Use {MIN_LEN}-{MAX_LEN} characters for the password.")
        if pw != confirm:
            raise ValueError("The two passwords don't match.")

    def add_user(self, name: str, role: str, pw: str) -> None:
        name = (name or "").strip()
        if not NAME_RE.match(name):
            raise ValueError("Usernames are 2-32 letters, digits, dots, dashes or underscores.")
        if role not in ROLES:
            raise ValueError("Pick Admin or Demo.")
        c = self.cfg()
        users = list(c.get("users") or [])
        if any(u["name"].lower() == name.lower() for u in users):
            raise ValueError("There is already an account with that username.")
        if not users and role != "admin":
            raise ValueError("The first account must be an Admin.")
        if len(users) >= 20:
            raise ValueError("RouterDash keeps at most 20 accounts.")
        users.append({"name": name, "role": role, "hash": hash_password(pw), "ver": secrets.token_hex(8), "since": time.time()})
        c["users"] = users
        self._save(c)

    def set_user_password(self, name: str, pw: str) -> None:
        c = self.cfg()
        for u in c.get("users") or []:
            if u["name"].lower() == name.lower():
                u["hash"], u["ver"] = hash_password(pw), secrets.token_hex(8)      # signs that account out everywhere
                self._save(c)
                return
        raise ValueError("No such account.")

    def delete_user(self, name: str) -> None:
        c = self.cfg()
        users = c.get("users") or []
        u = next((x for x in users if x["name"].lower() == name.lower()), None)
        if not u:
            raise ValueError("No such account.")
        if u["role"] == "admin" and sum(1 for x in users if x["role"] == "admin") == 1:
            raise ValueError("Keep at least one Admin account. To stop using sign-in, turn it off instead.")
        c["users"] = [x for x in users if x is not u]
        if not any(x.get("role") == "admin" and x.get("totp") for x in c["users"]):
            c["remote_admin"] = False
        self._save(c)
        self.store.delete_secret(f"app-totp-{u['name'].lower()}")

    def turn_off(self) -> None:
        for u in self.users():
            self.store.delete_secret(f"app-totp-{u['name'].lower()}")
        self._save({})

    def verify(self, name: str, pw: str) -> dict | None:
        """The account, if the username and password match. Takes the same time whether or not the name exists."""
        global _DUMMY
        u = self.user(name)
        if not u:
            if _DUMMY is None:
                _DUMMY = hash_password(secrets.token_hex(16))
            check_password(pw or "", _DUMMY)
            return None
        return u if check_password(pw or "", u.get("hash") or "") else None

    # ---- authenticator ----------------------------------------------------
    def totp_start(self, name: str) -> dict:
        secret = totp_new_secret()
        self._totp_pending[name.lower()] = (secret, time.time() + 600)
        uri = totp_uri(secret, name)
        return {"secret": " ".join(secret[i:i + 4] for i in range(0, len(secret), 4)), "uri": uri, "qr": qr_svg(uri)}

    def totp_confirm(self, name: str, code: str) -> None:
        secret, until = self._totp_pending.get(name.lower(), ("", 0))
        if not secret or until < time.time():
            raise ValueError("Start the authenticator setup again (it expires after 10 minutes).")
        step = totp_match(secret, code)
        if step is None:
            raise ValueError("That code doesn't match. Check the time on your phone and try the newest code.")
        self.store.set_secret(f"app-totp-{name.lower()}", secret)
        self._totp_pending.pop(name.lower(), None)
        self._totp_used[name.lower()] = step
        c = self.cfg()
        for u in c.get("users") or []:
            if u["name"].lower() == name.lower():
                u["totp"] = True
        self._save(c)

    def totp_off(self, name: str) -> None:
        c = self.cfg()
        for u in c.get("users") or []:
            if u["name"].lower() == name.lower():
                u["totp"] = False
        if not any(x.get("role") == "admin" and x.get("totp") for x in c.get("users") or []):
            c["remote_admin"] = False
        self._save(c)
        self.store.delete_secret(f"app-totp-{name.lower()}")

    def totp_check(self, name: str, code: str) -> bool:
        secret = self.store.get_secret(f"app-totp-{name.lower()}")
        if not secret:
            return False
        step = totp_match(secret, code)
        with self._lock:
            if step is None or step <= self._totp_used.get(name.lower(), -1):
                return False                          # wrong, or already used (no replays)
            self._totp_used[name.lower()] = step
        return True

    # ---- the signed-in cookie --------------------------------------------
    def _sign(self, payload: str) -> str:
        return _b64(hmac.new(self._signing_key(), payload.encode(), hashlib.sha256).digest())

    def issue(self, resp, secure: bool, user: dict, mfa: bool = False) -> None:
        life = LIFETIME if user["role"] == "admin" else DEMO_LIFETIME
        # the last part is random, so every sign-in gets its own cookie (signing out one never signs out another)
        payload = f"{int(time.time()) + life}|{_b64(user['name'].encode())}|{user.get('ver', '')}|{int(mfa)}|{secrets.token_hex(8)}"
        resp.set_cookie(COOKIE, f"{_b64(payload.encode())}.{self._sign(payload)}", max_age=life,
                        httponly=True, samesite="Strict", secure=secure, path="/")

    def revoke(self, cookie: str | None) -> None:
        """Sign-out: the cookie stops working on the server too (kept until it would have expired anyway), so a copy
        of it - or a browser that failed to delete it - can't be used again."""
        if not cookie or "." not in cookie or len(cookie) > 600:
            return
        try:
            body, sig = cookie.rsplit(".", 1)
            payload = _unb64(body).decode()
            if not hmac.compare_digest(sig, self._sign(payload)):
                return
            exp = int(payload.split("|")[0])
        except Exception:  # noqa: BLE001
            return
        with self._lock:
            c = self.cfg()
            now = time.time()
            rv = {k: v for k, v in (c.get("revoked") or {}).items() if v > now}
            rv[sig[:22]] = exp
            if len(rv) > 500:                         # never grow without bound: keep the latest-expiring
                rv = dict(sorted(rv.items(), key=lambda kv: kv[1])[-500:])
            c["revoked"] = rv
            self._save(c)

    @staticmethod
    def clear(resp) -> None:
        resp.delete_cookie(COOKIE, path="/", samesite="Strict")

    def session(self, cookie: str | None) -> dict | None:
        """{"user": account, "mfa": bool} for a valid cookie, else None."""
        if not cookie or "." not in cookie or len(cookie) > 600:
            return None
        try:
            body, sig = cookie.rsplit(".", 1)
            payload = _unb64(body).decode()
            if not hmac.compare_digest(sig, self._sign(payload)):
                return None
            parts = payload.split("|")
            if len(parts) not in (4, 5):
                return None
            exp, name, ver, mfa = parts[:4]
            if int(exp) <= time.time():
                return None
            if sig[:22] in (self.cfg().get("revoked") or {}):
                return None                           # signed out: this cookie never works again
            u = self.user(_unb64(name).decode())
            if not u or not hmac.compare_digest(ver, u.get("ver") or "-"):
                return None
            return {"user": u, "mfa": mfa == "1"}
        except Exception:  # noqa: BLE001
            return None

    # ---- failed sign-ins --------------------------------------------------
    def locked_for(self, who: str) -> int:
        with self._lock:
            until = self._locked.get(who, 0)
            return max(0, int(until - time.time()))

    def failed(self, who: str) -> int:
        """Record a failed sign-in; returns how many tries are left before the lock."""
        now = time.time()
        with self._lock:
            if len(self._fails) > 10000:              # never grow without bound
                self._fails = {k: v for k, v in self._fails.items() if v and now - v[-1] < WINDOW}
            if len(self._locked) > 10000:
                self._locked = {k: v for k, v in self._locked.items() if v > now}
            tries = [t for t in self._fails.get(who, []) if now - t < WINDOW] + [now]
            self._fails[who] = tries
            if len(tries) >= MAX_FAILS:
                self._locked[who] = now + LOCK
                self._fails[who] = []
                return 0
            return MAX_FAILS - len(tries)

    # ---- wrong authenticator codes, per account (an attacker with many addresses can't keep guessing) ----
    def code_locked_for(self, name: str) -> int:
        with self._lock:
            return max(0, int(self._code_locked.get(name.lower(), 0) - time.time()))

    def code_failed(self, name: str) -> bool:
        """Record a wrong code for an Admin whose password was right; True when this one pauses the account's
        sign-in from outside (home sign-in is never affected)."""
        now, key = time.time(), name.lower()
        with self._lock:
            tries = [t for t in self._code_fails.get(key, []) if now - t < WINDOW] + [now]
            self._code_fails[key] = tries
            if len(tries) >= MAX_FAILS:
                self._code_locked[key] = now + LOCK
                self._code_fails[key] = []
                return True
            return False

    def succeeded(self, who: str) -> None:
        with self._lock:
            self._fails.pop(who, None)


class DemoQueue:
    """One demo visitor at a time: 5 minutes each, first come first served, then that address waits 24 hours.
    Kept in memory (a restart clears it). Visitors waiting must keep their page open: anyone silent for 45 s leaves
    the queue, and a demo page silent for 45 s ends its turn."""
    SLOT, COOLDOWN, IDLE, MAX_WAITING = 5 * 60, 24 * 3600, 45, 50

    def __init__(self, on_start=None) -> None:
        self._on_start = on_start                     # called with the address each time a demo turn starts
        self._lock = threading.Lock()
        self.active: dict | None = None               # {"ip", "start", "end", "seen"}
        self.waiting: list[dict] = []                 # [{"ip", "joined", "seen"}]
        self.done: dict[str, float] = {}              # ip -> when its 24-hour wait ends

    def _tick(self, now: float) -> None:
        if self.active and (now >= self.active["end"] or now - self.active["seen"] > self.IDLE):
            self.done[self.active["ip"]] = now + self.COOLDOWN
            say(f"demo session ended: {self.active['ip']}")
            self.active = None
        self.waiting = [w for w in self.waiting if now - w["seen"] <= self.IDLE]
        self.done = {ip: t for ip, t in self.done.items() if t > now}
        if not self.active and self.waiting:
            w = self.waiting.pop(0)
            self.active = {"ip": w["ip"], "start": now, "end": now + self.SLOT, "seen": now}
            say(f"demo session started: {w['ip']} ({len(self.waiting)} waiting)")
            if self._on_start:
                try:
                    self._on_start(w["ip"])
                except Exception:  # noqa: BLE001 - counting must never stop a demo
                    pass

    def _queued(self, pos: int, now: float) -> dict:
        cur = max(0, int(self.active["end"] - now)) if self.active else 0
        return {"state": "queued", "position": pos + 1, "wait": cur + pos * self.SLOT}

    def status(self, ip: str, join: bool = False, now: float | None = None) -> dict:
        now = now or time.time()
        with self._lock:
            self._tick(now)
            if self.active and self.active["ip"] == ip:
                self.active["seen"] = now
                return {"state": "active", "left": int(self.active["end"] - now)}
            if ip in self.done:
                return {"state": "cooldown", "wait": int(self.done[ip] - now)}
            pos = next((i for i, w in enumerate(self.waiting) if w["ip"] == ip), None)
            if pos is None:
                if not join:
                    return {"state": "none"}
                if len(self.waiting) >= self.MAX_WAITING:
                    return {"state": "full"}
                self.waiting.append({"ip": ip, "joined": now, "seen": now})
                say(f"demo queue joined: {ip} (position {len(self.waiting)})")
                self._tick(now)
                if self.active and self.active["ip"] == ip:
                    return {"state": "active", "left": int(self.active["end"] - now)}
                pos = len(self.waiting) - 1
            self.waiting[pos]["seen"] = now
            return self._queued(pos, now)

    def leave(self, ip: str) -> None:
        now = time.time()
        with self._lock:
            if self.active and self.active["ip"] == ip:
                self.done[ip] = now + self.COOLDOWN
                say(f"demo session ended: {ip} (signed out)")
                self.active = None
            self.waiting = [w for w in self.waiting if w["ip"] != ip]
            self._tick(now)

    def overview(self) -> dict:
        now = time.time()
        with self._lock:
            self._tick(now)
            return {"active": bool(self.active), "left": int(self.active["end"] - now) if self.active else 0,
                    "waiting": len(self.waiting)}
