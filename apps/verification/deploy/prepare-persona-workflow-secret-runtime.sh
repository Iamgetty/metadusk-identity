#!/usr/bin/env bash
set -euo pipefail

readonly secret_name="metadusk/staging/persona-workflow/runtime"
readonly region="eu-north-1"
readonly secret_dir="/run/metadusk-mts-secrets"
readonly secret_file="$secret_dir/persona-workflow-secrets.json"

command -v aws >/dev/null
command -v python3 >/dev/null
test "$(findmnt -n -o FSTYPE --target /run)" = tmpfs

# Credentials are staged only in host memory and are readable by the MTS API UID.
install -d --owner 65532 --group 65532 --mode 0700 "$secret_dir"

# The response flows directly into Python stdin; it is never placed in a
# shell variable, command argument, environment variable, or log.
aws secretsmanager get-secret-value \
  --region "$region" \
  --secret-id "$secret_name" \
  --query SecretString \
  --output text |
python3 -c '
import json, os, re, sys, uuid

directory = "/run/metadusk-mts-secrets"
target = os.path.join(directory, "persona-workflow-secrets.json")
raw = bytearray(sys.stdin.buffer.read(4097))
encoded = bytearray()
temporary = None
try:
    if len(raw) < 2 or len(raw) > 4096:
        raise SystemExit("Persona Sandbox secret payload size is invalid.")
    try:
        parsed = json.loads(raw)
    except Exception:
        raise SystemExit("Persona Sandbox secret payload is invalid JSON.")
    if (not isinstance(parsed, dict) or set(parsed) != {"apiKey", "inquiryTemplateId"} or
        not isinstance(parsed["apiKey"], str) or
        not re.fullmatch(r"persona_sandbox_[A-Za-z0-9._~-]{8,}", parsed["apiKey"]) or
        not isinstance(parsed["inquiryTemplateId"], str) or
        not re.fullmatch(r"itmpl_[A-Za-z0-9]+", parsed["inquiryTemplateId"])):
        raise SystemExit("Persona Sandbox secret schema or credential format is invalid.")
    encoded = bytearray(json.dumps({
        "apiKey": parsed["apiKey"],
        "inquiryTemplateId": parsed["inquiryTemplateId"]
    }, separators=(",", ":")).encode("utf-8"))
    temporary = os.path.join(directory, ".persona-workflow-" + uuid.uuid4().hex + ".tmp")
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
finally:
    raw[:] = b"\\x00" * len(raw)
    encoded[:] = b"\\x00" * len(encoded)
    if temporary is not None:
        try:
            os.unlink(temporary)
        except FileNotFoundError:
            pass
'

echo "Persona Sandbox runtime credentials prepared in host /run tmpfs."
