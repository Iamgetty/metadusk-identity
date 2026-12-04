import { createHash, createPrivateKey, createPublicKey, createSign, randomBytes, timingSafeEqual } from 'node:crypto';
import { lstatSync, readFileSync } from 'node:fs';
import { isAbsolute } from 'node:path';

const SUBJECT = 'metadusk-dii-email-relay';
const AUDIENCE = 'sts.amazonaws.com';
const TOKEN_TTL_SECONDS = 120;
const b64 = value => Buffer.from(JSON.stringify(value)).toString('base64url');

function protectedFile(path, label) {
  if (typeof path !== 'string' || !isAbsolute(path)) throw new TypeError(label + ' path must be absolute.');
  const stat = lstatSync(path);
  if (stat.isSymbolicLink() || !stat.isFile() || (stat.mode & 0o077) !== 0) {
    throw new TypeError(label + ' must be a regular owner-only file.');
  }
  return readFileSync(path);
}

export function createAwsWorkloadOidc({ env = process.env, clock = () => Math.floor(Date.now() / 1000) } = {}) {
  const issuerValue = env.IDENTITY_AWS_WORKLOAD_ISSUER;
  if (typeof issuerValue !== 'string') throw new TypeError('IDENTITY_AWS_WORKLOAD_ISSUER is required.');
  const issuerUrl = new URL(issuerValue);
  if (issuerUrl.protocol !== 'https:' || issuerUrl.username || issuerUrl.password || issuerUrl.search || issuerUrl.hash ||
      issuerUrl.pathname.endsWith('/')) throw new TypeError('AWS workload OIDC issuer must be a canonical HTTPS URL without a trailing slash.');
  const issuer = issuerUrl.href;
  const privateBytes = protectedFile(env.IDENTITY_AWS_WORKLOAD_SIGNING_PRIVATE_KEY_FILE, 'AWS workload signing key');
  const privateKey = createPrivateKey(privateBytes);
  privateBytes.fill(0);
  if (privateKey.asymmetricKeyType !== 'ec' || privateKey.asymmetricKeyDetails?.namedCurve !== 'secp384r1') {
    throw new TypeError('AWS workload signing key must use ECDSA P-384.');
  }
  const secretBytes = protectedFile(env.IDENTITY_AWS_WORKLOAD_CLIENT_SECRET_FILE, 'AWS workload client secret');
  const secret = secretBytes.toString('utf8').trim();
  secretBytes.fill(0);
  if (!/^[A-Za-z0-9_-]{43,128}$/.test(secret)) throw new TypeError('AWS workload client secret file is invalid.');
  const publicKey = createPublicKey(privateKey).export({ format: 'jwk' });
  const kid = 'aws-email-' + createHash('sha256')
    .update(Buffer.from(publicKey.x, 'base64url')).update(Buffer.from(publicKey.y, 'base64url'))
    .digest('hex').slice(0, 24);
  const jwk = Object.freeze({
    kty: 'EC', crv: 'P-384', x: publicKey.x, y: publicKey.y,
    use: 'sig', alg: 'ES384', kid,
  });
  const basePath = issuerUrl.pathname.replace(/\/$/, '');
  const discoveryPath = basePath + '/.well-known/openid-configuration';
  const jwksPath = basePath + '/jwks';
  const tokenPath = basePath + '/token';

  function authenticate(authorization) {
    const match = typeof authorization === 'string' ? /^Bearer ([A-Za-z0-9_-]{43,128})$/.exec(authorization) : null;
    if (!match) return false;
    const actual = Buffer.from(match[1]);
    const expected = Buffer.from(secret);
    const valid = actual.length === expected.length && timingSafeEqual(actual, expected);
    actual.fill(0);
    expected.fill(0);
    return valid;
  }

  function signClaims(claims) {
    const input = b64({ alg: 'ES384', typ: 'JWT', kid }) + '.' + b64(claims);
    const signer = createSign('SHA384');
    signer.update(input);
    signer.end();
    const signature = signer.sign({ key: privateKey, dsaEncoding: 'ieee-p1363' });
    try {
      if (signature.length !== 96) throw new Error('AWS workload JWT signature has an invalid length.');
      return input + '.' + signature.toString('base64url');
    } finally {
      signature.fill(0);
    }
  }

  return Object.freeze({
    issuer, discoveryPath, jwksPath, tokenPath,
    metadata() {
      return {
        issuer,
        authorization_endpoint: issuer + '/authorize',
        token_endpoint: issuer + '/token',
        jwks_uri: issuer + '/jwks',
        response_types_supported: ['id_token'],
        subject_types_supported: ['public'],
        id_token_signing_alg_values_supported: ['ES384'],
        grant_types_supported: ['client_credentials'],
        token_endpoint_auth_methods_supported: ['client_secret_post'],
      };
    },
    jwks() { return { keys: [{ ...jwk }] }; },
    issueToken(authorization) {
      if (!authenticate(authorization)) {
        throw Object.assign(new Error('AWS workload client authentication failed.'), { code: 'INVALID_CLIENT', status: 401 });
      }
      const now = clock();
      if (!Number.isSafeInteger(now) || now < 1) throw new Error('AWS workload token clock is invalid.');
      return {
        access_token: signClaims({
          iss: issuer, sub: SUBJECT, aud: AUDIENCE,
          iat: now, exp: now + TOKEN_TTL_SECONDS,
          jti: randomBytes(24).toString('base64url'),
        }),
        token_type: 'Bearer',
        expires_in: TOKEN_TTL_SECONDS,
      };
    },
    healthCheck() { return true; },
  });
}
