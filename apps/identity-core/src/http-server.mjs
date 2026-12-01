import { createServer } from 'node:http';

const MAX_BODY_BYTES = 16 * 1024;

function send(response, status, body) {
  const payload = JSON.stringify(body);
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'content-length': Buffer.byteLength(payload),
  });
  response.end(payload);
}

async function readBody(request) {
  if (!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(request.headers['content-type'] ?? '')) {
    const error = new Error('A JSON request body is required.'); error.status = 415; throw error;
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) {
      for (const part of chunks) part.fill(0);
      const error = new Error('Request body is too large.'); error.status = 413; throw error;
    }
    chunks.push(Buffer.from(chunk));
  }
  if (size === 0) { const error = new Error('Request body is required.'); error.status = 400; throw error; }
  const body = Buffer.concat(chunks, size);
  try {
    const parsed = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(body));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Invalid object.');
    return parsed;
  } catch {
    const error = new Error('Request body must be a valid JSON object.'); error.status = 400; throw error;
  } finally {
    body.fill(0);
    for (const part of chunks) part.fill(0);
  }
}

function bearer(request) {
  const header = request.headers.authorization;
  const match = typeof header === 'string' ? /^Bearer ([A-Za-z0-9_-]{40,128})$/.exec(header) : null;
  return match?.[1] ?? null;
}

export function createIdentityHttpServer({ identityService, authenticationService }) {
  if (!identityService || !authenticationService) throw new TypeError('Identity services are required.');
  return createServer(async (request, response) => {
    const method = request.method ?? 'GET';
    const path = new URL(request.url ?? '/', 'http://localhost').pathname;
    try {
      if (method === 'GET' && path === '/health/live') return send(response, 200, { status: 'ok', service: 'metadusk-identity-core' });
      if (method === 'POST' && path === '/v1/identities') {
        const body = await readBody(request);
        const identity = await identityService.register(body);
        return send(response, 201, { identity });
      }
      if (method === 'POST' && path === '/v1/sessions') {
        const body = await readBody(request);
        const session = await authenticationService.login(body);
        return send(response, 201, { session: { token: session.token, expiresAt: session.expiresAt }, identity: session.identity });
      }
      const token = bearer(request);
      if (!token) return send(response, 401, { error: { code: 'unauthorized', message: 'A valid bearer session is required.' } });
      if (method === 'DELETE' && path === '/v1/sessions/current') {
        authenticationService.logout(token);
        return send(response, 204, {});
      }
      const authenticated = await authenticationService.authenticate(token);
      if (!authenticated) return send(response, 401, { error: { code: 'unauthorized', message: 'The session is invalid or expired.' } });
      if (method === 'GET' && path === '/v1/identities/me') return send(response, 200, { identity: authenticated.identity });
      if (method === 'PATCH' && path === '/v1/identities/me') {
        const body = await readBody(request);
        if (Object.keys(body).some((key) => key !== 'displayName')) return send(response, 400, { error: { code: 'invalid_profile', message: 'Only displayName can be updated.' } });
        const identity = await identityService.updateProfile(authenticated.identity.id, body);
        return send(response, 200, { identity });
      }
      return send(response, 404, { error: { code: 'not_found', message: 'The requested endpoint does not exist.' } });
    } catch (error) {
      const code = error?.code ?? 'request_failed';
      const status = error?.status ?? ({
        IDENTITY_EXISTS: 409, INVALID_EMAIL: 400, INVALID_DISPLAY_NAME: 400,
        INVALID_PASSWORD: 400, INVALID_CREDENTIALS: 401, INVALID_STATUS: 400,
      }[code] ?? 500);
      const message = status >= 500 ? 'The request could not be completed.' : error.message;
      return send(response, status, { error: { code: status >= 500 ? 'internal_error' : code.toLowerCase(), message } });
    }
  });
}
