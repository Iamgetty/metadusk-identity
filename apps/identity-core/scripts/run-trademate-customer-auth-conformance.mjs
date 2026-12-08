import { randomBytes } from 'node:crypto';
import { createCustomerDatabaseAuthenticationProvider } from '../adapters/trademate-customer-database-auth.mjs';
import { verifyPassword } from '../src/passwords.mjs';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const TENANT = /^mdi-conformance-[a-z0-9][a-z0-9-]{0,80}$/;
const checks = [];
const pass = name => checks.push({ name, passed: true });
const assert = (condition, name) => {
  if (!condition) throw new Error(name);
  pass(name);
};
const digest = () => randomBytes(32).toString('hex');

async function main() {
  if (!['staging', 'test'].includes(process.env.NODE_ENV)) {
    throw new Error('TradeMate authentication conformance is restricted to staging or test.');
  }
  if (process.env.IDENTITY_TRADEMATE_AUTH_CONFORMANCE_APPROVED !== 'true' ||
      process.env.IDENTITY_ALLOW_CONFORMANCE_WRITES !== 'true') {
    throw new Error('Explicit authorization for synthetic TradeMate authentication conformance is required.');
  }

  const tenantId = process.env.IDENTITY_CUSTOMER_TENANT_ID;
  const email = process.env.IDENTITY_TRADEMATE_CONFORMANCE_EMAIL;
  const expectedSubject = process.env.IDENTITY_TRADEMATE_CONFORMANCE_SUBJECT;
  let password = process.env.IDENTITY_TRADEMATE_CONFORMANCE_PASSWORD;
  let totpCode = process.env.IDENTITY_TRADEMATE_CONFORMANCE_TOTP_CODE;
  process.env.IDENTITY_TRADEMATE_CONFORMANCE_PASSWORD = '';
  process.env.IDENTITY_TRADEMATE_CONFORMANCE_TOTP_CODE = '';

  if (!TENANT.test(tenantId ?? '') || !UUID.test(expectedSubject ?? '') ||
      typeof email !== 'string' || !/^[^@\s]+@[^@\s]+\.invalid$/i.test(email) ||
      typeof password !== 'string' || password.length < 12 || password.length > 128) {
    password = '';
    throw new Error('A reserved synthetic tenant, .invalid email, expected UUID and protected test password are required.');
  }

  const context = Object.freeze({ tenantId });
  let provider;
  let expectedPasswordHash = null;
  let sessionTokenHash = null;
  let sessionRevoked = false;
  try {
    provider = await createCustomerDatabaseAuthenticationProvider({ tenantId, env: process.env });
    process.env.TRADEMATE_IDENTITY_DATABASE_URL = '';
    process.env.IDENTITY_CUSTOMER_DATABASE_URL = '';
    process.env.IDENTITY_CUSTOMER_TOTP_ENCRYPTION_KEY = '';
    assert(await provider.healthCheck(context) === true, 'customer database health');
    const credential = await provider.findCredentialByEmail(email, context);
    assert(Boolean(credential), 'synthetic account lookup');
    assert(credential.subject === expectedSubject, 'synthetic subject binding');
    assert(credential.email === email && credential.status === 'active' && credential.emailVerified === true,
      'active and verified account policy');
    assert(typeof credential.passwordHash === 'string' && credential.passwordHash.length <= 512,
      'credential verifier returned');
    assert(typeof credential.mfaEnabled === 'boolean', 'authoritative MFA policy returned');

    expectedPasswordHash = credential.passwordHash;
    const passwordValid = await verifyPassword(password, expectedPasswordHash);
    const wrongPasswordValid = await verifyPassword('Wrong-Conformance-' + randomBytes(8).toString('hex'), expectedPasswordHash);
    password = '';
    credential.passwordHash = '';
    assert(passwordValid === true && wrongPasswordValid === false, 'TradeMate scrypt password verification');

    const identity = await provider.getIdentity(expectedSubject, context);
    assert(identity?.subject === expectedSubject && identity.status === 'active', 'authoritative identity resolution');

    const unknownTokenHash = digest();
    assert(await provider.verifySession(unknownTokenHash, context) === null, 'unknown session rejected');
    assert(await provider.revokeSession(unknownTokenHash, context) === false, 'unknown session revocation rejected');

    sessionTokenHash = digest();
    const requestedExpiresAt = new Date(Date.now() + 5 * 60 * 1000).toISOString();
    let issued;
    if (credential.mfaEnabled === true) {
      if (typeof totpCode !== 'string' || !/^\d{6}$/.test(totpCode)) {
        throw new Error('The synthetic account has MFA enabled; inject its current six-digit test TOTP code securely.');
      }
      const challengeTokenHash = digest();
      const challenge = await provider.createMfaLoginChallenge({
        subject: expectedSubject,
        expectedPasswordHash,
        challengeTokenHash,
        request: { ipAddress: '192.0.2.42', userAgent: 'DII synthetic conformance' },
      }, context);
      // The challenge must be bound to the exact password hash that was verified.
      if (!challenge) throw new Error('Synthetic MFA challenge was not issued.');
      issued = await provider.completeMfaLogin({
        challengeTokenHash,
        code: totpCode,
        sessionTokenHash,
        requestedExpiresAt,
        request: { ipAddress: '192.0.2.42', userAgent: 'DII synthetic conformance' },
      }, context);
      totpCode = '';
      expectedPasswordHash = '';
      assert(issued?.subject === expectedSubject, 'customer-owned MFA session issuance');
    } else {
      // The database adapter performs a guarded compare-and-swap against the
      // exact password hash that was verified above. It is never printed or
      // included in the conformance report.
      issued = await provider.createSession({
        subject: expectedSubject,
        expectedPasswordHash,
        tokenHash: sessionTokenHash,
        expiresAt: requestedExpiresAt,
        request: { ipAddress: '192.0.2.42', userAgent: 'DII synthetic conformance' },
      }, context);
      expectedPasswordHash = '';
      assert(issued && typeof issued.authTime === 'string' && typeof issued.expiresAt === 'string',
        'customer-owned session issuance');
    }

    const verified = await provider.verifySession(sessionTokenHash, context);
    assert(verified?.subject === expectedSubject, 'persisted session verification');
    assert(await provider.revokeSession(sessionTokenHash, context) === true, 'customer-owned session revocation');
    assert(await provider.verifySession(sessionTokenHash, context) === null, 'revocation survives subsequent lookup');
    sessionRevoked = true;
    process.stdout.write(JSON.stringify({ passed: true, checks }, null, 2) + '\n');
  } finally {
    password = '';
    totpCode = '';
    expectedPasswordHash = '';
    if (sessionTokenHash && provider && !sessionRevoked) {
      try { await provider.revokeSession(sessionTokenHash, context); } catch { process.exitCode = 1; }
    }
    if (typeof provider?.close === 'function') {
      try { await provider.close(); } catch { process.exitCode = 1; }
    }
  }
}

main().catch(error => {
  const safeGuards = new Set([
    'TradeMate authentication conformance is restricted to staging or test.',
    'Explicit authorization for synthetic TradeMate authentication conformance is required.',
    'A reserved synthetic tenant, .invalid email, expected UUID and protected test password are required.',
    'The synthetic account has MFA enabled; inject its current six-digit test TOTP code securely.',
  ]);
  const message = safeGuards.has(error?.message)
    ? error.message
    : 'TradeMate customer authentication conformance failed. Check the synthetic staging fixture and redacted provider diagnostics.';
  process.stderr.write(message + '\n');
  process.exitCode = 1;
});
