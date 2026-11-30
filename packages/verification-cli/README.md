# Metadusk Identity CLI

The CLI is the terminal installer and product selector for the standalone verification platform. Each verification product is selected and versioned independently; there is no all-products installation command.

## Availability

The CLI is implemented in this repository but is **not published to npm** yet. Publication is intentionally blocked until the standalone package, security review and release process are approved. For local development, run it from this package directory:

```sh
npm test
node bin/verification.mjs --help
```

After an approved release, the intended installation command will be:

```sh
npm install --global @metadusk/identity-cli
metadusk-identity init --url <hosted-api-url>
```

## Integrator interface requirement

Metadusk Identity is headless and does not provide a customer-facing interface. Before installing or integrating the CLI/API, the installer must already have prepared the application's own customer-facing interface. The installer owns its forms, consent UX, identity-data collection, capture experience, progress/error states, branding and result presentation.

The CLI only configures developer integration. It does not generate or host an end-user verification flow. The integrator's frontend must call its own backend, which communicates with Metadusk Identity; never put a Metadusk Identity API key in browser/mobile code.

## Browse and select products

```sh
metadusk-identity products
metadusk-identity versions kyc
metadusk-identity install kyc@1.0.0
metadusk-identity install kyb@1.0.0
metadusk-identity list
metadusk-identity remove kyc
```

A product installation requires an explicit product and version. It records that selection in the current project's `.metadusk-identityrc.json`. Multiple products may be selected independently and may use different versions.

## Important current limitation

The initial catalogue is a versioned product-selection contract. At this stage, `install` records a local selection only. It does **not** activate a hosted entitlement, provision a tenant, connect a provider, install a local verification engine, or imply that the selected product is live. Those require the future hosted control plane and approved provider coverage.

The CLI never collects end-user identity evidence or stores integration API keys in the project configuration. Do not put secrets in source control or shell history.

## Run the CLI tests

From this directory, run `npm test` using Node.js 24 or later, matching the package engine requirement.
