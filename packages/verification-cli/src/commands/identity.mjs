import { parseOptions } from '../args.mjs';
import { identityRequest } from '../http-client.mjs';
import { readPassword, readAccessToken } from '../credentials.mjs';

export async function runIdentity(action, args, io = {}) {
  const out = io.stdout ?? process.stdout;
  if (action === 'create') {
    const options = parseOptions(args, ['email', 'display-name', 'password-stdin']);
    if (!options.email || !options['display-name']) throw new Error('Usage: mdi identity create --email <email> --display-name <name> --password-stdin');
    const password = await readPassword(args, io.env ?? process.env, io.stdin ?? process.stdin);
    const result = await identityRequest('/v1/identities', { method: 'POST', body: { email: options.email, displayName: options['display-name'], password } });
    out.write('Identity created: ' + result.identity.id + '\n');
    return;
  }
  if (action === 'me') {
    const token = await readAccessToken(args, io.env ?? process.env);
    const result = await identityRequest('/v1/identities/me', { token });
    out.write(JSON.stringify({ identity: result.identity }, null, 2) + '\n');
    return;
  }
  throw new Error('Usage: mdi identity create|me ...');
}
