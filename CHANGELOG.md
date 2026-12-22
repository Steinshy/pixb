# Changelog

All notable changes to PixB are listed here. Upgrade steps and image digests are in each [GitHub release](https://github.com/Vulptik/pixb/releases).

## [1.4.0](https://github.com/Vulptik/pixb/releases/tag/v1.4.0) - 2026-12-22

PixB 1.4.0 has its own video and music player, shows HEIC photos and videos that browsers can't play on their own, and lets people manage and delete their own account. It also moves to Node.js 26.15.1 for its security fixes, so upgrading is recommended. The database update runs on its own when the app starts.

### Added

- A player for videos and music, the same in the library, on phones and on shared links, with seeking, volume, fullscreen and keyboard control.
- HEIC photos show in the viewer. Videos that browsers can't play as they are, such as HEVC or HDR, get a playable copy; downloads are still the original file.
- PDFs show their first page and text files their first lines. Music and other files have their own drawn tiles.
- "Delete my account" in Settings removes your account with its files, collections, share links and API keys. Administrators are still removed from the Users section.
- The API can change your own username, email and password, and delete your account.
- Demo mode turns an installation into a public, view-only demo. There is a [live one](https://pixb-demo.vulptik.dev) to try.

### Fixed

- Rate limits read the visitor's address from the trusted end of `X-Forwarded-For`. New `TRUSTED_PROXIES` setting for public proxies.
- Password reset and administrator recovery ask for the same password rules as everywhere else.
- Generated passwords use the browser's secure random generator.
- Video previews keep the video's own shape, and photo previews are turned the way the photo was taken. Existing ones are made again after the upgrade.
- Markdown files sent without a type are saved as text.
- A failed request shows a readable message instead of a missing translation key.

### Changed

- Photos and videos are sorted by the date they were taken, when the file has one.
- Passwords can contain spaces, accents and any alphabet, and the rules fit on one line that ticks as you type.
- The language menu lists languages by their full name.
- Settings keep what administrators change for everyone under "Administration", and "Instance" is now "Server".
- The storage liquid behind the "Add files" button moves on its own and reacts to the mouse, presses and dragged files.
- The app image runs on Wolfi instead of Debian, with a custom FFmpeg 9.1 build, and is about 50 MB smaller.
- Node.js 26.15.1 and other dependency updates, including Next.js.

### Docs

- Your account in the API, demo mode and trusted proxies.

## [1.3.0](https://github.com/Vulptik/pixb/releases/tag/v1.3.0) - 2026-12-13

PixB 1.3.0 runs on 64-bit ARM, shares whole collections by link, installs more cleanly as an app and ships a smaller image. The database update runs on its own when the app starts.

### Added

- Images for 64-bit ARM (`linux/arm64`), such as a Raspberry Pi 4 or 5 with a 64-bit system. The same tags work on both architectures.
- Collection sharing: share a whole collection with a single link, optionally protected by a password, with an expiration date, and with or without download buttons. When you stop sharing, the old link stops working; sharing again creates a new one.
- Collections can have a description and a cover, chosen with "Set as cover" on any of their files. A shared collection link pasted into a chat or social app shows the collection's name, description and a preview image.
- When the server can't be reached, PixB shows its own page instead of the browser's error. Only that page is stored on the device, never your files or library.

### Fixed

- Passkey sign-in sends less data to the browser.
- The orphan file scan pages through the library, so large libraries no longer load it all at once.
- Focus returns to the right place after the two-factor setup dialog and other dialogs close, and form errors get focus as soon as they appear.
- A new collection's create form no longer reappears beside an error while the list loads.
- API key permissions show a single focus ring.

### Changed

- Hover, focus and press look the same across the interface: one crisp focus ring per control, shown on returning focus only for keyboard users.
- Installing PixB as an app has translated shortcuts and better Android and iPhone icons.
- The app image runs on Debian slim with only the Node binary, leaves out unused Prisma tools and reinstalls current system security updates on every release.
- Dependency updates, including Next.js.

### Docs

- API pages restructured with endpoint tables and JSON examples, including collection sharing, covers and paging.
- Self-hosting pages list the Docker Hub images and their download sizes, and explain that installing as an app needs HTTPS.

## [1.2.0](https://github.com/Vulptik/pixb/releases/tag/v1.2.0) - 2026-12-07

PixB 1.2.0 installs with a single `up` command: the separate `init-config` step is gone, and the Compose file is friendlier and safer by default.

### Added

- The database image creates its password on the first start of an empty database.
- The app refuses to create new keys when the library already holds files, so a lost config volume can't silently replace them.
- `TZ` setting and optional CPU and memory limits for the app and the database.

### Fixed

- The appearance menu keeps a fixed width.

### Changed

- New installs no longer run `init-config`; `docker compose up -d --wait` creates the secrets on the first start.
- The Compose file is commented setting by setting, keeps the database on an internal network, turns on `no-new-privileges`, rotates container logs and restarts the app when the database restarts. It needs Docker Compose 2.17 or later.
- The database image is based on PostgreSQL 18.7.

### Docs

- Install and upgrade steps use a single `up` command; Compose 2.17 or later is listed in the requirements.
- Changelog for every release.

## [1.1.2](https://github.com/Vulptik/pixb/releases/tag/v1.1.2) - 2026-12-04

PixB 1.1.2 adds collection search and sorting, a system appearance option and stable API error codes, along with interface polish and fixes.

### Added

- Collection search and sorting.
- System appearance option that follows the OS theme.
- Stable `code` on every API error response.
- Housekeeping now runs inside the app container.
- `PUBLIC_URL` is validated at startup; `RECOVERY_MODE` is forwarded to the app.
- App image also published to Docker Hub as `vulptik/pixb`.
- TrueNAS catalog app.

### Fixed

- Missing share links return HTTP 404.
- Library errors return plain-text messages with per-field items.
- Backup and restore create missing parent folders for their destinations.
- Clipboard focus is restored after copying.
- Delete confirmations use consistent titles.

### Changed

- Smoother file action dialogs, sort menu, navbar dropdown and theme button feedback.
- Removed the Collections upload card.
- Dependency updates (minor and patch).

### Docs

- Self-hosting and API docs reworked and checked against a real install, with a Traefik example.
- Container housekeeping and the library error format documented.
- Project site moved to `site/` and polished for every screen size.

## [1.1.1](https://github.com/Vulptik/pixb/releases/tag/v1.1.1) - 2026-11-30

PixB 1.1.1 is a maintenance release with two hardening fixes.

### Fixed

- The health endpoint no longer exposes internal database details when the database is unreachable.
- The app addresses its database as `db.`, so a stopped database can no longer resolve through the host's search domain to another machine.

### Changed

- The upgrade rehearsal pulls missing images.

### Docs

- Self-hosting guide explains reverse-proxy read timeouts for slow uploads.

## [1.1.0](https://github.com/Vulptik/pixb/releases/tag/v1.1.0) - 2026-11-30

PixB 1.1.0 is a maintenance release focused on lighter preview generation and release tooling.

### Added

- Project website on GitHub Pages.
- Dockerfile and container linting in CI.

### Fixed

- Setup output reports whether secrets were created or kept.

### Changed

- Lower memory use while generating media previews.
- Dependency updates, including jsdom 31 and jest-dom 8.

### Docs

- Questions and feature ideas now point to GitHub Discussions.
- TrueNAS catalog guide.

## [1.0.0](https://github.com/Vulptik/pixb/releases/tag/v1.0.0) - 2026-11-26

The first public release of PixB, a quiet, self-hosted library for your files.

### Highlights

- Private libraries per account.
- Favorites and collections.
- In-browser previews.
- Revocable share links.
- Resumable uploads.
- Passkeys and two-factor sign-in.
- API with scoped keys.
- Light and dark themes.
- English and French.
