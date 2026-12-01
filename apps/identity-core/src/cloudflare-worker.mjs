const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
  },
});

const INTERNAL_ORIGIN = "https://metadusk-identity-backend.internal";
const HOP_BY_HOP_HEADERS = Object.freeze([
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "proxy-connection",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
]);

function stripHopByHopHeaders(headers) {
  const nominated = (headers.get("connection") ?? "")
    .split(",")
    .map(value => value.trim().toLowerCase())
    .filter(Boolean);
  for (const name of HOP_BY_HOP_HEADERS) headers.delete(name);
  for (const name of nominated) {
    if (/^[!#$%&'*+.^_`|~0-9a-z-]+$/.test(name)) headers.delete(name);
  }
}

function backendRequest(request) {
  const incoming = new URL(request.url);
  // Assign path components after constructing the fixed origin. Passing a
  // pathname beginning with "//" as a URL reference could replace the host.
  const target = new URL(INTERNAL_ORIGIN);
  target.pathname = incoming.pathname;
  target.search = incoming.search;

  const headers = new Headers(request.headers);
  stripHopByHopHeaders(headers);
  headers.delete("host");
  headers.delete("forwarded");
  for (const name of [...headers.keys()]) {
    if (name.startsWith("x-forwarded-") || name === "x-real-ip") headers.delete(name);
  }
  headers.set("x-forwarded-host", incoming.host);
  headers.set("x-forwarded-proto", incoming.protocol.slice(0, -1));
  headers.set("cache-control", "no-store");

  return new Request(target, {
    method: request.method,
    headers,
    body: ["GET", "HEAD"].includes(request.method) ? undefined : request.body,
    redirect: "manual",
    duplex: "half",
  });
}

function backendResponse(response, publicOrigin) {
  const headers = new Headers(response.headers);
  stripHopByHopHeaders(headers);
  headers.set("cache-control", "no-store");
  headers.set("x-content-type-options", "nosniff");

  // Never expose the private service-binding hostname in a redirect.
  const location = headers.get("location");
  if (location) {
    try {
      const redirect = new URL(location, INTERNAL_ORIGIN);
      if (redirect.origin === INTERNAL_ORIGIN) {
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
      return backendResponse(response, url.origin);
    } catch {
      return json({
        error: "identity_backend_unavailable",
        message: "Metadusk Identity is temporarily unavailable.",
      }, 503);
    }
  },
};
