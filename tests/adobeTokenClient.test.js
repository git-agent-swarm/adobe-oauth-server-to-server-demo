import assert from "node:assert/strict";
import test from "node:test";
import {
  AdobeTokenError,
  DEFAULT_TOKEN_URL,
  createAdobeTokenClient,
  loadConfigFromEnv,
  normalizeScopes,
  redactPayload
} from "../src/adobeTokenClient.js";

function jsonResponse(payload, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    async text() {
      return JSON.stringify(payload);
    }
  };
}

function textResponse(text, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    async text() {
      return text;
    }
  };
}

function fakeFetch(responseFactory) {
  const calls = [];
  const fetch = async (url, options) => {
    calls.push({
      url,
      method: options.method,
      headers: options.headers,
      body: options.body.toString()
    });

    return responseFactory(url, options, calls.length);
  };

  return { calls, fetch };
}

test("normalizes comma and space separated scopes", () => {
  assert.deepEqual(normalizeScopes("openid,AdobeID read_organizations"), [
    "openid",
    "AdobeID",
    "read_organizations"
  ]);
  assert.deepEqual(normalizeScopes(["openid", " AdobeID "]), [
    "openid",
    "AdobeID"
  ]);
});

test("builds a client_credentials request for Adobe IMS", async () => {
  let now = 1_700_000_000_000;
  const { calls, fetch } = fakeFetch(() =>
    jsonResponse({
      access_token: "adobe-access-token",
      token_type: "Bearer",
      expires_in: 3600,
      scope: "openid AdobeID"
    })
  );
  const client = createAdobeTokenClient({
    clientId: "client-id",
    clientSecret: "client-secret",
    scopes: ["openid", "AdobeID"],
    fetch,
    now: () => now
  });

  const token = await client.getAccessToken();

  assert.equal(token.accessToken, "adobe-access-token");
  assert.equal(token.tokenType, "Bearer");
  assert.equal(token.source, "network");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, DEFAULT_TOKEN_URL);
  assert.equal(calls[0].method, "POST");
  assert.equal(calls[0].headers["content-type"], "application/x-www-form-urlencoded");

  const body = new URLSearchParams(calls[0].body);
  assert.equal(body.get("grant_type"), "client_credentials");
  assert.equal(body.get("client_id"), "client-id");
  assert.equal(body.get("client_secret"), "client-secret");
  assert.equal(body.get("scope"), "openid AdobeID");

  now += 1000;
  assert.equal(client.getCachedTokenMetadata().source, "cache");
});

test("reuses cached tokens while they are fresh", async () => {
  let now = 1_700_000_000_000;
  const { calls, fetch } = fakeFetch((url, options, callNumber) =>
    jsonResponse({
      access_token: `token-${callNumber}`,
      token_type: "Bearer",
      expires_in: 3600
    })
  );
  const client = createAdobeTokenClient({
    clientId: "client-id",
    clientSecret: "client-secret",
    scopes: "openid",
    fetch,
    now: () => now
  });

  const first = await client.getAccessToken();
  now += 10_000;
  const second = await client.getAccessToken();

  assert.equal(first.accessToken, "token-1");
  assert.equal(second.accessToken, "token-1");
  assert.equal(second.source, "cache");
  assert.equal(calls.length, 1);
});

test("refreshes when forced or close to expiry", async () => {
  let now = 1_700_000_000_000;
  const { calls, fetch } = fakeFetch((url, options, callNumber) =>
    jsonResponse({
      access_token: `token-${callNumber}`,
      token_type: "Bearer",
      expires_in: 120
    })
  );
  const client = createAdobeTokenClient({
    clientId: "client-id",
    clientSecret: "client-secret",
    scopes: "openid",
    fetch,
    now: () => now,
    minTtlSeconds: 60
  });

  await client.getAccessToken();
  now += 61_000;
  const nearExpiry = await client.getAccessToken();
  const forced = await client.getAccessToken({ forceRefresh: true });

  assert.equal(nearExpiry.accessToken, "token-2");
  assert.equal(forced.accessToken, "token-3");
  assert.equal(calls.length, 3);
});

test("rejects missing required config before network calls", () => {
  assert.throws(
    () =>
      createAdobeTokenClient({
        clientId: "",
        clientSecret: "client-secret",
        scopes: "openid",
        fetch: async () => jsonResponse({})
      }),
    /clientId/
  );

  assert.throws(
    () =>
      createAdobeTokenClient({
        clientId: "client-id",
        clientSecret: "client-secret",
        scopes: "",
        fetch: async () => jsonResponse({})
      }),
    /scopes/
  );
});

test("redacts secrets from Adobe error responses", async () => {
  const { fetch } = fakeFetch(() =>
    jsonResponse(
      {
        error: "invalid_client",
        client_secret: "do-not-print-this",
        access_token: "also-secret",
        nested: { refresh_token: "nested-secret" }
      },
      401
    )
  );
  const client = createAdobeTokenClient({
    clientId: "client-id",
    clientSecret: "client-secret",
    scopes: "openid",
    fetch
  });

  await assert.rejects(
    () => client.getAccessToken(),
    (error) => {
      assert.ok(error instanceof AdobeTokenError);
      const serialized = JSON.stringify(error.meta);
      assert.match(serialized, /\[redacted\]/);
      assert.doesNotMatch(serialized, /do-not-print-this|also-secret|nested-secret/);
      return true;
    }
  );
});

test("rejects malformed success payloads", async () => {
  const missingToken = createAdobeTokenClient({
    clientId: "client-id",
    clientSecret: "client-secret",
    scopes: "openid",
    fetch: async () => jsonResponse({ expires_in: 3600 })
  });

  await assert.rejects(() => missingToken.getAccessToken(), /access_token/);

  const badJson = createAdobeTokenClient({
    clientId: "client-id",
    clientSecret: "client-secret",
    scopes: "openid",
    fetch: async () => textResponse("not json")
  });

  await assert.rejects(() => badJson.getAccessToken(), /valid JSON/);
});

test("loads config from environment-shaped objects", () => {
  assert.deepEqual(
    loadConfigFromEnv({
      ADOBE_CLIENT_ID: "client-id",
      ADOBE_CLIENT_SECRET: "client-secret",
      ADOBE_SCOPES: "openid,AdobeID",
      ADOBE_TOKEN_URL: "https://example.test/token"
    }),
    {
      clientId: "client-id",
      clientSecret: "client-secret",
      scopes: "openid,AdobeID",
      tokenUrl: "https://example.test/token"
    }
  );
});

test("redacts URL-encoded secret strings", () => {
  assert.equal(
    redactPayload("grant_type=client_credentials&client_secret=abc123&access_token=xyz"),
    "grant_type=client_credentials&client_secret=[redacted]&access_token=[redacted]"
  );
});
