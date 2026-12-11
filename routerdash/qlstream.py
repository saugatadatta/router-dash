"""A live feed of the AdGuard Home query log for the SecureDNS page.

While at least one page is listening, one background thread asks every AdGuard Home server for its newest queries
once a second. New queries go into a small queue held in memory only (nothing is written to disk); queries already
seen are skipped. Each query is handed on DELAY seconds after it happened, so a burst of lookups made within a split
second reaches the page at its real spacing, one row at a time, instead of all at once. Each listener has its own
filters (server, status, reason, search), checked against every query in the queue.
"""
from __future__ import annotations

import json
import threading
import time
from collections import deque

from . import adguard as adguard_mod

DELAY = 2.0          # at least this many seconds between a query and its row (smooths bursts)
MAX_DELAY = 12.0     # ...and at most this many, however slow the servers answer
LAG_WINDOW = 60.0    # the delay follows how late queries reached RouterDash over this many seconds
EVERY = 1.0          # how often the servers are asked
FETCH = 150          # newest queries asked for per server per round
KEEP = 90.0          # queries older than this leave the queue (every listener has had them by then)
IDLE_STOP = 15.0     # the reader stops this long after the last listener has gone (or the last keep())
KEEP_EVERY = 5.0     # how often the servers are asked while kept warm with nobody watching the log
TICK = 0.05          # how often a listener looks for queries that are due
PING = 15.0          # a comment line this often keeps the connection open through proxies


def item_key(i: dict) -> str:
    return f"{i.get('server')}|{i.get('t')}|{i.get('domain')}|{i.get('client')}|{i.get('type')}"


def matcher(server_name: str | None, status: str, reason: str, search: str):
    """The page's filters as a test on one query, with the same meaning as AdGuard Home's own query-log filters."""
    want = None
    for chosen, table in ((status, adguard_mod.STATUSES), (reason, adguard_mod.REASONS)):
        if chosen in table:
            rs = set(table[chosen][0])
            want = rs if want is None else want & rs
    s = (search or "").strip().lower()

    def ok(i: dict) -> bool:
        if server_name and i.get("server") != server_name:
            return False
        if want is not None and i.get("reason") not in want:
            return False
        if s and not any(s in str(i.get(k) or "").lower() for k in ("domain", "client", "client_name", "client_id")):
            return False
        return True
    return ok


class Feed:
    def __init__(self, servers_fn, each_fn) -> None:
        """servers_fn() -> the AdGuard servers; each_fn(servers, fn) -> [(server, result, error)] (app._ag_each)."""
        self._servers_fn, self._each_fn = servers_fn, each_fn
        self._lock = threading.Lock()
        self._q: deque = deque()                 # (due, item), in the order they arrived
        self._seen: dict = {}                    # key -> time first seen
        self._lags: deque = deque()              # (arrival time, seconds late) of recent queries
        self.delay = DELAY
        self._listeners = 0
        self._last_listener = 0.0
        self._thread: threading.Thread | None = None
        self.errors: list = []
        self.latest: tuple | None = None         # (time, [(server, items, error)]) of the newest round: the page's first fill

    def keep(self) -> None:
        """Keep reading with no listener (RouterDash is open in a browser), so SecureDNS opens with the log ready."""
        with self._lock:
            self._last_listener = max(self._last_listener, time.time() + 20)   # outlasts the gap to the next keep()
        self._start()

    # ---- the reader ------------------------------------------------------------------------------------------------
    def _start(self) -> None:
        if self._thread and self._thread.is_alive():
            return
        self._thread = threading.Thread(target=self._run, name="routerdash-querylog", daemon=True)
        self._thread.start()

    def _run(self) -> None:
        first = True
        while True:
            with self._lock:
                if self._listeners == 0 and time.time() - self._last_listener > IDLE_STOP:
                    self._q.clear()
                    self._seen.clear()
                    self._thread = None
                    return
            t0 = time.time()
            try:
                servers = self._servers_fn()
                results = self._each_fn(servers, lambda c: c.querylog(FETCH)) if servers else []
            except Exception as e:  # noqa: BLE001 - keep reading; the page shows the error
                results, self.errors = [], [{"name": "AdGuard Home", "error": str(e)}]
            else:
                self.errors = [{"name": s["name"], "error": e} for s, _, e in results if e]
                self.latest = (time.time(), results)
            now = time.time()
            fresh = []
            with self._lock:
                for _, items, _ in results:
                    for i in items or []:
                        k = item_key(i)
                        if k in self._seen:
                            continue
                        self._seen[k] = now
                        if not first:            # the first round is what the page already shows: remember it only
                            fresh.append(i)
                fresh.sort(key=lambda i: i["t"])
                # A remote server can take a few seconds to answer, so a query may reach RouterDash after its slot:
                # sent at once, a burst would come out together. The delay therefore follows how late queries
                # arrive (the slowest of the last minute, plus a little), so every query is still in the future
                # when it is queued and goes out at its real spacing.
                for i in fresh if self._listeners else ():     # kept warm at the slow pace: not a sign of slow servers
                    self._lags.append((now, now - i["t"]))
                while self._lags and self._lags[0][0] < now - LAG_WINDOW:
                    self._lags.popleft()
                late = max((lag for _, lag in self._lags), default=0.0)
                self.delay = min(MAX_DELAY, max(DELAY, late + 0.6, self.delay * 0.98))
                for i in fresh:
                    self._q.append((max(i["t"] + self.delay, now), i))
                while self._q and self._q[0][1]["t"] < now - KEEP:
                    self._q.popleft()
                if len(self._seen) > 20000:      # forget keys older than the servers' newest pages can hold
                    cut = now - 600
                    self._seen = {k: v for k, v in self._seen.items() if v >= cut}
            first = False
            time.sleep(max(0.2, (EVERY if self._listeners else KEEP_EVERY) - (time.time() - t0)))

    # ---- a listener ------------------------------------------------------------------------------------------------
    def stream(self, ok):
        """Server-sent events: one `data:` line per query when it is due, newest last."""
        with self._lock:
            self._listeners += 1
            now = time.time()
            # what was already due before this listener came is in the page's first fill; the page also skips repeats
            sent: dict = {item_key(i): now for d, i in self._q if d <= now}
        self._start()
        last_ping = 0.0
        last_err = None
        try:
            yield "retry: 3000\n\n"
            while True:
                now = time.time()
                with self._lock:
                    due = [i for d, i in self._q if d <= now and item_key(i) not in sent]
                for i in sorted(due, key=lambda x: x["t"]):
                    sent[item_key(i)] = now
                    if ok(i):
                        yield f"data: {json.dumps(i, separators=(',', ':'))}\n\n"
                errs = json.dumps(self.errors)
                if errs != last_err:
                    last_err = errs
                    yield f"event: errors\ndata: {errs}\n\n"
                if now - last_ping > PING:
                    last_ping = now
                    yield ": ping\n\n"
                if len(sent) > 5000:
                    cut = now - KEEP - 30
                    sent = {k: v for k, v in sent.items() if v >= cut}
                time.sleep(TICK)
        finally:
            with self._lock:
                self._listeners -= 1
                self._last_listener = time.time()
