import { hashPassword, validatePassword } from './passwords.mjs';

export function normalizeEmail(value) {
  if (typeof value !== 'string') return null;
  const email = value.trim().toLowerCase();
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return null;
  return email;
}

function publicIdentity(record) {
  if (!record) return null;
  const { id, email, displayName, status, createdAt, updatedAt, emailVerifiedAt } = record;
  return { id, email, displayName, status, createdAt, updatedAt, emailVerified: Boolean(emailVerifiedAt) };
}

export class IdentityService {
  constructor(repository, { onStatusChange } = {}) {
    if (!repository || typeof repository.create !== 'function' ||
        typeof repository.findById !== 'function' ||
        typeof repository.findByEmail !== 'function') {
      throw new TypeError('An identity repository implementation is required.');
    }
    if (onStatusChange !== undefined && typeof onStatusChange !== 'function') {
      throw new TypeError('Identity status-change handler must be a function.');
    }
    this.repository = repository;
    this.onStatusChange = onStatusChange;
  }

  async register({ email: rawEmail, displayName, password }) {
    const email = normalizeEmail(rawEmail);
    if (!email) throw Object.assign(new Error('A valid email address is required.'), { code: 'INVALID_EMAIL' });
    if (typeof displayName !== 'string' || displayName.trim().length < 1 ||
        displayName.trim().length > 100 || /[\u0000-\u001f\u007f]/.test(displayName)) {
      throw Object.assign(new Error('Display name must contain 1 to 100 permitted characters.'), { code: 'INVALID_DISPLAY_NAME' });
    }
    if (!validatePassword(password)) {
      throw Object.assign(new Error('Password must contain 12 to 128 permitted characters.'), { code: 'INVALID_PASSWORD' });
    }
    const passwordHash = await hashPassword(password);
    const record = await this.repository.create({ email, displayName: displayName.trim(), passwordHash });
    return publicIdentity(record);
  }

  async getById(id) {
    return publicIdentity(await this.repository.findById(id));
  }

  async updateProfile(id, { displayName }) {
    if (typeof displayName !== 'string' || displayName.trim().length < 1 ||
        displayName.trim().length > 100 || /[\u0000-\u001f\u007f]/.test(displayName)) {
      throw Object.assign(new Error('Display name must contain 1 to 100 permitted characters.'), { code: 'INVALID_DISPLAY_NAME' });
    }
    const updated = await this.repository.updateProfile(id, { displayName: displayName.trim() });
    return publicIdentity(updated);
  }

  async setStatus(id, status) {
    if (!['active', 'suspended', 'closed'].includes(status)) {
      throw Object.assign(new Error('Identity status is invalid.'), { code: 'INVALID_STATUS' });
    }
    const updated = await this.repository.setStatus(id, status);
    if (updated && this.onStatusChange && status !== 'active') {
      await this.onStatusChange(id, status, updated.status);
    }
    return publicIdentity(updated);
  }
}
