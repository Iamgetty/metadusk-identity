import { createIdentityId } from './identity-id.mjs';

function copy(record) {
  return record ? structuredClone(record) : null;
}

/**
 * Process-memory adapter for local development and tests only.
 * It is deliberately not a production persistence implementation.
 */
export class InMemoryIdentityRepository {
  #byId = new Map();
  #byEmail = new Map();

  async create({ email, displayName, passwordHash }) {
    if (this.#byEmail.has(email)) {
      const error = new Error('An identity already exists for this email address.');
      error.code = 'IDENTITY_EXISTS';
      throw error;
    }
    const now = new Date().toISOString();
    const record = {
      id: createIdentityId(), email, displayName, passwordHash,
      status: 'active', createdAt: now, updatedAt: now,
    };
    this.#byId.set(record.id, record);
    this.#byEmail.set(email, record.id);
    return copy(record);
  }

  async findByEmail(email) {
    const id = this.#byEmail.get(email);
    return id ? copy(this.#byId.get(id)) : null;
  }

  async findById(id) {
    return copy(this.#byId.get(id));
  }

  async updateProfile(id, patch) {
    const record = this.#byId.get(id);
    if (!record) return null;
    if (patch.displayName !== undefined) record.displayName = patch.displayName;
    record.updatedAt = new Date().toISOString();
    return copy(record);
  }

  async setStatus(id, status) {
    const record = this.#byId.get(id);
    if (!record) return null;
    record.status = status;
    record.updatedAt = new Date().toISOString();
    return copy(record);
  }
}
