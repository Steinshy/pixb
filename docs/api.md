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

| Method   | Path                       | Scope   | Summary                                                                               |
| -------- | -------------------------- | ------- | ------------------------------------------------------------------------------------- |
| `GET`    | `/medias`                  | read    | List owner files; returns {files, total, page, hasMore}, up to 40 per page            |
| `GET`    | `/medias/:id`              | read    | Get a file                                                                            |
| `PATCH`  | `/medias/:id`              | write   | Update a file's name or favorite flag                                                 |
| `DELETE` | `/medias/:id`              | delete  | Remove original, generated derivatives and memberships; no recycle bin                |
| `POST`   | `/uploads`                 | write   | Multipart upload; private by default; returns 201 {file, shareUrl, rawUrl}            |
| `POST`   | `/medias/:id/share`        | write   | Enable sharing; returns {file, shareUrl, rawUrl}; repeating returns the existing link |
| `DELETE` | `/medias/:id/share`        | write   | Disable sharing; old links stop working                                               |
| `GET`    | `/collections`             | read    | List collections; returns {collections, total, page, hasMore}, up to 40 per page      |
| `GET`    | `/collections/:id`         | read    | Get a collection                                                                      |
| `POST`   | `/collections`             | write   | Create a collection                                                                   |
| `PATCH`  | `/collections/:id`         | write   | Edit a collection's name, description or cover                                        |
| `DELETE` | `/collections/:id`         | delete  | Remove the collection and memberships, preserving files                               |
| `POST`   | `/collections/:id/members` | write   | Add files to a collection; idempotent, all-or-nothing                                 |
| `DELETE` | `/collections/:id/members` | write   | Remove files from a collection; idempotent, all-or-nothing                            |
| `GET`    | `/instance`                | admin   | Instance settings; settings.publicUrl effective, settings.publicUrlOverride saved     |
| `PATCH`  | `/instance`                | admin   | Update instance settings; set or clear the public URL override                        |
| `GET`    | `/api_keys`                | session | List your unexpired keys, 10 per page; the secret is never shown                      |
| `POST`   | `/api_keys`                | session | Create a key; the secret is returned once as encoded_token (HTTP 201)                 |
| `DELETE` | `/api_keys/:id`            | session | Revoke a key                                                                          |
| `GET`    | `/settings/smtp`           | admin   | SMTP settings; never includes the password                                            |
| `PUT`    | `/settings/smtp`           | admin   | Save SMTP settings                                                                    |
| `POST`   | `/setup`                   | none    | Create the first administrator (only before one exists); sets the session cookie      |
| `POST`   | `/sessions`                | none    | Sign in; sets the session cookie                                                      |
| `GET`    | `/health`                  | none    | Reports whether the app can reach its database                                        |

## Library

Your own files: list them, read one, rename or favorite it, delete it.

### List files

`GET /medias` · scope: read

Returns `{files, total, page, hasMore}`, up to 40 owner files per page. Query fields combine, and an unknown `type` or a `page` below 1 still returns HTTP 200.

| Field        | Details                                               | Description                                |
| ------------ | ----------------------------------------------------- | ------------------------------------------ |
| `q`          | text                                                  | Case-insensitive filename search           |
| `type`       | `all`, `image`, `video`, `audio`, `document`, `other` |                                            |
| `order`      | `newest` (default), `oldest`                          |                                            |
| `favorite`   | `true`                                                | Include only favorites                     |
| `shared`     | `true`                                                | Include only files with active share links |
| `collection` | collection ID                                         | Owner collection ID                        |
| `page`       | 1, 2, …                                               | Positive page number, starting at 1        |

### File objects

Every file has the same shape. IDs and sizes are strings.

- **Links:** full URLs in upload responses, paths on your server everywhere else.
- **Sharing:** upload and share responses add `shareUrl` and `rawUrl` as full URLs. `links.share` exists even for a private file, so check `shareUrl` to see whether it is shared.

```json
{
  "id": "1",
  "name": "notes.txt",
  "mime": "text/plain",
  "size": "17",
  "createdAt": "2026-12-02T17:42:44.559Z",
  "kind": "document",
  "favorite": false,
  "shared": false,
  "collections": [],
  "links": {
    "original": "/raw/…",
    "download": "/dl/…",
    "thumbnail": null,
    "poster": null,
    "preview": null,
    "share": "/s/…"
  }
}
```

### Paginate

Keep requesting the next page while `hasMore` is `true`. A shell example with `jq` (to adapt):

```sh
page=1
while :; do
  body=$(curl -s -H 'Authorization: Bearer YOUR_KEY' "https://files.example.com/api/v1/medias?page=$page")
  echo "$body" | jq -r '.files[].name'
  [ "$(echo "$body" | jq .hasMore)" = true ] || break
  page=$((page + 1))
done
```

### Read, update and delete a file

Work on one file by its ID:

| Endpoint               | Scope  | What it does                                                                          |
| ---------------------- | ------ | ------------------------------------------------------------------------------------- |
| `GET` `/medias/:id`    | read   | Returns one file.                                                                     |
| `PATCH` `/medias/:id`  | write  | Updates the file. Accepts `{name?, favorite?}`.                                       |
| `DELETE` `/medias/:id` | delete | Removes the original, generated derivatives and memberships. There is no recycle bin. |

## Upload

`POST /uploads` · scope: write

Send multipart form data. Uploads are private by default. Example: see [Upload a file](#upload-a-file).

| Field             | Details | Description                                               |
| ----------------- | ------- | --------------------------------------------------------- |
| `file` (required) | file    | The file to upload                                        |
| `collection`      | string  | An owned collection ID                                    |
| `share`           | string  | Send `share=true` to publish the upload; omit for private |

> **Success returns HTTP 201 with `{file, shareUrl, rawUrl}`.** `shareUrl` is null for a private upload, and `rawUrl` still needs owner authentication until sharing is enabled, so don’t treat it as a public link.

### Limits

- **File type:** there is no allowlist. Content validation still applies.
- **Upload size:** an administrator can set a maximum in MB (`0` for unlimited) under Settings → Instance → Advanced. A larger file gets HTTP 413 (below).
- **Quota:** an administrator can give each user a storage quota in GB; `0` means unlimited, the default.

```json
{ "message": "File too large", "code": "fileTooLarge" }
```

### Resumable uploads

The web app uses resumable uploads at `/files`; API clients send a normal multipart upload.

### Storage errors

A full disk returns HTTP 507 (`storageFull`) and unavailable storage returns 503 (`storageUnavailable`), both with `{message, code}`. Free space or fix the mount, then retry; see [storage errors](self-hosting.md#storage-errors) for recovery.

## Sharing

### Enable sharing

`POST /medias/:id/share` · scope: write

Enables sharing and returns `{file, shareUrl, rawUrl}`. Repeating it returns the existing link. The recipient page and the raw URL are separate.

### Disable sharing

`DELETE /medias/:id/share` · scope: write

Disables sharing and gives the file a new link ID, so old links stop working; sharing again creates new links. Collection membership has no influence on public access.

### Who can see what

- **Private files:** asset requests by non-owners return 404. That covers metadata, originals, downloads, thumbnails, video posters and PDF previews.
- **Owners** can authenticate asset reads with a session or a read-scoped key.
- **Media** responses support byte ranges.
- **Previews:** `/preview/:uid` works for PDFs only.

## Collections

Group files without moving them. Deleting a collection never deletes its files.

| Endpoint                            | Scope  | What it does                                  |
| ----------------------------------- | ------ | --------------------------------------------- |
| `GET` `/collections`                | read   | Lists collections, 40 per page.               |
| `GET` `/collections/:id`            | read   | Returns one collection.                       |
| `POST` `/collections`               | write  | Creates one from `{name}`.                    |
| `PATCH` `/collections/:id`          | write  | Edits `{name?, description?, coverMediaId?}`. |
| `DELETE` `/collections/:id`         | delete | Deletes it; files stay.                       |
| `POST` `/collections/:id/members`   | write  | Adds files.                                   |
| `DELETE` `/collections/:id/members` | write  | Removes files.                                |

`GET /collections` takes `q`, `order` and `page` like `GET /medias`; request the next page while `hasMore` is `true`.

### Cover

`PATCH /collections/:id` (write scope)

`coverMediaId` takes the ID of an image or video in the collection, or `null` to return to the automatic cover; anything else returns 422. Removing that file from the collection, or deleting it, clears the cover.

A shared collection link previews its cover when pasted into a chat, or else its newest image, or else its newest video. Password-protected and expired links preview as text only.

### Change members

Both member endpoints take 1 to 200 file IDs:

```json
{ "ids": ["12", "34"] }
```

- **Idempotent:** repeating a request changes nothing more.
- **Ownership:** the collection and every selected file must belong to the authenticated user.
- **All or nothing:** a mixed-owner request fails without applying partial changes.

## Account and instance

These need a signed-in session, not a scoped key.

- **Account:** profile, sessions, passkeys, TOTP, recovery and `/api_keys`.
- **Administration:** `/instance`, user administration and `/settings/smtp` need an administrator signed in with a session. An API key, even an administrator’s, gets `401`.

An API key on these routes gets HTTP 401:

```json
{ "message": "Unauthorized", "code": "unauthorized" }
```

### Instance settings

`GET /instance` · scope: admin

| Field                        | Details | Description                                              |
| ---------------------------- | ------- | -------------------------------------------------------- |
| `settings.publicUrl`         | string  | The effective address                                    |
| `settings.publicUrlOverride` | string  | The saved override, empty when inherited; read-only here |
| `settings.installationUrl`   | string  | `PUBLIC_URL` from `.env`                                 |
| `settings.maxUploadSize`     | number  | Whole MB; `0` for unlimited                              |

`PATCH /instance` · scope: admin

| Field                    | Details | Description                                                                           |
| ------------------------ | ------- | ------------------------------------------------------------------------------------- |
| `settings.publicUrl`     | string  | A plain origin, or an empty string to clear the override. A path is refused with 422. |
| `settings.maxUploadSize` | number  | Whole MB; `0` for unlimited                                                           |

Which address PixB uses, in order:

1. The stored override.
2. The installation `PUBLIC_URL`.
3. The request origin, for ordinary links only.

### SMTP settings

`GET /settings/smtp` · scope: admin

| Field        | Details | Description                 |
| ------------ | ------- | --------------------------- |
| `host`       | string  | Empty when unset            |
| `port`       | number  | 587 when unset              |
| `user`       | string  |                             |
| `from`       | string  |                             |
| `secure`     | boolean |                             |
| `configured` | boolean | `true` once a host is saved |

The password is never returned.

`PUT /settings/smtp` · scope: admin

| Field    | Details | Description                          |
| -------- | ------- | ------------------------------------ |
| `host`   | string  |                                      |
| `port`   | number  | 587 if empty                         |
| `user`   | string  |                                      |
| `pass`   | string  | Leave out to keep the saved password |
| `from`   | string  |                                      |
| `secure` | boolean |                                      |

It answers `{"message":"SMTP settings saved."}`.

## API keys

Create keys under Settings → API keys or over the API with a session. Copy the secret right away: it is shown only once.

### Create a key

`POST /api_keys` · scope: session

| Field                   | Details  | Description                                                                     |
| ----------------------- | -------- | ------------------------------------------------------------------------------- |
| `name` (required)       | string   | Up to 20 characters                                                             |
| `description`           | string   | Up to 80 characters                                                             |
| `expiration` (required) | number   | `0` is 1 day, `1` is 7 days, `2` is 30 days, `3` is 365 days, `4` never expires |
| `scopes` (required)     | string[] | Any of `read`, `write`, `delete`                                                |

```json
{ "api_key": { "name": "backup", "expiration": 1, "scopes": ["read"] } }
```

Response (HTTP 201):

```json
{ "encoded_token": "…" }
```

### List and revoke

| Endpoint                 | Scope   | What it does                                                 |
| ------------------------ | ------- | ------------------------------------------------------------ |
| `GET` `/api_keys`        | session | Lists active keys, 10 per page; filter by name with `query`. |
| `DELETE` `/api_keys/:id` | session | Revokes a key.                                               |

### Scopes

A key without the scope an endpoint needs gets `403` with `forbidden`.

| Scope  | Allows                                                                                                                   |
| ------ | ------------------------------------------------------------------------------------------------------------------------ |
| read   | List and read files and collections; read originals and downloads of your own files.                                     |
| write  | Upload, rename and favorite files, enable and disable sharing, create and rename collections, change collection members. |
| delete | Delete files and collections.                                                                                            |

## Setup, sign-in and health

### Set up the first administrator

`POST /api/v1/setup`

For scripted installs. It works only while no administrator exists, and signs you in with the session cookie.

| Field                                    | Details | Description                 |
| ---------------------------------------- | ------- | --------------------------- |
| `admin.username` (required)              | string  |                             |
| `admin.email` (required)                 | string  |                             |
| `admin.password` (required)              | string  |                             |
| `admin.password_confirmation` (required) | string  |                             |
| `settings.public_url`                    | string  | Saved as the custom address |

- **Success:** HTTP 201 with `{token, expires_at}`.
- **Already set up:** HTTP 409, `Setup already completed.`
- **Limit:** 10 attempts per 15 minutes per address.

```sh
curl -c cookies.txt -H 'Content-Type: application/json' \
  -d '{"admin":{"username":"admin","email":"you@example.com","password":"YOUR_PASSWORD","password_confirmation":"YOUR_PASSWORD"}}' \
  https://files.example.com/api/v1/setup
```

### Sign in

`POST /api/v1/sessions`

Signs in and sets the session cookie.

| Field                      | Details | Description       |
| -------------------------- | ------- | ----------------- |
| `user.login` (required)    | string  | Username or email |
| `user.password` (required) | string  |                   |

```sh
curl -c cookies.txt -H 'Content-Type: application/json' \
  -d '{"user":{"login":"admin","password":"YOUR_PASSWORD"}}' \
  https://files.example.com/api/v1/sessions
```

### Health

`GET /api/health`

No authentication needed. It reports whether the app can reach its database.

| Status | When          | Body                                       |
| ------ | ------------- | ------------------------------------------ |
| `200`  | Healthy       | `{"status":"ok","db":"up","latency_ms":2}` |
| `500`  | Database down | `{"status":"error","db":"down"}`           |

`/api/v1/health` also adds `"message":"Database unavailable"` when down.
