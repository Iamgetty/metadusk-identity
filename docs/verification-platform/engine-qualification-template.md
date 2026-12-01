# Metadusk Identity engine qualification record

**State:** template only; no production engine has been qualified by this document.

Use one separate record for every engine, product, country/document scope and production release. Synthetic contract tests do not substitute for independent qualification.

## Engine identity and provenance

- Engine/stage:
- Provider or open-source project:
- Exact package/model/checkpoint version and artifact digest:
- Runtime/OS/CPU/GPU requirements:
- License, commercial-use rights and biometric restrictions:
- Model/checkpoint source and training-data provenance:
- Known unsupported document types, countries, age groups, devices or conditions:
- Security review owner and date:
- Privacy/legal review owner and date:

## Validation corpus and study protocol

- Corpus owner, consent/legal basis and provenance:
- Synthetic versus authentic samples, composition and independent controls:
- Document types/versions/countries represented:
- Bona fide and adversarial/tampered cases:
- Image quality, camera, lighting, pose, occlusion and device conditions:
- Train/validation/test separation and leakage checks:
- Test protocol, sample sizes, confidence intervals and preregistration:
- Independent evaluation partner/report reference:

## Required metrics by engine type

### Document authenticity
- Document-specific security feature coverage:
- Genuine acceptance / false rejection:
- Tampered/altered acceptance / false acceptance:
- Coverage of counterfeits, data-field alteration, photo substitution, print/scan/replay and unsupported templates:
- Manual review and inconclusive handling:
- Document limitations and residual risks:

### Face match
- False match rate and false non-match rate at selected thresholds:
- Threshold rationale and confidence intervals:
- Demographic/subgroup analysis with appropriate lawful, consented data:
- Image quality and camera conditions:
- Manual review policy and uncertainty behavior:
- Independent biometric impact/privacy assessment:

### Liveness / presentation attack detection
- Bona fide presentation classification and BPCER:
- Attack presentation classification and APCER:
- Attack instruments tested (screen replay, print, masks, injection/deepfake as applicable):
- Test protocol and independent evaluator:
- Camera/device/lighting coverage:
- Escalation and inconclusive policy:

### Document detection / OCR
- Character/field accuracy by field and document type:
- Exact-match line/field accuracy and MRZ checksum success:
- Error rates by quality condition:
- Unsupported/uncertain detection behavior:
- Independent validation against a legally approved non-synthetic corpus:

## Security, privacy and operational readiness

- Evidence and biometric processing dataflow review:
- Parser/decoder isolation, memory/CPU/timeout limits:
- No-store, logging, telemetry and exception-canary tests:
- Worker/process termination and overload behavior:
- Dependency/SBOM, vulnerability and license review:
- Provider retention/deletion evidence:
- Country/product approvals and effective dates:
- Rollback, kill-switch and incident-response exercise:
- Independent review findings and remediation:

## Machine-enforced production gate

The service production startup gate requires a record for each of the four native stages, matched to the injected stage's engine ID, engine version and exact artifact SHA-256. It requires commercial-use approval, a current independent evaluation, lawful representative corpus provenance, legal/privacy approval, approved operating-point reference, country/product/evidence scope, positive and negative sample counts, stage-specific metrics and owner-approved thresholds. OCR accuracy metrics must meet or exceed their approved minima; false-accept/false-reject, false-match/non-match and APCER/BPCER metrics must not exceed their approved maxima. Requests outside the recorded scope or after expiry fail closed.

This gate validates the presence and internal consistency of qualification metadata. It does not authenticate external report links, independently assess evaluator quality, choose safe thresholds or replace legal/security review.

## Qualification decision

- Decision: **not evaluated / not qualified / qualified with restrictions**
- Supported scope and explicit exclusions:
- Approved operating thresholds:
- Residual risk owner:
- Approval evidence links:
- Release commit and artifact digest:
- Expiry/revalidation date:

**Do not change a stage to production-qualified based on synthetic-only fixtures, unit tests, a vendor demo, or a single aggregate accuracy number.**
