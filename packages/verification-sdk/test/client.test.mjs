import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { MetaduskIdentityClient, MetaduskIdentityError, CUSTOMER_IDENTITY_PROVIDER_CONTRACT_VERSION, verifyMetaduskWebhookSignature } from '../dist/index.js';

test('verifies provider-neutral Metadusk callback signatures over exact raw bytes', () => {
  const secret = 'customer-webhook-secret-with-at-least-32-bytes';
  const timestamp = '2026-12-04T10:00:00.000Z';
  const rawBody = Buffer.from(JSON.stringify({
    apiVersion: 'v1',
    type: 'verification.updated',
    correlationId: 'opaque-correlation-1',
  }));
  const signature = createHmac('sha256', secret)
    .update(timestamp).update('.').update(rawBody).digest('base64');
  assert.equal(verifyMetaduskWebhookSignature({
    secret, timestamp, signature, rawBody, nowMs: Date.parse(timestamp),
  }), true);
  assert.equal(verifyMetaduskWebhookSignature({
    secret, timestamp, signature, rawBody: Buffer.from(rawBody.toString() + ' '), nowMs: Date.parse(timestamp),
  }), false);
  assert.equal(verifyMetaduskWebhookSignature({
    secret, timestamp, signature, rawBody, nowMs: Date.parse(timestamp) + 6 * 60 * 1000,
  }), false);
  assert.equal(verifyMetaduskWebhookSignature({
    secret, timestamp, signature: 'invalid', rawBody, nowMs: Date.parse(timestamp),
  }), false);
});

test('exports the runtime-compatible customer identity provider contract version', () => {
  assert.equal(CUSTOMER_IDENTITY_PROVIDER_CONTRACT_VERSION, '2.0.0');
});

const token = 'test-token-' + '0'.repeat(40);
const jwtToken = [Buffer.from(JSON.stringify({ alg: 'none' })).toString('base64url'), Buffer.from(JSON.stringify({ sub: 'test' })).toString('base64url'), 'signature'].join('.');

test('fetches products with a short-lived server-side bearer token and no-store cache', async () => {
  let calls = 0;
  const client = new MetaduskIdentityClient({
    baseUrl: 'https://identity.example.test',
    getAccessToken: async () => { calls += 1; return token; },
    fetcher: async (url, init) => {
      assert.equal(url.href, 'https://identity.example.test/v1/products');
      assert.equal(new Headers(init.headers).get('authorization'), `Bearer ${token}`);
      assert.equal(init.cache, 'no-store');
      assert.equal(init.redirect, 'error');
      return Response.json({ products: [{ id: 'kyc', name: 'KYC', description: 'Individual identity', versions: [] }] });
    },
  });
  const products = await client.listProducts();
  assert.equal(products[0].id, 'kyc');
  assert.equal(calls, 1);
});

test('gets versions and submits verification requests without retrying or storing credentials', async () => {
  let tokenCalls = 0;
  let requestBody;
  let requestMethod;
  const client = new MetaduskIdentityClient({
    baseUrl: 'https://identity.example.test/',
    getAccessToken: () => { tokenCalls += 1; return token; },
    fetcher: async (url, init) => {
      if (url.pathname.endsWith('/versions')) return Response.json({ versions: [{ version: '1.0.0', status: 'catalogue' }] });
      requestMethod = init.method;
      requestBody = JSON.parse(init.body);
      return Response.json({ verification: { id: 'ephemeral-1', status: 'completed', outcome: 'verified' } });
    },
  });
  const versions = await client.getProductVersions('kyc');
  assert.equal(versions[0].version, '1.0.0');
  const result = await client.createVerification('kyc', {
    kind: 'government_id', countryCode: 'NG',
    subject: { reference: 'customer-ref', type: 'individual' },
    consent: { captured: true, capturedAt: '2026-11-29T09:59:00.000Z', noticeVersion: 'notice-v1' },
    evidence: [{ type: 'government_id_front', mediaType: 'image/jpeg', data: 'aGVsbG8=' }],
    passportChip: {
      standard: 'icao9303',
      readAt: '2026-11-29T09:59:30.000Z',
      sodBase64: 'c29k',
      dataGroups: [{ number: 1, dataBase64: 'ZGcx' }],
    },
  });
  assert.equal(result.id, 'ephemeral-1');
  assert.equal(requestMethod, 'POST');
  assert.equal(requestBody.evidence[0].data, 'aGVsbG8=');
  assert.equal(requestBody.passportChip.standard, 'icao9303');
  assert.equal(requestBody.passportChip.dataGroups[0].number, 1);
  assert.equal(tokenCalls, 2);
});

test('accepts HTTP 202 asynchronous submissions and preserves opaque correlation IDs', async () => {
  let sent;
  const client = new MetaduskIdentityClient({
    baseUrl: 'https://identity.example.test',
    getAccessToken: () => token,
    fetcher: async (_url, init) => {
      sent = JSON.parse(init.body);
      return Response.json({ verification: {
        id: 'ephemeral-accepted-1',
        status: 'accepted',
        countryCode: 'NG',
        policyVersion: 'ng-kyc-v1',
        createdAt: '2026-12-04T10:00:00.000Z',
        updatedAt: '2026-12-04T10:00:00.000Z',
        checks: [],
      } }, { status: 202 });
    },
  });
  const result = await client.createVerification('kyc', {
    kind: 'government_id',
    countryCode: 'NG',
    correlationId: 'customer-attempt-2026-000123',
    subject: { reference: 'customer-ref-123', type: 'individual' },
    consent: { captured: true, capturedAt: '2026-12-04T09:59:00.000Z', noticeVersion: 'notice-v1' },
    evidence: [{ type: 'government_id_front', mediaType: 'image/png', data: 'aGVsbG8=' }],
  });
  assert.equal(result.status, 'accepted');
  assert.equal(result.outcome, undefined);
  assert.deepEqual(result.checks, []);
  assert.equal(sent.correlationId, 'customer-attempt-2026-000123');
});

test('maps safe API errors without exposing request or token details', async () => {
  const client = new MetaduskIdentityClient({
    baseUrl: 'https://identity.example.test',
    getAccessToken: () => token,
    fetcher: async () => Response.json({
      error: { code: 'coverage_unavailable', message: 'The requested verification capability is not currently available.', requestId: 'req-1' },
    }, { status: 422 }),
  });
  await assert.rejects(() => client.listProducts(), (error) =>
    error instanceof MetaduskIdentityError &&
    error.status === 422 && error.code === 'coverage_unavailable' &&
    error.requestId === 'req-1' && !error.message.includes(token));
});

test('rejects unsafe service URLs, invalid product IDs and malformed access tokens', async () => {
  assert.throws(() => new MetaduskIdentityClient({ baseUrl: 'http://identity.example.test', getAccessToken: () => token }));
  assert.throws(() => new MetaduskIdentityClient({ baseUrl: 'https://user:pass@identity.example.test', getAccessToken: () => token }));
  const client = new MetaduskIdentityClient({ baseUrl: 'https://identity.example.test', getAccessToken: () => 'short' });
  await assert.rejects(() => client.getProductVersions('../kyc'), TypeError);
  await assert.rejects(() => client.listProducts(), TypeError);
  const malformed = new MetaduskIdentityClient({ baseUrl: 'https://identity.example.test', getAccessToken: () => 'not-a-token' });
  await assert.rejects(() => malformed.listProducts(), TypeError);
});

test('does not retry transport failures', async () => {
  let calls = 0;
  const client = new MetaduskIdentityClient({
    baseUrl: 'https://identity.example.test',
    getAccessToken: () => token,
    fetcher: async () => { calls += 1; throw new Error('network failure'); },
  });
  await assert.rejects(() => client.listProducts(), (error) => error instanceof MetaduskIdentityError && error.code === 'transport_error');
  assert.equal(calls, 1);
});


test('bounds access-token provider wait time and never starts the API request after timeout', async () => {
  let fetchCalls = 0;
  const client = new MetaduskIdentityClient({
    baseUrl: 'https://identity.example.test',
    timeoutMs: 1_000,
    getAccessToken: () => new Promise(() => {}),
    fetcher: async () => { fetchCalls += 1; throw new Error('fetch must not be called'); },
  });
  await assert.rejects(() => client.listProducts(), error =>
    error instanceof MetaduskIdentityError && error.code === 'token_provider_error');
  assert.equal(fetchCalls, 0);
});

test('sanitizes access-token provider exceptions', async () => {
  const secret = 'issuer-secret-canary-8f21';
  const client = new MetaduskIdentityClient({
    baseUrl: 'https://identity.example.test',
    getAccessToken: async () => { throw new Error(secret); },
    fetcher: async () => { throw new Error('fetch must not be called'); },
  });
  await assert.rejects(() => client.listProducts(), (error) =>
    error instanceof MetaduskIdentityError &&
    error.code === 'token_provider_error' &&
    !error.message.includes(secret));
});


test('rejects service URL paths and oversized API responses', async () => {
  assert.throws(() => new MetaduskIdentityClient({
    baseUrl: 'https://identity.example.test/api',
    getAccessToken: () => token,
  }), TypeError);

  const oversized = new MetaduskIdentityClient({
    baseUrl: 'https://identity.example.test',
    getAccessToken: () => token,
    fetcher: async () => new Response(new Uint8Array(1024 * 1024 + 1), { status: 200 }),
  });
  await assert.rejects(() => oversized.listProducts(), (error) =>
    error instanceof MetaduskIdentityError &&
    error.status === 200 &&
    error.code === 'invalid_response');
});

test('exposes headless application, organisation and authorization SDK methods', async () => {
  const calls = [];
  const client = new MetaduskIdentityClient({
    baseUrl: 'https://identity.example.test',
    getAccessToken: () => token,
    fetcher: async (url, init) => {
      calls.push({ path: url.pathname, method: init.method, body: init.body ? JSON.parse(init.body) : undefined });
      if (url.pathname === '/v1/applications') return Response.json({ application: { id: 'mdi_app_123', clientId: 'mdi_app_123', name: 'Server', type: 'confidential', redirectUris: [], status: 'active' }, clientSecret: 'one-time-secret' });
      if (url.pathname === '/v1/organisations') return Response.json({ organisation: { id: 'mdi_org_0123456789abcdef0123456789abcdef', name: 'Org', status: 'active' } });
      return Response.json({ decision: { allowed: true, reason: 'role_permission_granted', permission: 'organisation:read', organisationId: 'mdi_org_0123456789abcdef0123456789abcdef', policyVersion: '1' } });
    },
  });
  const app = await client.createApplication({ name: 'Server', type: 'confidential', redirectUris: ['https://app.example.test/cb'] });
  assert.equal(app.clientSecret, 'one-time-secret');
  const org = await client.createOrganisation('Org');
  assert.equal(org.name, 'Org');
  const decision = await client.decidePermission(org.id, 'organisation:read');
  assert.equal(decision.allowed, true);
  assert.deepEqual(calls.map(c => c.path), ['/v1/applications', '/v1/organisations', '/v1/authorization/decisions']);
});

test('requests OAuth client-credentials tokens and retrieves metadata and signing keys',async()=>{
 const calls=[],client=new MetaduskIdentityClient({baseUrl:'https://identity.example.test',getAccessToken:()=>token,fetcher:async(url,init)=>{calls.push({path:url.pathname,init});if(url.pathname==='/oauth2/token')return Response.json({access_token:jwtToken,token_type:'Bearer',expires_in:600,scope:'organisation:read'});if(url.pathname==='/oauth2/jwks')return Response.json({keys:[{kty:'OKP',crv:'Ed25519',x:'public',use:'sig',alg:'EdDSA',kid:'key-1'}]});return Response.json({issuer:'https://identity.example.test',token_endpoint:'https://identity.example.test/oauth2/token',jwks_uri:'https://identity.example.test/oauth2/jwks',revocation_endpoint:'https://identity.example.test/oauth2/revoke',introspection_endpoint:'https://identity.example.test/oauth2/introspect',grant_types_supported:['client_credentials'],token_endpoint_auth_methods_supported:['client_secret_basic']})}});
 const issued=await client.getClientCredentialsToken({clientId:'mdi_app_0123456789abcdef0123456789abcdef',clientSecret:'s'.repeat(40),scope:['organisation:read']});assert.equal(issued.expires_in,600);
 assert.equal((await client.getOAuthMetadata()).grant_types_supported[0],'client_credentials');assert.equal((await client.getSigningKeys()).keys[0].alg,'EdDSA');assert.deepEqual(calls.map(c=>c.path),['/oauth2/token','/.well-known/oauth-authorization-server','/oauth2/jwks']);assert.equal(calls[0].init.cache,'no-store');
});

test('starts OpenID Connect authorization with fresh PKCE, state and nonce and supports consent',async()=>{
 const calls=[],client=new MetaduskIdentityClient({baseUrl:'https://identity.example.test',getAccessToken:()=>token,fetcher:async(url,init)=>{calls.push({path:url.pathname,body:init.body&&JSON.parse(init.body)});return Response.json(url.pathname==='/oauth2/authorize'?{consent_required:true,consent_request_id:'c'.repeat(32),client:{client_id:'mdi_app_0123456789abcdef0123456789abcdef',name:'Test'},scopes:['openid','profile']}:{approved:true,redirect_url:'https://client.example.test/cb?code=x&state=y'})}});
 const start=await client.beginOpenIdConnectAuthorization({clientId:'mdi_app_0123456789abcdef0123456789abcdef',redirectUri:'https://client.example.test/cb'});assert.equal(start.consent_required,true);assert.equal(start.codeVerifier.length,43);assert.equal(start.state.length,32);assert.equal(start.nonce.length,32);assert.equal(calls[0].body.codeChallengeMethod,'S256');assert.equal(calls[0].body.state,start.state);
 const consent=await client.completeOpenIdConnectConsent(start.consent_request_id,'approve');assert.equal(consent.approved,true);assert.deepEqual(calls.map(c=>c.path),['/oauth2/authorize','/oauth2/consent']);
});
test('exchanges authorization code and calls userinfo with only the returned access token',async()=>{
 const calls=[],client=new MetaduskIdentityClient({baseUrl:'https://identity.example.test',getAccessToken:()=>token,fetcher:async(url,init)=>{calls.push({path:url.pathname,headers:new Headers(init.headers)});if(url.pathname==='/oauth2/token')return Response.json({access_token:jwtToken,id_token:jwtToken,token_type:'Bearer',expires_in:600,scope:'openid profile'});return Response.json({sub:'mdi_123',name:'Example User'})}});
 const result=await client.exchangeOpenIdConnectCode({clientId:'mdi_app_0123456789abcdef0123456789abcdef',redirectUri:'https://client.example.test/cb',code:'c'.repeat(43),codeVerifier:'v'.repeat(43)});assert.equal(result.token_type,'Bearer');const info=await client.getOpenIdUserInfo(result.access_token);assert.equal(info.sub,'mdi_123');assert.equal(calls[1].headers.get('authorization'),'Bearer '+jwtToken);assert.equal(calls[1].headers.has('content-type'),false);
});
test('supports confidential OIDC token exchange with HTTP Basic authentication',async()=>{
 let captured;const client=new MetaduskIdentityClient({baseUrl:'https://identity.example.test',getAccessToken:()=>token,fetcher:async(url,init)=>{captured={headers:new Headers(init.headers),body:init.body};return Response.json({access_token:jwtToken,id_token:jwtToken,token_type:'Bearer',expires_in:600,scope:'openid'})}});
 await client.exchangeOpenIdConnectCode({clientId:'mdi_app_0123456789abcdef0123456789abcdef',clientSecret:'s'.repeat(40),redirectUri:'https://client.example.test/cb',code:'c'.repeat(43),codeVerifier:'v'.repeat(43)});assert.match(captured.headers.get('authorization'),/^Basic /);assert.equal(new URLSearchParams(captured.body).has('client_id'),false);
});

test('discovers OIDC metadata and verifies EdDSA ID token signature, issuer, audience and nonce',async()=>{
 const {generateKeyPairSync,sign}=await import('node:crypto'),pair=generateKeyPairSync('ed25519'),jwk=pair.publicKey.export({format:'jwk'}),kid='test-ed25519-key',nonce='n'.repeat(24),clientId='mdi_app_0123456789abcdef0123456789abcdef',encode=value=>Buffer.from(JSON.stringify(value)).toString('base64url'),header=encode({alg:'EdDSA',typ:'JWT',kid}),payload=encode({iss:'https://identity.example.test',sub:'mdi_identity_123',aud:clientId,iat:Math.floor(Date.now()/1000),exp:Math.floor(Date.now()/1000)+600,nonce,auth_time:Math.floor(Date.now()/1000)}),input=header+'.'+payload,idToken=input+'.'+sign(null,Buffer.from(input),pair.privateKey).toString('base64url');
 const client=new MetaduskIdentityClient({baseUrl:'https://identity.example.test',getAccessToken:()=>token,fetcher:async url=>url.pathname==='/oauth2/jwks'?Response.json({keys:[{...jwk,kid,use:'sig',alg:'EdDSA'}]}):Response.json({issuer:'https://identity.example.test',authorization_endpoint:'https://identity.example.test/oauth2/authorize',token_endpoint:'https://identity.example.test/oauth2/token',userinfo_endpoint:'https://identity.example.test/oauth2/userinfo',jwks_uri:'https://identity.example.test/oauth2/jwks',response_types_supported:['code'],code_challenge_methods_supported:['S256'],id_token_signing_alg_values_supported:['EdDSA']})});
 assert.equal((await client.getOpenIdConfiguration()).issuer,'https://identity.example.test');const claims=await client.verifyOpenIdIdToken(idToken,{clientId,expectedNonce:nonce});assert.equal(claims.sub,'mdi_identity_123');await assert.rejects(client.verifyOpenIdIdToken(idToken,{clientId,expectedNonce:'wrong-nonce-value-12345'}),e=>e.code==='invalid_id_token');
});


test('accepts customer-owned opaque session tokens for delegated identity API calls', async () => {
  const customerSession = 'customer-owned-session-token'.padEnd(48, 'x');
  let authorization;
  const client = new MetaduskIdentityClient({
    baseUrl: 'https://identity.example.test',
    getAccessToken: () => customerSession,
    fetcher: async (_url, init) => {
      authorization = new Headers(init.headers).get('authorization');
      return Response.json({ identity: { id: 'mdi_ext_dGVuYW50.Y3VzdG9tZXI', status: 'active' } });
    },
  });
  const result = await client.getCurrentIdentity();
  assert.equal(result.identity.status, 'active');
  assert.equal(authorization, 'Bearer ' + customerSession);
});


test('uses an opaque customer-owned session token for delegated identity lookup', async () => {
  const customerSession = 'customer-owned-session-token'.padEnd(48, 'x');
  let authorization;
  const client = new MetaduskIdentityClient({
    baseUrl: 'https://identity.example.test',
    getAccessToken: () => customerSession,
    fetcher: async (url, init) => {
      assert.equal(url.pathname, '/v1/identities/me');
      authorization = new Headers(init.headers).get('authorization');
      return Response.json({ identity: { id: 'mdi_ext_dGVuYW50.Y3VzdG9tZXI', status: 'active' } });
    },
  });
  const result = await client.getCurrentIdentity();
  assert.equal(result.identity.status, 'active');
  assert.equal(authorization, 'Bearer ' + customerSession);
});


test('requires the OIDC authorized-party claim when an ID token has multiple audiences', async () => {
  const { generateKeyPairSync, sign } = await import('node:crypto');
  const pair = generateKeyPairSync('ed25519');
  const jwk = pair.publicKey.export({ format: 'jwk' });
  const kid = 'multi-audience-key';
  const nonce = 'multi-audience-nonce-12345';
  const clientId = 'mdi_app_0123456789abcdef0123456789abcdef';
  const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const createToken = claims => {
    const header = encode({ alg: 'EdDSA', typ: 'JWT', kid });
    const payload = encode({
      iss: 'https://identity.example.test',
      sub: 'mdi_identity_123',
      iat: now,
      exp: now + 600,
      nonce,
      auth_time: now,
      ...claims,
    });
    const input = header + '.' + payload;
    return input + '.' + sign(null, Buffer.from(input), pair.privateKey).toString('base64url');
  };
  const client = new MetaduskIdentityClient({
    baseUrl: 'https://identity.example.test',
    getAccessToken: () => token,
    fetcher: async url => url.pathname === '/oauth2/jwks'
      ? Response.json({ keys: [{ ...jwk, kid, use: 'sig', alg: 'EdDSA' }] })
      : Response.json({
          issuer: 'https://identity.example.test',
          authorization_endpoint: 'https://identity.example.test/oauth2/authorize',
          token_endpoint: 'https://identity.example.test/oauth2/token',
          userinfo_endpoint: 'https://identity.example.test/oauth2/userinfo',
          jwks_uri: 'https://identity.example.test/oauth2/jwks',
          response_types_supported: ['code'],
          code_challenge_methods_supported: ['S256'],
          id_token_signing_alg_values_supported: ['EdDSA'],
        }),
  });
  const input = { clientId, expectedNonce: nonce };
  const audiences = [clientId, 'https://resource.example.test'];
  assert.equal((await client.verifyOpenIdIdToken(createToken({ aud: audiences, azp: clientId }), input)).sub, 'mdi_identity_123');
  await assert.rejects(
    client.verifyOpenIdIdToken(createToken({ aud: audiences }), input),
    error => error.code === 'invalid_id_token',
  );
  await assert.rejects(
    client.verifyOpenIdIdToken(createToken({ aud: audiences, azp: 'mdi_app_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' }), input),
    error => error.code === 'invalid_id_token',
  );
});


test('exposes liveness and readiness, including expected 503 not-ready states', async () => {
  const paths = [];
  const client = new MetaduskIdentityClient({
    baseUrl: 'https://identity.example.test',
    getAccessToken: () => token,
    fetcher: async (url) => {
      paths.push(url.pathname);
      if (url.pathname === '/health/live') {
        return Response.json({ status: 'ok', service: 'metadusk-identity', requestId: 'live-1' });
      }
      if (url.pathname === '/health/ready') {
        return Response.json({
          status: 'ready',
          checks: { productCatalogue: 'ok' },
          verificationRuntime: 'disabled',
          requestId: 'ready-1',
        });
      }
      if (url.pathname === '/health/verification-ready') {
        return Response.json({
          status: 'not_ready',
          checks: {
            runtime: 'disabled',
            approvedLiveRoutes: 0,
            releasePolicy: 'blocked_no_persistence',
          },
          requestId: 'verification-ready-1',
        }, { status: 503 });
      }
      throw new Error('Unexpected endpoint');
    },
  });

  assert.equal((await client.getLiveness()).status, 'ok');
  assert.equal((await client.getReadiness()).verificationRuntime, 'disabled');
  const verificationReadiness = await client.getVerificationReadiness();
  assert.equal(verificationReadiness.status, 'not_ready');
  assert.equal(verificationReadiness.checks.approvedLiveRoutes, 0);
  assert.deepEqual(paths, ['/health/live', '/health/ready', '/health/verification-ready']);
});


test('submits reference-only age, address, phone and email verification requests through the SDK', async () => {
  const calls = [];
  const client = new MetaduskIdentityClient({
    baseUrl: 'https://identity.example.test',
    getAccessToken: () => token,
    fetcher: async (url, init) => {
      calls.push({ path: url.pathname, body: JSON.parse(init.body) });
      return Response.json({ apiVersion: 'v1', requestId: 'verification-request-1', verification: {
        id: 'verification-1', status: 'completed', outcome: 'verified',
        countryCode: 'NG', policyVersion: 'ng-v1',
        createdAt: '2026-11-29T10:00:00.000Z', updatedAt: '2026-11-29T10:00:01.000Z',
        checks: [{ check: calls.at(-1).body.kind, outcome: 'verified', reasonCodes: ['SOURCE_UNAVAILABLE'],
          checkedAt: '2026-11-29T10:00:01.000Z', source: { provider: 'metadusk-identity' } }],
      } });
    },
  });
  const products = [
    ['age-verification', 'age_verification'],
    ['address-verification', 'address_verification'],
    ['phone-verification', 'phone_verification'],
    ['email-verification', 'email_verification'],
  ];
  for (const [productId, kind] of products) {
    const result = await client.createVerification(productId, {
      kind, countryCode: 'NG',
      subject: { reference: 'opaque-customer-reference', type: 'individual' },
      consent: { captured: true, capturedAt: '2026-11-29T09:59:00.000Z', noticeVersion: 'notice-v1' },
      evidence: [],
    });
    assert.equal(result.checks[0].check, kind);
  }
  assert.deepEqual(calls.map(call => call.path), products.map(([id]) => '/v1/products/' + id + '/verifications'));
  assert.ok(calls.every(call => call.body.evidence.length === 0));
});


test('submits reference-only AML, sanctions, PEP and fraud screening requests through the SDK', async () => {
  const calls = [];
  const client = new MetaduskIdentityClient({
    baseUrl: 'https://identity.example.test',
    getAccessToken: () => token,
    fetcher: async (url, init) => {
      calls.push({ path: url.pathname, body: JSON.parse(init.body) });
      return Response.json({ apiVersion: 'v1', requestId: 'screening-request-1', verification: {
        id: 'screening-1', status: 'completed', outcome: 'verified',
        countryCode: 'NG', policyVersion: 'ng-screening-v1',
        createdAt: '2026-11-29T10:00:00.000Z', updatedAt: '2026-11-29T10:00:01.000Z',
        checks: [{ check: calls.at(-1).body.kind, outcome: 'verified', reasonCodes: ['AML_NO_ALERT'],
          checkedAt: '2026-11-29T10:00:01.000Z', source: { provider: 'metadusk-identity' } }],
      } });
    },
  });
  const products = [
    ['aml', 'aml_screening'],
    ['sanctions', 'sanctions_screening'],
    ['pep', 'pep_screening'],
    ['fraud', 'fraud_risk_assessment'],
  ];
  for (const [productId, kind] of products) {
    const result = await client.createVerification(productId, {
      kind, countryCode: 'NG',
      subject: { reference: 'opaque-subject-reference', type: 'business' },
      consent: { captured: true, capturedAt: '2026-11-29T09:59:00.000Z', noticeVersion: 'notice-v1' },
      evidence: [],
    });
    assert.equal(result.checks[0].check, kind);
  }
  assert.deepEqual(calls.map(call => call.path), products.map(([id]) => '/v1/products/' + id + '/verifications'));
  assert.ok(calls.every(call => call.body.evidence.length === 0));
});


test('submits transaction monitoring and travel-rule context through the SDK', async () => {
  const client = new MetaduskIdentityClient({
    baseUrl: 'https://identity.example.test',
    getAccessToken: () => token,
    fetcher: async (_url, init) => {
      const body = JSON.parse(init.body);
      return Response.json({ apiVersion: 'v1', requestId: 'transaction-request-1', verification: {
        id: 'transaction-check-1', status: 'completed', outcome: 'verified',
        countryCode: 'NG', policyVersion: 'ng-v1',
        createdAt: '2026-11-29T10:00:00.000Z', updatedAt: '2026-11-29T10:00:01.000Z',
        checks: [{ check: body.kind, outcome: 'verified', reasonCodes: ['TRANSACTION_RISK_LOW'],
          checkedAt: '2026-11-29T10:00:01.000Z', source: { provider: 'metadusk-identity' } }],
      } });
    },
  });
  const transaction = {
    assetCode: 'USDC', assetType: 'virtual_asset', amount: '1250.50',
    originCountry: 'NG', destinationCountry: 'GB',
    originatorReference: 'originator-ref-01', beneficiaryReference: 'beneficiary-ref-01',
    network: 'ethereum', transactionHash: '0x1234567890abcdef',
  };
  for (const [productId, kind] of [
    ['transaction-monitoring', 'transaction_monitoring'],
    ['travel-rule', 'travel_rule'],
  ]) {
    const result = await client.createVerification(productId, {
      kind, countryCode: 'NG',
      subject: { reference: 'transaction-ref-01', type: 'transaction' },
      consent: { captured: true, capturedAt: '2026-11-29T09:59:00.000Z', noticeVersion: 'notice-v1' },
      evidence: [], transaction,
    });
    assert.equal(result.checks[0].check, kind);
  }
});


test('retrieves truthful product implementation and provider capability status', async () => {
  let requestedPath;
  const client = new MetaduskIdentityClient({
    baseUrl: 'https://identity.example.test',
    getAccessToken: () => token,
    fetcher: async (url) => {
      requestedPath = url.pathname;
      return Response.json({
        apiVersion: 'v1',
        product: 'email-verification',
        name: 'Email Verification',
        capability: {
          id: 'email-verification',
          implementationStatus: 'contract_only',
          providerIntegrationStatus: 'not_configured',
          operationalStatus: 'disabled',
          supportedOperations: ['verification:email'],
          supportedVerificationKinds: ['email_verification'],
          notes: 'Provider integration is not configured.',
        },
        requestId: 'capability-request-1',
      });
    },
  });
  const capability = await client.getProductCapabilities('email-verification');
  assert.equal(requestedPath, '/v1/products/email-verification/capabilities');
  assert.equal(capability.id, 'email-verification');
  assert.equal(capability.implementationStatus, 'contract_only');
  assert.equal(capability.providerIntegrationStatus, 'not_configured');
  assert.equal(capability.operationalStatus, 'disabled');
  assert.deepEqual(capability.supportedOperations, ['verification:email']);
  await assert.rejects(() => client.getProductCapabilities('../invalid'), TypeError);
});
