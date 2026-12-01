/**
 * Stops accepting HTTP requests before releasing the optional database pool.
 * Repeated SIGINT/SIGTERM notifications share one shutdown operation.
 */
export function createGracefulShutdown({ server, pool = null } = {}) {
  if (!server || typeof server.close !== 'function') throw new TypeError('An HTTP server with close() is required.');
  if (pool !== null && typeof pool.end !== 'function') throw new TypeError('Database pool must expose end().');
  let shutdownPromise;
  return function shutdown() {
    if (shutdownPromise) return shutdownPromise;
    shutdownPromise = (async () => {
      let closeError = null;
      try {
        if (server.listening) {
          await new Promise(resolve => server.close(error => {
            closeError = error ?? null;
            resolve();
          }));
        }
      } finally {
        if (pool) await pool.end();
      }
      if (closeError) throw closeError;
    })();
    return shutdownPromise;
  };
}


export function safeStartupErrorCode(error) {
  return typeof error?.code === 'string' && /^[A-Z0-9_]{1,64}$/.test(error.code)
    ? error.code
    : 'STARTUP_FAILED';
}
