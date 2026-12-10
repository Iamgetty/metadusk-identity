import test from 'node:test';
import assert from 'node:assert/strict';
import { connect, createServer as createNetServer } from 'node:net';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { chmodSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createSyntheticPdf } from './synthetic-pdf.mjs';
import { createSyntheticMrzPng } from './synthetic-mrz-png.mjs';
import { createSmileIdWebApiAdapter } from '../dist/smile-id-webapi-adapter.js';
import { createSmileIdSignature } from '../dist/smile-id-auth.js';
import { createVerificationServer, enforceProductionLaunchPolicy } from '../dist/server.js';
import { OidcTokenValidationError } from '../dist/oidc-token-validation.js';
import { createPersonaWorkflowAdapter } from '../dist/persona-workflow-adapter.js';

process.env.NODE_ENV = 'test';

async function withTimeout(promise, timeoutMs, message) {
  let timer;
  try {
    return await Promise.race([
      promise,
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(message)), timeoutMs); }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function withServer(fn) {
  const server = createVerificationServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Test server did not bind a TCP port.');
  try { await fn(`http://127.0.0.1:${address.port}`); }
  finally { await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())); }
}


test('standalone launch policy overrides inherited development, test and unset environments', () => {
  const development = { NODE_ENV: 'development' };
  enforceProductionLaunchPolicy(development);
  assert.equal(development.NODE_ENV, 'production');

  const testEnvironment = { NODE_ENV: 'test' };
  enforceProductionLaunchPolicy(testEnvironment);
  assert.equal(testEnvironment.NODE_ENV, 'production');

  const unsetEnvironment = {};
  enforceProductionLaunchPolicy(unsetEnvironment);
  assert.equal(unsetEnvironment.NODE_ENV, 'production');
});

test('standalone executable enforces production no-persistence policy for hostile or missing NODE_ENV', async () => {
  const cases = ['development', 'test', undefined];
  for (const inheritedNodeEnv of cases) {
    const portReservation = createNetServer();
    await new Promise((resolve, reject) => portReservation.listen(0, '127.0.0.1', error => error ? reject(error) : resolve()));
    const address = portReservation.address();
    if (!address || typeof address === 'string') throw new Error('Could not reserve a loopback port.');
    const port = address.port;
    await new Promise((resolve, reject) => portReservation.close(error => error ? reject(error) : resolve()));

    const childEnv = { ...process.env, HOST: '127.0.0.1', PORT: String(port) };
    if (inheritedNodeEnv === undefined) delete childEnv.NODE_ENV;
    else childEnv.NODE_ENV = inheritedNodeEnv;

    const entrypoint = resolve(dirname(fileURLToPath(import.meta.url)), '../dist/server.js');
    const child = spawn(process.execPath, [entrypoint], {
      env: childEnv,
      stdio: ['ignore', 'ignore', 'pipe'],
    });
    let stderr = '';
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', chunk => { stderr = (stderr + chunk).slice(-4_096); });
    let exited = false;
    child.once('exit', () => { exited = true; });

    try {
      let baseUrl;
      for (let attempt = 0; attempt < 60; attempt += 1) {
        if (exited) throw new Error(`Standalone service exited before readiness (NODE_ENV=${inheritedNodeEnv ?? 'unset'}): ${stderr}`);
        try {
          const response = await fetch(`http://127.0.0.1:${port}/health/live`, { signal: AbortSignal.timeout(500) });
          if (response.ok) { baseUrl = `http://127.0.0.1:${port}`; break; }
        } catch { /* The child may still be starting. */ }
        await new Promise(resolve => setTimeout(resolve, 100));
      }
      assert.ok(baseUrl, `Standalone service did not become live (NODE_ENV=${inheritedNodeEnv ?? 'unset'}): ${stderr}`);

      const readiness = await fetch(`${baseUrl}/health/verification-ready`);
      assert.equal(readiness.status, 503);
      const readinessBody = await readiness.json();
      assert.equal(readinessBody.checks.releasePolicy, 'blocked_no_persistence');

      const verification = await fetch(`${baseUrl}/v1/products/kyc/verifications`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${'a'.repeat(40)}`,
          'content-type': 'application/json',
        },
        body: '{}',
      });
      assert.equal(verification.status, 503);
      assert.equal((await verification.json()).error.code, 'verification_disabled_by_no_persistence_policy');
    } finally {
      if (!exited) {
        child.kill('SIGTERM');
        let stopTimer;
        try {
          await Promise.race([
            once(child, 'exit'),
            new Promise((_, reject) => { stopTimer = setTimeout(() => reject(new Error('Standalone service did not stop after SIGTERM.')), 5_000); }),
          ]);
        } finally {
          if (stopTimer) clearTimeout(stopTimer);
        }
      }
    }
  }
});

test('configures bounded HTTP header, body and keep-alive deadlines', () => {
  const server = createVerificationServer();
  assert.equal(server.headersTimeout, 10_000);
  assert.equal(server.requestTimeout, 30_000);
  assert.equal(server.keepAliveTimeout, 5_000);
  // The server is intentionally not listened on in this configuration-only test.
});

test('production readiness requires a private isolated parser socket', async () => {
  const previous = {
    nodeEnv: process.env.NODE_ENV,
    socket: process.env.METADUSK_PARSER_SOCKET,
  };
  const directory = mkdtempSync(join(tmpdir(), 'metadusk-parser-health-'));
  const socketPath = join(directory, 'parser.sock');
  const parser = createNetServer();
  try {
    process.env.NODE_ENV = 'production';
    delete process.env.METADUSK_PARSER_SOCKET;
    const withoutSocket = createVerificationServer();
    await new Promise(resolve => withoutSocket.listen(0, '127.0.0.1', resolve));
    const missingAddress = withoutSocket.address();
    if (!missingAddress || typeof missingAddress === 'string') throw new Error('Test server did not bind a TCP port.');
    try {
      const response = await fetch(`http://127.0.0.1:${missingAddress.port}/health/ready`);
      assert.equal(response.status, 503);
      assert.equal((await response.json()).checks.parserIsolation, 'not_configured');
    } finally {
      await new Promise((resolve, reject) => withoutSocket.close(error => error ? reject(error) : resolve()));
    }

    await new Promise((resolve, reject) => parser.listen(socketPath, error => error ? reject(error) : resolve()));
    chmodSync(socketPath, 0o600);
    process.env.METADUSK_PARSER_SOCKET = socketPath;
    const withSocket = createVerificationServer();
    await new Promise(resolve => withSocket.listen(0, '127.0.0.1', resolve));
    const address = withSocket.address();
    if (!address || typeof address === 'string') throw new Error('Test server did not bind a TCP port.');
    try {
      const response = await fetch(`http://127.0.0.1:${address.port}/health/parser-ready`);
      assert.equal(response.status, 200);
      assert.equal((await response.json()).checks.parserSocket, 'ok');
      const ready = await fetch(`http://127.0.0.1:${address.port}/health/ready`);
      assert.equal(ready.status, 200);
      assert.equal((await ready.json()).checks.parserIsolation, 'ok');

      // A private socket inside a group/world-writable directory is not a
      // trusted parser boundary, even when the socket itself is mode 0600.
      chmodSync(directory, 0o777);
      const unsafeDirectory = await fetch(`http://127.0.0.1:${address.port}/health/parser-ready`);
      assert.equal(unsafeDirectory.status, 503);
      assert.equal((await unsafeDirectory.json()).checks.parserSocket, 'unavailable');
      chmodSync(directory, 0o700);
    } finally {
      await new Promise((resolve, reject) => withSocket.close(error => error ? reject(error) : resolve()));
    }
  } finally {
    if (parser.listening) await new Promise(resolve => parser.close(resolve));
    rmSync(directory, { recursive: true, force: true });
    if (previous.nodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previous.nodeEnv;
    if (previous.socket === undefined) delete process.env.METADUSK_PARSER_SOCKET;
    else process.env.METADUSK_PARSER_SOCKET = previous.socket;
  }
});

test('liveness and readiness endpoints respond independently', async () => {
  await withServer(async (base) => {
    const live = await fetch(`${base}/health/live`);
    assert.equal(live.status, 200);
    assert.equal((await live.json()).status, 'ok');
    const ready = await fetch(`${base}/health/ready`);
    assert.equal(ready.status, 200);
    assert.equal((await ready.json()).checks.productCatalogue, 'ok');
  });
});


function approvedRuntime(overrides = {}) {
  const coverage = {
    countryCode: 'NG', productId: 'kyc', status: 'live',
    supportedSubjectTypes: ['person'], assuranceLevels: ['standard'],
    approvedAdapterKeys: ['mock-ng-id'], policyVersion: 'ng-kyc-1',
    effectiveFrom: '2026-01-01T00:00:00.000Z', reviewedAt: '2026-11-30T00:00:00.000Z',
    approvals: { legal: true, providerContract: true, security: true, operations: true, privacyAndTransfer: true },
  };
  const adapter = {
    key: 'mock-ng-id', adapterKey: 'mock-ng-id',
    capabilities: { countryCodes: ['NG'], verificationKinds: ['government_id'] },
    countryCodes: ['NG'], productIds: ['kyc'], assuranceLevels: ['standard'], status: 'enabled',
    validateEvidence: async () => {},
    verify: async () => ({
      check: 'government_id', outcome: 'verified', reasonCodes: ['DOCUMENT_VALID'],
      checkedAt: '2026-11-30T00:00:00.000Z', source: { provider: 'mock-ng-id' },
    }),
  };
  return {
    oidcValidator: { validate: async () => { throw new OidcTokenValidationError(); } },
    coverageRegistry: { version: 'test-v1', entries: [coverage] },
    providerAdapters: [adapter],
    ...overrides,
  };
}

test('authenticated verification requests submit async jobs with trusted tenant callback configuration', async () => {
  const identity = {
    issuer: 'https://issuer.example.test', subject: 'service-account',
    expiresAt: Math.floor(Date.now() / 1000) + 300, tenantId: 'tenant-a',
    productIds: ['kyc'], scopes: ['verification:create'],
  };
  let submittedPayload;
  let outboundCallback;
  let uploadCalls = 0;
  const tenantCallbackRegistry = {
    'tenant-a': {
      callbackUrl: 'https://hooks.customer.example/events',
      callbackSecret: 'customer-webhook-secret-with-at-least-32-bytes',
      allowedHosts: ['hooks.customer.example'],
    },
  };
  const adapter = createSmileIdWebApiAdapter({
    adapterKey: 'mock-ng-id',
    countryCodes: ['NG'],
    productIds: ['kyc'],
    assuranceLevels: ['standard'],
    verificationKinds: ['government_id'],
    jobType: 4,
    imageTypeIds: { government_id_front: 0 },
    configuration: { partnerId: 'sandbox-partner', apiKey: 'sandbox-test-key', environment: 'sandbox' },
    status: 'enabled',
    fetcher: async (_input, init) => {
      if (init?.method === 'POST') {
        submittedPayload = JSON.parse(String(init.body));
        return new Response(JSON.stringify({
          upload_url: 'https://smile-uploads-test.s3.us-west-2.amazonaws.com/path/archive.zip?signature=temporary',
          smile_job_id: '0000000123',
          code: '2202',
        }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      uploadCalls += 1;
      return new Response(null, { status: 200 });
    },
  });
  const runtime = approvedRuntime({
    oidcValidator: { validate: async () => identity },
    tenantCallbackRegistry,
    providerAdapters: [adapter],
  });
  const callbackRelay = {
    configuration: { partnerId: 'sandbox-partner', apiKey: 'sandbox-test-key' },
    encryptionKey: Buffer.alloc(32, 5),
    mtsCallbackBaseUrl: 'https://mts.example.com',
    allowedMtsCallbackHosts: ['mts.example.com'],
    fetcher: async (_url, init) => {
      outboundCallback = String(init?.body);
      return new Response(null, { status: 204 });
    },
  };
  const server = createVerificationServer(runtime, callbackRelay);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Test server did not bind a TCP port.');
  try {
    const response = await fetch(`http://127.0.0.1:${address.port}/v1/products/kyc/verifications`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${'a'.repeat(40)}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        kind: 'government_id',
        countryCode: 'NG',
        correlationId: 'opaque-customer-attempt-202',
        subject: { reference: 'customer-ref-202', type: 'individual' },
        consent: {
          captured: true,
          capturedAt: new Date(Date.now() - 1000).toISOString(),
          noticeVersion: 'notice-v1',
        },
        evidence: [{
          type: 'government_id_front',
          mediaType: 'image/png',
          data: createSyntheticMrzPng().toString('base64'),
        }],
      }),
    });
    assert.equal(response.status, 202);
    const body = await response.json();
    assert.equal(body.verification.status, 'accepted');
    assert.deepEqual(body.verification.checks, []);
    assert.equal(uploadCalls, 1, 'the sandbox adapter should submit and upload one in-memory job package');
    assert.match(submittedPayload.callback_url, /^https:\/\/mts\.example\.com\/internal\/callbacks\//);
    assert.equal(submittedPayload.callback_url.includes('customer.example'), false);
    assert.equal(submittedPayload.partner_params.customer_correlation_id, 'opaque-customer-attempt-202');
    const serialized = JSON.stringify(body);
    assert.equal(serialized.includes('customer-webhook-secret'), false);
    assert.equal(serialized.includes('sandbox-partner'), false);
    assert.equal(serialized.includes('customer.example'), false);
    assert.equal(serialized.includes('0000000123'), false);

    const callbackToken = new URL(submittedPayload.callback_url).pathname.split('/').pop();
    const callbackTimestamp = new Date().toISOString();
    const providerCallback = {
      PartnerParams: {
        job_id: 'internal-job-123',
        user_id: 'internal-user-456',
        job_type: 4,
        customer_correlation_id: 'opaque-customer-attempt-202',
      },
      SmileJobID: 'upstream-job-789',
      ResultCode: '0840',
      IsFinalResult: 'true',
      timestamp: callbackTimestamp,
      signature: createSmileIdSignature({ partnerId: 'sandbox-partner', apiKey: 'sandbox-test-key' }, callbackTimestamp).signature,
      Actions: { Verify_ID_Number: 'Verified', Liveness_Check: 'Passed' },
      PersonalInfo: { fullName: 'Sensitive identity data' },
    };
    const callbackResponse = await fetch(`http://127.0.0.1:${address.port}/internal/callbacks/${callbackToken}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(providerCallback),
    });
    assert.equal(callbackResponse.status, 200);
    assert.equal((await callbackResponse.json()).status, 'accepted');
    const normalized = JSON.parse(outboundCallback);
    assert.equal(normalized.type, 'verification.updated');
    assert.equal(normalized.correlationId, 'opaque-customer-attempt-202');
    assert.equal(normalized.verification.status, 'completed');
    assert.equal(normalized.verification.outcome, 'approved');
    assert.equal(JSON.stringify(normalized).includes('smile-id'), false);
    assert.equal(JSON.stringify(normalized).includes('upstream-job-789'), false);
    assert.equal(JSON.stringify(normalized).includes('internal-job-123'), false);
    assert.equal(JSON.stringify(normalized).includes('Sensitive identity data'), false);
  } finally {
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
});

test('verification defaults to fail-closed outside explicit local test/development or approved staging', async () => {
  const previousNodeEnv = process.env.NODE_ENV;
  const previousStagingApproval = process.env.METADUSK_VERIFICATION_STAGING_APPROVED;
  const modes = [undefined, 'staging', 'production'];
  try {
    for (const mode of modes) {
      if (mode === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = mode;
      delete process.env.METADUSK_VERIFICATION_STAGING_APPROVED;
      const server = createVerificationServer(approvedRuntime());
      await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
      const address = server.address();
      assert.ok(address && typeof address !== 'string');
      try {
        const response = await fetch(`http://127.0.0.1:${address.port}/health/verification-ready`);
        assert.equal(response.status, 503, String(mode));
        const body = await response.json();
        assert.equal(body.checks.releasePolicy, 'blocked_no_persistence');
      } finally {
        await new Promise(resolve => server.close(resolve));
      }
    }

    process.env.NODE_ENV = 'staging';
    process.env.METADUSK_VERIFICATION_STAGING_APPROVED = 'true';
    const staging = createVerificationServer(approvedRuntime());
    await new Promise(resolve => staging.listen(0, '127.0.0.1', resolve));
    const stagingAddress = staging.address();
    assert.ok(stagingAddress && typeof stagingAddress !== 'string');
    try {
      const response = await fetch(`http://127.0.0.1:${stagingAddress.port}/health/verification-ready`);
      assert.equal(response.status, 200);
    } finally {
      await new Promise(resolve => staging.close(resolve));
    }

    process.env.NODE_ENV = 'development';
    delete process.env.METADUSK_VERIFICATION_STAGING_APPROVED;
    const development = createVerificationServer(approvedRuntime());
    await new Promise(resolve => development.listen(0, '127.0.0.1', resolve));
    const developmentAddress = development.address();
    assert.ok(developmentAddress && typeof developmentAddress !== 'string');
    try {
      const response = await fetch(`http://127.0.0.1:${developmentAddress.port}/health/verification-ready`);
      assert.equal(response.status, 200);
    } finally {
      await new Promise(resolve => development.close(resolve));
    }
  } finally {
    if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousNodeEnv;
    if (previousStagingApproval === undefined) delete process.env.METADUSK_VERIFICATION_STAGING_APPROVED;
    else process.env.METADUSK_VERIFICATION_STAGING_APPROVED = previousStagingApproval;
  }
});

test('verification readiness requires a currently effective approved route and compatible enabled adapter', async () => {
  const cases = [
    { name: 'fully approved route', runtime: approvedRuntime(), expected: 200 },
    { name: 'future effective date', runtime: approvedRuntime({ coverageRegistry: { version: 'test-v1', entries: [{ ...approvedRuntime().coverageRegistry.entries[0], effectiveFrom: '2099-01-01T00:00:00.000Z' }] } }), expected: 503 },
    { name: 'missing adapter', runtime: approvedRuntime({ providerAdapters: [] }), expected: 503 },
    { name: 'adapter assurance mismatch', runtime: approvedRuntime({ providerAdapters: [{ ...approvedRuntime().providerAdapters[0], assuranceLevels: ['enhanced'] }] }), expected: 503 },
    { name: 'adapter capability mismatch', runtime: approvedRuntime({ providerAdapters: [{ ...approvedRuntime().providerAdapters[0], capabilities: { countryCodes: ['GH'], verificationKinds: ['government_id'] } }] }), expected: 503 },
    { name: 'adapter capability kind mismatch', runtime: approvedRuntime({ providerAdapters: [{ ...approvedRuntime().providerAdapters[0], capabilities: { countryCodes: ['NG'], verificationKinds: ['business_registry'] } }] }), expected: 503 },
    { name: 'missing legal approval', runtime: approvedRuntime({ coverageRegistry: { version: 'test-v1', entries: [{ ...approvedRuntime().coverageRegistry.entries[0], approvals: { ...approvedRuntime().coverageRegistry.entries[0].approvals, legal: false } }] } }), expectedError: true },
  ];
  for (const item of cases) {
    if (item.expectedError) {
      assert.throws(() => createVerificationServer(item.runtime), /Live coverage requires every approval gate/);
      continue;
    }
    const server = createVerificationServer(item.runtime);
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Test server did not bind a TCP port.');
    try {
      const response = await fetch(`http://127.0.0.1:${address.port}/health/verification-ready`);
      assert.equal(response.status, item.expected, item.name);
      const body = await response.json();
      assert.equal(body.checks.approvedLiveRoutes, item.expected === 200 ? 1 : 0, item.name);
    } finally {
      await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    }
  }
});

test('production verification readiness remains blocked by the no-persistence release gate', async () => {
  const previous = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  const server = createVerificationServer(approvedRuntime());
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Test server did not bind a TCP port.');
  try {
    const response = await fetch(`http://127.0.0.1:${address.port}/health/verification-ready`);
    assert.equal(response.status, 503);
    const body = await response.json();
    assert.equal(body.status, 'not_ready');
    assert.equal(body.checks.releasePolicy, 'blocked_no_persistence');
  } finally {
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    if (previous === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previous;
  }
});

test('product catalogue exposes independently selectable products', async () => {
  await withServer(async (base) => {
    const response = await fetch(`${base}/v1/products`);
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.ok(body.products.some((product) => product.id === 'kyc'));
    assert.ok(body.products.some((product) => product.id === 'kyb'));
    assert.equal(response.headers.get('cache-control'), 'no-store');
  });
});

test('product version endpoint returns only the selected product releases', async () => {
  await withServer(async (base) => {
    const response = await fetch(`${base}/v1/products/kyc/versions`);
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.product, 'kyc');
    assert.deepEqual(body.versions.map((release) => release.version), ['1.0.0']);
  });
});

test('unknown products and routes return structured 404 responses', async () => {
  await withServer(async (base) => {
    const product = await fetch(`${base}/v1/products/not-a-product/versions`);
    assert.equal(product.status, 404);
    assert.equal((await product.json()).error.code, 'product_not_found');
    assert.equal((await fetch(`${base}/v1/unknown`)).status, 404);
  });
});

test('rejects oversized declared bodies without draining the upload', async () => {
  const identity = {
    issuer: 'https://issuer.example.test', subject: 'service-account',
    expiresAt: Math.floor(Date.now() / 1000) + 300, tenantId: 'tenant-a',
    productIds: ['kyc'], scopes: ['verification:create'],
  };
  const server = createVerificationServer(approvedRuntime({
    oidcValidator: { validate: async () => identity },
  }));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Test server did not bind a TCP port.');
  try {
    let received = '';
    const response = await new Promise((resolve, reject) => {
      const socket = connect(address.port, '127.0.0.1');
      socket.setTimeout(5_000, () => socket.destroy(new Error('Oversized-body rejection timed out.')));
      socket.on('data', chunk => { received += chunk.toString('latin1'); });
      socket.once('end', () => resolve(received));
      socket.once('close', () => resolve(received));
      socket.once('error', error => received ? resolve(received) : reject(error));
      socket.once('connect', () => socket.write([
        'POST /v1/products/kyc/verifications HTTP/1.1',
        'Host: localhost',
        `Authorization: Bearer ${'a'.repeat(40)}`,
        'Content-Type: application/json',
        'Content-Length: 27262977',
        'Connection: keep-alive',
        '',
        '',
      ].join('\r\n')));
    });
    assert.match(response, /^HTTP\/1\.1 413/m);
    assert.match(response, /connection: close/i);
  } finally {
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
});

test('rejects malformed UTF-8 request bodies instead of parsing replacement characters', async () => {
  const identity = {
    issuer: 'https://issuer.example.test', subject: 'service-account',
    expiresAt: Math.floor(Date.now() / 1000) + 300, tenantId: 'tenant-a',
    productIds: ['kyc'], scopes: ['verification:create'],
  };
  const server = createVerificationServer(approvedRuntime({
    oidcValidator: { validate: async () => identity },
  }));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Test server did not bind a TCP port.');
  try {
    const response = await fetch(`http://127.0.0.1:${address.port}/v1/products/kyc/verifications`, {
      method: 'POST',
      headers: { authorization: `Bearer ${'a'.repeat(40)}`, 'content-type': 'application/json' },
      body: Buffer.from([0x7b, 0x22, 0x78, 0x22, 0x3a, 0xff, 0x7d]),
    });
    assert.equal(response.status, 400);
    assert.equal((await response.json()).error.code, 'invalid_request');
  } finally {
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
});

test('unsupported methods are rejected', async () => {
  await withServer(async (base) => {
    const response = await fetch(`${base}/v1/products`, { method: 'PATCH' });
    assert.equal(response.status, 405);
    assert.equal(response.headers.get('allow'), 'GET, HEAD');
  });
});

test('administration mutations remain disabled and verification requires an explicit stateless runtime', async () => {
  await withServer(async (base) => {
    const requests = [
      ['/v1/platform/tenants', 'POST'],
      ['/v1/tenants/tenant_123/api-keys', 'POST'],
      ['/v1/tenants/tenant_123/api-keys/key_123', 'DELETE'],
    ];
    const verification = await fetch(`${base}/v1/products/kyc/verifications`, { method: 'POST' });
    assert.equal(verification.status, 503);
    assert.equal(verification.headers.get('connection'), 'close', 'rejected uploads must not be drained on a reusable keep-alive connection');
    for (const [path, method] of requests) {
      const response = await fetch(`${base}${path}`, { method, headers: { 'content-type': 'application/json' }, body: method === 'DELETE' ? undefined : '{}' });
      assert.equal(response.status, 405, `${method} ${path} must remain disabled`);
      assert.equal(response.headers.get('allow'), 'GET, HEAD');
    }
  });
});

test('server factory does not expose persistence-backed administration routes', async () => {
  const unexpectedRuntime = {
    persistence: { withTransaction: async () => { throw new Error('persistence must never be called'); } },
    coverageRegistry: { version: 'test', entries: [] },
    providerAdapters: [],
    oidcValidator: { validate: async () => { throw new Error('authentication runtime must not be called'); } },
    platformAdminGrants: []
  };
  const server = createVerificationServer(unexpectedRuntime);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Test server did not bind a TCP port.');
  try {
    const base = `http://127.0.0.1:${address.port}`;
    const response = await fetch(`${base}/v1/platform/tenants`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}'
    });
    assert.equal(response.status, 405);
    assert.equal(response.headers.get('allow'), 'GET, HEAD');
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});

test('HEAD requests return GET-equivalent headers without a response body', async () => {
  await withServer(async (base) => {
    const get = await fetch(`${base}/v1/products`);
    const head = await fetch(`${base}/v1/products`, { method: 'HEAD' });
    assert.equal(head.status, get.status);
    assert.equal(head.headers.get('content-type'), get.headers.get('content-type'));
    assert.equal(head.headers.get('content-length'), get.headers.get('content-length'));
    assert.equal(await head.text(), '');
  });
});

test('HEAD requests are bodyless across all public routes and error responses', async () => {
  await withServer(async (base) => {
    for (const route of ['/health/live', '/health/ready', '/health/verification-ready', '/v1/products', '/v1/products/kyc/versions', '/v1/products/not-a-product/versions', '/not-found']) {
      const get = await fetch(`${base}${route}`);
      const head = await fetch(`${base}${route}`, { method: 'HEAD' });
      assert.equal(head.status, get.status, `status mismatch for ${route}`);
      assert.equal(head.headers.get('content-type'), get.headers.get('content-type'), `content-type mismatch for ${route}`);
      assert.equal(head.headers.get('content-length'), get.headers.get('content-length'), `content-length mismatch for ${route}`);
      assert.equal(await head.text(), '', `HEAD response included a body for ${route}`);
    }
  });
});


test('production can start without a runtime and ignores legacy partial Cloudflare configuration', () => {
  const previous = {
    nodeEnv: process.env.NODE_ENV,
    endpoint: process.env.METADUSK_CF_ABUSE_CONTROL_URL,
    secret: process.env.METADUSK_CF_ABUSE_CONTROL_HMAC_SECRET,
  };
  process.env.NODE_ENV = 'production';
  delete process.env.METADUSK_CF_ABUSE_CONTROL_URL;
  delete process.env.METADUSK_CF_ABUSE_CONTROL_HMAC_SECRET;
  try {
    assert.doesNotThrow(() => createVerificationServer());
    process.env.METADUSK_CF_ABUSE_CONTROL_URL = 'https://abuse.example.test';
    assert.doesNotThrow(() => createVerificationServer({
      oidcValidator: { validate: async () => { throw new Error('not used'); } },
      coverageRegistry: { version: 'test', entries: [] },
      providerAdapters: [],
    }));
  } finally {
    if (previous.nodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previous.nodeEnv;
    if (previous.endpoint === undefined) delete process.env.METADUSK_CF_ABUSE_CONTROL_URL;
    else process.env.METADUSK_CF_ABUSE_CONTROL_URL = previous.endpoint;
    if (previous.secret === undefined) delete process.env.METADUSK_CF_ABUSE_CONTROL_HMAC_SECRET;
    else process.env.METADUSK_CF_ABUSE_CONTROL_HMAC_SECRET = previous.secret;
  }
});


test('production verification remains disabled under strict no-persistence policy', async () => {
  const previous = {
    nodeEnv: process.env.NODE_ENV,
    endpoint: process.env.METADUSK_CF_ABUSE_CONTROL_URL,
    secret: process.env.METADUSK_CF_ABUSE_CONTROL_HMAC_SECRET,
    mode: process.env.METADUSK_ABUSE_CONTROL_MODE,
  };
  process.env.NODE_ENV = 'production';
  delete process.env.METADUSK_CF_ABUSE_CONTROL_URL;
  delete process.env.METADUSK_CF_ABUSE_CONTROL_HMAC_SECRET;
  process.env.METADUSK_ABUSE_CONTROL_MODE = 'process-local-single-instance';
  const runtime = {
    abuseControlMode: 'process-local-single-instance',
    oidcValidator: { validate: async () => ({
      issuer: 'https://issuer.example.test', subject: 'service-account',
      expiresAt: Math.floor(Date.now() / 1000) + 300, tenantId: 'tenant-a',
      productIds: ['kyc'], scopes: ['verification:create'],
    }) },
    coverageRegistry: { version: 'test', entries: [] },
    providerAdapters: [],
  };
  let server;
  try {
    server = createVerificationServer(runtime);
    // Mutating the process environment after startup must not weaken the release policy.
    process.env.NODE_ENV = 'test';
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Test server did not bind a TCP port.');
    const response = await fetch(`http://127.0.0.1:${address.port}/v1/products/kyc/verifications`, {
      method: 'POST',
      headers: { authorization: `Bearer ${'a'.repeat(40)}`, 'content-type': 'text/plain' },
      body: 'ignored',
    });
    assert.equal(response.status, 503, 'production must remain disabled under strict no-persistence policy');
    assert.equal((await response.json()).error.code, 'verification_disabled_by_no_persistence_policy');
  } finally {
    if (server?.listening) await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    if (previous.nodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previous.nodeEnv;
    if (previous.endpoint === undefined) delete process.env.METADUSK_CF_ABUSE_CONTROL_URL;
    else process.env.METADUSK_CF_ABUSE_CONTROL_URL = previous.endpoint;
    if (previous.secret === undefined) delete process.env.METADUSK_CF_ABUSE_CONTROL_HMAC_SECRET;
    else process.env.METADUSK_CF_ABUSE_CONTROL_HMAC_SECRET = previous.secret;
    if (previous.mode === undefined) delete process.env.METADUSK_ABUSE_CONTROL_MODE;
    else process.env.METADUSK_ABUSE_CONTROL_MODE = previous.mode;
  }
});


test('rejects invalid content types and malformed JSON before provider execution', async () => {
  const identity = {
    issuer: 'https://issuer.example.test', subject: 'service-account',
    expiresAt: Math.floor(Date.now() / 1000) + 300, tenantId: 'tenant-a',
    productIds: ['kyc'], scopes: ['verification:create'],
  };
  const server = createVerificationServer(approvedRuntime({
    oidcValidator: { validate: async () => identity },
  }));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Test server did not bind a TCP port.');
  try {
    const cases = [
      { name: 'unsupported content type', contentType: 'text/plain', body: '{}' },
      { name: 'malformed JSON', contentType: 'application/json', body: '{"broken":' },
    ];
    for (const item of cases) {
      const response = await fetch(`http://127.0.0.1:${address.port}/v1/products/kyc/verifications`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${'a'.repeat(40)}`,
          'content-type': item.contentType,
        },
        body: item.body,
      });
      assert.equal(response.status, 400, item.name);
      assert.equal((await response.json()).error.code, 'invalid_request', item.name);
      assert.equal(response.headers.get('connection'), 'close', item.name);
    }
  } finally {
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
});

test('rejects oversized chunked bodies while streaming without accepting the remainder', async () => {
  const identity = {
    issuer: 'https://issuer.example.test', subject: 'service-account',
    expiresAt: Math.floor(Date.now() / 1000) + 300, tenantId: 'tenant-a',
    productIds: ['kyc'], scopes: ['verification:create'],
  };
  const server = createVerificationServer(approvedRuntime({
    oidcValidator: { validate: async () => identity },
  }));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Test server did not bind a TCP port.');
  try {
    let received = '';
    const response = await new Promise((resolve, reject) => {
      const socket = connect(address.port, '127.0.0.1');
      socket.setTimeout(15_000, () => socket.destroy(new Error('Chunked oversized-body rejection timed out.')));
      socket.on('data', chunk => { received += chunk.toString('latin1'); });
      socket.once('end', () => resolve(received));
      socket.once('close', () => resolve(received));
      socket.once('error', error => received ? resolve(received) : reject(error));
      socket.once('connect', () => {
        const body = Buffer.alloc(26 * 1024 * 1024 + 1, 0x20);
        socket.write([
          'POST /v1/products/kyc/verifications HTTP/1.1',
          'Host: localhost',
          `Authorization: Bearer ${'a'.repeat(40)}`,
          'Content-Type: application/json',
          'Transfer-Encoding: chunked',
          'Connection: keep-alive',
          '',
          (body.length).toString(16),
          '',
        ].join('\r\n'));
        socket.write(body);
        socket.write('\r\n0\r\n\r\n');
      });
    });
    assert.match(response, /^HTTP\/1\.1 413/m);
    assert.match(response, /connection: close/i);
  } finally {
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
});


test('HTTP client disconnect aborts an in-flight parser socket request', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'metadusk-http-parser-abort-'));
  const parserSocketPath = join(directory, 'parser.sock');
  let parserAcceptedResolve;
  let parserClosedResolve;
  const parserAccepted = new Promise(resolve => { parserAcceptedResolve = resolve; });
  const parserClosed = new Promise(resolve => { parserClosedResolve = resolve; });
  let parserClient;
  const parserServer = createNetServer(socket => {
    parserClient = socket;
    socket.once('data', () => parserAcceptedResolve());
    socket.once('close', () => parserClosedResolve());
  });
  await new Promise((resolve, reject) => {
    parserServer.once('error', reject);
    parserServer.listen(parserSocketPath, () => {
      chmodSync(parserSocketPath, 0o600);
      resolve();
    });
  });

  const previous = {
    nodeEnv: process.env.NODE_ENV,
    parserSocket: process.env.METADUSK_PARSER_SOCKET,
    inline: process.env.METADUSK_PARSER_ALLOW_INLINE_CHILD,
  };
  process.env.NODE_ENV = 'test';
  process.env.METADUSK_PARSER_SOCKET = parserSocketPath;
  delete process.env.METADUSK_PARSER_ALLOW_INLINE_CHILD;

  const identity = {
    issuer: 'https://issuer.example.test', subject: 'service-account',
    expiresAt: Math.floor(Date.now() / 1000) + 300, tenantId: 'tenant-a',
    productIds: ['kyc'], scopes: ['verification:create'],
  };
  const server = createVerificationServer(approvedRuntime({
    oidcValidator: { validate: async () => identity },
  }));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Test server did not bind a TCP port.');

  const pdf = createSyntheticPdf().toString('base64');
  const body = JSON.stringify({
    kind: 'government_id',
    countryCode: 'NG',
    subject: { reference: 'synthetic-customer-reference', type: 'individual' },
    consent: {
      captured: true,
      capturedAt: new Date(Date.now() - 1000).toISOString(),
      noticeVersion: 'notice-v1',
    },
    evidence: [{ type: 'government_id_front', mediaType: 'application/pdf', data: pdf }],
  });

  let client;
  try {
    client = connect(address.port, '127.0.0.1');
    client.setTimeout(5_000, () => client.destroy(new Error('HTTP disconnect test timed out.')));
    await new Promise((resolve, reject) => {
      client.once('connect', resolve);
      client.once('error', reject);
    });
    client.write([
      'POST /v1/products/kyc/verifications HTTP/1.1',
      'Host: localhost',
      `Authorization: Bearer ${'a'.repeat(40)}`,
      'Content-Type: application/json',
      `Content-Length: ${Buffer.byteLength(body)}`,
      'Connection: keep-alive',
      '',
      '',
    ].join('\r\n'));
    client.write(body);

    await withTimeout(parserAccepted, 5_000, 'Parser did not receive the synthetic request.');
    client.destroy();

    await withTimeout(parserClosed, 5_000, 'HTTP client disconnect did not close the in-flight parser socket.');
  } finally {
    client?.destroy();
    parserClient?.destroy();
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    await new Promise((resolve, reject) => parserServer.close(error => error ? reject(error) : resolve()));
    if (previous.nodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previous.nodeEnv;
    if (previous.parserSocket === undefined) delete process.env.METADUSK_PARSER_SOCKET;
    else process.env.METADUSK_PARSER_SOCKET = previous.parserSocket;
    if (previous.inline === undefined) delete process.env.METADUSK_PARSER_ALLOW_INLINE_CHILD;
    else process.env.METADUSK_PARSER_ALLOW_INLINE_CHILD = previous.inline;
    rmSync(directory, { recursive: true, force: true });
  }
});


test('Persona Workflow remains invisible in Metadusk customer API submission and polling responses', async () => {
  const identity = {
    issuer: 'https://issuer.example.test', subject: 'service-account',
    expiresAt: Math.floor(Date.now() / 1000) + 300, tenantId: 'tenant-persona',
    productIds: ['kyc'], scopes: ['verification:create'],
  };
  const key = Buffer.alloc(32, 23);
  let submittedReferenceId;
  const adapter = createPersonaWorkflowAdapter({
    adapterKey: 'persona-workflow-ng',
    status: 'enabled',
    productIds: ['kyc'],
    assuranceLevels: ['standard'],
    countryMapping: {
      countryCode: 'NG',
      workflowId: 'wfl_SyntheticWorkflow123',
      workflowVersionId: 'wfv_SyntheticVersion123',
      inquiryTemplateId: 'itmpl_SyntheticTemplate123',
      accountReferenceField: 'mts_account_reference',
      fields: { givenName: 'name_first', familyName: 'name_last', dateOfBirth: 'birthdate' },
      required: ['givenName', 'familyName', 'dateOfBirth'],
      evidenceFields: { government_id_front: 'id_front_photo' },
      requiredEvidence: ['government_id_front'],
    },
    submitWorkflow: async input => {
      submittedReferenceId = input.fields.mts_account_reference;
      return 'wfr_InternalSyntheticRun123';
    },
    pollWorkflow: async (_runId, referenceId) => {
      assert.equal(referenceId, submittedReferenceId);
      return { status: 'processing' };
    },
  });
  const runtime = approvedRuntime({
    oidcValidator: { validate: async () => identity },
    coverageRegistry: {
      version: 'persona-test-v1',
      entries: [{
        countryCode: 'NG', productId: 'kyc', status: 'live',
        supportedSubjectTypes: ['person'], assuranceLevels: ['standard'],
        approvedAdapterKeys: ['persona-workflow-ng'], policyVersion: 'ng-kyc-persona-v1',
        effectiveFrom: '2026-01-01T00:00:00.000Z', reviewedAt: new Date().toISOString(),
        approvals: { legal: true, providerContract: true, security: true, operations: true, privacyAndTransfer: true },
      }],
    },
    providerAdapters: [adapter],
  });
  const requestPayload = JSON.stringify({
    kind: 'government_id',
    countryCode: 'NG',
    subject: { reference: 'synthetic-subject-001', type: 'individual' },
    consent: { captured: true, capturedAt: new Date(Date.now() - 1_000).toISOString(), noticeVersion: 'notice-v1' },
    identityProfile: { givenName: 'Ada', familyName: 'Okafor', dateOfBirth: '1990-04-12' },
    evidence: [{
      type: 'government_id_front',
      mediaType: 'image/png',
      data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC',
    }],
  });
  const server = createVerificationServer(runtime, undefined, key);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Test server did not bind a TCP port.');
  const base = `http://127.0.0.1:${address.port}`;
  const headers = {
    authorization: `Bearer ${'a'.repeat(40)}`,
    'content-type': 'application/json',
  };
  try {
    const submitted = await fetch(`${base}/v1/products/kyc/verifications`, {
      method: 'POST',
      headers,
      body: requestPayload,
    });
    assert.equal(submitted.status, 202);
    const submittedBody = await submitted.json();
    assert.equal(submittedBody.verification.status, 'accepted');
    assert.equal(typeof submittedBody.verification.id, 'string');
    assert.match(submittedReferenceId, /^[A-Za-z0-9_-]{43}$/);

    identity.tenantId = 'tenant-other';
    const crossTenant = await fetch(`${base}/v1/verifications/${encodeURIComponent(submittedBody.verification.id)}`, { headers });
    assert.equal(crossTenant.status, 404);
    identity.tenantId = 'tenant-persona';

    const polled = await fetch(`${base}/v1/verifications/${encodeURIComponent(submittedBody.verification.id)}`, { headers });
    assert.equal(polled.status, 200);
    const polledBody = await polled.json();
    assert.deepEqual(Object.keys(polledBody.verification).sort(), ['id', 'status']);
    assert.equal(polledBody.verification.status, 'processing');

    // Submission plus 59 polls consume the same per-tenant request budget.
    for (let attempt = 0; attempt < 58; attempt += 1) {
      const repeated = await fetch(`${base}/v1/verifications/${encodeURIComponent(submittedBody.verification.id)}`, { headers });
      assert.equal(repeated.status, 200);
    }
    const rateLimited = await fetch(`${base}/v1/verifications/${encodeURIComponent(submittedBody.verification.id)}`, { headers });
    assert.equal(rateLimited.status, 429);
    assert.equal((await rateLimited.json()).error.code, 'rate_limit_exceeded');

    const publicPayload = JSON.stringify({ submittedBody, polledBody });
    for (const internalValue of [
      'Persona', 'persona', 'wfl_SyntheticWorkflow123', 'wfv_SyntheticVersion123',
      'itmpl_SyntheticTemplate123', 'wfr_InternalSyntheticRun123', submittedReferenceId,
      'mts_account_reference', 'mts_callback_state',
    ]) {
      assert.equal(publicPayload.includes(internalValue), false, `customer API leaked internal provider value: ${internalValue}`);
    }

    const unconfiguredServer = createVerificationServer(runtime);
    await new Promise(resolve => unconfiguredServer.listen(0, '127.0.0.1', resolve));
    const unconfiguredAddress = unconfiguredServer.address();
    if (!unconfiguredAddress || typeof unconfiguredAddress === 'string') throw new Error('Unconfigured test server did not bind a TCP port.');
    try {
      const unavailable = await fetch(`http://127.0.0.1:${unconfiguredAddress.port}/v1/products/kyc/verifications`, {
        method: 'POST', headers, body: requestPayload,
      });
      assert.equal(unavailable.status, 503);
      const unavailableBody = await unavailable.json();
      assert.equal(unavailableBody.error.code, 'async_verification_unavailable');
      assert.doesNotMatch(JSON.stringify(unavailableBody), /persona|callback|workflow/i);
    } finally {
      await new Promise((resolve, reject) => unconfiguredServer.close(error => error ? reject(error) : resolve()));
    }
  } finally {
    key.fill(0);
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
});
