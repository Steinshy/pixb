# Preparing PixB for the TrueNAS Apps Catalog

This guide defines what must be validated before proposing PixB for the TrueNAS Community catalog,
then describes how to prepare, test, and submit the catalog definition.

TrueNAS packaging belongs in a fork of [`truenas/apps`](https://github.com/truenas/apps), not in this
repository. PixB remains the source of truth for its images, migrations, startup behavior, and
product documentation. Follow the current
[`truenas/apps` contribution guide](https://github.com/truenas/apps/blob/master/CONTRIBUTIONS.md) if
its requirements differ from this document.

## Target and acceptance boundary

New third-party applications target the **Community** train. Stable and Enterprise are maintained by
TrueNAS.

TrueNAS can reject or remove an application even when its checks pass. Its explicit exclusions cover
applications that risk data integrity, require unsafe configurations, interact with the TrueNAS host
management layer or API, or operate outside assigned container, storage, and network boundaries.
Overlap with another catalog application is not listed as an exclusion.

## Gate 1: validate the upstream PixB release

Do not begin the catalog pull request until a tagged PixB release passes this gate. Record the tested
image tags and digests, platform, TrueNAS version, storage configuration, commands, and outcomes in
the catalog issue or pull request.

### Release and image requirements

- Publish immutable, versioned, publicly pullable PixB and PostgreSQL images. Never use `latest` in
  the catalog definition.
- Confirm both image tags support the declared platform. PixB currently publishes `linux/amd64`
  only, so the catalog must not imply ARM support.
- Publish a GitHub release matching `package.json` and the image tags.
- Keep the source, license, documentation, changelog, icon, screenshots, and build provenance public.
- Verify that a clean Linux x86-64 host can install the release using only published artifacts.

### Project and container checks

Run the project gates from a clean checkout of the release:

```sh
npm ci
npm run test:coverage
npm run lint
npm run typecheck
```

Coverage must remain at least 90% for statements, branches, functions, and lines.

Build the images and run every container drill:

```sh
docker compose -f compose.production.yml -f compose.build.yml build
node scripts/check-postgres-image.mjs
node scripts/check-container-startup.mjs
node scripts/check-persistent-config.mjs
node scripts/check-storage-safety.mjs
node scripts/check-backup-restore.mjs
```

Rehearse an upgrade between two published versions:

```sh
node scripts/check-backup-restore.mjs --upgrade OLD_IMAGE NEW_IMAGE POSTGRES_IMAGE
```

Passing these checks is necessary, but it does not validate a rendered TrueNAS deployment.

### Data-safety requirements

Prove that:

- A fresh installation creates one database, one library, and one matching set of persistent
  application and database secrets.
- Restart, stop/start, host reboot, and redeploy preserve all secrets and data.
- Missing or mismatched secrets with populated storage cause a safe failure. PixB must never create
  replacement keys in that situation.
- A failed migration does not reset, repair, or partially replace the database.
- An upgrade preserves accounts, settings, API keys, passkeys, authenticator configuration,
  originals, previews, avatars, collections, favorites, share state, and resumable uploads.
- Rollback uses the pre-upgrade backup rather than an old image against a migrated database.
- Database interruption, full or read-only storage, and broken permissions fail clearly and recover
  after the cause is fixed.
- SIGTERM stops the application and database cleanly.

### Product smoke test

Exercise this flow on the release candidate:

1. Open `/setup` privately and create the first administrator.
2. Sign out and back in; configure an authenticator and, under HTTPS, a passkey.
3. Upload image, video, audio, PDF, and generic-file samples.
4. Interrupt and resume a large upload.
5. Open or download each original and verify generated previews.
6. Favorite files and put one file in multiple collections.
7. Create a public share, open it without authentication, revoke it, and confirm the old URL fails.
8. Restart the deployment and repeat representative reads and one new upload.
9. Stop PostgreSQL and confirm `/api/health` becomes unhealthy; restart it and confirm recovery.
10. Exercise optional SMTP only if the submission claims it was validated.

Also verify LAN access, `PUBLIC_URL`, generated share URLs, reverse-proxy headers, HTTPS, passkeys,
and practical memory and temporary-storage use during simultaneous previews and uploads.

## Gate 2: design the TrueNAS deployment

The catalog definition must preserve PixB's existing safety model. It must not introduce a second
source of truth for schemas or secrets.

### Services and startup order

The rendered deployment needs:

1. A permissions workload that prepares only paths writable by UID/GID 1001.
2. A one-shot initializer running `node docker/config.js initialize-catalog` with config,
   database-secret, library, and PostgreSQL-state mounts present.
3. PostgreSQL starting only after successful initialization.
4. PixB starting only after PostgreSQL becomes healthy, with config read-only and library writable.

`initialize-catalog` already refuses to replace secrets when database or library data exists. Prove
that behavior in the rendered deployment. The initializer must finish before PostgreSQL populates a
new database directory.

Do not expose `JWT_SECRET`, `ENCRYPTION_KEY`, or the PostgreSQL password as wizard fields. Do not
force PostgreSQL to UID/GID 1001; preserve the database image's expected startup identity.

### Persistent storage

Keep four independent persistent locations:

| Location           | Container path                                                                   | Purpose                                             |
| ------------------ | -------------------------------------------------------------------------------- | --------------------------------------------------- |
| Application config | `/app/config`                                                                    | Signing and encryption keys                         |
| Database secret    | `/app/database-secret` during initialization and `/run/pixb-database` at runtime | PostgreSQL password                                 |
| Library            | `/app/storage`                                                                   | Originals, previews, avatars, and resumable uploads |
| PostgreSQL data    | `/var/lib/postgresql`                                                            | Database state                                      |

Use TrueNAS-managed `ix_volume` storage by default. If host paths are offered, test them separately.
The template must not recursively change ownership of unrelated user data.

Validate that UID/GID 1001 can initialize config and write the library, both services can read the
private database-password file, PostgreSQL retains its required ownership, private secret files are
not replaced on redeploy, and no container can access unassigned storage.

### Install wizard

Expose only required deployment settings:

- A catalog-unique web port.
- `PUBLIC_URL`, validated as an HTTP or HTTPS origin without a path, query, or credentials.
- The four storage choices.
- Standard CPU and memory limits.
- Standard extra environment variables only if required by the selected catalog pattern.

Add a portal to PixB and warn that first setup must remain private until the administrator exists.
Use safe defaults, clear descriptions, and conditional fields only where they add value.

### Backup and recovery

The current `scripts/backup.mjs` targets the production Compose project, its labels, named volumes,
and layout. Do not claim it supports TrueNAS-managed installations without adapting and testing it.

Before submission, validate one supported recovery path:

- adapt PixB's backup and restore tooling to catalog-created storage and lifecycle; or
- document a TrueNAS-native snapshot, replication, and restore procedure that consistently captures
  all four persistent locations.

Restore into an isolated destination and verify accounts, secrets, files, previews, collections,
sharing state, and database sequences.

## Prepare the catalog contribution

### 1. Coordinate and preserve attribution

Search [`truenas/apps` issues](https://github.com/truenas/apps/issues) and
[pull requests](https://github.com/truenas/apps/pulls) for PixB. Open an issue or early draft pull
request to announce the work and confirm that an `amd64`-only application with a companion
PostgreSQL image is acceptable.

The PixB maintainer must either open the catalog pull request or receive commit attribution through
a valid `Co-authored-by: Name <email>` trailer on the contributed commits. The email must belong to
the maintainer's GitHub account. Opening the pull request is the only option that gives the
maintainer credit as its author; `Co-authored-by` provides commit and contributor credit instead.

### 2. Create the working repository

Fork and clone `truenas/apps`, then branch from its current `master`:

```sh
git clone https://github.com/YOUR_ACCOUNT/apps.git truenas-apps
cd truenas-apps
git remote add upstream https://github.com/truenas/apps.git
git fetch upstream
git switch -c add-pixb upstream/master
```

Install the prerequisites in the current contribution guide—Git, Docker, Docker Compose, Python 3,
`jq`, and the documented Python packages—or use the repository's Devbox environment.

### 3. Scaffold the Community app

Copy a current Community application with an app container, PostgreSQL, one-shot initialization,
non-root writable storage, and a portal. Remove copied migrations, deprecations, and irrelevant
configuration.

Create:

```text
ix-dev/community/pixb/
├── app.yaml
├── ix_values.yaml
├── questions.yaml
├── README.md
└── templates/
    ├── docker-compose.yaml
    └── test_values/
        ├── basic-values.yaml
        └── host-path-values.yaml   # only if host paths are supported
```

Do not edit `trains/`. Do not hand-edit generated `item.yaml`, `templates/library/`, or
`templates/rendered/` content.

### 4. Fill in the definition

In `app.yaml`:

- use the PixB release as `app_version` and start the catalog `version` appropriately;
- set `train: community` and one accurate category;
- link PixB's source, documentation, changelog, and home page;
- declare accurate runtime identities and capabilities;
- use the newest non-v1 catalog library;
- provide icon and screenshots as directed by the reviewer.

In `ix_values.yaml`, pin public PixB and PostgreSQL image tags, use image keys ending in `image` or
`_image`, and define container and internal-port constants.

In `questions.yaml`, define every wizard field, validation rule, default, storage choice, and
resource limit. Use `ix_volume` by default and ensure all ports are unique and valid.

In `templates/docker-compose.yaml`, use the TrueNAS rendering library rather than pasting PixB's
Compose file. Implement the startup order and mounts above, run PixB non-root without added
capabilities, add a real health check and portal, and keep all services inside assigned boundaries.

Keep the catalog `README.md` short and link to PixB's upstream documentation.

### 5. Add meaningful fixtures

`templates/test_values/basic-values.yaml` is required and must supply every exposed wizard value.
Use `/opt/tests/...` storage paths and a non-default test port. Add another fixture only for a
materially different deployment; host-path storage is the relevant second fixture if supported.

### 6. Render and test locally

From the `truenas/apps` checkout, using the exact syntax in its current guide:

```sh
./.github/scripts/port_validation.py
./.github/scripts/generate_metadata.py --app pixb --train community

./.github/scripts/ci.py \
  --app pixb --train community --test-file basic-values.yaml --render-only=true

./.github/scripts/ci.py \
  --app pixb --train community --test-file basic-values.yaml

./.github/scripts/ci.py \
  --app pixb --train community --test-file basic-values.yaml --wait=true
```

Repeat the render and deployment tests for every additional fixture. Inspect the generated Compose
for image tags, users, mounts and modes, ports, dependencies, health checks, restart behavior,
resources, capabilities, security options, and environment variables. It must contain no unrequested
host mount, Docker socket, privileged mode, host network, or TrueNAS API access.

During `--wait=true`, repeat the product smoke test. Prove initialization occurs exactly once,
redeploy preserves state, populated storage with missing secrets fails safely, PostgreSQL readiness
gates PixB, and every supported storage type has correct permissions.

### 7. Validate on TrueNAS CE

The catalog's local Docker test is the official pre-merge path. PixB should additionally be tested on
the intended TrueNAS CE release because storage ownership, initialization, and recovery are central
to its safety.

On a disposable TrueNAS installation:

1. Install with managed storage and complete `/setup`.
2. Run the product smoke test.
3. Stop/start, reboot TrueNAS, and edit/redeploy without changing values.
4. Upgrade from the previous PixB image.
5. Verify backup and isolated restore.
6. Repeat with host paths if offered.
7. Uninstall a disposable instance with and without data removal and verify the result.

### 8. Submit and maintain

Review the complete diff and ensure it is limited to `ix-dev/community/pixb/` unless a maintainer
requested a library change. Rerun every fixture and prepare the icon and screenshots for the CDN.

Open the pull request using the repository's
[`App Addition` template](https://github.com/truenas/apps/blob/master/.github/PULL_REQUEST_TEMPLATE/app_addition.md).
Include upstream links, license, PixB version and platform, fixtures and TrueNAS version tested,
first-setup warning, database-image rationale, recovery procedure, and visual assets.

For later updates, publish and validate PixB first, increment the catalog version, align image tags,
add saved-value migrations only when the wizard schema changes, preserve supported upgrade paths,
and retest installation, update, and recovery.

## Submission-ready checklist

- [ ] A tagged release and immutable public `amd64` images exist.
- [ ] Coverage, lint, typecheck, image, startup, storage, backup, restore, and upgrade checks pass.
- [ ] Catalog initialization is proven, including refusal on populated data with missing secrets.
- [ ] Managed-volume permissions pass; host-path permissions also pass if offered.
- [ ] Fresh install, setup, restart, reboot, redeploy, update, failure, and recovery pass.
- [ ] Uploads, previews, collections, favorites, sharing, authentication, and health pass through the
      catalog deployment.
- [ ] `PUBLIC_URL`, LAN access, reverse proxy, HTTPS, and passkeys behave correctly.
- [ ] A supported TrueNAS backup and isolated restore procedure is tested.
- [ ] Every catalog fixture renders, deploys, and reaches healthy state.
- [ ] Rendered Compose contains only intended images, mounts, ports, identities, capabilities, and
      environment variables.
- [ ] Installation and upgrade pass on the declared TrueNAS CE target.
- [ ] The issue or draft PR records platform limits, evidence, first-setup handling, and recovery.
- [ ] The PixB maintainer opens the PR or receives a valid `Co-authored-by:` trailer tied to their
      GitHub account.
