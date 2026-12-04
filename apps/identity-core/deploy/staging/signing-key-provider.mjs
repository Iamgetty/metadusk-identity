import { createHash, createPrivateKey, createPublicKey, sign, verify } from 'node:crypto';
import { readFileSync, lstatSync } from 'node:fs';
import { isAbsolute } from 'node:path';

const CONTRACT_VERSION = '1.0.0';

export function createSigningKeyProvider({ env = process.env } = {}) {
  const path = env.IDENTITY_STAGING_SIGNING_PRIVATE_KEY_FILE;
  if (typeof path !== 'string' || !isAbsolute(path)) {
    throw new TypeError('A protected absolute staging signing-key file path is required.');
  }
  const stat = lstatSync(path);
  if (stat.isSymbolicLink() || !stat.isFile() || (stat.mode & 0o077) !== 0) {
    throw new TypeError('The staging signing key must be a regular file with owner-only permissions.');
  }
  const privateKey = createPrivateKey(readFileSync(path));
  if (privateKey.asymmetricKeyType !== 'ed25519') {
    throw new TypeError('The staging signing key must be Ed25519.');
  }
  const exported = createPublicKey(privateKey).export({ format: 'jwk' });
  const publicJwk = Object.freeze({
    kty: 'OKP', crv: 'Ed25519', x: exported.x, use: 'sig', alg: 'EdDSA',
  });
  const kid = 'stg-' + createHash('sha256').update(Buffer.from(exported.x, 'base64url')).digest('hex').slice(0, 24);
  const record = Object.freeze({ kid, publicJwk });

  return Object.freeze({
    contractVersion: CONTRACT_VERSION,
    getActiveKey: () => record,
    getPublicKeys: () => [record],
    async sign({ kid: requestedKid, signingInput }) {
      if (requestedKid !== kid || typeof signingInput !== 'string' || signingInput.length > 32768) {
        throw new TypeError('Invalid staging signing request.');
      }
      const signature = sign(null, Buffer.from(signingInput), privateKey);
      if (!verify(null, Buffer.from(signingInput), createPublicKey(privateKey), signature)) {
        signature.fill(0);
        throw new Error('Staging signing self-check failed.');
      }
      return signature.toString('base64url');
    },
    async healthCheck() {
      const probe = Buffer.from('metadusk-dii-staging-key-health');
      const signature = sign(null, probe, privateKey);
      try {
        return verify(null, probe, createPublicKey(privateKey), signature);
      } finally {
        signature.fill(0);
        probe.fill(0);
      }
    },
  });
}
