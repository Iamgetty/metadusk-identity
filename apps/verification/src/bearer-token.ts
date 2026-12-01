import type { IncomingMessage } from 'node:http';

export class BearerTokenError extends Error {
  constructor() {
    super('Authentication is required or the supplied identity is not authorized.');
    this.name = 'BearerTokenError';
  }
}

/** Accept exactly one RFC 6750 Bearer credential; never read tokens from URLs or bodies. */
export function readBearerToken(request: Pick<IncomingMessage, 'headers' | 'rawHeaders'>): string {
  const authorizationHeaders = request.rawHeaders.filter((value, index) =>
    index % 2 === 0 && value.toLowerCase() === 'authorization');
  if (authorizationHeaders.length !== 1) throw new BearerTokenError();
  const authorization = request.headers.authorization;
  if (typeof authorization !== 'string' || authorization.length > 16_500) {
    throw new BearerTokenError();
  }
  const match = /^Bearer ([A-Za-z0-9._~-]+)$/i.exec(authorization);
  if (!match || match[1]!.length < 32) throw new BearerTokenError();
  return match[1]!;
}
