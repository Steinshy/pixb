# Preparing PixB for the TrueNAS Apps Catalog

This guide defines the work and evidence needed before proposing PixB for the TrueNAS Community
catalog, then describes how to build, test, and submit the catalog definition.

TrueNAS catalog packaging belongs in a fork of
[`truenas/apps`](https://github.com/truenas/apps), not in this repository. PixB remains the source of
truth for its images, migrations, startup behavior, and product documentation.

## Scope and acceptance target

The target is the **Community** train. New third-party submissions cannot target the Stable or
Enterprise trains.

TrueNAS explicitly excludes applications that risk data integrity, require unsafe configurations,
interact with the TrueNAS management API or host layer, or escape their assigned container, storage,
or network boundaries. Meeting the technical requirements does not guarantee inclusion. Competing
with an existing application is not listed as an exclusion.

Use the current
[`truenas/apps` contribution guide](https://github.com/truenas/apps/blob/master/CONTRIBUTIONS.md) as
the authority if its requirements differ from this document.

## Gate 1: validate PixB independently

Do not start the catalog pull request until a tagged PixB release passes this gate. Record the image
tags and digests, TrueNAS version, browser, storage configuration, commands run, and results in the
pull request or its linked issue. A separate report file is unnecessary.

### Release and image requirements

- Publish immutable, versioned, publicly pullable application and database images. The release
  workflow also pushes `latest`; never reference it in the catalog definition.
- `v1.0.0` is published with `linux/amd64` images and attestations. `main` has moved past it, so
  the catalog submission should target a new release that contains the validated `main`.
- Confirm that both image tags support the same declared platform. PixB currently publishes
  `linux/amd64` only, so the catalog entry must not imply ARM support.
- Keep build provenance and the upstream source, license, documentation, changelog, icon, and
  screenshots publicly available.
- Publish a GitHub release whose version matches `package.json` and the image tags.
- Verify that a clean Linux x86-64 host can install the release using only the published artifacts.

### Project checks

Run the normal project gates from a clean checkout of the release:

```sh
npm ci
npm run test:coverage
npm run lint
npm run typecheck
npm run db:check
```

Coverage must remain at least 90% for statements, branches, functions, and lines.

Build the release images and run every container drill:

```sh
docker compose -f compose.production.yml -f compose.build.yml build
node scripts/check-postgres-image.mjs
node scripts/check-container-startup.mjs
node scripts/check-persistent-config.mjs
node scripts/check-storage-safety.mjs
node scripts/check-backup-restore.mjs
```

Rehearse an upgrade between two application versions. The script pulls any image that is not
present locally:

```sh
node scripts/check-backup-restore.mjs --upgrade OLD_IMAGE NEW_IMAGE POSTGRES_IMAGE
```

Rehearse from the published `v1.0.0` images to a local build of the candidate, then repeat between
`v1.0.0` and the published candidate release before submission.

Passing these checks is necessary, but it does not validate a TrueNAS catalog deployment.

### Data-safety requirements

Prove all of the following before submission:

- A fresh installation creates one database, one library, and one matching set of persistent
  application and database secrets.
- Restart, stop/start, host reboot, and application redeploy preserve those secrets and all data.
- Missing or mismatched secrets with a populated database or library cause a safe startup failure.
  PixB must never generate replacement keys in that situation.
- A failed migration leaves the installation recoverable and does not reset, repair, or partially
  replace the database.
- An upgrade preserves accounts, settings, API keys, passkeys, authenticator configuration,
  originals, previews, avatars, collections, favorites, active and revoked share links, and
  resumable-upload state.
- Rollback is performed by restoring the pre-upgrade backup, not by starting an old image against a
  migrated database.
- Database interruption, full storage, read-only storage, and broken storage permissions produce a
  clear failure and recover after the underlying problem is fixed.
- A normal stop shuts down the application (SIGTERM) and database (its image's `STOPSIGNAL SIGINT`)
  cleanly.

### Product smoke test

On the release candidate, exercise the complete user-visible flow:

1. Open `/setup` privately and create the first administrator.
2. Sign out and back in, then configure an authenticator and a passkey where HTTPS is available.
3. Upload image, video, audio, PDF, and generic-file samples.
4. Interrupt and resume a large upload.
5. Open or download each original and verify generated previews.
6. Favorite files and place one file in multiple collections.
7. Create a public share, open it without authentication, revoke it, and verify that the old URL no
   longer works.
8. Restart the complete deployment and repeat representative reads and one new upload.
9. Stop PostgreSQL and verify that `/api/health` becomes unhealthy; restart it and verify recovery.
10. Exercise optional SMTP only if it will be claimed as validated in the submission.

Verify LAN access, the configured `PUBLIC_URL`, generated share URLs, reverse-proxy headers, HTTPS,
and passkeys using the actual address people will use. Also observe memory and temporary-storage use
during simultaneous preview generation and uploads so the catalog defaults are usable.

## Gate 2: design the TrueNAS deployment

The catalog deployment must preserve PixB's existing safety model. It must not add a second source of
truth for schemas or secrets.

### Services and startup order

The rendered deployment needs these workloads:

1. A permissions workload prepares only the writable paths that require UID/GID 1001.
2. A one-shot initializer runs `node docker/config.js initialize-catalog` with the config,
   database-secret, library, and PostgreSQL-state mounts present.
3. PostgreSQL starts only after successful initialization and becomes healthy before PixB starts.
4. PixB starts with its config mounted read-only and its library writable.

Mirror the runtime environment of `compose.production.yml`: `DATABASE_HOST`, `POSTGRES_USER`,
`POSTGRES_DB`, `POSTGRES_PASSWORD_FILE=/run/pixb-database/postgres-password`, `PUBLIC_URL`, and
`STORAGE_PATH=/app/storage`. PixB listens on container port 3000.

`initialize-catalog` (in `docker/config.js`) needs absolute paths in `PIXB_CONFIG_PATH` (default
`/app/config`), `PIXB_DATABASE_SECRET_PATH` (default `/app/database-secret`),
`PIXB_DATABASE_STATE_PATH`, and `STORAGE_PATH`. It refuses to run when `JWT_SECRET` or
`ENCRYPTION_KEY` is set in the environment, keeps existing valid secrets unchanged, and refuses to
create replacement secrets when database or library data is present. Validate that behavior in the rendered deployment, including failed and repeated starts.
The initializer must run before PostgreSQL populates a new database directory; otherwise it cannot
distinguish a new installation from one missing its secrets.

Do not expose `JWT_SECRET`, `ENCRYPTION_KEY`, or the PostgreSQL password as ordinary wizard fields.
Do not force the PostgreSQL container to UID/GID 1001: preserve the database image's expected
startup identity and ownership behavior. The database image is PostgreSQL 18 Alpine, so its data lives
under `/var/lib/postgresql/18/docker` inside the mounted `/var/lib/postgresql`.

### Persistent storage

Keep four independent persistent locations:

| Location           | Container path                                                                | Purpose                                             |
| ------------------ | ----------------------------------------------------------------------------- | --------------------------------------------------- |
| Application config | `/app/config`                                                                 | Signing and encryption keys                         |
| Database secret    | `/app/database-secret` for initialization and `/run/pixb-database` at runtime | PostgreSQL password                                 |
| Library            | `/app/storage`                                                                | Originals, previews, avatars, and resumable uploads |
| PostgreSQL data    | `/var/lib/postgresql`                                                         | Database state                                      |

Offer TrueNAS-managed `ix_volume` storage as the default. If host-path storage is offered, test it as
a separate supported configuration. The catalog template must handle ownership without recursively
changing unrelated user data.

Validate these permission boundaries:

- UID/GID 1001 can write application config during initialization and the library at runtime.
- PixB can read the runtime config and database-password file.
- PostgreSQL can initialize, read its password, and retain the ownership its image expects.
- The database-password file and `secrets.json` remain private regular files and are not replaced on
  redeploy.
- The application cannot access storage paths that the user did not assign.

### Install wizard

The wizard should expose only settings needed at deployment time:

- Web port, with a catalog-unique default.
- `PUBLIC_URL`, validated as an HTTP or HTTPS origin without a path, query, or credentials.
- The four storage choices.
- CPU and memory limits using the catalog's standard resource schema.
- Standard optional extra environment variables only if the copied catalog pattern requires them.

Add a portal to the PixB web UI. Document that first setup must remain private until the
administrator exists. Use clear descriptions and safe defaults; hide irrelevant conditional fields.

### Backup and recovery decision

PixB's current `scripts/backup.mjs` targets the production Compose project, its labels, named
volumes, and layout. Do not claim that it supports a TrueNAS-managed installation without adapting
and testing it.

Before submission, choose and validate one supported recovery path:

- adapt the PixB backup/restore tool to catalog-created storage and lifecycle; or
- document a TrueNAS-native snapshot, replication, and restore procedure that captures all four
  persistent locations consistently.

Restore into an isolated destination and verify the same accounts, secrets, files, previews,
collections, sharing state, and database sequences before treating the procedure as valid.

## Prepare the catalog contribution

### 1. Coordinate before implementation

Search the [`truenas/apps` issues](https://github.com/truenas/apps/issues) and
[pull requests](https://github.com/truenas/apps/pulls) for PixB. Open an issue or early draft pull
request to announce the work and confirm that an `amd64`-only application with a companion
PostgreSQL image is acceptable.

The catalog contribution guide sets no attribution rule; this is a PixB requirement. The PixB
maintainer must either open the catalog pull request or receive commit attribution through a valid
`Co-authored-by: Name <email>` trailer on the contributed commits. The email must belong to
the maintainer's GitHub account. Do not submit work on PixB's behalf without preserving this
attribution. Opening the pull request is the only option that gives the maintainer credit as the pull
request author; `Co-authored-by` provides commit and contributor credit instead.

### 2. Create the working repository

Fork and clone `truenas/apps`, then work in a branch based on its current `master` branch:

```sh
git clone https://github.com/YOUR_ACCOUNT/apps.git truenas-apps
cd truenas-apps
git remote add upstream https://github.com/truenas/apps.git
git fetch upstream
git switch -c add-pixb upstream/master
```

Install the prerequisites listed in the current contribution guide: Git, Docker, Docker Compose,
Python 3, `jq`, and the Python packages `pyyaml psutil pytest pytest-cov bcrypt pydantic`, or use
`devbox shell`.

### 3. Scaffold the Community app

Copy a current Community app that has an application container, PostgreSQL, one-shot initialization,
non-root writable storage, and a web portal. Remove copied migration, deprecation, and irrelevant
configuration files.

Create this source structure:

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

Do not edit generated `trains/` content. Do not hand-edit `item.yaml`, `templates/library/`, or
`templates/rendered/`; the catalog tooling generates them.

### 4. Fill in the definition

In `app.yaml`:

- use the PixB release as `app_version`;
- start the catalog's own `version` at an appropriate semantic version;
- select one accurate category; the `ix-dev/community/pixb/` path places the app in the Community
  train;
- link the PixB source, documentation, changelog, and home page;
- declare the actual runtime identities and capabilities;
- set `lib_version` to the newest non-v1 (2.x.x) library, then run `devbox run copy-lib`; never
  edit or commit the copied library;
- keep `train: community` matching the parent directory;
- provide the icon and screenshots as directed by the reviewer.

In `ix_values.yaml`:

- pin the public PixB and PixB PostgreSQL image tags;
- use image keys ending in `image` or `_image`;
- define container-name and internal-port constants;
- prefer the existing GHCR images.

In `questions.yaml`:

- define every wizard field, validation rule, default, storage choice, and resource limit;
- mark sensitive user-supplied fields private if any are added;
- use `ix_volume` storage by default;
- ensure all ports are unique and valid.

In `templates/docker-compose.yaml`:

- use the current TrueNAS rendering library rather than pasting PixB's Compose file;
- implement the startup order and mounts described above;
- run PixB without root or added Linux capabilities;
- add a real health check using functionality present in the image: the PixB image already checks
  `http://localhost:3000/api/health` with `node`, and PostgreSQL uses `pg_isready`;
- add the web portal;
- keep all containers inside their assigned storage and network boundaries.

Keep the catalog `README.md` short and link back to PixB's upstream documentation.

### 5. Add meaningful catalog fixtures

`templates/test_values/basic-values.yaml` is required and must provide every exposed wizard value.
Use `/opt/tests/...` for test storage paths, as required by the catalog guide. Use a non-default test
port to catch hard-coded-port mistakes.

Add another fixture only when it exercises a materially different rendered deployment. For PixB,
host-path storage is the important second fixture if it will be supported. Do not add redundant
fixtures merely to increase their count.

### 6. Render and test locally

Run these commands from the `truenas/apps` checkout, using the exact syntax supported by its current
contribution guide:

```sh
./.github/scripts/port_validation.py

./.github/scripts/generate_metadata.py \
  --app pixb \
  --train community

./.github/scripts/ci.py \
  --app pixb \
  --train community \
  --test-file basic-values.yaml \
  --render-only=true

./.github/scripts/ci.py \
  --app pixb \
  --train community \
  --test-file basic-values.yaml

./.github/scripts/ci.py \
  --app pixb \
  --train community \
  --test-file basic-values.yaml \
  --wait=true
```

Without `--wait=true`, `ci.py` deploys, waits for health, and tears down; `--wait=true` keeps the
deployment running for inspection. Run the same tests for each additional fixture. Every deployment
must become healthy within the script's 10-minute health timeout. Devbox users can run
`devbox run app-render community pixb [file]` and `devbox run app-test community pixb [file]`.

Inspect the generated Compose output after every material template change. Confirm image tags,
users, mounts, mount modes, ports, dependencies, health checks, restart behavior, resource limits,
capabilities, security options, and environment variables. No unrequested host mount, Docker socket,
privileged mode, host network, or TrueNAS API access may appear.

While the `--wait=true` deployment is running, repeat the product smoke test and inspect container
logs. Also prove:

- initialization succeeds exactly once;
- an edit/redeploy and complete restart preserve data and secrets;
- removing one secret while retaining populated data fails safely;
- PostgreSQL readiness gates PixB startup;
- both managed-volume and supported host-path configurations have correct permissions.

### 7. Validate on TrueNAS CE

The official catalog tooling treats a successful local Docker deployment as the normal pre-merge
test. For PixB, also install the rendered definition on the intended TrueNAS CE release before
submission because storage ownership, initialization order, and recovery are central to data safety.

On a disposable but real TrueNAS test installation:

1. Install with default managed storage and complete `/setup`.
2. Run the product smoke test.
3. Stop/start the app, reboot TrueNAS, and edit/redeploy without changing values.
4. Upgrade from the previous PixB image (`v1.0.0` for the first submission) to the candidate image.
5. Verify the backup and isolated restore procedure.
6. Repeat installation with host paths if the catalog entry offers them.
7. Uninstall a disposable instance with and without the UI's data-removal option and verify the
   behavior users will see. Never use production data for this check.

### 8. Review the final contribution

Before opening the pull request:

- review the complete diff once;
- confirm that changes are limited to `ix-dev/community/pixb/` unless a maintainer requested a
  narrowly related `library/` change, and that no generated `trains/`, `templates/library/`, or
  `templates/rendered/` content is committed;
- remove copied or generated files that should not be committed;
- rerun every catalog fixture and confirm automated checks are clean;
- prepare the icon and representative screenshots for the TrueNAS CDN;
- confirm the upstream release, documentation, image tags, and changelog links resolve publicly.

### 9. Submit and maintain

Open the pull request using the repository's
[`App Addition` template](https://github.com/truenas/apps/blob/master/.github/PULL_REQUEST_TEMPLATE/app_addition.md).
Include the upstream repository, documentation, license, PixB version, platforms, fixtures tested,
TrueNAS version tested, screenshots, first-setup warning, custom database-image rationale, and the
backup/recovery limitation or procedure.

Respond to CI and maintainer review. Reviewers upload accepted visual assets to the TrueNAS CDN and
provide their final URLs. After merge, verify the published catalog entry and perform a clean catalog
installation.

For later changes:

- publish and validate the upstream PixB release first;
- increment the catalog definition version for every catalog change;
- keep `app_version` and image tags aligned with the upstream release; the catalog's Renovate bot
  normally proposes the bump, and an issue is expected if it has not within two days;
- add catalog-value migrations only when saved wizard values change shape;
- preserve an upgrade path between supported PixB versions;
- retest fresh installation, update, and recovery before each catalog update.

## Execution phases

The gates above define what must be true; this section defines the order, environment, tools, and
owner for each step. A phase starts only after the previous one meets its exit criterion.

### Environments

| Environment         | Provides                                                        | Used for                          |
| ------------------- | --------------------------------------------------------------- | --------------------------------- |
| Workstation         | Node.js from `.node-version`, npm, `gh`, Python 3, `jq`, Podman | Project checks, editing, GitHub   |
| Docker host         | Linux x86-64 with Docker Engine and Docker Compose              | Container drills, catalog `ci.py` |
| TrueNAS test system | Disposable TrueNAS CE install on the target release             | Real install, upgrade, recovery   |
| GitHub              | PixB Actions, GHCR, a `truenas/apps` fork                       | Release, images, catalog PR       |

Assigned hosts:

- **Workstation (Fedora, Podman):** quick feedback only: image builds and a container health check.
  Build with `podman build --format docker` so the image keeps its `HEALTHCHECK`, then confirm with
  `podman healthcheck run`.
- **Docker host (the maintainer's TrueNAS server):** every container drill, the smoke test, and
  catalog `ci.py`. Use dedicated test datasets and throwaway containers, volumes, and Compose
  projects; never mount or touch existing app or production data.
- **TrueNAS test system:** still to be chosen. Phase 9 installs, reboots, and uninstalls through the
  TrueNAS UI, so it must not be the production server.

The container drills and catalog scripts call the `docker` CLI and assume Docker's ownership
behavior. Rootless Podman results do not count as evidence for TrueNAS, which runs Docker.

### Phases

| #   | Phase                     | Where                     | Tools and commands                                                                                            | Owner       | Exit criterion                                                      |
| --- | ------------------------- | ------------------------- | ------------------------------------------------------------------------------------------------------------- | ----------- | ------------------------------------------------------------------- |
| 0   | Decide and prepare        | Workstation               | Choose the canonical copy of this guide and the TrueNAS test system; prepare test datasets on the Docker host | Maintainer  | Owners and environments named                                       |
| 1   | Project checks on `main`  | Workstation               | `npm ci`, `test:coverage`, `lint`, `typecheck`, `db:check`                                                    | Contributor | All pass, coverage at least 90%                                     |
| 2   | Release the candidate     | GitHub                    | Bump past `1.0.0`; push the tag; watch with `gh run watch`; publish the draft release                         | Maintainer  | Release public; both images pullable by version tag                 |
| 3   | Verify release artifacts  | Workstation               | `podman manifest inspect` or `skopeo inspect` for digests and platform; `gh attestation verify`               | Contributor | Digests recorded, `linux/amd64` only, provenance verified           |
| 4   | Container and data drills | Docker host               | Clean checkout of the tag; image build; every `scripts/check-*.mjs` drill; upgrade rehearsal                  | Contributor | Every drill passes; data-safety list proven                         |
| 5   | Product smoke test        | Docker host and a browser | Production Compose from the release; real `PUBLIC_URL`, reverse proxy, HTTPS                                  | Contributor | All smoke-test steps pass, including passkeys over HTTPS            |
| 6   | Coordinate upstream       | GitHub                    | `gh search issues` and `gh search prs` in `truenas/apps`; open an issue                                       | Maintainer  | Issue open; `amd64`-only and custom PostgreSQL image not rejected   |
| 7   | Scaffold the catalog app  | Fork of `truenas/apps`    | `gh repo fork truenas/apps`; copy a reference Community app; `devbox run copy-lib`                            | Contributor | `ix-dev/community/pixb/` complete per Gate 2                        |
| 8   | Catalog CI                | Docker host               | `port_validation.py`, `generate_metadata.py`, `ci.py` render, deploy, and wait per fixture                    | Contributor | Every fixture healthy; rendered Compose reviewed                    |
| 9   | Real TrueNAS validation   | TrueNAS test system       | Install the rendered app; run the step 7 sequence; snapshot and isolated restore                              | Contributor | Install, reboot, redeploy, upgrade, restore, and uninstall verified |
| 10  | Submit                    | GitHub                    | `App Addition` template; evidence from phases 3 to 9                                                          | Maintainer  | Pull request open with complete evidence                            |
| 11  | Review and publish        | GitHub and TrueNAS        | Address CI and review; add CDN asset URLs; clean install from the published catalog                           | Maintainer  | Merged and installable from the catalog                             |

### Working rules

- Record each phase's commands, versions, digests, and results as it completes; attach them to the
  phase 6 issue instead of keeping a separate report.
- A failure in phases 4, 5, 8, or 9 that requires a PixB change goes back to phase 1 and a new
  release; never patch around it in the catalog template.
- Phases 1 and 6 can run before the release. Phases 7 and 8 can start once phase 3 passes, but the
  pull request waits for phase 9.
- The maintainer pushes release tags and opens the catalog pull request, or contributed commits
  carry the maintainer's `Co-authored-by:` trailer.

## Submission-ready checklist

PixB is ready to submit only when every applicable item below is true:

- [ ] A tagged release and immutable public `amd64` images exist.
- [ ] Project coverage, lint, typecheck, image, startup, storage, backup, restore, and upgrade checks
      pass.
- [ ] The catalog initializer is proven in the rendered deployment, including refusal on populated
      data with missing secrets.
- [ ] Managed-volume permissions are correct; host-path permissions are also correct if offered.
- [ ] Fresh install, setup, restart, reboot, redeploy, update, failure, and recovery paths are
      validated.
- [ ] Core uploads, previews, collections, favorites, sharing, authentication, and health behavior
      pass through the catalog deployment.
- [ ] `PUBLIC_URL`, LAN access, reverse proxy, HTTPS, and passkeys behave correctly.
- [ ] A supported TrueNAS backup and isolated restore procedure is tested.
- [ ] Every catalog fixture renders, deploys, and reaches healthy state.
- [ ] The rendered Compose contains only intended images, mounts, ports, identities, capabilities,
      and environment variables.
- [ ] A real installation and upgrade pass on the declared TrueNAS CE target.
- [ ] The issue or draft pull request records platform limits, test evidence, first-setup handling,
      and recovery expectations.
- [ ] The PixB maintainer opens the pull request or is credited on the contributed commits with a
      valid `Co-authored-by:` trailer tied to their GitHub account.
