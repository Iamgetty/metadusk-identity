import { parseOptions } from '../args.mjs';
import { identityRequest } from '../http-client.mjs';
import { readPassword, readAccessToken, writeTokenFile } from '../credentials.mjs';

export async function runAuth(action, args, io = {}) {
  const out = io.stdout ?? process.stdout;
  if (action === 'login') {
    const options = parseOptions(args, ['email', 'password-stdin', 'token-file']);
    if (!options.email) throw new Error('Usage: mdi auth login --email <email> --password-stdin [--token-file <path>]');
    const password = await readPassword(args, io.env ?? process.env, io.stdin ?? process.stdin);
    const result = await identityRequest('/v1/sessions', { method: 'POST', body: { email: options.email, password } });
    if (options['token-file']) {
      const path = await writeTokenFile(options['token-file'], result.session.token);
      out.write('Authenticated identity: ' + result.identity.id + '\nSession expires: ' + result.session.expiresAt + '\nToken saved with owner-only permissions: ' + path + '\n');
    } else {
      out.write('Authenticated identity: ' + result.identity.id + '\nSession expires: ' + result.session.expiresAt + '\nToken was not displayed or persisted. Set MDI_ACCESS_TOKEN in the calling environment or use --token-file to retain it.\n');
    }
    return;
  }
  if (action === 'logout') {
    const token = await readAccessToken(args, io.env ?? process.env);
    await identityRequest('/v1/sessions/current', { method: 'DELETE', token });
    out.write('Current identity session revoked.\n');
    return;
  }
  throw new Error('Usage: mdi auth login|logout ...');
}
