#!/usr/bin/env bash
set -euo pipefail

readonly secret_name="metadusk/identity/providers/smileid/sandbox"
readonly region="eu-north-1"
readonly secret_dir="/run/metadusk-mts-secrets"
readonly secret_file="$secret_dir/smile-id.json"

: "${METADUSK_VERIFICATION_IMAGE:?Set METADUSK_VERIFICATION_IMAGE to the reviewed MTS image}"
command -v aws >/dev/null
command -v python3 >/dev/null
test "$(findmnt -n -o FSTYPE --target /run)" = tmpfs

# /run is a host tmpfs. The directory and credential file are memory-only,
# readable by the non-root API UID, and disappear when the host stops.
install -d --owner 65532 --group 65532 --mode 0700 "$secret_dir"

# The Secrets Manager response is piped directly to Python stdin. No secret is
# put in shell variables, command arguments, environment variables, or logs.
aws secretsmanager get-secret-value \
  --region "$region" \
  --secret-id "$secret_name" \
  --query SecretString \
  --output text |
python3 -c '
import json, os, sys, uuid

directory = "/run/metadusk-mts-secrets"
target = os.path.join(directory, "smile-id.json")
raw = bytearray(sys.stdin.buffer.read(4097))
temporary = None
encoded = bytearray()
try:
    if len(raw) < 2 or len(raw) > 4096:
        raise SystemExit("Smile ID sandbox secret payload size is invalid.")
    try:
        parsed = json.loads(raw)
    except Exception:
        raise SystemExit("Smile ID sandbox secret payload is invalid JSON.")
    if (not isinstance(parsed, dict) or set(parsed) != {"partner_id", "api_key"} or
        not isinstance(parsed["partner_id"], str) or not 1 <= len(parsed["partner_id"]) <= 128 or
        not isinstance(parsed["api_key"], str) or not 1 <= len(parsed["api_key"]) <= 512):
        raise SystemExit("Smile ID sandbox secret schema is invalid.")
    encoded = bytearray(json.dumps({
        "partner_id": parsed["partner_id"],
        "api_key": parsed["api_key"]
    }, separators=(",", ":")).encode("utf-8"))
    temporary = os.path.join(directory, ".smile-id-" + uuid.uuid4().hex + ".tmp")
    flags = os.O_WRONLY | os.O_CREAT | os.O_EXCL | getattr(os, "O_NOFOLLOW", 0)
    descriptor = os.open(temporary, flags, 0o400)
    try:
        os.fchown(descriptor, 65532, 65532)
        os.fchmod(descriptor, 0o400)
        with os.fdopen(descriptor, "wb", closefd=False) as output:
            output.write(encoded)
            output.flush()
            os.fsync(descriptor)
    finally:
        os.close(descriptor)
    os.replace(temporary, target)
    temporary = None
    os.chown(target, 65532, 65532)
    os.chmod(target, 0o400)
    encoded[:] = b"\\x00" * len(encoded)
finally:
    raw[:] = b"\\x00" * len(raw)
    if temporary is not None:
        try:
            os.unlink(temporary)
        except FileNotFoundError:
            pass
'

echo "Smile ID sandbox secret prepared in host /run tmpfs."
