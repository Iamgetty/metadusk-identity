import { createHash, createHmac } from 'node:crypto';

const sha256 = value => createHash('sha256').update(value).digest('hex');
const hmac = (key, value) => createHmac('sha256', key).update(value).digest();

function credentialsFrom(env) {
  const accessKeyId = env.AWS_ACCESS_KEY_ID;
  const secretAccessKey = env.AWS_SECRET_ACCESS_KEY;
  const sessionToken = env.AWS_SESSION_TOKEN;
  if (!accessKeyId || !secretAccessKey) {
    throw new Error('AWS SES credentials are not configured.');
  }
  return { accessKeyId, secretAccessKey, sessionToken };
}

function signedHeaders({ method, url, body, region, credentials, now }) {
  const amzDate = now.toISOString().replace(/[:-]|\\.\\d{3}/g, '');
  const date = amzDate.slice(0, 8);
  const host = url.host;
  const payloadHash = sha256(body);
  const headers = {
    'content-type': 'application/json',
    host,
    'x-amz-date': amzDate,
    'x-amz-content-sha256': payloadHash,
  };
  if (credentials.sessionToken) headers['x-amz-security-token'] = credentials.sessionToken;
  const names = Object.keys(headers).sort();
  const canonicalHeaders = names.map(name => name + ':' + headers[name].trim() + '\n').join('');
  const signedNames = names.join(';');
  const canonicalRequest = [
    method, url.pathname, url.search.slice(1), canonicalHeaders, signedNames, payloadHash,
  ].join('\n');
  const scope = date + '/' + region + '/ses/aws4_request';
  const stringToSign = [
    'AWS4-HMAC-SHA256', amzDate, scope, sha256(canonicalRequest),
  ].join('\n');
  const dateKey = hmac(Buffer.from('AWS4' + credentials.secretAccessKey), date);
  const regionKey = hmac(dateKey, region);
  const serviceKey = hmac(regionKey, 'ses');
  const signingKey = hmac(serviceKey, 'aws4_request');
  const signature = createHmac('sha256', signingKey).update(stringToSign).digest('hex');
  headers.authorization = 'AWS4-HMAC-SHA256 Credential=' + credentials.accessKeyId + '/' +
    scope + ', SignedHeaders=' + signedNames + ', Signature=' + signature;
  return headers;
}

function validEmail(value) {
  return typeof value === 'string' && value.length <= 254 &&
    /^[A-Za-z0-9.!#$%&'*+/=?^`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?\\.[A-Za-z]{2,}$/.test(value);
}

function safeText(value, fallback) {
  return String(value ?? fallback).replace(/[\\r\\n\\u0000-\\u001f\\u007f]/g, ' ').slice(0, 180);
}

/**
 * AWS SES v2 email delivery adapter. Uses IAM credentials and SigV4; no SMTP
 * password, third-party SDK, local mail sink, or persisted delivery state.
 */
export function createEmailDeliveryProvider({ env = process.env, fetchImpl = globalThis.fetch, clock = () => new Date() } = {}) {
  const region = env.AWS_REGION ?? env.AWS_DEFAULT_REGION;
  const from = env.IDENTITY_EMAIL_FROM;
  const appName = env.IDENTITY_EMAIL_BRAND ?? 'Metadusk Identity';
  if (typeof region !== 'string' || !/^[a-z]{2}(?:-gov)?-[a-z]+-\\d$/.test(region)) {
    throw new TypeError('A valid AWS_REGION is required for SES delivery.');
  }
  if (!validEmail(from)) throw new TypeError('IDENTITY_EMAIL_FROM must be a valid verified sender address.');
  if (typeof fetchImpl !== 'function') throw new TypeError('A fetch implementation is required.');
  const endpoint = new URL('https://email.' + region + '.amazonaws.com');
  const sendRequest = async ({ method = 'POST', path, payload = {} }) => {
    const credentials = credentialsFrom(env);
    const body = method === 'GET' ? '' : JSON.stringify(payload);
    const url = new URL(path, endpoint);
    const headers = signedHeaders({ method, url, body, region, credentials, now: clock() });
    const response = await fetchImpl(url, {
      method, headers, body: method === 'GET' ? undefined : body,
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) {
      // Never include provider response bodies or credential-bearing request data.
      throw new Error('AWS SES request failed with HTTP ' + response.status + '.');
    }
    return response.status === 204 ? {} : response.json();
  };
  const send = async (payload, purpose) => {
    if (!payload || !validEmail(payload.email) ||
        typeof payload.token !== 'string' || !/^[A-Za-z0-9_-]{40,256}$/.test(payload.token)) {
      throw new TypeError('A valid recipient and opaque account-security token are required.');
    }
    const reset = purpose === 'password_reset';
    const subject = reset ? 'Reset your Metadusk Identity password' : 'Verify your Metadusk Identity email';
    const greeting = safeText(payload.displayName, 'there');
    const expiry = safeText(payload.expiresAt, 'the stated expiry');
    const text = [
      'Hello ' + greeting + ',',
      '',
      reset ? 'A password reset was requested for your Metadusk Identity account.' :
        'Verify the email address associated with your Metadusk Identity account.',
      '',
      'Your one-time security token is: ' + payload.token,
      'Expires: ' + expiry,
      '',
      'If you did not request this, you can ignore this message.',
      'Metadusk Identity',
    ].join('\\n');
    return sendRequest({
      path: '/v2/email/outbound-emails',
      payload: {
        FromEmailAddress: from,
        Destination: { ToAddresses: [payload.email] },
        Content: { Simple: {
          Subject: { Data: subject, Charset: 'UTF-8' },
          Body: { Text: { Data: text, Charset: 'UTF-8' } },
        } },
        EmailTags: [{ Name: 'service', Value: 'metadusk-identity' }, { Name: 'purpose', Value: purpose }],
      },
    });
  };
  return Object.freeze({
    sendPasswordReset: payload => send(payload, 'password_reset'),
    sendEmailVerification: payload => send(payload, 'email_verification'),
    async healthCheck() {
      try {
        await sendRequest({ method: 'GET', path: '/v2/email/account' });
        return true;
      } catch {
        return false;
      }
    },
  });
}
