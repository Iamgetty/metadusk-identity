# Ed25519 signing-key rotation runbook

This runbook applies to the remote signer proposed in Metadusk Identity PR #66. It is an operator procedure, not authorization to create secrets, change Cloudflare configuration, or deploy.

## Security invariants

- Generate and protect Ed25519 private keys in an approved operator-controlled secure environment. Never place private JWK material in source control, ordinary Worker variables, CI logs, tickets, chat, or the Identity runtime.
- The Cloudflare signer receives the active private JWK and the public JWKs for the active and still-valid retiring keys through its protected secret configuration.
- Identity receives public JWKs only, plus a separate high-entropy signer authentication secret. It verifies every returned signature locally.
- A key ID (`kid`) is immutable and must uniquely identify one public key. Never reuse a retired or compromised `kid`.
- Do not remove an old public key while any unexpired token signed by it may still be accepted.

## Planned rotation (overlap)

1. **Prepare** — choose a new unique `kid`; generate a new Ed25519 key pair in the approved secure environment; verify the public JWK and retain the private JWK only for protected signer-secret injection.
2. **Publish overlap** — configure the signer with the new key as `activeKid`, its private JWK, and the previous key's public JWK. Keep all other still-valid public keys. Do not include private material for retiring keys.
3. **Update verifier keys** — update Identity's public-key configuration to contain the exact new public JWK and every still-valid previous public JWK. Confirm the new active `kid` is published and that public-key sets match the signer.
4. **Validate** — run the signing-provider conformance suite in an isolated sandbox. Confirm health reports the expected active `kid` and key IDs; verify a newly signed synthetic token with the new public key; verify a synthetic pre-rotation token with its previous public key; confirm the signer refuses new signatures requested with the previous `kid`.
5. **Observe** — monitor verification failures and signer health through already-approved operational controls. Do not introduce new paid telemetry or retain token contents.
6. **Retire** — only after the maximum token lifetime, clock-skew allowance, and any approved revocation/refresh overlap have elapsed, remove the old public key from verifier and signer public-key sets. Retain no old private key in the active signer configuration.
7. **Record** — record the key IDs, activation/retirement timestamps, approver, test evidence, and rollback decision. Never record private key material or the shared secret.

## Suspected private-key compromise

1. Treat the key as compromised; stop new signing with its `kid` as soon as the approved emergency change process permits.
2. Generate a fresh key pair and unique `kid` in the approved secure environment.
3. Publish the new public key and switch the signer to the new active key. Do not preserve the compromised key merely to maintain token verification.
4. Remove the compromised public key from accepted verifier sets and invalidate/revoke tokens signed by it according to the token and customer-session revocation policy. Require re-authentication where necessary.
5. Rotate the signer authentication secret separately if it may also be exposed. Do not reuse the signing key as the signer authentication secret.
6. Preserve only non-sensitive incident metadata and follow the incident-response process. Never copy secrets or token payloads into the incident record.

## Rollback constraints

- Rollback may restore a previous **non-compromised** active key only while its private key remains protected and its public key remains trusted.
- Never roll back to a compromised or revoked key.
- Never remove a public key early solely to make configuration simpler; verify token lifetime and revocation behaviour first.
- If signer and verifier key sets disagree, fail closed and stop issuance rather than accepting an unverified signature.

## Current release gate

The PR implementation and automated rotation tests do not establish production readiness. No real key has been generated, no Cloudflare secret has been created, no Worker has been deployed, and no live token or customer database has been used. Cost eligibility, deployment approval, isolated sandbox conformance, and operational ownership remain prerequisites.
