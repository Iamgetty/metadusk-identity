# Cost-qualified DII/MTS serverless assessment — 2026-12-07

## Decision summary

A low-volume serverless design may fit the USD $10/month AWS planning ceiling, but no architecture is approved for production cutover yet. The public edge and ordinary API execution can be serverless; the MTS evidence parser must retain a separately enforced, network-disabled and resource-bounded execution boundary. Cost reduction must not weaken that boundary.

## Verified source and platform status

- PR #141 current source head at assessment time: `fad1abf2ffa9092ecee3ee8ff0b8c9de824b1404`.
- Verification Platform CI push run `47837664419`: completed successfully. All 12 jobs passed, including service typecheck/tests, Identity Core integration tests, parser seccomp syscall-denial checks, MTS isolated runtime qualification, secret/dependency/SBOM checks, and the production-release-gate job.
- Identity GitHub-hosted staging runtime smoke run `47837679861`: both jobs passed (synthetic provider HTTP smoke and first-party PostgreSQL account-security integration).
- PR #141 remains open, unmerged and mergeable. A review from `deukleinz` is recorded as APPROVED (2026-12-07 14:06:46Z); an earlier review by the same account is DISMISSED. The approved review has an empty body and there are no inline review threads. Treat the approval as a recorded GitHub approval, not as evidence by itself that every historical commit, all 133 changed files, or the #64/#65 ancestry has been independently audited.
- No production deployment, Cloudflare route/DNS change, provider activation, AWS resource mutation, database operation or secret mutation was performed by this assessment.

## Cost evidence and limits

### AWS ceiling

The owner-directed planning ceiling is USD $10/month for AWS. The existing non-production `t3.small` list-price estimate is USD $0.0216/hour, or about USD $15.77 per 730-hour month for compute alone. It already exceeds the ceiling; it must not be silently treated as an affordable production host.

AWS Lambda is usage-priced by requests and execution duration. AWS's published Europe pricing example demonstrates low-cost workloads, but it is not a quote for DII/MTS. The actual bill must include API Gateway, function memory and duration, logs, data transfer, parser compute, monitoring, and any networking endpoints. Do not assume free-tier eligibility or that every service charge is covered by the Lambda free tier.

AWS Budgets are delayed monitoring/alerting rather than a guaranteed hard cap. A strict spending ceiling cannot be promised from AWS Budgets alone.

### Cloudflare edge

Cloudflare Workers documentation currently lists 100,000 requests/day and 10 ms CPU per invocation on the Free plan. The Paid Workers plan starts at USD $5/month and includes higher usage allowances. Cloudflare also documents a Workers spending limit that can reject new invocations when the configured threshold is reached. This is a Cloudflare control, not an AWS cost cap, and its setting must be verified in the account before it is relied upon.

The 10 ms Free-plan CPU limit makes it inappropriate to assume that complex verification parsing can run inside the ordinary Worker request handler. The Worker may route/authenticate requests, but it must not become an unqualified replacement for the isolated parser.

## Candidate topology to investigate (not approved)

1. Cloudflare Worker remains the public edge and routes DII and MTS independently.
2. DII API and MTS orchestration use separate on-demand AWS compute functions, with separate workload identities and least-privilege IAM.
3. MTS parser runs as a separate isolated execution unit with explicit CPU, memory, wall-clock, filesystem and IPC limits; no network syscalls/egress; no evidence persistence; and fail-closed readiness.
4. No always-on EC2, NAT Gateway, Metadusk-owned database, cache, queue, KV, object store, evidence/result store or hidden persistence is introduced.
5. The design must prove origin authentication from Cloudflare to AWS without long-lived static access keys or a publicly exposed unauthenticated function URL.
6. DII's optional customer-owned database path remains opt-in and must not be attached to MTS.

## Critical unresolved security question

A Lambda function's general serverless isolation is not, by itself, proof that the parser has no network access. A parser function placed outside a VPC may have outbound network reachability. A parser function in a private VPC without NAT may still require a private invocation path from its orchestrator; interface endpoints and associated networking can materially change the monthly cost. A proposed design must prove the invocation path, no-egress enforcement, identity separation and parser resource limits with a deployable test—not merely assert that Lambda runs in a microVM.

Do not reuse the historical Lambda gateway proposal that relied on long-lived AWS access keys in Worker secrets and a publicly reachable Lambda Function URL.

## Acceptance tests before any production cutover

- Demonstrate Cloudflare-to-origin authentication with short-lived, audience-bound credentials or an equivalently reviewed mechanism; reject replay, wrong issuer/audience, expired tokens and path confusion.
- Demonstrate separate DII and MTS IAM identities and service boundaries.
- Demonstrate parser network denial from inside the actual deployed parser environment, including DNS, IPv4/IPv6, metadata endpoints and attempted socket creation.
- Demonstrate CPU, memory, input-size, wall-clock and concurrency limits under adversarial fixtures.
- Demonstrate that parser crashes/timeouts do not leave evidence, payloads, results, logs or temporary files behind.
- Demonstrate MTS fail-closed behavior when parser isolation is absent, misconfigured or unavailable.
- Run real synthetic end-to-end tests through the deployed edge and origin, not only GitHub-hosted CI.
- Produce a conservative monthly AWS estimate for the measured workload, including all network and logging charges, with headroom under USD $10.
- Verify cost controls and alert destinations. Do not represent delayed AWS Budgets as a hard cap.
- Complete independent security review, privacy/legal acceptance, provider/country approvals and explicit release authorization.

## Current decision

**No production cutover is approved.** Continue implementation and qualification in non-production. If a secure parser boundary cannot be demonstrated within the budget, use a private preview or customer-hosted deployment rather than weakening isolation or exceeding the ceiling.
