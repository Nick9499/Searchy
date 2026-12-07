#!/bin/bash
set -e

COMPOSE_ARGS=${1:-""}
# shellcheck disable=SC2086
CONTAINER_CMD="docker compose $COMPOSE_ARGS exec -T openbao bao"

echo "==> Checking OpenBao status..."
$CONTAINER_CMD status || true

echo "==> Enabling Transit secrets engine & creating searchy-app-key..."
$CONTAINER_CMD secrets enable transit 2>/dev/null || true
$CONTAINER_CMD write -f transit/keys/searchy-app-key

echo "==> Ensuring KV v2 secrets engine at secret/..."
$CONTAINER_CMD secrets enable -path=secret kv-v2 2>/dev/null || true

echo "==> Writing least-privilege policy searchy-app..."
$CONTAINER_CMD policy write searchy-app - <<'EOF'
path "transit/encrypt/searchy-app-key" {
  capabilities = ["update"]
}
path "transit/decrypt/searchy-app-key" {
  capabilities = ["update"]
}
path "secret/data/searchy*" {
  capabilities = ["read"]
}
EOF

echo "==> Enabling AppRole auth and creating searchy-app role..."
$CONTAINER_CMD auth enable approle 2>/dev/null || true
$CONTAINER_CMD write auth/approle/role/searchy-app \
  token_policies="searchy-app" \
  token_ttl=1h \
  token_max_ttl=4h

echo "==> Fetching AppRole Role ID & Secret ID (put these in .env):"
echo "OPENBAO_ROLE_ID=$($CONTAINER_CMD read -field=role_id auth/approle/role/searchy-app/role-id)"
echo "OPENBAO_SECRET_ID=$($CONTAINER_CMD write -f -field=secret_id auth/approle/role/searchy-app/secret-id)"
