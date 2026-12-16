import type { SessionData, SSOJetClient } from '@ssojet/server-js'
import { TokenError } from '@ssojet/server-js'
import { type EnvRecord, getClient, isSecure, processEnv } from './lib/config'
import { appendCookies, parseCookieHeader, planSessionWrite } from './lib/cookies'
import { findSSOJetError, responseFor, UnauthorizedError } from './lib/errors'
import { csrfTokenForSession, handleAuthRequest, sessionFromJar } from './lib/handler'
import type { SSOJetLocals, SSOJetOptions } from './lib/types'

/** The environment variables SSOJet reads. */
export const ENV_NAMES = [
  'SSOJET_DOMAIN',
  'SSOJET_CLIENT_ID',
  'SSOJET_CLIENT_SECRET',
  'APP_BASE_URL',
  'SSOJET_SESSION_ENCRYPTION_KEY',
  'SSOJET_ISSUER',
] as const

/** Reads one variable from wherever the adapter keeps them, e.g. `getSecret` of `astro:env/server`. */
export type GetEnv = (name: string) => string | undefined

/** The parts of Astro's `APIContext` the runtime uses (Astro 5, 6 and 7 agree on them). */
export interface RequestContext {
  request: Request
  url: URL
  locals: object
  isPrerendered?: boolean
}

function runtimeEnvOf(locals: object): Record<string, unknown> | undefined {
  // @astrojs/cloudflare on Astro 5 exposes bindings as `locals.runtime.env`.
  const runtime = (locals as { runtime?: { env?: unknown } }).runtime
  const env = runtime?.env
  return typeof env === 'object' && env !== null ? (env as Record<string, unknown>) : undefined
}

/**
 * The SSOJet variables for one request, first found wins: `getEnv` (Astro's
 * `getSecret`, which every adapter implements), then the Cloudflare runtime
 * bindings, then `process.env` where there is one.
 */
export function envFor(locals: object, getEnv?: GetEnv): EnvRecord {
  const bindings = runtimeEnvOf(locals)
  const proc = processEnv()
  const env: EnvRecord = {}
  for (const name of ENV_NAMES) {
    let value: string | undefined
    try {
      value = getEnv?.(name)
    } catch {
      value = undefined
    }
    if (value === undefined || value === '') {
      const bound = bindings?.[name]
      value = typeof bound === 'string' && bound !== '' ? bound : proc[name]
    }
    if (value !== undefined) env[name] = value
  }
  return env
}

/** Adds `Set-Cookie` headers to a response, copying it when its headers are immutable. */
function withCookies(response: Response, setCookies: string[]): Response {
  if (setCookies.length === 0) return response
  try {
    for (const c of setCookies) response.headers.append('Set-Cookie', c)
    return response
  } catch {
    const copy = new Response(response.body, response)
    for (const c of setCookies) copy.headers.append('Set-Cookie', c)
    return copy
  }
}

function prerenderedLocals(): SSOJetLocals {
  return {
    csrfToken: null,
    isPrerendered: true,
    getSession: () => null,
    getAccessToken: () => Promise.reject(new UnauthorizedError()),
  }
}

async function requestLocals(
  client: SSOJetClient,
  request: Request,
  pending: string[],
): Promise<{ session: SessionData | null; locals: SSOJetLocals }> {
  const jar = parseCookieHeader(request.headers.get('cookie'))
  let session = await sessionFromJar(client, jar)
  const csrfToken = session ? await csrfTokenForSession(client, session) : null

  const locals: SSOJetLocals = {
    csrfToken,
    isPrerendered: false,
    getSession: () => session,
    async getAccessToken() {
      if (!session) throw new UnauthorizedError()
      let result: Awaited<ReturnType<SSOJetClient['getAccessToken']>>
      try {
        result = await client.getAccessToken(session)
      } catch (cause) {
        if (cause instanceof TokenError) throw new UnauthorizedError()
        throw cause
      }
      if (result.changed) {
        session = result.session
        const ops = planSessionWrite(await client.sealSession(session), jar, {
          secure: isSecure(client),
          ttlSec: client.config.sessionTtlSec,
        })
        const headers = new Headers()
        appendCookies(headers, ops)
        // A second refresh in the same request replaces the first one's cookies.
        pending.length = 0
        pending.push(...headers.getSetCookie())
      }
      return result.accessToken
    },
  }
  return { session, locals }
}

type Next = () => Promise<Response>

/**
 * The SSOJet middleware: sets `locals.user` (the verified ID-token claims, or
 * null) and `locals.ssojet`, turns `requireUser()` and `getAccessToken()`
 * failures into a login redirect or a 401, and adds the cookie of a refreshed
 * session to the response.
 *
 * Throws a ConfigError on the first on-demand request when the configuration
 * is missing or unsafe.
 */
export function createOnRequest(options: SSOJetOptions, getEnv?: GetEnv) {
  return async function onRequest(context: RequestContext, next: Next): Promise<Response> {
    const locals = context.locals as { user?: unknown; ssojet?: SSOJetLocals }
    if (context.isPrerendered) {
      // No request headers while prerendering: nobody is signed in.
      locals.user = null
      locals.ssojet = prerenderedLocals()
      return next()
    }
    const client = getClient(options, envFor(context.locals, getEnv))
    const pending: string[] = []
    const { session, locals: ssojet } = await requestLocals(client, context.request, pending)
    locals.user = session?.user ?? null
    locals.ssojet = ssojet
    let response: Response
    try {
      response = await next()
    } catch (err) {
      const known = findSSOJetError(err)
      if (known === undefined) throw err
      response = responseFor(known)
    }
    return withCookies(response, pending)
  }
}

/** The handler behind the four injected `/auth/*` routes. */
export function createAuthRoute(options: SSOJetOptions, getEnv?: GetEnv) {
  return function ALL(context: RequestContext): Promise<Response> {
    const client = getClient(options, envFor(context.locals, getEnv))
    return handleAuthRequest(client, context.request, options)
  }
}
