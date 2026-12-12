# RouterDash

One local web page for the home network: the **Jio Centrum gateway** (ISP router, `192.168.29.1`)
and the **TP-Link Archer** behind it (`192.168.0.1`) - status, live throughput, traffic history,
WireGuard devices with QR codes, Jio firewall rules, TP-Link routing and logs.

![Overview: both routers at a glance - network path, internet, clients, WireGuard, CPU, memory and live throughput](docs/screenshots-blurred/overview.png)

| Network Map | Traffic |
|---|---|
| ![Network Map: every device placed by Wi-Fi signal around the TP-Link Router, with live download and upload, Wi-Fi networks, signal, busiest devices and VPN Merge speed](docs/screenshots-blurred/network-map.png) | ![Traffic: live throughput and live traffic by client](docs/screenshots-blurred/traffic.png) |

Personal details (addresses, some device names) are blurred in these screenshots.

## Set up

RouterDash runs in one of two ways. Both talk to the routers directly, so the PC or Docker host must be on the
TP-Link network (the Jio Gateway is reached through the TP-Link Router).

| | Local (Windows PC) | Docker / Portainer (server mode) |
|---|---|---|
| Runs | while the app is open | around the clock |
| Page | <http://127.0.0.1:8765/> on that PC only | `http://<docker-host>:8765` from the LAN (or through Cloudflare Access) |
| Router passwords | Windows Credential Manager | the container's own vault (AES-256-GCM) |
| Settings and history | `%APPDATA%\RouterDash` | the `routerdash-data` volume (`/data`) |

### Local (Windows PC)

1. **Install** Python 3.10 or newer, and clone this repository.
2. **Start it** from the repository folder:

   ```powershell
   .\run.ps1
   ```

   The first run creates `.venv`, installs the packages in `requirements.txt`, then opens <http://127.0.0.1:8765/>.
   Options: `.\run.ps1 --port 9000` for another port, `--no-browser` to skip opening the browser. To start it
   without the script: `.\.venv\Scripts\python.exe -m routerdash`.
3. **Configure** in the page under **Settings** (see [Configure](#configure) below).

### Docker / Portainer (server mode)

The image is built by GitHub Actions on every push to `main` that touches the app and published as
`ghcr.io/saugatadatta/router-dash:latest` (`linux/amd64` and `linux/arm64`).

1. **Registry (once).** The image is private: create a GitHub token (classic) with only `read:packages`, then in
   Portainer *Registries > Add registry > Custom registry* - URL `ghcr.io`, your GitHub user name, the token as password.
2. **Stack.** *Stacks > Add stack > Web editor*, paste [`docker/docker-compose.yml`](docker/docker-compose.yml), deploy.
3. **Configure** at `http://<docker-host>:8765` under **Settings** (see [Configure](#configure) below).
4. **Update** later with *Update the stack* and *Re-pull image*; data and passwords stay in the two volumes.

Container settings (environment variables in the compose file):

| Variable | Default | |
|---|---|---|
| `TZ` | `Asia/Kolkata` | time zone for the timeline and charts |
| `ROUTERDASH_HOSTS` | (any) | only answer for these Host names, comma-separated (e.g. the Cloudflare Access name) |
| `ROUTERDASH_PORT` | `8765` | port inside the container |

Back up **both** volumes, `routerdash-data` and `routerdash-vault`: the database can't be decrypted without the vault
key. More in [`docker/README.md`](docker/README.md).

### Configure

The same in both versions, all in the page:

1. **Settings, one card per router.** Address and admin password (the Jio Gateway also asks for a user name), then
   **Save & test**. Defaults: Jio Gateway `http://192.168.29.1` with user `admin`, TP-Link Router `http://192.168.0.1`.
   Leave the password blank later to keep the saved one; passwords are never sent back to the browser.
2. **Settings > AdGuard Home servers** (optional). Address, user name and password of each AdGuard Home server. Needed
   for the **SecureDNS** page.
3. **WireGuard Server > Endpoint name (DDNS)** (optional). An AAAA-only name for new phone configs, so they keep
   working when Jio changes the IPv6 prefix (see *Good to know*).
4. **Traffic > capture pace** (optional). 2 s (default) or 5 s for the live speeds.
5. **Settings > Sign-In** (optional, recommended before opening RouterDash to the internet). Create the first
   **Admin** account (username + password); from then on every browser signs in. Add more accounts there:
   - **Admin** - full access, but only from the home network or VPN. To allow Admin sign-in from the internet,
     first set up an authenticator app (*Set Up My Authenticator*, any TOTP app), then switch on
     *Admin Sign-In From the Internet*: every Admin sign-in from outside then also needs the 6-digit code.
   - **Demo** - a public demo with **simulated data only** (a made-up home with ~25 devices, WireGuard peers,
     VPN Merge tunnels, AdGuard, parental controls and speed tests). Demo visitors never reach your routers or data
     and can't change anything. One visitor at a time gets 5 minutes, then that address waits 24 hours; others
     wait in a first-come, first-served queue that shows their place and the time left.

   There's no password recovery, so keep the Admin password somewhere safe.

Each router allows one admin login at a time. While RouterDash is collecting, a router's own web page or app logs it
out; use the power button at the top right to stop RouterDash first (it starts again by itself after 5 minutes).

**Both versions:** RouterDash captures from the moment it starts, whether or not a page is open - the TP-Link speeds
every 2 s (or 5 s, the capture pace switch on the Traffic page), the full TP-Link sample (CPU, memory, tracking,
WireGuard) every 5 s, and both routers' summary every 5 min. The dashboard therefore opens at once from what is already
collected (refreshed in the background when over a minute old; *Refresh* still forces a new read). The power button at
the top right **stops** all collection (RouterDash logs out of both routers, so their own pages and apps are free) and
starts it again; a red bar shows since when it is stopped.

## What's on it

| Section | Shows / does |
|---|---|
| **Overview** | Network path (internet → Jio → TP-Link → home), tiles (internet, router IPv6, **CPU and Memory for both routers** side by side - current values, TP-Link every 5 s, Jio Gateway every 15 s -, **live throughput**, traffic today, WireGuard, NAS, clients, secure DNS), *At a glance* health checks (one-click **Fix** if the Jio WireGuard rule is missing), today's traffic chart and top devices. **CPU and memory**: the one place for their history - one chart per router over the last **1 h / 6 h / 24 h** (default 24 h, remembered per browser), kept in RouterDash's database (TP-Link a point a minute; Jio a point a minute while the Overview or Jio page is open, every 5 min otherwise), hover for the values. |
| **Jio Gateway** (main gateway) | Top row: **CPU and Memory** (the gateway's own dashboard reading - it takes ~9 s, so RouterDash reads it in the background every 15 s while the Jio page or Overview is open and redraws only those tiles, only when a new reading arrives), WAN link, clients (Wi-Fi + wired). Then Internet (WAN IPv4 with CGNAT flag, WAN IPv6, LAN IPv6), Gateway (firmware/serial, system & time, LAN & DHCP), Wi-Fi networks and port counters; a **Clients** card with its own Refresh, titled with its Wi-Fi / wired split (DHCP leases + Wi-Fi associations matched by MAC: SSID and band, IPv4 / IPv6, time connected, private-MAC hint, recent joins highlighted; the gateway has no device names, so you can name devices - kept by RouterDash, by MAC); plus *Gateway details* (9 more gateway pages, ~15 s) read in the background right after each start-up / Refresh read, in the same session, so they are usually ready before you open the tab (cached 5 min; an incomplete read - e.g. another admin session took over - is retried once and never replaces good data): system uptime & hardware, router time / time zone / NTP, LAN & DHCP range/lease, security (DMZ v4/v6, UPnP, WAN ping, DoS protections). |
| **TP-Link** | System (live CPU / memory), WAN, IPv6, **secure DNS (DoT/DoH, strict mode, servers)**, **Wi-Fi networks with on/off switches** (MLO, 2.4 / 5 GHz, guest, IoT: name, band, security, channel; switching off a main network asks first and warns when this PC uses it; each switch writes only `enable` and is read back - verified live 22 Nov 2026), USB storage + sharing services, shared folders, VPN client, live throughput (download and upload lines), client list. |
| **Network Map** | A live radar of the whole home: the TP-Link Router in the middle, every device placed by Wi-Fi signal (closer = stronger, bigger = more data today) in its network's sector (MLO, 5 GHz, 2.4 GHz), with moving dots for live download and upload. Around it: the Internet and the Jio Gateway with its own devices, the WireGuard server's remote peers, and the **VPN Merge** tunnel (connected or not, and how many devices use it). Click anything for a popup (speeds, last 10 minutes, signal, top apps today, router CPU / memory). Beside the map: internet speed for the last 10 minutes, Wi-Fi networks, signal spread and the weakest devices, the busiest devices now, and what else is connected. Zoom, drag, fit and full screen; the radar fills the screen and keeps its size as data arrives. |
| **Usage report** (Traffic: *All devices* / *All apps*) | Every device or every app for today, the last 7 or 30 days: the total, a share bar, a one-line summary and a ranked list (top apps per device, download / upload), filter, sort, *Online now* and **Export CSV**. Click a device for its apps or an app for its devices, and **Back** to the list. A loading bar shows how far the router read has got (the first read of every device takes ~40 s; kept 5 minutes). |
| **Parental Controls** (TP-Link HomeShield) | Profiles, their devices and rules, and a **Details** popup per profile: time online today, **top visited websites** (grouped by site, with time and visits) and **blocked history** (why, how many tries), each with the site's icon. The router keeps today only; week and month reports are TP-Link cloud features of the Tether app. Site icons are fetched by RouterDash straight from each site (no icon service sees the sites) and cached for 30 days. |
| **Traffic** | **Live throughput and live traffic by client** over the last **10 / 15 / 30 (default) / 60 min** (switch in the Live Throughput card, remembered per browser; a fixed time axis that fills in from the right; each device's trend line is that window averaged into 60 points), captured every **2 s** (default) or **5 s** (switch next to it - a RouterDash setting). At 2 s only the two speed reads (WAN and per-device, ~0.4 s on the router) run every 2 s; the full sample (CPU, memory, tracking, WireGuard) stays at 5 s. The router itself refreshes its speed figures about once a second; the last hour is kept. Then: TP-Link traffic statistics for today (hourly), the last 7 days or the last 30 days: total, average, peak, chart with tooltips + table view, top devices; plus the Jio WAN counters. A **Devices / Apps** switch (shown only when the router keeps app statistics) gives the same history by app - top app, 2nd app, other apps, and traffic the router could not name kept apart as *Not recognised* - with the router's top apps (download / upload). |
| **WireGuard** | Server state, devices, **connected clients right now** (with Disconnect), access mode, create a device → QR code + `.conf`, re-show the QR, delete. |
| **Internet Config** (TP-Link) | The router's WAN settings in four cards, each with Edit: **IPv4** (Dynamic IP: automatic / manual DNS, MTU, host name), **IPv6** (Dynamic IP: address mode - non-temporary address keeps home devices IPv4-only, prefix delegation gives them public IPv6 - assignment, automatic / manual IPv6 DNS), **Secure DNS** (DoT / DoH / off, strict or default, up to 3 servers, with the router's own preset servers as suggestions; like the router's page, **Detect** tests each server and **Save** only turns on once every server answers - any edit locks it again; DoH entries become `https://host/dns-query` automatically and switch back to plain hosts for DoT; the save re-tests server-side and reads the list back) and **WAN MAC address** (default / this computer / custom). Saves send exactly what the router's own Internet and IPv6 pages send; the IPv4 save was tested live (unchanged values, back online in ~2 s). Changing the connection type or turning IPv6 off is left to the router's own pages, as remote access depends on them. |
| **Firewall** (Jio) | IPv4 rules (shown first), IPv6 rules and custom services in full-width tables. **New / Edit** open in a popup; enable/disable switch and delete per rule; add/delete custom services. |
| **Remote Access check** (WireGuard Server page) | Checks every link a phone needs: Jio Gateway IPv6, TP-Link Router public IPv6, the Jio inbound rule for the WireGuard port, WireGuard server on *and* its interface up, devices present, and for each device whether its QR was issued by RouterDash with the current router address and server key (configs exported by the TP-Link app point at `all.ddnskey.com` and cannot work). Shown as a **connection path** in the order a phone's traffic travels - Internet → Gateway rule → Router IPv6 (and the DDNS name, when set) → WireGuard → Phone configs → Connected - each step an icon in a green / amber / red ring with a short caption (hover for the full detail), dashed links where something is wrong. Only real problems are listed below it, each with its one-click fix; when all is well a single line says so. Runs on every visit and every 5 min in the background (sidebar badge). Optional **Auto-repair** restarts a stuck server and restores the Jio rule by itself; it never turns on a server you switched off. |
| **VPN Merge** (TP-Link) | The router's *VPN Merge (Multi-VPN Clients)*: master on/off; VPN client profiles (WireGuard, OpenVPN via `.ovpn` upload, PPTP, L2TP/IPsec) with live connection status, connect/disconnect, kill switch, create / edit / delete (paste a WireGuard `.conf` to fill the form; stored secrets are never sent to the browser, blank = keep); devices: "selected devices" or "all devices → one profile", add devices, change a device's profile, on/off per device, remove. |
| **Storage** (TP-Link) | The router's USB disk: free / used space per partition, health (last scan, automatic scan off / weekly / monthly, scan now, every past scan's full log, clear history), scan / format / eject icons beside each disk (format asks you to type the partition's name, checked again by RouterDash before the router is asked); sharing methods (Samba, FTP, FTP via Internet with its port) on/off with copyable addresses, network name, secure sharing, shared folders (tick partitions or their folders) and share logins (rename, new password, and an eye button that shows a login's current password like the router's own page - fetched only on that press, hidden again after 30 s, each view logged); media sharing (DLNA) and Time Machine (partition and size limit); the router's USB log lines and every storage change made in RouterDash. |
| **Client actions** (TP-Link tab, and rename also from *Traffic → Live Traffic by Client*) | Rename a client (letters, digits, - _; the new name shows at once in every list, no refresh), block / unblock it (Access Control deny list; refuses to block the PC running RouterDash; respects an allow-list setup). |
| **SecureDNS** (AdGuard Home) | Your AdGuard Home servers, read live through their API - nothing is stored in RouterDash. One pill per server (version, protection state) with a **protection switch**: off for 1 / **5 (default)** / 10 / 30 min, 1 / 8 / 24 h or until turned on again, with a countdown (AdGuard Home turns it back on by itself); a server that can't be reached shows why on hover and has its own **retry** button. Four tiles for the last 24 h (DNS queries, blocked by filters, blocked threats, average processing) with hour-by-hour graphs (hover for each hour). A **query log** refreshed every **1 s** (default) / 2 / 3 / 5 s with Pause, a Both / per-server switch, search (domain or client) and AdGuard's **Status** (processed, allowed, blocked, rewritten) and **Reason** (blocked by filter, blocked services, blocked threats, parental control, DNS rewrites, safe search) filters, which combine; click a query for its details - time to the millisecond, type, protocol, reason, rule and filter list, answer, response code, elapsed time, cache, DNSSEC, upstream, client name / organisation / location, and the **known tracker** (AdGuard's public tracker list, downloaded once a day and kept in memory only). **Top blocked domains** and **Top clients** as ranked lists with each one's share. Servers are added under **Settings > AdGuard Home servers** (saved only after a successful test; password kept like the router passwords). The one change RouterDash makes on AdGuard Home is turning protection off and on, when you use the switch (`POST /control/protection`). |
| **Activity** | New devices to review (**Trust** / **Block**, both routers), the **Timeline** of joins, departures and network changes (All / Devices / Network; 20 a page with page numbers, the newest 1000 events), and every device seen. Desktop notifications for new devices. |
| **Jio Gateway clients** | Device names come from the gateway's own client list (Security > Client Access Control); **Rename** changes the name there. **Block / Allow** uses Client Access Control (refused for the TP-Link Router, which would cut the whole home network); blocked devices that are not connected keep an Allow button. **Fixed address** keeps a device's current address. Activity's **Block** works for Jio devices too. |
| **Fixed addresses (Jio)** | *Gateway Network > Fixed addresses*: the gateway's LAN IPv4 Reserved IPs - add, edit, delete, or keep a connected device's address; the TP-Link Router's own entry can be edited but not removed. |
| **WireGuard watchdog** (WireGuard Server page) | The TP-Link Router's WireGuard server can stop completing handshakes until it is switched off and on (other TP-Link models report the same). The watchdog restarts it every 3 / 6 / 12 / 24 h - only while nobody is connected (it waits, checking every 5 min) and never turning on a server you switched off. Each restart also switches the Jio Gateway's inbound IPv6 WireGuard rule off and on (optional, on by default - the gateway can stop letting WireGuard in until that is done), then runs the remote-access check to confirm every link is OK. The **watchdog log** keeps each restart step by step (server off / on and back in N s, Jio rule refreshed, remote access confirmed). **Restart now** does it at once (asks first, and again if a device is connected). Runs while RouterDash runs, page open or not; off by default. |
| **Diagnostics** | One card per router, run on the router itself (only reads): TP-Link Router **Ping** (count, packet size) and **Traceroute** (max hops) with live output and Stop, as on its own Diagnostics page; Jio Gateway **Ping**, **Traceroute** (IPv4 and IPv6), **DNS lookup** and its **IPv4 / IPv6 route tables**. Targets are an IP address or a host name only, with quick picks (the other router, 1.1.1.1, google.com). |
| **Security: acknowledge** | Each finding that needs a look has an acknowledge button: it stops counting (card, tiles, menu badge) and moves to an *Acknowledged* fold with Undo. Kept in RouterDash's settings, keyed by router + title, so a finding that changes (a new password score, a new open port) shows again; an acknowledgement is dropped once its finding is gone. |
| **Home Network** (TP-Link) / **Gateway Network** (Jio) | One menu item per router: **Routing** - live IPv4 (and Jio IPv6) tables, static routes add / delete; **Port forwarding** - TP-Link Virtual Servers (add, on / off, delete) and Jio Gateway port forwards (add with its custom service, delete). |
| **Logs** | RouterDash's own activity log (every change it makes, every failure) and the TP-Link system log, with filter and level selector. |
| **Settings** | Router addresses, username and password (saved), *Test login*, **when each password was last changed** (recorded whenever it is saved or changed in RouterDash - never the password), **Change router password** (changes it on the router, then saves the new one), with a **password generator**: 12-32 characters (slider), always upper + lower case, digits and a symbol the Jio Gateway accepts, no look-alike characters; made in the browser, shown colour-coded, and only used when you press *Copy & fill* (copies it and fills both boxes). |

### Live status

While the page is open, a background thread samples the TP-Link every **5 s** (throughput, CPU, memory, clients,
connected WireGuard devices) and keeps the last 10 minutes. The page updates the tiles in place - no refresh needed.
Sampling stops 30 s after the last browser tab closes. The Jio Gateway is too slow for live polling, so its data
refreshes with **Refresh** (cached for 60 s).

**Sessions are kept alive while the app is open.** Logging in costs ~4 s (TP-Link) and ~10 s (Jio); requests after
that take ~0.5 s and ~1-3 s. So RouterDash keeps one login per router: the TP-Link stays warm through the 5 s
sampling, and the Jio Gateway gets one small page request a minute. Once you close the app, keep-alive stops and
both routers are logged out within ~2 minutes, freeing their single admin slot. If the Jio Gateway already has an
admin session (e.g. its own web page), RouterDash takes it over the same way the page's *Forced Login → Continue* does.

Measured: Jio part of a full read ~28 s cold → ~15 s warm; a Jio firewall read ~4 s warm; TP-Link changes ~1-3 s.

## Where things are stored

- Router addresses/usernames: `%APPDATA%\RouterDash\config.json`
- Activity log: `%APPDATA%\RouterDash\activity.jsonl` (newest 5000 entries; no passwords or keys)
- Router passwords: **Windows Credential Manager**, service `RouterDash` (entries `tplink`, `jio`). Never written to disk by the app, never sent to the browser.
- WireGuard private keys live on the router; the app only fetches a device's config when you click *QR / config*.
- CPU / memory history (24 h):
  `%APPDATA%\RouterDash\routerdash.db` (SQLite).
- Website icons for Parental Controls: `%APPDATA%\RouterDash\favicons` (30 days; `/data/favicons` in Docker).
- **Docker (server mode):** everything in `/data/routerdash.db` (SQLite) and `/data/backups`; router passwords in the
  vault table, encrypted with AES-256-GCM under the master key in `/vault/master.key` (its own volume).

## Security model

- Listens on `127.0.0.1` only.
- Every change needs a per-run token embedded in the page, sent as a header with a JSON body; requests with any other `Host` header are refused. This stops other websites in the same browser from driving the routers (CSRF / DNS rebinding).
- Strict Content-Security-Policy, no external scripts or fonts.
- **App sign-in** (Settings > Sign-In, off until the first account is made): passwords stored only as scrypt hashes;
  signed, HttpOnly, SameSite=Strict cookies (Secure over HTTPS); 5 failed tries lock that address for 15 minutes;
  every refused or failed sign-in is printed in the console. Signed out, only the sign-in page and its own files are
  served - never the app or any data. The sign-in page and demo pages carry their own limited page tokens.
- **Admin location:** "home" means the connection and every address a proxy reports are private (LAN, VPN, CGNAT).
  Forwarding headers (`CF-Connecting-IP`, `X-Forwarded-For`, `X-Real-IP`) are believed only from a proxy on the
  home network, such as `cloudflared`. From outside, right and wrong passwords get the same "enter your code"
  answer, each code works once, and 5 wrong codes for an account pause its internet sign-in for 15 minutes.
- **Demo accounts** are answered before any real handler runs: only simulated data from `demo.py` (public
  addresses from the documentation ranges, names under `.example`), no changes, at most 2 live streams.
- **Behind Cloudflare Tunnel** (recommended for internet access): set `ROUTERDASH_HOSTS` to the public name, and
  use the local address for Admin at home. Check *Settings > Sign-In* from mobile data: it should show your
  phone's public address as outside the home network.

## Good to know

- **If the start screen stays up,** it now says why: a script error while starting, or *RouterDash may have stopped while the page was loading* (after 10 s), with a Reload button.
- **One admin session per router.** Both routers allow a single admin login. While RouterDash is open it holds both sessions, so a router's own web page will log you out (and vice versa). Close RouterDash and wait ~2 minutes to use a router's own page undisturbed.
- **Jio Gateway speed:** the gateway answers several requests at once, so RouterDash reads its pages 4 at a time (19 pages: 33 s one by one, 13 s in parallel; 8 at a time was slower). Pages read just before a change are always fetched fresh (their form token must be the newest). The login itself (~10-14 s) is the gateway's; RouterDash keeps it open between reads.
- **Self-hosted IPv6 DDNS (Home DDNS):** the router's own No-IP client keeps an AAAA-only name (e.g. `home.example.com`) current through a small service on your server - see the separate [tplink-ddns-bridge](https://github.com/saugatadatta/tplink-ddns-bridge) project.
- **Endpoint: DDNS name or IPv6 literal.** Set *Endpoint name (DDNS)* in the WireGuard Server card and new QR codes use `name:51820`; the name must be AAAA-only (the WireGuard Android app prefers IPv4 when a name has both records, and the IPv4 here is CGNAT). Phones on the name keep working when Jio changes the prefix. The Remote Access check and the Overview ask the TP-Link Router's DNS whether the name still points at the router (and has no A record), and flag phones still on the literal. With no name set, configs use `[router IPv6]:51820` and need re-issuing after a prefix change.
- **Units.** Traffic values come from the routers in KiB and are shown base-1024 (like the routers' own pages). Live throughput uses the same maths as the TP-Link UI (bytes/s × 8 ÷ 1024²). The Jio Gateway's byte counters are not shown as usage: they are 32-bit (wrap at 4 GB) and, measured against the live WAN speed, count only ~10% of the traffic (the rest takes a hardware fast path), so only its packet drop/error counts and uptime are used. TP-Link Router traffic totals count everything through the router, including LAN traffic to the router itself (e.g. the USB NAS).
- **Clients include Wi-Fi 7 MLO devices.** The TP-Link's `client_status` list leaves out devices on MLO (multi-link); RouterDash merges in the TP-Link app's own list (`loadSpeed`), so the Clients card and Live Traffic agree.
- **Usage History is the TP-Link Router's own data, unchanged** - the same totals, averages and hourly / daily figures as its Traffic Statistics page, stacked the same way (top device, 2nd device, other devices). Known router quirks show through as-is (seen on the BE400, fw 1.4.3): hourly slots aren't cleared at midnight, the hourly counter can get stuck adding up (one slot then mirrors the current hour), and the daily log skips days.
- **Secure DNS on the TP-Link is fragile to save.** Its server list must be sent the way the router's own page sends arrays - one `server_list=` key per server - not as one JSON list: sent as JSON the router read it as empty, saved no servers and, in strict mode, blocked DNS for the whole home network (21 Nov 2026, fixed on the router's page). The router's page also runs a *detect* test first and saves only when every server answers. RouterDash now does the same (detect → save → read back and compare); a supervised live save test passed the same day. `TpLink.SECURE_DNS_SAVE` switches it off again if ever needed.
- **IPv4 rules on the Jio gateway** filter traffic from its LAN (the TP-Link) to the internet - inbound IPv4 can't happen behind CGNAT.
- Jio firewall changes take ~6-10 s with a warm session (the router's own dialog + save + re-reading the rules), ~20 s if it has to log in first.

## Tested

Against an Archer BE400 (firmware 1.4.3) and a Jio JCO4032 (SRCMTF1_JCO4032_R2.59.1), with throwaway objects that were removed afterwards:
dashboard reads, health checks, live sampling, traffic (today/week/month), routing table + static route add/delete,
Jio IPv4/IPv6 rule add / edit / enable / disable / delete, custom service add/delete, input validation,
WireGuard device create / export / delete, Test login, the activity log and the request guards.

**Not exercised on the live routers:** *Change router password* (both), WireGuard *Disconnect* (needs a connected
device), and the Jio **Fix** button. They follow the exact requests the routers' own web pages send. The first time
you change a password, keep the old one handy; if the re-login check fails the app keeps the previous password in
Credential Manager as `tplink_previous` / `jio_previous`.

## Files

```
run.ps1               start script (creates .venv on first run)
requirements.txt
routerdash/
  __main__.py         entry point (python -m routerdash)
  app.py              Flask routes, health checks, live sampler, request guards
  tplink.py           TP-Link client (uses tplinkrouterc6u for login/encryption; v2 JSON endpoints)
  jio.py              Jio Centrum client (session, HTML parsing, firewall, services, statistics, password)
  activity.py         RouterDash activity log
  auth.py             app sign-in: accounts, authenticator codes, sign-in cookies, demo queue
  demo.py             simulated data for Demo accounts (no I/O, documentation addresses only)
  store.py            config file + Credential Manager
  runtime.py          desktop or server mode (ROUTERDASH_SERVER)
  db.py               SQLite database (server: everything; desktop: the 24 h CPU / memory history)
  serverstore.py      server-mode settings, activity log and device timeline in the database
  vault.py            AES-256-GCM vault for the router passwords (server mode)
  metrics.py          24 h CPU / memory history
  favicons.py         website icons for Parental Controls, fetched from each site and cached on disk
  templates/index.html
  static/app.js, static/style.css
  static/appicons.js  app icons for the Traffic and usage report lists
docs/screenshots-blurred/   README screenshots (personal details blurred)
docker/
  Dockerfile          the server image (linux/amd64 + arm64)
  docker-compose.yml  paste into Portainer
  README.md           set-up, updating, backing up
.github/workflows/docker-image.yml   builds and pushes ghcr.io/saugatadatta/router-dash
```
