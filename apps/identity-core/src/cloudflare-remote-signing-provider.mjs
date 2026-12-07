import { createPublicKey, verify } from 'node:crypto';
import { SIGNING_KEY_PROVIDER_CONTRACT_VERSION } from './managed-signing-key-store.mjs';

const validKid = value => typeof value === 'string' && /^[A-Za-z0-9._-]{1,128}$/.test(value);
const validPublicJwk = (jwk, kid) => {
  if (!jwk || typeof jwk !== 'object' || Array.isArray(jwk) ||
      Object.keys(jwk).some(key => !['kty', 'crv', 'x', 'use', 'alg', 'kid'].includes(key)) ||
      jwk.kty !== 'OKP' || jwk.crv !== 'Ed25519' ||
      typeof jwk.x !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(jwk.x) ||
      (jwk.use !== undefined && jwk.use !== 'sig') ||
      (jwk.alg !== undefined && jwk.alg !== 'EdDSA') ||
      (jwk.kid !== undefined && jwk.kid !== kid)) return false;
  const raw = Buffer.from(jwk.x, 'base64url');
  const canonical = raw.length === 32 && raw.toString('base64url') === jwk.x;
  raw.fill(0);
  return canonical;
};

async function cancelResponseBody(response) {
  try { await response.body?.cancel(); } catch { /* The transport may already have closed. */ }
}

async function readBoundedJsonResponse(response, maximumBytes = 4096) {
  const contentType = response.headers?.get?.('content-type') ?? '';
  const declaredLength = response.headers?.get?.('content-length');
  if (!/^application\\/json(?:\\s*;|$)/i.test(contentType) ||
      (declaredLength !== null && declaredLength !== undefined &&
        (!/^\\d+$/.test(declaredLength) || Number(declaredLength) > maximumBytes)) ||
      !response.body || typeof response.body.getReader !== 'function') {
    await cancelResponseBody(response);
    throw new Error('Remote signing service returned an invalid response.');
  }

  const reader = response.body.getReader();
  const chunks = [];
  let bytes;
  let completed = false;
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) { completed = true; break; }
      size += value.byteLength;
      if (size > maximumBytes) {
        value.fill(0);
        throw new Error('Remote signing service returned an oversized response.');
      }
      chunks.push(value);
    }
    if (size === 0) throw new Error('Remote signing service returned an invalid response.');
    bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    try {
      return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    } catch {
      throw new Error('Remote signing service returned an invalid response.');
    }
  } finally {
    if (!completed) {
      try { await reader.cancel(); } catch { /* The transport may already have closed. */ }
    }
    bytes?.fill(0);
    for (const chunk of chunks) chunk.fill(0);
    try { reader.releaseLock(); } catch { /* A failed stream may already be unlocked. */ }
  }
}

function parsePublicConfiguration(raw) {
  if (typeof raw !== 'string' || raw.length > 5000) throw new Error('IDENTITY_SIGNING_PUBLIC_KEYS_JSON is required and must be at most 5 KB.');
  let config;
  try { config = JSON.parse(raw); } catch { throw new Error('IDENTITY_SIGNING_PUBLIC_KEYS_JSON must contain valid JSON.'); }
  if (!validKid(config?.activeKid) || !Array.isArray(config.keys) || config.keys.length < 1 || config.keys.length > 12) {
    throw new Error('Signing public-key configuration must contain an active key and 1 to 12 public keys.');
  }
  const keys = config.keys.map(record => {
    if (!validKid(record?.kid) || !validPublicJwk(record.publicJwk, record.kid)) {
      throw new Error('Signing public-key configuration contains invalid Ed25519 metadata.');
    }
    const publicJwk = { kty: 'OKP', crv: 'Ed25519', x: record.publicJwk.x, use: 'sig', alg: 'EdDSA', kid: record.kid };
    createPublicKey({ key: publicJwk, format: 'jwk' });
    return Object.freeze({ kid: record.kid, publicJwk: Object.freeze(publicJwk) });
  });
  if (new Set(keys.map(key => key.kid)).size !== keys.length) throw new Error('Signing public-key identifiers must be unique.');
  const active = keys.find(key => key.kid === config.activeKid);
  if (!active) throw new Error('Active signing key must be included in the published public-key set.');
  return Object.freeze({ activeKid: config.activeKid, keys: Object.freeze(keys) });
}

export function createCloudflareRemoteSigningKeyProvider({
  env = process.env,
  fetchImpl = globalThis.fetch,
} = {}) {
  const config = parsePublicConfiguration(env.IDENTITY_SIGNING_PUBLIC_KEYS_JSON);
  const signerUrl = env.IDENTITY_SIGNER_URL;
  const sharedSecret = env.IDENTITY_SIGNER_SHARED_SECRET;
  if (typeof signerUrl !== 'string' || typeof sharedSecret !== 'string' || sharedSecret.length < 32) {
    throw new Error('IDENTITY_SIGNER_URL and a 32-character minimum IDENTITY_SIGNER_SHARED_SECRET are required.');
  }
  let base;
  try { base = new URL(signerUrl); } catch { throw new Error('IDENTITY_SIGNER_URL must be a valid HTTPS URL.'); }
  if (base.protocol !== 'https:' || base.username || base.password || base.search || base.hash || base.pathname !== '/') {
    throw new Error('IDENTITY_SIGNER_URL must be a valid HTTPS URL for a Worker origin without credentials, path, query or fragment.');
  }
  if (typeof fetchImpl !== 'function') throw new Error('A fetch implementation is required for remote signing.');

  const headers = () => ({
    'content-type': 'application/json',
    'cache-control': 'no-store',
    'x-mdi-signer-authorization': sharedSecret,
  });
  const provider = {
    contractVersion: SIGNING_KEY_PROVIDER_CONTRACT_VERSION,
    getActiveKey() {
      const active = config.keys.find(key => key.kid === config.activeKid);
      return { kid: active.kid, publicJwk: { ...active.publicJwk } };
    },
    getPublicKeys() {
      return config.keys.map(key => ({ kid: key.kid, publicJwk: { ...key.publicJwk } }));
    },
    async sign({ kid, signingInput } = {}) {
      if (kid !== config.activeKid || typeof signingInput !== 'string' ||
          signingInput.length < 20 || signingInput.length > 32768) {
        throw new TypeError('Remote signing request does not match the configured active key.');
      }
      let response;
      try {
        response = await fetchImpl(new URL('/internal/signing/v1/sign', base), {
          method: 'POST', headers: headers(),
          body: JSON.stringify({ kid, signingInput }),
          redirect: 'error',
          signal: AbortSignal.timeout(5000),
        });
      } catch {
        throw new Error('Remote signing service is unavailable.');
      }
      if (!response.ok) {
        await cancelResponseBody(response);
        throw new Error('Remote signing service rejected the signing request.');
      }
      let result;
      try { result = await readBoundedJsonResponse(response); } catch { throw new Error('Remote signing service returned an invalid response.'); }
      if (result?.kid !== config.activeKid || typeof result.signature !== 'string' ||
          !/^[A-Za-z0-9_-]{86}$/.test(result.signature)) {
        throw new Error('Remote signing service returned invalid signature metadata.');
      }
      const signature = Buffer.from(result.signature, 'base64url');
      if (signature.length !== 64 || signature.toString('base64url') !== result.signature) {
        throw new Error('Remote signing service returned a non-canonical Ed25519 signature.');
      }
      const active = config.keys.find(key => key.kid === config.activeKid);
      const publicKey = createPublicKey({ key: active.publicJwk, format: 'jwk' });
      if (!verify(null, Buffer.from(signingInput, 'utf8'), publicKey, signature)) {
        throw new Error('Remote signing service returned a cryptographically invalid signature.');
      }
      return result.signature;
    },
    async healthCheck() {
      let response;
      try {
        response = await fetchImpl(new URL('/internal/signing/v1/health', base), {
          method: 'GET', headers: headers(), redirect: 'error', signal: AbortSignal.timeout(5000),
        });
      } catch { return false; }
      if (!response.ok) {
        await cancelResponseBody(response);
        return false;
      }
      let result;
      try { result = await readBoundedJsonResponse(response); } catch { return false; }
      const expectedIds = config.keys.map(key => key.kid).sort();
      const actualIds = Array.isArray(result?.keyIds) ? [...result.keyIds].sort() : [];
      return result?.status === 'ready' && result.activeKid === config.activeKid &&
        expectedIds.length === actualIds.length &&
        expectedIds.every((kid, index) => kid === actualIds[index]);
    },
  };
  return Object.freeze(provider);
}

export default createCloudflareRemoteSigningKeyProvider;

export const createSigningKeyProvider = createCloudflareRemoteSigningKeyProvider;
