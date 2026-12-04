import test from 'node:test';
import assert from 'node:assert/strict';
import { createEmailDeliveryProvider } from '../deploy/staging/email-delivery-provider.mjs';

test('staging email provider refuses any SMTP destination other than private Mailpit', () => {
  assert.throws(() => createEmailDeliveryProvider({
    env: { IDENTITY_STAGING_SMTP_HOST: 'smtp.example.com', IDENTITY_STAGING_SMTP_PORT: '587' },
  }), /private Mailpit/);
  assert.throws(() => createEmailDeliveryProvider({
    env: { IDENTITY_STAGING_SMTP_HOST: 'mailpit', IDENTITY_STAGING_SMTP_PORT: '2525' },
  }), /private Mailpit/);
});
