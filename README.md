# RouterDash

**One self-hosted dashboard for a two-router home network** — the **Jio Centrum fibre gateway** (ISP router) and the
**TP-Link Archer** behind it. Live status, traffic, Wi-Fi, VPN, parental controls, firewall and security for both
routers on one page, plus watchdogs, speed tests and automation that neither router's own app offers.

![RouterDash Overview: network path from the internet through the Jio Gateway and TP-Link Router to the home network, with internet health, speed, clients, WireGuard, CPU, memory, live throughput and traffic](docs/routerdash.png)

<sub>Screenshot from RouterDash's built-in demo: every device, address and number is simulated.</sub>

**Contents** — [Highlights](#highlights) · [Requirements](#requirements) · [Install](#install) ·
[Configure](#configure) · [Features](#features) · [Security](#security) · [Demo mode](#demo-mode) ·
[Data and privacy](#data-and-privacy) · [Good to know](#good-to-know) · [Tested hardware](#tested-hardware) ·
[Project layout](#project-layout)

---

## Highlights

### Only in RouterDash

Things the routers' own web pages and apps can't do, built on top of them:

| Feature | What it does |
|---|---|
| **VPN Merge watchdog** | Notices a VPN tunnel that says *Connected* but carries no traffic, reconnects it and checks that traffic flows again. Optional keep-alive per tunnel. Every step is in the Watchdog Log. |
| **Follow devices by name** | Phones and tablets use private (random) MAC addresses, which drops them out of VPN Merge. RouterDash adds the new address to the same tunnel automatically, keeps one address per Wi-Fi network, and cleans up addresses the device no longer uses. |
| **WireGuard watchdog** | Restarts the TP-Link WireGuard server on a schedule (only while nobody is connected), refreshes the Jio inbound rule, then runs the remote-access check to confirm phones can connect. |
| **Remote Access check** | Checks every link a phone needs (gateway IPv6, firewall rule, router IPv6, DDNS name, WireGuard server, phone configs), shown as a connection path, with one-click fixes and optional auto-repair. |
| **Guest Wi-Fi as a parental control profile** | Every device on the guest network joins a chosen parental control profile automatically, and leaves it when it moves to another network. |
| **Speed Test** | Scheduled tests (hourly by default) against speedtest.net, Cloudflare, or both in turn. Download, upload, ping, jitter and ping under load, compared with your plan speed, with history, a by-hour heatmap and per-server results. |
| **One-click password change** | Changes either router's admin password from RouterDash and saves the new one, with a built-in password generator. The Security page reminds you when a password is older than 45 days (adjustable). |
| **Security overview** | One list of findings for both routers (open ports, firewall, Wi-Fi security, firmware, admin access, password age), each explained in plain words, with fixes where possible. |
| **24-hour history** | Traffic per device and CPU / memory for both routers, kept in RouterDash's own database, collected around the clock. |
| **Built-in demo** | A read-only public demo with a fully simulated home, safe to put on the internet. |

### Everything in one place

- Both routers on one page: network path, health, clients, Wi-Fi, WAN, IPv6, CPU and memory.
- Live data streamed to the page smoothly (every 2 s), not reloaded in jumps.
- A Network Map that places every device by Wi-Fi signal, with an estimated distance per band.
- AdGuard Home integration (SecureDNS) with a live query log.
- Light and dark themes, works on phones and tablets, fonts bundled (no external requests).

---

## Requirements

| | |
|---|---|
| **Routers** | A Jio Centrum fibre gateway (tested: JCO4032) with a TP-Link Archer router behind it (tested: Archer BE400). Most pages work with just one of them. |
| **Network** | The machine running RouterDash must be on the TP-Link network. The Jio Gateway is reached through the TP-Link Router. |
| **Docker (recommended)** | Any Docker host, `linux/amd64` or `linux/arm64` (a Raspberry Pi 4 works well). Portainer is optional. |
| **Or Windows** | Windows 10 / 11 (64-bit) with Python 3.10 or newer, runs directly on the PC. Router passwords go into Windows Credential Manager. See [Windows](#windows-runs-directly-on-your-pc-while-the-app-is-open). |
| **Router access** | The admin password of each router (and the Jio Gateway's user name, usually `admin`). |
| **Optional** | One or more AdGuard Home servers for the SecureDNS page. A Cloudflare Tunnel (or similar) for access from outside. |

Python packages (installed automatically): `flask`, `waitress`, `tplinkrouterc6u`, `requests`, `qrcode`, `keyring`,
`cryptography`.

---

## Install

### Docker / Portainer (server mode, runs around the clock)

The image `ghcr.io/saugatadatta/router-dash:latest` is public and is rebuilt on every push to `main`.

1. In Portainer: *Stacks > Add stack > Web editor*, paste [`docker/docker-compose.yml`](docker/docker-compose.yml)
   and deploy. Without Portainer: `docker compose -f docker/docker-compose.yml up -d`.
2. Open `http://<docker-host>:8765` and [configure](#configure) it.

The stack uses host networking (`network_mode: host`), so speed tests run at full speed instead of losing 5-10% to a
Docker network. Already running with `ports: - "8765:8765"`? Swap those two lines for `network_mode: host` and update
the stack. On Docker Desktop (Windows, Mac), see [`docker/README.md`](docker/README.md#set-up-portainer).
3. To update later: *Update the stack* with *Re-pull image* (or use Watchtower). Settings and passwords stay in the volumes.

| Variable | Default | |
|---|---|---|
| `TZ` | `Asia/Kolkata` | time zone for the timeline and charts |
| `ROUTERDASH_HOSTS` | (any) | only answer for these host names, comma-separated (e.g. your Cloudflare Tunnel name) |
| `ROUTERDASH_PORT` | `8765` | port RouterDash answers on (on the host, with host networking) |

Back up **both** volumes, `routerdash-data` and `routerdash-vault`: the database can't be decrypted without the vault
key. More in [`docker/README.md`](docker/README.md).

### Windows (runs directly on your PC, while the app is open)

**What you need**

| | |
|---|---|
| **Windows** | Windows 10 or 11, 64-bit. PowerShell is built in. |
| **Python** | 3.10 or newer, from [python.org](https://www.python.org/downloads/windows/) (tick *Add python.exe to PATH* in the installer) or `winget install Python.Python.3.12`. Check with `python --version`. |
| **The code** | [Git](https://git-scm.com/download/win) to clone it, or *Code > Download ZIP* on GitHub and extract it. |
| **Network** | The PC on the TP-Link network (Wi-Fi or Ethernet), and internet access the first time to download the packages. |
| **Disk** | About 200 MB for the app and its Python packages (`.venv`), plus a few MB of history. |

**Install and start**

```powershell
git clone https://github.com/saugatadatta/router-dash.git
cd router-dash
.\run.ps1
```

The first run creates a private Python environment (`.venv` in the folder), installs the packages from
`requirements.txt`, then opens <http://127.0.0.1:8765/> in your browser. Later runs start in a few seconds. Then
[configure](#configure) it in the page.

- **"Running scripts is disabled on this system"**: run it once with
  `powershell -ExecutionPolicy Bypass -File .\run.ps1`, or allow your own scripts with
  `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`. A downloaded ZIP may also need `Get-ChildItem -Recurse | Unblock-File`.
- **Options**: `.\run.ps1 --port 9000` (another port), `--no-browser` (don't open the browser). Without the script:
  `.\.venv\Scripts\python.exe -m routerdash`.
- **Only this PC can open it**: on Windows RouterDash listens on `127.0.0.1` and answers only to that address, so no
  firewall change is needed. To open it from phones or other PCs, use the Docker version.
- **Stop it** with `Ctrl+C` in its window, or close the window. Collection, watchdogs and speed tests run only while
  it is open (and pause while the PC sleeps); for around-the-clock collection use Docker.
- **Start it at sign-in** (optional): press `Win+R`, open `shell:startup`, and add a shortcut with the target
  `powershell -WindowStyle Minimized -ExecutionPolicy Bypass -File "C:\path\to\router-dash\run.ps1" --no-browser`.

**Update**

```powershell
cd router-dash
git pull
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\run.ps1
```

With a ZIP, extract the new version over the old folder instead of `git pull`. Settings and passwords are kept: they
are not stored in the app folder.

**Remove**: delete the app folder and `%APPDATA%\RouterDash`, and the `RouterDash` entries in
*Control Panel > Credential Manager > Windows Credentials*.

| | Docker | Windows |
|---|---|---|
| Runs | around the clock | while the app is open |
| Reached from | the LAN (or the internet through a tunnel) | this PC only |
| Router passwords | the container's vault (AES-256-GCM) | Windows Credential Manager |
| Settings and history | the `routerdash-data` volume (`/data`) | `%APPDATA%\RouterDash` |

---

## Configure

Everything is set up in the page, under **Settings** (grouped in tabs):

1. **Routers** — address and admin password for each router, then **Save & Test**. Defaults: Jio Gateway
   `http://192.168.29.1` (user `admin`), TP-Link Router `http://192.168.0.1`. Passwords are never sent back to the browser.
2. **Sign-In** (recommended before exposing RouterDash) — create the first **Admin** account. See [Security](#security).
3. **Speed Test** — on by default: schedule, provider (speedtest.net, Cloudflare or both), your plan speed, clear results.
4. **AdGuard Home** (optional) — address and login of each server, for the SecureDNS page.
5. **WireGuard Server > Endpoint name** (optional) — an AAAA-only DDNS name for phone configs, so they keep working
   when Jio changes the IPv6 prefix.

Each router allows **one admin login at a time**. To use a router's own page or app, press the round power button at
the top right: RouterDash logs out of both routers and starts again by itself later (5 min by default).

---

## Features

### Monitor

| Page | What you get |
|---|---|
| **Overview** | Network path (internet → Jio Gateway → TP-Link → home) with live status ticks, internet health (drops per day, latency, jitter), internet speed vs your plan, clients by band, WireGuard peers, CPU and memory for both routers, live throughput, traffic today / 7 days / 30 days, at-a-glance health checks with one-click fixes. |
| **Network Map** | A live radar of the home: every device placed by Wi-Fi signal in its band's sector (MLO, 5 GHz, 2.4 GHz), sized by today's data, with moving dots for live download and upload, estimated distance per band, the Jio Gateway's devices, WireGuard peers and VPN tunnels. Click anything for details. Zoom, pan, full screen. |
| **Jio Gateway** | CPU and memory, WAN link and fibre state, IPv4 (with CGNAT flag) and IPv6, Wi-Fi networks, port counters, and a clients list (Wi-Fi + wired, band, addresses, time connected) where you can name, block or reserve devices. |
| **TP-Link Router** | System, WAN, IPv6, Wi-Fi networks (switch any combination on or off and apply them in one go), additional Wi-Fi settings with a plain-words explanation of each, client list with rename / block, priority and speed limits per device, USB storage, VPN client, config backups. |
| **Traffic** | Live throughput and per-device traffic (10 min to 24 h), the router's daily / weekly / monthly statistics, a usage report for every device or every app with CSV export, and a detailed page per device. |
| **SecureDNS** | Your AdGuard Home servers: 24-hour stats, protection on / off with a timer per server, a live streaming query log with filters and full query details, top domains and clients with site icons. |
| **Activity** | New devices to review (Trust / Block) on both routers, a timeline of joins, departures and network changes, desktop notifications. |
| **Security** | Findings for both routers with severity, explanation and fixes; acknowledge what you accept; password age policy. |
| **Speed Test** | Latest result, averages, plan percentage, consistency, history chart, by-hour heatmap, servers used and all results, with Run Test Now. |

### Manage

| Page | What you get |
|---|---|
| **Internet Config** | TP-Link WAN: IPv4, IPv6, WAN MAC, Secure DNS (DoT / DoH with server detection before saving) and **QoS** (bandwidth, high-priority devices and apps). |
| **Gateway Firewall** | Jio IPv4 / IPv6 rules and custom services: add, edit, enable / disable, delete. |
| **Home Network / Gateway Network** | Routing tables and static routes, port forwarding and fixed addresses, for each router. |
| **WireGuard Server** | Server on / off, devices with QR codes and `.conf` files, connected clients (with Disconnect), Remote Access check, watchdog and its log. |
| **VPN Merge** | TP-Link Multi-VPN: tunnels (WireGuard, OpenVPN, PPTP, L2TP/IPsec) with live speed and status, create / edit / delete (paste a WireGuard `.conf`), devices per tunnel, the watchdog, keep-alive and Follow by Name. |
| **Parental Controls** | TP-Link HomeShield profiles: devices, time limits, filters, time online and top sites today, blocked history, and the guest-network profile. |
| **Storage** | The router's USB disk: space, health scans, sharing (Samba / FTP / DLNA / Time Machine), shared folders and logins. |

### System

| Page | What you get |
|---|---|
| **Diagnostics** | Ping, traceroute and DNS lookup run on either router, with live output. |
| **Logs** | Every change RouterDash makes and every failure, plus the TP-Link system log. |
| **Settings** | Routers, one-click password change with generator, sign-in accounts and authenticator, speed test, AdGuard Home, Network Map distance model, capture pace. |

---

## Security

RouterDash controls your routers, so it is locked down by default:

- **Accounts with roles** (*Settings > Sign-In*, off until the first account is made). Passwords are stored only as
  scrypt hashes; sign-in cookies are signed, `HttpOnly` and `SameSite=Strict` (`Secure` over HTTPS).
- **Admin from the home network only.** Admin accounts can sign in only from the LAN or VPN. Internet sign-in for
  Admin is opt-in and then also needs a **6-digit authenticator code (TOTP)**, any authenticator app.
- **Brute-force protection.** 5 failed sign-ins lock that address for 15 minutes; 5 wrong codes pause an account's
  internet sign-in. Right and wrong passwords get the same answer from outside. Every refused attempt is logged.
- **Nothing is exposed signed out** — only the sign-in page and its own files are served. The container health check
  is answered only to the container itself.
- **Request guards.** Every change needs a per-session token, and requests for unknown host names are refused (CSRF and
  DNS rebinding). Strict Content-Security-Policy, no external scripts or fonts.
- **Passwords never leave the server.** Router passwords live in Windows Credential Manager or an AES-256-GCM vault and
  are never sent to the browser.
- **Behind a reverse proxy** (e.g. Cloudflare Tunnel): set `ROUTERDASH_HOSTS` to the public name. Forwarding headers
  are trusted only from a proxy on the home network.

There is no password recovery: keep the Admin password and authenticator safe.

---

## Demo mode

Create a **Demo** account under *Settings > Sign-In* to share RouterDash publicly without exposing anything:

- Demo visitors see a complete dashboard with **simulated data only**: a made-up home with about 25 devices,
  WireGuard peers, several VPN tunnels, AdGuard Home, parental controls and speed tests. Addresses come from the
  documentation ranges and names end in `.example`.
- Demo requests are answered before any real handler runs: no access to your routers, data or settings, and no changes.
- One visitor at a time gets 5 minutes, then waits 24 hours; others wait in a queue that shows their place. A badge
  counts how many demos have been given.

---

## Data and privacy

- **No cloud.** RouterDash talks only to your routers, your AdGuard Home servers, the speed test servers and, for
  Parental Controls site icons, the sites themselves (cached 30 days). Speed tests send a plain user agent and store no IP addresses.
- **Docker:** everything in `/data/routerdash.db` (SQLite) and `/data/backups`; router passwords in the vault,
  encrypted with the key in `/vault/master.key` (its own volume).
- **Windows:** settings and history in `%APPDATA%\RouterDash`, passwords in Windows Credential Manager (service `RouterDash`).
- **Kept for:** live data 1 hour, traffic and CPU / memory history 24 hours, activity log the newest 5000 entries,
  timeline the newest 1000 events. WireGuard private keys stay on the router.

---

## Good to know

- **Collection runs around the clock** (Docker) or while the app is open (Windows), page open or not: TP-Link speeds
  every 2 s, the full TP-Link sample every 5 s, both routers' summaries every 5 minutes.
- **One admin session per router.** While RouterDash collects, a router's own page or app logs it out (and vice
  versa). Use the power button to pause RouterDash first.
- **Wi-Fi changes restart the radios.** Switching Wi-Fi networks drops connected devices for a moment; RouterDash
  warns before it does, and applies several switches in one restart.
- **WireGuard endpoint:** use an AAAA-only DDNS name. Jio's IPv4 is CGNAT, and the WireGuard app prefers IPv4 when a
  name has both records. See [tplink-ddns-bridge](https://github.com/saugatadatta/tplink-ddns-bridge) for keeping the
  router's own No-IP client current from your server.
- **Traffic units** follow the routers' own pages (base-1024). The Jio Gateway's byte counters miss most traffic
  (hardware fast path), so only its packet counts and uptime are used.
- **Wi-Fi 7 MLO devices** are merged in from the TP-Link app's own list, as the router's classic client list leaves them out.
- **TP-Link Secure DNS** is saved exactly like the router's own page (detect, save, read back): sent another way, the
  router can save an empty server list and block DNS for the whole home.

---

## Tested hardware

- **TP-Link Archer BE400**, firmware 1.4.3
- **Jio JCO4032**, firmware SRCMTF1_JCO4032_R2.59.1

Changes that write to a router send exactly what the router's own web page sends, and were tested against these
models with throwaway objects that were removed afterwards. Other TP-Link Archer models using the same web API
are likely to work for most pages.

---

## Project layout

```
run.ps1                 Windows start script (creates .venv on first run)
requirements.txt
routerdash/
  __main__.py           entry point (python -m routerdash)
  app.py                Flask routes, background collection, watchdogs, request guards
  tplink.py / jio.py    router clients
  adguard.py, qlstream.py   AdGuard Home client and live query log
  auth.py               sign-in, roles, authenticator codes, demo queue
  demo.py               simulated data for Demo accounts
  security.py           security findings for both routers
  speedtests.py         speed tests (speedtest.net, Cloudflare)
  vpnwatch.py, vpnfollow.py   VPN Merge watchdog and Follow by Name
  trafhist.py, metrics.py     24-hour traffic and CPU / memory history
  events.py, activity.py      device timeline and activity log
  db.py, store.py, serverstore.py, vault.py   storage and the password vault
  templates/, static/   the page (app.js, style.css, bundled fonts)
docker/                 Dockerfile, docker-compose.yml, set-up notes
docs/routerdash.png     the screenshot above (demo data)
.github/workflows/      builds ghcr.io/saugatadatta/router-dash
```

RouterDash is an independent project, not affiliated with Jio or TP-Link.
