# Contributing

Thanks for helping. This is a single-package repo (the root is the package).

## Setup

Requirements: Node.js 22.23.4 or newer (Astro 7, which the lockfile pins) and pnpm 10.24.0
(`corepack enable` picks it up from `packageManager`).

```bash
pnpm install --frozen-lockfile
pnpm check          # biome lint + format check
pnpm typecheck      # tsc on the package, then `astro check` on the test app
pnpm test:coverage  # unit tests + flow tests against a built Astro app
pnpm build
pnpm check:edge && pnpm check:package
```

Run all of these before opening a pull request. CI runs them on Node 22 and 24 with Astro 7,
and runs the tests once more on Astro 5 (Node 20) and Astro 6.

## Layout

| Path | What |
|---|---|
| `src/integration.ts` | `ssojet()`: injects the routes and the middleware, serves the options as a virtual module |
| `src/runtime.ts` | The middleware and the auth route, independent of Astro's virtual modules (unit-tested) |
| `src/middleware.ts`, `src/routes/auth.ts` | Thin entries Astro loads; they wire `runtime.ts` to `astro:env/server` and the options |
| `src/helpers.ts` | `requireUser()` and `getAccessToken()` |
| `src/lib/` | Framework-free core shared with the other SSOJet adapters: config, cookies, CSRF, `returnTo`, the `/auth/*` handler |
| `components/` | `<SignInButton>` and `<SignOutButton>`, shipped as `.astro` source and compiled by the app |
| `test/support/` | Mock OIDC provider (in-process HTTP server), a cookie-jar browser, the built-app server |
| `test/fixtures/app/` | The Astro app the flow tests build (`astro build`, Node adapter) and serve |

The flow tests install the package into the test app as `node_modules/@ssojet/astro`
(a symlink to the repo, `scripts/link-fixture.mjs`), so the app resolves it exactly as a
user's app resolves the published package.

`attw` skips `./components`: it points at `.astro` files, which only Astro's tooling can
type. `astro check` on the test app covers them instead.

## Rules

- Changes go through pull requests against `main`.
- Use [Conventional Commits](https://www.conventionalcommits.org/) for commits and for the PR title (a workflow checks it): `feat:` (minor), `fix:` (patch), and `docs:`, `test:`, `chore:`, `ci:` (no release).
- Login logic lives in `@ssojet/server-js`. This package only adapts it to Astro. Do not copy it here.
- Runtime code must use Web APIs only (`pnpm check:edge` enforces it): Astro apps deploy to Cloudflare, Deno and edge functions.
- Never put a secret into the integration options: they are written into the build.
- Never weaken the `returnTo` open-redirect guard or the logout CSRF check, and never return tokens from `/auth/session` or put them in `Astro.locals.user`.
- Tests never touch the network: the mock provider stands in for SSOJet.
- Add tests for every behaviour change. Coverage thresholds are enforced.
- Do not commit secrets.

## Releases

release-please opens a Release PR from the commit history. Merging it tags the release and publishes to npm with provenance. Never publish from a laptop.
