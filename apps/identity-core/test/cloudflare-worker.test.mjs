import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/cloudflare-worker.mjs";

test("liveness is local and does not require a backend", async () => {
  const response = await worker.fetch(new Request("https://identity.example/health/live"), {});
  assert.equal(response.status, 200);
  assert.equal((await response.json()).status, "alive");
});

test("readiness fails closed when the service binding is absent", async () => {
  const response = await worker.fetch(new Request("https://identity.example/health/ready"), {});
  assert.equal(response.status, 503);
  assert.equal((await response.json()).reason, "identity_backend_binding_missing");
});

test("readiness reflects backend health and does not leak backend response", async () => {
  const env = { IDENTITY_BACKEND: { fetch: async request => {
    assert.equal(new URL(request.url).pathname, "/health/ready");
    return new Response("private backend detail", { status: 200 });
  } } };
  const response = await worker.fetch(new Request("https://identity.example/health/ready"), env);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { service: "metadusk-identity-edge", status: "ready" });
});

test("API requests use only the fixed service binding and preserve auth/cookie headers", async () => {
  let observed;
  const env = { IDENTITY_BACKEND: { fetch: async request => {
    observed = request;
    return new Response(JSON.stringify({ ok: true }), { status: 201, headers: { "content-type": "application/json" } });
  } } };
  const request = new Request("https://identity.example/v1/sessions?source=web", {
    method: "POST",
    headers: { authorization: "Bearer synthetic-token", cookie: "__Host-mdi_session=synthetic" },
    body: JSON.stringify({ email: "test@example.invalid" }),
  });
  const response = await worker.fetch(request, env);
  assert.equal(new URL(observed.url).origin, "https://metadusk-identity-backend.internal");
  assert.equal(new URL(observed.url).pathname, "/v1/sessions");
  assert.equal(new URL(observed.url).search, "?source=web");
  assert.equal(observed.headers.get("authorization"), "Bearer synthetic-token");
  assert.equal(observed.headers.get("cookie"), "__Host-mdi_session=synthetic");
  assert.equal(response.status, 201);
  assert.equal(response.headers.get("cache-control"), "no-store");
});

test("backend failures return a generic 503 without exposing exception text", async () => {
  const env = { IDENTITY_BACKEND: { fetch: async () => { throw new Error("secret host and credentials"); } } };
  const response = await worker.fetch(new Request("https://identity.example/v1/identities"), env);
  assert.equal(response.status, 503);
  const body = await response.text();
  assert.equal(body.includes("secret host"), false);
  assert.match(body, /identity_backend_unavailable/);
});
