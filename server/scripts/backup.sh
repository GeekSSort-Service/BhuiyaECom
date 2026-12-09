#!/bin/sh
# Copies the shop's database and pictures into backups/. The shop stays open while it runs.
#   pnpm backup
# The copies hold customers' details: keep them private. A copy on the same machine does not survive losing the
# machine, so put them somewhere else too.
# COMPOSE="docker compose" if there is no kiri. BACKUP_DIR (default backups), BACKUP_KEEP_DAYS (default 14).
set -eu
cd "$(dirname "$0")/../.."   # the repo root: its compose.yaml and .env
compose=${COMPOSE:-kiri compose}
folder=${BACKUP_DIR:-backups}   # git-ignored
keep=${BACKUP_KEEP_DAYS:-14}

umask 077
mkdir -p "$folder"
# the time in Dhaka
stamp=$(TZ=Asia/Dhaka date +%Y%m%d-%H%M%S)
database="$folder/$stamp-database.dump"
pictures="$folder/$stamp-pictures.tar.gz"
# a copy that was not finished is never left looking like a good one
trap 'rm -f "$database.part" "$pictures.part"' EXIT

$compose exec -T postgres pg_dump -U "${POSTGRES_USER:-shop}" -d "${POSTGRES_DB:-shop}" -Fc >"$database.part"
$compose exec -T api tar -czf - -C /data/uploads . >"$pictures.part"
mv "$database.part" "$database"
mv "$pictures.part" "$pictures"

# only after a good copy was made
find "$folder" -name '*-database.dump' -mtime +"$keep" -delete
find "$folder" -name '*-pictures.tar.gz' -mtime +"$keep" -delete

echo "Backup $stamp saved: $database and $pictures"
