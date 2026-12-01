import { createHash, randomBytes } from 'node:crypto';

function digest(token) {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

export class InMemorySessionService {
  #sessions = new Map();

  constructor({ ttlSeconds = 3600, now = () => Date.now() } = {}) {
    if (!Number.isSafeInteger(ttlSeconds) || ttlSeconds < 60 || ttlSeconds > 86_400) {
      throw new TypeError('Session lifetime must be between 60 and 86400 seconds.');
    }
    this.ttlSeconds = ttlSeconds;
    this.now = now;
  }

  create(identityId) {
    const token = randomBytes(32).toString('base64url');
    const createdAt = this.now();
    const expiresAt = createdAt + this.ttlSeconds * 1000;
    this.#sessions.set(digest(token), { identityId, createdAt, expiresAt });
    return { token, createdAt: new Date(createdAt).toISOString(), expiresAt: new Date(expiresAt).toISOString() };
  }

  get(token) {
    if (typeof token !== 'string' || token.length < 32 || token.length > 128) return null;
    const key = digest(token);
    const session = this.#sessions.get(key);
    if (!session) return null;
    if (session.expiresAt <= this.now()) {
      this.#sessions.delete(key);
      return null;
    }
    return { identityId: session.identityId, authTime: new Date(session.createdAt).toISOString(), expiresAt: new Date(session.expiresAt).toISOString() };
  }

  revoke(token) {
    if (typeof token !== 'string') return false;
    return this.#sessions.delete(digest(token));
  }

  revokeAllForIdentity(identityId) {
    let removed = 0;
    for (const [key, session] of this.#sessions) {
      if (session.identityId === identityId) {
        this.#sessions.delete(key);
        removed += 1;
      }
    }
    return removed;
  }
}
