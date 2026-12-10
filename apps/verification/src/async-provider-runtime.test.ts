import test from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadAsyncProviderRuntimeFromEnv, loadPersonaDatabaseAdaptersFromEnv, loadPersonaInquiryAdaptersFromEnv, loadPersonaWorkflowAdaptersFromEnv, assertPersonaWorkflowTriggerFields } from './async-provider-runtime.js';
import { loadVerificationRuntimeFromEnv } from './runtime-config.js';
import { normalizeProviderAdapterRegistry } from './provider-runtime-registry.js';

const sandbox = { partnerId: 'partner-test', apiKey: 'sandbox-test-secret', environment: 'sandbox' as const };
const adapterConfig = {
  adapterKey: 'sandbox-async-route',
  countryCodes: ['NG'],
  productIds: ['kyc'],
  assuranceLevels: ['standard'],
  verificationKinds: ['government_id'],
  jobType: 4,
  imageTypeIds: { government_id_front: 0 },
};
const tenantConfig = {
  'tenant-123': {
    callbackUrl: 'https://hooks.customer.example/events',
    callbackSecret: 'customer-webhook-secret-with-at-least-32-bytes',
    allowedHosts: ['hooks.customer.example'],
  },
};

function withConfig(callback: (env: NodeJS.ProcessEnv) => void): void {
  const directory = mkdtempSync(join(tmpdir(), 'mts-async-runtime-'));
  try {
    const adapterPath = join(directory, 'adapter.json');
    const tenantPath = join(directory, 'tenants.json');
    writeFileSync(adapterPath, JSON.stringify(adapterConfig), { mode: 0o600 });
    writeFileSync(tenantPath, JSON.stringify(tenantConfig), { mode: 0o600 });
    chmodSync(adapterPath, 0o600);
    chmodSync(tenantPath, 0o600);
    callback({
      METADUSK_ASYNC_ADAPTER_CONFIG_FILE: adapterPath,
      METADUSK_TENANT_CALLBACKS_FILE: tenantPath,
      METADUSK_CALLBACK_BASE_URL: 'https://mts.example.com',
    });
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

test('loads tenant-bound sandbox async composition but never enables its provider adapter', () => {
  withConfig(env => {
    const runtime = loadAsyncProviderRuntimeFromEnv(env, sandbox);
    assert.ok(runtime);
    assert.equal(runtime.providerAdapters.length, 1);
    assert.equal(runtime.providerAdapters[0]?.status, 'disabled');
    assert.equal(runtime.providerAdapters[0]?.adapterKey, 'sandbox-async-route');
    assert.equal(runtime.tenantCallbackRegistry['tenant-123']?.callbackUrl, tenantConfig['tenant-123'].callbackUrl);
    assert.equal(runtime.mtsCallbackBaseUrl, 'https://mts.example.com');
    assert.deepEqual(runtime.allowedMtsCallbackHosts, ['mts.example.com']);
  });
});

test('passes protected adapter and tenant settings into the authenticated service runtime', () => {
  withConfig(env => {
    const asyncRuntime = loadAsyncProviderRuntimeFromEnv(env, sandbox);
    assert.ok(asyncRuntime);
    const runtime = loadVerificationRuntimeFromEnv({
      NODE_ENV: 'test',
      METADUSK_OIDC_ISSUERS_JSON: JSON.stringify([{
        issuer: 'https://issuer.example.test',
        audience: 'mts-test',
        jwksUri: 'https://issuer.example.test/.well-known/jwks.json',
      }]),
      METADUSK_COVERAGE_REGISTRY_JSON: JSON.stringify({ version: 'test-v1', entries: [] }),
    }, {
      providerAdapters: asyncRuntime.providerAdapters,
      tenantCallbackRegistry: asyncRuntime.tenantCallbackRegistry,
    });
    assert.ok(runtime);
    assert.equal(runtime.providerAdapters.length, 1);
    assert.equal(runtime.providerAdapters[0]?.status, 'disabled');
    assert.equal(runtime.tenantCallbackRegistry?.['tenant-123']?.callbackUrl, tenantConfig['tenant-123'].callbackUrl);
  });
});

test('does not activate or compose a provider without the complete trusted configuration', () => {
  assert.equal(loadAsyncProviderRuntimeFromEnv({}, sandbox), undefined);
  assert.throws(() => loadAsyncProviderRuntimeFromEnv({
    METADUSK_ASYNC_ADAPTER_CONFIG_FILE: '/tmp/adapter.json',
  }, sandbox));
  assert.throws(() => loadAsyncProviderRuntimeFromEnv({
    METADUSK_ASYNC_ADAPTER_CONFIG_FILE: '/tmp/adapter.json',
    METADUSK_TENANT_CALLBACKS_FILE: '/tmp/tenants.json',
    METADUSK_CALLBACK_BASE_URL: 'https://mts.example.com',
  }, undefined));
});

test('rejects non-HTTPS MTS callback origins', () => {
  withConfig(env => {
    assert.throws(() => loadAsyncProviderRuntimeFromEnv({
      ...env,
      METADUSK_CALLBACK_BASE_URL: 'http://mts.example.com',
    }, sandbox));
  });
});

test('rejects world-readable protected tenant configuration', () => {
  withConfig(env => {
    chmodSync(env.METADUSK_TENANT_CALLBACKS_FILE!, 0o644);
    assert.throws(() => loadAsyncProviderRuntimeFromEnv(env, sandbox));
  });
});

test('rejects unknown adapter configuration keys and unapproved job types', () => {
  withConfig(env => {
    const path = env.METADUSK_ASYNC_ADAPTER_CONFIG_FILE!;
    writeFileSync(path, JSON.stringify({ ...adapterConfig, provider: 'smile-id' }), { mode: 0o600 });
    chmodSync(path, 0o600);
    assert.throws(() => loadAsyncProviderRuntimeFromEnv(env, sandbox));
    writeFileSync(path, JSON.stringify({ ...adapterConfig, jobType: 99 }), { mode: 0o600 });
    chmodSync(path, 0o600);
    assert.throws(() => loadAsyncProviderRuntimeFromEnv(env, sandbox));
  });
});


test('keeps async adapter disabled unless an explicit sandbox enable flag is set', () => {
  withConfig(env => {
    const runtime = loadAsyncProviderRuntimeFromEnv(env, sandbox);
    assert.equal(runtime?.providerAdapters[0]?.status, 'disabled');
  });
});

test('requires complete current partner-admin evidence before enabling the async adapter', () => {
  withConfig(env => {
    assert.throws(() => loadAsyncProviderRuntimeFromEnv({
      ...env,
      METADUSK_ASYNC_ADAPTER_ENABLED: 'true',
    }, sandbox));
  });
});

test('enables only with explicit flag and current partner-admin evidence', () => {
  withConfig(env => {
    const path = env.METADUSK_ASYNC_ADAPTER_CONFIG_FILE!;
    writeFileSync(path, JSON.stringify({
      ...adapterConfig,
      partnerActivationConfirmed: true,
      partnerEvidenceRef: 'partner-ticket-2026-12',
      partnerConfirmedAt: new Date().toISOString(),
      partnerConfirmedBy: 'partner_admin',
    }), { mode: 0o600 });
    chmodSync(path, 0o600);
    const runtime = loadAsyncProviderRuntimeFromEnv({
      ...env,
      METADUSK_ASYNC_ADAPTER_ENABLED: 'true',
    }, sandbox);
    assert.equal(runtime?.providerAdapters[0]?.status, 'enabled');
  });
});

test('rejects stale, future-dated and noncanonical partner evidence when activation is requested', () => {
  withConfig(env => {
    const path = env.METADUSK_ASYNC_ADAPTER_CONFIG_FILE!;
    const evidence = {
      partnerActivationConfirmed: true,
      partnerEvidenceRef: 'partner-ticket-2026-12',
      partnerConfirmedAt: '2026-12-04T10:00:00.000Z',
      partnerConfirmedBy: 'partner_admin',
    };
    for (const partnerConfirmedAt of [
      '2024-01-01T00:00:00.000Z',
      '2099-01-01T00:00:00.000Z',
      '2026-12-04',
    ]) {
      writeFileSync(path, JSON.stringify({ ...adapterConfig, ...evidence, partnerConfirmedAt }), { mode: 0o600 });
      chmodSync(path, 0o600);
      assert.throws(() => loadAsyncProviderRuntimeFromEnv({
        ...env,
        METADUSK_ASYNC_ADAPTER_ENABLED: 'true',
      }, sandbox));
    }
  });
});

test('rejects invalid async activation flag values', () => {
  withConfig(env => {
    assert.throws(() => loadAsyncProviderRuntimeFromEnv({
      ...env,
      METADUSK_ASYNC_ADAPTER_ENABLED: 'yes',
    }, sandbox));
  });
});


test('does not compose Persona Transaction adapters without a protected country configuration', () => {
  assert.deepEqual(loadPersonaDatabaseAdaptersFromEnv({}), []);
});

test('composes eight-country Persona Transactions API adapters disabled by default', () => {
  const directory = mkdtempSync(join(tmpdir(), 'mts-persona-transaction-runtime-'));
  try {
    const path = join(directory, 'persona-sandbox.json');
    const countries = ['NG','KE','ZA','GH','EG','UG','RW','SN'].map(countryCode => ({
      countryCode,
      transactionTypeId: 'txntp_sandbox_' + countryCode.toLowerCase(),
      fields: { givenName: 'name_first', familyName: 'name_last', dateOfBirth: 'birthdate' },
      required: ['givenName','familyName','dateOfBirth'],
      qualification: { state: 'not_assessed' },
    }));
    writeFileSync(path, JSON.stringify({
      environment: 'sandbox',
      enabled: false,
      countries,
    }), { mode: 0o600 });
    chmodSync(path, 0o600);
    const adapters = loadPersonaDatabaseAdaptersFromEnv({
      METADUSK_PERSONA_SANDBOX_CONFIG_FILE: path,
    }, 'persona_sandbox_' + 'x'.repeat(40));
    assert.equal(adapters.length, 8);
    assert.ok(adapters.every(adapter => adapter.status === 'disabled'));
    assert.deepEqual(adapters.map(adapter => adapter.adapterKey), [
      'persona-database-ng','persona-database-ke','persona-database-za','persona-database-gh',
      'persona-database-eg','persona-database-ug','persona-database-rw','persona-database-sn',
    ]);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('rejects unstructured Persona Transaction configuration', () => {
  assert.throws(() => loadPersonaDatabaseAdaptersFromEnv({
    METADUSK_PERSONA_SANDBOX_TRANSACTION_TYPE_ID: 'txntp_sandbox_shared_workflow',
  }), /Unstructured Persona Transaction configuration/);
});
test('composes protected Persona Inquiry templates into disabled authenticated provider adapters', () => {
  const directory = mkdtempSync(join(tmpdir(), 'mts-persona-inquiry-runtime-'));
  try {
    const path = join(directory, 'persona-inquiry.json');
    writeFileSync(path, JSON.stringify({
      environment: 'sandbox',
      enabled: false,
      countries: [{
        countryCode: 'NG',
        inquiryTemplateId: 'itmpl_SyntheticTemplate123',
        fields: { givenName: 'name-first', familyName: 'name-last', dateOfBirth: 'birthdate' },
        required: ['givenName', 'familyName', 'dateOfBirth'],
        productIds: ['kyc'],
        assuranceLevels: ['standard'],
      }],
    }), { mode: 0o600 });
    chmodSync(path, 0o600);
    const adapters = loadPersonaInquiryAdaptersFromEnv({
      METADUSK_PERSONA_INQUIRY_CONFIG_FILE: path,
    }, 'persona_sandbox_' + 'x'.repeat(40), 'itmpl_SyntheticTemplate123');
    assert.equal(adapters.length, 1);
    assert.equal(adapters[0]?.adapterKey, 'persona-inquiry-ng');
    assert.equal(adapters[0]?.status, 'disabled');
    assert.deepEqual(adapters[0]?.countryCodes, ['NG']);
    assert.deepEqual(adapters[0]?.capabilities.verificationKinds, ['government_id']);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('rejects missing credentials and any attempt to activate unqualified Persona Inquiry routes', () => {
  assert.throws(() => loadPersonaInquiryAdaptersFromEnv({
    METADUSK_PERSONA_INQUIRY_CONFIG_FILE: '/tmp/persona-inquiry.json',
  }));
  const directory = mkdtempSync(join(tmpdir(), 'mts-persona-inquiry-runtime-'));
  try {
    const path = join(directory, 'persona-inquiry.json');
    writeFileSync(path, JSON.stringify({
      environment: 'sandbox', enabled: true, countries: [],
    }), { mode: 0o600 });
    chmodSync(path, 0o600);
    assert.throws(() => loadPersonaInquiryAdaptersFromEnv({
      METADUSK_PERSONA_INQUIRY_CONFIG_FILE: path,
    }, 'persona_sandbox_' + 'x'.repeat(40), 'itmpl_SyntheticTemplate123'));
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});


test('composes custom-UI Persona Workflow adapters with document evidence disabled by default', () => {
  const directory = mkdtempSync(join(tmpdir(), 'mts-persona-workflow-runtime-'));
  try {
    const path = join(directory, 'persona-workflow.json');
    writeFileSync(path, JSON.stringify({
      environment: 'sandbox',
      enabled: false,
      countries: [{
        countryCode: 'NG',
        workflowId: 'wfl_SyntheticWorkflow123',
        inquiryTemplateId: 'itmpl_SyntheticTemplate123',
        correlationField: 'mts_callback_state',
        fields: { givenName: 'name_first', familyName: 'name_last', dateOfBirth: 'birthdate' },
        required: ['givenName','familyName','dateOfBirth'],
        evidenceFields: { government_id_front: 'id_front_photo', government_id_back: 'id_back_photo' },
        requiredEvidence: ['government_id_front'],
        productIds: ['kyc'],
        assuranceLevels: ['standard'],
      }],
    }), { mode: 0o600 });
    chmodSync(path, 0o600);
    const adapters = loadPersonaWorkflowAdaptersFromEnv({
      METADUSK_PERSONA_WORKFLOW_CONFIG_FILE: path,
    }, 'persona_sandbox_' + 'x'.repeat(40));
    assert.equal(adapters.length, 1);
    assert.equal(adapters[0]?.adapterKey, 'persona-workflow-ng');
    assert.equal(adapters[0]?.status, 'disabled');
    assert.deepEqual(adapters[0]?.countryCodes, ['NG']);
    assert.deepEqual(adapters[0]?.capabilities.verificationKinds, ['government_id']);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('rejects missing Workflow credentials and any attempt to activate an unqualified Workflow route', () => {
  assert.throws(() => loadPersonaWorkflowAdaptersFromEnv({
    METADUSK_PERSONA_WORKFLOW_CONFIG_FILE: '/tmp/persona-workflow.json',
  }));
  const directory = mkdtempSync(join(tmpdir(), 'mts-persona-workflow-runtime-'));
  try {
    const path = join(directory, 'persona-workflow.json');
    writeFileSync(path, JSON.stringify({ environment: 'sandbox', enabled: true, countries: [] }), { mode: 0o600 });
    chmodSync(path, 0o600);
    assert.throws(() => loadPersonaWorkflowAdaptersFromEnv({
      METADUSK_PERSONA_WORKFLOW_CONFIG_FILE: path,
    }, 'persona_sandbox_' + 'x'.repeat(40)));
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});


test('Persona Workflow trigger schema gate requires a live published API-trigger version and exact fields', () => {
  const input = {
    workflowId: 'wfl_SyntheticWorkflow123',
    referenceId: 'A'.repeat(96),
    correlationField: 'mts_callback_state',
    fields: { name_first: 'Ada', id_front_photo: { filename: 'id.jpg', data: 'YWJj' } },
  };
  const versions = [{
    id: 'wfv_SyntheticVersion123',
    status: 'published' as const,
    triggerType: 'trigger-api',
    live: true,
    inputs: [
      { name: 'name_first', type: 'string', required: true },
      { name: 'id_front_photo', type: 'file', required: true },
      { name: 'mts_callback_state', type: 'string', required: true },
    ],
    outputs: [],
  }];
  assert.doesNotThrow(() => assertPersonaWorkflowTriggerFields(input, versions));
  assert.throws(() => assertPersonaWorkflowTriggerFields(input, [{
    ...versions[0]!, live: false,
  }]));
  assert.throws(() => assertPersonaWorkflowTriggerFields(input, [{
    ...versions[0]!, inputs: versions[0]!.inputs.filter(field => field.name !== 'id_front_photo'),
  }]));
  assert.throws(() => assertPersonaWorkflowTriggerFields({
    ...input, fields: { ...input.fields, unknown_input: 'value' },
  }, versions));
});
