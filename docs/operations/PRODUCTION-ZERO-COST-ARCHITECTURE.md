# Production architecture under a strict zero-cost constraint

**Decision:** NO-GO for production activation under the current architecture and infrastructure inventory.

**Budget constraint:** USD 0.00 incremental infrastructure spend, including recurring charges, usage charges, paid support, paid trials/credits that expire, and resources that can create an unbounded bill. This is a hard constraint. No resource may be provisioned, resized, enabled, purchased or activated as part of this plan.

**Scope:** Metadusk Digital Identity Infrastructure (DII) and Metadusk Trust Services (MTS), in AWS `eu-north-1` with the existing Cloudflare account. This is an architecture and feasibility record only; it does not authorize deployment, route changes, data migration, provider activation or production testing.

## 1. What exists today

- The AWS production VPC `metadusk-mts-production-vpc` already exists with two private subnets across two Availability Zones, no public IPv4 mapping, an egress-only IPv6 gateway and a restrictive security group.
- The production VPC has no EC2 compute, NAT gateway or VPC endpoints in the read-only inventory.
- The deployed Cloudflare `metadusk-identity` Worker uses Workers VPC services to reach the DII and MTS APIs through the `metadusk-identity-vpc` tunnel.
- The tunnel connector is on `metadusk-mts-nonprod`, explicitly tagged non-production. Repository deployment configuration runs DII in staging mode and MTS with Smile ID sandbox configuration.
- The current DII deployment design uses PostgreSQL and a staging-only stack. The existing RDS instance is TradeMate staging and must not be reused for DII.
- MTS verification remains disabled (HTTP 503) under the no-persistence release policy.
- The DII signing Worker currently imports a private Ed25519 JWK from a Cloudflare Worker secret. The AWS KMS inventory did not identify a production DII Ed25519 key.

A healthy tunnel and deployed edge Worker do not make the connected APIs production-ready.

## 2. Zero-cost decision rules

The plan must satisfy all of these simultaneously:

1. No new AWS resources or resource changes.
2. No new EC2/EBS, RDS, NAT, load balancer, public IPv4, VPC endpoint, paid logging/monitoring, storage, backup, DNS, or support commitments.
3. No paid Cloudflare plan upgrade, Workers Paid subscription, add-on, or usage beyond a confirmed free allowance.
4. No reliance on temporary AWS credits, Free Tier promotions, or trials as the long-term production budget.
5. No use of TradeMate resources, databases, tunnels, identities, credentials or customer data.
6. No promotion or repurposing of the existing non-production host or sandbox configuration as production.
7. No weakening of tenant isolation, PostgreSQL RLS, signing-key custody, MTS no-persistence, availability, recovery, auditability or release gates to force the design into a free tier.
8. If a required service, workload or data transfer can incur a charge, it is excluded until there is a documented zero-charge guarantee or explicit future budget authorization.

## 3. Feasibility assessment

### Existing AWS VPC

The VPC itself has no additional charge, but the network is only an empty foundation. It has no production compute or production database. AWS charges for several optional VPC components and for workload services/traffic. In particular, a NAT Gateway incurs hourly and per-GB processing charges; public IPv4 addresses are billable; compute, disks, managed databases, backups and internet egress can also create costs.

**Decision:** retain the existing VPC unchanged. Do not create compute, NAT, endpoints, RDS, load balancers, public IPs or storage. The VPC alone cannot host DII or MTS.

### Existing Cloudflare edge

Cloudflare documents Workers Free limits of 100,000 requests per day and 10 ms CPU time per invocation. Requests over a free allowance can fail rather than provide production capacity. Workers VPC is currently described as free during its open beta, but that is a beta pricing condition and standard Workers compute/request limits still apply.

**Decision:** do not assume the current account is on a free plan or that all usage remains free. Do not upgrade or enable paid usage. The Worker may remain deployed only under the existing account configuration and current authorization. It must continue to fail closed when backends are unavailable. Its current non-production origins are not to be represented as production.

### DII persistence and signing

The current DII deployment design expects PostgreSQL persistence and provider modules, and the assurance baseline requires tenant isolation and PostgreSQL RLS. The existing TradeMate staging database is out of scope and cannot be borrowed. The current production VPC contains no DII database. Replacing PostgreSQL with a free-tier database or edge storage would change the security and consistency model and would require a new design, migration review, concurrency/replay analysis, data protection review and independent security assessment. No such replacement is approved or demonstrated.

The current Cloudflare Worker-secret signing approach is not equivalent to a production KMS/HSM custody design. A production KMS key and a workload execution path have not been identified. Do not create or import keys to close this gap.

**Decision:** DII cannot pass production acceptance on the evidence and resources currently available at a strict zero-cost budget.

### Runtime and packaging constraints confirmed from source

- DII's `apps/identity-core/package.json` declares PostgreSQL's `pg` driver as an optional dependency, and its existing self-hosted Compose file provisions a dedicated PostgreSQL 17 container with a persistent named volume. The Compose file is explicitly staging configuration. This confirms that the current deployable design is not a stateless Worker-only service.
- MTS's `apps/verification/package.json` includes Node.js OCR/PDF/evidence-processing dependencies (`tesseract.js`, `pdfjs-dist`, `asn1js`, `pkijs`, `@jsquash/jpeg`). Its evidence parser supervisor uses Node's `child_process.spawn`, a native launcher, Unix-domain sockets, a separate process, and bounded container/cgroup controls. This is a materially different runtime from a standard Cloudflare Worker and cannot be moved there by changing a deployment target; a Worker-compatible rewrite would need separate parser isolation and security qualification.

These source facts make a free-tier/edge-only substitution a redesign, not a cost-neutral deployment of the existing system.

### MTS

MTS is designed for no persistence and remains disabled for live verification. Its current API/parser qualification stack is on non-production infrastructure and uses sandbox provider configuration. Production provider contracts, credentials, approved compute and operational evidence have not been established.

A zero-persistence Worker-only rewrite might reduce infrastructure needs, but parser isolation, execution limits, supported libraries, provider egress, privacy controls and failure behavior have not been demonstrated. It is not a production-ready substitute and must not be attempted by simply enabling the existing route.

**Decision:** keep MTS production verification disabled (HTTP 503). No provider or route activation.

## 4. Permitted zero-cost work

The following work does not require provisioning or changing production infrastructure:

- Continue repository-based architecture and security review.
- Produce a source-level dependency and provider inventory.
- Write deployment manifests and infrastructure definitions as inert documentation/code only, with no apply/deploy.
- Build local tests using synthetic data and existing developer tooling, where no paid hosted resources are created.
- Prepare a zero-cost operating model, threat model, recovery objectives, incident procedures and assessor evidence index.
- Review existing account billing/usage evidence read-only, if accessible, to establish whether current resources themselves already incur costs.
- Keep production startup, signing, verification and provider activation gates closed.

## 5. Explicitly excluded until the budget changes

- EC2/EBS compute, RDS or other database services.
- NAT Gateway, paid VPC endpoints, load balancers, public IPv4, paid egress or new cross-region traffic.
- New Cloudflare plan subscriptions, add-ons, paid usage or paid observability.
- New KMS keys, paid HSM services, paid secrets/monitoring tiers, paid provider services or vendor engagements.
- Creating another staging environment.
- Promoting the existing non-production host or using TradeMate staging resources.
- Live penetration testing, production probes, route changes, signing tests, MTS verification or deployment.

## 6. Acceptance gate

Production can be reconsidered only when all of the following are true:

- A complete architecture satisfies DII persistence, tenant isolation, key custody, MTS isolation/no-persistence and recovery requirements.
- Every runtime, database, storage, network, egress, monitoring and backup dependency has a documented cost of exactly zero for the intended sustained usage—not merely a temporary credit.
- Account plan, quotas, request limits, CPU limits, data-transfer limits and overage behavior are verified from the actual account.
- No critical security or resilience property is weakened to fit a free tier.
- Independent assessment and provider qualification are completed.
- The owner explicitly accepts the architecture and any residual risks.

If these conditions cannot be met, the correct result is **production remains disabled**. Do not silently change the zero-cost constraint.

## 7. Official pricing and limit references reviewed — 9 December 2026

- Cloudflare Workers VPC getting started: https://developers.cloudflare.com/workers-vpc/get-started/
- Cloudflare Workers VPC pricing: https://developers.cloudflare.com/workers-vpc/platform/pricing/
- Cloudflare Workers limits: https://developers.cloudflare.com/workers/platform/limits/
- Cloudflare Workers pricing: https://developers.cloudflare.com/workers/platform/pricing/
- AWS VPC pricing: https://aws.amazon.com/vpc/pricing/
- AWS VPC overview and pricing note: https://docs.aws.amazon.com/vpc/latest/userguide/
- AWS Free Tier: https://aws.amazon.com/free/

Pricing and free allowances can change. The actual Cloudflare account plan, current bill, usage, AWS billing plan and credits were not verified as part of this architecture document. No claim is made that all currently deployed resources have a zero total bill.
