const DEFAULTS = Object.freeze({
  requestTimeout: 30_000,
  headersTimeout: 10_000,
  keepAliveTimeout: 5_000,
  maxRequestsPerSocket: 1_000,
  maxHeadersCount: 64,
});

export function configureHttpServerPolicy(server, overrides = {}) {
  if (!server || typeof server.listen !== 'function') throw new TypeError('A Node HTTP server is required.');
  const values = { ...DEFAULTS, ...overrides };
  if (!Number.isInteger(values.headersTimeout) || values.headersTimeout < 1_000 || values.headersTimeout > 60_000) {
    throw new RangeError('headersTimeout must be between 1000 and 60000 milliseconds.');
  }
  if (!Number.isInteger(values.requestTimeout) || values.requestTimeout < values.headersTimeout || values.requestTimeout > 300_000) {
    throw new RangeError('requestTimeout must be at least headersTimeout and no more than 300000 milliseconds.');
  }
  if (!Number.isInteger(values.keepAliveTimeout) || values.keepAliveTimeout < 1_000 || values.keepAliveTimeout > 30_000) {
    throw new RangeError('keepAliveTimeout must be between 1000 and 30000 milliseconds.');
  }
  if (!Number.isInteger(values.maxRequestsPerSocket) || values.maxRequestsPerSocket < 1 || values.maxRequestsPerSocket > 10_000) {
    throw new RangeError('maxRequestsPerSocket must be between 1 and 10000.');
  }
  if (!Number.isInteger(values.maxHeadersCount) || values.maxHeadersCount < 16 || values.maxHeadersCount > 256) {
    throw new RangeError('maxHeadersCount must be between 16 and 256.');
  }
  Object.assign(server, values);
  return server;
}
