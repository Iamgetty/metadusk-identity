/**
 * Composes external dependency probes into the HTTP readiness contract.
 * Every configured check must return exactly true; failures fail closed.
 */

async function boundedCheck(operation, timeoutMs) {
  let timer;
  try {
    return await Promise.race([
      Promise.resolve().then(operation),
      new Promise(resolve => {
        timer = setTimeout(() => resolve(false), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export function createRuntimeReadinessCheck({ checks = [], databasePool = null, timeoutMs = 5_000 } = {}) {
  if (!Array.isArray(checks) || checks.some(check => typeof check !== 'function')) {
    throw new TypeError('Readiness checks must be an array of functions.');
  }
  if (databasePool !== null && typeof databasePool.query !== 'function') {
    throw new TypeError('Readiness database pool must expose query().');
  }
  if (!Number.isInteger(timeoutMs) || timeoutMs < 100 || timeoutMs > 30_000) {
    throw new TypeError('Readiness timeout must be an integer between 100 and 30000 milliseconds.');
  }
  return async function readinessCheck() {
    try {
      for (const check of checks) {
        if (await boundedCheck(check, timeoutMs) !== true) return false;
      }
      if (databasePool) {
        const result = await boundedCheck(() => databasePool.query('SELECT 1'), timeoutMs);
        if (!result || !Array.isArray(result.rows) || result.rows.length !== 1) return false;
      }
      return true;
    } catch {
      return false;
    }
  };
}
