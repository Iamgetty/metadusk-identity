import { createHash } from 'node:crypto';

/**
 * Process-local, non-durable state for explicitly ephemeral identity runtimes.
 * Keys must be SHA-256 digests. Callers must store only hashed tokens or
 * authenticated-encryption ciphertext in values; plaintext secrets are forbidden.
 * This adapter is not suitable for multi-instance or production persistence.
 */
export class EphemeralAccountSecurityStore {
  #records = new Map();

  constructor({ now = () => Date.now(), maxEntries = 10_000 } = {}) {
    if (typeof now !== 'function') throw new TypeError('A clock function is required.');
    if (!Number.isSafeInteger(maxEntries) || maxEntries < 1 || maxEntries > 100_000) {
      throw new TypeError('maxEntries must be an integer between 1 and 100000.');
    }
    this.now = now;
    this.maxEntries = maxEntries;
  }

  static digest(value) {
    if (typeof value !== 'string' || value.length < 1 || value.length > 4096) {
      throw new TypeError('A bounded opaque value is required.');
    }
    return createHash('sha256').update(value, 'utf8').digest('hex');
  }

  #validateKey(key) {
    if (typeof key !== 'string' || !/^[a-f0-9]{64}$/.test(key)) {
      throw new TypeError('Ephemeral account-security keys must be SHA-256 digests.');
    }
  }

  #prune() {
    const current = this.now();
    for (const [key, record] of this.#records) {
      if (record.expiresAt <= current) this.#records.delete(key);
    }
  }

  put(key, value, ttlMs) {
    this.#validateKey(key);
    if (!Number.isSafeInteger(ttlMs) || ttlMs < 1 || ttlMs > 7 * 24 * 60 * 60 * 1000) {
      throw new TypeError('TTL must be between 1 millisecond and 7 days.');
    }
    this.#prune();
    if (!this.#records.has(key) && this.#records.size >= this.maxEntries) {
      throw Object.assign(new Error('Ephemeral account-security capacity is exhausted.'), {
        code: 'EPHEMERAL_SECURITY_CAPACITY',
      });
    }
    this.#records.set(key, { value: structuredClone(value), expiresAt: this.now() + ttlMs });
  }

  get(key) {
    this.#validateKey(key);
    const record = this.#records.get(key);
    if (!record) return null;
    if (record.expiresAt <= this.now()) {
      this.#records.delete(key);
      return null;
    }
    return structuredClone(record.value);
  }

  consume(key) {
    this.#validateKey(key);
    const record = this.#records.get(key);
    if (!record) return null;
    this.#records.delete(key);
    if (record.expiresAt <= this.now()) return null;
    return structuredClone(record.value);
  }

  delete(key) {
    this.#validateKey(key);
    return this.#records.delete(key);
  }

  clear() {
    this.#records.clear();
  }

  get size() {
    this.#prune();
    return this.#records.size;
  }
}
