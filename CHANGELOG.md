# Changelog

All notable changes to PixB are listed here. Upgrade steps and image digests are in each [GitHub release](https://github.com/Vulptik/pixb/releases).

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
