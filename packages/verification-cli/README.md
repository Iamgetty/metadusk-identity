# Metadusk Identity CLI

The CLI is the terminal interface for the headless Metadusk Identity infrastructure. It configures a project to use an Identity API and invokes the same API used by server-side integrations. It is not a consumer account application and does not replace the API or SDK.

## Install

After the package is published to the npm registry:

```sh
npm install --global @metadusk/identity-cli
```

The executable is `mdi` (also available as `metadusk-identity`). Node.js 24 or later is required.

This repository change prepares the package for publication; it does not publish it to npm or activate a hosted identity service.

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
- `mdi doctor` — check API reachability
- `mdi identity create` — create an identity through the API
- `mdi identity me` — retrieve the authenticated central identity
- `mdi auth login` — create an API session
- `mdi auth logout` — revoke the current API session
- `mdi --version` — print the CLI version

The CLI does not create local user accounts, issue credentials independently, or grant product access. Identity, authentication and authorization remain controlled by the central Metadusk Identity service.
