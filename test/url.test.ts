import { describe, expect, it } from 'vitest'
import { clientReturnTo, loginParams, loginUrl } from '../src/url'

describe('clientReturnTo', () => {
  it.each([
    ['/', '/'],
    ['/a?b=1', '/a?b=1'],
    [undefined, '/'],
    ['', '/'],
    ['//evil.com', '/'],
    ['/\\evil.com', '/'],
    ['https://evil.com', '/'],
    ['/a\\b', '/'],
    ['/a\nb', '/'],
  ])('%j -> %j', (input, expected) => {
    expect(clientReturnTo(input)).toBe(expected)
  })
})

describe('loginParams / loginUrl', () => {
  it('defaults returnTo to the current page', () => {
    expect(loginParams({}, '/here?x=1')).toEqual([['returnTo', '/here?x=1']])
    expect(loginUrl()).toBe('/auth/login?returnTo=%2F')
  })

  it('adds connection, hint and extra params; returnTo always wins its own key', () => {
    expect(
      loginUrl(
        {
          returnTo: '/dash',
          connectionId: 'conn_1',
          loginHint: 'a@b.c',
          params: { returnTo: 'https://evil.com', org: 'acme' },
        },
        '/ignored',
      ),
    ).toBe('/auth/login?returnTo=%2Fdash&org=acme&connection_id=conn_1&login_hint=a%40b.c')
  })

  it('falls back to / for an unsafe current path', () => {
    expect(loginParams({}, '//evil.com')).toEqual([['returnTo', '/']])
  })
})
