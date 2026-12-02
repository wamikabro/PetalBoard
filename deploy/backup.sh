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
# That copy leaves out the rows of two logs, so it stays ~0.25 MB and grows only with the shop's real data
# (the free 20 GB then lasts ~25 years without deleting anything):
#  - applied_changes: makes a phone's repeated save count once; the server keeps 180 days (~6 MB in a dump).
#  - edit_log: who changed what. It only grows, so it goes up in pieces instead: each night only the rows
#    not sent before, as log/YYYY/MM/edits-<first id>-<last id>.json.gz (one JSON row per line, ~10 MB a year).
#    The last id sent is kept in $STATE; a night that fails is caught up the next night.
#    To put the log back: gunzip, then load each line, e.g. with jsonb_populate_record(NULL::edit_log, line).
STATE=/var/lib/petalboard/offsite-edit-log-last-id
if [ -x /usr/local/bin/petalboard-offsite ]; then
  SLIM=$(mktemp --suffix=.dump)
  sudo -u postgres pg_dump -Fc --exclude-table-data=applied_changes --exclude-table-data=edit_log petalboard > "$SLIM"
  /usr/local/bin/petalboard-offsite "$SLIM" "$(basename "$FILE")" || echo "offsite copy failed" >&2
  rm -f "$SLIM"

  mkdir -p "$(dirname "$STATE")"
  LAST=$(cat "$STATE" 2>/dev/null || echo 0)
  TOP=$(sudo -u postgres psql -d petalboard -Atc "SELECT coalesce(max(id), 0) FROM edit_log")
  if [ "$TOP" -gt "$LAST" ]; then
    LOG=$(mktemp --suffix=.json.gz)
    sudo -u postgres psql -d petalboard -Atc \
      "SELECT row_to_json(l) FROM edit_log l WHERE id > $LAST AND id <= $TOP ORDER BY id" | gzip -9 > "$LOG"
    if /usr/local/bin/petalboard-offsite "$LOG" "log/$(date -u +%Y/%m)/edits-$((LAST + 1))-$TOP.json.gz"; then
      echo "$TOP" > "$STATE"
    else
      echo "offsite edit log failed (will retry tomorrow from id $((LAST + 1)))" >&2
    fi
    rm -f "$LOG"
  fi
fi
