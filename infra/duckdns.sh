#!/usr/bin/env bash
# Keeps the DuckDNS name pointing at this server. Cron: */10 * * * * ~/blobstorage/duckdns.sh
set -euo pipefail
cd "$(dirname "$0")"
set -a; source .env; set +a
curl -fsS "https://www.duckdns.org/update?domains=${DOMAIN%%.duckdns.org}&token=${DUCKDNS_TOKEN}&ip=" && echo
