#!/usr/bin/env bash
set -euo pipefail

: "${METADUSK_VERIFICATION_IMAGE:?Set METADUSK_VERIFICATION_IMAGE to the reviewed MTS image}"
readonly secret_name="metadusk/identity/providers/smileid/sandbox"
readonly region="eu-north-1"
readonly volume="mts-smileid-credentials"

docker volume create --driver local \
  --opt type=tmpfs \
  --opt device=tmpfs \
  --opt o=size=64k,uid=65532,gid=65532,mode=0700 \
  "$volume" >/dev/null

# SecretString flows directly from Secrets Manager through stdin into a
# non-networked, non-root helper container. It is never written to host disk,
# command arguments, environment variables, or command output.
aws secretsmanager get-secret-value \
  --region "$region" \
  --secret-id "$secret_name" \
  --query SecretString \
  --output text |
docker run --rm --interactive \
  --network none \
  --read-only \
  --user 65532:65532 \
  --cap-drop ALL \
  --security-opt no-new-privileges:true \
  --pids-limit 8 \
  --memory 64m \
  --memory-swap 64m \
  --log-driver none \
  --mount "type=volume,source=$volume,target=/run/metadusk-secrets,volume-nocopy" \
  --entrypoint /nodejs/bin/node \
  "$METADUSK_VERIFICATION_IMAGE" \
  --input-type=module \
  -e '
    import fs from "node:fs";
    import { randomUUID } from "node:crypto";
    const chunks = [];
    let size = 0;
    for await (const chunk of process.stdin) {
      size += chunk.length;
      if (size > 4096) throw new Error("Secret payload exceeds the configured limit.");
      chunks.push(Buffer.from(chunk));
    }
    const raw = Buffer.concat(chunks);
    try {
      const parsed = JSON.parse(raw.toString("utf8"));
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed) ||
          Object.keys(parsed).length !== 2 ||
          Object.keys(parsed).some(key => key !== "partner_id" && key !== "api_key") ||
          typeof parsed.partner_id !== "string" || parsed.partner_id.length < 1 || parsed.partner_id.length > 128 ||
          typeof parsed.api_key !== "string" || parsed.api_key.length < 1 || parsed.api_key.length > 512) {
        throw new Error("Secret payload schema is invalid.");
      }
      const target = "/run/metadusk-secrets/smile-id.json";
      const temporary = target + "." + randomUUID() + ".tmp";
      fs.writeFileSync(temporary, JSON.stringify({
        partner_id: parsed.partner_id,
        api_key: parsed.api_key
      }), { mode: 0o400, flag: "wx" });
      fs.renameSync(temporary, target);
      fs.chmodSync(target, 0o400);
    } finally {
      raw.fill(0);
      for (const chunk of chunks) chunk.fill(0);
    }
  '

echo "Smile ID sandbox secret prepared in ephemeral Docker tmpfs."
