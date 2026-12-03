import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/cloudflare-worker.mjs";

const config = {
  IDENTITY_BACKEND_URL: "https://abc123.lambda-url.eu-north-1.on.aws/",
  IDENTITY_BACKEND_REGION: "eu-north-1",
  AWS_ACCESS_KEY_ID: "AKIAIOSFODNN7EXAMPLE",
  AWS_SECRET_ACCESS_KEY: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
};

async function withFetch(mock, operation) {
  const previous = globalThis.fetch;
  globalThis.fetch = mock;
  try { return await operation(); }
  finally { globalThis.fetch = previous; }
}

test("liveness is local and does not require a configured backend", async () => {
  const response = await worker.fetch(new Request("https://identity.example/health/live"), {});
  assert.equal(response.status, 200);
  assert.equal((await response.json()).status, "alive");
});

test("readiness fails closed when the signed Lambda backend is not configured", async () => {
  const response = await worker.fetch(new Request("https://identity.example/health/ready"), {});
  assert.equal(response.status, 503);
  assert.equal((await response.json()).reason, "identity_backend_not_configured");
});

test("readiness reflects the private backend health without leaking its response", async () => {
  await withFetch(async request => {
    assert.equal(new URL(request.url).pathname, "/health/ready");
    assert.match(request.headers.get("authorization"), /^AWS4-HMAC-SHA256 /);
    return new Response("private backend detail", { status: 200 });
  }, async () => {
    const response = await worker.fetch(new Request("https://identity.example/health/ready"), config);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { service: "metadusk-identity-edge", status: "ready" });
  });
});

test("API calls are SigV4-signed and preserve client auth in a separate trusted header", async () => {
  await withFetch(async request => {
    assert.equal(new URL(request.url).origin, "https://abc123.lambda-url.eu-north-1.on.aws");
    assert.equal(new URL(request.url).pathname, "/v1/sessions");
    assert.equal(new URL(request.url).search, "?source=web");
    assert.match(request.headers.get("authorization"), /^AWS4-HMAC-SHA256 /);
    assert.equal(request.headers.get("x-mdi-client-authorization"), "Bearer synthetic-token");
    assert.equal(request.headers.get("cookie"), "__Host-mdi_session=synthetic");
    assert.equal(request.headers.get("x-forwarded-host"), "identity.example");
    assert.equal(request.headers.get("x-forwarded-proto"), "https");
    assert.equal(request.headers.has("x-forwarded-for"), false);
    assert.equal(request.headers.get("cache-control"), "no-store");
    return new Response(JSON.stringify({ ok: true }), { status: 201, headers: { "content-type": "application/json" } });
  }, async () => {
    const request = new Request("https://identity.example/v1/sessions?source=web", {
      method: "POST",
      headers: { authorization: "Bearer synthetic-token", cookie: "__Host-mdi_session=synthetic" },
      body: JSON.stringify({ email: "test@example.invalid" }),
    });
    const response = await worker.fetch(request, config);
    assert.equal(response.status, 201);
    assert.equal(response.headers.get("cache-control"), "no-store");
  });
});

test("client-supplied proxy and AWS signing headers are stripped", async () => {
  await withFetch(async request => {
    assert.equal(request.headers.has("forwarded"), false);
    assert.equal(request.headers.has("x-forwarded-for"), false);
    assert.equal(request.headers.get("x-forwarded-host"), "identity.example");
    assert.equal(request.headers.get("x-forwarded-proto"), "https");
    assert.equal(request.headers.has("x-real-ip"), false);
    assert.equal(request.headers.has("x-amz-date"), true);
    assert.equal(request.headers.get("x-mdi-client-authorization"), "Bearer trusted-from-auth");
    return new Response("ok");
  }, async () => {
    const request = new Request("https://identity.example/v1/check", {
      headers: {
        authorization: "Bearer trusted-from-auth",
        forwarded: "for=203.0.113.99;host=attacker.example;proto=http",
        "x-forwarded-for": "203.0.113.99",
        "x-forwarded-host": "attacker.example",
        "x-forwarded-proto": "http",
        "x-real-ip": "203.0.113.99",
        "x-amz-date": "spoofed",
        "x-amz-content-sha256": "spoofed",
      },
    });
    await worker.fetch(request, config);
  });
});

test("path beginning with double slash cannot override the Lambda Function URL origin", async () => {
  await withFetch(async request => {
    assert.equal(new URL(request.url).origin, "https://abc123.lambda-url.eu-north-1.on.aws");
    assert.equal(new URL(request.url).pathname, "//attacker.example/collect");
    return new Response("ok");
  }, async () => {
    await worker.fetch(new Request("https://identity.example//attacker.example/collect?x=1"), config);
  });
});

test("oversized request bodies are rejected before reaching AWS", async () => {
  let called = false;
  await withFetch(async () => { called = true; return new Response("unexpected"); }, async () => {
    const request = new Request("https://identity.example/v1/identities", {
      method: "POST",
      body: "x".repeat(16 * 1024 + 1),
    });
    const response = await worker.fetch(request, config);
    assert.equal(response.status, 413);
    assert.equal(called, false);
  });
});

test("internal backend redirects are rewritten to the public request origin", async () => {
  await withFetch(async () => new Response(null, {
    status: 302,
    headers: { location: "https://abc123.lambda-url.eu-north-1.on.aws/authorize?client=web" },
  }), async () => {
    const response = await worker.fetch(new Request("https://identity.example/login"), config);
    assert.equal(response.status, 302);
    assert.equal(response.headers.get("location"), "https://identity.example/authorize?client=web");
  });
});

test("backend failures return a generic 503 without exposing exception text", async () => {
  await withFetch(async () => { throw new Error("secret host and credentials"); }, async () => {
    const response = await worker.fetch(new Request("https://identity.example/v1/identities"), config);
    assert.equal(response.status, 503);
    const body = await response.text();
    assert.equal(body.includes("secret host"), false);
    assert.match(body, /identity_backend_unavailable/);
  });
});

test("malformed AWS Region configuration fails closed", async () => {
  const response = await worker.fetch(new Request("https://identity.example/health/ready"), {
    ...config,
    IDENTITY_BACKEND_REGION: "eu.north.1",
    IDENTITY_BACKEND_URL: "https://abc123.lambda-url.eu.north.1.on.aws/",
  });
  assert.equal(response.status, 503);
});

test("malformed and non-HTTPS backend URLs fail closed", async () => {
  for (const backend of [
    "http://abc123.lambda-url.eu-north-1.on.aws/",
    "https://example.com/",
    "https://abc123.lambda-url.us-east-1.on.aws/",
    "https://nested.attacker.lambda-url.eu-north-1.on.aws/",
    "https://abc123.lambda-url.eu.north.1.on.aws/",
    "https://user:pass@abc123.lambda-url.eu-north-1.on.aws/",
  ]) {
    const response = await worker.fetch(new Request("https://identity.example/health/ready"), {
      ...config, IDENTITY_BACKEND_URL: backend,
    });
    assert.equal(response.status, 503);
  }
});
