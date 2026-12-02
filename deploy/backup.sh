#!/usr/bin/env bash
# Daily database dump, kept a year in /var/backups/petalboard (each is well under 1 MB).
# Copy these off the server too (or use "Download full backup" in the app's Settings).
set -euo pipefail
DIR=/var/backups/petalboard
mkdir -p "$DIR" && chmod 700 "$DIR"
FILE="$DIR/petalboard-$(date +%F).dump"
sudo -u postgres pg_dump -Fc petalboard > "$FILE"
find "$DIR" -name 'petalboard-*.dump' -mtime +365 -delete
# Off the server: if /usr/local/bin/petalboard-offsite exists it gets the dump to copy elsewhere
# (planned: the private Object Storage bucket petalboard-backups; not set up yet).
if [ -x /usr/local/bin/petalboard-offsite ]; then
  /usr/local/bin/petalboard-offsite "$FILE" || echo "offsite copy failed" >&2
fi
