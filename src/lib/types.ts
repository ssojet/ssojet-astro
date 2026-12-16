import type { SessionData, UserClaims } from '@ssojet/server-js'

/**
 * SSOJet configuration. Every field is optional: anything omitted is read from
 * the environment (`SSOJET_DOMAIN`, `SSOJET_CLIENT_ID`, `SSOJET_CLIENT_SECRET`,
 * `APP_BASE_URL`, `SSOJET_SESSION_ENCRYPTION_KEY`, `SSOJET_ISSUER`). Explicit
 * values always win.
 */
export interface SSOJetOptions {
  /** Tenant host, e.g. "acme.auth.ssojet.com". */
  domain?: string
  clientId?: string
  clientSecret?: string
  /** Public origin of the app, e.g. "https://myapp.com". The callback is `<appBaseUrl>/auth/callback`. */
  appBaseUrl?: string
  /** One or more session encryption keys (at least 32 characters). The first encrypts, all decrypt. */
  sessionSecrets?: string[]
  /** The exact `iss` of your tokens. Leave unset unless SSOJet told you otherwise. */
  issuer?: string
  scope?: string
  /** Static authorization parameters merged into every login request. */
  authorizationParams?: Record<string, string>
  /**
   * Query parameters of `/auth/login` that are copied to the authorization
   * request. Default: none (fail closed). Only list parameters any visitor
   * may set, for example `['connection_id', 'login_hint']`.
   */
  forwardLoginParams?: string[]
  clockToleranceSec?: number
  sessionTtlSec?: number
}

/** The browser-safe view of the signed-in user. Never contains a token. */
export interface SessionUser {
  sub: string
  email: string | null
  name: string | null
  /** Verified ID-token claims minus protocol claims (iss, aud, exp, iat, nonce...). */
  claims: Record<string, unknown>
}

/**
 * Body of `GET /auth/session`. The same shape as every SSOJet adapter, plus
 * `csrfToken`, which a sign-out form must post back to `/auth/logout`.
 */
export type SessionResponse =
  | { isAuthenticated: true; user: SessionUser; expiresAt: number; csrfToken: string }
  | { isAuthenticated: false; user: null }

export type { SessionData, UserClaims }

/**
 * Options of the `ssojet()` integration. They are written into the server
 * bundle, so they cannot hold secrets: `SSOJET_CLIENT_SECRET` and
 * `SSOJET_SESSION_ENCRYPTION_KEY` are read from the environment at runtime,
 * and so is anything else left out here.
 */
export type SSOJetIntegrationOptions = Omit<SSOJetOptions, 'clientSecret' | 'sessionSecrets'>

/** `Astro.locals.ssojet`, set by the SSOJet middleware on every request. */
export interface SSOJetLocals {
  /**
   * The logout CSRF token for the signed-in session, or null. `<SignOutButton>`
   * posts it; a hand-written form must post it as `csrf_token`.
   */
  readonly csrfToken: string | null
  /** True while Astro prerenders a page: there is no request and no session. */
  readonly isPrerendered: boolean
  /**
   * The decrypted session, or null. It contains tokens: never pass it to a
   * client component or render it.
   */
  getSession(): SessionData | null
  /**
   * A valid access token. An expiring token is refreshed and the new session
   * cookie is added to the response. Throws an `UnauthorizedError` (answered
   * with 401 by the middleware) when signed out. Call it in a page's
   * frontmatter or an endpoint, before the response starts streaming.
   */
  getAccessToken(): Promise<string>
}
