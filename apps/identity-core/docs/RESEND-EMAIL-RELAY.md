# DII transactional email — Resend relay

## Architecture

DII sends email-verification and password-reset messages through the existing restricted egress path:

1. The DII identity process creates a 60-second ES384 assertion bound to the requested email purpose.
2. The existing internal-only egress sidecar forwards only `/send` and the fixed provider-health route to the Cloudflare Worker.
3. The Worker verifies the assertion against DII's public JWKS and accepts only verification/reset purposes.
4. The Worker calls the fixed Resend endpoint `https://api.resend.com/emails`.
5. The Resend API key exists only as the Cloudflare Worker secret `RESEND_API_KEY`. It is not injected into DII, the EC2 host environment, Git, or the egress sidecar.

For this test phase, the sender is fixed to `Metadusk Identity <onboarding@resend.dev>` and the only permitted recipient is `delivered@resend.dev`. The Worker rejects all other recipients, even when the DII assertion is valid. This hard test-only restriction must remain until a verified sending domain and an explicitly approved production release. DII derives a stable idempotency key from the purpose, normalized recipient and one-time token; only the SHA-256 digest is sent to Resend.

## DII workload OIDC host and Access boundary

The AWS workload OIDC issuer and JWKS must use the existing shared Metadusk Worker:

- Issuer: `https://metadusk-identity.metadusk.workers.dev/aws-email-oidc`
- Discovery: `https://metadusk-identity.metadusk.workers.dev/aws-email-oidc/.well-known/openid-configuration`
- JWKS: `https://metadusk-identity.metadusk.workers.dev/aws-email-oidc/jwks`
- Token endpoint: `https://metadusk-identity.metadusk.workers.dev/aws-email-oidc/token`

Protect only the token path with a Cloudflare Access self-hosted application and a Service Auth policy for the approved DII workload caller. Do not protect the DII root or the `/mts/` path. The edge Worker must preserve the `Cf-Access-Jwt-Assertion` header when forwarding the token request to DII. The DII workload issuer validates the RS256 signature, exact team issuer and application audience, canonical JWT encoding, subject, issued-at, expiry and optional not-before claims before issuing its short-lived AWS OIDC token. It rejects missing subject/issued-at claims, malformed signatures and unexpected JWT header fields.

The Cloudflare Access application and its audience must be created/configured before setting `IDENTITY_AWS_WORKLOAD_ACCESS_AUD`. DII validates the `Cf-Access-Jwt-Assertion` RS256 signature against the Cloudflare Access team signing keys at `https://lucky-hall-c3f1.cloudflareaccess.com/cdn-cgi/access/certs`, selects the key by JWT `kid`, checks the exact team issuer and application audience, and enforces subject, issued-at, expiry and not-before claims. The private signing-key file is opened without following symlinks, must be owned by the service user with mode 0400 or 0600, and is bounded to 16 KiB; the input buffer is cleared after key parsing. The signing-key set is cached briefly and refreshed on key rotation; inability to retrieve keys fails closed. Do not delete the existing tunnel hostnames or Access application until the shared-host token path, JWKS, Access denial and authorized service-token success have been verified end to end.

The relay Worker requires the non-secret variable `DII_OIDC_ISSUER` set to the exact issuer above. It fails closed if the variable is absent or names any other host.

## One-time Resend setup

1. Create or use the Metadusk Resend account.
2. No sending domain or DNS changes are required for the current test-only phase. Use Resend's documented test sender `onboarding@resend.dev` and test recipient `delivered@resend.dev`.
3. Create a restricted API key with **Sending access** only.
4. In Cloudflare Workers & Pages, open Worker `metadusk-dii-email-relay` → Settings → Variables and Secrets. Set the secret name to `RESEND_API_KEY`; do not put the key in GitHub, DII environment variables, a ticket, or chat.
5. Deploy the test-only Worker source from this branch after review. Confirm `GET /health` reports `configured: true`, `resendConfigured: true`, and `jwksAvailable: true`.
6. Confirm the authenticated `/health/provider` check returns `resendReady: true`. This confirms configuration and DII assertion verification; it does not prove a message was delivered.
7. Run provider tests, then an explicitly approved synthetic email test to `delivered@resend.dev`. Verify the Resend message ID and test delivery event in the Resend dashboard.
8. Before real customer delivery, separately verify a sending domain, change the sender/recipient policy through review, and obtain explicit production release approval.

## Runtime configuration

The existing DII relay URL remains:

```text
IDENTITY_EMAIL_RELAY_URL=http://dii-email-egress:8080/send
```

The public Worker endpoint remains the fixed upstream used by the restricted sidecar. No new EC2, ECS/Fargate, database, or durable DII email state is introduced.

## Operational safeguards

- Never log email bodies, one-time tokens, Resend API keys, or authorization assertions.
- Keep the API key as a Cloudflare secret; rotate it in Resend and Cloudflare together.
- Keep Resend event/webhook ingestion out of scope until a signed webhook verification and privacy/retention design is approved.
- Resend's idempotency window is provider-managed; DII must continue to use the same idempotency key for retries of the same token event.
- Domain verification and a successful provider health check do not substitute for an end-to-end delivery test.
- Do not activate production email or send real user messages until the exact release artifact passes CI/staging and the sender/domain are verified.
