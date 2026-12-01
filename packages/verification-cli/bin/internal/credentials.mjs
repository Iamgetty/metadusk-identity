import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { IdentityCliError } from './errors.mjs';

export async function readPassword(args, env = process.env, input = process.stdin) {
  if (args.includes('--password-stdin')) {
    const chunks = [];
    let size = 0;
    try {
      for await (const chunk of input) {
        size += chunk.length;
        if (size > 512) throw new IdentityCliError('Password input is too large.', 'INVALID_PASSWORD_INPUT');
        chunks.push(Buffer.from(chunk));
      }
      const combined = Buffer.concat(chunks);
      try {
        const password = combined.toString('utf8').replace(/[\\r\\n]+$/, '');
        if (!password) throw new IdentityCliError('Password input was empty.', 'INVALID_PASSWORD_INPUT');
        return password;
      } finally {
        combined.fill(0);
      }
    } finally {
      for (const chunk of chunks) chunk.fill(0);
    }
  }
  if (typeof env.MDI_PASSWORD === 'string' && env.MDI_PASSWORD.length) return env.MDI_PASSWORD;
  throw new IdentityCliError('Supply the password through --password-stdin or MDI_PASSWORD. Do not put passwords in command arguments.', 'PASSWORD_REQUIRED');
}

export async function readAccessToken(args, env = process.env) {
  if (typeof env.MDI_ACCESS_TOKEN === 'string' && env.MDI_ACCESS_TOKEN.length) return env.MDI_ACCESS_TOKEN;
  const index = args.indexOf('--token-file');
  if (index >= 0 && args[index + 1]) {
    const token = (await readFile(resolve(args[index + 1]), 'utf8')).trim();
    if (token) return token;
  }
  throw new IdentityCliError('Set MDI_ACCESS_TOKEN or supply --token-file <path>.', 'TOKEN_REQUIRED');
}

export async function writeTokenFile(path, token) {
  const target = resolve(path);
  await writeFile(target, token + '\n', { flag: 'wx', mode: 0o600 });
  return target;
}
