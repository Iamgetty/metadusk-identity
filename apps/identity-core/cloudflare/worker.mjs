import { createServer } from "node:http";
import { httpServerHandler } from "cloudflare:node";

// This is a compatibility preflight, not the Identity API runtime.
// It intentionally stays fail-closed until customer-owned provider adapters
// and the Identity Core runtime factory are supported in the Workers isolate.
const server = createServer((request, response) => {
  const url = new URL(request.url ?? "/", "https://identity.invalid");
  response.setHeader("cache-control", "no-store");
  response.setHeader("x-content-type-options", "nosniff");
  response.setHeader("content-type", "application/json; charset=utf-8");

  if (request.method === "GET" && url.pathname === "/health/live") {
    response.writeHead(200);
    response.end(JSON.stringify({
      service: "metadusk-identity-worker-bridge",
      status: "alive",
      backend: "not_configured"
    }));
    return;
  }

  if (request.method === "GET" && url.pathname === "/health/ready") {
    response.writeHead(503);
    response.end(JSON.stringify({
      service: "metadusk-identity-worker-bridge",
      status: "not_ready",
      reason: "identity_core_worker_adapter_not_configured"
    }));
    return;
  }

  response.writeHead(503);
  response.end(JSON.stringify({
    error: "identity_backend_not_configured",
    message: "Identity Core is not connected to this Worker."
  }));
});

server.listen(8787);

export default httpServerHandler({ port: 8787 });
