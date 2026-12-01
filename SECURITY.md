# Security policy

## Reporting

Do not open a public issue or pull request containing exploit details, credentials, personal information, identity evidence, biometric data or provider payloads.

Use GitHub's private vulnerability reporting feature if it is enabled for this repository. If it is not enabled, do not post details publicly; request a private reporting route through a verified channel associated with the repository owner. This repository does not declare a public security email address. Do not send identity evidence, bearer tokens, provider secrets or production customer data.

Include only the affected component/version/commit, concise impact, reproducible steps using synthetic data, required preconditions and a proposed mitigation.

## Safe testing

- Test only systems and accounts you own or have explicit written authorization to assess.
- Use synthetic identity evidence only.
- Do not perform denial-of-service, destructive, social-engineering or production testing without explicit written authorization.
- Do not bypass provider or jurisdiction restrictions.

## Product security boundary

Metadusk Identity is not production-ready solely because code or CI tests pass. Production verification remains disabled until issuer, provider, legal/privacy, runtime-isolation, document/biometric assurance and independent security gates are approved.


## Incident response

The operational response template is maintained in [`docs/security/INCIDENT-RESPONSE.md`](docs/security/INCIDENT-RESPONSE.md). It must be adopted with named owners, verified escalation channels and customer/provider-specific notification obligations before production.
