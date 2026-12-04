const FROM = "founder@trademate.cfd";
const REGION = "eu-north-1";
const encoder = new TextEncoder();
const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, "0")).join("");
const sha256 = async s => hex(await crypto.subtle.digest("SHA-256", encoder.encode(s)));
const hmac = async (key, value) => crypto.subtle.sign("HMAC", await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]), encoder.encode(value));
const validEmail = v => typeof v === "string" && v.length <= 254 && /^[A-Za-z0-9.!#$%&'*+/=?^`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?\.[A-Za-z]{2,}$/.test(v);

async function sign(secret, date, stringToSign) {
  const dateKey = await hmac(encoder.encode("AWS4" + secret), date);
  const regionKey = await hmac(dateKey, REGION);
  const serviceKey = await hmac(regionKey, "ses");
  const signingKey = await hmac(serviceKey, "aws4_request");
  return hex(await crypto.subtle.sign("HMAC", await crypto.subtle.importKey("raw", signingKey, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]), encoder.encode(stringToSign)));
}

export default {
  async fetch(request, env) {
    if (request.method === "GET" && new URL(request.url).pathname === "/health") {
      const configured = Boolean(env.RELAY_AUTH_TOKEN && env.AWS_ACCESS_KEY_ID && env.AWS_SECRET_ACCESS_KEY);
      if (request.headers.get("authorization") !== "Bearer " + env.RELAY_AUTH_TOKEN) return new Response("Unauthorized", { status: 401 });
      return Response.json({ configured });
    }
    if (request.method !== "POST" || new URL(request.url).pathname !== "/send") return new Response("Not found", { status: 404 });
    if (!env.RELAY_AUTH_TOKEN || !env.AWS_ACCESS_KEY_ID || !env.AWS_SECRET_ACCESS_KEY) return new Response("Email relay not configured", { status: 503 });
    if (request.headers.get("authorization") !== "Bearer " + env.RELAY_AUTH_TOKEN) return new Response("Unauthorized", { status: 401 });
    if (Number(request.headers.get("content-length") || 0) > 16000) return new Response("Payload too large", { status: 413 });

    let input;
    try { input = await request.json(); } catch { return new Response("Invalid JSON", { status: 400 }); }
    const { to, subject, text, purpose } = input || {};
    if (!validEmail(to) || typeof subject !== "string" || subject.length > 160 ||
        typeof text !== "string" || text.length > 10000 ||
        !["email_verification", "password_reset"].includes(purpose)) return new Response("Invalid email payload", { status: 400 });

    const amzDate = new Date().toISOString().replace(/[:-]|\.\d{3}/g, "");
    const date = amzDate.slice(0, 8);
    const body = JSON.stringify({
      FromEmailAddress: FROM,
      Destination: { ToAddresses: [to] },
      Content: { Simple: { Subject: { Data: subject, Charset: "UTF-8" }, Body: { Text: { Data: text, Charset: "UTF-8" } } } },
      EmailTags: [{ Name: "service", Value: "metadusk-identity" }, { Name: "purpose", Value: purpose }]
    });
    const host = "email." + REGION + ".amazonaws.com";
    const payloadHash = await sha256(body);
    const canonicalHeadersMap = { "content-type": "application/json", host, "x-amz-content-sha256": payloadHash, "x-amz-date": amzDate };
    const names = Object.keys(canonicalHeadersMap).sort();
    const canonicalHeaders = names.map(n => n + ":" + canonicalHeadersMap[n].trim() + "\n").join("");
    const signedNames = names.join(";");
    const canonicalRequest = ["POST", "/v2/email/outbound-emails", "", canonicalHeaders, signedNames, payloadHash].join("\n");
    const scope = date + "/" + REGION + "/ses/aws4_request";
    const stringToSign = ["AWS4-HMAC-SHA256", amzDate, scope, await sha256(canonicalRequest)].join("\n");
    const signature = await sign(env.AWS_SECRET_ACCESS_KEY, date, stringToSign);
    const headers = {
      "content-type": "application/json",
      "x-amz-date": amzDate,
      "x-amz-content-sha256": payloadHash,
      authorization: "AWS4-HMAC-SHA256 Credential=" + env.AWS_ACCESS_KEY_ID + "/" + scope +
        ", SignedHeaders=" + signedNames + ", Signature=" + signature
    };

    const response = await fetch("https://" + host + "/v2/email/outbound-emails", { method: "POST", headers, body, redirect: "error" });
    if (!response.ok) return new Response("SES rejected email (" + response.status + ")", { status: 502 });
    const result = await response.json();
    return Response.json({ accepted: true, messageId: result.MessageId || null });
  }
};
