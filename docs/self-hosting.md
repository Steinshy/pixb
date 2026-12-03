# Self-hosting PixB

Everything you need to install, configure, upgrade and back up PixB with Docker Compose.

## Requirements

- Docker with the Compose plugin (`docker compose`, not `docker-compose`).
- An x86-64 (`linux/amd64`) machine: the published images are built for that platform only.
- A free host port: PixB uses `3010` unless you set `PIXB_PORT`.
- Network access to `ghcr.io` to pull `ghcr.io/vulptik/pixb` and `ghcr.io/vulptik/pixb-postgres`.
- About 850 MB to download for the two images (app 702 MB, database 148 MB). An idle install used
  about 190 MiB of memory in a test (app about 155 MiB, database about 37 MiB); expect more with
  real use.
- Disk space for your files, plus the 128 MiB of free space that uploads keep as a margin.

## Quick start

On the machine that will run PixB:

```sh
mkdir pixb && cd pixb
curl -fLO https://github.com/Vulptik/pixb/releases/latest/download/compose.production.yml
curl -fL -o .env https://github.com/Vulptik/pixb/releases/latest/download/env.example
docker compose -f compose.production.yml pull
docker compose -f compose.production.yml run --rm --no-deps init-config
docker compose -f compose.production.yml up -d --wait app
```

`init-config` prints `Installation secrets created.`; run again later, it prints
`Installation secrets already exist and were kept unchanged.` and changes nothing. `up --wait`
returns when the app reports healthy (about 20 seconds on a fresh install).

The downloaded `.env` already holds `PUBLIC_URL=http://localhost:3010`, which is right for a trial
on the same machine. For anything else, set `PUBLIC_URL` to the address people will use before you
run `up`, and keep the port in it if you changed `PIXB_PORT`.

Then [check that it works](#check-that-it-works) and open `http://127.0.0.1:3010/setup` to create
the first administrator. On a server you can't reach from your own computer, read
[Access from other machines](#access-from-other-machines) first.

**Keep `/setup` private until you have created the administrator:** whoever reaches it first
creates that account.

## Install on TrueNAS

PixB is in the TrueNAS Community catalog: open Apps, find PixB and install it, or see
[its catalog page](https://apps.truenas.com/catalog/pixb_community/). The install form asks for:

- **Public URL** (required): The address you use to open PixB. On your home network, use your NAS's
  IP address and WebUI port (for example, `http://192.168.1.20:30641`). If you use a domain, enter its
  HTTPS address (for example, `https://pixb.example.com`). Don't add `/setup` here.
- **Database Password** and the Postgres image choice: leave the defaults unless you know why you
  need to change them.
- **WebUI Port**: `30641` by default.
- **User ID and Group ID**: `568` by default.

Open `/setup` on that address to create the first administrator, as in the Docker install. The rest
of this page (configuration, reverse proxy, backups) is written for Docker Compose; on TrueNAS use
the app’s own storage and backup tools.

## Install

Every release attaches `compose.production.yml` and `env.example`. Put them in an empty folder, save
`env.example` as `.env`, and set `PUBLIC_URL` to the address people will use, including the port if
there is one (for example `https://files.example.com`). Then:

```sh
docker compose -f compose.production.yml pull
docker compose -f compose.production.yml run --rm --no-deps init-config
docker compose -f compose.production.yml up -d --wait app
```

Open `/setup` to create the first administrator. **Keep `/setup` private until then:** whoever
reaches it first creates that account.

### Build from source

Clone the release you want and build with the build override, which names the images `pixb:local`
and `pixb-postgres:local`:

```sh
git clone --branch v1.1.1 https://github.com/Vulptik/pixb.git
cd pixb
docker compose -f compose.production.yml -f compose.build.yml build
```

Set `PIXB_IMAGE=pixb:local` and `PIXB_DATABASE_IMAGE=pixb-postgres:local` in `.env`, then run
`init-config` and start the app as above, without the `pull`.

The app listens on `127.0.0.1:3010`; `PIXB_BIND_ADDRESS` and `PIXB_PORT` change that. `init-config`
creates the instance keys and database password, only when you run it, and never replaces secrets
that already exist.

## Check that it works

`up --wait` returns once the containers are running.

Ask the app if it can reach its database.

```sh
curl http://127.0.0.1:3010/api/health
```

A healthy install answers:

```json
{ "status": "ok", "db": "up", "latency_ms": 2 }
```

If the database is unreachable, you get HTTP 500 and `{"status":"error","db":"down"}`. Read the
logs:

```sh
docker compose -f compose.production.yml logs app db
```

Then open `http://127.0.0.1:3010/setup` to create the first administrator.

## Next steps

1. Create the first administrator at `/setup`.
2. Add people under Settings → Users (administrators only).
3. Upload from the Library in the web app.
4. For scripts, create an API key under Settings → API keys, then follow the
   [API quick start](api.md#api-quick-start).
5. Optional: under Settings → Instance → Advanced you can set a custom address and a maximum upload
   size, and under Settings → Instance you can set up [email for password resets](#email-smtp).
6. Take a first [backup](#back-up) and check it with `verify`.

## Access from other machines

By default the app listens on `127.0.0.1:3010`. Only the server itself can reach it.

On a NAS or VPS, pick one option.

### SSH tunnel (simplest, private)

```sh
ssh -L 3010:127.0.0.1:3010 you@your-server
```

Keep `PUBLIC_URL=http://localhost:3010` and open that address on your laptop.

### Listen on the network

Set `PIXB_BIND_ADDRESS` in `.env` to the server's LAN address, and `PUBLIC_URL` to the matching
address.

```sh
PIXB_BIND_ADDRESS=192.168.1.20
PUBLIC_URL=http://192.168.1.20:3010
```

Recreate the app with `docker compose -f compose.production.yml up -d --wait app`.

This serves plain HTTP. Do not expose it to the internet. Browsers only allow passkeys on HTTPS (or
on `localhost`).

### With HTTPS and a domain

For HTTPS and a domain, see [Reverse proxy](#reverse-proxy-and-https).

## Reverse proxy and HTTPS

Keep the default `127.0.0.1` binding and run the proxy on the same host.

Set `PUBLIC_URL` to the HTTPS address, for example `https://files.example.com`.

The proxy must **overwrite** `X-Forwarded-Host` and `X-Forwarded-Proto`. Nothing else should reach
the app directly.

Use HTTPS. Browsers only allow passkeys on secure origins, and passkeys are tied to the domain.

The web app uploads in 10 MiB parts, but API clients send a whole file in one request. Don’t cap the
request body size in the proxy (PixB enforces its own limit: see Maximum upload size in
[Account and instance](api.md#account-and-instance)) and allow a generous read timeout.

PixB builds its links from `X-Forwarded-Host` and `X-Forwarded-Proto` and reads the visitor address
from `X-Forwarded-For`. The examples below are starting points to adapt, not a full production
setup.

### Caddy example

```caddy
files.example.com {
	reverse_proxy 127.0.0.1:3010
}
```

Caddy sets the forwarded headers itself, replacing any a visitor sends, and gets the HTTPS
certificate for you.

### nginx example

`client_max_body_size 0` turns off nginx’s own limit, which would otherwise reject large API uploads
with `413`. The timeout is an example value; adjust it to your setup.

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

For Traefik, raise `transport.respondingTimeouts.readTimeout` on the entrypoint (60 seconds by
default).

## Configuration

| Setting                             | What it does                                                           |
| ----------------------------------- | ---------------------------------------------------------------------- |
| `PUBLIC_URL`                        | The address people use. A plain origin: no path, query or credentials. |
| `PIXB_BIND_ADDRESS`                 | Host address the app listens on (default `127.0.0.1`).                 |
| `PIXB_PORT`                         | Host port (default `3010`).                                            |
| `PIXB_VERSION`                      | App image version. Defaults to the release the Compose file came from. |
| `PIXB_DATABASE_VERSION`             | Database image version. Change it only when release notes say so.      |
| `PIXB_IMAGE`, `PIXB_DATABASE_IMAGE` | Replace the image names entirely, for example with your own builds.    |

Administrators can override the public address under Settings → Instance → Advanced. Hosting under
a subpath isn't supported. Email (SMTP) is optional and only sends password resets. Accounts have no
storage limit unless an administrator sets one.

**Behind a reverse proxy,** make the proxy overwrite `X-Forwarded-Host` and `X-Forwarded-Proto`, and
don't let anything else reach the app directly. Passkeys are tied to the domain people use, so moving
to a new domain means adding them again. Uploads are sent in 10 MiB parts, so a proxy that limits how
long it reads a request slows uploads on slow connections. Raise that limit if needed; for Traefik, it
is `transport.respondingTimeouts.readTimeout` on the entrypoint (60 seconds by default).

## Email (SMTP)

Email is optional. PixB only uses it to send password-reset links; without it, use
[the administrator recovery](#recover-the-administrator-password). Administrators set it up under
Settings → Instance → Password recovery email:

| Field          | Notes                                                           |
| -------------- | --------------------------------------------------------------- |
| SMTP host      | Your mail server.                                               |
| Port           | 587 if left empty.                                              |
| SMTP username  | If your server needs one.                                       |
| SMTP password  | Leave blank to keep the saved password.                         |
| Sender address | The address reset mail comes from.                              |
| Use TLS        | Turn on if your server expects a TLS connection from the start. |

Reset links use your `PUBLIC_URL` (or the saved custom address), never the address a request arrived
on. The password is never shown again; the API reports only whether SMTP is configured.

## Your data

Everything lives in four volumes. Back them up together:

| Volume            | Contents                                        |
| ----------------- | ----------------------------------------------- |
| `config`          | Signing and encryption keys                     |
| `database-secret` | The database password                           |
| `files`           | Originals, avatars, previews, resumable uploads |
| `database`        | PostgreSQL 18 data                              |

The app runs as UID and GID 1001. If you use host folders instead of named volumes, give that user
access yourself. **Never delete volumes or regenerate secrets to fix an error:** PixB refuses to
start with keys from another installation, and new keys can't read existing data.

At startup PixB checks the database before changing anything and stops, without repairing anything,
if it finds a schema it doesn't recognize or a failed migration. Keep your data as it is, read the
logs, and go back to the matching image or a backup.

## Upgrade

1. Read the release notes for every version you're skipping.
2. Take a [backup](#back-up).
3. Set `PIXB_VERSION` in `.env` to the new version, then:

```sh
docker compose -f compose.production.yml pull app
docker compose -f compose.production.yml up -d --no-deps --pull never --wait app
```

The new version applies its database migrations on start. Check existing files, a new upload and your
share links before letting people back in. PixB never downgrades a database, so going back means
[restoring](#restore) the backup you took.

## Back up

The backup tool lives in the repository: run it from a checkout of the release you're running, with
Node 26.13 or later. It pauses the app while it copies (the database stays online) and restarts it
afterwards.

```sh
node scripts/backup.mjs backup pixb-production /private/backups/pixb-backup
node scripts/backup.mjs verify /private/backups/pixb-backup
```

`pixb-production` is the Compose project name from `compose.production.yml`; if you started with
`-p`, use that name. The tool refuses the names `pixb` and `pixb-next`, which are development
installations. `verify` checks the checksums only and does not replace a restore drill, so try a
[restore](#restore) from time to time.

A backup holds a database dump, all files and secrets, the Compose file, and a manifest with
checksums and the exact image IDs. **It isn't encrypted,** so keep it somewhere private, with a copy
off the host. **Images are recorded, not included:** save them too, or you can't restore on a new
machine.

```sh
docker image save --output /private/pixb-images.tar APP_IMAGE_ID DATABASE_IMAGE_ID
```

The tool never overwrites an existing folder. A folder marked `.incomplete` is a failed backup.

### Schedule backups

The script isn’t in the image. Clone the release you run (the same tag as `PIXB_VERSION`); it uses
only Node built-ins, so no `npm install` is needed. Each backup needs a new folder, so name it with
the date. An example weekly `cron` entry for a user who can run Docker, to adapt:

```sh
git clone --depth 1 --branch v1.1.1 https://github.com/Vulptik/pixb.git /opt/pixb-release
0 3 * * 0  cd /opt/pixb-release && node scripts/backup.mjs backup pixb-production /private/backups/pixb-$(date +\%F)
```

Old backups are never removed for you, so delete the ones you no longer need, and keep a copy off
the host.

## Restore

A restore never touches the original installation. It creates a new, separate one from the backup,
with the exact recorded images (load them first with `docker image load`):

```sh
node scripts/backup.mjs restore /private/backups/pixb-backup \
  https://files.example.com /private/restores/pixb
```

The restored app listens on a free local port, which the tool prints, and is managed with the
`compose.restore.yml` it writes. Settings, share links and passkeys come back as they were, so
review them before exposing a copy. Switching traffic and removing the old installation are up to
you.

## Recover the administrator password

This resets the first administrator's password; their authenticator app and passkeys stay.

1. Make sure only you can reach PixB.
2. In the app container, run `node docker/db-check.js arm-recovery`.
3. Add `RECOVERY_MODE=true` to `.env` and recreate the app:
   `docker compose -f compose.production.yml up -d --no-deps --pull never --wait app`.
4. Open `/recover` and set the new password. It works once.
5. Remove the `RECOVERY_MODE` line and recreate the app the same way.

Releases up to 1.1.1 don’t pass `RECOVERY_MODE` from `.env` to the app. With one of those, save the
file below as `recovery.override.yml` and add `-f recovery.override.yml` after
`-f compose.production.yml` in the command of step 3, and leave it out of the command in step 5. No
`.env` line is needed then.

```yaml
services:
  app:
    environment:
      RECOVERY_MODE: 'true'
```

## Storage errors

Uploads keep a 128 MiB free-space margin. `507 storageFull` means the disk is full; `503
storageUnavailable` means the storage mount or its permissions broke. Fix the cause and retry:
resumable uploads carry on from where they stopped. A failed preview never removes the original.

## Troubleshooting

### "Set the client-facing PixB address"

Compose stops with
`required variable PUBLIC_URL is missing a value: Set the client-facing PixB address` when
`PUBLIC_URL` is empty or missing. Set it in `.env`, next to `compose.production.yml`, and run the
command again.

### PUBLIC_URL must be a plain http or https address

Use a plain origin such as `https://files.example.com`: no path, query, fragment or credentials. A
value with no scheme is treated as `https://`.

Releases after 1.1.1 refuse to start with a bad value: the container keeps restarting and
`docker compose -f compose.production.yml logs app` shows
`PUBLIC_URL must be a plain http or https address…`. Release 1.1.1 starts anyway, then uploads fail
with `requestFailed` and the log shows `Invalid public URL`. Fix the value in `.env` and recreate
the app.

### Port already in use

Docker cannot bind port `3010` because something else uses it. Set another `PIXB_PORT` and update
the port in `PUBLIC_URL`.

### Permission errors on host folders

The app runs as UID and GID 1001. If you replaced a named volume with a host folder, give that user
access:

```sh
sudo chown -R 1001:1001 /path/to/folder
```

### Refuses to start: secrets don’t match

The log says
`Persistent secrets do not match this database. Restore its matching config; startup is refused.`
The `config` volume does not match the data. Restore the original `config` and `database-secret`
volumes from a backup.

**Never delete volumes or regenerate secrets to fix this.** New keys cannot read existing data.

### Uploads fail with 507 or 503

See [Storage errors](#storage-errors).

## Stop and uninstall

Stop PixB and keep everything:

```sh
docker compose -f compose.production.yml stop
docker compose -f compose.production.yml up -d --wait app
```

`down` removes the containers and network but keeps the four volumes, so `up` brings the same
installation back:

```sh
docker compose -f compose.production.yml down
```

**Add `-v` only to delete everything.** `down -v` removes the volumes: your files, database and
keys are gone for good. Take a [backup](#back-up) first.

To remove PixB completely after a backup, run `down -v`, remove the images
(`docker image rm ghcr.io/vulptik/pixb:VERSION ghcr.io/vulptik/pixb-postgres:VERSION`) and delete
the folder that holds `compose.production.yml` and `.env`.

## Housekeeping

PixB cleans up expired sessions and abandoned uploads every hour and recounts storage every day, with
no cron job needed. It logs orphaned files but never deletes them on its own. The maintenance script
isn’t in the image. From a checkout of your release with its dependencies installed and access to
the database, `npm run maintenance` lists orphaned files,
`npm run maintenance -- --delete-orphan PATH` removes one, and `--apply` runs the cleanup now.

`GET /api/health` (also served as `/api/v1/health`) reports whether the app can reach its database;
see [Check that it works](#check-that-it-works).

## Security checklist

- Keep `/setup` private until the first administrator exists.
- Serve PixB over HTTPS through a reverse proxy, and keep the default `127.0.0.1` binding unless the
  proxy runs elsewhere.
- Make the proxy overwrite `X-Forwarded-Host` and `X-Forwarded-Proto`, and let nothing else reach the
  app directly.
- Give each API key only the scopes it needs, and a short expiry.
- Store backups somewhere private: they aren’t encrypted. Keep a copy off the host.
- Turn `RECOVERY_MODE` off as soon as the recovery is done.
- Never delete volumes or regenerate secrets to fix an error.
- Read the release notes, and take a backup, before every upgrade.
