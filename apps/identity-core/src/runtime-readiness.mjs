/**
 * Composes external dependency probes into the HTTP readiness contract.
 * Every configured check must return exactly true; failures fail closed.
 */
export function createRuntimeReadinessCheck({ checks = [], databasePool = null } = {}) {
  if (!Array.isArray(checks) || checks.some(check => typeof check !== 'function')) {
    throw new TypeError('Readiness checks must be an array of functions.');
  }
  if (databasePool !== null && typeof databasePool.query !== 'function') {
    throw new TypeError('Readiness database pool must expose query().');
  }
  return async function readinessCheck() {
    try {
      for (const check of checks) {
        if (await check() !== true) return false;
      }
      if (databasePool) {
        const result = await databasePool.query('SELECT 1');
        if (!result || !Array.isArray(result.rows) || result.rows.length !== 1) return false;
      }
      return true;
    } catch {
      return false;
    }
  };
}
