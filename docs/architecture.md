# Architecture

PixB is one Next.js app (React 19, TypeScript) with a PostgreSQL database through Prisma and files on
local disk. There's no separate API server, queue or object store: one container serves the pages,
the API and the files, and one container runs PostgreSQL.

## Where things live

| Looking for…             | Where                                                                                                                                                                   |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Pages                    | `app/(main)/` for the library, favorites, collections and settings; `app/(login)/` for sign-in, setup and password recovery; `app/(recipient)/s/` for shared-link pages |
| API endpoints            | `app/api/v1/{resource}/route.ts`, documented in the [file API](api.md)                                                                                                  |
| File delivery            | `app/raw/`, `app/dl/`, `app/thumb/`, `app/preview/`, `app/cover/`, `app/avatar/`                                                                                        |
| Resumable uploads        | `app/files/` (TUS endpoint) with `lib/server/tusServer.ts` and `lib/server/tusStorage.ts`                                                                               |
| UI components            | `components/shelf/` for the app's screens, `components/ui/` for shared pieces and motion helpers                                                                        |
| Server logic             | `lib/server/`, one module or folder per concern                                                                                                                         |
| Server actions           | `lib/actions/`                                                                                                                                                          |
| JSON shapes              | `lib/server/serializers/`                                                                                                                                               |
| Database schema          | `prisma/schema.prisma` and `prisma/migrations/`                                                                                                                         |
| Translations             | `messages/`, one file per language, with the list and locale handling in `i18n/`                                                                                        |
| Styles and motion tokens | `styles/`                                                                                                                                                               |
| Container startup        | `Dockerfile`, `docker/`                                                                                                                                                 |
| Tests                    | `tests/`, mirroring the source folders                                                                                                                                  |

## How a request flows

`proxy.ts` only tags page requests with their path; it never decides access. Each page, API route and
file route checks access itself:

- **Pages** use `lib/server/pageAuth.ts` and the `pixb_session` cookie.
- **API routes** accept that cookie or an `Authorization: Bearer` API key. Keys carry `read`,
  `write` and `delete` scopes (`lib/server/auth.ts`, `lib/server/library.ts`). Account security
  changes always need a real session, never a key.
- **File routes** serve originals and previews to their owner, or to anyone with an active share
  link. Everything else gets a 404, so private files can't be probed.

Responses go through the serializers, which turn database IDs into strings and never expose storage
paths or secrets.

## Files and previews

All paths on disk come from `lib/server/storagePaths.ts`, rooted at `STORAGE_PATH`. The web app
uploads through TUS so large files can resume; API clients can use a plain multipart
`POST /api/v1/uploads`. Once an upload is complete it's checked, saved as an original and recorded in
the `Media` table. Previews are made afterwards in `lib/server/medias/`: Sharp for images,
PDFium for a PDF's first page (in a worker thread, with a time and size limit), and a single frame
from PixB's own FFmpeg build for video (`docker/build-video-tools.sh`: only the encoders, muxers and
filters a feature needs, with x264, zimg and dav1d built in, and `ffprobe` for metadata). Videos browsers can't play as they are (HEVC, HDR, 10-bit, other containers) also get
an H.264/AAC MP4 copy for the viewer (`lib/server/medias/playback.ts`); the original stays the
download. This work runs from the `media_jobs` table (`lib/server/medias/jobs.ts`), so it survives
restarts; previews are still made on demand when missing. A failed preview or copy never touches
the original.

A Live Photo is two uploads with the same Apple ID (`lib/server/medias/livePhotos.ts`). The clip keeps
its own row, pointing at its photo with `live_photo_id`, and the photo stands for both: lists leave
clips out, a clip is in no collection and has no link, and a database trigger deletes and restores it
with its photo. Housekeeping pairs files uploaded before this existed.

Sharing is per file. Turning a link off rotates the file's public ID, so old links stop working for
good. Collections only organize files; they never grant access.

## Startup and housekeeping

In the container, `docker/entrypoint.sh` waits for PostgreSQL, checks the migration history, loads
the instance keys and applies migrations before Next.js starts. Then `instrumentation.ts` checks that
file storage is writable and starts the housekeeping schedule in `lib/server/maintenance.ts`: hourly
cleanup of expired sessions, abandoned uploads and files deleted more than 30 days ago, and a daily
storage recount.

A deleted file keeps its row with `deleted_at` set until then (`lib/server/deletedFiles.ts`). Anything
that shows files to an owner or a visitor filters on `deleted_at: null`; storage counts, backups and
the orphan scan include deleted files.

Documents are read once for search by a background job (`lib/server/medias/documentText.ts`), in a thread of
their own because uploads can be broken or huge. The words go to `media_texts`, at most 500,000
characters per file, and never leave the server; `lib/server/documentSearch.ts` looks them up.

Every file has the SHA-256 of its contents in `content_hash`, read when it is saved; housekeeping fills
it in for older files, five minutes at a time. Before an upload the browser asks which sizes are already
in the library (`lib/server/duplicates.ts`), hashes only those files, and asks the person once about the
real copies. The question lives in `components/shelf/uploads/`.

An import from Google Photos runs in the browser. `lib/import/takeout/` reads the ZIP files and matches
each photo with its details, and `components/shelf/imports/` sends the files through TUS a few at a time,
skips the ones already in the library and fills the collections. The server only receives dates and a
favorite with each upload. The tab has to stay open; adding the same ZIP files again carries on. Files from
Google Drive in the same export (`lib/import/takeout/drive.ts`) are only added when the person switches
them on, after the photos, and go into one collection. A file that doesn't say when it was taken
gets the date it last changed: from the details Google adds beside it, or else from the ZIP. Drive's trash
and its shortcuts, which are only links, are left out.

An import from Immich runs on the server (`lib/server/imports/`), one at a time, from the `imports` table,
so the browser can be closed and a restart carries on at the same page. Each file remembers the one it
came from (`source_keys`), which is how it is skipped the next time. The key is stored encrypted, only
while the import runs, and only goes to the address an administrator chose.

## Data model

Sixteen Prisma models: `User`, `Session`, `ApiKey`, `Media`, `MediaText`, `MediaJob`, `Import`,
`Collection`, `CollectionShare` and `CollectionMedia` for the library; `TotpSecret`, `RecoveryCode`,
`PasskeyCredential`, `AuthChallenge` and `PasswordReset` for sign-in; and `Setting` for instance settings. The first migration also installs the `citext` and
`pg_trgm` extensions and SQL constraints Prisma can't describe, which is why the schema is applied
with `npm run db:init` and never `prisma db push`.
