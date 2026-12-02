import { handleSigningRequest } from './cloudflare-signing-worker.mjs';
import { signLambdaFunctionUrlRequest } from "./aws-sigv4.mjs";

const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
  },
});

const HOP_BY_HOP_HEADERS = Object.freeze([
  "connection", "keep-alive", "proxy-authenticate", "proxy-authorization",
  "proxy-connection", "te", "trailer", "transfer-encoding", "upgrade",
]);
const MAX_REQUEST_BYTES = 16 * 1024;

function stripHopByHopHeaders(headers) {
  const nominated = (headers.get("connection") ?? "")
    .split(",").map(value => value.trim().toLowerCase()).filter(Boolean);
  for (const name of HOP_BY_HOP_HEADERS) headers.delete(name);
  for (const name of nominated) {
    if (/^[!#$%&'*+.^_`|~0-9a-z-]+$/.test(name)) headers.delete(name);
  }
}

function backendConfiguration(env) {
  const region = env?.IDENTITY_BACKEND_REGION;
  const accessKeyId = env?.AWS_ACCESS_KEY_ID;
  const secretAccessKey = env?.AWS_SECRET_ACCESS_KEY;
  const sessionToken = env?.AWS_SESSION_TOKEN;
  if (typeof env?.IDENTITY_BACKEND_URL !== "string" || !region ||
      !accessKeyId || !secretAccessKey) return null;
  let url;
  try { url = new URL(env.IDENTITY_BACKEND_URL); } catch { return null; }
  if (url.protocol !== "https:" || url.username || url.password || url.port ||
      url.pathname !== "/" || url.search || url.hash ||
      !url.hostname.endsWith(".lambda-url." + region + ".on.aws")) return null;
  return { url, region, accessKeyId, secretAccessKey, ...(sessionToken ? { sessionToken } : {}) };
}

async function readBoundedBody(request) {
  if (["GET", "HEAD"].includes(request.method) || !request.body) return new Uint8Array();
  const declaredLength = request.headers.get("content-length");
  if (declaredLength !== null && /^\d+$/.test(declaredLength) && Number(declaredLength) > MAX_REQUEST_BYTES) return null;
  const reader = request.body.getReader();
  const chunks = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_REQUEST_BYTES) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const body = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body;
}

async function backendRequest(request, config) {
  const incoming = new URL(request.url);
  const target = new URL(config.url);
  // Assign path components only after constructing the fixed, validated origin.
  target.pathname = incoming.pathname;
  target.search = incoming.search;

  const headers = new Headers(request.headers);
  stripHopByHopHeaders(headers);
  headers.delete("host");
  headers.delete("forwarded");
  headers.delete("authorization");
  headers.delete("x-mdi-client-authorization");
  for (const name of [...headers.keys()]) {
    if (name.startsWith("x-forwarded-") || name.startsWith("x-amz-") || name === "x-real-ip") {
      headers.delete(name);
    }
  }
  const clientAuthorization = request.headers.get("authorization");
  if (clientAuthorization) headers.set("x-mdi-client-authorization", clientAuthorization);
  headers.set("x-forwarded-host", incoming.host);
  headers.set("x-forwarded-proto", incoming.protocol.slice(0, -1));
  headers.set("cache-control", "no-store");

  const body = await readBoundedBody(request);
  if (body === null) return { error: json({ error: "request_too_large" }, 413) };
  const signed = await signLambdaFunctionUrlRequest({
    url: target.toString(),
    method: request.method,
    headers,
    body,
    accessKeyId: config.accessKeyId,
    secretAccessKey: config.secretAccessKey,
    sessionToken: config.sessionToken,
    region: config.region,
  });
  return {
    request: new Request(target, {
      method: request.method,
      headers: signed,
      body: ["GET", "HEAD"].includes(request.method) ? undefined : body,
      redirect: "manual",
    }),
  };
}

function backendResponse(response, publicOrigin, backendOrigin) {
  const headers = new Headers(response.headers);
  stripHopByHopHeaders(headers);
  headers.set("cache-control", "no-store");
  headers.set("x-content-type-options", "nosniff");

  const location = headers.get("location");
  if (location) {
    try {
      const redirect = new URL(location, backendOrigin);
      if (redirect.origin === backendOrigin) {
        const publicUrl = new URL(publicOrigin);
        publicUrl.pathname = redirect.pathname;
        publicUrl.search = redirect.search;
        publicUrl.hash = redirect.hash;
        headers.set("location", publicUrl.toString());
      }
    } catch {
      headers.delete("location");
    }
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

async function invokeBackend(request, config) {
  const prepared = await backendRequest(request, config);
  if (prepared.error) return prepared.error;
  const response = await fetch(prepared.request);
  return backendResponse(response, new URL(request.url).origin, config.url.origin);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const signingResponse = await handleSigningRequest(request, env, url.pathname);
    if (signingResponse) return signingResponse;
    if (request.method === "GET" && url.pathname === "/health/live") {
      return json({ service: "metadusk-identity-edge", status: "alive" });
    }

    const config = backendConfiguration(env);
    if (!config) {
      return json({
        service: "metadusk-identity-edge",
        status: "not_ready",
        reason: "identity_backend_not_configured",
      }, 503);
    }

    if (request.method === "GET" && url.pathname === "/health/ready") {
      try {
        const response = await invokeBackend(request, config);
        if (!response.ok) return json({ service: "metadusk-identity-edge", status: "not_ready" }, 503);
        return json({ service: "metadusk-identity-edge", status: "ready" });
      } catch {
        return json({ service: "metadusk-identity-edge", status: "not_ready" }, 503);
      }
    }

    try {
      return await invokeBackend(request, config);
    } catch {
      return json({
        error: "identity_backend_unavailable",
        message: "Metadusk Identity is temporarily unavailable.",
      }, 503);
    }
  },
};
