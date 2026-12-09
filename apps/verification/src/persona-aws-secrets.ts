import { GetSecretValueCommand, SecretsManagerClient } from '@aws-sdk/client-secrets-manager';
import { fromInstanceMetadata } from '@aws-sdk/credential-provider-imds';
import { loadPersonaWebhookConfigurationFromSecretString } from './persona-webhook-configuration.js';

export const PERSONA_AWS_REGION = 'eu-north-1';
export const PERSONA_API_SECRET_ID = 'metadusk/production/persona/api';
export const PERSONA_WEBHOOK_SECRET_ID = 'metadusk/production/persona/webhook';

export interface PersonaAwsSecrets {
  readonly apiKey: string;
  readonly webhookSecrets: readonly string[];
}

export type PersonaSecretStringReader = (secretId: string) => Promise<string>;

/**
 * Reads the two production-only Persona secrets through the AWS SDK default
 * credential chain (the EC2 instance role in production). Values are validated
 * in memory and are never written to disk or included in thrown error text.
 */
export async function loadPersonaAwsSecretsWithReader(
  readSecretString: PersonaSecretStringReader,
): Promise<PersonaAwsSecrets> {
  try {
    const [apiKey, webhookValue] = await Promise.all([
      readSecretString(PERSONA_API_SECRET_ID),
      readSecretString(PERSONA_WEBHOOK_SECRET_ID),
    ]);
    if (typeof apiKey !== 'string' || apiKey.length < 24 || apiKey.length > 4096 ||
        !/^persona_sandbox_[A-Za-z0-9._~-]+$/.test(apiKey)) {
      throw new Error('invalid API credential');
    }
    const webhook = loadPersonaWebhookConfigurationFromSecretString(webhookValue);
    return Object.freeze({
      apiKey,
      webhookSecrets: webhook.secrets,
    });
  } catch {
    // Do not propagate AWS SDK errors: they can contain request or credential
    // metadata. The process supervisor receives only this fixed diagnostic.
    throw new Error('Persona production secrets are unavailable or invalid.');
  }
}

export async function loadPersonaAwsSecrets(): Promise<PersonaAwsSecrets> {
  const client = new SecretsManagerClient({
    region: PERSONA_AWS_REGION,
    // Force the EC2 instance profile; do not fall back to environment or shared-file keys.
    credentials: fromInstanceMetadata(),
  });
  try {
    return await loadPersonaAwsSecretsWithReader(async secretId => {
      const result = await client.send(new GetSecretValueCommand({ SecretId: secretId }));
      if (typeof result.SecretString !== 'string') {
        throw new Error('secret string is unavailable');
      }
      return result.SecretString;
    });
  } finally {
    client.destroy();
  }
}
