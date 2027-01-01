#!/usr/bin/env bash
# Nightly backup: database dump + a mirror of the bucket to Backblaze B2.
# Cron (as the deploy user):  30 3 * * * ~/blobstorage/backup.sh >> ~/blobstorage/backup.log 2>&1
set -euo pipefail
cd "$(dirname "$0")"
set -a; source .env; set +a
COMPOSE="docker compose -f docker-compose.prod.yml"
STAMP=$(date +%F)
mkdir -p backups

$COMPOSE exec -T postgres pg_dump -U blob -d blobstorage | gzip > "backups/db-$STAMP.sql.gz"
find backups -name 'db-*.sql.gz' -mtime +7 -delete
echo "$(date -Is) database dumped"

if [[ -n "${B2_KEY_ID:-}" ]]; then
  # The mc image has no shell, so each mirror is its own run.
  mc() {
    docker run --rm --network blobstorage_default -v "$PWD/backups:/backups:ro" \
      -e MC_HOST_src="http://${MINIO_ROOT_USER}:${MINIO_ROOT_PASSWORD}@minio:9000" \
      -e MC_HOST_b2="https://${B2_KEY_ID}:${B2_APP_KEY}@${B2_ENDPOINT#https://}" \
      cgr.dev/chainguard/minio-client:latest "$@"
  }
  mc mirror --overwrite --remove src/blobstore "b2/${B2_BUCKET}/blobstore"
  mc mirror --overwrite /backups "b2/${B2_BUCKET}/db"
  echo "$(date -Is) bucket mirrored to B2"
fi
