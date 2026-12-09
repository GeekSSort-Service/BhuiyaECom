#!/bin/sh
# Puts a backup back. The shop is closed for a moment.
#   pnpm restore 20261201-103000        (the time in the backup's file names)
# The database that was there is kept beside the new one as `<db>_before_restore`, until the next restore.
# Pictures are added back; none is deleted. COMPOSE and BACKUP_DIR as in backup.sh.
set -eu
cd "$(dirname "$0")/../.."   # the repo root: its compose.yaml and .env
compose=${COMPOSE:-kiri compose}
folder=${BACKUP_DIR:-backups}   # git-ignored

DB="${POSTGRES_DB:-shop}"
DBUSER="${POSTGRES_USER:-shop}"
stamp=${1:?say which backup: pnpm restore <time in its file names>}
database="$folder/$stamp-database.dump"
pictures="$folder/$stamp-pictures.tar.gz"
if [ ! -s "$database" ] || [ ! -s "$pictures" ]; then
  echo "There is no complete backup $stamp in $folder/" >&2
  exit 1
fi

printf 'This replaces the shop database with the backup of %s. Everything entered since then goes away.\nType yes to go on: ' "$stamp"
read -r answer
[ "$answer" = yes ] || { echo "Nothing was changed."; exit 1; }

db() { $compose exec -T postgres "$@"; }

# into a new database first: if the backup is damaged, the shop is not touched
db dropdb -U "$DBUSER" --if-exists "${DB}_restore"
db createdb -U "$DBUSER" "${DB}_restore"
db pg_restore -U "$DBUSER" -d "${DB}_restore" --exit-on-error --no-owner <"$database"
tar -tzf "$pictures" >/dev/null

$compose stop api
db dropdb -U "$DBUSER" --if-exists --force "${DB}_before_restore"
db psql -q -U "$DBUSER" -d postgres -v ON_ERROR_STOP=1 \
  -c "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '$DB' AND pid <> pg_backend_pid()" \
  -c "ALTER DATABASE $DB RENAME TO ${DB}_before_restore" \
  -c "ALTER DATABASE ${DB}_restore RENAME TO $DB" >/dev/null

# starts the server again; the tables of an older backup are brought up to date first
$compose up -d --wait
$compose exec -T api tar -xzf - -C /data/uploads <"$pictures"

echo "Backup $stamp is back."
