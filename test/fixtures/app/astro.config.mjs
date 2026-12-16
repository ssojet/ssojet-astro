// @ts-check
import node from '@astrojs/node'
import ssojet from '@ssojet/astro'
import { defineConfig } from 'astro/config'

// The flow tests serve this app's build in-process through the Node adapter's
// middleware-mode handler. In production it sits behind a TLS proxy at
// https://myapp.test, so the forwarded host and protocol are trusted for it.
export default defineConfig({
  output: 'server',
  adapter: node({ mode: 'middleware' }),
  security: { allowedDomains: [{ hostname: 'myapp.test', protocol: 'https' }] },
  integrations: [ssojet({ forwardLoginParams: ['login_hint'] })],
})
