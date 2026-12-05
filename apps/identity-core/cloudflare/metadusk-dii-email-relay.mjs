const OIDC_ISSUER = "https://dii-aws-oidc.trademate.cfd/aws-email-oidc";
const JWKS_URL = OIDC_ISSUER + "/jwks";
const RELAY_AUDIENCE = "metadusk-dii-email-relay";
const RESEND_ENDPOINT = "https://api.resend.com/emails";
const FROM = "Metadusk Identity <onboarding@resend.dev>";
const TEST_RECIPIENT = "delivered@resend.dev";
const encoder = new TextEncoder();
let cachedJwks = null;
let cachedJwksUntil = 0;

const validEmail = value => typeof value === "string" && value.length <= 254 &&
  /^[A-Za-z0-9.!#$%&'*+/=?^`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?\.[A-Za-z]{2,}$/.test(value);

function decodeBase64Url(value) {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = base64 + "=".repeat((4 - base64.length % 4) % 4);
  const binary = atob(padded);
  return Uint8Array.from(binary, character => character.charCodeAt(0));
}
function decodeJsonPart(value) {
  return JSON.parse(new TextDecoder().decode(decodeBase64Url(value)));
}
async function readLimitedJson(request, maxBytes) {
  const reader = request.body?.getReader();
  if (!reader) return {};
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        await reader.cancel();
        throw Object.assign(new Error("Payload too large."), { status: 413 });
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return JSON.parse(new TextDecoder().decode(bytes));
}
async function getJwks() {
  if (cachedJwks && cachedJwksUntil > Date.now()) return cachedJwks;
  const response = await fetch(JWKS_URL, {
    headers: { accept: "application/json" },
    signal: AbortSignal.timeout(5000),
    redirect: "manual"
  });
  if (!response.ok) throw new Error("DII public signing keys are unavailable.");
  const document = await response.json();
  if (!document || !Array.isArray(document.keys) || document.keys.length < 1 || document.keys.length > 10) {
    throw new Error("DII public signing key set is invalid.");
  }
  cachedJwks = document.keys.filter(key => key.kty === "EC" && key.crv === "P-384" && key.alg === "ES384" &&
    key.use === "sig" && typeof key.kid === "string" && typeof key.x === "string" && typeof key.y === "string");
  if (cachedJwks.length < 1) throw new Error("DII ES384 signing key is unavailable.");
  cachedJwksUntil = Date.now() + 300000;
  return cachedJwks;
}
async function verifyRelayAssertion(request, purpose) {
  const authorization = request.headers.get("authorization") || "";
  const match = /^Bearer ([A-Za-z0-9_.-]{100,4096})$/.exec(authorization);
  if (!match) return false;
  const parts = match[1].split(".");
  if (parts.length !== 3) return false;
  let header, claims;
  try {
    header = decodeJsonPart(parts[0]);
    claims = decodeJsonPart(parts[1]);
  } catch { return false; }
  const now = Math.floor(Date.now() / 1000);
  if (header.alg !== "ES384" || header.typ !== "JWT" || typeof header.kid !== "string" ||
      claims.iss !== OIDC_ISSUER || claims.sub !== "metadusk-dii-identity" ||
      claims.aud !== RELAY_AUDIENCE || claims.purpose !== purpose ||
      !Number.isInteger(claims.iat) || !Number.isInteger(claims.exp) ||
      claims.iat > now + 30 || claims.exp <= now || claims.exp - claims.iat > 60 ||
      typeof claims.jti !== "string" || claims.jti.length < 20) return false;
  try {
    const keys = await getJwks();
    const jwk = keys.find(key => key.kid === header.kid);
    if (!jwk) return false;
    const publicKey = await crypto.subtle.importKey("jwk", jwk, {
      name: "ECDSA", namedCurve: "P-384"
    }, false, ["verify"]);
    return await crypto.subtle.verify({
      name: "ECDSA", hash: "SHA-384"
    }, publicKey, decodeBase64Url(parts[2]), encoder.encode(parts[0] + "." + parts[1]));
  } catch {
    return false;
  }
}

async function sendResend(input, env) {
  const response = await fetch(RESEND_ENDPOINT, {
    method: "POST",
    headers: {
      authorization: "Bearer " + env.RESEND_API_KEY,
      "content-type": "application/json",
      "Idempotency-Key": input.idempotencyKey
    },
    body: JSON.stringify({
      from: FROM,
      to: [input.to],
      subject: input.subject,
      text: input.text,
      tags: [
        { name: "service", value: "metadusk-identity" },
        { name: "purpose", value: input.purpose }
      ]
    }),
    signal: AbortSignal.timeout(10000),
    redirect: "manual"
  });
  if (!response.ok) {
    // Do not expose provider response bodies, recipient data, or credentials to callers.
    throw new Error("Resend rejected the transactional email (" + response.status + ").");
  }
  const result = await response.json();
  if (typeof result.id !== "string" || result.id.length > 128) {
    throw new Error("Resend returned an invalid message identifier.");
  }
  return { accepted: true, messageId: result.id };
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === "GET" && url.pathname === "/health") {
      const configured = Boolean(env.RESEND_API_KEY && env.RESEND_API_KEY.startsWith("re_"));
      try {
        const keys = await getJwks();
        return Response.json({
          configured: Boolean(keys.length && configured),
          jwksAvailable: true,
          resendConfigured: configured,
          keyCount: keys.length,
          jwksUrl: JWKS_URL
        });
      } catch (error) {
        return Response.json({
          configured: false,
          jwksAvailable: false,
          resendConfigured: configured,
          jwksUrl: JWKS_URL,
          error: String(error?.message || "unknown").slice(0, 160)
        }, { status: 503 });
      }
    }
    if (request.method === "GET" && url.pathname === "/health/provider") {
      if (!env.RESEND_API_KEY || !env.RESEND_API_KEY.startsWith("re_")) {
        return Response.json({ configured: false, resendReady: false }, { status: 503 });
      }
      if (!await verifyRelayAssertion(request, "email_provider_check")) {
        return new Response("Unauthorized", { status: 401 });
      }
      return Response.json({ configured: true, resendReady: true });
    }
    if (request.method !== "POST" || url.pathname !== "/send") return new Response("Not found", { status: 404 });
    if (!env.RESEND_API_KEY || !env.RESEND_API_KEY.startsWith("re_")) {
      return new Response("Email relay not configured", { status: 503 });
    }
    if (Number(request.headers.get("content-length") || 0) > 16000) return new Response("Payload too large", { status: 413 });

    let input;
    try {
      input = await readLimitedJson(request, 16000);
    } catch (error) {
      if (error?.status === 413) return new Response("Payload too large", { status: 413 });
      return new Response("Invalid JSON", { status: 400 });
    }
    const { to, subject, text, purpose, idempotencyKey } = input || {};
    if (!validEmail(to) || typeof subject !== "string" || subject.length > 160 ||
        typeof text !== "string" || text.length > 10000 ||
        !["email_verification", "password_reset"].includes(purpose) ||
        typeof idempotencyKey !== "string" || !/^dii-[a-f0-9]{64}$/.test(idempotencyKey)) {
      return new Response("Invalid email payload", { status: 400 });
    }
    // This branch is intentionally test-only: never send to a real mailbox before domain verification and release approval.
    if (to.toLowerCase() !== TEST_RECIPIENT) return new Response("Test mode only: recipient is restricted.", { status: 403 });
    if (!await verifyRelayAssertion(request, purpose)) return new Response("Unauthorized", { status: 401 });
    try {
      return Response.json(await sendResend({ to, subject, text, purpose, idempotencyKey }, env));
    } catch {
      return new Response("Email delivery failed", { status: 502 });
    }
  }
};
