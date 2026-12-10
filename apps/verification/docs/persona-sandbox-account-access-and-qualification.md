# Persona sandbox account access and eight-country qualification

**Current operator-reported status:** a Persona sandbox account exists. Access to country coverage and product settings is unknown. No country is qualified by this statement.

**Current gate:** keep Persona sandbox configuration disabled. Do not set a country to `coverage_confirmed` or `sandbox_qualified` until the evidence described below exists. Do not enable the eight-country adapter merely to test connectivity.

## 1. Confirm the account's actual access

Sign in to the existing Persona account using the account owner's normal access path. Do not send credentials, API keys, webhook secrets, recovery codes or screenshots containing personal data to Metadusk or this repository.

Record only these non-secret facts:

- Whether the account is in sandbox/test mode.
- Whether the operator can view or manage API keys.
- Whether the operator can view or configure webhook endpoints and signing secrets.
- Whether the operator can view the relevant verification product / transaction type configuration.
- Whether the operator can view country and document-type coverage.
- Whether the operator can create or access synthetic test profiles/transactions.
- The Persona workspace/account identifier, if safe to record as an internal reference (not an authentication secret).

If any item is not visible, ask the Persona account owner to grant the minimum required read/configuration role, or ask Persona Support to confirm it. Do not assume a menu, permission name or feature entitlement that is not visible in the account.

## 2. Ask Persona to confirm the exact coverage

Request written confirmation for each of these countries:

| Country | ISO code |
|---|---|
| Nigeria | NG |
| Kenya | KE |
| South Africa | ZA |
| Ghana | GH |
| Egypt | EG |
| Uganda | UG |
| Rwanda | RW |
| Senegal | SN |

For each country, ask Persona to state:

1. Whether the **Database Verification Transactions** product is enabled for this sandbox account and country.
2. The supported transaction type(s) and exact transaction-type ID(s).
3. The supported identity/document types and any country-specific required fields.
4. Whether synthetic sandbox submissions are supported, and how to obtain the correct test fixtures.
5. Whether asynchronous transaction status webhooks are supported for this product/account.
6. The exact webhook event types and signature-header/signature-verification specification.
7. Any account, region, plan, contractual or allowlisting restrictions.

A general statement that Persona operates in a country is not sufficient. The evidence must apply to this product, this account and the sandbox environment.

## 3. Evidence rules

Use the following progression independently for every country:

- `not_assessed`: no verified account-specific evidence yet.
- `coverage_confirmed`: Persona account administrator or Persona Support has confirmed product and country coverage, transaction type, document/field requirements and sandbox availability in a traceable written record.
- `sandbox_qualified`: in addition to coverage confirmation, a synthetic transaction has been successfully submitted and its authenticated status callback has been received, normalized and relayed through the isolated MTS staging path; failure and retry behavior has also been tested.
- `production_approved`: separate production legal, privacy, security, provider-contract and operational approval. Sandbox tests cannot grant this state.

The code requires a complete eight-country record. The `evidenceRef` must point to an internal ticket or evidence record, not contain a secret or personal data. The confirmation timestamp must be ISO-8601 UTC. A `provider_admin` confirmation must be backed by a provider/account-admin record; internal review states must be backed by the named Metadusk reviewer.

## 4. Repository configuration contract

The protected country configuration is read by `apps/verification/src/persona-sandbox-configuration.ts`. It requires:

- `environment: "sandbox"`
- `enabled: false` until all eight countries are sandbox-qualified
- exactly one mapping for each of NG, KE, ZA, GH, EG, UG, RW and SN
- Persona-issued transaction type IDs and account-confirmed field names
- required fields and identifier type only where Persona confirms them
- a qualification object for every country

The schema is deliberately strict. Do not invent transaction type IDs, field names, identifier types or required fields. Keep every country at `not_assessed` until evidence is collected. A schema-shaped placeholder is not provider configuration.

The configuration file is read only from an absolute path, must be owned by the service UID, and must have mode `0400` or `0600`. It has a 64 KiB size limit and rejects unknown fields. The loader makes no provider request.

## 5. Staging secret handling — important implementation distinction

The dedicated non-production entrypoint is `npm run start:staging` in `apps/verification`. It requires:

- `NODE_ENV=staging`
- `METADUSK_VERIFICATION_STAGING_APPROVED=true`
- explicit OIDC issuer and country-coverage configuration before a verification runtime is created.

The Persona country file currently accepts a sandbox API key in its protected `apiKey` field when no in-memory override is supplied. Therefore, if sandbox API credentials are later installed for staging, use a separately protected, owner-only staging file and the approved secret-delivery process. Never commit it, place it in a container image, print it in logs, or paste it into chat.

The AWS Secrets Manager constants currently point to `metadusk/production/persona/api` and `metadusk/production/persona/webhook`; the loader explicitly refuses to use that production secret path outside `NODE_ENV=production`. **Do not use those production secrets or that production loader for sandbox staging.** A dedicated staging secret integration should be reviewed and implemented before relying on AWS Secrets Manager for sandbox credentials.

The webhook signing secret is separate from the API key. The staging webhook configuration file accepts only `currentSecret` and optional `previousSecret`, with owner-only file permissions. Tenant callback registration and the callback-state encryption key are also required before Persona webhook ingress can be enabled.

## 6. Staging test sequence after evidence and configuration

1. Review the account evidence and exact country mappings.
2. Prepare a synthetic-only, isolated staging tenant and callback receiver.
3. Install the protected sandbox configuration with `enabled: false`; validate it using the repository tests and a staging-only config-load check.
4. Verify the sandbox API key is accepted without printing it or making a real submission.
5. Verify webhook signature handling using synthetic signed payloads; test invalid signatures, stale timestamps, malformed events and duplicate delivery.
6. Verify callback relay success, timeout, retry response and rejected destinations.
7. Only after all eight country evidence records and synthetic test results are reviewed, consider setting `enabled: true` in isolated staging.
8. Run one synthetic end-to-end transaction per country using Persona-provided fixtures and mappings. Record transaction references and outcomes only; never retain submitted identity evidence or raw provider payloads.
9. Re-run the failure matrix and confirm the service remains stateless and fail-closed.
10. Review staging results separately from any production readiness decision.

The current Persona transaction client uses a fixed sandbox Transactions API origin, bounded request/response handling, pinned HTTPS transport and no automatic retries. Its implementation does not itself prove account entitlement or country support.

## 7. Evidence register (keep this non-sensitive)

| Country | Coverage evidence ref | Product / transaction type confirmed | Sandbox test ref | State |
|---|---|---|---|---|
| NG | Pending | Pending | Pending | not_assessed |
| KE | Pending | Pending | Pending | not_assessed |
| ZA | Pending | Pending | Pending | not_assessed |
| GH | Pending | Pending | Pending | not_assessed |
| EG | Pending | Pending | Pending | not_assessed |
| UG | Pending | Pending | Pending | not_assessed |
| RW | Pending | Pending | Pending | not_assessed |
| SN | Pending | Pending | Pending | not_assessed |

Do not put names, dates of birth, identity numbers, document images, API keys, webhook secrets, access tokens or raw provider payloads in this register.

## 8. Immediate next action

The account owner should confirm whether they can access the Persona sandbox product/transaction settings, country/document coverage and webhook settings. If access is unavailable, request it from the workspace administrator or send Persona Support the country/product questions in section 2. Once access is confirmed, export or transcribe only the non-sensitive product and coverage metadata into the evidence register.

**No live Persona transaction, country activation, production secret access, deployment or production route change is authorized by this guide.**
