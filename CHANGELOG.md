# Changelog

All notable changes to this project are documented in this file.
This file is maintained by [release-please](https://github.com/googleapis/release-please)
from [Conventional Commits](https://www.conventionalcommits.org/).

## 0.1.0 (2026-12-17)


### Features

* Astro integration, middleware, requireUser and form-based buttons ([7bea06e](https://github.com/ssojet/ssojet-astro/commit/7bea06ec080efd05129a6982c11e767994450422))
* framework-free auth core (config, cookies, CSRF, returnTo, /auth/* handler) ([67aedba](https://github.com/ssojet/ssojet-astro/commit/67aedba0dfb38c1be9d691dbf6c0c28ca9edff3c))


### Bug Fixes

* align env var names, routes and login params with other SSOJet SDKs ([9aa26b6](https://github.com/ssojet/ssojet-astro/commit/9aa26b6974d73fb3ab3af4feca7617f6072b5381))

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
