import { readConfig } from './config.mjs';
import { IdentityCliError } from './errors.mjs';

const MAX_RESPONSE_BYTES = 1024 * 1024;

export async function identityRequest(path, { method = 'GET', body, token, serviceUrl, fetchImpl = fetch } = {}) {
  const config = serviceUrl ? { serviceUrl } : await readConfig();
  const url = new URL(path, config.serviceUrl);
  const headers = { accept: 'application/json' };
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (token) headers.authorization = 'Bearer ' + token;
  let response;
  try {
    response = await fetchImpl(url, {
      method, headers, body: body === undefined ? undefined : JSON.stringify(body),
      redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(8000)
    });
  } catch {
    throw new IdentityCliError('Could not reach the configured Metadusk Identity API.', 'SERVICE_UNREACHABLE');
  }
  const length = Number(response.headers.get('content-length') || 0);
  if (length > MAX_RESPONSE_BYTES) throw new IdentityCliError('Identity API response exceeded the allowed size.', 'RESPONSE_TOO_LARGE');
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.byteLength > MAX_RESPONSE_BYTES) throw new IdentityCliError('Identity API response exceeded the allowed size.', 'RESPONSE_TOO_LARGE');
  let payload = {};
  if (bytes.byteLength) {
    try { payload = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)); }
    catch { throw new IdentityCliError('Identity API returned an invalid response.', 'INVALID_RESPONSE', response.status); }
  }
  if (!response.ok) {
    const message = payload?.error?.message || 'Identity API request failed with HTTP ' + response.status + '.';
    throw new IdentityCliError(message, payload?.error?.code || 'API_ERROR', response.status);
  }
  return payload;
}
