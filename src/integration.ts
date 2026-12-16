import { ConfigError } from '@ssojet/server-js'
import type { AstroIntegration } from 'astro'
import { AUTH_PATHS } from './lib/paths'
import type { SSOJetIntegrationOptions } from './lib/types'

const PACKAGE = '@ssojet/astro'
const VIRTUAL_ID = 'virtual:@ssojet/astro/options'
const RESOLVED_ID = `\0${VIRTUAL_ID}`

/** Options that would be written into the server bundle in plain text. */
const SECRET_OPTIONS = ['clientSecret', 'sessionSecrets'] as const

/** Added to `.astro/` so `Astro.locals.user` and `Astro.locals.ssojet` are typed. */
export const LOCALS_TYPES = `declare namespace App {
  interface Locals {
    /** The signed-in user's verified ID-token claims, or null. Set by @ssojet/astro. */
    user: import('@ssojet/astro').UserClaims | null
    /** Session helpers for this request. Set by @ssojet/astro. */
    ssojet: import('@ssojet/astro').SSOJetLocals
  }
}
`

/** Copies only the known, non-secret options, so nothing else reaches the bundle. */
export function publicOptions(options: SSOJetIntegrationOptions): SSOJetIntegrationOptions {
  for (const key of SECRET_OPTIONS) {
    if (key in options) {
      throw new ConfigError(
        `ssojet(): do not pass "${key}" in astro.config, it would be written into the build. Set SSOJET_CLIENT_SECRET and SSOJET_SESSION_ENCRYPTION_KEY in the environment instead.`,
      )
    }
  }
  const out: SSOJetIntegrationOptions = {}
  const copy = <K extends keyof SSOJetIntegrationOptions>(key: K) => {
    if (options[key] !== undefined) out[key] = options[key]
  }
  copy('domain')
  copy('clientId')
  copy('appBaseUrl')
  copy('issuer')
  copy('scope')
  copy('authorizationParams')
  copy('forwardLoginParams')
  copy('clockToleranceSec')
  copy('sessionTtlSec')
  return out
}

/** The Vite plugin that serves the options to the middleware and the auth route. */
export function optionsPlugin(options: SSOJetIntegrationOptions) {
  const source = `export default ${JSON.stringify(options)}\n`
  return {
    name: `${PACKAGE}:options`,
    resolveId(id: string) {
      return id === VIRTUAL_ID ? RESOLVED_ID : undefined
    },
    load(id: string) {
      return id === RESOLVED_ID ? source : undefined
    },
  }
}

/**
 * The SSOJet integration. Adds `GET /auth/login`, `GET /auth/callback`,
 * `POST /auth/logout` and `GET /auth/session`, and a middleware that sets
 * `Astro.locals.user`. Needs on-demand rendering (any server adapter).
 *
 * Configuration comes from the environment at runtime: `SSOJET_DOMAIN`,
 * `SSOJET_CLIENT_ID`, `SSOJET_CLIENT_SECRET`, `APP_BASE_URL`,
 * `SSOJET_SESSION_ENCRYPTION_KEY` (and optionally `SSOJET_ISSUER`). Options
 * given here win over the environment; secrets cannot be given here.
 *
 * ```js
 * // astro.config.mjs
 * import node from '@astrojs/node'
 * import ssojet from '@ssojet/astro'
 * export default defineConfig({ adapter: node({ mode: 'standalone' }), integrations: [ssojet()] })
 * ```
 */
export function ssojet(options: SSOJetIntegrationOptions = {}): AstroIntegration {
  const safe = publicOptions(options)
  return {
    name: PACKAGE,
    hooks: {
      'astro:config:setup': ({ config, injectRoute, addMiddleware, updateConfig, logger }) => {
        if (config.base !== '/' && config.base !== '') {
          throw new ConfigError(
            `ssojet(): base "${config.base}" is not supported yet. The routes live at /auth/* on the site root.`,
          )
        }
        if (config.trailingSlash === 'always') {
          logger.warn(
            'trailingSlash is "always", but SSOJet redirects to /auth/callback without one. Register both forms or use "ignore".',
          )
        }
        for (const pattern of AUTH_PATHS) {
          injectRoute({ pattern, entrypoint: `${PACKAGE}/routes/auth`, prerender: false })
        }
        addMiddleware({ entrypoint: `${PACKAGE}/middleware`, order: 'pre' })
        updateConfig({
          vite: {
            plugins: [optionsPlugin(safe)],
            // The runtime imports Astro virtual modules, so it must go through Vite.
            ssr: { noExternal: [PACKAGE] },
          },
        })
      },
      'astro:config:done': ({ injectTypes }) => {
        injectTypes({ filename: 'types.d.ts', content: LOCALS_TYPES })
      },
    },
  }
}
