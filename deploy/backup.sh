#!/bin/sh
# Save a compressed copy of the database into backups/. Contains personal data: keep it private.
set -eu
cd "$(dirname "$0")/.."
umask 077
mkdir -p backups
file="backups/lamatna-$(date +%F-%H%M).sql"
docker compose exec -T db sh -c 'exec mysqldump -h127.0.0.1 -ulamatna -p"$MYSQL_PASSWORD" --single-transaction --no-tablespaces lamatna' > "$file"
gzip "$file"
echo "Saved $file.gz"
