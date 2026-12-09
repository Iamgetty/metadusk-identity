import assert from 'node:assert/strict';
import test from 'node:test';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadPersonaSandboxConfiguration } from './persona-sandbox-configuration.js';

const countryCodes = ['NG', 'KE', 'ZA', 'GH', 'EG', 'UG', 'RW', 'SN'] as const;
const countryConfig = countryCodes.map(countryCode => ({
  countryCode,
  transactionTypeId: `sandbox-${countryCode}`,
  fields: { givenName: 'first_name', familyName: 'last_name', dateOfBirth: 'birthdate' },
  required: ['givenName', 'familyName', 'dateOfBirth'],
  qualification: { state: 'not_assessed' },
}));
const baseConfig = {
  environment: 'sandbox',
  enabled: false,
  apiKey: 'persona_sandbox_placeholder-key-0001',
  countries: countryConfig,
};

function withConfig(config: unknown, callback: (path: string) => void): void {
  const directory = mkdtempSync(join(tmpdir(), 'mts-persona-config-'));
  const path = join(directory, 'persona.json');
  try {
    writeFileSync(path, JSON.stringify(config), { mode: 0o600 });
    chmodSync(path, 0o600);
    callback(path);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

test('loads an owner-protected sandbox configuration with all eight countries blocked', () => {
  withConfig(baseConfig, path => {
    const config = loadPersonaSandboxConfiguration(path);
    assert.equal(config.environment, 'sandbox');
    assert.equal(config.enabled, false);
    assert.equal(config.countries.length, 8);
    assert.equal(config.readiness.qualifiedCountryCount, 0);
    assert.equal(config.readiness.canEnableSandboxLaunch, false);
    assert.deepEqual(config.readiness.blockedCountries, countryCodes);
  });
});

test('rejects activation until all eight countries have sandbox qualification evidence', () => {
  withConfig({ ...baseConfig, enabled: true }, path => {
    assert.throws(() => loadPersonaSandboxConfiguration(path), /all eight countries/);
  });
});

test('rejects production mode, malformed credentials and unknown configuration keys', () => {
  for (const config of [
    { ...baseConfig, environment: 'production' },
    { ...baseConfig, apiKey: 'short' },
    { ...baseConfig, extra: true },
  ]) {
    withConfig(config, path => assert.throws(() => loadPersonaSandboxConfiguration(path)));
  }
});

test('rejects missing, duplicate and out-of-scope country mappings', () => {
  const variants = [
    countryConfig.slice(0, 7),
    [...countryConfig.slice(0, 7), { ...countryConfig[7]!, countryCode: 'NG' }],
    [...countryConfig.slice(0, 7), { ...countryConfig[7]!, countryCode: 'US' }],
  ];
  for (const countries of variants) {
    withConfig({ ...baseConfig, countries }, path => assert.throws(() => loadPersonaSandboxConfiguration(path)));
  }
});

test('rejects invalid field mappings and identifier mapping without an explicit type', () => {
  const invalidMapping = countryConfig.map((item, index) => index === 0
    ? { ...item, fields: { ...item.fields, identifierValue: 'national_id' } }
    : item);
  withConfig({ ...baseConfig, countries: invalidMapping }, path => {
    assert.throws(() => loadPersonaSandboxConfiguration(path), /identifier mapping/);
  });
});

test('requires a mapped identifier value to be explicitly required', () => {
  const invalidMapping = countryConfig.map((item, index) => index === 0
    ? { ...item, fields: { ...item.fields, identifierValue: 'national_id' }, identifierType: 'NIN' }
    : item);
  withConfig({ ...baseConfig, countries: invalidMapping }, path => {
    assert.throws(() => loadPersonaSandboxConfiguration(path), /identifier mapping/);
  });
});

test('rejects world-readable configuration files', () => {
  withConfig(baseConfig, path => {
    chmodSync(path, 0o644);
    assert.throws(() => loadPersonaSandboxConfiguration(path), /permissions or metadata/);
  });
});


test('injects an AWS-provided API key in memory when the protected country file contains no credential', () => {
  const { apiKey: _fileApiKey, ...nonSecretConfiguration } = baseConfig;
  const injectedApiKey = 'persona_sandbox_injected-key-value-123456';
  withConfig(nonSecretConfiguration, configPath => {
    const config = loadPersonaSandboxConfiguration(configPath, injectedApiKey);
    assert.equal(config.apiKey, injectedApiKey);
    assert.equal(config.countries.length, 8);
    assert.equal(config.enabled, false);
  });
});

test('rejects duplicate API credentials in the country file when an in-memory AWS key is supplied', () => {
  withConfig(baseConfig, configPath => {
    assert.throws(
      () => loadPersonaSandboxConfiguration(configPath, 'persona_sandbox_injected-key-value-123456'),
      /invalid/,
    );
  });
});
