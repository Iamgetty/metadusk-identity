# Persona Inquiry route (separate database-only fallback)

**Status: sandbox only. All adapters are constructed disabled. Draft; not approved for merge or activation.**

## Why this route exists

This is a separate database-only fallback, not a replacement for the API-triggered Workflow route. Workflow Run status is retrieved by authenticated polling; the documented Workflow Run resource does not expose a verification decision, so completed runs without a documented decision remain `not_verified`. Inquiry results arrive on Persona's built-in signed Inquiry webhooks and are correlated through the encrypted Inquiry reference token.

## Flow (no Persona UI is ever shown)

1. The consuming product collects consent and profile data in its own screens and calls MTS.
2. MTS validates the request (profile only; the Inquiry adapter rejects evidence uploads), creates a short-lived encrypted callback-state token, and creates the Persona Inquiry server-side with that token as the Inquiry `reference-id`, plus the mapped profile fields. No Inquiry session, hosted page, SDK or redirect is created.
3. Persona runs the template's database verification and emits signed `inquiry.*` webhooks.
4. `POST /internal/persona/webhooks` verifies the Persona signature, normalizes the event (`persona-inquiry-webhook-event.ts`), decrypts the `reference-id` token, and relays a signed provider-neutral result to the tenant callback.
5. The customer's own system stores the verified status. MTS stores nothing.

## Limits

- Profile/database checks only: no document or selfie evidence. A document + selfie flow that stays hidden still requires the API-triggered Workflow route or another approved design.
- The Inquiry template must contain only server-completable steps (database verification). A template with a capture step would wait for a customer who is never shown it and would never finish.

## Configuration

- `METADUSK_PERSONA_INQUIRY_CONFIG_FILE`: owner-protected JSON (absolute path, service UID, mode 0400/0600). Root keys are exactly `environment` (`"sandbox"`), `enabled` (`false`) and `countries`. Each country entry has `countryCode`, `inquiryTemplateId`, `fields`, `required`, `productIds`, `assuranceLevels` and optionally `identifierType`.
- The API key, webhook secrets and Inquiry Template ID come from AWS Secrets Manager (`persona-aws-secrets.ts`), never from this file.
- The Inquiry adapters compose only when the file variable is set. The Workflow route composes only when `METADUSK_PERSONA_WORKFLOW_CONFIG_FILE` is set. Neither is enabled by composition.

## Release gates (unchanged)

No country is qualified. A synthetic-data sandbox run, country coverage, legal, privacy, security and operations approval, and independent review are still required. Production verification remains blocked by the no-persistence policy.
