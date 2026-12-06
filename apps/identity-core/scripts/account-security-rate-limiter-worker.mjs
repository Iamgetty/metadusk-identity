import { pathToFileURL } from 'node:url';
import { isAbsolute, resolve } from 'node:path';
import { createInterface } from 'node:readline';

let limiter;
let sequence = 0;
function respond(value) { process.stdout.write(JSON.stringify(value) + '\n'); }

async function start() {
  const modulePath = process.env.IDENTITY_CONFORMANCE_RATE_LIMITER_MODULE;
  const tenantId = process.env.IDENTITY_CONFORMANCE_TENANT_ID;
  if (!modulePath || !isAbsolute(modulePath) ||
      !/^mdi-conformance-[a-z0-9][a-z0-9-]{0,80}$/.test(tenantId ?? '')) {
    throw new Error('Invalid isolated provider configuration.');
  }
  const loaded = await import(pathToFileURL(resolve(modulePath)).href);
  const factory = loaded.createAccountSecurityRateLimiter ?? loaded.default;
  if (typeof factory !== 'function') throw new Error('Invalid provider factory.');
  limiter = await factory({ tenantId, env: process.env });
  if (typeof limiter !== 'function' || typeof limiter.healthCheck !== 'function' ||
      await limiter.healthCheck() !== true) throw new Error('Provider unavailable.');
  respond({ type: 'ready', ok: true });
  const input = createInterface({ input: process.stdin, crlfDelay: Infinity });
  for await (const line of input) {
    let request;
    try { request = JSON.parse(line); } catch { continue; }
    if (!request || !Number.isSafeInteger(request.id) || request.id < 1) continue;
    try {
      if (request.type === 'health') {
        respond({ id: request.id, result: await limiter.healthCheck() === true });
      } else if (request.type === 'limit' && request.payload && typeof request.payload === 'object') {
        const result = await limiter(request.payload);
        respond({ id: request.id, result });
      } else {
        respond({ id: request.id, error: true });
      }
    } catch {
      respond({ id: request.id, error: true });
    }
  }
}

start().catch(() => {
  respond({ type: 'ready', ok: false });
  process.exitCode = 1;
});
process.once('exit', () => {
  try { limiter?.close?.(); } catch {}
});
