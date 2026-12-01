<div align="center">

<img src="public/logo.svg" width="96" height="96" alt="PixB logo">

# PixB

**Your files, on your server.**

Upload, organize and share files. From any device. No cloud account.

[![CI](https://github.com/Vulptik/pixb/actions/workflows/ci.yml/badge.svg)](https://github.com/Vulptik/pixb/actions/workflows/ci.yml)
[![Latest release](https://img.shields.io/github/v/release/Vulptik/pixb)](https://github.com/Vulptik/pixb/releases/latest)
[![Available in TrueNAS Apps](https://img.shields.io/badge/TrueNAS_Apps-available-0095D5?logo=truenas&logoColor=white)](https://apps.truenas.com/catalog/pixb_community/)
[![License: AGPL-3.0](https://img.shields.io/github/license/Vulptik/pixb?cacheSeconds=86400)](LICENSE)

[Install](#install) · [Features](#features) · [Privacy](#privacy) · [Develop](#develop) · [License](#license)

</div>

![PixB's light-theme library with photo previews, favorites, and collections](site/assets/library.webp)

## Install

Using TrueNAS? Find PixB in **Apps** and install it from the [Community catalog](https://apps.truenas.com/catalog/pixb_community/).

On another server, you'll need Docker Compose on a Linux x86-64 machine. Each release publishes ready-made app and database images, so all you download is the Compose file and its settings:

```sh
mkdir pixb && cd pixb
curl -fsSLO https://github.com/Vulptik/pixb/releases/latest/download/compose.production.yml
curl -fsSL -o .env https://github.com/Vulptik/pixb/releases/latest/download/env.example

docker compose -f compose.production.yml pull
docker compose -f compose.production.yml run --rm --no-deps init-config
docker compose -f compose.production.yml up -d --wait app
```

Open [localhost:3010/setup](http://localhost:3010/setup) to create the first administrator, then drop a file into the library. The app listens on localhost by default. The one-time initialization step creates the instance keys and database password.

Prefer to build the images yourself? Clone the repository and follow [build from source](docs/self-hosting.md#build-from-source).

> [!IMPORTANT]
> Keep the setup page local until you've created the first administrator. For remote access, see the [reverse proxy and public address guidance](docs/self-hosting.md#configuration).

Use fresh volumes for a new installation. To move to a newer release later, follow the [upgrade guide](docs/self-hosting.md#upgrade) and take a [backup](docs/self-hosting.md#back-up) first.

## Features

Library, Favorites and Collections keep everything easy to find.

- **Private libraries.** Every account gets its own library. Drop files in, search by name and filter by type, favorites or shared files.
- **Favorites and collections.** Put a file in as many collections as you like, without copies and without sharing it.
- **Previews in the browser.** Photos, videos, audio and PDFs open right there. The original is always a click away.
- **Revocable share links.** Share one file at a time. Turn a link off and the old address stops working for good.
- **Resumable uploads.** Big file, shaky connection? Interrupted uploads carry on from where they stopped.
- **Passkeys and two-factor.** Sign in with a passkey, or add authenticator codes on top of your password.
- **Simple administration.** Set storage quotas and a per-file size limit for your accounts.
- **API access.** Upload, organize and share from scripts and apps with scoped API keys. See the [file API](docs/api.md).
- **Desktop and mobile.** Light and dark themes, touch-friendly, in English and French.

## Privacy

Your files stay home. A private library on hardware you choose, with no tracking and no outside services required.

- **Your storage.** Originals and previews stay on your server, and account and library data stays in its PostgreSQL database. Previews are generated on the server.
- **Nothing phones home.** No telemetry or analytics: the Compose build turns off Next.js telemetry, and fonts and every other browser asset come from your own instance.
- **Email is optional.** Connect your own mail server only if you want password-reset emails.

## Develop

Use Node.js 26.13.0, npm 12.2.1, and Docker Compose.

```sh
npm ci
npm run dev
```

Open [localhost:3001](http://localhost:3001). See [CONTRIBUTING.md](CONTRIBUTING.md) for local sign-in, checks and sending a change.

## How PixB is made

PixB is built with AI coding tools. I decide what PixB does, direct the work and check UI changes in the running app; the tools write much of the code. The test suite and its 90% coverage gate exist so every change has to prove itself, whoever or whatever wrote it.

## License

PixB is free software under the [GNU Affero General Public License v3.0 only](LICENSE). If you run a modified version for other people over a network, the license requires you to offer them its source. Bundled third-party components keep their own licenses; see [NOTICE.md](NOTICE.md).

The PixB name and logo are trademarks of Vulptik; forks must use their own. See the [trademark policy](TRADEMARKS.md). Found a security issue? See [SECURITY.md](SECURITY.md).
