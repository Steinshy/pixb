#!/bin/sh
set -eu

# Creates the database password for a new installation, then runs the upstream entrypoint.
# Only root can do this: upstream reads the password file as root before switching users.
password_file="${POSTGRES_PASSWORD_FILE:-}"
if [ "${1:-}" = postgres ] && [ -n "$password_file" ] && [ ! -e "$password_file" ] &&
    [ "$(id -u)" = 0 ]; then
    if [ -s "$PGDATA/PG_VERSION" ] ||
        find /var/lib/postgresql -maxdepth 3 -name PG_VERSION 2>/dev/null | grep -q .; then
        echo 'The database password file is missing but the database already holds data.' >&2
        echo 'Restore the database-secret volume from a backup; a new password is never generated for existing data.' >&2
        exit 1
    fi
    directory="$(dirname "$password_file")"
    temporary="$directory/.pixb-$$.tmp"
    mkdir -p "$directory"
    # 1001:1001 is the pixb user in the app image, which reads this file too.
    chown 1001:1001 "$directory"
    chmod 700 "$directory"
    (
        umask 077
        head -c 32 /dev/urandom | base64 | tr '+/' '-_' | tr -d '=\n' >"$temporary"
        echo >>"$temporary"
    )
    chown 1001:1001 "$temporary"
    # A hard link never replaces a file another start created in the meantime.
    ln "$temporary" "$password_file" 2>/dev/null || true
    rm -f "$temporary"
    echo 'Created the database password for this new installation.'
fi
exec docker-entrypoint.sh "$@"
