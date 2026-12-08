import test from 'node:test';
import assert from 'node:assert/strict';
import { createAwsKmsSigningKeyProvider, createKmsRestClient, createSigningKeyProvider } from '../src/aws-kms-signing-provider.mjs';

function staticTestEnv(overrides = {}) {
  return {
    AWS_ACCESS_KEY_ID: 'ASIA1234567890ABCDEF',
    AWS_SECRET_ACCESS_KEY: 'synthetic-secret-access-key',
    AWS_SESSION_TOKEN: 'synthetic-session-token',
    IDENTITY_KMS_ALLOW_STATIC_CREDENTIALS: 'true',
    ...overrides,
  };
}

test('self-hosted provider factory alias resolves to the managed AWS KMS signer', () => {\n  assert.equal(createSigningKeyProvider, createAwsKmsSigningKeyProvider);\n});\n\ntest('AWS KMS client sends signed requests through the fixed private proxy without signing the proxy host', async () => {
  let call;
  const client = createKmsRestClient({
    region: 'eu-north-1',
    env: staticTestEnv({ IDENTITY_KMS_API_PROXY_URL: 'http://dii-db-egress:8443/kms' }),
    fetchImpl: async (url, options) => {
      call = { url: String(url), options };
      return Response.json({ KeyMetadata: { KeyState: 'Enabled' } });
    },
  });

  const result = await client.send({ operation: 'DescribeKey', input: { KeyId: 'synthetic-key-a' } });
  assert.deepEqual(result, { KeyMetadata: { KeyState: 'Enabled' } });
  assert.equal(call.url, 'http://dii-db-egress:8443/kms');
  assert.equal(call.options.headers.host, undefined);
  assert.equal(call.options.headers['x-amz-target'], 'TrentService.DescribeKey');
  assert.equal(call.options.headers['x-amz-security-token'], 'synthetic-session-token');
  assert.ok(call.options.headers.authorization.includes('/eu-north-1/kms/aws4_request'));
  assert.ok(call.options.headers.authorization.includes('/eu-north-1/kms/aws4_request'));
  assert.deepEqual(JSON.parse(call.options.body), { KeyId: 'synthetic-key-a' });
  client.destroy();
});

test('AWS KMS client rejects any proxy endpoint other than the fixed internal DII route', () => {
  assert.throws(() => createKmsRestClient({
    region: 'eu-north-1',
    env: staticTestEnv({ IDENTITY_KMS_API_PROXY_URL: 'http://attacker.example/kms' }),
    fetchImpl: async () => Response.json({}),
  }), /fixed internal egress endpoint/);
});
