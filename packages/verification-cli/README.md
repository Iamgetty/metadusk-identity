# Metadusk Identity CLI

The CLI is the terminal interface for the headless Metadusk Identity infrastructure. It configures a project to use an Identity API and invokes the same API used by server-side integrations. It is not a consumer account application and does not replace the API or SDK.

## Install from the repository

Clone the repository, then install the CLI globally from its package directory:

```sh
git clone https://github.com/Iamgetty/metadusk-identity.git
cd metadusk-identity
npm install --global ./packages/verification-cli
```

The executable is `mdi` (also available as `metadusk-identity`). Node.js 24 or later is required. The package remains private and is not published to npm; registry publication requires a separate release decision.

## Configure a project

```sh
mdi init --url https://identity.example.com
mdi config
mdi doctor
```

The configured URL must be an HTTPS origin. Plain HTTP is accepted only for localhost development. The project file `.metadusk-identity.json` contains the API origin only and is created with owner-only file permissions.

## Use the headless identity API

```sh
printf '%s' "$MDI_PASSWORD" | mdi identity create --email developer@example.com --display-name "Developer" --password-stdin
printf '%s' "$MDI_PASSWORD" | mdi auth login --email developer@example.com --password-stdin --token-file .identity-session
mdi identity me --token-file .identity-session
mdi auth logout --token-file .identity-session
```

For non-interactive environments, supply the password through standard input or the `MDI_PASSWORD` environment variable. Never place passwords in command-line arguments. Session tokens are not printed or saved unless an explicit token file is supplied; token files are created with mode `0600` and are never overwritten. Delete the token file after logout.

Alternatively, set `MDI_ACCESS_TOKEN` in the calling process environment for commands that require an existing session.

## Commands

- `mdi init --url <origin>` — configure the project API origin
- `mdi config` — show the active API origin and config path
- `mdi doctor` — check API liveness and readiness
- `mdi provider init` — generate a customer-provider adapter scaffold
- `mdi provider validate` — load a local adapter and validate its required contract
- `mdi identity create` — create an identity through the API
- `mdi identity me` — retrieve the authenticated central identity
- `mdi auth login` — create an API session
- `mdi auth logout` — revoke the current API session
- `mdi --version` — print the CLI version

The CLI does not create local user accounts, issue credentials independently, or grant product access. Identity, authentication and authorization remain controlled by the central Metadusk Identity service.


## Customer-owned provider development

Create a starter adapter in your application repository:

```sh
mdi provider init --module ./customer-identity-provider.mjs
```

The generated module is a scaffold, not a functioning adapter. Replace each TODO with calls to your existing identity, authentication and session systems. It does not create a database or copy identity records.

Validate the local module's required methods and optional readiness probe:

```sh
mdi provider validate --module ./customer-identity-provider.mjs --tenant-id acme
```

The command loads and executes the local module factory. Only validate code you trust. It reports contract shape and optional health-check readiness; it does not authenticate a test identity or prove session revocation. Use the identity-core customer-provider conformance runner with a dedicated non-production test identity for behavioral verification. The optional `healthCheck()` method may be omitted.

The generated adapter receives `{ tenantId, env }` in its factory. Required methods are `authenticate`, `verifySession`, `revokeSession`, `getIdentity` and `updateProfile`. Customer records, credentials, password hashes, MFA seeds, recovery secrets and session storage remain in the customer's existing systems.
