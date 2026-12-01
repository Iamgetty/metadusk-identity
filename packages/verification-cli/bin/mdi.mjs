#!/usr/bin/env node

import { runInit } from './internal/commands/init.mjs';
import { runIdentity } from './internal/commands/identity.mjs';
import { runAuth } from './internal/commands/auth.mjs';
import { runDoctor } from './internal/commands/doctor.mjs';
import { runProvider } from './internal/commands/provider.mjs';
import { readConfig } from './internal/config.mjs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { IdentityCliError } from './internal/errors.mjs';

const VERSION = '0.3.0';

function help() {
  process.stdout.write([
    'Metadusk Identity CLI ' + VERSION,
    '',
    'Usage:',
    '  mdi init --url <identity-api-origin>',
    '  mdi config',
    '  mdi doctor',
    '  mdi provider init [--module <path>]',
    '  mdi provider validate --module <path> --tenant-id <tenant>',
    '  mdi identity create --email <email> --display-name <name> --password-stdin',
    '  mdi identity me [--token-file <path>]',
    '  mdi auth login --email <email> --password-stdin [--token-file <path>]',
    '  mdi auth logout [--token-file <path>]',
    '  mdi --version',
    '',
    'Credentials are read from stdin or environment variables, never command-line password arguments.',
    'Session tokens are not printed or persisted unless an explicit --token-file is supplied.',
    ''
  ].join('\n'));
}

export async function run(argv = process.argv.slice(2), io = {}) {
  const out = io.stdout ?? process.stdout;
  const [group, action, ...rest] = argv;
  if (group === '--version' || group === '-v') return out.write(VERSION + '\n');
  if (!group || group === '--help' || group === '-h' || group === 'help') return help();
  if (group === 'init') return runInit([action, ...rest].filter((v) => v !== undefined), io);
  if (group === 'config') {
    const config = await readConfig();
    return out.write('Identity API: ' + config.serviceUrl + '\nConfig: ' + config.path + '\n');
  }
  if (group === 'doctor') return runDoctor(io);
  if (group === 'provider') return runProvider(action, rest, io);
  if (group === 'identity') return runIdentity(action, rest, io);
  if (group === 'auth') return runAuth(action, rest, io);
  throw new IdentityCliError('Unknown command. Run mdi --help for available commands.', 'UNKNOWN_COMMAND');
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  run().catch((error) => {
    process.stderr.write('mdi: ' + (error.message || 'Command failed.') + '\n');
    process.exitCode = 1;
  });
}
