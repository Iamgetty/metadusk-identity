import test from 'node:test';
import assert from 'node:assert/strict';
import { createTradeMateDbEgressProxy } from '../deploy/staging/trademate-db-egress-proxy.mjs';

const roleArn = 'arn:aws:iam::661406600284:role/MetaduskDIITradeMateKmsSignerRole';
const issuer = 'https://dii-aws-oidc.trademate.cfd/aws-email-oidc';
function token(overrides = {}) {
  const now = Math.floor(Date.now() / 1000);
  const header = Buffer.from(JSON.stringify({
    alg: 'ES384', typ: 'JWT', kid: 'aws-email-' + 'a'.repeat(24),
  })).toString('base64url');
  const claims = {
    iss: issuer, sub: 'metadusk-dii-identity', aud: 'sts.amazonaws.com',
    iat: now, exp: now + 90, jti: 'synthetic-jti-value-1234567890', ...overrides,
  };
  const payload = Buffer.from(JSON.stringify(claims)).toString('base64url');
  return header + '.' + payload + '.synthetic-signature';
}
async function withProxy(t, fetchImpl, run) {
  const proxy = createTradeMateDbEgressProxy({
    env: {
      AWS_REGION: 'eu-north-1',
      TRADEMATE_RDS_HOST: 'trademate-db.cnoaequa8k6z.eu-north-1.rds.amazonaws.com',
      TRADEMATE_RDS_PORT: '5432',
      TRADEMATE_RDS_PROXY_PORT: '0',
      IDENTITY_KMS_STS_PROXY_PORT: '0',
      DII_EGRESS_BIND_HOST: '127.0.0.1',
      IDENTITY_KMS_WEB_IDENTITY_ROLE_ARN: roleArn,
      IDENTITY_AWS_WORKLOAD_ISSUER: issuer,
    },
    fetchImpl,
  });
  await proxy.listen();
  t.after(() => proxy.close());
  const base = 'http://127.0.0.1:' + proxy.stsServer.address().port;
  await run(base);
}

test('DII egress proxy forwards only the fixed role web-identity request to regional STS', async t => {
  let call;
  await withProxy(t, async (url, options) => {
    call = { url: String(url), options };
    return new Response('<AssumeRoleWithWebIdentityResponse>ok</AssumeRoleWithWebIdentityResponse>', {
      status: 200, headers: { 'content-type': 'text/xml' },
    });
  }, async base => {
    const body = new URLSearchParams({
      Action: 'AssumeRoleWithWebIdentity',
      Version: '2011-06-15',
      RoleArn: roleArn,
      RoleSessionName: 'metadusk-dii-kms-signer',
      DurationSeconds: '900',
      WebIdentityToken: token(),
    });
    const response = await fetch(base + '/sts/AssumeRoleWithWebIdentity', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });
    assert.equal(response.status, 200);
    assert.match(await response.text(), /AssumeRoleWithWebIdentityResponse/);
    assert.equal(call.url, 'https://sts.eu-north-1.amazonaws.com/');
    assert.equal(call.options.redirect, 'error');
    assert.equal(new URLSearchParams(call.options.body).get('RoleArn'), roleArn);
  });
});

test('DII egress proxy rejects other subjects, roles, duplicate parameters and open-proxy paths', async t => {
  let calls = 0;
  await withProxy(t, async () => { calls += 1; return new Response('unexpected', { status: 200 }); }, async base => {
    const wrongSubject = new URLSearchParams({
      Action: 'AssumeRoleWithWebIdentity', Version: '2011-06-15', RoleArn: roleArn,
      RoleSessionName: 'metadusk-dii-kms-signer', DurationSeconds: '900',
      WebIdentityToken: token({ sub: 'metadusk-dii-email-relay' }),
    });
    const deniedSubject = await fetch(base + '/sts/AssumeRoleWithWebIdentity', {
      method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: wrongSubject.toString(),
    });
    assert.equal(deniedSubject.status, 403);

    const wrongRole = new URLSearchParams({
      Action: 'AssumeRoleWithWebIdentity', Version: '2011-06-15', RoleArn: 'arn:aws:iam::661406600284:role/Other',
      RoleSessionName: 'metadusk-dii-kms-signer', DurationSeconds: '900', WebIdentityToken: token(),
    });
    const deniedRole = await fetch(base + '/sts/AssumeRoleWithWebIdentity', {
      method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: wrongRole.toString(),
    });
    assert.equal(deniedRole.status, 400);

    const duplicate = wrongRole.toString() + '&Action=AssumeRoleWithWebIdentity';
    const deniedDuplicate = await fetch(base + '/sts/AssumeRoleWithWebIdentity', {
      method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: duplicate,
    });
    assert.equal(deniedDuplicate.status, 400);

    const openProxy = await fetch(base + '/fetch?url=https://example.com');
    assert.equal(openProxy.status, 404);
    assert.equal(calls, 0);
  });
});

test('DII egress proxy exposes a minimal liveness endpoint and rejects invalid region configuration', async t => {
  await withProxy(t, async () => new Response('unused'), async base => {
    const response = await fetch(base + '/live');
    assert.equal(response.status, 200);
    assert.equal(await response.text(), 'ok');
  });
  assert.throws(() => createTradeMateDbEgressProxy({
    env: {
      AWS_REGION: 'us-east-1.evil',
      TRADEMATE_RDS_HOST: 'trademate-db.cnoaequa8k6z.eu-north-1.rds.amazonaws.com',
      IDENTITY_KMS_WEB_IDENTITY_ROLE_ARN: roleArn,
      IDENTITY_AWS_WORKLOAD_ISSUER: issuer,
    },
  }), /database destination is invalid/);
});
