/**
 * `@ssojet/astro/routes/auth`: the endpoint the integration injects at
 * `/auth/login`, `/auth/callback`, `/auth/logout` and `/auth/session`.
 */

import { getSecret } from 'astro:env/server'
import options from 'virtual:@ssojet/astro/options'
import type { APIRoute } from 'astro'
import { createAuthRoute } from '../runtime'

export const prerender = false

export const ALL: APIRoute = createAuthRoute(options, getSecret)
