import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { OidcTokenValidator, OidcTokenValidationError, OidcTokenInfrastructureError } from '../dist/oidc-token-validation.js';

const issuer = 'https://login.example.test/';
const audience = 'metadusk-identity-api';
const now = 1_800_000_000_000;
const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const publicJwk = { ...publicKey.export({ format: 'jwk' }), kid: 'key-1', use: 'sig', alg: 'RS256' };
const { publicKey: edPublicKey, privateKey: edPrivateKey } = generateKeyPairSync('ed25519');
const edPublicJwk = { ...edPublicKey.export({ format: 'jwk' }), kid: 'dii-ed25519-1', use: 'sig', alg: 'EdDSA' };

function encode(value) { return Buffer.from(JSON.stringify(value)).toString('base64url'); }
function token(overrides = {}, headerOverrides = {}) {
  const header = encode({ alg: 'RS256', typ: 'JWT', kid: 'key-1', ...headerOverrides });
  const claims = encode({
    iss: issuer, sub: 'opaque-user-subject', aud: audience,
    iat: Math.floor(now / 1000) - 5, exp: Math.floor(now / 1000) + 300,
    ...overrides,
  });
  const input = header + '.' + claims;
  return input + '.' + sign('RSA-SHA256', Buffer.from(input), privateKey).toString('base64url');
}
function validator() {
  return new OidcTokenValidator({
    issuers: [{ issuer, audience, jwksUri: 'https://login.example.test/.well-known/jwks.json' }],
    now: () => now,
    fetcher: async () => new Response(JSON.stringify({ keys: [publicJwk] }), {
      status: 200, headers: { 'content-type': 'application/json' },
    }),
  });
}

test('validates an allowlisted RS256 issuer, audience and subject', async () => {
  const identity = await validator().validate(token());
  assert.equal(identity.issuer, issuer);
  assert.equal(identity.subject, 'opaque-user-subject');
  assert.equal(identity.audience, audience);
});

test('returns tenant, product and scope claims only after signature validation', async () => {
  const identity = await validator().validate(token({
    tenant_id: 'tenant-acme',
    products: ['kyc', 'kyb'],
    scopes: ['verification:create'],
  }));
  assert.equal(identity.tenantId, 'tenant-acme');
  assert.deepEqual(identity.productIds, ['kyc', 'kyb']);
  assert.deepEqual(identity.scopes, ['verification:create']);
  await assert.rejects(() => validator().validate(token({
    tenant_id: 'tenant-acme',
    products: ['kyc', 'kyc'],
    scopes: ['verification:create'],
  })), OidcTokenValidationError);
});

test('rejects wrong issuer, audience, expired and not-yet-valid tokens', async () => {
  const instance = validator();
  await assert.rejects(() => instance.validate(token({ iss: 'https://attacker.example/' })), OidcTokenValidationError);
  await assert.rejects(() => instance.validate(token({ aud: 'another-api' })), OidcTokenValidationError);
  await assert.rejects(() => instance.validate(token({ exp: Math.floor(now / 1000) - 600 })), OidcTokenValidationError);
  await assert.rejects(() => instance.validate(token({ nbf: Math.floor(now / 1000) + 600 })), OidcTokenValidationError);
});

test('validates OIDC nonce when the relying party supplies the expected value', async () => {
  const instance = validator();
  const expectedNonce = 'nonce-value-with-sufficient-entropy-123';
  await assert.rejects(
    () => instance.validate(token({ nonce: 'different-nonce-value-123456789' }), { nonce: expectedNonce }),
    OidcTokenValidationError,
  );
  await assert.rejects(
    () => instance.validate(token(), { nonce: expectedNonce }),
    OidcTokenValidationError,
  );
  const identity = await instance.validate(token({ nonce: expectedNonce }), { nonce: expectedNonce });
  assert.equal(identity.subject, 'opaque-user-subject');
});

test('enforces max_age using a valid original auth_time claim', async () => {
  const instance = validator();
  const currentSeconds = Math.floor(now / 1000);
  await assert.rejects(
    () => instance.validate(token({ auth_time: currentSeconds - 600 }), { maxAuthenticationAgeSeconds: 300 }),
    OidcTokenValidationError,
  );
  await assert.rejects(
    () => instance.validate(token({ auth_time: currentSeconds + 600 }), { maxAuthenticationAgeSeconds: 300 }),
    OidcTokenValidationError,
  );
  await assert.rejects(
    () => instance.validate(token({ auth_time: 'recently' }), { maxAuthenticationAgeSeconds: 300 }),
    OidcTokenValidationError,
  );
  const identity = await instance.validate(
    token({ auth_time: currentSeconds - 120 }),
    { maxAuthenticationAgeSeconds: 300 },
  );
  assert.equal(identity.subject, 'opaque-user-subject');
});

test('rejects malformed relying-party nonce and max_age policy', async () => {
  const instance = validator();
  await assert.rejects(
    () => instance.validate(token(), { nonce: 'short' }),
    OidcTokenValidationError,
  );
  await assert.rejects(
    () => instance.validate(token(), { maxAuthenticationAgeSeconds: 0 }),
    OidcTokenValidationError,
  );
});

test('rejects authorization tokens whose lifetime exceeds the configured maximum', async () => {
  await assert.rejects(() => validator().validate(token({
    iat: Math.floor(now / 1000) - 5,
    exp: Math.floor(now / 1000) + 3_601,
  })), OidcTokenValidationError);
});

test('rejects fractional or unsafe JWT NumericDate claims', async () => {
  const instance = validator();
  await assert.rejects(() => instance.validate(token({ exp: Math.floor(now / 1000) + 300.5 })), OidcTokenValidationError);
  await assert.rejects(() => instance.validate(token({ iat: Number.MAX_SAFE_INTEGER + 1 })), OidcTokenValidationError);
});

test('rejects unsupported algorithms and tampered signatures', async () => {
  const instance = validator();
  await assert.rejects(() => instance.validate(token({}, { alg: 'none' })), OidcTokenValidationError);
  const valid = token();
  const parts = valid.split('.');
  parts[1] = encode({ iss: issuer, sub: 'attacker', aud: audience, iat: Math.floor(now / 1000), exp: Math.floor(now / 1000) + 300 });
  await assert.rejects(() => instance.validate(parts.join('.')), OidcTokenValidationError);
});

test('rejects unknown signing keys and malformed tokens', async () => {
  const instance = new OidcTokenValidator({
    issuers: [{ issuer, audience, jwksUri: 'https://login.example.test/jwks' }],
    now: () => now,
    fetcher: async () => new Response(JSON.stringify({ keys: [] }), { status: 200 }),
  });
  await assert.rejects(() => instance.validate(token()), OidcTokenInfrastructureError);
  await assert.rejects(() => validator().validate('not-a-jwt'), OidcTokenValidationError);
});


test('rejects unsupported critical JOSE extensions and unencoded payload mode', async () => {
  const instance = validator();
  await assert.rejects(() => instance.validate(token({}, { crit: ['example'] })), OidcTokenValidationError);
  await assert.rejects(() => instance.validate(token({}, { b64: false })), OidcTokenValidationError);
});

test('rejects ambiguous duplicate key identifiers in a JWKS', async () => {
  const instance = new OidcTokenValidator({
    issuers: [{ issuer, audience, jwksUri: 'https://login.example.test/jwks' }],
    now: () => now,
    fetcher: async () => new Response(JSON.stringify({ keys: [publicJwk, publicJwk] }), { status: 200 }),
  });
  await assert.rejects(() => instance.validate(token()), OidcTokenValidationError);
});

test('rejects RSA signing keys below the 2048-bit minimum', async () => {
  const weak = generateKeyPairSync('rsa', { modulusLength: 1024 });
  const weakJwk = { ...weak.publicKey.export({ format: 'jwk' }), kid: 'key-1', use: 'sig', alg: 'RS256' };
  const input = encode({ alg: 'RS256', typ: 'JWT', kid: 'key-1' }) + '.' +
    encode({ iss: issuer, sub: 'opaque-user-subject', aud: audience,
      iat: Math.floor(now / 1000) - 5, exp: Math.floor(now / 1000) + 300 });
  const weakToken = input + '.' + sign('RSA-SHA256', Buffer.from(input), weak.privateKey).toString('base64url');
  const instance = new OidcTokenValidator({
    issuers: [{ issuer, audience, jwksUri: 'https://login.example.test/jwks' }],
    now: () => now,
    fetcher: async () => new Response(JSON.stringify({ keys: [weakJwk] }), { status: 200 }),
  });
  await assert.rejects(() => instance.validate(weakToken), OidcTokenValidationError);
});

test('validates DII Ed25519/EdDSA tokens from an explicitly allowlisted JWKS', async () => {
  const header = encode({ alg: 'EdDSA', typ: 'JWT', kid: 'dii-ed25519-1' });
  const claims = encode({
    iss: 'https://metadusk-identity.metadusk.workers.dev',
    sub: 'opaque-dii-subject',
    aud: 'metadusk-platform',
    iat: Math.floor(now / 1000) - 5,
    exp: Math.floor(now / 1000) + 300,
    tenant_id: 'trademate-staging',
    products: ['kyc'],
    scopes: ['verification:create'],
  });
  const input = header + '.' + claims;
  const jwt = input + '.' + sign(null, Buffer.from(input), edPrivateKey).toString('base64url');
  const instance = new OidcTokenValidator({
    issuers: [{
      issuer: 'https://metadusk-identity.metadusk.workers.dev',
      audience: 'metadusk-platform',
      jwksUri: 'https://metadusk-identity.metadusk.workers.dev/oauth2/jwks',
    }],
    now: () => now,
    fetcher: async () => new Response(JSON.stringify({ keys: [edPublicJwk] }), {
      status: 200, headers: { 'content-type': 'application/json' },
    }),
  });
  const identity = await instance.validate(jwt);
  assert.equal(identity.issuer, 'https://metadusk-identity.metadusk.workers.dev');
  assert.equal(identity.subject, 'opaque-dii-subject');
  assert.equal(identity.audience, 'metadusk-platform');
  assert.equal(identity.tenantId, 'trademate-staging');
  assert.deepEqual(identity.productIds, ['kyc']);
  assert.deepEqual(identity.scopes, ['verification:create']);
  const parts = jwt.split('.');
  parts[1] = encode({
    iss: 'https://metadusk-identity.metadusk.workers.dev',
    sub: 'attacker-subject',
    aud: 'metadusk-platform',
    iat: Math.floor(now / 1000) - 5,
    exp: Math.floor(now / 1000) + 300,
  });
  await assert.rejects(() => instance.validate(parts.join('.')), OidcTokenValidationError);
});

test('does not allow EdDSA headers to use RSA keys or mismatched JWK algorithms', async () => {
  const header = encode({ alg: 'EdDSA', typ: 'JWT', kid: 'key-1' });
  const claims = encode({
    iss: issuer, sub: 'opaque-user-subject', aud: audience,
    iat: Math.floor(now / 1000) - 5, exp: Math.floor(now / 1000) + 300,
  });
  const input = header + '.' + claims;
  const jwt = input + '.' + sign(null, Buffer.from(input), edPrivateKey).toString('base64url');
  await assert.rejects(() => validator().validate(jwt), OidcTokenValidationError);
});

test('requires explicit HTTPS issuer and JWKS configuration', () => {
  assert.throws(() => new OidcTokenValidator({
    issuers: [{ issuer: 'http://login.example.test/', audience, jwksUri: 'https://login.example.test/jwks' }],
  }));
});


test('rejects IP-literal and local-network issuer or JWKS endpoints', () => {
  const unsafe = [
    'https://127.0.0.1/',
    'https://2130706433/',
    'https://[::1]/',
    'https://localhost/',
    'https://metadata.google.internal/',
    'https://service.local/',
  ];
  for (const endpoint of unsafe) {
    assert.throws(() => new OidcTokenValidator({
      issuers: [{ issuer: endpoint, audience, jwksUri: 'https://login.example.test/jwks' }],
    }));
    assert.throws(() => new OidcTokenValidator({
      issuers: [{ issuer, audience, jwksUri: endpoint }],
    }));
  }
});

test('JWKS fetch and provider HTTP failures are classified as infrastructure errors', async () => {
  const networkFailure = new OidcTokenValidator({
    issuers: [{ issuer, audience, jwksUri: 'https://login.example.test/jwks' }],
    now: () => now,
    fetcher: async () => { throw new Error('network timeout'); },
  });
  await assert.rejects(() => networkFailure.validate(token()), OidcTokenInfrastructureError);
  const httpFailure = new OidcTokenValidator({
    issuers: [{ issuer, audience, jwksUri: 'https://login.example.test/jwks' }],
    now: () => now,
    fetcher: async () => new Response('unavailable', { status: 503 }),
  });
  await assert.rejects(() => httpFailure.validate(token()), OidcTokenInfrastructureError);
});


test('cancels unused JWKS error response bodies', async () => {
  let cancelled = false;
  const response = new Response(new ReadableStream({
    start() {},
    cancel() { cancelled = true; },
  }), { status: 503 });
  const instance = new OidcTokenValidator({
    issuers: [{ issuer, audience, jwksUri: 'https://login.example.test/jwks' }],
    now: () => now,
    fetcher: async () => response,
  });
  await assert.rejects(() => instance.validate(token()), OidcTokenInfrastructureError);
  assert.equal(cancelled, true, 'unused provider error body must be cancelled');
});

test('cancels JWKS response bodies rejected by declared size', async () => {
  let cancelled = false;
  const response = new Response(new ReadableStream({
    start() {},
    cancel() { cancelled = true; },
  }), { status: 200, headers: { 'content-length': String(256 * 1024 + 1) } });
  const instance = new OidcTokenValidator({
    issuers: [{ issuer, audience, jwksUri: 'https://login.example.test/jwks' }],
    now: () => now,
    fetcher: async () => response,
  });
  await assert.rejects(() => instance.validate(token()), OidcTokenInfrastructureError);
  assert.equal(cancelled, true, 'oversized provider response must be cancelled');
});

test('classifies unusable JWKS signing-key data as provider infrastructure failure', async () => {
  const instance = new OidcTokenValidator({
    issuers: [{ issuer, audience, jwksUri: 'https://login.example.test/jwks' }],
    now: () => now,
    fetcher: async () => new Response(JSON.stringify({ keys: [{ kty: 'EC', kid: 'unsupported' }] }), { status: 200 }),
  });
  await assert.rejects(() => instance.validate(token()), OidcTokenInfrastructureError);
});

test('rejects JWKS documents larger than the bounded response limit', async () => {
  const instance = new OidcTokenValidator({
    issuers: [{ issuer, audience, jwksUri: 'https://login.example.test/jwks' }],
    now: () => now,
    fetcher: async () => new Response(' '.repeat(256 * 1024 + 1), { status: 200 }),
  });
  await assert.rejects(() => instance.validate(token()), OidcTokenInfrastructureError);
});

test('rejects JWKS responses containing private RSA key material', async () => {
  const privateJwk = { ...publicJwk, d: privateKey.export({ format: 'jwk' }).d };
  const instance = new OidcTokenValidator({
    issuers: [{ issuer, audience, jwksUri: 'https://login.example.test/jwks' }],
    now: () => now,
    fetcher: async () => new Response(JSON.stringify({ keys: [privateJwk] }), { status: 200 }),
  });
  await assert.rejects(() => instance.validate(token()), OidcTokenInfrastructureError);
});

test('rejects signing keys with oversized key identifiers or RSA parameters', async () => {
  const oversizedKid = { ...publicJwk, kid: 'k'.repeat(129) };
  const oversizedModulus = { ...publicJwk, n: 'A'.repeat(2_049) };
  for (const key of [oversizedKid, oversizedModulus]) {
    const instance = new OidcTokenValidator({
      issuers: [{ issuer, audience, jwksUri: 'https://login.example.test/jwks' }],
      now: () => now,
      fetcher: async () => new Response(JSON.stringify({ keys: [key] }), { status: 200 }),
    });
    await assert.rejects(() => instance.validate(token()), OidcTokenInfrastructureError);
  }
});


test('rejects oversized or control-character JWT key identifiers before JWKS lookup', async () => {
  await assert.rejects(
    () => validator().validate(token({}, { kid: 'k'.repeat(129) })),
    OidcTokenValidationError,
  );
  await assert.rejects(
    () => validator().validate(token({}, { kid: 'key-1\u0000' })),
    OidcTokenValidationError,
  );
});


test('coalesces concurrent JWKS refreshes for the same issuer', async () => {
  let calls = 0;
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const instance = new OidcTokenValidator({
    issuers: [{ issuer, audience, jwksUri: 'https://login.example.test/jwks' }],
    now: () => now,
    fetcher: async () => {
      calls += 1;
      await gate;
      return new Response(JSON.stringify({ keys: [publicJwk] }), { status: 200 });
    },
  });
  const first = instance.validate(token());
  const second = instance.validate(token());
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(calls, 1);
  release();
  await Promise.all([first, second]);
  assert.equal(calls, 1);
});

test('throttles repeated unknown-kid JWKS refreshes', async () => {
  let calls = 0;
  const instance = new OidcTokenValidator({
    issuers: [{ issuer, audience, jwksUri: 'https://login.example.test/jwks' }],
    now: () => now,
    fetcher: async () => {
      calls += 1;
      return new Response(JSON.stringify({ keys: [publicJwk] }), { status: 200 });
    },
  });
  const unknownKid = token({}, { kid: 'attacker-selected-kid' });
  await assert.rejects(() => instance.validate(unknownKid), OidcTokenValidationError);
  await assert.rejects(() => instance.validate(unknownKid), OidcTokenValidationError);
  assert.equal(calls, 1, 'unknown kid attempts must not trigger repeated JWKS downloads');
});

test('refreshes for a newly rotated key after the unknown-kid cooldown', async () => {
  let clock = now;
  let calls = 0;
  const rotated = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const rotatedJwk = { ...rotated.publicKey.export({ format: 'jwk' }), kid: 'key-2', use: 'sig', alg: 'RS256' };
  const instance = new OidcTokenValidator({
    issuers: [{ issuer, audience, jwksUri: 'https://login.example.test/jwks' }],
    now: () => clock,
    fetcher: async () => {
      calls += 1;
      return new Response(JSON.stringify({ keys: [calls === 1 ? publicJwk : rotatedJwk] }), { status: 200 });
    },
  });
  await instance.validate(token());
  assert.equal(calls, 1);

  clock += 30_001;
  const header = encode({ alg: 'RS256', typ: 'JWT', kid: 'key-2' });
  const claims = encode({
    iss: issuer, sub: 'opaque-user-subject', aud: audience,
    iat: Math.floor(clock / 1000) - 5, exp: Math.floor(clock / 1000) + 300,
  });
  const input = header + '.' + claims;
  const rotatedToken = input + '.' + sign('RSA-SHA256', Buffer.from(input), rotated.privateKey).toString('base64url');
  const identity = await instance.validate(rotatedToken);
  assert.equal(identity.subject, 'opaque-user-subject');
  assert.equal(calls, 2, 'one refresh should discover the rotated signing key');
});

test('invalidates a compromised issuer key immediately within this process', async () => {
  const rotated = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const rotatedJwk = { ...rotated.publicKey.export({ format: 'jwk' }), kid: 'key-2', use: 'sig', alg: 'RS256' };
  let keys = [publicJwk];
  let calls = 0;
  const instance = new OidcTokenValidator({
    issuers: [{ issuer, audience, jwksUri: 'https://login.example.test/jwks' }],
    now: () => now,
    fetcher: async () => {
      calls += 1;
      return new Response(JSON.stringify({ keys }), { status: 200 });
    },
  });

  const compromisedToken = token();
  await instance.validate(compromisedToken);
  keys = [rotatedJwk];
  assert.equal(instance.invalidateIssuer(issuer), true);
  assert.equal(instance.invalidateIssuer('https://untrusted.example/'), false);
  await assert.rejects(() => instance.validate(compromisedToken), OidcTokenValidationError);

  const header = encode({ alg: 'RS256', typ: 'JWT', kid: 'key-2' });
  const claims = encode({
    iss: issuer, sub: 'opaque-user-subject', aud: audience,
    iat: Math.floor(now / 1000) - 5, exp: Math.floor(now / 1000) + 300,
  });
  const input = header + '.' + claims;
  const rotatedToken = input + '.' + sign('RSA-SHA256', Buffer.from(input), rotated.privateKey).toString('base64url');
  const identity = await instance.validate(rotatedToken);
  assert.equal(identity.subject, 'opaque-user-subject');
  assert.equal(calls, 2);
});

test('an in-flight stale JWKS response cannot restore keys after emergency invalidation', async () => {
  const rotated = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const rotatedJwk = { ...rotated.publicKey.export({ format: 'jwk' }), kid: 'key-2', use: 'sig', alg: 'RS256' };
  let releaseFirst;
  let calls = 0;
  const firstResponse = new Promise(resolve => { releaseFirst = resolve; });
  const instance = new OidcTokenValidator({
    issuers: [{ issuer, audience, jwksUri: 'https://login.example.test/jwks' }],
    now: () => now,
    fetcher: async () => {
      calls += 1;
      if (calls === 1) return firstResponse;
      return new Response(JSON.stringify({ keys: [rotatedJwk] }), { status: 200 });
    },
  });

  const staleValidation = instance.validate(token());
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(calls, 1);
  assert.equal(instance.invalidateIssuer(issuer), true);

  const header = encode({ alg: 'RS256', typ: 'JWT', kid: 'key-2' });
  const claims = encode({
    iss: issuer, sub: 'opaque-user-subject', aud: audience,
    iat: Math.floor(now / 1000) - 5, exp: Math.floor(now / 1000) + 300,
  });
  const input = header + '.' + claims;
  const rotatedToken = input + '.' + sign('RSA-SHA256', Buffer.from(input), rotated.privateKey).toString('base64url');
  assert.equal((await instance.validate(rotatedToken)).subject, 'opaque-user-subject');

  releaseFirst(new Response(JSON.stringify({ keys: [publicJwk] }), { status: 200 }));
  await assert.rejects(staleValidation, OidcTokenInfrastructureError);
  assert.equal((await instance.validate(rotatedToken)).subject, 'opaque-user-subject');
  assert.equal(calls, 2);
});

test('bounds configured issuers and JWKS cache lifetime', () => {
  const issuerConfig = { issuer, audience, jwksUri: 'https://login.example.test/jwks' };
  assert.throws(() => new OidcTokenValidator({ issuers: Array.from({ length: 65 }, (_, i) => ({ ...issuerConfig, issuer: issuer + i })) }));
  assert.throws(() => new OidcTokenValidator({ issuers: [issuerConfig], jwksCacheTtlMs: 3_600_001 }));
});

test('rejects malformed UTF-8 JWKS payloads as infrastructure failures', async () => {
  const instance = new OidcTokenValidator({
    issuers: [{ issuer, audience, jwksUri: 'https://login.example.test/jwks' }],
    now: () => now,
    fetcher: async () => new Response(Buffer.from([0x7b, 0x22, 0x6b, 0x65, 0x79, 0x73, 0x22, 0x3a, 0xff, 0x7d]), { status: 200 }),
  });
  await assert.rejects(() => instance.validate(token()), error => error instanceof OidcTokenInfrastructureError);
});

test('rejects malformed UTF-8 and non-canonical base64url JWT segments', async () => {
  const instance = validator();
  const invalidHeader = Buffer.from([0x7b, 0x22, 0x61, 0x22, 0x3a, 0xff, 0x7d]).toString('base64url');
  const claims = encode({
    iss: issuer, sub: 'opaque-user-subject', aud: audience,
    iat: Math.floor(now / 1000) - 5, exp: Math.floor(now / 1000) + 300,
  });
  await assert.rejects(() => instance.validate(invalidHeader + '.' + claims + '.AA'), OidcTokenValidationError);
  const valid = token();
  const parts = valid.split('.');
  await assert.rejects(() => instance.validate(parts[0] + '=' + '.' + parts[1] + '.' + parts[2]), OidcTokenValidationError);
});

test('rejects ambiguous issuer URLs and invalid audience claims', async () => {
  assert.throws(() => new OidcTokenValidator({
    issuers: [{ issuer, audience, jwksUri: 'https://login.example.test/jwks?redirect=https://attacker.example/' }],
  }));
  assert.throws(() => new OidcTokenValidator({
    issuers: [{ issuer, audience: ' '.repeat(257), jwksUri: 'https://login.example.test/jwks' }],
  }));
  await assert.rejects(() => validator().validate(token({ aud: [audience, audience], azp: audience })), OidcTokenValidationError);
  await assert.rejects(() => validator().validate(token({ azp: 'another-client' })), OidcTokenValidationError);
});
