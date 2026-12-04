import { createPrivateKey, generateKeyPairSync, randomBytes } from 'node:crypto';
import { chmodSync, closeSync, existsSync, fsyncSync, lstatSync, openSync, readFileSync, writeFileSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const uid = typeof process.getuid === 'function' ? process.getuid() : 0;

function validateFile(path, kind) {
  const stat = lstatSync(path);
  if (stat.isSymbolicLink() || !stat.isFile() || stat.uid !== uid || (stat.mode & 0o077) !== 0) {
    throw new Error('Staging secret file must be a regular owner-only file.');
  }
  const value = readFileSync(path);
  if (kind === 'database' && !/^[a-f0-9]{64}$/.test(value.toString('utf8'))) {
    throw new Error('Staging database credential file is invalid.');
  }
  if (kind === 'mfa') {
    const text = value.toString('utf8');
    const decoded = Buffer.from(text, 'base64url');
    if (decoded.length !== 32 || decoded.toString('base64url') !== text) throw new Error('Staging MFA key file is invalid.');
    decoded.fill(0);
  }
  if (kind === 'signing' && createPrivateKey(value).asymmetricKeyType !== 'ed25519') {
    throw new Error('Staging signing key file is invalid.');
  }
  if (kind === 'aws-oidc') {
    const key = createPrivateKey(value);
    if (key.asymmetricKeyType !== 'ec' || key.asymmetricKeyDetails?.namedCurve !== 'secp384r1') {
      throw new Error('AWS workload OIDC signing key file is invalid.');
    }
  }
  value.fill(0);
}

function createFileOnce(path, value, kind) {
  if (!existsSync(path)) {
    let fd;
    try {
      fd = openSync(path, 'wx', 0o400);
      writeFileSync(fd, value);
      fsyncSync(fd);
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
    } finally {
      if (fd !== undefined) closeSync(fd);
    }
    chmodSync(path, 0o400);
  }
  validateFile(path, kind);
}

export function ensureStagingSecrets({ directory = '/secrets', env = process.env } = {}) {
  if (env.NODE_ENV !== 'staging') throw new Error('Staging secret bootstrap is disabled outside NODE_ENV=staging.');
  if (!isAbsolute(directory)) throw new TypeError('Staging secret directory must be absolute.');
  const dir = lstatSync(directory);
  if (dir.isSymbolicLink() || !dir.isDirectory() || dir.uid !== uid || (dir.mode & 0o077) !== 0) {
    throw new Error('Staging secret directory must be an owner-only directory owned by the bootstrap user.');
  }
  const database = join(directory, 'db-password');
  const mfa = join(directory, 'mfa-encryption-key');
  const signing = join(directory, 'signing-key.pem');
  const awsWorkloadSigning = join(directory, 'aws-workload-signing-key.pem');
  const keyPair = generateKeyPairSync('ed25519');
  const awsWorkloadKeyPair = generateKeyPairSync('ec', { namedCurve: 'secp384r1' });
  const generated = [
    [database, randomBytes(32).toString('hex'), 'database'],
    [mfa, randomBytes(32).toString('base64url'), 'mfa'],
    [signing, keyPair.privateKey.export({ type: 'pkcs8', format: 'pem' }), 'signing'],
    [awsWorkloadSigning, awsWorkloadKeyPair.privateKey.export({ type: 'pkcs8', format: 'pem' }), 'aws-oidc'],
  ];
  for (const [path, value, kind] of generated) createFileOnce(path, value, kind);
  return Object.freeze({ directory, files: Object.freeze(['db-password', 'mfa-encryption-key', 'signing-key.pem', 'aws-workload-signing-key.pem']) });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  ensureStagingSecrets();
  process.stdout.write('DII staging secrets are ready; secret values were not emitted.\n');
}
