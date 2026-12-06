import { createPublicKey } from 'node:crypto';

export const AWS_KMS_ED25519_PROVIDER_CONTRACT_VERSION = '1.0.0';

function required(value, name) {
  if (typeof value !== 'string' || !value.trim()) throw new TypeError(name + ' is required.');
  return value.trim();
}
function toJwk(spki) {
  const key = createPublicKey({ key: Buffer.from(spki), format: 'der', type: 'spki' });
  const jwk = key.export({ format: 'jwk' });
  if (jwk.kty !== 'OKP' || jwk.crv !== 'Ed25519' || typeof jwk.x !== 'string') {
    throw new Error('Configured AWS KMS key is not an Ed25519 key.');
  }
  return Object.freeze({ kty: 'OKP', crv: 'Ed25519', x: jwk.x, use: 'sig', alg: 'EdDSA' });
}

/**
 * Creates a managed Ed25519 signer backed by pre-provisioned AWS KMS keys.
 * This factory never creates, rotates, disables, or deletes KMS keys.
 * Provisioning and rotation are separate owner-controlled operations.
 */
export async function createAwsKmsSigningKeyProvider({ env = process.env, client, clientFactory } = {}) {
  const region = required(env.AWS_REGION ?? env.AWS_DEFAULT_REGION, 'AWS_REGION');
  let activeKeyId = required(env.IDENTITY_KMS_ACTIVE_KEY_ID, 'IDENTITY_KMS_ACTIVE_KEY_ID');
  const nextKeyId = env.IDENTITY_KMS_NEXT_KEY_ID || null;
  const tenantId = required(env.IDENTITY_CUSTOMER_TENANT_ID, 'IDENTITY_CUSTOMER_TENANT_ID');
  const keyNamespace = required(env.IDENTITY_KMS_KEY_NAMESPACE, 'IDENTITY_KMS_KEY_NAMESPACE');
  const configured = required(env.IDENTITY_KMS_VERIFY_KEY_IDS ?? activeKeyId, 'IDENTITY_KMS_VERIFY_KEY_IDS')
    .split(',').map(value => value.trim()).filter(Boolean);
  if (configured.length > 12 || !configured.includes(activeKeyId) || new Set(configured).size !== configured.length) {
    throw new TypeError('IDENTITY_KMS_VERIFY_KEY_IDS must contain the active key and at most 12 unique key IDs.');
  }
  if (!client) {
    if (typeof clientFactory === 'function') client = await clientFactory({ region });
    else {
      const sdk = await import('@aws-sdk/client-kms');
      client = new sdk.KMSClient({ region });
    }
  }
  const { GetPublicKeyCommand, SignCommand, DescribeKeyCommand, ListResourceTagsCommand } = await import('@aws-sdk/client-kms');
  const records = [];
  for (const keyId of configured) {
    const [description, publicKey, tagResponse] = await Promise.all([
      client.send(new DescribeKeyCommand({ KeyId: keyId })),
      client.send(new GetPublicKeyCommand({ KeyId: keyId })),
      client.send(new ListResourceTagsCommand({ KeyId: keyId })),
    ]);
    const metadata = description?.KeyMetadata;
    if (!metadata || metadata.KeySpec !== 'ECC_NIST_EDWARDS25519' ||
        metadata.KeyUsage !== 'SIGN_VERIFY' || metadata.Enabled !== true ||
        metadata.KeyState !== 'Enabled' || publicKey?.KeySpec !== 'ECC_NIST_EDWARDS25519' ||
        !Buffer.isBuffer(publicKey.PublicKey) && !(publicKey.PublicKey instanceof Uint8Array)) {
      throw new Error('Configured KMS key is not an enabled Ed25519 signing key.');
    }
    const tags = new Map((tagResponse?.Tags ?? []).map(tag => [tag.TagKey, tag.TagValue]));
    if (tags.get('metadusk:tenant-id') !== tenantId ||
        tags.get('metadusk:key-namespace') !== keyNamespace ||
        tags.get('metadusk:purpose') !== 'identity-signing') {
      throw new Error('Configured KMS key is outside the approved tenant signing namespace.');
    }
    const jwk = toJwk(publicKey.PublicKey);
    records.push(Object.freeze({
      kid: keyId,
      publicJwk: Object.freeze({ ...jwk, kid: keyId }),
    }));
  }
  let active = records.find(record => record.kid === activeKeyId);
  if (!active) throw new Error('Active KMS signing key is not in the verification key set.');
  if (nextKeyId && !records.some(record => record.kid === nextKeyId)) throw new Error('Next KMS signing key must be included in the verification key set.');
  let closed = false;
  return Object.freeze({
    contractVersion: AWS_KMS_ED25519_PROVIDER_CONTRACT_VERSION,
    getActiveKey() { if (closed) throw new Error('KMS signer is closed.'); return active; },
    getPublicKeys() { if (closed) throw new Error('KMS signer is closed.'); return records; },
    async sign({ kid, signingInput }) {
      if (closed || kid !== activeKeyId || typeof signingInput !== 'string' ||
          !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(signingInput)) {
        throw new Error('KMS signing request is invalid.');
      }
      const result = await client.send(new SignCommand({
        KeyId: activeKeyId,
        Message: Buffer.from(signingInput, 'utf8'),
        MessageType: 'RAW',
        SigningAlgorithm: 'ED25519_SHA_512',
      }));
      if (!(result?.Signature instanceof Uint8Array) || result.Signature.byteLength !== 64) {
        throw new Error('AWS KMS returned an invalid Ed25519 signature.');
      }
      return Buffer.from(result.Signature).toString('base64url');
    },
    async rotate() {
      if (closed || !nextKeyId || nextKeyId === activeKeyId) throw new Error('A pre-provisioned next KMS key is required for rotation.');
      const next = records.find(record => record.kid === nextKeyId);
      if (!next) throw new Error('Next KMS key is not in the approved verification set.');
      const result = await client.send(new DescribeKeyCommand({ KeyId: nextKeyId }));
      if (result?.KeyMetadata?.Enabled !== true || result?.KeyMetadata?.KeyState !== 'Enabled') throw new Error('Next KMS key is not enabled.');
      activeKeyId = nextKeyId;
      active = next;
      return next;
    },
    async healthCheck() {
      if (closed) return false;
      const result = await client.send(new DescribeKeyCommand({ KeyId: activeKeyId }));
      return result?.KeyMetadata?.Enabled === true && result?.KeyMetadata?.KeyState === 'Enabled';
    },
    async close() {
      if (closed) return;
      closed = true;
      if (typeof client.destroy === 'function') client.destroy();
    },
  });
}
