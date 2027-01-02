# Self-hosting PixB

Everything you need to install, configure, upgrade and back up PixB with Docker Compose.

## Requirements

| Need           | Detail                                                             |
| -------------- | ------------------------------------------------------------------ |
| Docker Compose | Compose plugin 2.17 or later (`docker compose`).                   |
| Platform       | x86-64 (`linux/amd64`) or 64-bit ARM (`linux/arm64`)               |
| Port           | `3010`, or set `PIXB_PORT`                                         |
| Network        | Access to `ghcr.io` or Docker Hub                                  |
| Download       | About 160 MB of images                                             |
| Memory         | About 200 MiB idle, more with real use                             |
| Disk           | About 585 MB for the images, plus your files and 128 MiB kept free |

## Install

On the machine that will run PixB:

```sh
mkdir pixb && cd pixb
curl -fLO \
  https://github.com/Vulptik/pixb/releases/latest/download/compose.production.yml
curl -fL -o .env \
  https://github.com/Vulptik/pixb/releases/latest/download/env.example
docker compose -f compose.production.yml pull
docker compose -f compose.production.yml up -d --wait
```

The first start creates the database password and instance keys. `up --wait` returns once the app is healthy (about 20 s).

`PUBLIC_URL` defaults to `http://localhost:3010` for a local trial; otherwise set it before `up` (see [Configuration](#configuration)).

Then open `http://127.0.0.1:3010/setup` to create the first administrator. On a remote server, read [Remote access](#remote-access) first.

> **Keep `/setup` private until you have created the administrator:** whoever reaches it first creates that account.

### Docker Hub

Both images are also on Docker Hub. To pull from there, add to `.env` before `up`:

```env
PIXB_IMAGE=docker.io/vulptik/pixb:1.4.0
PIXB_DATABASE_IMAGE=docker.io/vulptik/pixb-postgres:1.4.0
```

These names fix the version, so `PIXB_VERSION` and `PIXB_DATABASE_VERSION` no longer apply: upgrade by changing the tags here.

### TrueNAS

PixB is in the TrueNAS Community catalog: open Apps, find PixB and install it, or see [its catalog page](https://apps.truenas.com/catalog/pixb_community/). The install form asks for:

| Field                        | Notes                                                                          |
| ---------------------------- | ------------------------------------------------------------------------------ |
| Public URL (required)        | Your NAS IP and port (`http://192.168.1.20:30641`) or your HTTPS domain.       |
| Database Password (required) | Choose a strong password.                                                      |
| Postgres image               | Postgres 18 by default. Keep it: a newer choice upgrades the database one way. |
| WebUI Port                   | `30641` by default.                                                            |
| User ID and Group ID         | `568` by default.                                                              |

Then open `/setup` on that address to create the first administrator. The rest of this page assumes Docker Compose; on TrueNAS, use the app’s own storage and backup tools.

### Build from source

Clone the release and build with the override (images `pixb:local` and `pixb-postgres:local`):

```sh
git clone --branch v1.4.0 https://github.com/Vulptik/pixb.git
cd pixb
cp .env.example .env
```

Set `PUBLIC_URL`, `PIXB_IMAGE=pixb:local` and `PIXB_DATABASE_IMAGE=pixb-postgres:local` in `.env`, then build:

```sh
docker compose -f compose.production.yml -f compose.build.yml build
```

Start as above, without `pull`.

## Configuration

Administrators can override the public address under Settings → Server.

| Setting                    | What it does                                                                     |
| -------------------------- | -------------------------------------------------------------------------------- |
| `PUBLIC_URL`               | The address people use: a plain origin (no path, query, credentials or subpath). |
| `PIXB_BIND_ADDRESS`        | Host address the app listens on (default `127.0.0.1`).                           |
| `PIXB_PORT`                | Host port (default `3010`).                                                      |
| `PIXB_VERSION`             | App image version. Defaults to the release the Compose file came from.           |
| `PIXB_DATABASE_VERSION`    | Database image version. Change it only when release notes say so.                |
| `PIXB_IMAGE`               | Full app image name, e.g. from [Docker Hub](#docker-hub) or your own build.      |
| `PIXB_DATABASE_IMAGE`      | Full database image name, the same way.                                          |
| `TZ`                       | Time zone of both containers, for example `Europe/Paris` (default `UTC`).        |
| `PIXB_CPUS`, `PIXB_MEMORY` | Optional app limits, e.g. `2` and `2g`; none by default.                         |
| `PIXB_DATABASE_CPUS`       | Database CPU limit, e.g. `2`; none by default.                                   |
| `PIXB_DATABASE_MEMORY`     | Database memory limit, e.g. `2g`; none by default.                               |
| `TRUSTED_PROXIES`          | Public proxies in front of PixB, as comma-separated addresses or ranges.         |
| `DEMO_ACCOUNT`             | Only for a [public demo](#public-demo). Leave it unset.                          |
| `DEMO_UPLOADS`             | `true` lets demo visitors upload. Default: browse-only.                          |

To generate your `.env` in the browser, use the .env builder on the [website version of this page](https://vulptik.github.io/pixb/docs/self-hosting.html#config-builder).

### Email (SMTP)

Optional, only for password-reset links (without it, use [administrator recovery](#password-recovery)). Set it under Settings → Server → Password recovery email:

| Field                  | Notes                                                                                                             |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------- |
| SMTP host              | Your mail server.                                                                                                 |
| Port                   | 587 if left empty.                                                                                                |
| SMTP username          | If your server needs one.                                                                                         |
| SMTP password          | Leave blank to keep the saved password.                                                                           |
| Sender address         | The address reset mail comes from.                                                                                |
| Use TLS from the start | On for port 465. Leave it off for port 587, where the connection still switches to TLS when the server offers it. |

**Send test email** tries the settings as typed, before you save them, and mails your own account. If it fails, it says why. Reset emails that fail later are written to the app log as `mail.failed`.

Reset links use your `PUBLIC_URL` (or the saved custom address), never the address a request arrived on.

## Health check

Call the health endpoint; it answers once the app is up and times a quick database query:

```sh
curl http://127.0.0.1:3010/api/health
# If it’s down, read the logs
docker compose -f compose.production.yml logs app db
```

| Status | When          | Body                                       |
| ------ | ------------- | ------------------------------------------ |
| `200`  | Healthy       | `{"status":"ok","db":"up","latency_ms":2}` |
| `500`  | Database down | `{"status":"error","db":"down"}`           |

## First steps

1. Add people under Settings → Users (administrators only).
2. Upload from the Library in the web app.
3. For scripts, create an API key under Settings → API keys, then follow the [API quick start](api.md#api-quick-start).
4. Optional: a custom address and upload limit (Settings → Server), and [email for password resets](#email-smtp).
5. Take a first [backup](#backup-and-restore) and check it with `verify`.

## Remote access

On a NAS or VPS, pick one:

| Option                    | Who can reach it      | HTTPS            |
| ------------------------- | --------------------- | ---------------- |
| [SSH tunnel](#ssh-tunnel) | Only you, through SSH | Encrypted by SSH |
| [LAN access](#lan-access) | Your local network    | No: plain HTTP   |
| [Reverse proxy](#https)   | Anyone you allow      | Yes              |

### SSH tunnel

```sh
ssh -L 3010:127.0.0.1:3010 you@your-server
```

Keep `PUBLIC_URL=http://localhost:3010` and open that address on your laptop.

### LAN access

Set `PIXB_BIND_ADDRESS` in `.env` to the server's LAN address, and `PUBLIC_URL` to the matching address.

```sh
PIXB_BIND_ADDRESS=192.168.1.20
PUBLIC_URL=http://192.168.1.20:3010
```

Recreate the app with `docker compose -f compose.production.yml up -d --wait app`. It then listens only on that address, so `http://127.0.0.1:3010` and SSH tunnels stop working; use the LAN address for checks too.

> This serves plain HTTP. Do not expose it to the internet. Browsers only allow passkeys on HTTPS (or on `localhost`).

## HTTPS

Keep the default `127.0.0.1` binding, run the proxy on the same host, and set `PUBLIC_URL` to its HTTPS address (e.g. `https://files.example.com`). Passkeys need HTTPS and are tied to the domain.

HTTPS also lets you install PixB as an app: open it on your phone and choose **Install app** or **Add to Home Screen** in the browser menu.

Links always use `PUBLIC_URL`. The proxy must **overwrite** `X-Forwarded-Host` and `X-Forwarded-Proto` (cookies, passkeys); nothing else may reach the app directly.

For rate limits, PixB reads the visitor from the end of `X-Forwarded-For` and skips proxies on your own network, so whatever a visitor adds to the header is ignored. A proxy that appends to it, like Cloudflare, works as well as one that replaces it. If a proxy with a public address sits in front of yours, such as Cloudflare without a tunnel, list its ranges in `TRUSTED_PROXIES`.

Don’t cap the request body (API clients send whole files; PixB enforces its own [limit](api.md#account-and-instance)) and allow a long read timeout. Adapt these examples to your setup.

### Caddy

```caddyfile
files.example.com {
	reverse_proxy 127.0.0.1:3010
}
```

Caddy sets the forwarded headers itself, replacing any a visitor sends, and gets the HTTPS certificate for you.

### Nginx

`client_max_body_size 0` disables Nginx’s own limit (otherwise large uploads get `413`). The timeout is an example.

```nginx
server {
    listen 443 ssl;
    server_name files.example.com;
    # ssl_certificate ... ; ssl_certificate_key ... ;
    client_max_body_size 0;
    proxy_read_timeout 300s;
    location / {
        proxy_pass http://127.0.0.1:3010;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-Host $host;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header X-Forwarded-For $remote_addr;
        proxy_http_version 1.1;
    }
}
```

### Traefik

Run Traefik on the host (or in Docker with `network_mode: host`) to reach `127.0.0.1:3010`. The static file sets entrypoints, the certificate and a longer read timeout (default 60 s); the dynamic file routes your domain. Email, domain and paths are examples.

`traefik.yml` (static configuration):

```yaml
entryPoints:
  web:
    address: ':80'
    http:
      redirections:
        entryPoint:
          to: websecure
          scheme: https
  websecure:
    address: ':443'
    transport:
      respondingTimeouts:
        readTimeout: 300s
certificatesResolvers:
  letsencrypt:
    acme:
      email: you@example.com
      storage: /letsencrypt/acme.json
      httpChallenge:
        entryPoint: web
providers:
  file:
    filename: /etc/traefik/pixb.yml
```

`pixb.yml` (dynamic configuration):

```yaml
http:
  routers:
    pixb:
      rule: Host(`files.example.com`)
      entryPoints: [websecure]
      service: pixb
      tls:
        certResolver: letsencrypt
  services:
    pixb:
      loadBalancer:
        servers:
          - url: http://127.0.0.1:3010
```

Traefik has no body limit and replaces visitor `X-Forwarded-*` headers while `forwardedHeaders.trustedIPs` is unset; set it only when another proxy sits in front.

## Volumes

Everything lives in four volumes. Back them up together:

| Volume            | Contents                                        |
| ----------------- | ----------------------------------------------- |
| `config`          | Signing and encryption keys                     |
| `database-secret` | The database password                           |
| `files`           | Originals, avatars, previews, resumable uploads |
| `database`        | PostgreSQL 18 data                              |

> Using host folders? Give the app and database users access (see [Permission errors](#permission-errors)). **Never delete volumes or regenerate secrets to fix an error.**

## Backup and restore

Run the backup tool from a checkout of your release (Node 26.15.1+). The app pauses while copying; the database stays online.

```sh
node scripts/backup.mjs backup pixb-production /private/backups/pixb-backup
node scripts/backup.mjs verify /private/backups/pixb-backup
```

- `pixb-production` is the Compose project name; use yours if you started with `-p`.
- `verify` only checks checksums: try a [restore](#restore) from time to time.
- The tool never overwrites a folder. A folder marked `.incomplete` is a failed backup.

> A backup holds the database dump, files, secrets, the Compose file and a manifest with checksums and image IDs. **Not encrypted:** keep it private, with a copy off the host. **Images are recorded, not included:** save them too to restore on a new machine.

```sh
docker image save --output /private/pixb-images.tar \
  APP_IMAGE_ID DATABASE_IMAGE_ID
```

### Scheduled backups

Clone the tag matching `PIXB_VERSION` (Node built-ins only, no `npm install`). Each backup needs a new, dated folder. Weekly `cron` example, as a user who can run Docker:

```sh
git clone --depth 1 --branch v1.4.0 \
  https://github.com/Vulptik/pixb.git /opt/pixb-release
0 3 * * 0  cd /opt/pixb-release && node scripts/backup.mjs backup pixb-production /private/backups/pixb-$(date +\%F)
```

Old backups are never removed for you.

### Restore

A restore never touches the original: it creates a new installation with the recorded images (load them first with `docker image load`).

```sh
node scripts/backup.mjs restore /private/backups/pixb-backup \
  https://files.example.com /private/restores/pixb
```

It listens on a free local port (printed by the tool) and is managed with the `compose.restore.yml` it writes. Settings, share links and passkeys come back as they were: review them before exposing it. Switching traffic and removing the old installation are up to you.

## Upgrade

1. Read the release notes for every version you’re skipping.
2. Take a [backup](#backup-and-restore).
3. Set `PIXB_VERSION` in `.env` to the new version (on [Docker Hub](#docker-hub), the tag in `PIXB_IMAGE`), then:

   ```sh
   docker compose -f compose.production.yml pull app
   docker compose -f compose.production.yml up -d \
     --no-deps --pull never --wait app
   ```

4. Check existing files, a new upload and your share links before letting people back in.

| If                                      | Then                                                                                                                      |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| The Compose file changed                | Download the new `compose.production.yml`, then run `up -d --wait` instead of step 3’s commands (recreates the database). |
| [Built from source](#build-from-source) | Run `git fetch --tags && git checkout vX.Y.Z`, rebuild, then only `up`.                                                   |
| Migration fails                         | Nothing is changed. Read the logs, then go back to the previous image or restore your backup.                             |

Migrations run on start, and PixB never downgrades a database: going back means [restoring](#restore) the backup you took.

Files uploaded before 1.5 are read once in the background after the update, so PixB can recognize copies and search inside documents; a large library keeps the disk busy for a while.

## Maintenance

PixB cleans up on its own; no cron job needed. Files deleted in the app are removed for good after 30 days, and count towards storage until then. Orphaned files are only logged, never deleted for you; handle them with the maintenance script:

```sh
docker compose -f compose.production.yml exec app node docker/maintenance.js
```

| Run                    | Task                                           |
| ---------------------- | ---------------------------------------------- |
| Every hour             | Removes expired sessions and abandoned uploads |
| Every day              | Recounts storage                               |
| Script, _no flag_      | Lists orphaned files                           |
| `--delete-orphan PATH` | Removes one (a `relativePath` from that list)  |
| `--apply`              | Runs the scheduled cleanup now                 |

## Troubleshooting

### PUBLIC_URL is missing

```text
required variable PUBLIC_URL is missing a value: Set the client-facing PixB address
```

**Cause:** `PUBLIC_URL` is not set in `.env` (next to `compose.production.yml`).<br>
**Fix:** Set it and rerun.

### PUBLIC_URL is rejected

```text
PUBLIC_URL must be a plain http or https address…
```

**Cause:** The address has a path, query, fragment or credentials, so the container keeps restarting (`docker compose -f compose.production.yml logs app` shows it).<br>
**Fix:** Use a plain origin like `https://files.example.com` (no scheme means `https://`), then recreate the app.

### Port conflict

```text
Bind for 0.0.0.0:3010 failed: port is already allocated
```

**Cause:** Something else uses port `3010`.<br>
**Fix:** Set another `PIXB_PORT` and update the port in `PUBLIC_URL`.

### Permission errors

```text
Cannot read persistent config. Check the config mount and permissions.
```

**Cause:** A host folder that replaces a named volume belongs to the wrong user.<br>
**Fix:** Give it to the container user: UID and GID 1001 for the app (on TrueNAS, the user you set, 568 by default), 70 for the database (999 on TrueNAS).

```sh
sudo chown -R 1001:1001 /path/to/folder
sudo chown -R 70:70 /path/to/database-folder
```

### Secrets don’t match

```text
Persistent secrets do not match this database. Restore its matching config; startup is refused.
```

**Cause:** The `config` volume no longer matches the database.<br>
**Fix:** Restore the original `config` and `database-secret` volumes from a backup.

> **Never delete volumes or regenerate secrets to fix this.** New keys cannot read existing data.

### Storage errors

```text
Not enough storage space. Free some space and retry.
File storage is unavailable. Check its mount and write permissions.
```

| Error                    | Cause                                         |
| ------------------------ | --------------------------------------------- |
| `507 storageFull`        | The disk is full (uploads keep 128 MiB free). |
| `503 storageUnavailable` | The storage mount or its permissions broke.   |

**Fix:** Fix the cause and retry: resumable uploads carry on where they stopped, and a failed preview never removes the original.

### Password recovery

```text
The email, username or password is incorrect. Check your details and try again.
```

This resets the first administrator’s password; their authenticator app and passkeys stay.

1. Make sure only you can reach PixB, then arm recovery and restart in recovery mode:

   ```sh
   docker compose -f compose.production.yml exec app \
     node docker/db-check.js arm-recovery
   echo 'RECOVERY_MODE=true' >> .env
   docker compose -f compose.production.yml up -d \
     --no-deps --pull never --wait app
   ```

2. Open `/recover` and set the new password. It works once.
3. Remove the `RECOVERY_MODE` line from `.env` and run the last command again.

## Public demo

Demo mode turns an instance into a sandbox that anyone can try with one click. Run it on its own server, never on an instance with real files.

1. Finish setup and create your administrator account first.
2. Add `DEMO_ACCOUNT=demo` to `.env` and restart the app. The first visit to the site creates this regular account, with a random password nobody needs to know and a 1 GB quota. To use an account you already have, put its username or email instead.
3. Add the sample files and collections visitors will see. Turn on `DEMO_UPLOADS=true` for a moment and upload them from the demo, then turn it off again.

Visitors then go straight into that account's library, with no sign-in page; as administrator, sign in at `/login`. Every visitor shares that one account, so in demo mode:

- The demo is browse-only: visitors can search, open, favorite, organize and share files, but not upload or delete them. To let them do both, add `DEMO_UPLOADS=true`, and give the account a small storage quota and a small per-file limit first: everything one visitor uploads, every other visitor sees until the next reset.
- Visitors can't change its profile, password, passkeys, two-factor sign-in, API keys or devices. They see every setting, administration included, but greyed out, with made-up devices, users and mail server. Sign out is off too. Administrators keep everything.
- A share link opens the demo first, so it can't be used to host files for people outside it.
- Theme and language choices stay in each visitor's browser.

Demo mode never resets anything itself. Restore a clean [backup](#backup-and-restore) on a schedule, for example every hour.

## Security

- Keep `/setup` private until the first administrator exists.
- Use HTTPS through a reverse proxy; keep the `127.0.0.1` binding unless the proxy runs elsewhere.
- The proxy overwrites `X-Forwarded-Host` and `X-Forwarded-Proto`; nothing else reaches the app.
- API keys: only the scopes needed, short expiry.
- Back up privately (not encrypted), with a copy off the host.
- Turn `RECOVERY_MODE` off once recovery is done.
- Never delete volumes or regenerate secrets to fix an error.
- Read the release notes and back up before every upgrade.

## Stop and uninstall

Run each as `docker compose -f compose.production.yml <command>`:

| Command        | Effect                                                                                                          |
| -------------- | --------------------------------------------------------------------------------------------------------------- |
| `stop`         | Stops PixB and keeps everything.                                                                                |
| `up -d --wait` | Starts it again.                                                                                                |
| `down`         | Removes containers and networks; keeps the volumes, so `up` brings it back.                                     |
| `down -v`      | **Deletes everything:** files, database and keys are gone for good. Take a [backup](#backup-and-restore) first. |

To uninstall completely after a backup, delete the volumes and images, then the folder that holds `compose.production.yml` and `.env`:

```sh
docker compose -f compose.production.yml down -v
docker image rm ghcr.io/vulptik/pixb:VERSION \
  ghcr.io/vulptik/pixb-postgres:VERSION
```

From Docker Hub, use the `docker.io/vulptik/…` names instead.
