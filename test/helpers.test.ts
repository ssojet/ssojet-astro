import { ConfigError, type SessionData } from '@ssojet/server-js'
import { describe, expect, it } from 'vitest'
import { getAccessToken, requireUser } from '../src/helpers'
import { LoginRequiredError } from '../src/lib/errors'
import type { SSOJetLocals } from '../src/lib/types'

const user = { sub: 'user-1', email: 'ada@example.com' } as SessionData['user']

function locals(overrides: Partial<SSOJetLocals> = {}): SSOJetLocals {
  return {
    csrfToken: null,
    isPrerendered: false,
    getSession: () => null,
    getAccessToken: () => Promise.resolve('at-1'),
    ...overrides,
  }
}

function astro(path: string, l: object) {
  return { url: new URL(`https://myapp.com${path}`), locals: l }
}

function thrown(fn: () => unknown): unknown {
  try {
    fn()
  } catch (err) {
    return err
  }
  throw new Error('did not throw')
}

describe('requireUser', () => {
  it('returns the signed-in user', () => {
    expect(requireUser(astro('/p', { user, ssojet: locals() }))).toBe(user)
  })

  it('throws a login redirect back to the page, query included', () => {
    const err = thrown(() => requireUser(astro('/p?tab=2', { user: null, ssojet: locals() })))
    expect(err).toBeInstanceOf(LoginRequiredError)
    expect((err as LoginRequiredError).location).toBe('/auth/login?returnTo=%2Fp%3Ftab%3D2')
  })

  it('uses a safe returnTo option and drops an unsafe one', () => {
    const l = { user: null, ssojet: locals() }
    const ok = thrown(() => requireUser(astro('/p', l), { returnTo: '/home' }))
    expect((ok as LoginRequiredError).location).toBe('/auth/login?returnTo=%2Fhome')
    const bad = thrown(() => requireUser(astro('/p', l), { returnTo: '//evil.com' }))
    expect((bad as LoginRequiredError).location).toBe('/auth/login?returnTo=%2F')
  })

  it('treats a missing user local as signed out', () => {
    expect(thrown(() => requireUser(astro('/', { ssojet: locals() })))).toBeInstanceOf(
      LoginRequiredError,
    )
  })

  it('explains a missing integration', () => {
    const err = thrown(() => requireUser(astro('/', {})))
    expect(err).toBeInstanceOf(ConfigError)
    expect((err as Error).message).toContain('add ssojet() from @ssojet/astro')
  })

  it('refuses to run in a prerendered page', () => {
    const err = thrown(() => requireUser(astro('/', { ssojet: locals({ isPrerendered: true }) })))
    expect((err as Error).message).toContain('export const prerender = false')
  })
})

describe('getAccessToken', () => {
  it('delegates to locals.ssojet', async () => {
    await expect(getAccessToken(astro('/', { ssojet: locals() }))).resolves.toBe('at-1')
  })

  it('rejects (never throws synchronously) without the integration', async () => {
    const promise = getAccessToken(astro('/', {}))
    await expect(promise).rejects.toBeInstanceOf(ConfigError)
  })
})
