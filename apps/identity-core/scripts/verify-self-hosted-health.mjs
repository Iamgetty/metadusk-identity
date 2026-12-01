import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

export async function verifySelfHostedHealth({ origin = 'http://127.0.0.1:8788', fetchImpl = fetch } = {}) {
  let base;
  try { base = new URL(origin); } catch { throw new TypeError('Health-check origin must be a valid URL.'); }
  const hostname = base.hostname.startsWith('[') && base.hostname.endsWith(']') ? base.hostname.slice(1, -1) : base.hostname;
  if (base.protocol !== 'http:' || base.username || base.password || base.search || base.hash || !['127.0.0.1', '::1', 'localhost'].includes(hostname)) {
    throw new TypeError('Local health verification must target an HTTP loopback listener.');
  }
  const results = [];
  for (const [path, expected] of [['/health/live', 'ok'], ['/health/ready', 'ready']]) {
    const response = await fetchImpl(new URL(path, base), { signal: AbortSignal.timeout(5_000) });
    let body;
    try { body = await response.json(); } catch { throw new Error('Health endpoint returned an invalid response.'); }
    if (!response.ok || body?.status !== expected || body?.service !== 'metadusk-identity-core') {
      throw new Error('Self-hosted health verification failed.');
    }
    results.push(Object.freeze({ path, status: response.status, healthy: true }));
  }
  return Object.freeze(results);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const port = Number(process.env.PORT ?? 8788);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    process.stderr.write('Health verification failed: invalid PORT.\n');
    process.exitCode = 1;
  } else {
    const host = process.env.HOST ?? '127.0.0.1';
    const originHost = host === '::' || host === '::1' ? '[::1]' : host === '0.0.0.0' ? '127.0.0.1' : host;
    verifySelfHostedHealth({ origin: 'http://' + originHost + ':' + port }).then(results => {
      process.stdout.write(JSON.stringify({ service: 'metadusk-identity-core', results }) + '\n');
    }).catch(() => {
      process.stderr.write('Self-hosted health verification failed. Check service status and readiness.\n');
      process.exitCode = 1;
    });
  }
}
