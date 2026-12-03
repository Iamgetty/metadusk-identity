const encoder = new TextEncoder();
const AWS_REGION_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*-\\d+$/;

export function isLambdaFunctionUrlHost(hostname, region) {
  if (typeof hostname !== "string" || typeof region !== "string" ||
      !AWS_REGION_PATTERN.test(region)) return false;
  const suffix = ".lambda-url." + region + ".on.aws";
  if (!hostname.endsWith(suffix)) return false;
  const functionId = hostname.slice(0, -suffix.length);
  // A Function URL has exactly one DNS label before lambda-url; accepting
  // multiple labels would broaden the configured destination unnecessarily.
  return /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(functionId);
}

function hex(bytes) {
  return [...new Uint8Array(bytes)].map(value => value.toString(16).padStart(2, "0")).join("");
}

function awsEncode(value) {
  return encodeURIComponent(value).replace(/[!'()*]/g, character =>
    "%" + character.charCodeAt(0).toString(16).toUpperCase(),
  );
}

function canonicalPath(pathname) {
  return pathname.split("/").map(segment => awsEncode(decodeURIComponent(segment))).join("/") || "/";
}

function canonicalQuery(searchParams) {
  const entries = [...searchParams.entries()].map(([key, value]) => [awsEncode(key), awsEncode(value)]);
  entries.sort((a, b) => a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0);
  return entries.map(([key, value]) => key + "=" + value).join("&");
}

async function sha256(value) {
  return hex(await crypto.subtle.digest("SHA-256", value));
}

async function hmac(key, value) {
  const imported = await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", imported, encoder.encode(value)));
}

function dateParts(date) {
  const iso = date.toISOString();
  const timestamp = iso.slice(0, 19).replace(/[-:]/g, "") + "Z";
  return { timestamp, day: timestamp.slice(0, 8) };
}

/**
 * Creates AWS Signature Version 4 headers for an AWS Lambda Function URL.
 * The caller must use the returned headers on the exact URL, method and body
 * supplied here. The URL must be HTTPS and point to the expected regional
 * Lambda Function URL host.
 */
export async function signLambdaFunctionUrlRequest({
  url,
  method,
  headers = new Headers(),
  body = new Uint8Array(),
  accessKeyId,
  secretAccessKey,
  sessionToken,
  region,
  now = new Date(),
}) {
  const target = new URL(url);
  if (target.protocol !== "https:" || target.username || target.password || target.port ||
      target.hash || target.pathname === "" || !/^[a-z0-9-]{3,32}$/.test(region ?? "") ||
      !isLambdaFunctionUrlHost(target.hostname, region)) {
    throw new TypeError("A valid HTTPS Lambda Function URL in the configured AWS Region is required.");
  }
  if (typeof accessKeyId !== "string" || !/^[A-Z0-9]{16,32}$/.test(accessKeyId) ||
      typeof secretAccessKey !== "string" || secretAccessKey.length < 32 || secretAccessKey.length > 128) {
    throw new TypeError("Valid AWS signing credentials are required.");
  }
  if (sessionToken !== undefined && (typeof sessionToken !== "string" || !sessionToken || sessionToken.length > 4096)) {
    throw new TypeError("AWS session token is invalid.");
  }
  if (!(body instanceof Uint8Array)) throw new TypeError("Request body must be a Uint8Array.");
  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) throw new TypeError("A valid signing time is required.");

  const requestHeaders = new Headers(headers);
  const { timestamp, day } = dateParts(now);
  const payloadHash = await sha256(body);
  requestHeaders.set("x-amz-date", timestamp);
  requestHeaders.set("x-amz-content-sha256", payloadHash);
  if (sessionToken) requestHeaders.set("x-amz-security-token", sessionToken);
  else requestHeaders.delete("x-amz-security-token");

  const signedNames = ["host", "x-amz-content-sha256", "x-amz-date"];
  if (sessionToken) signedNames.push("x-amz-security-token");
  signedNames.sort();
  const canonicalHeaders = signedNames.map(name => {
    const value = name === "host" ? target.host : requestHeaders.get(name);
    if (typeof value !== "string" || !value) throw new TypeError("Required SigV4 header is missing.");
    return name + ":" + value.trim().replace(/\s+/g, " ") + "\n";
  }).join("");
  const signedHeaders = signedNames.join(";");
  const canonicalRequest = [
    String(method).toUpperCase(),
    canonicalPath(target.pathname),
    canonicalQuery(target.searchParams),
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join("\n");
  const scope = day + "/" + region + "/lambda/aws4_request";
  const stringToSign = [
    "AWS4-HMAC-SHA256",
    timestamp,
    scope,
    await sha256(encoder.encode(canonicalRequest)),
  ].join("\n");

  const dateKey = await hmac(encoder.encode("AWS4" + secretAccessKey), day);
  const regionKey = await hmac(dateKey, region);
  const serviceKey = await hmac(regionKey, "lambda");
  const signingKey = await hmac(serviceKey, "aws4_request");
  const signature = hex(await crypto.subtle.sign(
    "HMAC",
    await crypto.subtle.importKey("raw", signingKey, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]),
    encoder.encode(stringToSign),
  ));
  requestHeaders.set("authorization",
    "AWS4-HMAC-SHA256 Credential=" + accessKeyId + "/" + scope +
    ", SignedHeaders=" + signedHeaders + ", Signature=" + signature);
  return requestHeaders;
}

export const sigV4Internals = Object.freeze({ awsEncode, canonicalPath, canonicalQuery });
