# TradeMate customer identity host migration

## Scope

Move only the TradeMate customer-identity runtime from the Metadusk Identity host to the existing TradeMate backend. This is a host-separation change, not a promotion of the `trademate-staging` tenant to production.

The destination runtime remains a customer-owned authentication and metadata integration:
- Tenant and KMS namespace: `trademate-staging`
- Database: existing TradeMate RDS endpoint
- Signing: existing TradeMate-scoped AWS KMS keys and web-identity role
- Email: existing Cloudflare DII email relay
- Persistence: customer-owned PostgreSQL adapters; DII process-local identity/session persistence remains disabled

Do not attach this service to the Metadusk first-party identity database, signing namespace, or MTS parser/runtime.

## Destination deployment

Use `docker-compose.trademate-customer-backend.yml` on the TradeMate backend. Set:
- `TRADEMATE_DII_IMAGE` to the exact validated image tag
- `TRADEMATE_DII_BIND_IP` to the TradeMate backend's private address

The compose profile publishes port 8788 only on that private address. Its application, database-egress and email-egress networks are separate from Metadusk networks. No public listener is configured.

Required host files (never commit or print their contents):
- `/etc/metadusk-identity/identity.env`
- `/etc/metadusk-identity/trademate-customer.env`
- `/etc/metadusk-identity/certs/rds-global-bundle.pem`
- `/var/lib/metadusk-identity/aws-workload-signing-key.pem`

Keep environment files root-owned and mode 0600. Keep the workload signing key service-owned and mode 0400. The RDS CA bundle is public material and may be mode 0644.\n\nFor destination-side configuration, run `deploy/bootstrap-trademate-customer-env.sh` as root on the TradeMate backend. It retrieves only `trademate/staging/dii-identity` through the instance role, writes secret values directly to the protected local env file, installs the public RDS CA bundle, and prints file metadata only. The instance role requires `secretsmanager:GetSecretValue` on that one secret. Never run the script with shell tracing (`set -x`) or redirect secret streams to logs.

## Cutover sequence

1. Keep the source customer container running.
2. Transfer the required configuration and key material directly between the hosts using an approved encrypted channel. Never place secret values in Git, issue comments, command output, or deployment logs.
3. Deploy the destination compose profile without changing Cloudflare routes.
4. Verify container health, DII live/ready endpoints, database authentication, metadata persistence, account-security rate limiting, KMS signing, Cloudflare Access key retrieval, and the email relay provider health check.
5. Verify the Cloudflare VPC service can reach the destination private listener over the existing VPC peering path, with security-group rules restricted to the Metadusk tunnel host and destination port 8788.
6. Change the relevant Cloudflare VPC service target only after the destination passes all checks. Recheck the public Worker endpoints and AWS STS/KMS signing flow.
7. Keep the source container available for rollback until the destination has passed the agreed observation window. Then stop only the TradeMate customer container and its dedicated database-egress sidecar on the Metadusk host. Do not stop shared DII email relay, first-party DII, MTS API, parser, or Cloudflare tunnel services.
8. After rollback is no longer required, remove the source copy of the TradeMate workload signing key and configuration.

## Rollback

If any destination check fails, leave the source container and Cloudflare route unchanged. If cutover has occurred and a regression appears, restore the Cloudflare VPC service target to the source endpoint, verify readiness, and only then stop the destination container.

## Current status

The fix branch contains the database-pool error handling, 120-second database-egress idle timeout, regression tests, and a destination-specific compose profile. The source container has not been stopped, no Cloudflare VPC service target has been changed, and the migration is not complete until the destination is configured and all checks pass.
