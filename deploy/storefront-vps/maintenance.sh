#!/usr/bin/env bash
# Root-owned. Runs the named storefront maintenance jobs through loopback, in
# order. Every job runs even when an earlier one fails; any failure fails the unit.
set -euo pipefail
export PATH=/usr/sbin:/usr/bin:/sbin:/bin
runtime_env=/etc/khanect/perfume-aura-storefront.env
[[ $# -gt 0 ]] || { echo 'Name at least one maintenance job.' >&2; exit 2; }
secret=$(sed -n 's/^STOREFRONT_MAINTENANCE_SECRET=//p' "$runtime_env" | tail -n 1)
# Compose drops one matching pair of quotes around an env value; do the same.
if [[ "$secret" =~ ^\'(.*)\'$ || "$secret" =~ ^\"(.*)\"$ ]]; then secret=${BASH_REMATCH[1]}; fi
[[ "$secret" =~ ^[A-Za-z0-9._~+/=-]{32,}$ ]] || { echo 'The maintenance secret is missing or malformed.' >&2; exit 2; }
failed=0
for job in "$@"; do
  [[ "$job" =~ ^[a-z][a-z-]+$ ]] || { echo 'Invalid maintenance job name.' >&2; exit 2; }
  # The header goes through standard input, so no process list shows the secret.
  if ! printf 'header = "Authorization: Bearer %s"\n' "$secret" | curl --config - \
    --fail-with-body --silent --show-error --connect-timeout 10 --max-time 100 \
    --request POST --write-out '\n' "http://127.0.0.1:3031/api/internal/$job"; then
    echo "Maintenance job failed: $job" >&2
    failed=1
  fi
done
exit "$failed"
