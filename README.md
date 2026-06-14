# Adobe OAuth Server-to-Server Demo

Dependency-light Node.js proof for handling Adobe Developer Console OAuth Server-to-Server credentials from a backend service.

This repo does not connect to Kobey's Adobe account and does not include Adobe secrets. It demonstrates the safe integration pattern around OAuth 2.0 `client_credentials`: build the form request, keep the client secret server-side, cache short-lived access tokens, and redact sensitive values from failures.

## What It Shows

- Builds an Adobe IMS token request using `grant_type=client_credentials`.
- Keeps the client secret in environment variables only.
- Normalizes comma-separated or space-separated scopes for the token request.
- Caches access tokens until they are close to expiry, with a force-refresh option.
- Redacts `client_secret`, `access_token`, `refresh_token`, and `id_token` values from error metadata.
- Includes a tiny backend status server that never returns the raw token to the browser.
- Uses only Node built-ins: `http`, `URLSearchParams`, and `node:test`.

## Quick Start

```bash
npm test
```

Optional local server:

```bash
cp .env.example .env
# fill ADOBE_CLIENT_ID, ADOBE_CLIENT_SECRET, and ADOBE_SCOPES
npm start
```

Routes:

- `GET /health` returns whether the service is configured.
- `GET /adobe/token-status` requests or reuses a backend token and returns metadata only. It does not expose the access token.

## Configuration

| Variable | Purpose |
| --- | --- |
| `ADOBE_CLIENT_ID` | Client ID from Adobe Developer Console. |
| `ADOBE_CLIENT_SECRET` | Client secret from Adobe Developer Console. Keep it server-side only. |
| `ADOBE_SCOPES` | Comma-separated or space-separated scopes for the credential. |
| `ADOBE_TOKEN_URL` | Optional override for the IMS token endpoint. Defaults to `https://ims-na1.adobelogin.com/ims/token/v3`. |
| `PORT` | Optional local server port. Defaults to `8787`. |

## Guardrails

- No Adobe dashboard changes are made by this repo.
- No cookies, browser sessions, or dashboard tokens are used.
- Tests are fully mocked and do not call Adobe.
- The sample server returns token metadata only, never the token itself.
- `.env` is ignored so local credentials are not committed.

## Public Proof Context

Built by Kobey Dev Services as an Adobe/API integration proof.

- Portfolio: https://kobeydev.web.app
- GitHub org: https://github.com/git-agent-swarm
- Google Developer profile: https://me.developers.google.com/u/116492041557080639666
- Adobe docs: https://developer.adobe.com/developer-console/docs/guides/authentication/ServerToServerAuthentication/

## License

MIT. See `LICENSE`.
