import { describe, expect, it } from 'vitest'
import {
  findSSOJetError,
  LoginRequiredError,
  responseFor,
  UnauthorizedError,
} from '../src/lib/errors'

describe('findSSOJetError', () => {
  it('finds the error itself or in a cause chain', () => {
    const login = new LoginRequiredError('/auth/login')
    expect(findSSOJetError(login)).toBe(login)
    const deep = new Error('a', { cause: new Error('b', { cause: login }) })
    expect(findSSOJetError(deep)).toBe(login)
  })

  it('recognizes a copy from another bundle by its registry symbol', () => {
    const foreign = { [Symbol.for('@ssojet/astro.response')]: 'unauthorized' }
    expect(findSSOJetError(foreign)).toBe(foreign)
  })

  it('ignores anything else, including a forged kind and endless causes', () => {
    expect(findSSOJetError(new Error('x'))).toBeUndefined()
    expect(findSSOJetError(null)).toBeUndefined()
    expect(findSSOJetError('text')).toBeUndefined()
    expect(findSSOJetError({ [Symbol.for('@ssojet/astro.response')]: 'other' })).toBeUndefined()
    const loop: { cause?: unknown } = {}
    loop.cause = loop
    expect(findSSOJetError(loop)).toBeUndefined()
  })
})

describe('responseFor', () => {
  it('builds the login redirect and the 401', async () => {
    const login = responseFor(new LoginRequiredError('/auth/login?returnTo=%2F'))
    expect(login.status).toBe(302)
    expect(login.headers.get('location')).toBe('/auth/login?returnTo=%2F')
    const denied = responseFor(new UnauthorizedError())
    expect(denied.status).toBe(401)
    expect(denied.headers.get('cache-control')).toBe('no-store')
    expect(await denied.json()).toEqual({ error: 'unauthorized' })
  })

  it('names the errors', () => {
    expect(new LoginRequiredError('/x').name).toBe('LoginRequiredError')
    expect(new UnauthorizedError().name).toBe('UnauthorizedError')
  })
})
