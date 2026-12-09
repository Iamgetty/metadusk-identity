#!/bin/sh
set -eu

if [ "${NODE_ENV:-}" = "staging" ] && [ "${IDENTITY_STAGING_DURABLE:-false}" != "true" ]; then
  secret_dir=/var/lib/metadusk-identity
  test -r "$secret_dir/db-password"
  test -r "$secret_dir/mfa-encryption-key"
  test -r "$secret_dir/signing-key.pem"
  db_password=$(cat "$secret_dir/db-password")
  export IDENTITY_MFA_ENCRYPTION_KEY=$(cat "$secret_dir/mfa-encryption-key")
  export DATABASE_URL="postgresql://dii_staging:${db_password}@identity-db:5432/metadusk_identity"
  unset db_password
fi

node scripts/self-hosted-preflight.mjs
exec node src/index.mjs
