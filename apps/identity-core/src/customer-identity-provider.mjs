const TENANT_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const SUBJECT_MAX = 256;
export const CUSTOMER_IDENTITY_PROVIDER_CONTRACT_VERSION = '2.0.0';
const REQUIRED_PROVIDER_METHODS = Object.freeze(['authenticate', 'verifySession', 'revokeSession', 'getIdentity', 'updateProfile']);

export function validateCustomerIdentityProvider(provider) {
  if (provider?.contractVersion !== CUSTOMER_IDENTITY_PROVIDER_CONTRACT_VERSION) {
    throw new TypeError('Customer identity provider contractVersion must equal ' + CUSTOMER_IDENTITY_PROVIDER_CONTRACT_VERSION + '.');
  }
  const missingMethods = REQUIRED_PROVIDER_METHODS.filter(name => typeof provider?.[name] !== 'function');
  if (missingMethods.length) throw new TypeError(`Customer identity provider is missing required methods: ${missingMethods.join(', ')}.`);
  return Object.freeze({
    contractVersion: CUSTOMER_IDENTITY_PROVIDER_CONTRACT_VERSION,
    requiredMethods: REQUIRED_PROVIDER_METHODS,
    optionalCapabilities: Object.freeze({ healthCheck: typeof provider.healthCheck === 'function' }),
  });
}
const SESSION_TOKEN_PATTERN = /^[A-Za-z0-9._~-]{40,128}$/;
const ISO_TIMESTAMP_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/;

function validIsoTimestamp(value) {
  if (typeof value !== 'string' || value.length > 64 || !ISO_TIMESTAMP_PATTERN.test(value)) return false;
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})/.exec(value);
  if (!match) return false;
  const [, yearText, monthText, dayText, hourText, minuteText, secondText] = match;
  const year = Number(yearText), month = Number(monthText), day = Number(dayText);
  const hour = Number(hourText), minute = Number(minuteText), second = Number(secondText);
  if (month < 1 || month > 12 || hour > 23 || minute > 59 || second > 59) return false;
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return day >= 1 && day <= days[month - 1] && Number.isFinite(Date.parse(value));
}

function validOriginalAuthTime(value) {
  return validIsoTimestamp(value) && Date.parse(value) <= Date.now();
}

function validFutureSessionExpiry(value) {
  return validIsoTimestamp(value) && Date.parse(value) > Date.now();
}

function fail(message, code) {
  return Object.assign(new Error(message), { code });
}

async function providerCall(operation) {
  try {
    return await operation();
  } catch {
    throw fail('Customer identity provider is unavailable.', 'CUSTOMER_IDENTITY_PROVIDER_UNAVAILABLE');
  }
}

function encodePart(value) {
  return Buffer.from(value, 'utf8').toString('base64url');
}

function decodePart(value) {
  try {
    const decoded = Buffer.from(value, 'base64url').toString('utf8');
    return Buffer.from(decoded, 'utf8').toString('base64url') === value ? decoded : null;
  } catch {
    return null;
  }
}

export function customerIdentityId(tenantId, subject) {
  if (typeof tenantId !== 'string' || !TENANT_PATTERN.test(tenantId)) {
    throw new TypeError('A valid customer tenant identifier is required.');
  }
  if (typeof subject !== 'string' || subject.length < 1 || subject.length > SUBJECT_MAX ||
      /[\u0000-\u001f\u007f]/.test(subject)) {
    throw new TypeError('Customer identity subject is invalid.');
  }
  return `mdi_ext_${encodePart(tenantId)}.${encodePart(subject)}`;
}

function decodeCustomerIdentityId(identityId, expectedTenantId) {
  if (typeof identityId !== 'string' || !identityId.startsWith('mdi_ext_')) return null;
  const parts = identityId.slice(8).split('.');
  if (parts.length !== 2) return null;
  const tenantId = decodePart(parts[0]);
  const subject = decodePart(parts[1]);
  if (!tenantId || !subject || tenantId !== expectedTenantId ||
      subject.length < 1 || subject.length > SUBJECT_MAX || /[\u0000-\u001f\u007f]/.test(subject)) return null;
  return { tenantId, subject };
}

export function customerIdentitySubject(identityId, tenantId) {
  return decodeCustomerIdentityId(identityId, tenantId)?.subject ?? null;
}

function publicIdentity(record, tenantId) {
  if (!record || typeof record !== 'object' || Array.isArray(record)) {
    throw fail('Customer identity provider returned an invalid identity.', 'INVALID_CUSTOMER_IDENTITY');
  }
  const { subject, email = null, displayName = null, status } = record;
  const id = customerIdentityId(tenantId, subject);
  if (email !== null && (typeof email !== 'string' || email.length > 254)) {
    throw fail('Customer identity provider returned an invalid email claim.', 'INVALID_CUSTOMER_IDENTITY');
  }
  if (displayName !== null && (typeof displayName !== 'string' || displayName.length > 100)) {
    throw fail('Customer identity provider returned an invalid display-name claim.', 'INVALID_CUSTOMER_IDENTITY');
  }
  if (!['active', 'suspended', 'closed'].includes(status)) {
    throw fail('Customer identity provider returned an invalid account status.', 'INVALID_CUSTOMER_IDENTITY');
  }
  return { id, email, displayName, status };
}

function validSession(result) {
  if (!result || typeof result !== 'object' || Array.isArray(result) ||
      typeof result.sessionToken !== 'string' ||
      !SESSION_TOKEN_PATTERN.test(result.sessionToken) ||
      typeof result.subject !== 'string' || result.subject.length < 1 || result.subject.length > SUBJECT_MAX ||
      !validFutureSessionExpiry(result.expiresAt) ||
      !validOriginalAuthTime(result.authTime)) {
    throw fail('Customer identity provider returned an invalid session.', 'INVALID_CUSTOMER_SESSION');
  }
  return result;
}

function validVerifiedSession(result) {
  if (!result || typeof result !== 'object' || Array.isArray(result) ||
      typeof result.subject !== 'string' || result.subject.length < 1 || result.subject.length > SUBJECT_MAX ||
      !validFutureSessionExpiry(result.expiresAt) ||
      !validOriginalAuthTime(result.authTime)) return null;
  return result;
}

/**
 * Customer-owned identity adapter.
 * Password verification, account records and session persistence stay with the integrator.
 * Metadusk Identity only receives a customer-issued session token and approved public claims.
 */
export function createCustomerIdentityServices({ provider, tenantId, accountSecurityService = null, accountDeletionService = null }) {
  if (typeof tenantId !== 'string' || !TENANT_PATTERN.test(tenantId)) {
    throw new TypeError('A valid customer tenant identifier is required.');
  }
  validateCustomerIdentityProvider(provider);

  const context = Object.freeze({ tenantId });

  const identityService = {
    async register() {
      throw Object.assign(fail('Identity registration is owned by the customer application.', 'IDENTITY_REGISTRATION_DELEGATED'), { status: 409 });
    },
    async getById(identityId) {
      const decoded = decodeCustomerIdentityId(identityId, tenantId);
      if (!decoded) return null;
      const record = await providerCall(() => provider.getIdentity(decoded.subject, context));
      if (!record || record.subject !== decoded.subject) return null;
      return publicIdentity(record, tenantId);
    },
    async updateProfile(identityId, patch) {
      const decoded = decodeCustomerIdentityId(identityId, tenantId);
      if (!decoded) return null;
      if (!patch || typeof patch !== 'object' || Array.isArray(patch) ||
          Object.keys(patch).some((key) => key !== 'displayName') ||
          (patch.displayName !== undefined &&
            (typeof patch.displayName !== 'string' || patch.displayName.length > 100))) {
        throw Object.assign(fail('Only a valid displayName profile update is supported.', 'INVALID_PROFILE_PATCH'), { status: 400 });
      }
      const updated = await providerCall(() => provider.updateProfile(decoded.subject, { ...patch }, context));
      if (!updated) return null;
      if (updated.subject !== decoded.subject) {
        throw fail('Customer identity provider changed the identity subject during profile update.', 'INVALID_CUSTOMER_IDENTITY');
      }
      return publicIdentity(updated, tenantId);
    },
    async setStatus() {
      throw Object.assign(fail('Identity status and lifecycle are owned by the customer application.', 'IDENTITY_LIFECYCLE_DELEGATED'), { status: 409 });
    },
  };

  const healthCheck = async () => typeof provider.healthCheck === 'function' && (await provider.healthCheck(context)) === true;

  const authenticationService = {
    async login(credentials, requestContext = {}) {
      const rawResult = await providerCall(() => provider.authenticate(credentials, { ...context, request: requestContext }));
      if (rawResult === null) throw fail('Customer identity could not be authenticated.', 'INVALID_CREDENTIALS');
      if (rawResult?.mfaRequired === true) {
        if (!accountSecurityService || typeof accountSecurityService.completeMfaLogin !== 'function' ||
            accountSecurityService.capabilities?.completeMfaLogin !== true ||
            typeof rawResult.challengeToken !== 'string' || !SESSION_TOKEN_PATTERN.test(rawResult.challengeToken) ||
            !Number.isInteger(rawResult.expiresIn) || rawResult.expiresIn < 30 || rawResult.expiresIn > 600) {
          throw fail('Customer identity provider returned an invalid MFA challenge.', 'INVALID_CUSTOMER_MFA_CHALLENGE');
        }
        return { mfaRequired: true, challengeToken: rawResult.challengeToken, expiresIn: rawResult.expiresIn };
      }
      let result;
      try {
        result = validSession(rawResult);
        let identityRecord;
        identityRecord = await providerCall(() => provider.getIdentity(result.subject, context));
        if (!identityRecord || identityRecord.subject !== result.subject) {
          throw fail('Customer identity could not be authenticated.', 'INVALID_CREDENTIALS');
        }
        const identity = publicIdentity(identityRecord, tenantId);
        if (identity.status !== 'active') {
          throw fail('Customer identity could not be authenticated.', 'INVALID_CREDENTIALS');
        }
        return {
          identity,
          token: result.sessionToken,
          expiresAt: result.expiresAt,
          authTime: result.authTime,
        };
      } catch (error) {
        const rejectedToken = result?.sessionToken ?? rawResult?.sessionToken;
        if (typeof rejectedToken === 'string' && SESSION_TOKEN_PATTERN.test(rejectedToken)) {
          try { await provider.revokeSession(rejectedToken, context); } catch {}
        }
        throw error;
      }
    },
    async authenticate(token, requestContext = {}) {
      if (typeof token !== 'string' || !SESSION_TOKEN_PATTERN.test(token)) return null;
      const verified = await providerCall(() => provider.verifySession(token, { ...context, request: requestContext }));
      const result = validVerifiedSession(verified);
      if (!result) {
        try { await provider.revokeSession(token, context); } catch {}
        return null;
      }
      const identityRecord = result.identity ?? await providerCall(() => provider.getIdentity(result.subject, context));
      if (!identityRecord || identityRecord.subject !== result.subject || identityRecord.status !== 'active') {
        try { await provider.revokeSession(token, context); } catch {}
        return null;
      }
      return {
        identity: publicIdentity(identityRecord, tenantId),
        authTime: result.authTime,
        expiresAt: result.expiresAt,
      };
    },
    async cancelPendingDeletion(input) {
      if (!accountDeletionService || typeof accountDeletionService.cancelPendingDeletion !== 'function') {
        throw Object.assign(fail('Customer account-deletion recovery is not configured.', 'CAPABILITY_NOT_CONFIGURED'), { status: 501 });
      }
      return accountDeletionService.cancelPendingDeletion(input);
    },
    async completeMfaLogin(input, requestContext = {}) {
      const challengeToken = input?.challengeToken;
      const method = input?.method ?? 'totp';
      const proof = input?.response ?? input?.code;
      if (!accountSecurityService || typeof accountSecurityService.completeMfaLogin !== 'function') {
        throw Object.assign(fail('Customer MFA login is not configured.', 'CAPABILITY_NOT_CONFIGURED'), { status: 501 });
      }
      const result = await accountSecurityService.completeMfaLogin(challengeToken, proof, method, requestContext);
      if (!result) return null;
      const identity = await identityService.getById(result.identity.id);
      if (!identity || identity.status !== 'active') {
        try { await provider.revokeSession(result.token, context); } catch {}
        return null;
      }
      return { ...result, identity };
    },
    async logout(token, requestContext = {}) {
      if (typeof token !== 'string' || !SESSION_TOKEN_PATTERN.test(token)) return false;
      return Boolean(await providerCall(() => provider.revokeSession(token, { ...context, request: requestContext })));
    },
  };

  return Object.freeze({ identityService, authenticationService, healthCheck });
}
