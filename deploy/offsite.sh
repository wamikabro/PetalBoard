#!/usr/bin/env bash
# Copy one backup file to the private Object Storage bucket petalboard-backups (Oracle Always Free: 20 GB).
# Installed as /usr/local/bin/petalboard-offsite by setup.sh and called by petalboard-backup after each dump.
#
# The server signs in as itself (instance principal): dynamic group "petalboard-server" + policy
# "petalboard-server-backups", which only allows adding files to that bucket, not reading, overwriting or
# deleting them. So no keys are kept on the server, and a broken-into server cannot wipe the copies.
# Each upload gets a new name (date + time), because overwriting is not allowed.
set -euo pipefail
FILE=$1
BASE=${2:-$(basename "$FILE")}   # name to store it under (default: the file's own name)
BUCKET=${OFFSITE_BUCKET:-petalboard-backups}
NS=${OFFSITE_NAMESPACE:-ide7sln2p3z8}
OCI=/opt/oci-cli/bin/oci
NAME="db/$(date -u +%Y/%m)/${BASE%.*}-$(date -u +%H%M%S).${BASE##*.}"
SUPPRESS_LABEL_WARNING=True "$OCI" os object put --auth instance_principal --namespace "$NS" \
  -bn "$BUCKET" --name "$NAME" --file "$FILE" --no-overwrite --no-multipart >/dev/null
echo "offsite: $NAME"
