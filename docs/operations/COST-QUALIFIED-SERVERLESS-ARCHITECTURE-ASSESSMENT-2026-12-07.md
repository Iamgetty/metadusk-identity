# Zero-additional-cost DII/MTS launch constraint — 2026-12-07

## Owner decision

The owner has directed that the existing AWS non-production EC2 instance remain running, while every other new or incremental infrastructure cost for Metadusk Identity (DII) and Metadusk Trust Services (MTS) must be zero.

This is a hard architecture constraint, not a forecast or a claim that the entire AWS account bill is zero.

- Preserve the existing MTS non-production EC2 instance. Do not stop, resize, repurpose, or alter it without separate authorization.
- Do not create or enable any new paid AWS, Cloudflare, database, cache, queue, storage, monitoring, DNS, certificate, or third-party infrastructure service.
- Do not upgrade Cloudflare Workers to a paid plan.
- Do not add a custom domain purchase or paid DNS service to the launch critical path.
- Use existing free allowances only where account eligibility, current limits, and security suitability are verified.
- If a secure launch requirement cannot be met within the zero-incremental-cost constraint, keep that feature disabled or hold the release. Do not silently incur cost or weaken security.

## Cost accounting boundary

The agreed exception is the already-running EC2 instance and its existing associated charges. Any new service, resource, paid plan, usage charge, data-transfer charge, NAT/interface endpoint, log ingestion charge, or third-party fee is outside the approved budget unless the owner separately approves it.

This decision targets zero additional recurring infrastructure cost. It does not establish that the current account bill is zero, that all existing resources are free, or that free-tier allowances will cover arbitrary traffic.

## Architecture constraints

1. Retain the existing Cloudflare Worker Free plan only within its published limits and only after confirming the account is actually on that plan and the relevant spending controls are configured.
2. Reuse already-existing, authorized infrastructure where technically safe; do not create new compute or network resources to solve a launch blocker.
3. Keep DII and MTS separated by routing, workload identity, authorization, and network boundaries even when they share a hostname.
4. Keep MTS database-free, transient, and free of evidence/result persistence. Do not introduce KV, D1, R2, Durable Objects, Redis, queues, or another persistence layer as a hidden substitute.
5. Keep DII database-free by default. An optional customer-owned database remains under the customer's ownership and cost authority; it must not become a Metadusk-paid dependency.
6. Keep the document parser separately isolated, network-disabled, resource-bounded, and fail-closed. Cloudflare Worker CPU limits are not a substitute for parser isolation.
7. Do not assume AWS Lambda, API Gateway, NAT, VPC endpoints, CloudWatch ingestion, KMS operations, or data transfer are free. Do not create them unless a verified zero-incremental-cost path is established.
8. Do not use long-lived AWS keys in Worker secrets, unauthenticated function URLs, public database ingress, or a parser with network access as cost-saving shortcuts.
9. A free preview hostname may be used only after verifying the deployed Worker and origin routing. A workers.dev URL is not proof that the application is production-ready.

## Existing staging exception

The existing EC2 instance remains running at the owner's direction. Its current compute and associated charges are the sole accepted infrastructure-cost exception in this decision. Preserve its non-production designation. Do not convert it into a production host, resize it, attach public routes, or change its security groups, IAM, services, or secrets as part of this cost decision.

## Required cost verification before launch

- Record the Cloudflare account's actual plan, Worker usage limits, and configured spending limit.
- Verify that the proposed public path uses no paid Cloudflare feature or plan.
- Inventory every AWS resource and service that would be used by the launch; include per-request, storage, logging, networking, KMS, and data-transfer charges.
- Confirm that no new paid resource is required by the actual deployed topology.
- Confirm any third-party provider, identity, email, biometric, signing, or verification fees separately; infrastructure free-tier status does not make provider usage free.
- Monitor actual usage and billing after launch. Free-tier allowances and budget notifications are not guaranteed hard caps.

## Release rule

The zero-additional-cost requirement never overrides security, privacy, partner approval, or production release gates. If a mandatory control requires a paid component and no secure already-funded alternative exists, do not launch that capability until the owner approves a cost change or a safe alternative is qualified.

**Current status: cost constraint recorded; no production architecture approved and no infrastructure mutation authorized by this document.**
