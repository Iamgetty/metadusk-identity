# Provider runtime registration and stateless execution qualification — 130-item workstream

**Scope:** establish a safe, explicit runtime boundary for statically reviewed provider adapters while preserving MTS's headless, stateless, database-free customer-installed mode.

**Status:** implementation in progress. The runtime registry validator and dependency-injection seam have been added on the implementation branch. No real provider adapter is registered; no provider credentials, country activation, sandbox jobs, or production jobs are authorized. The production verification route remains disabled.

**Completion rule:** an item is complete only when implementation, automated evidence, and reviewer/operational evidence exist where relevant. A checklist entry is not proof of provider qualification.


## 1. Runtime construction and trust boundary
- [ ] 1. Keep provider implementations statically constructed in reviewed source code
- [ ] 2. Reject module names and executable expressions from environment configuration
- [ ] 3. Keep the default provider registry empty
- [ ] 4. Require adapter keys to match approved adapter metadata keys
- [ ] 5. Reject duplicate adapter keys before server creation
- [ ] 6. Reject adapters without both evidence-validation and verification methods
- [ ] 7. Reject unknown or malformed provider capability declarations
- [ ] 8. Bound the number of registered adapters
- [ ] 9. Snapshot registration metadata before exposing it to request handling
- [ ] 10. Freeze registry snapshots against post-startup mutation

## 2. Country and product scope
- [ ] 11. Require every provider country to be an ISO-supported country code
- [ ] 12. Reject duplicate country declarations
- [ ] 13. Require every provider product identifier to match the platform identifier grammar
- [ ] 14. Reject duplicate product declarations
- [ ] 15. Require assurance levels to use the platform assurance identifier grammar
- [ ] 16. Reject duplicate assurance declarations
- [ ] 17. Require capability countries to be a subset of approved country metadata
- [ ] 18. Require at least one verification kind per adapter
- [ ] 19. Reject unknown verification kinds
- [ ] 20. Ensure disabled adapters remain disabled after normalization

## 3. Approval and route resolution
- [ ] 21. Keep legal approval separate from technical adapter registration
- [ ] 22. Require provider-contract approval for live coverage
- [ ] 23. Require privacy and transfer approval for live coverage
- [ ] 24. Require security approval for live coverage
- [ ] 25. Require operations approval for live coverage
- [ ] 26. Require a current coverage review date
- [ ] 27. Require an effective-from date that is not in the future
- [ ] 28. Require coverage country and product to match adapter metadata
- [ ] 29. Require assurance level intersection before selecting an adapter
- [ ] 30. Keep coverage registry ordering as the sole provider priority source

## 4. Secrets and credentials
- [ ] 31. Keep provider secrets out of country coverage metadata
- [ ] 32. Keep provider secrets out of adapter keys and identifiers
- [ ] 33. Resolve credentials only through an approved runtime secret source
- [ ] 34. Reject credentials supplied in request bodies
- [ ] 35. Reject credentials supplied in query strings
- [ ] 36. Prevent provider authentication headers from entering application logs
- [ ] 37. Bound credential header count and value lengths
- [ ] 38. Define credential owner and rotation responsibility per provider
- [ ] 39. Define secret expiry and rotation tests before sandbox qualification
- [ ] 40. Define emergency credential revocation and adapter-disable procedure

## 5. HTTP transport and network
- [ ] 41. Require fixed HTTPS endpoints for provider adapters
- [ ] 42. Require exact hostname allowlists without wildcard entries
- [ ] 43. Reject URL credentials, query strings, fragments and nonstandard ports
- [ ] 44. Disable redirects for provider requests
- [ ] 45. Disable ambient cookies and browser credentials
- [ ] 46. Disable automatic retries until provider idempotency is qualified
- [ ] 47. Bound outbound request byte size
- [ ] 48. Bound streamed response byte size
- [ ] 49. Reject non-JSON and malformed JSON provider responses
- [ ] 50. Restrict production egress independently of application hostname validation

## 6. Evidence lifecycle and parsing
- [ ] 51. Validate all evidence before initiating provider network calls
- [ ] 52. Use format-aware parsers rather than MIME declarations alone
- [ ] 53. Reject truncated and malformed evidence
- [ ] 54. Reject polyglot and ambiguous file content
- [ ] 55. Bound image dimensions, PDF pages and decompression expansion
- [ ] 56. Keep parser workers isolated from provider credentials
- [ ] 57. Avoid disk writes and temporary evidence files
- [ ] 58. Clear writable request and evidence buffers on success
- [ ] 59. Clear writable request and evidence buffers on failure
- [ ] 60. Record independent parser qualification evidence without recording personal data

## 7. Timeouts and cancellation
- [ ] 61. Set a reviewed upper bound for provider execution time
- [ ] 62. Propagate AbortSignal to evidence validation
- [ ] 63. Propagate AbortSignal to request encoding
- [ ] 64. Propagate AbortSignal to credential resolution
- [ ] 65. Propagate AbortSignal to outbound HTTP calls
- [ ] 66. Cancel oversized response streams before parsing
- [ ] 67. Release concurrency permits on every exit path
- [ ] 68. Do not retry after timeout without provider duplicate-job qualification
- [ ] 69. Test client disconnect during evidence parsing
- [ ] 70. Test client disconnect during provider network execution

## 8. Response normalization and errors
- [ ] 71. Map only allowlisted platform outcomes
- [ ] 72. Map only allowlisted platform reason codes
- [ ] 73. Discard provider transaction identifiers from public responses
- [ ] 74. Discard provider confidence scores unless separately approved and modeled
- [ ] 75. Discard raw provider messages and response payloads
- [ ] 76. Return generic provider failure messages to callers
- [ ] 77. Treat ambiguous provider responses as inconclusive or unavailable
- [ ] 78. Reject mismatched verification-kind responses
- [ ] 79. Reject invalid timestamps and excessive reason-code lists
- [ ] 80. Scrub adapter-owned response graphs after normalization

## 9. No-persistence and customer ownership
- [ ] 81. Keep MTS customer-installed mode database-free
- [ ] 82. Keep MTS customer-installed mode stateless between requests
- [ ] 83. Do not persist evidence or biometric templates
- [ ] 84. Do not persist raw provider responses
- [ ] 85. Do not create internal durable verification-attempt records
- [ ] 86. Keep customer correlation and idempotency state in customer systems
- [ ] 87. Keep callback delivery state and retries in customer systems
- [ ] 88. Avoid queueing identity evidence in MTS
- [ ] 89. Exclude evidence and identifiers from traces and metrics
- [ ] 90. Document memory scrubbing as best-effort rather than guaranteed erasure

## 10. Abuse controls and operations
- [ ] 91. Require edge-level request rate limiting before public launch
- [ ] 92. Require fleet-wide quota controls outside process-local memory
- [ ] 93. Require origin restrictions and TLS policy at deployment edge
- [ ] 94. Define per-tenant concurrency ceilings and capacity tests
- [ ] 95. Define provider circuit-breaker policy without retaining identity payloads
- [ ] 96. Define safe provider outage and degraded-route behavior
- [ ] 97. Define route-level kill switch and owner
- [ ] 98. Define health readiness checks against current approved routes
- [ ] 99. Ensure readiness does not override the production-disabled release gate
- [ ] 100. Test rollback to disabled provider routes

## 11. Qualification and compliance
- [ ] 101. Obtain provider sandbox permission before transmitting test evidence
- [ ] 102. Use synthetic test identities in automated CI
- [ ] 103. Qualify each country and document type separately
- [ ] 104. Confirm exact provider document-type identifiers with partner administration
- [ ] 105. Confirm biometric and liveness entitlements separately
- [ ] 106. Review DPA, subprocessors and data-location terms
- [ ] 107. Review cross-border transfer basis for every launch country
- [ ] 108. Review provider retention and deletion commitments
- [ ] 109. Obtain security and privacy sign-off before enabling route metadata
- [ ] 110. Record dated independent reviewer evidence for each activation

## 12. Verification and release evidence
- [ ] 111. Unit-test empty registry behavior
- [ ] 112. Unit-test duplicate adapter rejection
- [ ] 113. Unit-test country and product mismatch rejection
- [ ] 114. Unit-test disabled adapter behavior
- [ ] 115. Unit-test immutable metadata snapshots
- [ ] 116. Unit-test malformed provider response rejection
- [ ] 117. Unit-test cancellation and timeout cleanup
- [ ] 118. Unit-test no provider call after evidence validation failure
- [ ] 119. Run service typecheck and complete verification test suite
- [ ] 120. Run clean staging smoke tests with synthetic-only adapters

## 13. Launch gates and change control
- [ ] 121. Keep production verification endpoint disabled until all release gates are signed
- [ ] 122. Require explicit approval before any provider credential is used
- [ ] 123. Require explicit approval before any live provider job is submitted
- [ ] 124. Require explicit approval before any country route is activated
- [ ] 125. Require independent review of provider-specific codecs
- [ ] 126. Require review of deployment egress restrictions
- [ ] 127. Require review of customer-owned idempotency and callback contract
- [ ] 128. Require end-to-end tests for each approved country/product/assurance route
- [ ] 129. Publish operator runbook and provider outage contacts before launch
- [ ] 130. Keep implementation branch and pull request unmerged until user approval

## Current implementation evidence

- [x] Static adapter registry normalization module added.
- [x] Duplicate adapter keys and malformed capability metadata rejected.
- [x] Disabled adapter state preserved; metadata arrays snapshotted and frozen.
- [x] Runtime configuration accepts adapter instances only through a typed dependency-injection argument.
- [x] Environment variables cannot name or dynamically load provider modules.
- [x] Default runtime still registers zero adapters.
- [x] Automated tests added for registry normalization and runtime injection.
- [ ] CI/typecheck/test results for this commit series reviewed.
- [ ] Provider-specific implementation reviewed against official partner documentation.
- [ ] Provider account, country/document entitlements and legal/security/privacy approvals received.
- [ ] Explicit activation authorization received.

**Non-goals:** this workstream does not enable Smile ID, guess provider protocol fields, add a database to MTS, enable production verification, activate any country, or authorize live provider traffic.
