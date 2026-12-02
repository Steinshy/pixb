# PixB file API

## Overview

Base: `/api/v1`. Authenticate using `Authorization: Bearer <key>` or an application session cookie. A supplied bearer key always determines API scope, even when a session cookie also exists. IDs and file sizes are JSON strings. Responses never expose physical storage paths or saved credentials. Errors have an HTTP status and a JSON body with a `message` and a stable `code`, for example `{"message":"Unauthorized","code":"unauthorized"}`; validation errors also carry `items`. Match on `code`: on library routes (files, uploads, sharing, collections) it is specific and `message` repeats it (for example `fileTooLarge`), while on other routes `message` is readable text that may change and `code` is the one for the HTTP status: `badRequest` (400), `unauthorized` (401), `forbidden` (403), `notFound` (404), `conflict` (409), `invalidInput` (422), `rateLimited` (429) and `requestFailed` (5xx). Releases up to 1.1.1 return no `code` on routes outside the library.

## API quick start

1. Create a key in Settings → API keys. Give it read and write scope, and copy it: it is shown once. [More on keys](#api-keys).
2. Send it as `Authorization: Bearer YOUR_KEY` to `/api/v1` on your `PUBLIC_URL`.

### Upload a file

```sh
curl -H 'Authorization: Bearer YOUR_KEY' \
  -F 'file=@notes.txt' \
  https://files.example.com/api/v1/uploads
```

It returns HTTP 201. Uploads are private, so `shareUrl` is `null`:

```json
{
  "file": {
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
      "original": "https://files.example.com/raw/AbC…xyz.txt",
      "download": "https://files.example.com/dl/AbC…xyz.txt",
      "thumbnail": null,
      "poster": null,
      "preview": null,
      "share": "https://files.example.com/s/AbC…xyz.txt"
    }
  },
  "shareUrl": null,
  "rawUrl": "https://files.example.com/raw/AbC…xyz.txt"
}
```

Add `-F 'share=true'` to publish it at once.

### Share an existing file

```sh
curl -X POST -H 'Authorization: Bearer YOUR_KEY' \
  https://files.example.com/api/v1/medias/FILE_ID/share
```

It returns the same `{file, shareUrl, rawUrl}` with `shared: true` and a real `shareUrl`. `DELETE` on the same path turns sharing off and breaks the old links.

### List your files

```sh
curl -H 'Authorization: Bearer YOUR_KEY' \
  'https://files.example.com/api/v1/medias?page=1'
```

It returns `{"files":[…],"total":1,"page":1,"hasMore":false}`, up to 40 files per page. See [Paginate](#paginate) for more than one page.

IDs and sizes are strings. Errors carry a `message` field; see the [overview](#overview) for their format.

## Library

`GET /medias` requires read scope and returns `{files, total, page, hasMore}`. Pages contain up to 40 owner files. Optional query fields combine on the server:

| Field        | Values                                                |
| ------------ | ----------------------------------------------------- |
| `q`          | Case-insensitive filename search                      |
| `type`       | `all`, `image`, `video`, `audio`, `document`, `other` |
| `order`      | `newest` (default), `oldest`                          |
| `favorite`   | `true` to include only favorites                      |
| `shared`     | `true` to include only files with active share links  |
| `collection` | Owner collection ID                                   |
| `page`       | Positive page number, starting at 1                   |

An unknown `type` or a `page` below 1 is not rejected: the request still succeeds with HTTP 200.

### File objects

Every file is returned in the same shape (IDs and sizes are strings):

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

In list, get and update responses `links` are paths on your server (add your address in front); in upload and share responses they are full URLs. `links.share` is filled in even for a private file, but it only works once sharing is enabled: use `shareUrl` to tell whether a file is shared.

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

`GET /medias/:id` requires read. `PATCH /medias/:id` requires write and accepts `{name?, favorite?}`. `DELETE /medias/:id` requires delete and removes the original, generated derivatives, and memberships. There is no recycle bin.

## Upload

`POST /uploads` requires write scope. Send multipart form data containing `file`, optionally `collection` (an owned collection ID). Uploads are private by default. Optional per-user quotas, content validation, and upload-size limits are enforced. There is no file-type allowlist. An administrator can set a maximum upload size (in MB, `0` for unlimited) under Settings → Instance → Advanced; a larger file is refused with HTTP 413 and `{"message":"fileTooLarge","code":"fileTooLarge"}`.

New users, including the first administrator, have no per-user limit by default. In user create/update requests, `quota` is a non-negative whole number in GB; `0` means no per-user limit. Omitting it on create uses `0`; omitting it on update preserves the existing limit. User responses keep `quotaLimit: 0` for unrestricted accounts and return `quota.unlimited: true`, `quota.total: null`, and `quota.readable_total: null`; usage and file counts remain available. There is no instance-wide default-quota setting. Physical storage and configured per-file limits still apply.

**External uploaders must explicitly send `share=true` to publish an upload.** Omit that field for private uploads. A successful upload returns HTTP 201 with `{file, shareUrl, rawUrl}`. `shareUrl` is null for a private upload; `rawUrl` still requires owner authentication until sharing is enabled. Do not treat a private raw URL as a public link.

```sh
curl -H 'Authorization: Bearer YOUR_KEY' \
  -F 'file=@picture.png' -F 'share=true' \
  http://localhost:3010/api/v1/uploads
```

The web application uses authenticated resumable TUS at `/files`. Upload ownership is checked on creation, continuation, status, and cancellation. Uploads from within a collection gain that membership; otherwise files remain uncollected. API clients can use multipart without implementing TUS.

Storage failures return HTTP 507 (`storageFull`) or 503 (`storageUnavailable`). Multipart returns `{message, code}`; TUS returns the code in its response body. Free space or restore mount access before retrying. TUS preserves received bytes, and a fully received upload is reported complete only after library finalization succeeds. See [storage errors](self-hosting.md#storage-errors) for recovery.

## Sharing

`POST /medias/:id/share` requires write. It enables sharing and returns `{file, shareUrl, rawUrl}`. Repeating it returns the existing link. The recipient page and raw URL are separate.

`DELETE /medias/:id/share` requires write. It disables sharing and atomically rotates the public UID. Previous recipient and asset URLs stop working. Sharing again creates links using the new UID. Collection membership has no influence on public access.

Private asset requests by non-owners return 404, including metadata, originals, downloads, thumbnails, video posters, and PDF previews. Owners can authenticate asset reads with a session or a read-scoped key. Native media responses support byte ranges. `/preview/:uid` permits PDF only; it does not enable inline HTML or SVG.

## Collections

`GET /collections` requires read and returns `{collections}`. `POST /collections` requires write and accepts `{name}`. `PATCH /collections/:id` renames with `{name}`. `DELETE /collections/:id` requires delete and removes the collection and memberships, preserving files.

`POST /collections/:id/members` and `DELETE /collections/:id/members` require write and accept `{ids: ["file-id", ...]}` (1–200 IDs). Both operations are idempotent. Every collection and every selected file must belong to the authenticated user; mixed-owner requests fail without applying partial changes.

## Account and instance

The application retains authenticated user/profile, sessions, passkey/TOTP/recovery, and `/api_keys` endpoints. Account security operations require a live session rather than a scoped uploader key. `/instance`, user administration, and `/settings/smtp` require an administrator signed in with a session: an API key, even an administrator’s, gets `401`. No registration, folders, public upload requests, or statistics API is provided.

### Instance settings

The admin instance endpoint returns `settings.publicUrl` as the effective address and `settings.publicUrlOverride` as the explicitly saved override (empty when inherited). `PATCH /instance` accepts `settings.publicUrl` to set/clear the override; the derived `publicUrlOverride` field is read-only.

Precedence is stored override, then installation `PUBLIC_URL`, then request origin for ordinary links only. Password-reset mail requires one of the trusted configured addresses. URLs must be HTTP/HTTPS origins; subpath hosting is unsupported.

`GET /instance` returns `{"settings":{"publicUrl","publicUrlOverride","maxUploadSize"}}`. `PATCH /instance` accepts `settings.publicUrl` (a plain origin, or an empty string to clear the override) and `settings.maxUploadSize` (whole MB, `0` for unlimited). A path in `publicUrl` is refused with 422.

### SMTP settings

`GET /settings/smtp` returns `{host, port, user, from, secure, configured}` and never the password. `PUT /settings/smtp` takes `host`, `port` (587 if empty), `user`, `pass` (leave out to keep the saved password), `from` and `secure`, and answers `{"message":"SMTP settings saved."}`.

## API keys

Create keys under Settings → API keys, or with `POST /api_keys` and a session. The secret is shown once, so copy it then; the list never shows it again.

| Field         | Rules                                                                                      |
| ------------- | ------------------------------------------------------------------------------------------ |
| `name`        | Required, up to 20 characters.                                                             |
| `description` | Optional, up to 80 characters.                                                             |
| `expiration`  | Required: `0` is 1 day, `1` is 7 days, `2` is 30 days, `3` is 365 days, `4` never expires. |
| `scopes`      | Required, any of `read`, `write`, `delete`.                                                |

The request body is `{"api_key":{"name":"backup","expiration":1,"scopes":["read"]}}` and the response (HTTP 201) is `{"encoded_token":"…"}`. `GET /api_keys` lists only keys that haven’t expired, 10 per page (use `page`, and `query` to filter by name), and `DELETE /api_keys/:id` revokes one. A key can’t be used to manage keys: that needs a live session.

| Scope    | Allows                                                                                                                   |
| -------- | ------------------------------------------------------------------------------------------------------------------------ |
| `read`   | List and read files and collections; read originals and downloads of your own files.                                     |
| `write`  | Upload, rename and favorite files, enable and disable sharing, create and rename collections, change collection members. |
| `delete` | Delete files and collections.                                                                                            |

A key without the scope an endpoint needs gets `403` with `forbidden`. A bearer key decides the scope even when a session cookie is also sent.

## Setup, sign-in and health

For scripted installs, `POST /api/v1/setup` creates the first administrator, and only while no administrator exists (otherwise 409 `Setup already completed.`; 10 attempts per 15 minutes per address). The body is `{"admin":{"username","email","password","password_confirmation"},"settings":{"public_url"}}`. It answers 201 with `{token, expires_at}` and sets the session cookie. Passing `settings.public_url` saves it as the custom address.

`POST /api/v1/sessions` signs in with `{"user":{"login","password"}}`, where `login` is the username or email, and sets the session cookie.

`GET /api/health` and `GET /api/v1/health` need no authentication and return `{"status":"ok","db":"up","latency_ms":2}`, or HTTP 500 with `{"status":"error","db":"down"}`.
