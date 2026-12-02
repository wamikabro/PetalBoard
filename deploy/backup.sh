#!/usr/bin/env bash
# Daily database dump, kept a year in /var/backups/petalboard (each is well under 1 MB).
# Copy these off the server too (or use "Download full backup" in the app's Settings).
set -euo pipefail
DIR=/var/backups/petalboard
mkdir -p "$DIR" && chmod 700 "$DIR"
FILE="$DIR/petalboard-$(date +%F).dump"
sudo -u postgres pg_dump -Fc petalboard > "$FILE"
find "$DIR" -name 'petalboard-*.dump' -mtime +365 -delete
# Off the server: a copy in the private Object Storage bucket petalboard-backups (deploy/offsite.sh).
# That copy leaves out the rows of applied_changes (the log that makes a phone's repeated save count once;
# the server keeps 180 days of it, ~6 MB in a dump). Without it a dump is ~0.25 MB and grows only with
# the shop's real data, so the free 20 GB lasts ~25 years without deleting anything.
if [ -x /usr/local/bin/petalboard-offsite ]; then
  SLIM=$(mktemp --suffix=.dump)
  sudo -u postgres pg_dump -Fc --exclude-table-data=applied_changes petalboard > "$SLIM"
  /usr/local/bin/petalboard-offsite "$SLIM" "$(basename "$FILE")" || echo "offsite copy failed" >&2
  rm -f "$SLIM"
fi
