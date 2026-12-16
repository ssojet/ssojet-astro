# Changelog

All notable changes to this project are documented in this file.
This file is maintained by [release-please](https://github.com/googleapis/release-please)
from [Conventional Commits](https://www.conventionalcommits.org/).

## [Unreleased] (0.1.0)

### Features

- `ssojet()` Astro integration (Astro 5, 6 and 7): injects `GET /auth/login`,
  `GET /auth/callback`, `POST /auth/logout` and `GET /auth/session`, and a middleware that
  sets a typed `Astro.locals.user` and `Astro.locals.ssojet`.
- `requireUser(Astro)` and `getAccessToken(Astro)` for pages and endpoints.
- `<SignInButton>` and `<SignOutButton>` components: plain HTML forms, no client JavaScript.
- Configuration from the same environment variables as every SSOJet server SDK, read at
  runtime through `astro:env`; secrets cannot be passed as integration options.
- Built on `@ssojet/server-js` 0.3: PKCE (S256), state and nonce, verified ID tokens,
  encrypted session cookies, CSRF-protected logout and an open-redirect-safe `returnTo`.
