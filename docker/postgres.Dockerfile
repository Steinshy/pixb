# syntax=docker/dockerfile:1.7
# Standard database image. Rebase deliberately and rerun the container checks in CONTRIBUTING.md.
ARG POSTGRES_BASE=postgres:18-alpine@sha256:0115267ab5a509022df9319c77be365cef335adb71556c75f60f5360ee247e71
FROM ${POSTGRES_BASE} AS trimmed
COPY docker/trim-postgres.sh /tmp/trim-postgres.sh
RUN sh /tmp/trim-postgres.sh && rm /tmp/trim-postgres.sh

# Copy the resulting filesystem so deleted LLVM files do not survive in layers.
# Preserve the upstream ownership, volume layout, and stop behavior. The PixB entrypoint only
# adds first-install password creation in front of the upstream one.
FROM scratch
# hadolint ignore=DL3067 # This stage deliberately preserves the trimmed upstream filesystem.
COPY --from=trimmed / /
COPY --chmod=755 docker/postgres-entrypoint.sh /usr/local/bin/pixb-entrypoint.sh
ENV PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin \
    LANG=en_US.utf8 \
    PG_MAJOR=18 \
    PG_VERSION=18.7 \
    PGDATA=/var/lib/postgresql/18/docker
LABEL org.opencontainers.image.title="PixB PostgreSQL (without optional LLVM JIT)" \
    org.opencontainers.image.base.name="postgres:18-alpine@sha256:0115267ab5a509022df9319c77be365cef335adb71556c75f60f5360ee247e71"
VOLUME /var/lib/postgresql
STOPSIGNAL SIGINT
EXPOSE 5432
ENTRYPOINT ["pixb-entrypoint.sh"]
CMD ["postgres", "-c", "jit=off"]
