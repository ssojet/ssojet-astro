/**
 * `@ssojet/astro/middleware`, added by the integration with `order: 'pre'`.
 * It only exists inside an Astro build: the options come from a virtual
 * module the integration writes, the secrets from `astro:env/server`.
 */

import { getSecret } from 'astro:env/server'
import options from 'virtual:@ssojet/astro/options'
import type { MiddlewareHandler } from 'astro'
import { createOnRequest } from './runtime'

export const onRequest: MiddlewareHandler = createOnRequest(options, getSecret)
