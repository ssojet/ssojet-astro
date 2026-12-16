import { ConfigError } from '@ssojet/server-js'
import { describe, expect, it, vi } from 'vitest'
import ssojetDefault, { ssojet } from '../src/index'
import { LOCALS_TYPES, type optionsPlugin, publicOptions } from '../src/integration'

type Hooks = Required<ReturnType<typeof ssojet>['hooks']>

function setup(options: Parameters<typeof ssojet>[0] = {}, config: Record<string, unknown> = {}) {
  const integration = ssojet(options)
  const calls = {
    routes: [] as Array<{ pattern: string; entrypoint: string; prerender?: boolean }>,
    middleware: [] as Array<{ entrypoint: string; order: string }>,
    updates: [] as Array<{
      vite: { plugins: Array<ReturnType<typeof optionsPlugin>>; ssr: unknown }
    }>,
    warnings: [] as string[],
  }
  const hook = (integration.hooks as Hooks)['astro:config:setup'] as unknown as (
    args: unknown,
  ) => void
  hook({
    config: { base: '/', trailingSlash: 'ignore', ...config },
    injectRoute: (r: (typeof calls.routes)[number]) => calls.routes.push(r),
    addMiddleware: (m: (typeof calls.middleware)[number]) => calls.middleware.push(m),
    updateConfig: (u: (typeof calls.updates)[number]) => calls.updates.push(u),
    logger: { warn: (m: string) => calls.warnings.push(m) },
  })
  return { integration, calls }
}

describe('ssojet()', () => {
  it('is the default export and is named after the package', () => {
    expect(ssojetDefault).toBe(ssojet)
    expect(ssojet().name).toBe('@ssojet/astro')
  })

  it('injects the four /auth/* routes, on demand, from one endpoint', () => {
    const { calls } = setup()
    expect(calls.routes).toEqual(
      ['/auth/login', '/auth/callback', '/auth/logout', '/auth/session'].map((pattern) => ({
        pattern,
        entrypoint: '@ssojet/astro/routes/auth',
        prerender: false,
      })),
    )
  })

  it('adds its middleware first', () => {
    expect(setup().calls.middleware).toEqual([
      { entrypoint: '@ssojet/astro/middleware', order: 'pre' },
    ])
  })

  it('bundles the runtime through Vite and serves only public options to it', () => {
    const { calls } = setup({ domain: 'acme.auth.ssojet.com', forwardLoginParams: ['login_hint'] })
    const vite = calls.updates[0]!.vite
    expect(vite.ssr).toEqual({ noExternal: ['@ssojet/astro'] })
    const plugin = vite.plugins[0]!
    const id = plugin.resolveId('virtual:@ssojet/astro/options') as string
    expect(id).toBe('\0virtual:@ssojet/astro/options')
    expect(plugin.resolveId('other')).toBeUndefined()
    expect(plugin.load(id)).toBe(
      'export default {"domain":"acme.auth.ssojet.com","forwardLoginParams":["login_hint"]}\n',
    )
    expect(plugin.load('other')).toBeUndefined()
  })

  it('refuses secrets in astro.config, since they would be written into the build', () => {
    expect(() => ssojet({ clientSecret: 'x' } as never)).toThrow(ConfigError)
    expect(() => ssojet({ sessionSecrets: ['x'] } as never)).toThrow(
      /would be written into the build/,
    )
  })

  it('refuses a base path, and warns about trailingSlash "always"', () => {
    expect(() => setup({}, { base: '/docs' })).toThrow(/base "\/docs" is not supported/)
    expect(setup({}, { base: '' }).calls.routes).toHaveLength(4)
    expect(setup({}, { trailingSlash: 'always' }).calls.warnings[0]).toMatch(/trailingSlash/)
  })

  it('types Astro.locals through injectTypes', () => {
    const injectTypes = vi.fn()
    const hook = (ssojet().hooks as Hooks)['astro:config:done'] as unknown as (a: unknown) => void
    hook({ injectTypes })
    expect(injectTypes).toHaveBeenCalledWith({ filename: 'types.d.ts', content: LOCALS_TYPES })
    expect(LOCALS_TYPES).toContain("user: import('@ssojet/astro').UserClaims | null")
    expect(LOCALS_TYPES).toContain("ssojet: import('@ssojet/astro').SSOJetLocals")
  })
})

describe('publicOptions', () => {
  it('keeps known options only, and drops undefined ones', () => {
    const all = {
      domain: 'd',
      clientId: 'c',
      appBaseUrl: 'https://a.com',
      issuer: 'https://i/',
      scope: 'openid',
      authorizationParams: { a: '1' },
      forwardLoginParams: ['login_hint'],
      clockToleranceSec: 5,
      sessionTtlSec: 60,
    }
    expect(publicOptions({ ...all, extra: 'no' } as never)).toEqual(all)
    expect(publicOptions({ domain: undefined } as never)).toEqual({})
  })
})
