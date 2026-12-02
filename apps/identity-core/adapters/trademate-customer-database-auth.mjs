import { createDecipheriv, createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';

const SESSION_TTL_SECONDS = 7 * 24 * 60 * 60;
const HEX_64 = /^[0-9a-f]{64}$/i;
const HEX = /^[0-9a-f]+$/i;
const CUSTOMER_AUTH_FUNCTIONS = Object.freeze([
  'resolve_password_login_credentials',
  'resolve_customer_identity',
  'issue_customer_identity_password_login_session',
  'resolve_customer_identity_session',
  'logout_presented_session',
  'issue_customer_identity_totp_challenge',
  'resolve_totp_login_challenge',
  'record_totp_login_failure',
  'complete_customer_identity_totp_login',
]);

function digest(value) {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

export function decryptTradeMateTotpSecret(encrypted, key) {
  if (!Buffer.isBuffer(key) || key.length !== 32) throw new Error('Invalid TOTP encryption key.');
  if (typeof encrypted !== 'string' || encrypted.length > 4096) throw new Error('Invalid encrypted TOTP secret.');
  const parts = encrypted.split(':');
  if (parts.length !== 3 || !/^[0-9a-f]{24}$/i.test(parts[0]) ||
      !/^[0-9a-f]{32}$/i.test(parts[1]) || !HEX.test(parts[2]) || parts[2].length % 2 !== 0) {
    throw new Error('Invalid encrypted TOTP secret.');
  }
  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(parts[0], 'hex'), { authTagLength: 16 });
  decipher.setAuthTag(Buffer.from(parts[1], 'hex'));
  return Buffer.concat([decipher.update(Buffer.from(parts[2], 'hex')), decipher.final()]);
}

function base32Decode(input) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = 0;
  let value = 0;
  const output = [];
  const normalized = input.replace(/=+$/g, '').toUpperCase();
  if (!normalized || normalized.length > 256 || !/^[A-Z2-7]+$/.test(normalized)) throw new Error('Invalid TOTP secret.');
  for (const character of normalized) {
    const index = alphabet.indexOf(character);
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      output.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(output);
}

export function verifyTradeMateTotp(secret, code, now = Date.now()) {
  if (typeof code !== 'string' || !/^\d{6}$/.test(code)) return null;
  const key = base32Decode(secret);
  const counter = Math.floor(now / 30000);
  for (let offset = -1; offset <= 1; offset += 1) {
    const matchedCounter = counter + offset;
    if (matchedCounter < 0) continue;
    const message = Buffer.alloc(8);
    message.writeBigUInt64BE(BigInt(matchedCounter));
    const hmac = createHmac('sha1', key).update(message).digest();
    const position = hmac[hmac.length - 1] & 15;
    const binary = ((hmac[position] & 127) << 24) |
      ((hmac[position + 1] & 255) << 16) |
      ((hmac[position + 2] & 255) << 8) |
      (hmac[position + 3] & 255);
    const expected = Buffer.from(String(binary % 1_000_000).padStart(6, '0'));
    const supplied = Buffer.from(code);
    if (timingSafeEqual(expected, supplied)) return matchedCounter;
  }
  return null;
}

function iso(value) {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function identityRecord(row) {
  if (!row) return null;
  return {
    subject: String(row.subject),
    email: row.email,
    displayName: row.display_name ?? null,
    status: row.account_status,
  };
}

/**
 * TradeMate's customer-owned PostgreSQL adapter for Metadusk Identity.
 *
 * Requires the reviewed 063_customer_identity_authentication_adapter.sql
 * migration, a customer-provisioned trademate_identity_login principal, and
 * membership in the restricted NOLOGIN trademate_identity capability role.
 * No application tables are queried directly; this adapter invokes narrowly
 * scoped SECURITY DEFINER functions only.
 */
export async function createCustomerDatabaseAuthenticationProvider({ tenantId, env = process.env, poolFactory, readFileImpl = readFile } = {}) {
  if (typeof tenantId !== 'string' || !tenantId) throw new TypeError('tenantId is required.');
  const connectionString = env.TRADEMATE_IDENTITY_DATABASE_URL;
  const caPath = env.TRADEMATE_IDENTITY_PGSSLROOTCERT;
  const encryptionKeyHex = env.IDENTITY_CUSTOMER_TOTP_ENCRYPTION_KEY;
  if (typeof connectionString !== 'string' || !connectionString.startsWith('postgres')) {
    throw new TypeError('TRADEMATE_IDENTITY_DATABASE_URL must be a customer-owned PostgreSQL connection URL.');
  }
  if (env.TRADEMATE_IDENTITY_PGSSLMODE !== 'verify-full' || typeof caPath !== 'string' || !caPath.startsWith('/')) {
    throw new TypeError('TradeMate customer authentication requires TLS verify-full and an absolute customer CA certificate path.');
  }
  if (typeof encryptionKeyHex !== 'string' || !HEX_64.test(encryptionKeyHex)) {
    throw new TypeError("IDENTITY_CUSTOMER_TOTP_ENCRYPTION_KEY must be the customer 32-byte hexadecimal TOTP encryption key.");
  }
  const ca = await readFileImpl(caPath, 'utf8');
  if (!ca.includes('-----BEGIN CERTIFICATE-----')) throw new TypeError('TradeMate customer database CA certificate is invalid.');
  const encryptionKey = Buffer.from(encryptionKeyHex, 'hex');
  const createPool = poolFactory ?? (async options => {
    const { Pool } = await import('pg');
    return new Pool(options);
  });
  const pool = await createPool({
    connectionString,
    ssl: { rejectUnauthorized: true, ca },
    max: 5,
    connectionTimeoutMillis: 5000,
    idleTimeoutMillis: 30000,
    application_name: 'metadusk-identity-customer-adapter',
    options: '-c role=trademate_identity',
  });

  const provider = {
    contractVersion: '1.0.0',
    sessionTtlSeconds: SESSION_TTL_SECONDS,

    async findCredentialByEmail(email, context) {
      if (context?.tenantId !== tenantId) throw new Error('Tenant context mismatch.');
      const result = await pool.query(
        'SELECT user_id, email, display_name, account_status, email_verified_at, password_hash FROM trademate_private.resolve_password_login_credentials($1)',
        [email],
      );
      if (!result.rowCount) return null;
      const credential = result.rows[0];
      const policy = await pool.query(
        'SELECT email_verified, mfa_enabled FROM trademate_private.resolve_customer_identity($1)',
        [credential.user_id],
      );
      if (!policy.rowCount) return null;
      return {
        subject: String(credential.user_id),
        email: credential.email,
        displayName: credential.display_name,
        status: credential.account_status,
        emailVerified: policy.rows[0].email_verified === true,
        mfaEnabled: policy.rows[0].mfa_enabled === true,
        passwordHash: credential.password_hash,
      };
    },

    async createSession(input, context) {
      if (context?.tenantId !== tenantId) throw new Error('Tenant context mismatch.');
      const issued = await pool.query(
        'SELECT trademate_private.issue_customer_identity_password_login_session($1, $2, $3, $4, $5, $6) AS session_id',
        [input.subject, input.expectedPasswordHash, input.tokenHash, input.expiresAt, input.request?.ipAddress ?? null, input.request?.userAgent ?? null],
      );
      if (!issued.rows[0]?.session_id) return false;
      try {
        const session = await pool.query(
          'SELECT subject, auth_time, expires_at FROM trademate_private.resolve_customer_identity_session($1)',
          [input.tokenHash],
        );
        if (!session.rowCount) {
          await pool.query('SELECT * FROM trademate_private.logout_presented_session($1)', [input.tokenHash]);
          return false;
        }
        return { authTime: iso(session.rows[0].auth_time), expiresAt: iso(session.rows[0].expires_at) };
      } catch (error) {
        await pool.query('SELECT * FROM trademate_private.logout_presented_session($1)', [input.tokenHash]).catch(() => undefined);
        throw error;
      }
    },

    async createMfaLoginChallenge(input, context) {
      if (context?.tenantId !== tenantId) throw new Error('Tenant context mismatch.');
      const result = await pool.query(
        'SELECT challenge_expires_at FROM trademate_private.issue_customer_identity_totp_challenge($1, $2, $3)',
        [input.subject, input.expectedPasswordHash, input.challengeTokenHash],
      );
      if (!result.rowCount) return false;
      return { expiresAt: iso(result.rows[0].challenge_expires_at) };
    },

    async completeMfaLogin(input, context) {
      if (context?.tenantId !== tenantId) throw new Error('Tenant context mismatch.');
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const challenge = await client.query(
          'SELECT challenge_user_id, challenge_attempts, encrypted_totp_secret, last_totp_counter FROM trademate_private.resolve_totp_login_challenge($1)',
          [input.challengeTokenHash],
        );
        if (!challenge.rowCount) {
          await client.query('COMMIT');
          return null;
        }
        let matchedCounter = null;
        try {
          const secretBuffer = decryptTradeMateTotpSecret(challenge.rows[0].encrypted_totp_secret, encryptionKey);
          try { matchedCounter = verifyTradeMateTotp(secretBuffer.toString('utf8'), input.code); }
          finally { secretBuffer.fill(0); }
        } catch {
          matchedCounter = null;
        }
        const lastCounter = challenge.rows[0].last_totp_counter == null ? null : BigInt(challenge.rows[0].last_totp_counter);
        if (matchedCounter === null || (lastCounter !== null && BigInt(matchedCounter) <= lastCounter)) {
          await client.query('SELECT trademate_private.record_totp_login_failure($1)', [input.challengeTokenHash]);
          await client.query('COMMIT');
          return null;
        }
        const completed = await client.query(
          'SELECT verified_user_id FROM trademate_private.complete_customer_identity_totp_login($1, $2, $3, $4, $5, $6)',
          [input.challengeTokenHash, matchedCounter, input.sessionTokenHash, input.requestedExpiresAt, input.request?.ipAddress ?? null, input.request?.userAgent ?? null],
        );
        if (!completed.rowCount) {
          await client.query('SELECT trademate_private.record_totp_login_failure($1)', [input.challengeTokenHash]);
          await client.query('COMMIT');
          return null;
        }
        const session = await client.query(
          'SELECT subject, auth_time, expires_at FROM trademate_private.resolve_customer_identity_session($1)',
          [input.sessionTokenHash],
        );
        if (!session.rowCount) throw new Error('Committed customer session could not be resolved.');
        await client.query('COMMIT');
        return {
          subject: String(session.rows[0].subject),
          authTime: iso(session.rows[0].auth_time),
          expiresAt: iso(session.rows[0].expires_at),
        };
      } catch (error) {
        await client.query('ROLLBACK').catch(() => undefined);
        throw error;
      } finally {
        client.release();
      }
    },

    async verifySession(tokenHash, context) {
      if (context?.tenantId !== tenantId || !HEX_64.test(tokenHash)) return null;
      const result = await pool.query(
        'SELECT subject, auth_time, expires_at FROM trademate_private.resolve_customer_identity_session($1)',
        [tokenHash],
      );
      if (!result.rowCount) return null;
      return { subject: String(result.rows[0].subject), authTime: iso(result.rows[0].auth_time), expiresAt: iso(result.rows[0].expires_at) };
    },

    async revokeSession(tokenHash, context) {
      if (context?.tenantId !== tenantId || !HEX_64.test(tokenHash)) return false;
      const result = await pool.query('SELECT logged_out_user_id FROM trademate_private.logout_presented_session($1)', [tokenHash]);
      return result.rowCount > 0;
    },

    async getIdentity(subject, context) {
      if (context?.tenantId !== tenantId) throw new Error('Tenant context mismatch.');
      const result = await pool.query('SELECT subject, email, display_name, account_status FROM trademate_private.resolve_customer_identity($1)', [subject]);
      return result.rowCount ? identityRecord(result.rows[0]) : null;
    },

    async healthCheck(context) {
      if (context?.tenantId !== tenantId || encryptionKey.length !== 32) return false;
      const requiredFunctions = CUSTOMER_AUTH_FUNCTIONS;
      const result = await pool.query(
        `SELECT current_user = 'trademate_identity' AND NOT EXISTS (
           SELECT 1
             FROM unnest($1::text[]) AS required(function_name)
            WHERE NOT EXISTS (
              SELECT 1
                FROM pg_proc p
                JOIN pg_namespace n ON n.oid = p.pronamespace
               WHERE n.nspname = 'trademate_private'
                 AND p.proname = required.function_name
                 AND has_function_privilege(current_user, p.oid, 'EXECUTE')
            )
         ) AS healthy`,
        [requiredFunctions],
      );
      return result.rows[0]?.healthy === true;
    },

    async close() {
      encryptionKey.fill(0);
      await pool.end();
    },
  };

  return Object.freeze(provider);
}
