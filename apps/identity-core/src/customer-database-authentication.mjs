import { createHash, randomBytes } from 'node:crypto';
import { verifyPassword, validatePassword } from './passwords.mjs';
import { customerIdentityId } from './customer-identity-provider.mjs';
import { createCustomerAccountSecurityServices } from './customer-account-security.mjs';

const CONTRACT_VERSION = '1.0.0';
export const CUSTOMER_DATABASE_AUTH_CONTRACT_VERSION = CONTRACT_VERSION;
const REQUIRED_METHODS = Object.freeze([
  'findCredentialByEmail', 'createSession', 'createMfaLoginChallenge', 'completeMfaLogin', 'verifySession', 'revokeSession', 'getIdentity',
]);
const TENANT_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const SESSION_TOKEN_PATTERN = /^[A-Za-z0-9._~-]{40,128}$/;
const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/;
const DUMMY_PASSWORD_HASH = 'scrypt$16384$8$1$000102030405060708090a0b0c0d0e0f$87f3de2fa46b22a3d6263491073a9d684719f5faa5929cd8f531a7891f794500374fab3e16550ddc220ceb5c51f08dc3f1f4302c3f56aa410189a5b6f9e29121';

function fail(message, code, status = 401) {
  return Object.assign(new Error(message), { code, status });
}
function validIsoDateTime(value) {
  if (typeof value !== 'string' || value.length > 64 || !ISO_TIME.test(value)) return false;
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,9})?(Z|([+-])(\d{2}):(\d{2}))$/.exec(value);
  if (!match) return false;
  const [, yearText, monthText, dayText, hourText, minuteText, secondText, , , offsetHourText, offsetMinuteText] = match;
  const year = Number(yearText), month = Number(monthText), day = Number(dayText);
  const hour = Number(hourText), minute = Number(minuteText), second = Number(secondText);
  const leapYear = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const monthDays = [31, leapYear ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (year < 1 || month < 1 || month > 12 || day < 1 || day > monthDays[month - 1] ||
      hour > 23 || minute > 59 || second > 59) return false;
  if (offsetHourText !== undefined &&
      (Number(offsetHourText) > 23 || Number(offsetMinuteText) > 59)) return false;
  return Number.isFinite(Date.parse(value));
}
function validTime(value) {
  return validIsoDateTime(value) && Date.parse(value) <= Date.now();
}
function validFutureTime(value) {
  return validIsoDateTime(value) && Date.parse(value) > Date.now();
}
function supportedPasswordHash(value) {
  if (typeof value !== 'string' || value.length > 512) return false;
  const parts = value.split('$');
  if (parts.length === 6 && parts[0] === 'scrypt' && parts[1] === '16384' && parts[2] === '8' && parts[3] === '1') {
    return /^[0-9a-f]{32}$/i.test(parts[4]) && /^[0-9a-f]{128}$/i.test(parts[5]);
  }
  if (parts.length === 7 && parts[0] === 'scrypt' && parts[1] === 'v1' && parts[2] === '16384' && parts[3] === '8' && parts[4] === '1') {
    return /^[A-Za-z0-9_-]{22}$/.test(parts[5]) && /^[A-Za-z0-9_-]{86}$/.test(parts[6]);
  }
  if (parts.length === 3 && parts[0] === 'scrypt') {
    return /^[A-Za-z0-9_-]{22}$/.test(parts[1]) && /^[A-Za-z0-9_-]{86}$/.test(parts[2]);
  }
  return false;
}
async function dummyVerify(password) {
  if (validatePassword(password)) {
    try { await verifyPassword(password, DUMMY_PASSWORD_HASH); } catch {}
  }
}
async function providerCall(operation) {
  try { return await operation(); }
  catch { throw fail('Customer database authentication provider is unavailable.', 'CUSTOMER_DATABASE_AUTH_UNAVAILABLE', 503); }
}
function publicIdentity(record, tenantId) {
  if (!record || typeof record !== 'object' || Array.isArray(record) ||
      typeof record.subject !== 'string' || !record.subject || record.subject.length > 256 ||
      !['active', 'suspended', 'closed'].includes(record.status) ||
      (record.email !== null && record.email !== undefined && (typeof record.email !== 'string' || record.email.length > 254)) ||
      (record.displayName !== null && record.displayName !== undefined && (typeof record.displayName !== 'string' || record.displayName.length > 100))) {
    throw fail('Customer database returned an invalid identity record.', 'INVALID_CUSTOMER_IDENTITY', 502);
  }
  return {
    id: customerIdentityId(tenantId, record.subject),
    email: record.email ?? null,
    displayName: record.displayName ?? null,
    status: record.status,
  };
}
function decodeIdentityId(identityId, tenantId) {
  if (typeof identityId !== 'string' || !identityId.startsWith('mdi_ext_')) return null;
  const parts = identityId.slice(8).split('.');
  if (parts.length !== 2) return null;
  try {
    const tenant = Buffer.from(parts[0], 'base64url').toString('utf8');
    const subject = Buffer.from(parts[1], 'base64url').toString('utf8');
    if (tenant !== tenantId || !subject || Buffer.from(tenant).toString('base64url') !== parts[0] ||
        Buffer.from(subject).toString('base64url') !== parts[1]) return null;
    return subject;
  } catch { return null; }
}
function validSession(value) {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value) &&
    typeof value.subject === 'string' && value.subject.length > 0 && value.subject.length <= 256 &&
    validFutureTime(value.expiresAt) && validTime(value.authTime));
}

export function validateCustomerDatabaseAuthenticationProvider(provider) {
  if (provider?.contractVersion !== CONTRACT_VERSION) {
    throw new TypeError('Customer database authentication contractVersion must equal ' + CONTRACT_VERSION + '.');
  }
  const missing = REQUIRED_METHODS.filter(name => typeof provider?.[name] !== 'function');
  if (missing.length) throw new TypeError('Customer database authentication provider is missing required methods: ' + missing.join(', ') + '.');
  if (!Number.isInteger(provider.sessionTtlSeconds) || provider.sessionTtlSeconds < 300 || provider.sessionTtlSeconds > 2592000) {
    throw new TypeError('Customer database authentication provider must set sessionTtlSeconds between 300 and 2592000.');
  }
  if (typeof provider.healthCheck !== 'function') {
    throw new TypeError('Customer database authentication provider must implement healthCheck().');
  }
  return Object.freeze({ contractVersion: CONTRACT_VERSION, requiredMethods: REQUIRED_METHODS });
}

/**
 * Identity-managed authentication over customer-owned credential and session storage.
 * The provider is a narrow database adapter: it never transfers ownership of the
 * customer's records to Metadusk Identity. Password hashes are read only for
 * verification in memory and are never returned in public identity claims/logs.
 */
export function createCustomerDatabaseAuthenticationServices({ provider, tenantId }) {
  if (typeof tenantId !== 'string' || !TENANT_PATTERN.test(tenantId)) throw new TypeError('A valid customer tenant identifier is required.');
  validateCustomerDatabaseAuthenticationProvider(provider);
  const context = Object.freeze({ tenantId });

  const identityService = Object.freeze({
    async getById(identityId) {
      const subject = decodeIdentityId(identityId, tenantId);
      if (!subject) return null;
      const record = await providerCall(() => provider.getIdentity(subject, context));
      if (!record || record.subject !== subject || record.status === 'pending') return null;
      return publicIdentity(record, tenantId);
    },
    async register() { throw fail('Account registration remains owned by the customer application.', 'IDENTITY_REGISTRATION_DELEGATED', 409); },
    async setStatus() { throw fail('Account lifecycle remains owned by the customer application.', 'IDENTITY_LIFECYCLE_DELEGATED', 409); },
    async updateProfile() { throw fail('Profile changes remain owned by the customer application.', 'IDENTITY_PROFILE_DELEGATED', 409); },
  });

  const authenticationService = Object.freeze({
    async login(credentials, requestContext = {}) {
      const email = typeof credentials?.email === 'string' ? credentials.email.trim().toLowerCase() : '';
      const password = typeof credentials?.password === 'string' ? credentials.password : '';
      if (!email || email.length > 254 || !validatePassword(password)) {
        await dummyVerify(password);
        throw fail('Email or password is incorrect.', 'INVALID_CREDENTIALS');
      }
      const credential = await providerCall(() => provider.findCredentialByEmail(email, context));
      if (!credential) {
        await dummyVerify(password);
        throw fail('Email or password is incorrect.', 'INVALID_CREDENTIALS');
      }
      if (!supportedPasswordHash(credential.passwordHash)) {
        await dummyVerify(password);
        throw fail('Email or password is incorrect.', 'INVALID_CREDENTIALS');
      }
      let matches = false;
      try { matches = await verifyPassword(password, credential.passwordHash); } catch {}
      if (!matches || credential.status !== 'active') throw fail('Email or password is incorrect.', 'INVALID_CREDENTIALS');
      if (typeof credential.subject !== 'string' || !credential.subject || credential.subject.length > 256) {
        throw fail('Customer database returned an invalid credential record.', 'INVALID_CUSTOMER_CREDENTIAL', 502);
      }
      if (typeof credential.emailVerified !== 'boolean' || typeof credential.mfaEnabled !== 'boolean') {
        throw fail('Customer database returned incomplete authentication policy metadata.', 'INVALID_CUSTOMER_CREDENTIAL', 502);
      }
      if (credential.emailVerified === false) throw fail('Verify your email address before signing in.', 'EMAIL_VERIFICATION_REQUIRED', 403);
      if (credential.mfaEnabled === true) {
        const challengeToken = randomBytes(32).toString('base64url');
        const challengeTokenHash = createHash('sha256').update(challengeToken, 'utf8').digest('hex');
        const challenge = await providerCall(() => provider.createMfaLoginChallenge({
          subject: credential.subject,
          expectedPasswordHash: credential.passwordHash,
          challengeTokenHash,
          request: {
            ipAddress: typeof requestContext.ipAddress === 'string' ? requestContext.ipAddress : null,
            userAgent: typeof requestContext.userAgent === 'string' ? requestContext.userAgent.slice(0, 512) : null,
          },
        }, context));
        if (challenge === false || challenge === null) throw fail('Email or password is incorrect.', 'INVALID_CREDENTIALS');
        if (!challenge || typeof challenge !== 'object' || !validFutureTime(challenge.expiresAt) ||
            Date.parse(challenge.expiresAt) > Date.now() + 5 * 60 * 1000 + 5000) {
          throw fail('Customer database did not create a valid second-factor challenge.', 'INVALID_CUSTOMER_MFA_CHALLENGE', 502);
        }
        return { requiresTwoFactor: true, challengeToken, expiresAt: challenge.expiresAt };
      }
      const identity = publicIdentity({
        subject: credential.subject, email: credential.email, displayName: credential.displayName, status: credential.status,
      }, tenantId);
      const token = randomBytes(32).toString('base64url');
      const tokenHash = createHash('sha256').update(token, 'utf8').digest('hex');
      const authTime = new Date().toISOString();
      const expiresAt = new Date(Date.now() + provider.sessionTtlSeconds * 1000).toISOString();
      const created = await providerCall(() => provider.createSession({
        subject: credential.subject,
        expectedPasswordHash: credential.passwordHash,
        tokenHash,
        expiresAt,
        authTime,
        request: {
          ipAddress: typeof requestContext.ipAddress === 'string' ? requestContext.ipAddress : null,
          userAgent: typeof requestContext.userAgent === 'string' ? requestContext.userAgent.slice(0, 512) : null,
        },
      }, context));
      if (created === false || created === null) throw fail('Email or password is incorrect.', 'INVALID_CREDENTIALS');
      if (!created || typeof created !== 'object' || !validTime(created.authTime) ||
          !validFutureTime(created.expiresAt) || Date.parse(created.expiresAt) > Date.parse(expiresAt) + 5000) {
        try { await provider.revokeSession(tokenHash, context); } catch {}
        throw fail('Customer database returned invalid session metadata.', 'INVALID_CUSTOMER_SESSION', 502);
      }
      return { identity, token, expiresAt: created.expiresAt, authTime: created.authTime };
    },
    async completeMfaLogin(input, requestContext = {}) {
      const challengeToken = typeof input?.challengeToken === 'string' ? input.challengeToken : '';
      const method = input?.method ?? 'totp';
      const response = input?.response ?? input?.code;
      const code = typeof response === 'string' ? response : '';
      if (method !== 'totp' || !SESSION_TOKEN_PATTERN.test(challengeToken) || !/^\d{6}$/.test(code)) {
        throw fail('The authenticator code is invalid or the challenge has expired.', 'INVALID_MFA_CHALLENGE');
      }
      const challengeTokenHash = createHash('sha256').update(challengeToken, 'utf8').digest('hex');
      const token = randomBytes(32).toString('base64url');
      const tokenHash = createHash('sha256').update(token, 'utf8').digest('hex');
      const requestedExpiry = new Date(Date.now() + provider.sessionTtlSeconds * 1000).toISOString();
      const completed = await providerCall(() => provider.completeMfaLogin({
        challengeTokenHash,
        code,
        sessionTokenHash: tokenHash,
        requestedExpiresAt: requestedExpiry,
        request: {
          ipAddress: typeof requestContext.ipAddress === 'string' ? requestContext.ipAddress : null,
          userAgent: typeof requestContext.userAgent === 'string' ? requestContext.userAgent.slice(0, 512) : null,
        },
      }, context));
      if (!completed || typeof completed !== 'object' || typeof completed.subject !== 'string' ||
          !completed.subject || completed.subject.length > 256 || !validTime(completed.authTime) ||
          !validFutureTime(completed.expiresAt) || Date.parse(completed.expiresAt) > Date.parse(requestedExpiry) + 5000) {
        try { await provider.revokeSession(tokenHash, context); } catch {}
        throw fail('The authenticator code is invalid or the challenge has expired.', 'INVALID_MFA_CHALLENGE');
      }
      const record = await providerCall(() => provider.getIdentity(completed.subject, context));
      if (!record || record.subject !== completed.subject || record.status !== 'active') {
        try { await provider.revokeSession(tokenHash, context); } catch {}
        throw fail('The authenticator code is invalid or the challenge has expired.', 'INVALID_MFA_CHALLENGE');
      }
      return { identity: publicIdentity(record, tenantId), token, authTime: completed.authTime, expiresAt: completed.expiresAt };
    },
    async authenticate(token, requestContext = {}) {
      if (typeof token !== 'string' || !SESSION_TOKEN_PATTERN.test(token)) return null;
      const tokenHash = createHash('sha256').update(token, 'utf8').digest('hex');
      const session = await providerCall(() => provider.verifySession(tokenHash, context));
      if (!validSession(session)) return null;
      const record = await providerCall(() => provider.getIdentity(session.subject, context));
      if (!record || record.subject !== session.subject || record.status !== 'active') {
        try { await provider.revokeSession(tokenHash, context); } catch {}
        return null;
      }
      return { identity: publicIdentity(record, tenantId), authTime: session.authTime, expiresAt: session.expiresAt };
    },
    async logout(token, requestContext = {}) {
      if (typeof token !== 'string' || !SESSION_TOKEN_PATTERN.test(token)) return false;
      const tokenHash = createHash('sha256').update(token, 'utf8').digest('hex');
      return (await providerCall(() => provider.revokeSession(tokenHash, context))) === true;
    },
  });

  const healthCheck = async () => (await provider.healthCheck(context)) === true;
  const accountSecurityProvider = Object.create(provider);
  Object.defineProperty(accountSecurityProvider, 'revokeSession', {
    value: typeof provider.revokeSessionById === 'function'
      ? async (subject, sessionId, providerContext) => provider.revokeSessionById(subject, sessionId, providerContext)
      : undefined,
    enumerable: true,
    configurable: false,
    writable: false,
  });
  const accountSecurityService = createCustomerAccountSecurityServices({ provider: accountSecurityProvider, tenantId });
  return Object.freeze({ identityService, authenticationService, accountSecurityService, healthCheck, ...(typeof provider.close === 'function' ? { close: () => provider.close() } : {}) });
}
