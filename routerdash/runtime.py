"""How this RouterDash is running.

Desktop (default): runs on this PC for one person, bound to 127.0.0.1; settings in a JSON file, passwords in the OS
credential store, collects only while the page is open.

Server (ROUTERDASH_SERVER=1, the Docker image): runs around the clock; everything in one SQLite database under
ROUTERDASH_DATA, router passwords in RouterDash's own encrypted vault (key under ROUTERDASH_VAULT), collects by
itself from start-up, and listens on all interfaces (put Cloudflare Access or similar in front to publish it).
"""
from __future__ import annotations

import os
from pathlib import Path

SERVER = os.environ.get("ROUTERDASH_SERVER", "").strip().lower() in ("1", "true", "yes", "on")
DATA_DIR = Path(os.environ.get("ROUTERDASH_DATA", "/data"))
VAULT_DIR = Path(os.environ.get("ROUTERDASH_VAULT", "/vault"))
