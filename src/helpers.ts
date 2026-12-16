import { ConfigError, type UserClaims } from '@ssojet/server-js'
import { LoginRequiredError } from './lib/errors'
import { LOGIN_PATH } from './lib/paths'
import { safeReturnTo } from './lib/return-to'
import type { SSOJetLocals } from './lib/types'

/** `Astro` in a page, or the `context` of an endpoint or middleware. */
export interface AstroLike {
  locals: object
  url: URL
}

export interface RequireUserOptions {
  /**
   * Where to come back to after login. A path on this app; anything else is
   * replaced by `/`. Default: the requested page's path and query.
   */
  returnTo?: string
}

function ssojetLocals(
  astro: AstroLike,
  caller: string,
): {
  user: UserClaims | null
  ssojet: SSOJetLocals
} {
  const locals = astro.locals as { user?: UserClaims | null; ssojet?: SSOJetLocals }
  if (locals.ssojet === undefined) {
    throw new ConfigError(
      `${caller} needs the SSOJet middleware: add ssojet() from @ssojet/astro to "integrations" in astro.config`,
    )
  }
  if (locals.ssojet.isPrerendered) {
    throw new ConfigError(
      `${caller} cannot run in a prerendered page: add \`export const prerender = false\` to it`,
    )
  }
  return { user: locals.user ?? null, ssojet: locals.ssojet }
}

/**
 * The signed-in user's verified ID-token claims. When nobody is signed in it
 * throws, and the SSOJet middleware answers with a redirect to `/auth/login`
 * that brings the user back to this page afterwards.
 *
 * Call it in the frontmatter of the page itself (not a layout or child
 * component, which render after the response has started) or in an endpoint.
 *
 * ```astro
 * ---
 * import { requireUser } from '@ssojet/astro'
 * export const prerender = false
 * const user = requireUser(Astro)
 * ---
 * ```
 */
export function requireUser(astro: AstroLike, options: RequireUserOptions = {}): UserClaims {
  const { user } = ssojetLocals(astro, 'requireUser()')
  if (user) return user
  const returnTo = safeReturnTo(options.returnTo ?? `${astro.url.pathname}${astro.url.search}`)
  throw new LoginRequiredError(`${LOGIN_PATH}?returnTo=${encodeURIComponent(returnTo)}`)
}

/**
 * A valid access token for calling your API. An expiring token is refreshed
 * and the new session cookie is added to the response. Signed out, it throws
 * and the middleware answers with 401.
 */
export function getAccessToken(astro: AstroLike): Promise<string> {
  try {
    return ssojetLocals(astro, 'getAccessToken()').ssojet.getAccessToken()
  } catch (err) {
    return Promise.reject(err)
  }
}
