import assert from 'node:assert/strict';
import test from 'node:test';
import { buildResolverRequestTarget, isPublicResolverAddress, PinnedHttpsResolverTransport } from './pinned-https-resolver-transport.js';

test('rejects private, loopback, link-local and special-use IPv4 destinations', () => {
  for (const address of ['127.0.0.1', '10.0.0.1', '172.16.0.1', '192.168.1.1', '192.31.196.1', '192.52.193.1', '192.175.48.1', '169.254.169.254', '100.64.0.1', '198.18.0.1', '224.0.0.1']) {
    assert.equal(isPublicResolverAddress(address, 4), false, address);
  }
  assert.equal(isPublicResolverAddress('8.8.8.8', 4), true);
});

test('accepts global IPv6 and rejects private or special-use IPv6', () => {
  assert.equal(isPublicResolverAddress('2606:4700:4700::1111', 6), true);
  for (const address of ['::1', 'fc00::1', 'fd00::1', 'fe80::1', 'ff02::1', '2001:db8::1', '2001:0db8:0000:0000:0000:0000:0000:0001', '2001:0000::1', '2002::1', '3fff::1', '::ffff:127.0.0.1']) {
    assert.equal(isPublicResolverAddress(address, 6), false, address);
  }
});

test('rejects a DNS answer set containing any non-public address before connecting', async () => {
  const transport = new PinnedHttpsResolverTransport(
    ['https://resolver.customer.example/v1/mts/source'],
    { lookup: async () => [
      { address: '8.8.8.8', family: 4 },
      { address: '10.0.0.5', family: 4 },
    ] },
  );
  await assert.rejects(
    transport.post(new URL('https://resolver.customer.example/v1/mts/source'), new Uint8Array([1]), new AbortController().signal),
    /not permitted/,
  );
});

test('requires an exact provisioned endpoint and never follows a caller-selected host', async () => {
  const transport = new PinnedHttpsResolverTransport(
    ['https://resolver.customer.example/v1/mts/source'],
    { lookup: async () => [{ address: '8.8.8.8', family: 4 }] },
  );
  await assert.rejects(
    transport.post(new URL('https://attacker.example/v1/mts/source'), new Uint8Array([1]), new AbortController().signal),
  );
});


test('allows only the exact provisioned HTTPS endpoint including its query string', async () => {
  const endpoint = 'https://api.withpersona.com/api/v1/workflow-versions?filter%5Bworkflow-id%5D=wfl_TestWorkflow123';
  let lookupCalled = false;
  const transport = new PinnedHttpsResolverTransport(
    [endpoint],
    { lookup: async () => {
      lookupCalled = true;
      throw new Error('stop before network connection');
    } },
  );
  await assert.rejects(
    transport.getWithHeaders(new URL(endpoint + '&unexpected=1'), new AbortController().signal, {}),
  );
  assert.equal(lookupCalled, false, 'altered query must fail before DNS');
  await assert.rejects(
    transport.getWithHeaders(new URL(endpoint), new AbortController().signal, {}),
    /stop before network connection/,
  );
  assert.equal(lookupCalled, true, 'the exact allowlisted query may proceed to DNS');
});

test('rejects unsafe Persona request headers before DNS resolution', async () => {
  let lookupCalled = false;
  const endpoint = 'https://api.withpersona.com/api/v1/workflows/wfl_TestWorkflow123/trigger';
  const transport = new PinnedHttpsResolverTransport([endpoint], {
    lookup: async () => { lookupCalled = true; return [{ address: '8.8.8.8', family: 4 }]; },
  });
  await assert.rejects(
    transport.postWithHeaders(new URL(endpoint), new Uint8Array([1]), new AbortController().signal, {
      host: 'attacker.example',
    }),
  );
  assert.equal(lookupCalled, false);
});

test('preserves query strings in exact resolver request targets for POST and GET', () => {
  const url = new URL('https://resolver.customer.example/v1/mts/source?tenant=alpha&version=2');
  assert.equal(buildResolverRequestTarget(url), '/v1/mts/source?tenant=alpha&version=2');
});
