const DEFAULT_TOKEN_URL = "https://ims-na1.adobelogin.com/ims/token/v3";
const DEFAULT_MIN_TTL_SECONDS = 60;

const SECRET_KEYS = new Set([
  "access_token",
  "client_secret",
  "id_token",
  "refresh_token",
  "token"
]);

class AdobeTokenError extends Error {
  constructor(message, meta = {}) {
    super(message);
    this.name = "AdobeTokenError";
    this.meta = meta;
  }
}

function requireString(value, name) {
  if (typeof value !== "string" || value.trim() === "") {
    throw new AdobeTokenError(`Missing required Adobe OAuth config: ${name}`, {
      field: name
    });
  }

  return value.trim();
}

function normalizeScopes(scopes) {
  const values = Array.isArray(scopes)
    ? scopes
    : String(scopes || "")
      .split(/[,\s]+/)
      .filter(Boolean);

  const normalized = values.map((scope) => String(scope).trim()).filter(Boolean);

  if (normalized.length === 0) {
    throw new AdobeTokenError("Missing required Adobe OAuth config: scopes", {
      field: "scopes"
    });
  }

  return normalized;
}

function redactPayload(payload) {
  if (payload == null) {
    return payload;
  }

  if (Array.isArray(payload)) {
    return payload.map(redactPayload);
  }

  if (typeof payload === "object") {
    return Object.fromEntries(
      Object.entries(payload).map(([key, value]) => [
        key,
        SECRET_KEYS.has(key) ? "[redacted]" : redactPayload(value)
      ])
    );
  }

  if (typeof payload === "string") {
    return payload
      .replace(/(client_secret=)[^&\s]+/gi, "$1[redacted]")
      .replace(/(access_token=)[^&\s]+/gi, "$1[redacted]")
      .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/g, "Bearer [redacted]");
  }

  return payload;
}

function parseJsonOrThrow(text, status) {
  try {
    return text ? JSON.parse(text) : {};
  } catch (error) {
    throw new AdobeTokenError("Adobe token response was not valid JSON", {
      status,
      responseText: redactPayload(text),
      cause: error.message
    });
  }
}

function validateTokenPayload(payload, status) {
  if (typeof payload.access_token !== "string" || payload.access_token === "") {
    throw new AdobeTokenError("Adobe token response did not include access_token", {
      status,
      payload: redactPayload(payload)
    });
  }

  const expiresIn = Number(payload.expires_in);

  if (!Number.isFinite(expiresIn) || expiresIn <= 0) {
    throw new AdobeTokenError("Adobe token response did not include a valid expires_in", {
      status,
      payload: redactPayload(payload)
    });
  }

  return expiresIn;
}

function tokenMetadata(token, source, nowMs = Date.now()) {
  return {
    tokenType: token.tokenType,
    scope: token.scope,
    expiresAt: token.expiresAt,
    expiresIn: Math.max(0, Math.floor((token.expiresAt - nowMs) / 1000)),
    issuedAt: token.issuedAt,
    source
  };
}

function createAdobeTokenClient(config = {}) {
  const clientId = requireString(config.clientId, "clientId");
  const clientSecret = requireString(config.clientSecret, "clientSecret");
  const scopes = normalizeScopes(config.scopes);
  const scopeValue = scopes.join(" ");
  const tokenUrl = requireString(config.tokenUrl || DEFAULT_TOKEN_URL, "tokenUrl");
  const fetchImpl = config.fetch || globalThis.fetch;
  const now = typeof config.now === "function" ? config.now : () => Date.now();
  const minTtlSeconds = Number(
    config.minTtlSeconds ?? DEFAULT_MIN_TTL_SECONDS
  );
  const minTtlMs = Math.max(0, minTtlSeconds) * 1000;

  if (typeof fetchImpl !== "function") {
    throw new AdobeTokenError("A fetch implementation is required", {
      field: "fetch"
    });
  }

  let cachedToken = null;

  async function requestToken() {
    const body = new URLSearchParams({
      grant_type: "client_credentials",
      client_id: clientId,
      client_secret: clientSecret,
      scope: scopeValue
    });

    const response = await fetchImpl(tokenUrl, {
      method: "POST",
      headers: {
        accept: "application/json",
        "content-type": "application/x-www-form-urlencoded"
      },
      body
    });

    const responseText = await response.text();
    const payload = parseJsonOrThrow(responseText, response.status);

    if (!response.ok) {
      throw new AdobeTokenError(`Adobe token request failed with HTTP ${response.status}`, {
        status: response.status,
        payload: redactPayload(payload)
      });
    }

    const expiresIn = validateTokenPayload(payload, response.status);
    const issuedAt = now();

    cachedToken = {
      accessToken: payload.access_token,
      tokenType: payload.token_type || "Bearer",
      scope: payload.scope || scopeValue,
      expiresAt: issuedAt + expiresIn * 1000,
      issuedAt
    };

    return {
      accessToken: cachedToken.accessToken,
      ...tokenMetadata(cachedToken, "network", issuedAt)
    };
  }

  function hasFreshToken() {
    return Boolean(cachedToken && cachedToken.expiresAt - now() > minTtlMs);
  }

  return {
    async getAccessToken(options = {}) {
      if (!options.forceRefresh && hasFreshToken()) {
        return {
          accessToken: cachedToken.accessToken,
          ...tokenMetadata(cachedToken, "cache", now())
        };
      }

      return requestToken();
    },

    getCachedTokenMetadata() {
      return cachedToken ? tokenMetadata(cachedToken, "cache", now()) : null;
    },

    clearCache() {
      cachedToken = null;
    }
  };
}

function loadConfigFromEnv(env = process.env) {
  return {
    clientId: env.ADOBE_CLIENT_ID,
    clientSecret: env.ADOBE_CLIENT_SECRET,
    scopes: env.ADOBE_SCOPES,
    tokenUrl: env.ADOBE_TOKEN_URL || DEFAULT_TOKEN_URL
  };
}

export {
  AdobeTokenError,
  DEFAULT_TOKEN_URL,
  createAdobeTokenClient,
  loadConfigFromEnv,
  normalizeScopes,
  redactPayload
};
