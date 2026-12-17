import { readFileSync } from 'node:fs'
import { clearDiscoveryCache, clearJwksCache } from '@ssojet/server-js'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { type AstroApp, STATIC_PAGE, startAstroApp } from './support/astro-app'
import { APP_ORIGIN, Browser } from './support/browser'
import { installFetchRewrite } from './support/fetch-rewrite'
import {
  CLIENT_ID,
  CLIENT_SECRET,
  MOCK_DOMAIN,
  MOCK_ISSUER,
  SESSION_KEY,
  startMockOidc,
} from './support/mock-oidc'

// test/fixtures/app is built by `astro build` (Node adapter) in the global
// setup, then served over HTTP by its own handler. SSOJet is the in-process
// mock OIDC provider. The configuration comes from the environment, as in
// production.
const ENV = {
  SSOJET_DOMAIN: MOCK_DOMAIN,
  SSOJET_CLIENT_ID: CLIENT_ID,
  SSOJET_CLIENT_SECRET: CLIENT_SECRET,
  APP_BASE_URL: APP_ORIGIN,
  SSOJET_SESSION_ENCRYPTION_KEY: SESSION_KEY,
}
Object.assign(process.env, ENV)

const idp = await startMockOidc()
const restoreFetch = installFetchRewrite(idp.url)
const server: AstroApp = await startAstroApp()

afterAll(async () => {
  await server.close()
  restoreFetch()
  await idp.close()
})

let browser: Browser
beforeEach(() => {
  idp.reset()
  clearDiscoveryCache()
  clearJwksCache()
  browser = new Browser((request) => server.fetch(request))
})

const app = (path: string) => `${APP_ORIGIN}${path}`

/** Drops whitespace between tags: Astro 5 and 6 keep the template's, Astro 7 does not. */
const compact = (html: string) => html.replace(/>\s+</g, '><')

async function signIn(b: Browser = browser, returnTo = '/protected') {
  return b.navigate(app(`/auth/login?returnTo=${encodeURIComponent(returnTo)}`))
}

async function session(b: Browser = browser) {
  const res = await b.request(app('/auth/session'))
  return (await res.json()) as {
    isAuthenticated: boolean
    user: { sub: string; email: string; claims: Record<string, unknown> } | null
    csrfToken?: string
  }
}

describe('integration', () => {
  it('injects all four /auth/* routes', async () => {
    expect((await browser.request(app('/auth/login'))).status).toBe(302)
    expect((await browser.request(app('/auth/callback'))).status).toBe(400)
    expect((await browser.request(app('/auth/session'))).status).toBe(200)
    expect((await browser.request(app('/auth/logout'))).status).toBe(405)
  })

  it('leaves other /auth/* paths to the app (404)', async () => {
    expect((await browser.request(app('/auth/whatever'))).status).toBe(404)
  })

  it('does not write any SSOJet option or secret into the build', () => {
    const html = readFileSync(STATIC_PAGE, 'utf8')
    expect(html).toContain('<p id="status">prerendered</p>')
    expect(html).not.toContain(CLIENT_SECRET)
    expect(html).not.toContain(SESSION_KEY)
  })

  it('renders <SignInButton> on a prerendered page as a GET form', () => {
    const html = compact(readFileSync(STATIC_PAGE, 'utf8'))
    expect(html).toContain(
      '<form method="get" action="/auth/login" data-ssojet="sign-in"><input type="hidden" name="returnTo" value="/protected"><button type="submit">Log in</button></form>',
    )
  })
})

describe('login', () => {
  it('redirects to the SSOJet authorize endpoint with PKCE (S256), state and nonce', async () => {
    const res = await browser.request(app('/auth/login?returnTo=%2Fprotected'))
    expect(res.status).toBe(302)
    expect(res.headers.get('cache-control')).toBe('no-store')
    const location = new URL(res.headers.get('location') as string)
    expect(`${location.origin}${location.pathname}`).toBe(`${MOCK_ISSUER}authorize`)
    const q = location.searchParams
    expect(q.get('response_type')).toBe('code')
    expect(q.get('client_id')).toBe(CLIENT_ID)
    expect(q.get('redirect_uri')).toBe(`${APP_ORIGIN}/auth/callback`)
    expect(q.get('code_challenge_method')).toBe('S256')
    expect(q.get('code_challenge')).toMatch(/^[\w-]{43}$/)
    expect(q.get('state')).toMatch(/^[\w-]{43}$/)
    expect(q.get('nonce')).toMatch(/^[\w-]{43}$/)
  })

  it('uses a fresh state, nonce and verifier for every login', async () => {
    const a = new URL((await browser.request(app('/auth/login'))).headers.get('location') as string)
    const b = new URL((await browser.request(app('/auth/login'))).headers.get('location') as string)
    for (const key of ['state', 'nonce', 'code_challenge']) {
      expect(a.searchParams.get(key)).not.toBe(b.searchParams.get(key))
    }
  })

  it('sets the transaction cookie HttpOnly, Secure, SameSite=Lax, Path=/, 10 minutes', async () => {
    await browser.request(app('/auth/login'))
    expect(browser.setCookies).toHaveLength(1)
    expect(browser.setCookies[0]).toMatch(
      /^__ssojet_tx=[^;]+; Max-Age=600; Path=\/; HttpOnly; SameSite=Lax; Secure$/,
    )
  })

  it('forwards only allow-listed parameters to SSOJet', async () => {
    const res = await browser.request(
      app('/auth/login?login_hint=ada%40example.com&prompt=login&unknown=1'),
    )
    const q = new URL(res.headers.get('location') as string).searchParams
    expect(q.get('login_hint')).toBe('ada@example.com')
    expect(q.get('prompt')).toBe('login')
    expect(q.has('unknown')).toBe(false)
  })

  it('answers 405 for POST /auth/login', async () => {
    const res = await browser.request(app('/auth/login'), {
      method: 'POST',
      headers: { origin: APP_ORIGIN },
    })
    expect(res.status).toBe(405)
    expect(res.headers.get('allow')).toBe('GET, HEAD')
  })
})

describe('full flow: login -> callback -> session -> logout', () => {
  it('signs in through the mock provider and lands on the page that asked', async () => {
    const { response, url, hops } = await browser.navigate(app('/protected'))
    expect(hops.map((h) => new URL(h.url).pathname)).toEqual([
      '/protected',
      '/auth/login',
      '/authorize',
      '/auth/callback',
      '/protected',
    ])
    expect(url).toBe(app('/protected'))
    expect(response.status).toBe(200)
    expect(await response.text()).toContain('<p id="email">ada@example.com</p>')
    expect(idp.grants).toEqual(['authorization_code'])
  })

  it('stores the session in an encrypted HttpOnly, Secure, SameSite=Lax cookie and clears the transaction', async () => {
    await signIn()
    const fromCallback = browser.setCookies.slice(1)
    const sessionCookie = fromCallback.find((c) => c.startsWith('__ssojet_session='))
    expect(sessionCookie).toMatch(
      /^__ssojet_session=[^;]+; Max-Age=86400; Path=\/; HttpOnly; SameSite=Lax; Secure$/,
    )
    const value = decodeURIComponent((sessionCookie as string).split(';')[0]!.split('=')[1]!)
    expect(value.split('.')).toHaveLength(5)
    expect(value).not.toContain('ada@example.com')
    expect(fromCallback).toContainEqual(
      expect.stringMatching(/^__ssojet_tx=; Max-Age=0;.*HttpOnly/),
    )
    expect(browser.cookies.has('__ssojet_tx')).toBe(false)
  })

  it('issues a new session cookie on every login (no fixation)', async () => {
    await signIn()
    const first = browser.cookies.get('__ssojet_session')!.value
    await signIn()
    expect(browser.cookies.get('__ssojet_session')!.value).not.toBe(first)
  })

  it('reports the user and a CSRF token at /auth/session, and never a token', async () => {
    await signIn()
    const res = await browser.request(app('/auth/session'))
    expect(res.headers.get('cache-control')).toBe('no-store')
    const raw = await res.text()
    const body = JSON.parse(raw)
    expect(body.isAuthenticated).toBe(true)
    expect(body.user).toMatchObject({
      sub: 'user-1',
      email: 'ada@example.com',
      name: 'Ada Lovelace',
    })
    expect(body.csrfToken).toMatch(/^[\w-]{43}$/)
    expect(raw).not.toMatch(/\b(at|rt)-[0-9a-f]{16}|eyJhbGci/)
  })

  it('sets Astro.locals.user for pages and endpoints, and keeps tokens out of the page', async () => {
    await signIn()
    const html = await (await browser.navigate(app('/'))).response.text()
    expect(html).toContain('<p id="status">in:ada@example.com</p>')
    expect(html).not.toMatch(/\bat-[0-9a-f]{16}|\brt-[0-9a-f]{16}|eyJhbGci/)
    const me = await browser.request(app('/api/me'))
    expect(me.status).toBe(200)
    expect(await me.json()).toEqual({ sub: 'user-1', email: 'ada@example.com' })
  })

  it('renders <SignOutButton> as a native form posting the CSRF token', async () => {
    await signIn()
    const { csrfToken } = await session()
    const html = compact(await (await browser.navigate(app('/'))).response.text())
    expect(html).toContain('<form method="post" action="/auth/logout" data-ssojet="sign-out">')
    expect(html).toContain(`<input type="hidden" name="csrf_token" value="${csrfToken}">`)
    expect(html).toContain('<input type="hidden" name="returnTo" value="/bye">')
    expect(html).toContain('<button class="sign-out" type="submit">Leave</button>')
  })

  it('logs out with the CSRF token: 303 to returnTo, cookies cleared, session gone', async () => {
    await signIn()
    const { csrfToken } = await session()
    const res = await browser.submitForm('/auth/logout', {
      csrf_token: csrfToken as string,
      returnTo: '/bye',
    })
    expect(res.status).toBe(303)
    expect(res.headers.get('location')).toBe(app('/bye'))
    expect(res.headers.getSetCookie()).toContainEqual(
      expect.stringMatching(/^__ssojet_session=; Max-Age=0; Expires=Thu, 01 Jan 1970/),
    )
    expect(browser.cookies.has('__ssojet_session')).toBe(false)
    expect((await session()).isAuthenticated).toBe(false)
    expect((await browser.request(app('/api/token'))).status).toBe(401)
  })

  it('refreshes an expiring access token and adds the new cookie to the response', async () => {
    idp.behaviour.accessTokenTtlSec = 30 // inside the 60 s refresh window
    await signIn()
    const before = browser.cookieHeader()
    const res = await browser.request(app('/api/token'))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ hasToken: true })
    expect(idp.grants).toEqual(['authorization_code', 'refresh_token'])
    expect(res.headers.getSetCookie()).toContainEqual(
      expect.stringMatching(/^__ssojet_session=.+Secure$/),
    )
    expect(browser.cookieHeader()).not.toBe(before)
    expect((await session()).isAuthenticated).toBe(true)
  })

  it('does not refresh or rewrite the cookie while the access token is fresh', async () => {
    await signIn()
    const res = await browser.request(app('/api/token'))
    expect(res.status).toBe(200)
    expect(res.headers.getSetCookie()).toEqual([])
    expect(idp.grants).toEqual(['authorization_code'])
  })
})

describe('requireUser', () => {
  it('redirects a signed-out page request to /auth/login with the page as returnTo', async () => {
    const res = await browser.request(app('/protected?tab=2'))
    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toBe('/auth/login?returnTo=%2Fprotected%3Ftab%3D2')
    expect(res.headers.get('cache-control')).toBe('no-store')
  })

  it('redirects a signed-out endpoint request the same way', async () => {
    const res = await browser.request(app('/api/me'))
    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toBe('/auth/login?returnTo=%2Fapi%2Fme')
  })

  it('leaves public pages alone and renders <SignInButton> as a GET form', async () => {
    const res = await browser.request(app('/'))
    expect(res.status).toBe(200)
    const html = compact(await res.text())
    expect(html).toContain('<p id="status">out</p>')
    expect(html).toContain(
      '<form method="get" action="/auth/login" data-ssojet="sign-in"><input type="hidden" name="login_hint" value="ada@example.com"><input type="hidden" name="returnTo" value="/protected"><button class="sign-in" type="submit">Sign in</button></form>',
    )
  })

  it('the sign-in form submits to a working login', async () => {
    const { url } = await browser.navigate(
      app('/auth/login?login_hint=ada%40example.com&returnTo=%2Fprotected'),
    )
    expect(url).toBe(app('/protected'))
  })

  it('answers 401 from getAccessToken when signed out', async () => {
    const res = await browser.request(app('/api/token'))
    expect(res.status).toBe(401)
    expect(await res.json()).toEqual({ error: 'unauthorized' })
  })
})

describe('callback attacks', () => {
  async function startAndGetAuthorize() {
    const res = await browser.request(app('/auth/login?returnTo=%2Fprotected'))
    return new URL(res.headers.get('location') as string)
  }

  it('rejects a state mismatch without calling the token endpoint', async () => {
    const authorize = await startAndGetAuthorize()
    const idpRes = await fetch(authorize, { redirect: 'manual' })
    const callback = new URL(idpRes.headers.get('location') as string)
    callback.searchParams.set('state', 'forged-state')
    const res = await browser.request(callback.toString())
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'authentication_failed' })
    expect(idp.grants).toEqual([])
    expect(browser.cookies.has('__ssojet_session')).toBe(false)
    expect(browser.cookies.has('__ssojet_tx')).toBe(false)
  })

  it('rejects a replayed callback (state is single use)', async () => {
    const authorize = await startAndGetAuthorize()
    const idpRes = await fetch(authorize, { redirect: 'manual' })
    const callback = idpRes.headers.get('location') as string
    const tx = browser.cookies.get('__ssojet_tx')!
    expect((await browser.request(callback)).status).toBe(302)
    browser.cookies.delete('__ssojet_session')
    browser.cookies.set('__ssojet_tx', tx)
    expect((await browser.request(callback)).status).toBe(400)
  })

  it('rejects an ID token whose nonce does not match the login request', async () => {
    idp.behaviour.nonceOverride = 'replayed-nonce'
    const { response } = await signIn()
    expect(response.status).toBe(400)
    expect(await response.json()).toEqual({ error: 'authentication_failed' })
    expect(browser.cookies.has('__ssojet_session')).toBe(false)
  })

  it('rejects an ID token signed by a key SSOJet does not publish', async () => {
    idp.behaviour.signWithForeignKey = true
    const { response } = await signIn()
    expect(response.status).toBe(400)
    expect(browser.cookies.has('__ssojet_session')).toBe(false)
  })

  it('rejects a callback without the transaction cookie (login CSRF)', async () => {
    const authorize = await startAndGetAuthorize()
    const idpRes = await fetch(authorize, { redirect: 'manual' })
    const fresh = new Browser((request) => server.fetch(request))
    const res = await fresh.request(idpRes.headers.get('location') as string)
    expect(res.status).toBe(400)
    expect(fresh.cookies.has('__ssojet_session')).toBe(false)
  })

  it('never echoes IdP error text', async () => {
    await startAndGetAuthorize()
    const res = await browser.request(
      app(
        '/auth/callback?error=access_denied&error_description=%3Cscript%3Ealert(1)%3C%2Fscript%3E',
      ),
    )
    expect(res.status).toBe(400)
    expect(await res.text()).toBe('{"error":"authentication_failed"}')
  })

  it('treats a tampered session cookie as signed out', async () => {
    await signIn()
    const c = browser.cookies.get('__ssojet_session')!
    browser.cookies.set('__ssojet_session', { ...c, value: `${c.value.slice(0, -4)}AAAA` })
    expect((await session()).isAuthenticated).toBe(false)
    expect((await browser.request(app('/protected'))).status).toBe(302)
  })
})

describe('open redirects', () => {
  const hostile = [
    'https://evil.com',
    '//evil.com',
    '/\\evil.com',
    '\\\\evil.com',
    '/%2F%2Fevil.com',
    '/%5Cevil.com',
    '%2F%2Fevil.com',
    '/%252F%252Fevil.com',
    'javascript:alert(1)',
    '/%09/evil.com',
  ]

  for (const returnTo of hostile) {
    it(`login returnTo ${JSON.stringify(returnTo)} lands on /`, async () => {
      const { url } = await signIn(browser, returnTo)
      expect(url).toBe(app('/'))
    })
  }

  it('keeps a same-origin path with a query', async () => {
    const { url } = await signIn(browser, '/protected?x=1')
    expect(url).toBe(app('/protected?x=1'))
  })

  for (const returnTo of ['https://evil.com', '//evil.com', '/%2F%2Fevil.com']) {
    it(`logout returnTo ${JSON.stringify(returnTo)} lands on /`, async () => {
      await signIn()
      const { csrfToken } = await session()
      const res = await browser.submitForm('/auth/logout', {
        csrf_token: csrfToken as string,
        returnTo,
      })
      expect(res.status).toBe(303)
      expect(res.headers.get('location')).toBe(app('/'))
    })
  }
})

describe('logout CSRF', () => {
  it('refuses GET /auth/logout', async () => {
    await signIn()
    const res = await browser.request(app('/auth/logout'))
    expect(res.status).toBe(405)
    expect(res.headers.get('allow')).toBe('POST')
    expect((await session()).isAuthenticated).toBe(true)
  })

  it('refuses a same-origin POST without the CSRF token', async () => {
    await signIn()
    const res = await browser.submitForm('/auth/logout', {})
    expect(res.status).toBe(403)
    expect(await res.json()).toEqual({ error: 'invalid_csrf_token' })
    expect(res.headers.getSetCookie()).toEqual([])
    expect((await session()).isAuthenticated).toBe(true)
  })

  it('refuses a wrong CSRF token', async () => {
    await signIn()
    const res = await browser.submitForm('/auth/logout', { csrf_token: 'x'.repeat(43) })
    expect(res.status).toBe(403)
    expect((await session()).isAuthenticated).toBe(true)
  })

  it("refuses another session's CSRF token", async () => {
    const other = new Browser((request) => server.fetch(request))
    await signIn(other)
    const { csrfToken } = await session(other)
    await signIn()
    const res = await browser.submitForm('/auth/logout', { csrf_token: csrfToken as string })
    expect(res.status).toBe(403)
    expect((await session()).isAuthenticated).toBe(true)
  })

  it('refuses a cross-site form post even with a valid token', async () => {
    await signIn()
    const { csrfToken } = await session()
    const res = await browser.submitForm(
      '/auth/logout',
      { csrf_token: csrfToken as string },
      'https://evil.com',
    )
    // Astro's own origin check (security.checkOrigin) answers first.
    expect(res.status).toBe(403)
    expect(res.headers.getSetCookie()).toEqual([])
    expect((await session()).isAuthenticated).toBe(true)
  })

  it('refuses a cross-site post that hides its Origin', async () => {
    await signIn()
    const { csrfToken } = await session()
    const res = await browser.submitForm(
      '/auth/logout',
      { csrf_token: csrfToken as string },
      null,
      'cross-site',
    )
    // Astro (Sec-Fetch-Site) or the SSOJet handler refuses it; either way nothing changes.
    expect(res.status).toBe(403)
    expect(res.headers.getSetCookie()).toEqual([])
    expect((await session()).isAuthenticated).toBe(true)
  })

  it('accepts the token in the x-ssojet-csrf header (fetch)', async () => {
    await signIn()
    const { csrfToken } = await session()
    const res = await browser.request(app('/auth/logout'), {
      method: 'POST',
      headers: { origin: APP_ORIGIN, 'x-ssojet-csrf': csrfToken as string },
    })
    expect(res.status).toBe(303)
    expect((await session()).isAuthenticated).toBe(false)
  })

  it('logs out a signed-out visitor without a token (nothing to protect)', async () => {
    const res = await browser.submitForm('/auth/logout', {})
    expect(res.status).toBe(303)
    expect(res.headers.get('location')).toBe(app('/'))
  })
})

describe('configuration (fail fast)', () => {
  let errors: ReturnType<typeof vi.spyOn>
  beforeEach(() => {
    errors = vi.spyOn(console, 'error').mockImplementation(() => {})
  })
  afterEach(() => {
    errors.mockRestore()
    Object.assign(process.env, ENV)
  })

  function logged(): string {
    return errors.mock.calls.flat().map(String).join('\n')
  }

  it('answers 500 on every on-demand page without the client secret, naming the variable only', async () => {
    process.env.SSOJET_CLIENT_SECRET = ''
    const res = await browser.request(app('/'))
    expect(res.status).toBe(500)
    expect(logged()).toContain('Missing SSOJet configuration: SSOJET_CLIENT_SECRET.')
    expect(await res.text()).not.toContain(SESSION_KEY)
    expect(logged()).not.toContain(SESSION_KEY)
  })

  it('refuses a session key shorter than 32 characters', async () => {
    process.env.SSOJET_SESSION_ENCRYPTION_KEY = 'too-short'
    const res = await browser.request(app('/auth/login'))
    expect(res.status).toBe(500)
    expect(logged()).toContain('at least 32 characters')
  })

  it('reads the environment at runtime, not at build time', async () => {
    process.env.APP_BASE_URL = 'https://other.test'
    const res = await browser.request(app('/auth/login'))
    const q = new URL(res.headers.get('location') as string).searchParams
    expect(q.get('redirect_uri')).toBe('https://other.test/auth/callback')
  })
})
