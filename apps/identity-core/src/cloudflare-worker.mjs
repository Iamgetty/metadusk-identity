const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
  },
});

const INTERNAL_ORIGIN = "https://metadusk-identity-backend.internal";

function backendRequest(request) {
  const incoming = new URL(request.url);
  const target = new URL(incoming.pathname + incoming.search, INTERNAL_ORIGIN);
  const headers = new Headers(request.headers);
  headers.delete("host");
  headers.delete("connection");
  headers.delete("keep-alive");
  headers.delete("proxy-authenticate");
  headers.delete("proxy-authorization");
  headers.delete("te");
  headers.delete("trailer");
  headers.delete("transfer-encoding");
  headers.delete("upgrade");
  headers.set("cache-control", "no-store");
  return new Request(target, {
    method: request.method,
    headers,
    body: ["GET", "HEAD"].includes(request.method) ? undefined : request.body,
    redirect: "manual",
    duplex: "half",
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (request.method === "GET" && url.pathname === "/health/live") {
      return json({ service: "metadusk-identity-edge", status: "alive" });
    }

    const backend = env?.IDENTITY_BACKEND;
    if (!backend || typeof backend.fetch !== "function") {
      return json({
        service: "metadusk-identity-edge",
        status: "not_ready",
        reason: "identity_backend_binding_missing",
      }, 503);
    }

    if (request.method === "GET" && url.pathname === "/health/ready") {
      try {
        const response = await backend.fetch(backendRequest(request));
        if (!response.ok) {
          return json({ service: "metadusk-identity-edge", status: "not_ready" }, 503);
        }
        return json({ service: "metadusk-identity-edge", status: "ready" });
      } catch {
        return json({ service: "metadusk-identity-edge", status: "not_ready" }, 503);
      }
    }

    try {
      const response = await backend.fetch(backendRequest(request));
      const headers = new Headers(response.headers);
      headers.set("cache-control", "no-store");
      headers.set("x-content-type-options", "nosniff");
      return new Response(response.body, {
        status: response.status,
        statusText: response.statusText,
        headers,
      });
    } catch {
      return json({
        error: "identity_backend_unavailable",
        message: "Metadusk Identity is temporarily unavailable.",
      }, 503);
    }
  },
};
