import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { isAbsolute, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runAccountSecurityRateLimiterConformance, runAccountSecurityRateLimiterRestartConformance } from '../src/account-security-rate-limiter-conformance.mjs';

function startWorker(env) {
  const workerPath = fileURLToPath(new URL('./account-security-rate-limiter-worker.mjs', import.meta.url));
  const child = spawn(process.execPath, [workerPath], { env, stdio: ['pipe', 'pipe', 'ignore'] });
  const lines = createInterface({ input: child.stdout, crlfDelay: Infinity });
  let nextId = 0;
  const pending = new Map();
  let readyResolve, readyReject;
  const ready = new Promise((resolveReady, rejectReady) => { readyResolve = resolveReady; readyReject = rejectReady; });
  lines.on('line', line => {
    let message;
    try { message = JSON.parse(line); } catch { child.kill(); return; }
    if (message?.type === 'ready') {
      if (message.ok === true) readyResolve();
      else readyReject(new Error('Provider worker unavailable.'));
      return;
    }
    const entry = pending.get(message?.id);
    if (!entry) return;
    pending.delete(message.id);
    clearTimeout(entry.timer);
    if (message.error === true) entry.reject(new Error('Provider operation failed.'));
    else entry.resolve(message.result);
  });
  child.once('error', () => readyReject(new Error('Provider worker failed to start.')));
  child.once('exit', () => {
    readyReject(new Error('Provider worker exited.'));
    for (const entry of pending.values()) {
      clearTimeout(entry.timer);
      entry.reject(new Error('Provider worker exited.'));
    }
    pending.clear();
  });
  const request = (type, payload) => new Promise((resolveRequest, rejectRequest) => {
    const id = ++nextId;
    const timer = setTimeout(() => {
      pending.delete(id);
      rejectRequest(new Error('Provider worker timed out.'));
      child.kill();
    }, 10_000);
    pending.set(id, { resolve: resolveRequest, reject: rejectRequest, timer });
    child.stdin.write(JSON.stringify({ id, type, ...(payload === undefined ? {} : { payload }) }) + '\n');
  });
  const client = async payload => request('limit', payload);
  client.healthCheck = async () => (await request('health')) === true;
  client.close = async () => {
    if (child.exitCode !== null || child.signalCode !== null) return;
    child.stdin.end();
    await new Promise(resolveExit => {
      const timer = setTimeout(() => { child.kill(); resolveExit(); }, 2_000);
      child.once('exit', () => { clearTimeout(timer); resolveExit(); });
    });
  };
  return { client, ready };
}

async function main() {
  if (!['staging', 'test'].includes(process.env.NODE_ENV)) {
    throw new Error('Rate-limiter conformance is restricted to explicit staging or test mode.');
  }
  if (process.env.IDENTITY_ALLOW_CONFORMANCE_RATE_LIMIT_WRITES !== 'true') {
    throw new Error('Explicit authorization for isolated synthetic rate-limit writes is required.');
  }
  const modulePath = process.env.IDENTITY_CONFORMANCE_RATE_LIMITER_MODULE;
  const tenantId = process.env.IDENTITY_CONFORMANCE_TENANT_ID;
  const expectedSubject = process.env.IDENTITY_CONFORMANCE_RATE_LIMIT_SUBJECT;
  if (!modulePath || !isAbsolute(modulePath) || !tenantId ||
      !/^mdi-conformance-[a-z0-9][a-z0-9-]{0,80}$/.test(tenantId) ||
      typeof expectedSubject !== 'string' || !/^(?:synthetic|conformance)-[A-Za-z0-9._:-]{1,100}$/.test(expectedSubject)) {
    throw new Error('Conformance requires an absolute trusted provider module path, reserved synthetic tenant and synthetic subject.');
  }

  const workers = [];
  try {
    const first = startWorker(process.env);
    const second = startWorker(process.env);
    workers.push(first, second);
    await Promise.all([first.ready, second.ready]);
    const report = await runAccountSecurityRateLimiterConformance({
      limiter: first.client,
      independentLimiter: second.client,
      tenantId,
      expectedSubject,
      allowTestWrites: true,
      requireHealthCheck: true,
    });
    const restartReport = await runAccountSecurityRateLimiterRestartConformance({
      limiter: second.client,
      tenantId,
      expectedSubject,
      allowTestWrites: true,
      restartLimiterFactory: async () => {
        await second.client.close();
        const replacement = startWorker(process.env);
        workers.push(replacement);
        await replacement.ready;
        return replacement.client;
      },
    });
    const combined = Object.freeze({
      runId: report.runId,
      passed: report.passed && restartReport.passed,
      checks: Object.freeze([...report.checks, ...restartReport.checks]),
    });
    process.stdout.write(JSON.stringify(combined, null, 2) + '\n');
    if (!combined.passed) process.exitCode = 1;
  } finally {
    await Promise.all(workers.map(worker => worker.client.close().catch(() => { process.exitCode = 1; })));
  }
}

main().catch(() => {
  process.stderr.write('Account-security rate-limiter conformance failed. Verify isolated staging configuration and inspect the redacted report.\n');
  process.exitCode = 1;
});
