import test from "node:test";
import assert from "node:assert/strict";
import { sigV4Internals, signLambdaFunctionUrlRequest } from "../src/aws-sigv4.mjs";

const url = "https://abc123.lambda-url.eu-north-1.on.aws/v1/check?z=2&a=hello+world&a=%2F";
const credentials = {
  accessKeyId: "AKIAIOSFODNN7EXAMPLE",
  secretAccessKey: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
  region: "eu-north-1",
  now: new Date("2026-12-02T12:34:56.000Z"),
};

test("canonical path and query use AWS percent-encoding and stable sorting", () => {
  assert.equal(sigV4Internals.canonicalPath("/a%20b/c%2Fd"), "/a%20b/c%2Fd");
  const query = new URL(url).searchParams;
  assert.equal(sigV4Internals.canonicalQuery(query), "a=%2F&a=hello%20world&z=2");
});

test("signs the exact method, URL and body with Lambda service scope", async () => {
  const body = new TextEncoder().encode('{"sandbox":true}');
  const headers = await signLambdaFunctionUrlRequest({ ...credentials, url, method: "POST", body });
  assert.equal(headers.get("x-amz-date"), "20261202T123456Z");
  assert.match(headers.get("x-amz-content-sha256"), /^[0-9a-f]{64}$/);
  assert.match(headers.get("authorization"),
    /^AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE\/20261202\/eu-north-1\/lambda\/aws4_request, SignedHeaders=host;x-amz-content-sha256;x-amz-date, Signature=[0-9a-f]{64}$/);
});

test("includes temporary credential session token in the signed headers", async () => {
  const headers = await signLambdaFunctionUrlRequest({
    ...credentials, url, method: "GET", sessionToken: "synthetic-session-token",
  });
  assert.equal(headers.get("x-amz-security-token"), "synthetic-session-token");
  assert.match(headers.get("authorization"), /SignedHeaders=host;x-amz-content-sha256;x-amz-date;x-amz-security-token,/);
});

test("rejects non-HTTPS, non-Lambda, and cross-region destinations", async () => {
  for (const invalid of [
    "http://abc.lambda-url.eu-north-1.on.aws/",
    "https://example.com/",
    "https://abc.lambda-url.us-east-1.on.aws/",
    "https://nested.attacker.lambda-url.eu-north-1.on.aws/",
    "https://abc.lambda-url.eu.north.1.on.aws/",
    "https://user:pass@abc.lambda-url.eu-north-1.on.aws/",
  ]) {
    await assert.rejects(
      signLambdaFunctionUrlRequest({ ...credentials, url: invalid, method: "GET" }),
      /Lambda Function URL/,
    );
  }
});

test("rejects malformed AWS Region identifiers before signing", async () => {
  await assert.rejects(
    signLambdaFunctionUrlRequest({ ...credentials, region: "eu.north.1", url: "https://abc.lambda-url.eu.north.1.on.aws/v1/check", method: "GET" }),
    /Lambda Function URL/,
  );
});

test("rejects missing credentials and invalid signing time", async () => {
  await assert.rejects(
    signLambdaFunctionUrlRequest({ ...credentials, secretAccessKey: "", url, method: "GET" }),
    /signing credentials/,
  );
  await assert.rejects(
    signLambdaFunctionUrlRequest({ ...credentials, now: "not-a-date", url, method: "GET" }),
    /signing time/,
  );
});
