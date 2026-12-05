import test from 'node:test';
import assert from 'node:assert/strict';
import { executeProviderCheck, ProviderExecutionError } from '../dist/provider-execution.js';
import { ProviderEvidenceValidationError } from '../dist/provider-adapter.js';

const request = {
  kind: 'government_id',
  countryCode: 'NG',
  subject: { reference: 'customer-ref-123', type: 'individual' },
  consent: { captured: true, capturedAt: '2026-11-28T10:00:00.000Z', noticeVersion: '2026-01' },
};
const context = {
  tenantId: 'tenant-1',
  verificationId: 'verification-1',
  policyVersion: 'ng-kyc-1',
  requestedAt: '2026-11-28T10:00:00.000Z',
};
const validResult = {
  check: 'government_id',
  outcome: 'verified',
  reasonCodes: ['DOCUMENT_VALID'],
  checkedAt: '2026-11-28T10:00:01.000Z',
  source: { provider: 'mock-ng-id' },
};
function mockAdapter(verify = async () => structuredClone(validResult)) {
  return {
    key: 'mock-ng-id',
    capabilities: { countryCodes: ['NG'], verificationKinds: ['government_id'] },
    validateEvidence: async () => {},
    verify,
  };
}

test('executes a compatible provider and returns only normalized allowlisted fields', async () => {
  const adapter = mockAdapter(async () => ({ ...structuredClone(validResult), rawPayload: { nationalId: 'must-not-escape' } }));
  const result = await executeProviderCheck(adapter, request, context);
  assert.deepEqual(result, {
    check: 'government_id', outcome: 'verified', reasonCodes: ['DOCUMENT_VALID'],
    checkedAt: '2026-11-28T10:00:01.000Z', source: { provider: 'metadusk-identity' },
  });
  assert.equal('reference' in result.source, false);
  assert.equal(JSON.stringify(result).includes('mock-ng-id'), false);
  assert.equal('rawPayload' in result, false);
});

test('does not call an adapter that lacks country or check capability', async () => {
  let called = false;
  const adapter = mockAdapter(async () => { called = true; return validResult; });
  await assert.rejects(
    executeProviderCheck({ ...adapter, capabilities: { countryCodes: ['GH'], verificationKinds: ['government_id'] } }, request, context),
    /not approved/,
  );
  assert.equal(called, false);
});

test('rejects mismatched checks, provider identity, invalid outcomes and non-canonical reason codes', async () => {
  for (const result of [
    { ...structuredClone(validResult), check: 'face_match' },
    { ...structuredClone(validResult), source: { provider: 'unexpected-provider' } },
    { ...structuredClone(validResult), outcome: 'maybe' },
    { ...structuredClone(validResult), reasonCodes: ['national-id:123456'] },
    { ...structuredClone(validResult), reasonCodes: ['NIN_12345678901'] },
    { ...structuredClone(validResult), checkedAt: 'not-a-date' },
    { ...structuredClone(validResult), reasonCodes: Array(33).fill('DOCUMENT_VALID') },
  ]) {
    await assert.rejects(executeProviderCheck(mockAdapter(async () => result), request, context), ProviderExecutionError);
  }
});

test('provider exceptions are replaced with a generic error without leaking details', async () => {
  await assert.rejects(
    executeProviderCheck(mockAdapter(async () => { throw new Error('secret=provider-password'); }), request, context),
    (error) => error instanceof ProviderExecutionError && !error.message.includes('provider-password'),
  );
});


test('best-effort scrubs adapter-owned raw response graphs and binary buffers', async () => {
  const binaryEvidence = new Uint8Array([9, 8, 7, 6]);
  const retainedResponse = {
    ...structuredClone(validResult),
    rawPayload: {
      nationalIdentifier: 'sensitive-national-identifier',
      nested: { providerToken: 'provider-secret-token' },
      binaryEvidence,
    },
  };
  const result = await executeProviderCheck(mockAdapter(async () => retainedResponse), request, context);

  assert.equal(result.outcome, 'verified');
  assert.equal(result.reasonCodes[0], 'DOCUMENT_VALID');
  assert.equal(retainedResponse.rawPayload.nationalIdentifier, '');
  assert.equal(retainedResponse.rawPayload.nested.providerToken, '');
  assert.deepEqual([...binaryEvidence], [0, 0, 0, 0]);
  assert.equal(retainedResponse.source.provider, '');
});

test('scrubs provider strings nested in mixed arrays before returning', async () => {
  const writes = [];
  const mixed = new Proxy(['array-secret-one', { nested: 'array-secret-two' }, 'array-secret-three'], {
    set(target, property, value, receiver) {
      if (/^\d+$/.test(String(property))) writes.push([String(property), value]);
      return Reflect.set(target, property, value, receiver);
    },
  });
  const retainedResponse = {
    ...structuredClone(validResult),
    rawPayload: { mixed },
  };
  const result = await executeProviderCheck(mockAdapter(async () => retainedResponse), request, context);
  assert.equal(result.outcome, 'verified');
  assert.deepEqual(writes, [['0', ''], ['2', '']]);
  assert.deepEqual(retainedResponse.rawPayload.mixed, []);
});

test('best-effort scrubs invalid provider output before returning a generic failure', async () => {
  const retainedResponse = {
    ...structuredClone(validResult),
    outcome: 'unrecognized',
    rawPayload: { accountNumber: 'sensitive-account-number' },
  };
  await assert.rejects(
    executeProviderCheck(mockAdapter(async () => retainedResponse), request, context),
    ProviderExecutionError,
  );
  assert.equal(retainedResponse.rawPayload.accountNumber, '');
});


test('runs full evidence validation before calling the provider', async () => {
  const calls = [];
  const adapter = {
    ...mockAdapter(async () => { calls.push('verify'); return structuredClone(validResult); }),
    async validateEvidence() { calls.push('validate'); },
  };
  await executeProviderCheck(adapter, request, context);
  assert.deepEqual(calls, ['validate', 'verify']);
});

test('fails closed and does not call the provider when evidence validation fails', async () => {
  let providerCalled = false;
  const adapter = {
    ...mockAdapter(async () => { providerCalled = true; return structuredClone(validResult); }),
    async validateEvidence() { throw new Error('malformed document details'); },
  };
  await assert.rejects(
    executeProviderCheck(adapter, request, context),
    (error) => error instanceof ProviderExecutionError && !error.message.includes('malformed document'),
  );
  assert.equal(providerCalled, false);
});


test('preserves only the safe evidence-validation error type for invalid uploads', async () => {
  const adapter = {
    ...mockAdapter(),
    async validateEvidence() { throw new ProviderEvidenceValidationError(); },
  };
  await assert.rejects(
    executeProviderCheck(adapter, request, context),
    (error) => error instanceof ProviderEvidenceValidationError &&
      error.message === 'The submitted evidence is invalid or unsupported.',
  );
});


test('provider exception canaries are not written to service console output', async () => {
  const original = {
    log: console.log, info: console.info, warn: console.warn, error: console.error,
  };
  const captured = [];
  for (const method of Object.keys(original)) {
    console[method] = (...args) => captured.push(args.map(String).join(' '));
  }
  try {
    await assert.rejects(
      executeProviderCheck(mockAdapter(async () => {
        throw new Error('national-id=12345678901 provider-secret=mock-secret');
      }), request, context),
      ProviderExecutionError,
    );
  } finally {
    for (const [method, fn] of Object.entries(original)) console[method] = fn;
  }
  assert.deepEqual(captured, []);
});

test('does not retain caller-owned request data in normalized provider result', async () => {
  const evidenceRequest = {
    ...request,
    evidence: [{ type: 'government_id_front', mediaType: 'image/jpeg', data: 'synthetic-evidence-canary' }],
  };
  const result = await executeProviderCheck(mockAdapter(async () => ({
    ...structuredClone(validResult),
    metadata: { rawId: 'private-id-canary', nested: { token: 'provider-token-canary' } },
  })), evidenceRequest, context);
  const serialized = JSON.stringify(result);
  assert.equal(serialized.includes('synthetic-evidence-canary'), false);
  assert.equal(serialized.includes('private-id-canary'), false);
  assert.equal(serialized.includes('provider-token-canary'), false);
});


test('aborts provider work when the bounded execution deadline expires', async () => {
  let signal;
  const adapter = {
    ...mockAdapter(),
    async verify(_request, _context, abortSignal) {
      signal = abortSignal;
      return new Promise(() => {});
    },
  };
  await assert.rejects(executeProviderCheck(adapter, request, context, 5), ProviderExecutionError);
  assert.equal(signal.aborted, true);
});

test('does not start evidence validation when the caller is already disconnected', async () => {
  const controller = new AbortController();
  controller.abort();
  let validationCalls = 0;
  let verificationCalls = 0;
  const adapter = {
    ...mockAdapter(),
    async validateEvidence() { validationCalls += 1; },
    async verify() { verificationCalls += 1; return structuredClone(validResult); },
  };
  await assert.rejects(
    executeProviderCheck(adapter, request, context, 10_000, controller.signal),
    error => error.name === 'OperationAbortedError',
  );
  assert.equal(validationCalls, 0);
  assert.equal(verificationCalls, 0);
});

test('aborts provider validation and execution when the caller disconnects', async () => {
  const controller = new AbortController();
  let providerSignal;
  const adapter = {
    ...mockAdapter(),
    async verify(_request, _context, signal) {
      providerSignal = signal;
      return new Promise(() => {});
    },
  };
  const pending = executeProviderCheck(adapter, request, context, 10_000, controller.signal);
  await new Promise(resolve => setImmediate(resolve));
  controller.abort();
  await assert.rejects(pending, error => error.name === 'OperationAbortedError');
  assert.equal(providerSignal.aborted, true);
});

test('scrubs provider output that resolves after its execution deadline', async () => {
  let resolveVerify;
  const retained = {
    ...structuredClone(validResult),
    rawPayload: { identityValue: 'late-sensitive-output' },
  };
  const adapter = {
    ...mockAdapter(),
    verify() { return new Promise(resolve => { resolveVerify = resolve; }); },
  };
  await assert.rejects(executeProviderCheck(adapter, request, context, 5), ProviderExecutionError);
  resolveVerify(retained);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(retained.rawPayload.identityValue, '');
});

test('bounds evidence validation with the same provider deadline and never starts verification afterward', async () => {
  let validationSignal;
  let verifyCalls = 0;
  const adapter = {
    ...mockAdapter(async () => { verifyCalls += 1; return structuredClone(validResult); }),
    async validateEvidence(_request, signal) {
      validationSignal = signal;
      return new Promise(() => {});
    },
  };
  await assert.rejects(executeProviderCheck(adapter, request, context, 5), ProviderExecutionError);
  assert.equal(validationSignal.aborted, true);
  assert.equal(verifyCalls, 0);
});

test('rejects duplicate or malformed capability declarations before provider execution', async () => {
  let calls = 0;
  const adapter = {
    ...mockAdapter(async () => { calls += 1; return structuredClone(validResult); }),
    capabilities: { countryCodes: ['NG'], verificationKinds: ['face_match'] },
  };
  await assert.rejects(executeProviderCheck(adapter, request, context), /does not support/);
  assert.equal(calls, 0);
});


test('accepts only allowlisted reason codes for age, address, phone and email checks', async () => {
  const cases = [
    ['age_verification', 'AGE_THRESHOLD_MET'],
    ['age_verification', 'AGE_THRESHOLD_NOT_MET'],
    ['address_verification', 'ADDRESS_CONFIRMED'],
    ['phone_verification', 'PHONE_OWNERSHIP_CONFIRMED'],
    ['email_verification', 'EMAIL_OWNERSHIP_CONFIRMED'],
  ];
  for (const [kind, reasonCode] of cases) {
    const requestForKind = { ...request, kind, evidence: [] };
    const adapter = {
      ...mockAdapter(),
      capabilities: { countryCodes: ['NG'], verificationKinds: [kind] },
      async verify() {
        return { check: kind, outcome: 'verified', reasonCodes: [reasonCode],
          checkedAt: '2026-11-28T10:00:01.000Z', source: { provider: 'mock-ng-id' } };
      },
    };
    const result = await executeProviderCheck(adapter, requestForKind, context);
    assert.equal(result.reasonCodes[0], reasonCode);
  }
});

test('rejects unrecognized or personally identifying provider reason codes for personal checks', async () => {
  const kind = 'phone_verification';
  const adapter = {
    ...mockAdapter(),
    capabilities: { countryCodes: ['NG'], verificationKinds: [kind] },
    async verify() {
      return { check: kind, outcome: 'verified', reasonCodes: ['PHONE:+2348012345678'],
        checkedAt: '2026-11-28T10:00:01.000Z', source: { provider: 'mock-ng-id' } };
    },
  };
  await assert.rejects(executeProviderCheck(adapter, { ...request, kind, evidence: [] }, context), ProviderExecutionError);
});


test('normalizes allowlisted AML, sanctions, PEP and fraud screening reason codes', async () => {
  const cases = [
    ['aml_screening', 'AML_ALERT_FOUND'],
    ['sanctions_screening', 'SANCTIONS_NO_MATCH'],
    ['pep_screening', 'PEP_MATCH_FOUND'],
    ['fraud_risk_assessment', 'FRAUD_SIGNAL_NOT_FOUND'],
  ];
  for (const [kind, reasonCode] of cases) {
    const adapter = {
      ...mockAdapter(),
      capabilities: { countryCodes: ['NG'], verificationKinds: [kind] },
      async verify() {
        return { check: kind, outcome: 'verified', reasonCodes: [reasonCode],
          checkedAt: '2026-11-28T10:00:01.000Z', source: { provider: 'mock-ng-id' } };
      },
    };
    const result = await executeProviderCheck(adapter, { ...request, kind, evidence: [] }, context);
    assert.equal(result.reasonCodes[0], reasonCode);
  }
});


test('normalizes transaction monitoring and travel-rule provider results', async () => {
  for (const [kind, reasonCode] of [
    ['transaction_monitoring', 'TRANSACTION_RISK_LOW'],
    ['travel_rule', 'TRAVEL_RULE_DATA_COMPLETE'],
  ]) {
    const adapter = {
      ...mockAdapter(),
      capabilities: { countryCodes: ['NG'], verificationKinds: [kind] },
      async verify() {
        return { check: kind, outcome: 'verified', reasonCodes: [reasonCode],
          checkedAt: '2026-11-28T10:00:01.000Z', source: { provider: 'mock-ng-id' } };
      },
    };
    const result = await executeProviderCheck(adapter, { ...request, kind, evidence: [], subject: { reference: 'tx-1', type: 'transaction' } }, context);
    assert.equal(result.reasonCodes[0], reasonCode);
  }
});


test('scrubs Map and Set values from provider-owned output graphs', async () => {
  const nested = { rawIdentity: 'sensitive-map-identity' };
  const binary = new Uint8Array([4, 3, 2, 1]);
  const map = new Map([['provider-key', nested], ['binary', binary]]);
  const set = new Set(['sensitive-set-result', nested]);
  const retainedResponse = {
    ...structuredClone(validResult),
    rawPayload: { map, set },
  };
  const result = await executeProviderCheck(mockAdapter(async () => retainedResponse), request, context);
  assert.equal(result.outcome, 'verified');
  assert.equal(map.size, 0);
  assert.equal(set.size, 0);
  assert.equal(nested.rawIdentity, '');
  assert.deepEqual([...binary], [0, 0, 0, 0]);
});

test('bounds evidence validation with the same provider deadline and never starts verification afterward', async () => {
  let validationSignal;
  let verifyCalls = 0;
  const adapter = {
    ...mockAdapter(async () => { verifyCalls += 1; return structuredClone(validResult); }),
    async validateEvidence(_request, signal) {
      validationSignal = signal;
      return new Promise(() => {});
    },
  };
  await assert.rejects(executeProviderCheck(adapter, request, context, 5), ProviderExecutionError);
  assert.equal(validationSignal.aborted, true);
  assert.equal(verifyCalls, 0);
});

test('rejects duplicate or malformed capability declarations before provider execution', async () => {
  let calls = 0;
  const adapter = {
    ...mockAdapter(async () => { calls += 1; return structuredClone(validResult); }),
    capabilities: { countryCodes: ['NG'], verificationKinds: ['face_match'] },
  };
  await assert.rejects(executeProviderCheck(adapter, request, context), /does not support/);
  assert.equal(calls, 0);
});


test('accepts only allowlisted reason codes for age, address, phone and email checks', async () => {
  const cases = [
    ['age_verification', 'AGE_THRESHOLD_MET'],
    ['age_verification', 'AGE_THRESHOLD_NOT_MET'],
    ['address_verification', 'ADDRESS_CONFIRMED'],
    ['phone_verification', 'PHONE_OWNERSHIP_CONFIRMED'],
    ['email_verification', 'EMAIL_OWNERSHIP_CONFIRMED'],
  ];
  for (const [kind, reasonCode] of cases) {
    const requestForKind = { ...request, kind, evidence: [] };
    const adapter = {
      ...mockAdapter(),
      capabilities: { countryCodes: ['NG'], verificationKinds: [kind] },
      async verify() {
        return { check: kind, outcome: 'verified', reasonCodes: [reasonCode],
          checkedAt: '2026-11-28T10:00:01.000Z', source: { provider: 'mock-ng-id' } };
      },
    };
    const result = await executeProviderCheck(adapter, requestForKind, context);
    assert.equal(result.reasonCodes[0], reasonCode);
  }
});

test('rejects unrecognized or personally identifying provider reason codes for personal checks', async () => {
  const kind = 'phone_verification';
  const adapter = {
    ...mockAdapter(),
    capabilities: { countryCodes: ['NG'], verificationKinds: [kind] },
    async verify() {
      return { check: kind, outcome: 'verified', reasonCodes: ['PHONE:+2348012345678'],
        checkedAt: '2026-11-28T10:00:01.000Z', source: { provider: 'mock-ng-id' } };
    },
  };
  await assert.rejects(executeProviderCheck(adapter, { ...request, kind, evidence: [] }, context), ProviderExecutionError);
});


test('normalizes allowlisted AML, sanctions, PEP and fraud screening reason codes', async () => {
  const cases = [
    ['aml_screening', 'AML_ALERT_FOUND'],
    ['sanctions_screening', 'SANCTIONS_NO_MATCH'],
    ['pep_screening', 'PEP_MATCH_FOUND'],
    ['fraud_risk_assessment', 'FRAUD_SIGNAL_NOT_FOUND'],
  ];
  for (const [kind, reasonCode] of cases) {
    const adapter = {
      ...mockAdapter(),
      capabilities: { countryCodes: ['NG'], verificationKinds: [kind] },
      async verify() {
        return { check: kind, outcome: 'verified', reasonCodes: [reasonCode],
          checkedAt: '2026-11-28T10:00:01.000Z', source: { provider: 'mock-ng-id' } };
      },
    };
    const result = await executeProviderCheck(adapter, { ...request, kind, evidence: [] }, context);
    assert.equal(result.reasonCodes[0], reasonCode);
  }
});


test('normalizes transaction monitoring and travel-rule provider results', async () => {
  for (const [kind, reasonCode] of [
    ['transaction_monitoring', 'TRANSACTION_RISK_LOW'],
    ['travel_rule', 'TRAVEL_RULE_DATA_COMPLETE'],
  ]) {
    const adapter = {
      ...mockAdapter(),
      capabilities: { countryCodes: ['NG'], verificationKinds: [kind] },
      async verify() {
        return { check: kind, outcome: 'verified', reasonCodes: [reasonCode],
          checkedAt: '2026-11-28T10:00:01.000Z', source: { provider: 'mock-ng-id' } };
      },
    };
    const result = await executeProviderCheck(adapter, { ...request, kind, evidence: [], subject: { reference: 'tx-1', type: 'transaction' } }, context);
    assert.equal(result.reasonCodes[0], reasonCode);
  }
});


test('scrubs Map and Set values from provider-owned output graphs', async () => {
  const nested = { rawIdentity: 'sensitive-map-identity' };
  const binary = new Uint8Array([4, 3, 2, 1]);
  const map = new Map([['provider-key', nested], ['binary', binary]]);
  const set = new Set(['sensitive-set-result', nested]);
  const retainedResponse = {
    ...structuredClone(validResult),
    rawPayload: { map, set },
  };
  const result = await executeProviderCheck(mockAdapter(async () => retainedResponse), request, context);
  assert.equal(result.outcome, 'verified');
  assert.equal(map.size, 0);
  assert.equal(set.size, 0);
  assert.equal(nested.rawIdentity, '');
  assert.deepEqual([...binary], [0, 0, 0, 0]);
});

test('bounds provider-output Map and Set cleanup when entries are primitive values', async () => {
  class CountingMap extends Map {
    iterated = 0;
    *[Symbol.iterator]() {
      for (const entry of super[Symbol.iterator]()) {
        this.iterated += 1;
        yield entry;
      }
    }
  }
  class CountingSet extends Set {
    iterated = 0;
    *[Symbol.iterator]() {
      for (const entry of super[Symbol.iterator]()) {
        this.iterated += 1;
        yield entry;
      }
    }
  }
  const map = new CountingMap(Array.from({ length: 12_000 }, (_, index) => [index, index]));
  const set = new CountingSet(Array.from({ length: 12_000 }, (_, index) => index));
  await executeProviderCheck(mockAdapter(async () => ({ ...structuredClone(validResult), rawPayload: { container: map } })), request, context);
  await executeProviderCheck(mockAdapter(async () => ({ ...structuredClone(validResult), rawPayload: { container: set } })), request, context);
  assert.ok(map.iterated <= 9_996);
  assert.ok(set.iterated <= 9_996);
  assert.equal(map.size, 0);
  assert.equal(set.size, 0);
});
