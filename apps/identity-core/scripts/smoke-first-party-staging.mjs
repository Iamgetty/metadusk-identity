import { createHmac, randomBytes } from 'node:crypto';

const identityBase = process.env.DII_STAGING_BASE_URL ?? 'http://identity:8788';
const mailpitBase = process.env.DII_STAGING_MAILPIT_URL ?? 'http://mailpit:8025';
const email = 'dii-staging-' + Date.now() + '-' + randomBytes(4).toString('hex') + '@example.test';
let password = randomBytes(24).toString('base64url') + 'Aa1!';
let phase = 'registration';

async function request(base, path, { method = 'GET', body, token } = {}) {
  const response = await fetch(base + path, {
    method,
    headers: {
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      ...(token ? { authorization: 'Bearer ' + token } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(10000),
  });
  let payload = {};
  try { payload = await response.json(); } catch { /* empty response */ }
  return { status: response.status, payload };
}


function decodeBase32(value) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = 0;
  let buffer = 0;
  const bytes = [];
  for (const char of value.toUpperCase().replace(/=+$/g, '')) {
    const index = alphabet.indexOf(char);
    if (index < 0) throw new Error('MFA_SECRET_INVALID');
    buffer = (buffer << 5) | index;
    bits += 5;
    if (bits >= 8) {
      bytes.push((buffer >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

function totp(secret, timestamp = Date.now()) {
  const key = decodeBase32(secret);
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(timestamp / 30000)));
  const digest = createHmac('sha1', key).update(counter).digest();
  const offset = digest[digest.length - 1] & 0x0f;
  const binary = ((digest[offset] & 0x7f) << 24) |
    ((digest[offset + 1] & 0xff) << 16) |
    ((digest[offset + 2] & 0xff) << 8) |
    (digest[offset + 3] & 0xff);
  key.fill(0);
  counter.fill(0);
  digest.fill(0);
  return String(binary % 1_000_000).padStart(6, '0');
}

async function waitForNextTotpWindow() {
  const remaining = 30000 - (Date.now() % 30000) + 150;
  await new Promise(resolve => setTimeout(resolve, remaining));
}

async function waitForEmail(subjectPart) {
  for (let attempt = 0; attempt < 30; attempt += 1) {
    const { status, payload } = await request(mailpitBase, '/api/v1/messages');
    if (status !== 200) throw new Error('MAILPIT_HTTP_' + status);
    const messages = payload.messages ?? [];
    const message = messages.find(item =>
      JSON.stringify(item).includes(email) &&
      String(item.Subject ?? item.subject ?? '').includes(subjectPart)
    );
    if (message) {
      const id = message.ID ?? message.id;
      if (!id) throw new Error('MAILPIT_MESSAGE_ID_MISSING');
      const detail = await request(mailpitBase, '/api/v1/message/' + encodeURIComponent(id));
      if (detail.status !== 200) throw new Error('MAILPIT_DETAIL_HTTP_' + detail.status);
      const text = Object.entries(detail.payload)
        .filter(([key, value]) => /^(text|html|body)$/i.test(key) && typeof value === 'string')
        .map(([, value]) => value).join('\n');
      const match = /Staging verification token:\s*([A-Za-z0-9_-]{40,128})/.exec(text);
      if (match) return match[1];
    }
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  throw new Error('STAGING_EMAIL_NOT_RECEIVED');
}

function requireStatus(result, expected) {
  if (result.status !== expected) throw new Error('HTTP_' + result.status + '_EXPECTED_' + expected + '_' + (result.payload?.error?.code ?? 'NO_ERROR_CODE'));
  return result.payload;
}

try {
  let result = await request(identityBase, '/v1/identities', {
    method: 'POST', body: { email, displayName: 'DII Staging Smoke', password },
  });
  const created = requireStatus(result, 201);
  if (created.emailVerification?.status !== 'sent') throw new Error('VERIFICATION_EMAIL_NOT_SENT');

  phase = 'email verification';
  const verificationToken = await waitForEmail('Verify your Metadusk Identity email');
  requireStatus(await request(identityBase, '/v1/email-verification/complete', {
    method: 'POST', body: { token: verificationToken },
  }), 200);

  phase = 'initial login';
  let login = requireStatus(await request(identityBase, '/v1/sessions', {
    method: 'POST', body: { email, password },
  }), 201);
  const sessionToken = login.session?.token;
  if (typeof sessionToken !== 'string' || sessionToken.length < 40) throw new Error('SESSION_TOKEN_INVALID');
  requireStatus(await request(identityBase, '/v1/identities/me', { token: sessionToken }), 200);

  phase = 'password recovery';
  requireStatus(await request(identityBase, '/v1/account-recovery/requests', {
    method: 'POST', body: { email },
  }), 202);
  const resetToken = await waitForEmail('Reset your Metadusk Identity password');
  const replacementPassword = randomBytes(24).toString('base64url') + 'Bb2!';
  requireStatus(await request(identityBase, '/v1/account-recovery/complete', {
    method: 'POST', body: { token: resetToken, newPassword: replacementPassword },
  }), 200);

  phase = 're-login after password recovery';
  login = requireStatus(await request(identityBase, '/v1/sessions', {
    method: 'POST', body: { email, password: replacementPassword },
  }), 201);
  if (typeof login.session?.token !== 'string') throw new Error('RECOVERY_LOGIN_FAILED');

  phase = 'MFA enrollment';
  const enrollment = requireStatus(await request(identityBase, '/v1/mfa/enrollments', {
    method: 'POST', body: { method: 'totp' }, token: login.session.token,
  }), 201);
  const provisioning = new URL(enrollment.provisioningUri);
  const secret = provisioning.searchParams.get('secret');
  if (!secret || typeof enrollment.challengeId !== 'string') throw new Error('MFA_PROVISIONING_INVALID');
  requireStatus(await request(identityBase, '/v1/mfa/enrollments/confirm', {
    method: 'POST', body: { challengeId: enrollment.challengeId, response: totp(secret) }, token: login.session.token,
  }), 200);

  phase = 'account deletion grace period';
  await waitForNextTotpWindow();
  const deletion = requireStatus(await request(identityBase, '/v1/account-deletion/requests', {
    method: 'POST', body: { confirmation: 'DELETE MY ACCOUNT', mfaCode: totp(secret) }, token: login.session.token,
  }), 202);
  if (!deletion.deletion) throw new Error('DELETION_REQUEST_NOT_RECORDED');

  phase = 'account deletion cancellation';
  await waitForNextTotpWindow();
  const cancelled = requireStatus(await request(identityBase, '/v1/account-deletion/cancel', {
    method: 'POST', body: { email, password: replacementPassword, mfaCode: totp(secret) },
  }), 200);
  if (cancelled.identity?.status !== 'active' || typeof cancelled.session?.token !== 'string') {
    throw new Error('DELETION_CANCELLATION_NOT_RESTORED');
  }
  requireStatus(await request(identityBase, '/v1/identities/me', { token: cancelled.session.token }), 200);
  process.stdout.write('DII staging smoke passed: registration, email verification, login, password recovery, MFA enrollment, 30-day deletion request and cancellation.\\n');
} catch (error) {
  process.stderr.write('DII staging smoke failed at ' + phase + ' (' + (error.code || error.message || 'UNKNOWN').slice(0, 80) + ').\n');
  process.exitCode = 1;
} finally {
  password = '';
}
