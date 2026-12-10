import { GetSecretValueCommand, SecretsManagerClient } from '@aws-sdk/client-secrets-manager';
import { fromInstanceMetadata } from '@smithy/credential-provider-imds';

export const PERSONA_AWS_REGION = 'eu-north-1';
export const PERSONA_API_SECRET_ID = 'metadusk/production/persona/api';
export const PERSONA_TEMPLATE_SECRET_ID = 'metadusk/production/persona/templateid';
export const PERSONA_INQUIRY_SECRET_ID = 'metadusk/production/persona/inquiryid';

export interface PersonaAwsSecrets {
  readonly apiKey: string;
  readonly inquiryTemplateId: string;
  readonly existingInquiryId: string;
}

function readPersonaIdentifierSecret(secretValue: string, key: 'PERSONA_SANDBOX_TEMPLATE_ID' | 'PERSONA_SANDBOX_INQUIRY_ID',
  pattern: RegExp): string {
  if (typeof secretValue !== 'string' || secretValue.length < 2 || secretValue.length > 64 * 1024) {
    throw new Error('Persona identifier secret is invalid.');
  }
  let parsed: unknown;
  try { parsed = JSON.parse(secretValue) as unknown; }
  catch { throw new Error('Persona identifier secret is invalid.'); }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Persona identifier secret is invalid.');
  }
  const record = parsed as Record<string, unknown>;
  if (Object.keys(record).length !== 1 || Object.keys(record)[0] !== key ||
      typeof record[key] !== 'string' || !pattern.test(record[key] as string)) {
    throw new Error('Persona identifier secret is invalid.');
  }
  return record[key] as string;
}

export type PersonaSecretStringReader = (secretId: string) => Promise<string>;

function readApiKeySecret(secretValue: string): string {
  if (typeof secretValue !== 'string' || secretValue.length < 2 || secretValue.length > 64 * 1024) {
    throw new Error('Persona API credential is invalid.');
  }
  let parsed: unknown;
  try { parsed = JSON.parse(secretValue) as unknown; }
  catch { throw new Error('Persona API credential is invalid.'); }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Persona API credential is invalid.');
  }
  const record = parsed as Record<string, unknown>;
  if (Object.keys(record).length !== 1 || Object.keys(record)[0] !== 'PERSONA_API_KEY' ||
      typeof record.PERSONA_API_KEY !== 'string' || record.PERSONA_API_KEY.length < 24 ||
      record.PERSONA_API_KEY.length > 4096 ||
      !/^persona_sandbox_[A-Za-z0-9._~-]+$/.test(record.PERSONA_API_KEY)) {
    throw new Error('Persona API credential is invalid.');
  }
  return record.PERSONA_API_KEY;
}

/** Reads only the sandbox API credential and the configured Dynamic Flow Inquiry Template identifiers. */
export async function loadPersonaAwsSecretsWithReader(
  readSecretString: PersonaSecretStringReader,
): Promise<PersonaAwsSecrets> {
  try {
    const [apiValue, templateValue, inquiryValue] = await Promise.all([
      readSecretString(PERSONA_API_SECRET_ID),
      readSecretString(PERSONA_TEMPLATE_SECRET_ID),
      readSecretString(PERSONA_INQUIRY_SECRET_ID),
    ]);
    const apiKey = readApiKeySecret(apiValue);
    const inquiryTemplateId = readPersonaIdentifierSecret(templateValue, 'PERSONA_SANDBOX_TEMPLATE_ID', /^itmpl_[A-Za-z0-9]+$/);
    const existingInquiryId = readPersonaIdentifierSecret(inquiryValue, 'PERSONA_SANDBOX_INQUIRY_ID', /^inq_[A-Za-z0-9]+$/);
    return Object.freeze({ apiKey, inquiryTemplateId, existingInquiryId });
  } catch {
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
      if (typeof result.SecretString !== 'string') throw new Error('secret string is unavailable');
      return result.SecretString;
    });
  } finally {
    client.destroy();
  }
}
