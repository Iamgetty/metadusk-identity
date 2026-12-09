# Archived: Persona Workflow Version output investigation

**Status: superseded; not part of the selected integration.**

This document records an earlier read-only investigation of Persona Workflow Version input/output metadata. The active Persona integration decision is API-created Inquiries plus signed webhooks.

Do not extend or wire the Workflow Version client into the active verification route. Do not infer verification outcomes from Workflow Run lifecycle statuses or declared output names.

The active implementation and remaining work are tracked in [persona-eight-country-sandbox-implementation.md](./persona-eight-country-sandbox-implementation.md). This archive is retained for traceability only and does not authorize provider requests, country activation, merge, or deployment.
