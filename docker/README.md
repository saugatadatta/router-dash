# RouterDash in Docker (server mode)

The same dashboard as the Windows app, running around the clock in a container:

- **Collects by itself** from start-up: TP-Link Router speeds every 2 s and its full sample every 5 s, both routers'
  summary and the Jio Gateway's CPU / memory every 5 min, the 24-hour traffic history and scheduled speed tests.
  No browser needs to be open.
- **Heals itself**: a failed read logs in again with a growing pause (5 s … 5 min), the Jio login lock-out guard still
  applies, and the WireGuard watchdog and the remote-access auto-repair keep running. Docker restarts the container if
  the web app itself stops answering (health check on `/api/health`).
- **Its own database**: one SQLite file, `/data/routerdash.db` - settings, activity log, devices and timeline, Security
  acknowledgements, watchdog history, password-change dates and 24 h of CPU / memory for both routers. TP-Link config
  backups are kept next to it in `/data/backups`.
- **Its own vault**: router passwords are encrypted with AES-256-GCM. The master key is created on first start in
  `/vault/master.key`, a separate volume, so the database alone reveals no password.
- **Stop / Start**: the round button at the top right logs RouterDash out of both routers and leaves them alone (use it
  while you work in a router's own page or app). It starts again by itself after 5 minutes - or 15, 30, 60, or only when
  you press it, as chosen in the Stop dialog. The state and the restart time survive restarts.
- **Its own sign-in** (Settings > Sign-In): Admin accounts from the home network or VPN (internet sign-in only with an
  authenticator code), and optional Demo accounts that see simulated data only. Publish it through a Cloudflare Tunnel
  (or keep it on the LAN).

## Set up (Portainer)

1. **Stack.** *Stacks > Add stack > Web editor*, paste [`docker-compose.yml`](docker-compose.yml), deploy. The image
   `ghcr.io/saugatadatta/router-dash:latest` is public, so no registry login is needed.
2. **Open** `http://<docker-host>:8765`, go to **Settings** and enter the two router passwords (and check the
   addresses: `http://192.168.29.1` and `http://192.168.0.1`). RouterDash starts reading straight away.

The container needs to reach both routers from the Docker host's network (a Raspberry Pi on the TP-Link LAN reaches
the Jio Gateway through the TP-Link Router). The image runs on `linux/amd64` and `linux/arm64`.

**Host networking.** The stack runs RouterDash on the host's own network (`network_mode: host`) instead of a Docker
network. On a Raspberry Pi 4 the Docker network's extra hop cost speed tests 5-10%; on the host network they match a
test run on the Pi itself. RouterDash still answers on port 8765. A Cloudflare Tunnel on the same host can point at
`http://127.0.0.1:8765`; visitors through it keep their real address and still count as outside. On Docker Desktop
(Windows, Mac), switch host networking on in its settings, or use `ports: ["8765:8765"]` instead (speed tests then
read a little low).

To move an existing stack over: in Portainer open the stack, *Editor*, replace the two `ports:` lines with
`network_mode: host`, then *Update the stack*. Data and passwords stay in the volumes.

## Updating

Every push to `main` that touches the app builds a new `ghcr.io/saugatadatta/router-dash:latest` (GitHub Actions,
`.github/workflows/docker-image.yml`). In Portainer: open the stack and *Update the stack* with *Re-pull image*.
Data and passwords stay in the volumes.

## Backing up

Back up **both** volumes, `routerdash-data` and `routerdash-vault`. The database without the vault key can't be
decrypted (you would enter the passwords again); the vault key without the database holds nothing.

## Settings

| Variable | Default | |
|---|---|---|
| `TZ` | `Asia/Kolkata` | time zone for the timeline and charts |
| `ROUTERDASH_HOSTS` | (any) | only answer for these Host names, comma-separated (e.g. the Cloudflare Access name) |
| `ROUTERDASH_PORT` | `8765` | port RouterDash answers on (on the host, with host networking) |

## Running server mode without Docker (for testing)

```powershell
$env:ROUTERDASH_SERVER = "1"; $env:ROUTERDASH_DATA = "C:\rd\data"; $env:ROUTERDASH_VAULT = "C:\rd\vault"
python -m routerdash --host 127.0.0.1 --port 8767
```
