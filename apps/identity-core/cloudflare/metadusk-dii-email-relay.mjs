const FROM = "founder@trademate.cfd";
const REGION = "eu-north-1";
const ROLE_ARN = "arn:aws:iam::661406600284:role/MetaduskDIISESSendEmailTaskRole";
const TOKEN_ENDPOINT = "https://dii-aws-oidc-token.staging.trademate.cfd/aws-email-oidc/token";
const encoder = new TextEncoder();
const hex = bytes => [...new Uint8Array(bytes)].map(value => value.toString(16).padStart(2, "0")).join("");
const sha256 = async value => hex(await crypto.subtle.digest("SHA-256", encoder.encode(value)));
const hmac = async (key, value) => crypto.subtle.sign("HMAC", await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]), encoder.encode(value));
const validEmail = value => typeof value === "string" && value.length <= 254 &&
  /^[A-Za-z0-9.!#$%&'*+/=?^`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?\.[A-Za-z]{2,}$/.test(value);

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
    headers: { "CF-Access-Client-Id": env.CF_ACCESS_CLIENT_ID, "CF-Access-Client-Secret": env.CF_ACCESS_CLIENT_SECRET, "content-type": "application/json" },
    body: JSON.stringify({ grant_type: "client_credentials" }),
    signal: AbortSignal.timeout(8000),
    redirect: "error"
  });
  if (!tokenResponse.ok) throw new Error("DII workload token endpoint rejected the request.");
  const token = await tokenResponse.json();
  if (typeof token.access_token !== "string" || token.access_token.length > 12000 ||
      token.token_type !== "Bearer" || !Number.isInteger(token.expires_in) || token.expires_in < 60) {
    throw new Error("DII workload token response is invalid.");
  }

  const form = new URLSearchParams({
    Action: "AssumeRoleWithWebIdentity",
    Version: "2011-06-15",
    RoleArn: ROLE_ARN,
    RoleSessionName: "metadusk-dii-email-relay",
    WebIdentityToken: token.access_token,
    DurationSeconds: "900"
  });
  const stsResponse = await fetch("https://sts." + REGION + ".amazonaws.com/", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: form.toString(),
    signal: AbortSignal.timeout(8000),
    redirect: "error"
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
async function sendSes(env, credentials, input) {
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
    redirect: "error"
  });
  if (!response.ok) throw new Error("SES rejected the email (" + response.status + ").");
  const result = await response.json();
  return { accepted: true, messageId: result.MessageId || null };
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === "GET" && url.pathname === "/health") {
      if (!env.RELAY_AUTH_TOKEN || request.headers.get("authorization") !== "Bearer " + env.RELAY_AUTH_TOKEN) {
        return new Response("Unauthorized", { status: 401 });
      }
      return Response.json({
        configured: Boolean(env.CF_ACCESS_CLIENT_ID && env.CF_ACCESS_CLIENT_SECRET)
      });
    }
    if (request.method !== "POST" || url.pathname !== "/send") return new Response("Not found", { status: 404 });
    if (!env.RELAY_AUTH_TOKEN || request.headers.get("authorization") !== "Bearer " + env.RELAY_AUTH_TOKEN) {
      return new Response("Unauthorized", { status: 401 });
    }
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
    try {
      const credentials = await getTemporaryCredentials(env);
      return Response.json(await sendSes(env, credentials, { to, subject, text, purpose }));
    } catch {
      return new Response("Email delivery failed", { status: 502 });
    }
  }
};
