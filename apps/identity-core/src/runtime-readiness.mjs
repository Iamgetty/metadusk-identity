/**
 * Composes external dependency probes into the HTTP readiness contract.
 * Every configured check must return exactly true; failures fail closed.
 */

function createBoundedCheck(operation, timeoutMs) {
  let inFlight = null;
  return async function runBoundedCheck() {
    // A timeout cannot forcibly stop arbitrary provider or database code.
    // Keep the timed-out operation tracked so repeated readiness probes do
    // not create an unbounded number of concurrent hung dependency calls.
    if (inFlight) return false;
    let timer;
    const operationPromise = Promise.resolve().then(operation);
    inFlight = operationPromise;
    operationPromise.then(
      () => { if (inFlight === operationPromise) inFlight = null; },
      () => { if (inFlight === operationPromise) inFlight = null; },
    );
    try {
      return await Promise.race([
        operationPromise,
        new Promise(resolve => {
          timer = setTimeout(() => resolve(false), timeoutMs);
        }),
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  };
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
  const boundedChecks = checks.map(check => createBoundedCheck(check, timeoutMs));
  const boundedDatabaseCheck = databasePool
    ? createBoundedCheck(() => databasePool.query('SELECT 1 AS readiness_probe'), timeoutMs)
    : null;
  return async function readinessCheck() {
    try {
      for (const check of boundedChecks) {
        if (await check() !== true) return false;
      }
      if (boundedDatabaseCheck) {
        const result = await boundedDatabaseCheck();
        if (!result || !Array.isArray(result.rows) || result.rows.length !== 1 ||
            result.rows[0]?.readiness_probe !== 1) return false;
      }
      return true;
    } catch {
      return false;
    }
  };
}
