/**
 * Stops accepting HTTP requests, drains in-flight work for a bounded period,
 * then closes remaining HTTP connections before releasing the optional pool.
 * Repeated SIGINT/SIGTERM notifications share one shutdown operation.
 */
export function createGracefulShutdown({ server, pool = null, closeDependencies = [], drainTimeoutMs = 25_000 } = {}) {
  if (!server || typeof server.close !== 'function') throw new TypeError('An HTTP server with close() is required.');
  if (pool !== null && typeof pool.end !== 'function') throw new TypeError('Database pool must expose end().');
  if (!Array.isArray(closeDependencies) || closeDependencies.some(close => typeof close !== 'function')) {
    throw new TypeError('Shutdown dependencies must be close functions.');
  }
  if (!Number.isInteger(drainTimeoutMs) || drainTimeoutMs < 100 || drainTimeoutMs > 30_000) {
    throw new TypeError('Shutdown drain timeout must be between 100 and 30000 milliseconds.');
  }
  let shutdownPromise;
  return function shutdown() {
    if (shutdownPromise) return shutdownPromise;
    shutdownPromise = (async () => {
      let closeError = null;
      let drainTimer;
      try {
        if (server.listening) {
          await new Promise(resolve => {
            let completed = false;
            const finish = error => {
              if (completed) return;
              completed = true;
              closeError = error ?? null;
              resolve();
            };
            drainTimer = setTimeout(() => {
              try { server.closeAllConnections?.(); } catch { /* best-effort forced drain */ }
            }, drainTimeoutMs);
            try {
              server.close(finish);
              // Node's close() stops accepting new work. Close idle keep-alive
              // sockets immediately, but allow active requests a bounded drain.
              try { server.closeIdleConnections?.(); } catch { /* best effort */ }
            } catch (error) {
              finish(error);
            }
          });
        }
      } finally {
        if (drainTimer) clearTimeout(drainTimer);
        const cleanupErrors = [];
        if (pool) {
          try { await pool.end(); } catch (error) { cleanupErrors.push(error); }
        }
        for (const close of closeDependencies) {
          try { await close(); } catch (error) { cleanupErrors.push(error); }
        }
        if (closeError || cleanupErrors.length) {
          const errors = [...(closeError ? [closeError] : []), ...cleanupErrors];
          throw errors.length === 1 ? errors[0] : new AggregateError(errors, 'Graceful shutdown cleanup failed.');
        }
      }
    })();
    return shutdownPromise;
  };
}


export function safeStartupErrorCode(error) {
  return typeof error?.code === 'string' && /^[A-Z0-9_]{1,64}$/.test(error.code)
    ? error.code
    : 'STARTUP_FAILED';
}
