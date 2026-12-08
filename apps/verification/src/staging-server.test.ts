import test from 'node:test';
import assert from 'node:assert/strict';
import { assertStagingLaunchPolicy } from './staging-server.js';

test('MTS staging entrypoint requires staging environment and explicit approval', () => {
  assert.doesNotThrow(() => assertStagingLaunchPolicy({
    NODE_ENV: 'staging',
    METADUSK_VERIFICATION_STAGING_APPROVED: 'true',
  }));
  assert.throws(() => assertStagingLaunchPolicy({
    NODE_ENV: 'production',
    METADUSK_VERIFICATION_STAGING_APPROVED: 'true',
  }), /NODE_ENV=staging/);
  assert.throws(() => assertStagingLaunchPolicy({
    NODE_ENV: 'staging',
    METADUSK_VERIFICATION_STAGING_APPROVED: 'false',
  }), /STAGING_APPROVED=true/);
});

test('MTS staging entrypoint rejects production Smile ID credentials', () => {
  assert.throws(() => assertStagingLaunchPolicy({
    NODE_ENV: 'staging',
    METADUSK_VERIFICATION_STAGING_APPROVED: 'true',
    SMILE_ID_ENVIRONMENT: 'production',
  }), /sandbox Smile ID credentials only/);
});
