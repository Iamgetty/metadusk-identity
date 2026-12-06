import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';

const base = process.env.METADUSK_QUALIFICATION_BASE_URL ?? 'http://127.0.0.1:18080';
const totalRequests = 256;
const concurrency = 16;
const maximumResponseBytes = 1024 * 1024;
const maximumRequestMs = 10_000;
const measurements = [];

async function request(path, expectedStatus, method = 'GET') {
  const started = performance.now();
  const response = await fetch(new URL(path, base), {
    method,
    redirect: 'error',
    signal: AbortSignal.timeout(maximumRequestMs),
    headers: { accept: 'application/json' },
  });
  const body = new Uint8Array(await response.arrayBuffer());
  const elapsedMs = performance.now() - started;
  assert.equal(response.status, expectedStatus, `${method} ${path} returned ${response.status}`);
  assert.ok(body.byteLength <= maximumResponseBytes, `${method} ${path} response exceeded bound`);
  if (method === 'GET' && path === '/v1/products') {
    const parsed = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(body));
    assert.ok(Array.isArray(parsed.products));
  }
  if (method === 'GET' && (path === '/health/ready' || path === '/health/parser-ready')) {
    const parsed = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(body));
    assert.equal(parsed.status, 'not_ready');
    assert.ok(['not_configured', 'unavailable'].includes(parsed.checks.parserIsolation ?? parsed.checks.parserSocket));
  }
  measurements.push(elapsedMs);
}

const endpoints = [
  ['/health/live', 200, 'GET'],
  // The standalone production image is intentionally not given the host
  // systemd parser socket; readiness must fail closed until that socket is mounted.
  ['/health/ready', 503, 'GET'],
  ['/health/parser-ready', 503, 'GET'],
  ['/v1/products', 200, 'GET'],
  ['/v1/products/kyc/verifications', 503, 'POST'],
];

for (let offset = 0; offset < totalRequests; offset += concurrency) {
  const batch = Array.from({ length: Math.min(concurrency, totalRequests - offset) }, (_, index) => {
    const [path, status, method] = endpoints[(offset + index) % endpoints.length];
    return request(path, status, method);
  });
  await Promise.all(batch);
}

measurements.sort((a, b) => a - b);
const p95 = measurements[Math.ceil(measurements.length * 0.95) - 1];
const maximum = measurements.at(-1);
assert.ok(maximum < maximumRequestMs, 'A request exceeded the qualification deadline');
process.stdout.write(JSON.stringify({
  requests: measurements.length,
  concurrency,
  p95_ms: Math.round(p95),
  max_ms: Math.round(maximum),
  verification_post_status: 503,
  evidence: 'synthetic HTTP health/catalogue requests only; no provider, identity data or persistent state',
}) + '\n');
