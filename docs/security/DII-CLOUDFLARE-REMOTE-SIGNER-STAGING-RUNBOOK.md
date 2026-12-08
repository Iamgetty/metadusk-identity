# DII Cloudflare remote signer — non-production provisioning runbook

Status: procedure only. This document does not mean credentials have been generated, installed, or activated.

## Scope and safety

This runbook configures only the non-production DII runtime and the dedicated `metadusk-dii-signer` Cloudflare Worker defined by `apps/identity-core/wrangler.dii-signer.toml`. The dedicated Worker has no MTS binding, route, or backend proxy. Do not use the shared `metadusk-identity` Worker for DII signing. This runbook does not authorize production changes, database changes, or IAM changes.

Keep the currently working local staging signer in place until the remote signer has passed an authenticated health check and a complete DII token-signing/verification round trip. Do not remove or overwrite the local key as part of provisioning.

Never paste private JWKs, shared secrets, customer tokens, or secret-store values into tickets, chat, shell history, CI logs, or Git. Generate fresh key material in an approved secret-management environment. Discard any previously generated or potentially exposed key material.

## Exact configuration contract

The Worker accepts two secret-text bindings:

- `MDI_SIGNING_KEYS_JSON`: JSON containing the active key and key records.
- `MDI_SIGNER_SHARED_SECRET`: high-entropy random secret of at least 32 characters.

The DII backend requires:

- `IDENTITY_SIGNER_URL`: HTTPS Worker origin only, with no path, query, fragment, username, or password. Set this to the actual `metadusk-dii-signer` workers.dev URL shown by Cloudflare after the dedicated Worker is deployed. Do not substitute the shared `metadusk-identity` Worker URL.
- `IDENTITY_SIGNER_SHARED_SECRET`: exactly the same value as the Worker shared-secret binding.
- `IDENTITY_SIGNING_PUBLIC_KEYS_JSON`: public-key-only JSON matching the Worker key IDs and public JWKs.

The key JSON shape is:

```json
{
  "activeKid": "mdi-staging-ed25519-2026-12",
  "keys": [
    {
      "kid": "mdi-staging-ed25519-2026-12",
      "publicJwk": {
        "kty": "OKP",
        "crv": "Ed25519",
        "x": "<43-character-base64url-public-key>",
        "use": "sig",
        "alg": "EdDSA",
        "kid": "mdi-staging-ed25519-2026-12"
      },
      "privateJwk": {
        "kty": "OKP",
        "crv": "Ed25519",
        "x": "<same-public-key>",
        "d": "<43-character-base64url-private-key>",
        "use": "sig",
        "alg": "EdDSA",
        "kid": "mdi-staging-ed25519-2026-12"
      }
    }
  ]
}
```

The Worker receives the complete JSON, including the private JWK. The DII backend receives only the public-key set:

```json
{
  "activeKid": "mdi-staging-ed25519-2026-12",
  "keys": [
    {
      "kid": "mdi-staging-ed25519-2026-12",
      "publicJwk": {
        "kty": "OKP",
        "crv": "Ed25519",
        "x": "<43-character-base64url-public-key>",
        "use": "sig",
        "alg": "EdDSA",
        "kid": "mdi-staging-ed25519-2026-12"
      }
    }
  ]
}
```

Use a unique, immutable `kid` for each key. The active key must be present in the public key set. Keep previous public keys in the backend configuration for as long as tokens signed by those keys must remain verifiable. Only the active key's private JWK belongs in the Worker signing configuration.

## Provisioning sequence

Use the pinned Wrangler CLI version `4.171.1` for every command below. The repository CI validates the dedicated Worker bundle with Wrangler's `--dry-run` mode; that validation does not deploy or activate a Worker.

1. Generate a fresh Ed25519 key pair and a separate cryptographically random shared secret in an approved secret-management environment. Do not use a key or secret previously printed, pasted, or otherwise exposed.
2. Validate that the public JWK and private JWK have matching `x` values, correct Ed25519 metadata, canonical base64url encoding, and the same `kid`.
3. Deploy only the dedicated DII signer using `npx --yes wrangler@4.171.1 deploy --config apps/identity-core/wrangler.dii-signer.toml` from the repository root. Install each secret interactively, without putting values in command arguments or shell history: `npx --yes wrangler@4.171.1 secret put MDI_SIGNING_KEYS_JSON --config apps/identity-core/wrangler.dii-signer.toml` and `npx --yes wrangler@4.171.1 secret put MDI_SIGNER_SHARED_SECRET --config apps/identity-core/wrangler.dii-signer.toml`. Confirm the selected Worker is `metadusk-dii-signer` before entering either value. Do not modify or deploy the shared `metadusk-identity` Worker; do not add MTS bindings or routes.
4. Install the dedicated signer's shared secret and public-only key JSON in the DII staging runtime's approved secret source. Keep file-based environment material owner-only (root-owned, mode 0600 or stricter) and do not put private JWK material on the DII backend.
5. Set `IDENTITY_SIGNER_URL` to the Worker origin above. Preserve the local signer configuration as a documented rollback path; do not silently fall back to local signing if the remote signer is configured but unhealthy.
6. Restart only the DII staging service during an approved maintenance window, after checking the exact compose/service target and rollback command. Do not restart MTS or change the shared Worker.
7. From the DII runtime, call the signer's authenticated `GET /internal/signing/v1/health`. It must return `status: ready`, the exact active `kid`, and the expected key-ID list. An unauthenticated request must remain HTTP 401.
8. Execute a synthetic DII token issuance through the backend. Verify the resulting Ed25519 signature locally against the published public key and verify the token through DII's normal verification path. Confirm the signer does not log request bodies, tokens, signatures, or secrets.
9. Check DII readiness and the staging smoke suite. Confirm MTS health and parser readiness are unchanged. If any check fails, restore the prior local signer configuration and restart only the DII staging service.
10. Record only non-secret evidence: timestamps, key IDs, deployment/config revision identifiers, HTTP statuses, test result summaries, and operator approvals. Never record key values or shared secrets.

## Rollback and rotation

- Rollback means restoring the previous DII staging signer configuration; do not delete the local private-key file until the remote path has been accepted and a separate retirement decision is approved.
- For rotation, add the new public JWK to the DII public-key set before activating the new Worker key. Switch the Worker active key and DII active `kid` together. Retain old public keys until all corresponding tokens have expired or been revoked.
- If private key material or the shared secret is suspected exposed, stop remote signing, generate a new key and shared secret, rotate, and assess/revoke tokens signed under the affected key. Do not reuse exposed material.

## Current observed baseline

At the last non-production inspection:

- The Worker signer route was reachable and rejected unauthenticated requests with HTTP 401.
- The shared `metadusk-identity` Worker previously received these secret names, but those bindings are not the DII signer deployment. The dedicated `metadusk-dii-signer` Worker must be provisioned independently.
- The DII staging container still used its local staging signing-key provider and private-key file.
- No remote signing round trip had been completed.

Therefore remote signing remains **not configured** until the sequence above has been executed and the cryptographic round trip has passed.

## Automated staging qualification

After the Worker secret bindings and DII public-only signer configuration have been installed through the approved protected secret channels, run the qualification from the DII staging runtime:

```sh
cd apps/identity-core
npm run conformance:signing:cloudflare
```

The runtime must set `NODE_ENV=staging`, `IDENTITY_REMOTE_SIGNING_QUALIFICATION=true`, `IDENTITY_ALLOW_CONFORMANCE_SIGNING=true`, and a reserved matching `IDENTITY_CONFORMANCE_TENANT_ID` / `IDENTITY_CONFORMANCE_SIGNING_KEY_NAMESPACE` pair. The signer URL, shared secret, public-only JWK set and issuer must come from protected runtime configuration; never put secret values in the command line or repository.

The command performs an authenticated remote signer health check, signs a synthetic JWT through the Cloudflare Worker, verifies the returned signature locally, fetches the DII discovery document and live `/oauth2/jwks` response, compares the published key set with the configured public keys, independently verifies the JWT using the live JWKS, and confirms tampered signatures are rejected. It emits only a redacted pass/fail report and public key identifiers. It refuses production, non-staging, non-synthetic tenant namespaces, or missing explicit signing authorization.

A successful command is the required remote signing round-trip and JWKS staging evidence. Unit tests with mocked fetch responses are not a substitute for this live qualification.
