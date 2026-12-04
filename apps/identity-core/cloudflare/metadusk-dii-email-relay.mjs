const FROM = "founder@trademate.cfd";
const REGION = "eu-north-1";
const ROLE_ARN = "arn:aws:iam::661406600284:role/MetaduskDIISESSendEmailTaskRole";
const TOKEN_ENDPOINT = "https://dii-aws-oidc-token.trademate.cfd/aws-email-oidc/token";
const OIDC_ISSUER = "https://dii-aws-oidc.trademate.cfd/aws-email-oidc";
const JWKS_URL = OIDC_ISSUER + "/jwks";
const RELAY_AUDIENCE = "metadusk-dii-email-relay";
const encoder = new TextEncoder();
let cachedJwks = null;
let cachedJwksUntil = 0;

const hex = bytes => [...new Uint8Array(bytes)].map(value => value.toString(16).padStart(2, "0")).join("");
const sha256 = async value => hex(await crypto.subtle.digest("SHA-256", encoder.encode(value)));
const hmac = async (key, value) => crypto.subtle.sign("HMAC", await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]), encoder.encode(value));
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

async function signingKey(secret, date) {
  const dateKey = await hmac(encoder.encode("AWS4" + secret), date);
  const regionKey = await hmac(dateKey, REGION);
  const serviceKey = await hmac(regionKey, "ses");
  return hmac(serviceKey, "aws4_request");
}
async function sign(secret, date, stringToSign) {
  const key = await signingKey(secret, date);
  return hex(await crypto.subtle.sign("HMAC", await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]), encoder.encode(stringToSign)));
}
function xmlValue(xml, name) {
  const match = new RegExp("<" + name + ">([^<]+)</" + name + ">").exec(xml);
  if (!match) throw new Error("AWS STS response is incomplete.");
  return match[1].replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'");
}
async function getTemporaryCredentials(env) {
  const tokenResponse = await fetch(TOKEN_ENDPOINT, {
    method: "POST",
    headers: {
      "CF-Access-Client-Id": env.CF_ACCESS_CLIENT_ID,
      "CF-Access-Client-Secret": env.CF_ACCESS_CLIENT_SECRET,
      "content-type": "application/json"
    },
    body: JSON.stringify({ grant_type: "client_credentials" }),
    signal: AbortSignal.timeout(8000),
    redirect: "manual"
  });
  if (!tokenResponse.ok) throw new Error("DII workload token endpoint rejected the request.");
  const token = await tokenResponse.json();
  if (typeof token.id_token !== "string" || token.id_token.length > 12000 ||
      !Number.isInteger(token.expires_in) || token.expires_in < 60) {
    throw new Error("DII workload token response is invalid.");
  }

  const form = new URLSearchParams({
    Action: "AssumeRoleWithWebIdentity",
    Version: "2011-06-15",
    RoleArn: ROLE_ARN,
    RoleSessionName: "metadusk-dii-email-relay",
    WebIdentityToken: token.id_token,
    DurationSeconds: "900"
  });
  const stsResponse = await fetch("https://sts." + REGION + ".amazonaws.com/", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: form.toString(),
    signal: AbortSignal.timeout(8000),
    redirect: "manual"
  });
  const xml = await stsResponse.text();
  if (!stsResponse.ok) throw new Error("AWS STS rejected the DII workload identity (" + stsResponse.status + ").");
  const credentials = {
    accessKeyId: xmlValue(xml, "AccessKeyId"),
    secretAccessKey: xmlValue(xml, "SecretAccessKey"),
    sessionToken: xmlValue(xml, "SessionToken"),
    expiration: xmlValue(xml, "Expiration")
  };
  if (!/^ASIA[A-Z0-9]{16}$/.test(credentials.accessKeyId) ||
      credentials.secretAccessKey.length < 30 || credentials.sessionToken.length < 100 ||
      !Number.isFinite(Date.parse(credentials.expiration)) || Date.parse(credentials.expiration) <= Date.now() + 60000) {
    throw new Error("AWS STS returned invalid or near-expiry credentials.");
  }
  return credentials;
}
async function sendSes(credentials, input) {
  const amzDate = new Date().toISOString().replace(/[:-]|\.\d{3}/g, "");
  const date = amzDate.slice(0, 8);
  const body = JSON.stringify({
    FromEmailAddress: FROM,
    Destination: { ToAddresses: [input.to] },
    Content: { Simple: { Subject: { Data: input.subject, Charset: "UTF-8" }, Body: { Text: { Data: input.text, Charset: "UTF-8" } } } },
    EmailTags: [{ Name: "service", Value: "metadusk-identity" }, { Name: "purpose", Value: input.purpose }]
  });
  const host = "email." + REGION + ".amazonaws.com";
  const payloadHash = await sha256(body);
  const canonicalHeadersMap = {
    "content-type": "application/json",
    host,
    "x-amz-content-sha256": payloadHash,
    "x-amz-date": amzDate,
    "x-amz-security-token": credentials.sessionToken
  };
  const names = Object.keys(canonicalHeadersMap).sort();
  const canonicalHeaders = names.map(name => name + ":" + canonicalHeadersMap[name].trim() + "\n").join("");
  const signedNames = names.join(";");
  const canonicalRequest = ["POST", "/v2/email/outbound-emails", "", canonicalHeaders, signedNames, payloadHash].join("\n");
  const scope = date + "/" + REGION + "/ses/aws4_request";
  const stringToSign = ["AWS4-HMAC-SHA256", amzDate, scope, await sha256(canonicalRequest)].join("\n");
  const signature = await sign(credentials.secretAccessKey, date, stringToSign);
  const response = await fetch("https://" + host + "/v2/email/outbound-emails", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-amz-date": amzDate,
      "x-amz-content-sha256": payloadHash,
      "x-amz-security-token": credentials.sessionToken,
      authorization: "AWS4-HMAC-SHA256 Credential=" + credentials.accessKeyId + "/" + scope +
        ", SignedHeaders=" + signedNames + ", Signature=" + signature
    },
    body,
    signal: AbortSignal.timeout(10000),
    redirect: "manual"
  });
  if (!response.ok) throw new Error("SES rejected the email (" + response.status + ").");
  const result = await response.json();
  return { accepted: true, messageId: result.MessageId || null };
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === "GET" && url.pathname === "/health/sts") {
      if (!env.CF_ACCESS_CLIENT_ID || !env.CF_ACCESS_CLIENT_SECRET) {
        return Response.json({ configured: false, awsStsAssumeRole: false }, { status: 503 });
      }
      if (!await verifyRelayAssertion(request, "aws_sts_check")) return new Response("Unauthorized", { status: 401 });
      try {
        await getTemporaryCredentials(env);
        return Response.json({ configured: true, awsStsAssumeRole: true });
      } catch {
        return Response.json({ configured: false, awsStsAssumeRole: false }, { status: 502 });
      }
    }
    if (request.method === "GET" && url.pathname === "/health") {
      const accessConfigured = Boolean(env.CF_ACCESS_CLIENT_ID && env.CF_ACCESS_CLIENT_SECRET);
      try {
        const keys = await getJwks();
        return Response.json({
          configured: Boolean(keys.length && accessConfigured),
          jwksAvailable: true,
          accessConfigured,
          keyCount: keys.length,
          jwksUrl: JWKS_URL,
        });
      } catch (error) {
        return Response.json({
          configured: false,
          jwksAvailable: false,
          accessConfigured,
          jwksUrl: JWKS_URL,
          error: String(error?.message || "unknown").slice(0, 160),
        }, { status: 503 });
      }
    }
    if (request.method !== "POST" || url.pathname !== "/send") return new Response("Not found", { status: 404 });
    if (!env.CF_ACCESS_CLIENT_ID || !env.CF_ACCESS_CLIENT_SECRET) {
      return new Response("Email relay not configured", { status: 503 });
    }
    if (Number(request.headers.get("content-length") || 0) > 16000) return new Response("Payload too large", { status: 413 });

    let input;
    try { input = await request.json(); } catch { return new Response("Invalid JSON", { status: 400 }); }
    const { to, subject, text, purpose } = input || {};
    if (!validEmail(to) || typeof subject !== "string" || subject.length > 160 ||
        typeof text !== "string" || text.length > 10000 ||
        !["email_verification", "password_reset"].includes(purpose)) {
      return new Response("Invalid email payload", { status: 400 });
    }
    if (!await verifyRelayAssertion(request, purpose)) return new Response("Unauthorized", { status: 401 });
    try {
      const credentials = await getTemporaryCredentials(env);
      return Response.json(await sendSes(credentials, { to, subject, text, purpose }));
    } catch {
      return new Response("Email delivery failed", { status: 502 });
    }
  }
};
