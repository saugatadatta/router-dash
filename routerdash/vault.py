"""RouterDash's own vault for the router passwords (server mode).

Each secret is encrypted with AES-256-GCM: a fresh 96-bit nonce per write, the secret's name bound in as associated
data (a row copied under another name won't decrypt). Ciphertexts live in the database; the 256-bit master key lives
in a separate file - ROUTERDASH_VAULT/master.key, in its own Docker volume - created on first start (readable by the
app user only). A copy of the database alone therefore reveals no password.
"""
from __future__ import annotations

import os
import time
from pathlib import Path

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives.ciphers.aead import AESGCM


class VaultError(Exception):
    pass


class Vault:
    def __init__(self, folder: Path, db) -> None:
        self.key_file = folder / "master.key"
        self.db = db
        self._key = self._load_key()

    def _load_key(self) -> bytes:
        f = self.key_file
        if f.exists():
            key = f.read_bytes()
            if len(key) != 32:
                raise VaultError(f"{f} is not a 256-bit key - restore the original or remove it (saved passwords are then lost)")
            return key
        f.parent.mkdir(parents=True, exist_ok=True)
        key = AESGCM.generate_key(bit_length=256)
        tmp = f.with_suffix(".tmp")
        fd = os.open(str(tmp), os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
        with os.fdopen(fd, "wb") as fh:
            fh.write(key)
        tmp.replace(f)
        try:
            os.chmod(f, 0o600)
        except OSError:
            pass
        return key

    def get(self, name: str) -> str | None:
        row = self.db.one("SELECT nonce, data FROM vault WHERE name = ?", (name,))
        if not row:
            return None
        try:
            return AESGCM(self._key).decrypt(bytes(row["nonce"]), bytes(row["data"]), name.encode()).decode()
        except InvalidTag:
            raise VaultError("The vault key does not match the saved passwords (was the vault volume replaced?). "
                             "Enter the router passwords again in Settings.") from None

    def set(self, name: str, secret: str) -> None:
        nonce = os.urandom(12)
        data = AESGCM(self._key).encrypt(nonce, secret.encode(), name.encode())
        self.db.run("INSERT INTO vault (name, nonce, data, updated) VALUES (?, ?, ?, ?) "
                    "ON CONFLICT(name) DO UPDATE SET nonce = excluded.nonce, data = excluded.data, updated = excluded.updated",
                    (name, nonce, data, time.time()))

    def delete(self, name: str) -> None:
        self.db.run("DELETE FROM vault WHERE name = ?", (name,))
