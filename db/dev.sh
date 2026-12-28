#!/usr/bin/env bash
# Поднимает локальную PostgreSQL в .pgdata и заново заливает схему и данные.
set -euo pipefail
cd "$(dirname "$0")/.."
BIN=$(ls -d /usr/lib/postgresql/*/bin | tail -1)
DATA=${PGDATA_DIR:-$PWD/.pgdata}
SOCK=${PGSOCK_DIR:-/tmp}
run() { if [ "$(id -u)" = 0 ]; then runuser -u postgres -- "$@"; else "$@"; fi; }
if [ ! -d "$DATA/base" ]; then
    mkdir -p "$DATA"
    [ "$(id -u)" = 0 ] && chown postgres "$DATA"
    run "$BIN/initdb" -D "$DATA" -U postgres -A trust >/dev/null
fi
run "$BIN/pg_ctl" -D "$DATA" status >/dev/null 2>&1 ||
    run "$BIN/pg_ctl" -D "$DATA" -o "-p 5433 -k $SOCK -c listen_addresses=" -l "$DATA/log" -w start >/dev/null
PSQL=(psql -h "$SOCK" -p 5433 -U postgres -v ON_ERROR_STOP=1 -q)
"${PSQL[@]}" -c 'DROP DATABASE IF EXISTS eea' -c "CREATE DATABASE eea ENCODING 'UTF8' TEMPLATE template0" postgres
"${PSQL[@]}" -1 -f db/schema.sql -f db/seed.sql eea
echo "export DATABASE_URL='postgresql://postgres@/eea?host=$SOCK&port=5433'"
