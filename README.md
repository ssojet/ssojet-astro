<div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://ssojet.com/images/logo-white.png">
    <source media="(prefers-color-scheme: light)" srcset="https://ssojet.com/images/logo-black.png">
    <img alt="SSOJet" src="https://ssojet.com/images/logo-black.png" width="220">
  </picture>

# @ssojet/astro

**SSOJet login for Astro**

Add enterprise SSO (OpenID Connect) to an Astro 5, 6 or 7 site: one integration, `Astro.locals.user`, `requireUser(Astro)` and two form-based buttons.

<p>
  <a href="https://www.npmjs.com/package/@ssojet/astro"><img src="https://img.shields.io/npm/v/%40ssojet%2Fastro" alt="Release"></a>
  <a href="https://www.npmjs.com/package/@ssojet/astro"><img src="https://img.shields.io/npm/dm/%40ssojet%2Fastro" alt="Downloads"></a>
  <a href="https://opensource.org/licenses/MIT"><img src="https://img.shields.io/badge/License-MIT-blue.svg" alt="License: MIT"></a>
</p>

<a href="https://ssojet.com/docs">Documentation</a> -
<a href="#features">Features</a> -
<a href="#quick-start">Getting Started</a> -
<a href="#api-reference">API Reference</a> -
<a href="#reporting-issues">Feedback</a>
</div>

---

`@ssojet/astro` is a thin adapter over
[`@ssojet/server-js`](https://github.com/ssojet/ssojet-server-js), the SSOJet
OpenID Connect engine. Its runtime uses only Web APIs (`Request`, `Response`,
Web Crypto), so it runs on every Astro server adapter: Node, Cloudflare,
Netlify, Vercel (serverless and edge), Deno.

## Features

- The four standard routes, injected for you: `GET /auth/login`, `GET /auth/callback`, `POST /auth/logout`, `GET /auth/session`
- Middleware that sets `Astro.locals.user` (typed) on every on-demand request
- `requireUser(Astro)` for pages and endpoints, `getAccessToken(Astro)` with silent refresh
- `<SignInButton>` and `<SignOutButton>`: plain HTML forms, no client JavaScript
- Authorization code flow with PKCE (S256), `state` and `nonce`, ID token verification (all in server-js)
- Encrypted `HttpOnly` cookie session. No token ever reaches the browser
- CSRF-protected logout, open-redirect-safe `returnTo`, and fail-fast configuration
- Secrets are read at runtime and never written into the build

## Requirements

- Astro 5, 6 or 7 with on-demand rendering: `output: 'server'`, or prerendered pages plus an adapter
- Node.js 20.19+ for Astro 5 and 6; Astro 7 itself needs Node 22.23.4+
- An SSOJet application (OIDC) with `${APP_BASE_URL}/auth/callback` registered as a redirect URI

## Quick Start

### 1. Install and configure

```bash
npm install @ssojet/astro
```

```bash
# .env
SSOJET_DOMAIN=your-tenant.auth.ssojet.com
SSOJET_CLIENT_ID=...
SSOJET_CLIENT_SECRET=...
APP_BASE_URL=http://localhost:4321
# At least 32 characters. Generate one with: openssl rand -base64 32
SSOJET_SESSION_ENCRYPTION_KEY=...
```

The names are the same as in every other SSOJet server SDK. They are read at
runtime through `astro:env` (`getSecret`), which every adapter implements, so
on Cloudflare they are ordinary Worker secrets.

### 2. Add the integration

```js
// astro.config.mjs
import node from '@astrojs/node'
import ssojet from '@ssojet/astro'
import { defineConfig } from 'astro/config'

export default defineConfig({
  output: 'server',
  adapter: node({ mode: 'standalone' }),
  integrations: [ssojet()],
})
```

Run `astro sync` (or `astro dev`) once: it types `Astro.locals.user` and `Astro.locals.ssojet`.

### 3. Protect pages and sign in or out

```astro
---
// src/pages/dashboard.astro
import { requireUser } from '@ssojet/astro'
import { SignOutButton } from '@ssojet/astro/components'

export const prerender = false // only needed when output is 'static'
const user = requireUser(Astro) // redirects to login when signed out
---

<p>Signed in as {user.email}</p>
<SignOutButton />
```

```astro
---
// src/pages/index.astro
import { SignInButton } from '@ssojet/astro/components'
const { user } = Astro.locals
---

{user ? <p>Hello {user.name}</p> : <SignInButton returnTo="/dashboard" />}
```

Endpoints work the same way:

```ts
// src/pages/api/me.ts
import { requireUser } from '@ssojet/astro'
import type { APIRoute } from 'astro'

export const GET: APIRoute = (context) => {
  const user = requireUser(context)
  return Response.json({ sub: user.sub })
}
```

## How it works

```
Browser -> /auth/login -> SSOJet (your IdP) -> /auth/callback -> encrypted cookie -> Astro.locals.user
```

1. `GET /auth/login?returnTo=/x` stores a short-lived encrypted transaction cookie (state, nonce, PKCE verifier) and redirects to SSOJet.
2. SSOJet redirects to `/auth/callback`. The state is checked, the code exchanged, the ID token verified (signature, issuer, audience, expiry, nonce), and the session sealed into an `HttpOnly` cookie.
3. The middleware (added with `order: 'pre'`, so it runs before yours) decrypts the cookie on every on-demand request and sets `Astro.locals.user`.
4. `requireUser()` throws; the middleware answers with a redirect to `/auth/login` that brings the user back.
5. `<SignOutButton>` posts a form with a CSRF token to `/auth/logout`, which clears the cookies and redirects.

## API Reference

### Integration: `ssojet(options?)`

Default export of `@ssojet/astro` (also exported as `ssojet`). Options win over the
environment; anything left out is read from it at runtime.

| Option | Environment variable | |
|---|---|---|
| `domain` | `SSOJET_DOMAIN` | Tenant host |
| `clientId` | `SSOJET_CLIENT_ID` | |
| (environment only) | `SSOJET_CLIENT_SECRET` | |
| `appBaseUrl` | `APP_BASE_URL` | Public origin. The callback is `${APP_BASE_URL}/auth/callback` |
| (environment only) | `SSOJET_SESSION_ENCRYPTION_KEY` | At least 32 characters |
| `issuer` | `SSOJET_ISSUER` | Only when your tokens' `iss` differs from `https://<domain>/` |
| `scope` | | Default `openid profile email offline_access` |
| `authorizationParams` | | Static parameters for every login |
| `forwardLoginParams` | | `/auth/login` query parameters copied to SSOJet. Default none |
| `sessionTtlSec`, `clockToleranceSec` | | Default one day, 60 s |

Options are written into the server bundle, so `ssojet()` throws if you pass
`clientSecret` or `sessionSecrets`. Keep secrets in the environment.

### `Astro.locals`

| Local | Description |
|---|---|
| `user` | The verified ID-token claims (`sub`, `email`, `name`, ...) or `null`. No tokens |
| `ssojet.csrfToken` | The logout CSRF token, or `null` when signed out |
| `ssojet.getSession()` | The full session or `null`. Contains tokens: never render it or pass it to an island |
| `ssojet.getAccessToken()` | Same as `getAccessToken(Astro)` |
| `ssojet.isPrerendered` | `true` while Astro prerenders a page (there is no session then) |

### Helpers: `@ssojet/astro`

| Export | Description |
|---|---|
| `requireUser(Astro, { returnTo? })` | The user's claims, or throws: the middleware redirects to `/auth/login`, returning to the current page. Use in the page's own frontmatter or in an endpoint |
| `getAccessToken(Astro)` | A valid access token. Refreshes an expiring one and adds the new cookie to the response. Throws when signed out: the middleware answers `401` |
| `loginUrl(options, currentPath?)` | The `/auth/login?...` URL, for your own links |
| `claimEquals(user, claim, value)`, `claimIncludes(user, claim, ...values)` | Claim checks for authorization |
| `safeReturnTo(value)` | The open-redirect guard the routes use |

Also exported: the error classes `SSOJetError`, `ConfigError`, `CallbackError`, `SessionError`,
`TokenError`, `LoginRequiredError`, `UnauthorizedError`, and the types.

`requireUser()` and `getAccessToken()` must run before the response starts streaming: in
the page's frontmatter or an endpoint, not in a layout or a child component.

### Components: `@ssojet/astro/components`

| Component | Description |
|---|---|
| `<SignInButton>` | `<form method="get" action="/auth/login">`. Props: `returnTo` (default: current page), `connectionId`, `loginHint`, `params`, plus any button attribute. Works on prerendered pages too |
| `<SignOutButton>` | `<form method="post" action="/auth/logout">` with the CSRF token. Props: `returnTo` (default `/`), `csrfToken` (default: from `Astro.locals`), plus any button attribute. Use it on on-demand pages |

The slot is the button label (defaults "Sign in" and "Sign out"). Both render plain HTML
and need no client JavaScript or UI framework.

### Routes

| Route | Description |
|---|---|
| `GET /auth/login` | Starts a login. Query: `returnTo`, plus any `forwardLoginParams` |
| `GET /auth/callback` | Finishes it. Any failure answers `400 {"error":"authentication_failed"}` (500 when SSOJet is unreachable); IdP error text is never echoed |
| `POST /auth/logout` | Form fields `csrf_token` and `returnTo` (or the `x-ssojet-csrf` header). `303` to `returnTo` |
| `GET /auth/session` | Always `200` JSON, never cached, never tokens: `{ isAuthenticated, user, expiresAt, csrfToken }` |

## Deploying

- **Behind a proxy or load balancer** (TLS terminated in front of Node): let Astro trust the
  forwarded host and protocol, or its built-in origin check refuses the logout form:

  ```js
  security: { allowedDomains: [{ hostname: 'myapp.com', protocol: 'https' }] }
  ```

- **Cloudflare**: set the five variables as Worker secrets or vars (`wrangler secret put ...`).
  They are read per request; nothing is needed in `astro.config`.
- **Static sites**: keep `output: 'static'` if you like. The auth routes are always on demand;
  mark pages that call `requireUser()` or show `<SignOutButton>` with `export const prerender = false`.

## Per-customer login

SSOJet routes a login with `connection_id` (one customer's identity provider) or
`login_hint` (the user's email; routed by domain). Allow-list them:

```js
integrations: [ssojet({ forwardLoginParams: ['connection_id', 'login_hint'] })]
```

```astro
<SignInButton loginHint="ada@acme.com">Continue with SSO</SignInButton>
<SignInButton connectionId="YOUR_CONNECTION_ID">Sign in with Acme</SignInButton>
```

Only list parameters you are happy for any visitor to set.

## Security notes

- Logout is a `POST` with a CSRF token: a third-party page cannot sign your users out.
  The token is an HMAC of the session's subject and login nonce under your session key,
  so it changes with every login and needs no storage. Cross-site posts are refused by
  `Origin` / `Sec-Fetch-Site` before the token is checked (by Astro's `checkOrigin` and again
  by the route).
- Cookies are `__ssojet_session` (chunked as `__ssojet_session.N` when large) and
  `__ssojet_tx` (10 minutes), all `HttpOnly; SameSite=Lax; Path=/`, plus `Secure` on https.
- Call `requireUser()` on every page and endpoint that shows private data. Middleware-level
  checks of your own should read `context.locals.user`.
- Never render `Astro.locals.ssojet.getSession()` or pass it to an island: it contains tokens.
- The routes must live at `/auth/*` on the site root: `ssojet()` refuses a `base` path for now.
- A misconfigured server answers 500 on every on-demand request, and the log names the
  missing variables (never their values).

## Logout

SSOJet does not advertise an `end_session_endpoint` today, so `/auth/logout` clears the
cookies and redirects to `returnTo`; the SSOJet session survives. Once SSOJet adds the
endpoint, full RP-initiated logout (with `id_token_hint`) starts working with no change here.

## Troubleshooting

| Symptom | Fix |
|---|---|
| `Missing SSOJet configuration: ...` in the log, 500 on every page | Set the named environment variables |
| `Each session secret must be at least 32 characters` | Use `openssl rand -base64 32` |
| `requireUser() needs the SSOJet middleware` | Add `ssojet()` to `integrations` |
| `requireUser() cannot run in a prerendered page` | Add `export const prerender = false` to the page |
| `Cross-site POST form submissions are forbidden` on logout behind a proxy | Configure `security.allowedDomains` (see Deploying) |
| Callback returns `{"error":"authentication_failed"}` | Cookies blocked, login expired, or wrong callback URL. Check `${APP_BASE_URL}/auth/callback` is registered |
| Logout answers 403 `invalid_csrf_token` | Post `csrf_token` from `Astro.locals.ssojet.csrfToken`, from the same origin. Use `<SignOutButton>` on an on-demand page |

## Related SDKs

[`@ssojet/server-js`](https://github.com/ssojet/ssojet-server-js) (core),
[`@ssojet/nextjs`](https://github.com/ssojet/ssojet-nextjs),
[`@ssojet/nuxt`](https://github.com/ssojet/ssojet-nuxt),
[`@ssojet/react-router`](https://github.com/ssojet/ssojet-react-router).

## Contributing

See [CONTRIBUTING.md](./CONTRIBUTING.md). Releases are automated with release-please.

## Reporting issues

Open an issue at <https://github.com/ssojet/ssojet-astro/issues>. For security problems
see [SECURITY.md](./SECURITY.md) and do not file a public issue.

## License

MIT
