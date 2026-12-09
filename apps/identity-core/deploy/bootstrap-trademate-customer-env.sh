#!/usr/bin/env bash
# Securely materialize the TradeMate customer DII runtime configuration on its
# dedicated TradeMate host. Secret values are streamed from Secrets Manager to
# a local Python process and are never printed or written to command output.
set -euo pipefail
umask 077

readonly REGION="eu-north-1"
readonly SECRET_ID="trademate/staging/dii-identity"
readonly ROOT="/etc/metadusk-identity"
readonly IDENTITY_ISSUER="https://metadusk-identity.metadusk.workers.dev"
readonly TOKEN_AUDIENCES="metadusk-platform"
readonly ACCESS_AUD="9be0a385b17f36bd86608bce223541cee4e0fcd69b38267928a622c828fb4a1c"
readonly PREVIOUS_JWK='[{"kty":"EC","crv":"P-384","x":"XX-FrVVlOkFkxABj-LqlX5Tc_DV0-ur7FVjr8Z4M798QfHT02mGVyzbKeJbT5PKM","y":"uafLZrRFZRivviJ5qZiZJIOZAsH6p8C2UZa4gWwLVBp3ykN4X50C6X-1mSlXESxn","use":"sig","alg":"ES384","kid":"aws-email-d6499277cfdd3449de20e452"}]'

if [[ "$(id -u)" -ne 0 ]]; then
  echo "Run this bootstrap as root." >&2
  exit 1
fi
command -v aws >/dev/null
command -v python3 >/dev/null
test -s /var/lib/metadusk-identity/aws-workload-signing-key.pem

install -d -o root -g root -m 0700 "$ROOT" "$ROOT/certs"

aws secretsmanager get-secret-value \
  --region "$REGION" \
  --secret-id "$SECRET_ID" \
  --query SecretString \
  --output text |
python3 -c '
import json, os, pathlib, sys
secret = json.load(sys.stdin)
keys = ("TRADEMATE_IDENTITY_DATABASE_URL", "IDENTITY_CUSTOMER_TOTP_ENCRYPTION_KEY")
for key in keys:
    value = secret.get(key)
    if not isinstance(value, str) or not value or any(c in value for c in "\\r\\n\\0"):
        raise SystemExit("Required TradeMate secret field is missing or malformed.")
path = pathlib.Path("/etc/metadusk-identity/trademate-customer.env")
temporary = path.with_suffix(".env.tmp")
temporary.write_text("\\n".join(key + "=" + secret[key] for key in keys) + "\\n")
os.chown(temporary, 0, 0)
os.chmod(temporary, 0o600)
os.replace(temporary, path)
'

cat > "$ROOT/identity.env" <<EOF
IDENTITY_ISSUER=$IDENTITY_ISSUER
IDENTITY_TOKEN_AUDIENCES=$TOKEN_AUDIENCES
EOF
cat > "$ROOT/workload-oidc.env" <<EOF
IDENTITY_AWS_WORKLOAD_ACCESS_AUD=$ACCESS_AUD
IDENTITY_AWS_WORKLOAD_PREVIOUS_PUBLIC_KEYS_JSON=$PREVIOUS_JWK
EOF
chown root:root "$ROOT/identity.env" "$ROOT/workload-oidc.env"
chmod 0600 "$ROOT/identity.env" "$ROOT/workload-oidc.env"

curl --fail --silent --show-error \
  https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem \
  --output "$ROOT/certs/rds-global-bundle.pem"
chown root:root "$ROOT/certs/rds-global-bundle.pem"
chmod 0644 "$ROOT/certs/rds-global-bundle.pem"

# Report only file metadata, never file contents.
stat -c '%n present mode=%a bytes=%s' \
  "$ROOT/identity.env" \
  "$ROOT/trademate-customer.env" \
  "$ROOT/workload-oidc.env" \
  "$ROOT/certs/rds-global-bundle.pem"
