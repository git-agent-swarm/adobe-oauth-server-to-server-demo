import http from "node:http";
import {
  AdobeTokenError,
  createAdobeTokenClient,
  loadConfigFromEnv
} from "./adobeTokenClient.js";

function sendJson(response, status, payload) {
  response.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store"
  });
  response.end(`${JSON.stringify(payload)}\n`);
}

function createClient() {
  return createAdobeTokenClient(loadConfigFromEnv());
}

let client;
let configError;

try {
  client = createClient();
} catch (error) {
  configError = error;
}

const server = http.createServer(async (request, response) => {
  if (request.method !== "GET") {
    return sendJson(response, 405, { ok: false, error: "method_not_allowed" });
  }

  if (request.url === "/health") {
    return sendJson(response, 200, {
      ok: true,
      configured: Boolean(client),
      service: "adobe-oauth-server-to-server-demo"
    });
  }

  if (request.url === "/adobe/token-status") {
    if (!client) {
      return sendJson(response, 503, {
        ok: false,
        error: "not_configured",
        detail: configError?.message || "Missing Adobe OAuth environment variables"
      });
    }

    try {
      const token = await client.getAccessToken();
      return sendJson(response, 200, {
        ok: true,
        tokenType: token.tokenType,
        scope: token.scope,
        source: token.source,
        expiresAt: new Date(token.expiresAt).toISOString(),
        expiresIn: token.expiresIn
      });
    } catch (error) {
      if (error instanceof AdobeTokenError) {
        return sendJson(response, 502, {
          ok: false,
          error: error.message,
          meta: error.meta
        });
      }

      return sendJson(response, 500, {
        ok: false,
        error: "unexpected_error"
      });
    }
  }

  return sendJson(response, 404, { ok: false, error: "not_found" });
});

if (import.meta.url === `file://${process.argv[1]}`) {
  const port = Number(process.env.PORT || 8787);
  server.listen(port, () => {
    console.log(`Adobe OAuth demo listening on http://localhost:${port}`);
  });
}

export { server };
