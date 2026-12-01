import { verifyPassword } from './passwords.mjs';

export class AuthenticationService {
  constructor({ identityRepository, identityService, sessions }) {
    if (!identityRepository || !identityService || !sessions) throw new TypeError('Authentication dependencies are required.');
    this.identityRepository = identityRepository;
    this.identityService = identityService;
    this.sessions = sessions;
  }

  async login({ email, password }) {
    const normalized = typeof email === 'string' ? email.trim().toLowerCase() : '';
    const record = await this.identityRepository.findByEmail(normalized);
    // Use a fixed-cost dummy verification for unknown accounts to reduce timing-based enumeration.
    if (!record) {
      await verifyPassword(typeof password === 'string' ? password : '', 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA');
      throw Object.assign(new Error('Email or password is incorrect.'), { code: 'INVALID_CREDENTIALS' });
    }
    const valid = await verifyPassword(password, record.passwordHash);
    if (!valid || record.status !== 'active') {
      throw Object.assign(new Error('Email or password is incorrect.'), { code: 'INVALID_CREDENTIALS' });
    }
    const session = this.sessions.create(record.id);
    return { identity: await this.identityService.getById(record.id), ...session };
  }

  async authenticate(token) {
    const session = this.sessions.get(token);
    if (!session) return null;
    const identity = await this.identityService.getById(session.identityId);
    if (!identity || identity.status !== 'active') {
      this.sessions.revoke(token);
      return null;
    }
    return { identity, authTime: session.authTime, expiresAt: session.expiresAt };
  }

  logout(token) {
    return this.sessions.revoke(token);
  }
}
