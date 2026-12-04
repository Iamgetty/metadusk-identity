# DII transactional email — Resend relay

## Architecture

DII sends email-verification and password-reset messages through the existing restricted egress path:

1. The DII identity process creates a 60-second ES384 assertion bound to the requested email purpose.
2. The existing internal-only egress sidecar forwards only `/send` and the fixed provider-health route to the Cloudflare Worker.
3. The Worker verifies the assertion against DII's public JWKS and accepts only verification/reset purposes.
4. The Worker calls the fixed Resend endpoint `https://api.resend.com/emails`.
5. The Resend API key exists only as the Cloudflare Worker secret `RESEND_API_KEY`. It is not injected into DII, the EC2 host environment, Git, or the egress sidecar.

The sender is fixed in the Worker to `Metadusk Identity <founder@trademate.cfd>`. The recipient is validated, and the caller cannot select an upstream URL or arbitrary sender. DII derives a stable idempotency key from the purpose, normalized recipient and one-time token; only the SHA-256 digest is sent to Resend.

## One-time Resend setup

1. Create or use the Metadusk Resend account.
2. In Resend, add the sending domain `trademate.cfd` (or an approved dedicated subdomain).
3. Copy the exact DNS records Resend generates. Publish those records in the authoritative Cloudflare DNS zone. Do not guess or substitute DKIM/SPF/return-path values.
4. Wait for Resend to mark the domain verified. Verify the intended From address is allowed by the verified domain.
5. Create a restricted API key for sending transactional email only, if the account offers that permission scope.
6. In Cloudflare Workers & Pages, open Worker `metadusk-dii-email-relay` → Settings → Variables and Secrets → Add secret. Set the name to `RESEND_API_KEY` and paste the key directly into the Cloudflare secret field. Do not put the key in GitHub, DII environment variables, a ticket, or chat.
7. Deploy the Worker source from this branch after review. Confirm `GET /health` reports `configured: true`, `resendConfigured: true`, and `jwksAvailable: true`.
8. Confirm the authenticated `/health/provider` check returns `resendReady: true`. This confirms configuration and DII assertion verification; it does not prove a message was delivered.
9. Run provider tests, then an explicitly approved synthetic email test. Verify the Resend message ID and delivery event in the Resend dashboard.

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
