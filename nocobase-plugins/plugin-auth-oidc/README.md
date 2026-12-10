# `@soundworkbench/plugin-auth-oidc`

Lightweight open-source **Feishu OIDC authentication plugin** for **NocoBase `2.2.57`** (`2.2.57-full` container compatible, zero external runtime crypto dependencies).

## Security Highlights

- **Authorization Code Flow + PKCE (`S256`)** with HMAC-SHA256 signed `HttpOnly; SameSite=Lax; Secure` state/nonce cookie (`swb_nb_oidc_state`, 10-minute TTL, key derived via HKDF-SHA256).
- **Native `node:crypto` RS256 JWKS Verification** (`createPublicKey({ key: jwk, format: 'jwk' })` + `verify('RSA-SHA256', ...)`) with 10-minute Discovery/JWKS cache, 6-second timeout, automatic key-rotation refresh, and strict `iss` / `aud` / `exp` / `nbf` / `nonce` validation.
- **Strictly Fail-Closed Allowlist (`NOCOBASE_OIDC_ALLOWLIST`)**: empty allowlist immediately returns `403`. Matches exact Feishu `union_id` (or `sub`) or lowercase `email` **only when `email_verified === true`**. Wildcards and bare domains are rejected.
- **Zero JWT in URL**: callback issues a 60-second single-use random ticket bound to an HMAC-signed `HttpOnly; SameSite=Lax; Secure` cookie (`swb_nb_oidc_ticket`) and redirects to `/rd-workbench?oidc_complete=1`. The client exchanges the cookie once via `POST /api/swbOidc:exchange`, saves the standard NocoBase JWT (`api.auth.setToken(token)`), and strips the query param.

## Required Environment Variables (NocoBase Container)

| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `NOCOBASE_OIDC_CLIENT_ID` | No | `nocobase` | OIDC client ID registered in SoundWorkbench Auth |
| `NOCOBASE_OIDC_CLIENT_SECRET` | **Yes** | *(empty — fail-closed 503)* | OIDC client secret |
| `NOCOBASE_OIDC_AUTH_BASE_URL` | No | `https://auth.example.com` | OIDC issuer base URL (`/.well-known/openid-configuration`) |
| `NOCOBASE_OIDC_APP_BASE_URL` | No | `https://workbench.example.com` | Public NocoBase origin used to construct `redirect_uri` |
| `NOCOBASE_OIDC_ALLOWLIST` | **Yes** | *(empty — fail-closed 403)* | Comma-separated Feishu `union_id`s or verified emails (e.g. `on_xxx,alice@example.com`) |
| `NOCOBASE_OIDC_DEFAULT_ROLE` | No | `rd_builder` | Auto-assigned role for newly provisioned or role-less users |

## OIDC Endpoints & Callback Registration

Register the following exact **`redirect_uri`** in `auth.example.com`:

```text
${NOCOBASE_OIDC_APP_BASE_URL}/api/swbOidc:callback
```

Default production callback URL:

```text
https://workbench.example.com/api/swbOidc:callback
```

Publicly allowed ACL actions (`swbOidc` resource only):
- `GET /api/swbOidc:login` — Starts Authorization Code + PKCE (`S256`) login
- `GET /api/swbOidc:callback` — Exchanges code, verifies RS256 ID token & allowlist, provisions user, sets one-time HttpOnly ticket cookie
- `POST /api/swbOidc:exchange` — Consumes one-time HttpOnly ticket cookie and returns `{ token, user, authenticator }`
- `GET /api/swbOidc:status` — Returns non-sensitive readiness flags (`configured`, `allowlistConfigured`, `callbackUrl`)

## Installation in NocoBase `2.2.57`

Copy this built plugin directory to NocoBase's local plugin storage (e.g. `/app/nocobase/storage/plugins/@soundworkbench/plugin-auth-oidc`), then run:

```bash
yarn pm add @soundworkbench/plugin-auth-oidc
yarn pm enable @soundworkbench/plugin-auth-oidc
```

On `afterEnable()`, the plugin idempotently ensures an enabled `swb-oidc` authenticator row exists in the `authenticators` table, displaying the **「统一登录（OIDC 认证）」** button (`#170057`) on `/signin`.

## Local Build & Verification

```bash
npm run build
npm run typecheck
npm test
```
