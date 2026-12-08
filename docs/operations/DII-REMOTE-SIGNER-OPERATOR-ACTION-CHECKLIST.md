# DII remote signer — operator action checklist

**Scope:** DII remote-signing code, the dedicated `metadusk-dii-signer` Cloudflare Worker, and DII staging runtime only.  
**Do not:** change MTS resources/configuration, the shared `metadusk-identity` Worker, production, or the local staging private-key file.

## What this enables

The code change in PR #162 adds the missing runtime selector `builtin:cloudflare-remote`. The current DII staging service continues using its local signer. A dedicated Worker definition now exists at `apps/identity-core/wrangler.dii-signer.toml`; it must be deployed and provisioned independently. Secrets previously saved on the shared Worker are not considered provisioned for DII. Do not treat saved secrets or green CI as a live signer health check.

## 1. Generate fresh credentials in a trusted environment

Use a trusted workstation or approved secrets-management tool. Do not use credentials previously generated or shared. Do not paste any values into ChatGPT, GitHub, tickets, shell command arguments, or logs.

Generate:
- One Ed25519 key pair.
- One independent cryptographically random shared secret with at least 32 characters.
- One immutable key ID, for example `mdi-staging-ed25519-2026-12`.

Construct the Worker key JSON using the shape in [the remote signer runbook](../security/DII-CLOUDFLARE-REMOTE-SIGNER-STAGING-RUNBOOK.md#exact-configuration-contract). Verify the public and private JWKs have the same `x`, the same `kid`, and valid Ed25519 metadata.

Construct a separate backend JSON containing **only** `activeKid`, `kid`, and each `publicJwk`. Never put `privateJwk` or `d` in the backend configuration.

## 2. Install the two Cloudflare Worker secrets

From the repository root, use the repository's pinned Wrangler CLI version (`4.171.1`) and deploy only the dedicated Worker:

```sh
npx --yes wrangler@4.171.1 deploy --config apps/identity-core/wrangler.dii-signer.toml
```

Then in the Cloudflare dashboard:
1. Open **Workers & Pages** and select `metadusk-dii-signer`.
2. Open **Settings → Variables and Secrets**.
3. Add/update these as **Secret**, not plaintext variables:
   - `MDI_SIGNING_KEYS_JSON` — full key JSON including the private JWK.
   - `MDI_SIGNER_SHARED_SECRET` — independent shared secret.
4. Save both. Do not add MTS bindings or routes, and do not modify or deploy the shared `metadusk-identity` Worker.

The Worker secret values must remain visible only to the authorized operator. Confirm completion by reporting the two binding names only, never their values.

## 3. Install DII backend configuration

The existing Compose service reads `/etc/metadusk-identity/identity.env`. An authorized host operator must update that file through the approved secure host-access path, with root ownership and mode `0600` (or stricter).

Set:
```text
IDENTITY_SIGNING_KEY_PROVIDER_MODULE=builtin:cloudflare-remote
IDENTITY_SIGNER_URL=<dedicated-metadusk-dii-signer-workers-dev-origin>
IDENTITY_SIGNER_SHARED_SECRET=<same shared secret as Worker>
IDENTITY_SIGNING_PUBLIC_KEYS_JSON=<public-only JWK JSON>
```

Keep the previous local signer provider and local key file intact as rollback material. Do not place the private JWK on the DII host. Do not place secret values in Git, a PR, or an ordinary environment dump.

**Important:** do not restart the service as part of this checklist. First confirm PR #162 is merged and CI is green; then request/approve a separate DII-only staging change with the exact service target and rollback command.

## 4. Send back only this non-secret confirmation

- PR #162 merged and CI green: yes/no
- Cloudflare secret binding names installed: `MDI_SIGNING_KEYS_JSON`, `MDI_SIGNER_SHARED_SECRET`
- Backend variables installed: `IDENTITY_SIGNING_KEY_PROVIDER_MODULE`, `IDENTITY_SIGNER_URL`, `IDENTITY_SIGNER_SHARED_SECRET`, `IDENTITY_SIGNING_PUBLIC_KEYS_JSON`
- Backend file owner/mode confirmed: yes/no
- Local signer rollback files preserved: yes/no

Do not send key material, shared secrets, screenshots showing values, or environment-file contents.

## 5. What happens after confirmation

The DII operator can then perform the separately approved DII-only staging restart, authenticated signer health check, synthetic token-signing round trip, live JWKS/discovery verification, tamper-rejection test, and rollback check. Passing those tests qualifies this staging integration only; it does not authorize production.
