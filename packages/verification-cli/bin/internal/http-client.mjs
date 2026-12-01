import { readConfig } from './config.mjs';
import { IdentityCliError } from './errors.mjs';

const MAX_RESPONSE_BYTES = 1024 * 1024;

async function readBoundedResponse(response) {
  if (!response.body) return new Uint8Array(0);
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_RESPONSE_BYTES) {
        await reader.cancel().catch(() => {});
        throw new IdentityCliError('Identity API response exceeded the allowed size.', 'RESPONSE_TOO_LARGE');
      }
      chunks.push(value);
    }
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return bytes;
  } finally {
    for (const chunk of chunks) chunk.fill(0);
    reader.releaseLock();
  }
}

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
  if (length > MAX_RESPONSE_BYTES) {
    await response.body?.cancel().catch(() => {});
    throw new IdentityCliError('Identity API response exceeded the allowed size.', 'RESPONSE_TOO_LARGE');
  }
  let bytes;
  let payload = {};
  try {
    bytes = await readBoundedResponse(response);
    if (bytes.byteLength) payload = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch (error) {
    if (error instanceof IdentityCliError && error.code === 'RESPONSE_TOO_LARGE') throw error;
    throw new IdentityCliError('Identity API returned an invalid response.', 'INVALID_RESPONSE', response.status);
  } finally {
    bytes?.fill(0);
  }
  if (!response.ok) {
    const message = payload?.error?.message || 'Identity API request failed with HTTP ' + response.status + '.';
    throw new IdentityCliError(message, payload?.error?.code || 'API_ERROR', response.status);
  }
  return payload;
}
