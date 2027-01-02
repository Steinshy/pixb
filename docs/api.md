# PixB file API

Authenticate, upload and manage your library over HTTP.

## Overview

Everything lives under `/api/v1` on your `PUBLIC_URL`.

- **Auth:** `Authorization: Bearer <key>` or the session cookie. A bearer key always sets the scope, even when a cookie is also sent.
- **Types:** IDs and file sizes are JSON strings.
- **Privacy:** responses never include storage paths or saved credentials.

### Errors

Every error has an HTTP status and a JSON body with a `message` and a stable `code`. Field errors add `items`, keyed by field:

```json
{
  "message": "Invalid name",
  "code": "invalidName",
  "items": { "name": ["is invalid"] }
}
```

Match on `code`, not `message`. Library routes may return a more specific code, such as `fileTooLarge`; otherwise it follows the status:

| Status Code | code            |
| ----------- | --------------- |
| 400         | `badRequest`    |
| 401         | `unauthorized`  |
| 403         | `forbidden`     |
| 404         | `notFound`      |
| 409         | `conflict`      |
| 422         | `invalidInput`  |
| 429         | `rateLimited`   |
| 5xx         | `requestFailed` |

## API quick start

1. Create a key in Settings → API keys. Give it read and write scope, and copy it: it is shown once. [More on keys](#api-keys).
2. Send it with every request to `/api/v1` on your `PUBLIC_URL`:

   ```http
   GET https://files.example.com/api/v1/medias
   Authorization: Bearer YOUR_KEY
   ```

### Upload a file

Returns HTTP 201 with `{file, shareUrl, rawUrl}`. Uploads are private, so `shareUrl` is `null`; add `-F 'share=true'` to publish at once. File fields: [File objects](#file-objects).

```sh
curl -H 'Authorization: Bearer YOUR_KEY' \
  -F 'file=@notes.txt' https://files.example.com/api/v1/uploads
```

### Share an existing file

```sh
curl -X POST -H 'Authorization: Bearer YOUR_KEY' \
  https://files.example.com/api/v1/medias/FILE_ID/share
```

It returns the same `{file, shareUrl, rawUrl}` with `shared: true` and a real `shareUrl`. `DELETE` on the same path turns sharing off and breaks the old links.

### List your files

Up to 40 files per page; see [Paginate](#paginate) for more.

```sh
curl -H 'Authorization: Bearer YOUR_KEY' \
  'https://files.example.com/api/v1/medias?page=1'
```

```json
{ "files": […], "total": 1, "page": 1, "hasMore": false }
```

## Endpoint explorer

Every endpoint with its parameters, plus a curl command builder, is in the [endpoint explorer on the website](https://vulptik.github.io/pixb/docs/api.html#explorer). The summary below lists them all.

| Method   | Path                        | Scope   | Summary                                                                               |
| -------- | --------------------------- | ------- | ------------------------------------------------------------------------------------- |
| `GET`    | `/medias`                   | read    | List owner files; returns {files, total, page, hasMore}, up to 40 per page            |
| `GET`    | `/medias/months`            | read    | Count files per month; returns {months}, newest first                                 |
| `GET`    | `/medias/:id`               | read    | Get a file                                                                            |
| `PATCH`  | `/medias/:id`               | write   | Update a file's name or favorite flag                                                 |
| `PATCH`  | `/medias`                   | write   | Set the favorite flag or date of several files; returns {count}                       |
| `DELETE` | `/medias/:id`               | delete  | Delete; the file can be restored for 30 days                                          |
| `DELETE` | `/medias`                   | delete  | Delete several files; returns {count}                                                 |
| `POST`   | `/medias/deleted`           | delete  | Restore deleted files; returns {count}                                                |
| `DELETE` | `/medias/deleted`           | delete  | Delete deleted files for good, now; returns {count}                                   |
| `POST`   | `/medias/duplicates`        | read    | Check which files are already in the library; returns {matches}                       |
| `POST`   | `/medias/download`          | read    | Prepare a download of several files; returns {url}                                    |
| `GET`    | `/medias/download`          | read    | Download the prepared files, as a ZIP when there are several                          |
| `POST`   | `/uploads`                  | write   | Multipart upload; private by default; returns 201 {file, shareUrl, rawUrl}            |
| `POST`   | `/medias/:id/share`         | write   | Enable sharing; returns {file, shareUrl, rawUrl}; repeating returns the existing link |
| `PATCH`  | `/medias/:id/share`         | write   | Change a shared file's password or expiry                                             |
| `DELETE` | `/medias/:id/share`         | write   | Disable sharing; old links stop working                                               |
| `GET`    | `/collections`              | read    | List collections; returns {collections, total, page, hasMore}, up to 40 per page      |
| `GET`    | `/collections/:id`          | read    | Get a collection                                                                      |
| `POST`   | `/collections`              | write   | Create a collection                                                                   |
| `PATCH`  | `/collections/:id`          | write   | Edit a collection's name, description or cover                                        |
| `DELETE` | `/collections/:id`          | delete  | Remove the collection and memberships, preserving files                               |
| `GET`    | `/collections/:id/download` | read    | Download every file of a collection, as a ZIP when there are several                  |
| `POST`   | `/collections/:id/members`  | write   | Add files to a collection; idempotent, all-or-nothing                                 |
| `DELETE` | `/collections/:id/members`  | write   | Remove files from a collection; idempotent, all-or-nothing                            |
| `POST`   | `/collections/:id/order`    | write   | Move files to another place in a collection                                           |
| `DELETE` | `/collections/:id/order`    | write   | Go back to date order                                                                 |
| `POST`   | `/collections/:id/share`    | write   | Share a collection; returns {collection, shareUrl}; repeating keeps the link          |
| `PATCH`  | `/collections/:id/share`    | write   | Change a shared collection's password, expiry or downloads                            |
| `DELETE` | `/collections/:id/share`    | write   | Stop sharing a collection                                                             |
| `GET`    | `/instance`                 | admin   | Instance settings; settings.publicUrl effective, settings.publicUrlOverride saved     |
| `PATCH`  | `/instance`                 | admin   | Update instance settings; set or clear the public URL override                        |
| `POST`   | `/instance/immich`          | admin   | Check an Immich address before saving it; returns {address, version}                  |
| `GET`    | `/api_keys`                 | session | List your unexpired keys, 10 per page; the secret is never shown                      |
| `POST`   | `/api_keys`                 | session | Create a key (needs current_password); secret returned once as encoded_token (201)    |
| `DELETE` | `/api_keys/:id`             | session | Revoke a key                                                                          |
| `PATCH`  | `/user`                     | session | Change your own username or email; a new email needs current_password                 |
| `PATCH`  | `/user/password`            | session | Change your own password; signs out your other sessions                               |
| `DELETE` | `/user`                     | session | Delete your own account and everything in it; not for administrators                  |
| `GET`    | `/settings/smtp`            | admin   | SMTP settings; never includes the password                                            |
| `PUT`    | `/settings/smtp`            | admin   | Save SMTP settings                                                                    |
| `POST`   | `/settings/smtp/test`       | admin   | Send yourself a test email; stores nothing                                            |
| `GET`    | `/imports`                  | session | The address people can import from, and your import                                   |
| `POST`   | `/imports/check`            | session | Try an Immich key; stores nothing                                                     |
| `POST`   | `/imports`                  | session | Start importing from Immich; returns 201 {import}                                     |
| `DELETE` | `/imports`                  | session | Cancel your running import, or clear the result of a finished one                     |
| `POST`   | `/setup`                    | none    | Create the first administrator (only before one exists); sets the session cookie      |
| `POST`   | `/sessions`                 | none    | Sign in; sets the session cookie                                                      |
| `GET`    | `/health`                   | none    | Reports whether the app can reach its database                                        |

## Library

Your own files: list them, read one, rename or favorite it, delete it.

### List files

`GET /medias` · scope: read

| Field        | Details                                               | Description                                                             |
| ------------ | ----------------------------------------------------- | ----------------------------------------------------------------------- |
| `q`          | text                                                  | Case-insensitive; file names, and words inside documents from 3 letters |
| `type`       | `all`, `image`, `video`, `audio`, `document`, `other` | Filter by file kind                                                     |
| `order`      | `newest`, `oldest`, `added`, `custom`                 | See below                                                               |
| `favorite`   | `true`                                                | Include only favorites                                                  |
| `shared`     | `true`                                                | Only shared files                                                       |
| `deleted`    | `true`                                                | Only deleted files, left out otherwise                                  |
| `collection` | collection ID                                         | Owner collection ID                                                     |
| `from`       | `2026-12`                                             | Start at this month and go on, `newest` or `oldest` first               |
| `page`       | 1, 2, …                                               | Positive page only                                                      |

`newest` and `oldest` sort by the date taken, else the upload. `added` puts the latest upload first, and `custom` is a collection's own order.

Returns `{files, total, page, hasMore}`, 40 per page, plus `months` when files are sorted by date: how many files each month on the page has in all. `total` ignores `from`. `GET /medias/months` takes the same fields and returns `{"months": [{"month": "2026-12", "count": 12}]}`; months are in UTC. Fields combine; an unknown `type` or a `page` below 1 still returns 200.

`q` also finds PDF, Word, Excel, PowerPoint, OpenDocument and text files by the words inside them. A file found that way has a `textMatch` with the words and what surrounds them: `{"before": "…the total of ", "match": "Invoice", "after": " 2041 is due…"}`. Scanned pages are pictures, so their words are not found. New files are read in the background, usually within seconds.

### File objects

Every file has the same shape. IDs and sizes are strings.

- **Links:** full URLs in upload responses, paths on your server everywhere else.
- **Sharing:** upload and share responses add `shareUrl` and `rawUrl` as full URLs. `links.share` exists even for a private file, so check `shareUrl` to see whether it is shared. `passwordProtected` and `expiresAt` describe that link, not the file.

```json
{
  "id": "1",
  "name": "notes.txt",
  "mime": "text/plain",
  "size": "17",
  "createdAt": "2026-12-02T17:42:44.559Z",
  "kind": "document",
  "dimensions": null,
  "favorite": false,
  "shared": false,
  "passwordProtected": false,
  "expiresAt": null,
  "collections": [],
  "links": {
    "original": "/raw/…",
    "download": "/dl/…",
    "thumbnail": null,
    "poster": null,
    "preview": null,
    "live": null,
    "share": "/s/…"
  }
}
```

`dimensions` is `{ "width": 4032, "height": 3024 }` for a photo or video, as it is shown (after rotation), or `null` when unknown or not a picture.

**Live Photos:** upload the photo and its clip as two files, in any order. PixB recognizes them by the ID Apple puts in both, and from then on they are one file: the photo. `size` covers both originals, `links.live` plays the clip, and `links.download` is a ZIP with the two originals. An upload that completes a pair returns the photo. Sharing the photo shares the clip and its sound too. A file that already has its own link, or is in a shared collection without its other half, stays separate.

### Paginate

Keep requesting the next page while `hasMore` is `true`. A shell example with `jq` (to adapt):

```sh
page=1
while :; do
  body=$(curl -s -H 'Authorization: Bearer YOUR_KEY' \
    "https://files.example.com/api/v1/medias?page=$page")
  echo "$body" | jq -r '.files[].name'
  [ "$(echo "$body" | jq .hasMore)" = true ] || break
  page=$((page + 1))
done
```

### Read, update and delete a file

Work on one file by its ID:

| Endpoint               | Scope  | What it does                                                  |
| ---------------------- | ------ | ------------------------------------------------------------- |
| `GET` `/medias/:id`    | read   | Returns one file.                                             |
| `PATCH` `/medias/:id`  | write  | Updates the file.                                             |
| `PATCH` `/medias`      | write  | Sets `favorite` or `date` on the 1 to 200 files in `ids`.     |
| `DELETE` `/medias/:id` | delete | Deletes it; [restore it](#restore-deleted-files) for 30 days. |
| `DELETE` `/medias`     | delete | Deletes the 1 to 200 files listed in `ids`, the same way.     |

`GET` and `PATCH` return `{file}`; `DELETE` returns `{}`. For several files, both return `{count}`.

PATCH request:

```json
{ "name": "notes.txt", "favorite": true }
```

PATCH request for several files:

```json
{ "ids": ["41", "42"], "date": "1998-07-14" }
```

`date` is the day the library sorts by, in UTC. Each file keeps its time of day, and the original is never changed. `null` goes back to the date in the file, or its upload time.

### Restore deleted files

Deleting hides a file everywhere, share links included, and keeps it for 30 days. It still counts towards storage until then. List deleted files with `GET /medias?deleted=true`.

| Endpoint                   | Scope  | What it does                                                     |
| -------------------------- | ------ | ---------------------------------------------------------------- |
| `POST` `/medias/deleted`   | delete | Restores the files, with their collections, favorites and links. |
| `DELETE` `/medias/deleted` | delete | Deletes them for good, now.                                      |

Both take 1 to 200 IDs of deleted files and return `{count}`; IDs of other files are ignored, and 404 means none matched.

Request (`POST /medias/deleted`):

```json
{ "ids": ["12", "34"] }
```

### Find duplicates

`POST /medias/duplicates` · scope: read

Tells which files are already in the library, before uploading them. Takes 1 to 200 files, each with its `size` in bytes and optionally the SHA-256 `hash` of its contents, in lowercase hex:

```json
{
  "files": [
    { "size": 48213, "hash": "9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08" }
  ]
}
```

Returns `{matches}`, in the same order: the file with the same contents, or `null`. Without a `hash`, a match only has the same size, so hash just those files and ask again. Deleted files never match. Uploading a duplicate is still allowed.

### Download several files

| Endpoint                  | Scope | What it does                                       |
| ------------------------- | ----- | -------------------------------------------------- |
| `POST` `/medias/download` | read  | Prepares the files and returns `{url}`.            |
| `GET` `/medias/download`  | read  | Downloads them from that `url`, with the same key. |

`POST` takes 1 to 10,000 file IDs and an optional `name` for the ZIP. The `url` works for 10 minutes. One file downloads as itself; several come as a ZIP of the originals. Files that can’t be read are left out and counted in the `X-PixB-Missing-Files` header.

Request (`POST /medias/download`):

```json
{ "ids": ["12", "34", "56"], "name": "Trips" }
```

## Upload

`POST /uploads` · scope: write

Send multipart form data. Uploads are private by default. Example: see [Upload a file](#upload-a-file).

| Field             | Details | Description                                               |
| ----------------- | ------- | --------------------------------------------------------- |
| `file` (required) | file    | The file to upload                                        |
| `collection`      | string  | An owned collection ID                                    |
| `share`           | string  | Send `share=true` to publish the upload; omit for private |

Returns HTTP 201 with `{file, shareUrl, rawUrl}`.<br>
A private upload has a null `shareUrl`, and its `rawUrl` needs your key.

### Limits

- **File type:** there is no allowlist. Content validation still applies.
- **Upload size:** an administrator can set a maximum in MB (`0` for unlimited) under Settings → Server. A larger file gets HTTP 413 (below).
- **Quota:** an administrator can give each user a storage quota in GB; `0` means unlimited, the default.

```json
{ "message": "File too large", "code": "fileTooLarge" }
```

### Resumable uploads

The web app uses resumable uploads at `/files`; API clients send a normal multipart upload.

### Storage errors

A full disk returns HTTP 507 (`storageFull`) and unavailable storage returns 503 (`storageUnavailable`), both with `{message, code}`. Free space or fix the mount, then retry; see [storage errors](self-hosting.md#storage-errors) for recovery.

## Sharing

### Enable and disable sharing

All three return `{file, shareUrl, rawUrl}`; the recipient page and the raw URL are separate.

| Endpoint                     | Scope | What it does                                             |
| ---------------------------- | ----- | -------------------------------------------------------- |
| `POST` `/medias/:id/share`   | write | Enables sharing; repeating it returns the same link.     |
| `PATCH` `/medias/:id/share`  | write | Changes the password or expiry; the link stays the same. |
| `DELETE` `/medias/:id/share` | write | Disables sharing; old links stop working.                |

Disabling gives the file a new link ID, so sharing again creates new links. Collection membership never makes a file public.

```json
{
  "file": { "id": "12", "name": "notes.txt" },
  "shareUrl": "https://files.example.com/s/…",
  "rawUrl": "https://files.example.com/raw/…"
}
```

Request (`PATCH /medias/12/share`), with either field or both; `null` removes one. Returns 404 if the file is not shared:

```json
{ "password": "a quiet passphrase", "expiresAt": "2027-01-31T12:00:00Z" }
```

A password or expiry also closes `rawUrl` and the file's other direct addresses, so images embedded elsewhere stop showing. Protected and expired links preview as text only. Disabling sharing clears both.

### Who can see what

| Who                  | Sees                                                         |
| -------------------- | ------------------------------------------------------------ |
| Owner                | Everything, with a session or a read-scoped key              |
| Anyone with the link | The shared file, once they give its password if it has one   |
| Everyone else        | HTTP 404 for private files, previews and thumbnails included |

Media supports byte ranges. `/preview/:uid` serves what a browser can show: a PDF as itself, a text file as plain text, a WebP for HEIC and TIFF images, and for a video its playable H.264 copy, or the original until one exists. For videos, the `X-PixB-Playback` header says which: `ready`, `pending` (with `X-PixB-Playback-Progress` in percent once known) or `original`.

## Collections

A collection groups files without moving them. Deleting it keeps the files.

| Endpoint                          | Scope  | What it does                                                            |
| --------------------------------- | ------ | ----------------------------------------------------------------------- |
| `GET` `/collections`              | read   | Lists collections, 40 per page.                                         |
| `GET` `/collections/:id`          | read   | Returns one collection.                                                 |
| `POST` `/collections`             | write  | Creates one with a name.                                                |
| `PATCH` `/collections/:id`        | write  | Renames it, or changes its description or cover.                        |
| `DELETE` `/collections/:id`       | delete | Deletes it; files stay.                                                 |
| `GET` `/collections/:id/download` | read   | Downloads all its files, like [several files](#download-several-files). |

`GET /collections` takes `q`, `order` and `page`, like [List files](#list-files). `deletedFiles` counts your deleted files that can still be restored.

```json
{
  "collections": [
    { "id": "7", "name": "Trips", "count": 24, "coverMediaId": "12", "shared": false }
  ],
  "total": 1,
  "page": 1,
  "hasMore": false,
  "deletedFiles": 0
}
```

### Cover

`PATCH /collections/:id` (write scope)

`coverMediaId` takes the ID of an image or video in the collection, or `null` to return to the automatic cover; anything else returns 422. Removing that file from the collection, or deleting it, clears the cover.

```json
{ "coverMediaId": "12" }
```

A shared collection link previews its cover when pasted into a chat, or else its first image, or else its first video. Password-protected and expired links preview as text only.

### Change members

Both take 1 to 200 file IDs. You must own the collection and every file.

| Endpoint                            | Scope | What it does                                                      |
| ----------------------------------- | ----- | ----------------------------------------------------------------- |
| `POST` `/collections/:id/members`   | write | Adds the files to the collection; ones already in it are skipped. |
| `DELETE` `/collections/:id/members` | write | Takes the files out of the collection; they stay in your library. |

Both return `{}`. Repeating a request changes nothing more; a mixed-owner request changes nothing at all.

Request (`POST /collections/7/members`):

```json
{ "ids": ["12", "34", "56"] }
```

### Arrange a collection

A collection is newest first until you arrange it. From then on, `GET /medias?collection=:id` and the shared page use your order, unless the request asks for another `order`. Its reply says `arranged: true`. New files go last.

| Endpoint                          | Scope | What it does                                                  |
| --------------------------------- | ----- | ------------------------------------------------------------- |
| `POST` `/collections/:id/order`   | write | Moves 1 to 200 files, which keep the order you list them in.  |
| `DELETE` `/collections/:id/order` | write | Forgets your order: the collection is newest first once more. |

Both return `{}`. A move takes either `before`, the ID of the file to put them in front of, or `to`, which is `start` or `end`. If one of the files isn't in the collection, nothing moves and you get 404.

Request (`POST /collections/7/order`):

```json
{ "ids": ["34", "12"], "before": "56" }
```

### Share a collection

| Endpoint                          | Scope | What it does                                         |
| --------------------------------- | ----- | ---------------------------------------------------- |
| `POST` `/collections/:id/share`   | write | Enables sharing; repeating it returns the same link. |
| `PATCH` `/collections/:id/share`  | write | Changes the password, expiry or downloads.           |
| `DELETE` `/collections/:id/share` | write | Disables sharing; the old link stops working.        |

All three return `{collection, shareUrl}`; `shareUrl` is `null` after `DELETE`. `PATCH` takes any of `password`, `expiresAt` and `allowDownload`, and returns 404 if the collection is not shared.

Request (`PATCH /collections/7/share`):

```json
{ "password": "a long passphrase", "expiresAt": "2027-01-31T00:00:00Z", "allowDownload": false }
```

Response (shortened):

```json
{
  "collection": { "id": "7", "name": "Trips", "shared": true, "passwordProtected": true },
  "shareUrl": "https://files.example.com/c/…"
}
```

## Account and instance

These routes need a signed-in session; an API key, even an administrator’s, gets HTTP 401.

| Area           | Routes                                                   | Who            |
| -------------- | -------------------------------------------------------- | -------------- |
| Account        | Profile, sessions, passkeys, TOTP, recovery, `/api_keys` | Any user       |
| Administration | `/instance`, users, `/settings/smtp`                     | Administrators |

```json
{ "message": "Unauthorized", "code": "unauthorized" }
```

### Your account

The `PATCH` endpoints return your user, the same as `GET /user`; `DELETE` returns `{}`. A name or email in use gives HTTP 422 with `has already been taken`. A new email or password, or deleting the account, needs `current_password`: HTTP 403 when it is wrong, and five tries per account every 15 minutes, shared by all three, adding a passkey and creating an API key.

| Endpoint                 | What it does                                                                                                                                              |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PATCH` `/user`          | Changes `user.username` or `user.email`; empty fields are kept. A new email also needs `current_password`.                                                |
| `PATCH` `/user/password` | Needs `current_password`, `password` and `password_confirmation`. Signs out your other sessions.                                                          |
| `DELETE` `/user`         | Needs `current_password`. Deletes your account, files, collections and share links for good. HTTP 403 for administrators, who are removed by another one. |

Request (`PATCH /user/password`):

```json
{
  "current_password": "OLD_PASSWORD",
  "password": "NEW_PASSWORD",
  "password_confirmation": "NEW_PASSWORD"
}
```

### Instance settings

Both return the fields below, wrapped in `{settings}`.

| Endpoint            | Scope | What it does                           |
| ------------------- | ----- | -------------------------------------- |
| `GET` `/instance`   | admin | Reads the settings.                    |
| `PATCH` `/instance` | admin | Changes the addresses or upload limit. |

| Field                        | Details | Description                                                                                                                                                                                                                                            |
| ---------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `settings.publicUrl`         | string  | The address in use. Set a plain origin, or empty to clear.                                                                                                                                                                                             |
| `settings.publicUrlOverride` | string  | The saved override, empty when inherited; read-only                                                                                                                                                                                                    |
| `settings.installationUrl`   | string  | `PUBLIC_URL` from `.env`; read-only                                                                                                                                                                                                                    |
| `settings.maxUploadSize`     | number  | Whole MB; `0` for unlimited                                                                                                                                                                                                                            |
| `settings.immichUrl`         | string  | The Immich server people can import from, or empty. Changing it stops running imports. Without `http://` or `https://`, a home address such as `nas:2283` gets `http://`, any other `https://`. A new address is saved only when Immich answers there. |

PATCH request:

```json
{
  "settings": {
    "publicUrl": "https://files.example.com",
    "maxUploadSize": 0,
    "immichUrl": "https://immich.example.com"
  }
}
```

`POST /instance/immich` · scope: admin

Checks an Immich address without saving it. Send `{"address": "nas:2283"}`:

```json
{
  "address": "http://nas:2283",
  "version": "3.1.0"
}
```

This check and `PATCH` answer 422 with one of these `code` values when the address can't be used:

| Code                 | Meaning                                   |
| -------------------- | ----------------------------------------- |
| `invalidAddress`     | Not a full server address                 |
| `unreachable`        | No Immich answered there within 5 seconds |
| `unsupportedVersion` | Immich runs a version PixB can't use      |

Which address PixB uses, in order:

1. The stored override.
2. The installation `PUBLIC_URL`.
3. The request origin, for ordinary links only.

### SMTP settings

`GET /settings/smtp` · scope: admin

| Field        | Details | Description                        |
| ------------ | ------- | ---------------------------------- |
| `host`       | string  | Empty when unset                   |
| `port`       | number  | 587 when unset                     |
| `user`       | string  | Sign-in username                   |
| `from`       | string  | Sender address on emails           |
| `secure`     | boolean | TLS from the first byte (port 465) |
| `configured` | boolean | `true` once a host is saved        |

The password is never returned.

`PUT /settings/smtp` · scope: admin

| Field    | Details | Description                                     |
| -------- | ------- | ----------------------------------------------- |
| `host`   | string  | Mail server hostname                            |
| `port`   | number  | 587 if empty                                    |
| `user`   | string  | Sign-in username                                |
| `pass`   | string  | Leave out to keep the saved password; see below |
| `from`   | string  | Sender address on emails                        |
| `secure` | boolean | TLS from the first byte (port 465)              |

It answers `{"message":"SMTP settings saved."}`. The saved password is kept for its own `host` only: with another one and a `user`, leaving `pass` out is a 422. With a `host`, `from` has to be an email address, or be empty with an email address as `user`; anything else is a 422.

`POST /settings/smtp/test` · scope: admin

Takes the same fields as `PUT`, stores nothing and mails your own account. It answers `{"email":"you@example.com"}`, or a 422 with the code `mailFailed`: `items.problem` is `auth`, `certificate`, `tls`, `unreachable` or `refused`, and `items.detail` has the mail server’s own words when it gave any.

### Import from Immich

A one-time import that the server carries out by itself, one per person at a time. An administrator sets the Immich address first (`settings.immichUrl`).

| Endpoint                | What it does                                                                                                  |
| ----------------------- | ------------------------------------------------------------------------------------------------------------- |
| `GET` `/imports`        | Returns `{immichUrl, import}`. `import` is your running or last one, or `null`.                               |
| `POST` `/imports/check` | Returns what a key gives access to: `{version, albums, bytesUsed}`. `bytesUsed` can be `null`.                |
| `POST` `/imports`       | Starts one and returns `{import}` with HTTP 201, or HTTP 409 `importRunning`. The key is erased when it ends. |
| `DELETE` `/imports`     | Cancels a running import, or clears a finished one. Files already added stay. Returns the same as `GET`.      |

Both `POST` requests take the source and a key, and allow 10 tries per person every 15 minutes:

```json
{ "source": "immich", "key": "YOUR_IMMICH_KEY" }
```

The key needs `asset.read`, `asset.download`, `album.read` and `user.read`. A key or server that can't be used gives HTTP 422 with `keyRefused`, `permissionMissing` (its name is in `items.permission`), `unsupportedVersion` (2 to 4 work) or `unreachable`.

`import`:

```json
{
  "source": "immich",
  "state": "running",
  "phase": "files",
  "waiting": null,
  "counts": { "total": 9812, "added": 3204, "existing": 22, "failed": 1 },
  "problems": [{ "name": "IMG_2210.mov", "reason": "tooLarge" }],
  "error": null,
  "missingBytes": 0,
  "unsettled": false,
  "startedAt": "2026-12-24T10:00:00.000Z"
}
```

| Field          | Values                                                                                                          |
| -------------- | --------------------------------------------------------------------------------------------------------------- |
| `state`        | `running`, `done`, `failed` or `cancelled`                                                                      |
| `phase`        | `counting`, `files` or `albums`                                                                                 |
| `waiting`      | `turn` while another import goes first, `retry` after a failed try, else `null`                                 |
| `problems`     | The first 100 files, then albums, each with a reason: `unavailable`, `tooLarge`, `refused` or `albumIncomplete` |
| `error`        | Why it failed: a code above, `addressChanged`, `quotaExceeded`, `storageFull` or `interrupted`                  |
| `missingBytes` | How much room was lacking after `quotaExceeded`                                                                 |
| `unsettled`    | `true` when Immich kept changing until the end, so some files may be missing                                    |

## API keys

Create keys under Settings → API keys or over the API with a session. Copy the secret right away: it is shown only once.

### Create a key

`POST /api_keys` · scope: session

| Field                         | Details  | Description                                                             |
| ----------------------------- | -------- | ----------------------------------------------------------------------- |
| `name` (required)             | string   | Up to 20 characters                                                     |
| `description`                 | string   | Up to 80 characters                                                     |
| `expiration` (required)       | number   | Key lifetime: `0` 1 day, `1` 1 week, `2` 30 days, `3` 1 year, `4` never |
| `scopes` (required)           | string[] | Any of `read`, `write`, `delete`                                        |
| `current_password` (required) | string   | Your account password, next to `api_key`, not inside it                 |

```json
{
  "api_key": {
    "name": "backup",
    "expiration": 1,
    "scopes": ["read"]
  },
  "current_password": "YOUR_PASSWORD"
}
```

Response (HTTP 201):

```json
{ "encoded_token": "…" }
```

A wrong password is an HTTP 403; the five tries per account every 15 minutes are shared with [account changes](#your-account).

### List and revoke

| Endpoint                 | Scope   | What it does                                                 |
| ------------------------ | ------- | ------------------------------------------------------------ |
| `GET` `/api_keys`        | session | Lists active keys, 10 per page; filter by name with `query`. |
| `DELETE` `/api_keys/:id` | session | Revokes a key.                                               |

Resetting a password by email, recovering the account, or an administrator setting a new one ends all its keys. Changing your own password keeps them.

### Scopes

| Scope  | Allows                                                                                                                   |
| ------ | ------------------------------------------------------------------------------------------------------------------------ |
| read   | List and read files and collections; read originals and downloads of your own files.                                     |
| write  | Upload, rename and favorite files, enable and disable sharing, create and rename collections, change collection members. |
| delete | Delete files and collections.                                                                                            |

A key without the scope an endpoint needs gets `403` with `forbidden`.

## Setup, sign-in and health

### Set up the first administrator

`POST /api/v1/setup`

For scripted installs. It works only while no administrator exists, and signs you in with the session cookie.

| Field                                    | Details | Description                                                   |
| ---------------------------------------- | ------- | ------------------------------------------------------------- |
| `admin.username` (required)              | string  | 3 to 14 letters, digits or `_`                                |
| `admin.email` (required)                 | string  | A valid email address                                         |
| `admin.password` (required)              | string  | 8+ characters with upper and lower case, a digit and a symbol |
| `admin.password_confirmation` (required) | string  | The same password again                                       |
| `settings.public_url`                    | string  | Saved as the custom address                                   |

- **Success:** HTTP 201 with `{token, expires_at}`.
- **Already set up:** HTTP 409, `Setup already completed.`
- **Limit:** 10 attempts per 15 minutes per address.

`setup.json`:

```json
{
  "admin": {
    "username": "admin",
    "email": "you@example.com",
    "password": "YOUR_PASSWORD",
    "password_confirmation": "YOUR_PASSWORD"
  }
}
```

```sh
curl -c cookies.txt https://files.example.com/api/v1/setup \
  -H 'Content-Type: application/json' \
  -d @setup.json
```

### Sign in

`POST /api/v1/sessions`

Signs in and sets the session cookie.

| Field                      | Details | Description          |
| -------------------------- | ------- | -------------------- |
| `user.login` (required)    | string  | Username or email    |
| `user.password` (required) | string  | The account password |

```sh
curl -c cookies.txt https://files.example.com/api/v1/sessions \
  -H 'Content-Type: application/json' \
  -d '{"user":{"login":"admin","password":"YOUR_PASSWORD"}}'
```

The response also carries the session as `token`, with its `expires_at`. It lasts 7 days.

### Health

`GET /api/health`

No authentication needed. It reports whether the app can reach its database.

| Status | When          | Body                                       |
| ------ | ------------- | ------------------------------------------ |
| `200`  | Healthy       | `{"status":"ok","db":"up","latency_ms":2}` |
| `500`  | Database down | `{"status":"error","db":"down"}`           |

`/api/v1/health` also adds `"message":"Database unavailable"` when down.
