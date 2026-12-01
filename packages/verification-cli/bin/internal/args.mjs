import { IdentityCliError } from './errors.mjs';

export function parseOptions(args, allowed) {
  const values = {};
  for (let i = 0; i < args.length; i += 1) {
    const token = args[i];
    if (!token.startsWith('--')) throw new IdentityCliError('Unexpected argument: ' + token, 'INVALID_ARGUMENT');
    const key = token.slice(2);
    if (!allowed.includes(key)) throw new IdentityCliError('Unknown option: --' + key, 'INVALID_ARGUMENT');
    if (values[key] !== undefined) throw new IdentityCliError('Option repeated: --' + key, 'INVALID_ARGUMENT');
    if (key === 'password-stdin') {
      values[key] = true;
      continue;
    }
    const value = args[i + 1];
    if (!value || value.startsWith('--')) throw new IdentityCliError('Option --' + key + ' requires a value.', 'INVALID_ARGUMENT');
    values[key] = value;
    i += 1;
  }
  return values;
}
