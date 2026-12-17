import { ConfigError, clearDiscoveryCache, clearJwksCache, SSOJetClient } from '@ssojet/server-js'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { _resetClientCache } from '../src/lib/config'
import { LoginRequiredError, UnauthorizedError } from '../src/lib/errors'
import type { SSOJetLocals } from '../src/lib/types'
import { createAuthRoute, createOnRequest, ENV_NAMES, envFor } from '../src/runtime'
import { installFetchRewrite } from './support/fetch-rewrite'
import {
  CLIENT_ID,
  CLIENT_SECRET,
  MOCK_DOMAIN,
  type MockOidc,
  SESSION_KEY,
  startMockOidc,
} from './support/mock-oidc'

const APP = 'https://myapp.com'
const ENV: Record<string, string> = {
  SSOJET_DOMAIN: MOCK_DOMAIN,
  SSOJET_CLIENT_ID: CLIENT_ID,
  SSOJET_CLIENT_SECRET: CLIENT_SECRET,
  APP_BASE_URL: APP,
  SSOJET_SESSION_ENCRYPTION_KEY: SESSION_KEY,
}
const getEnv = (name: string) => ENV[name]

let idp: MockOidc
let restore: () => void
beforeAll(async () => {
  idp = await startMockOidc()
  restore = installFetchRewrite(idp.url)
})
afterAll(async () => {
  restore()
  await idp.close()
})
beforeEach(() => {
  idp.reset()
  clearDiscoveryCache()
  clearJwksCache()
  _resetClientCache()
})

type Locals = { user?: unknown; ssojet?: SSOJetLocals; runtime?: unknown }

function ctx(path: string, init: RequestInit = {}, locals: Locals = {}, isPrerendered = false) {
  const request = new Request(`${APP}${path}`, init)
  return { request, url: new URL(request.url), locals, isPrerendered }
}

const route = createAuthRoute({}, getEnv)
const onRequest = createOnRequest({}, getEnv)
const ok = () => Promise.resolve(new Response('page'))

function cookiesFrom(res: Response): string {
  return res.headers
    .getSetCookie()
    .filter((c) => !/Max-Age=0/.test(c))
    .map((c) => c.split(';')[0])
    .join('; ')
}

async function signIn(): Promise<string> {
  const login = await route(ctx('/auth/login'))
  const authorize = await fetch(login.headers.get('location') as string, { redirect: 'manual' })
  const cb = new URL(authorize.headers.get('location') as string)
  const res = await route(
    ctx(`${cb.pathname}${cb.search}`, { headers: { cookie: cookiesFrom(login) } }),
  )
  expect(res.status).toBe(302)
  return cookiesFrom(res)
}

describe('envFor', () => {
  it('prefers getEnv, then Cloudflare runtime bindings, then process.env', () => {
    process.env.SSOJET_ISSUER = 'from-process'
    process.env.SSOJET_DOMAIN = 'from-process'
    process.env.SSOJET_CLIENT_ID = 'from-process'
    const locals = { runtime: { env: { SSOJET_DOMAIN: 'from-bindings', SSOJET_CLIENT_ID: '' } } }
    const env = envFor(locals, (name) => (name === 'APP_BASE_URL' ? 'from-getenv' : undefined))
    expect(env.APP_BASE_URL).toBe('from-getenv')
    expect(env.SSOJET_DOMAIN).toBe('from-bindings')
    expect(env.SSOJET_CLIENT_ID).toBe('from-process')
    expect(env.SSOJET_ISSUER).toBe('from-process')
    delete process.env.SSOJET_ISSUER
    delete process.env.SSOJET_DOMAIN
    delete process.env.SSOJET_CLIENT_ID
  })

  it('reads only the SSOJet variables, and survives a throwing getEnv', () => {
    const env = envFor({}, (name) => {
      if (name === 'SSOJET_DOMAIN') throw new Error('boom')
      return `v-${name}`
    })
    expect(Object.keys(env).sort()).toEqual(
      ENV_NAMES.filter((n) => n !== 'SSOJET_DOMAIN' || process.env[n] !== undefined).sort(),
    )
  })

  it('ignores non-string bindings and works without getEnv', () => {
    const env = envFor({ runtime: { env: { SSOJET_DOMAIN: 42 } } })
    expect(env.SSOJET_DOMAIN).toBe(process.env.SSOJET_DOMAIN)
    expect(envFor({ runtime: { env: null } })).toBeTypeOf('object')
  })
})

describe('createOnRequest', () => {
  it('sets a signed-out user and locals', async () => {
    const c = ctx('/')
    const res = await onRequest(c, ok)
    expect(await res.text()).toBe('page')
    expect(c.locals.user).toBeNull()
    expect(c.locals.ssojet?.csrfToken).toBeNull()
    expect(c.locals.ssojet?.isPrerendered).toBe(false)
    expect(c.locals.ssojet?.getSession()).toBeNull()
    await expect(c.locals.ssojet?.getAccessToken()).rejects.toBeInstanceOf(UnauthorizedError)
  })

  it('sets the verified claims and a CSRF token for a session', async () => {
    const cookie = await signIn()
    const c = ctx('/', { headers: { cookie } })
    await onRequest(c, ok)
    expect(c.locals.user).toMatchObject({ sub: 'user-1', email: 'ada@example.com' })
    expect(c.locals.ssojet?.csrfToken).toMatch(/^[\w-]{43}$/)
    expect(c.locals.ssojet?.getSession()?.accessToken).toMatch(/^at-/)
  })

  it('does not touch configuration or cookies while prerendering', async () => {
    const strict = createOnRequest({}, () => undefined)
    const c = ctx('/', {}, {}, true)
    const res = await strict(c, ok)
    expect(res.status).toBe(200)
    expect(c.locals.user).toBeNull()
    expect(c.locals.ssojet?.isPrerendered).toBe(true)
    expect(c.locals.ssojet?.getSession()).toBeNull()
    await expect(c.locals.ssojet?.getAccessToken()).rejects.toBeInstanceOf(UnauthorizedError)
  })

  it('throws a ConfigError naming the missing variables (never their values)', async () => {
    const broken = createOnRequest({}, (name) => (name === 'SSOJET_CLIENT_SECRET' ? '' : ENV[name]))
    const saved = process.env.SSOJET_CLIENT_SECRET
    delete process.env.SSOJET_CLIENT_SECRET
    await expect(broken(ctx('/'), ok)).rejects.toThrow(
      new ConfigError(
        'Missing SSOJet configuration: SSOJET_CLIENT_SECRET. Set them as environment variables or pass them as options.',
      ),
    )
    if (saved !== undefined) process.env.SSOJET_CLIENT_SECRET = saved
  })

  it('turns LoginRequiredError into a 302 and UnauthorizedError into a 401', async () => {
    const login = await onRequest(ctx('/x'), () =>
      Promise.reject(new LoginRequiredError('/auth/login?returnTo=%2Fx')),
    )
    expect(login.status).toBe(302)
    expect(login.headers.get('location')).toBe('/auth/login?returnTo=%2Fx')
    expect(login.headers.get('cache-control')).toBe('no-store')
    const denied = await onRequest(ctx('/x'), () => Promise.reject(new UnauthorizedError()))
    expect(denied.status).toBe(401)
    expect(await denied.json()).toEqual({ error: 'unauthorized' })
  })

  it('finds an SSOJet error wrapped by the framework', async () => {
    const wrapped = new Error('render failed', { cause: new LoginRequiredError('/auth/login') })
    const res = await onRequest(ctx('/'), () => Promise.reject(wrapped))
    expect(res.status).toBe(302)
  })

  it('rethrows any other error', async () => {
    const boom = new Error('boom')
    await expect(onRequest(ctx('/'), () => Promise.reject(boom))).rejects.toBe(boom)
    await expect(onRequest(ctx('/'), () => Promise.reject('text'))).rejects.toBe('text')
  })

  it('adds the refreshed session cookie to the response, once', async () => {
    idp.behaviour.accessTokenTtlSec = 30
    const cookie = await signIn()
    const c = ctx('/', { headers: { cookie } })
    let second = ''
    const res = await onRequest(c, async () => {
      const first = await c.locals.ssojet!.getAccessToken()
      second = await c.locals.ssojet!.getAccessToken()
      expect(first).toMatch(/^at-/)
      expect(second).not.toBe(first)
      return new Response('page')
    })
    expect(idp.grants).toEqual(['authorization_code', 'refresh_token', 'refresh_token'])
    const set = res.headers.getSetCookie()
    expect(set).toHaveLength(1)
    expect(set[0]).toMatch(/^__ssojet_session=.+; HttpOnly; SameSite=Lax; Secure$/)
    expect(c.locals.ssojet!.getSession()?.accessToken).toBe(second)
  })

  it('copies a response with immutable headers to add the cookie', async () => {
    idp.behaviour.accessTokenTtlSec = 30
    const cookie = await signIn()
    const c = ctx('/', { headers: { cookie } })
    const immutable = Response.redirect(`${APP}/elsewhere`, 302)
    const res = await onRequest(c, async () => {
      await c.locals.ssojet!.getAccessToken()
      return immutable
    })
    expect(res).not.toBe(immutable)
    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toBe(`${APP}/elsewhere`)
    expect(res.headers.getSetCookie()).toHaveLength(1)
  })

  it('answers UnauthorizedError when the refresh token is refused', async () => {
    idp.behaviour.accessTokenTtlSec = 30
    const cookie = await signIn()
    const first = ctx('/', { headers: { cookie } })
    await onRequest(first, async () => {
      await first.locals.ssojet!.getAccessToken() // uses the refresh token
      return new Response('ok')
    })
    const second = ctx('/', { headers: { cookie } }) // the old, already-rotated cookie
    const res = await onRequest(second, async () => {
      await second.locals.ssojet!.getAccessToken()
      return new Response('unreachable')
    })
    expect(res.status).toBe(401)
  })

  it('rethrows unexpected refresh failures', async () => {
    const cookie = await signIn()
    const c = ctx('/', { headers: { cookie } })
    const boom = new Error('unexpected')
    const spy = vi.spyOn(SSOJetClient.prototype, 'getAccessToken').mockRejectedValue(boom)
    try {
      await expect(
        onRequest(c, async () => {
          await c.locals.ssojet!.getAccessToken()
          return new Response('unreachable')
        }),
      ).rejects.toBe(boom)
    } finally {
      spy.mockRestore()
    }
  })
})

describe('createAuthRoute', () => {
  it('serves the auth routes with options from the integration', async () => {
    const withScope = createAuthRoute({ scope: 'openid email' }, getEnv)
    const res = await withScope(ctx('/auth/login?login_hint=a%40b.c'))
    const q = new URL(res.headers.get('location') as string).searchParams
    expect(q.get('scope')).toBe('openid email')
    expect(q.get('login_hint')).toBe('a@b.c')
    expect((await route(ctx('/auth/session'))).status).toBe(200)
  })
})
