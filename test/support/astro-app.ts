import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { fileURLToPath } from 'node:url'
import { APP_ORIGIN } from './browser'

/** The server entry `astro build` writes for test/fixtures/app (Node adapter, middleware mode). */
export const ENTRY = fileURLToPath(
  new URL('../fixtures/app/dist/server/entry.mjs', import.meta.url),
)
/** The page Astro prerendered at build time. */
export const STATIC_PAGE = fileURLToPath(
  new URL('../fixtures/app/dist/client/static/index.html', import.meta.url),
)

type NodeHandler = (req: IncomingMessage, res: ServerResponse, next: () => void) => void

export interface AstroApp {
  /** Sends a request addressed to APP_ORIGIN to the built app over real HTTP. */
  fetch(request: Request): Promise<Response>
  close(): Promise<void>
}

/**
 * Serves the built app with node:http, the way `@astrojs/node` middleware
 * mode is mounted in Express. It stands behind a TLS proxy: requests carry
 * `X-Forwarded-Proto: https` and `X-Forwarded-Host: myapp.test`, which the
 * app trusts through `security.allowedDomains`.
 */
export async function startAstroApp(): Promise<AstroApp> {
  const { handler } = (await import(ENTRY)) as { handler: NodeHandler }
  const server = createServer((req, res) =>
    handler(req, res, () => {
      res.statusCode = 404
      res.end('not found')
    }),
  )
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address() as AddressInfo
  const origin = new URL(APP_ORIGIN)
  return {
    async fetch(request) {
      const url = new URL(request.url)
      const headers = new Headers(request.headers)
      headers.set('x-forwarded-proto', origin.protocol.replace(':', ''))
      headers.set('x-forwarded-host', origin.host)
      const body =
        request.method === 'GET' || request.method === 'HEAD' ? null : await request.text()
      return fetch(`http://127.0.0.1:${port}${url.pathname}${url.search}`, {
        method: request.method,
        headers,
        body,
        redirect: 'manual',
      })
    },
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()))
        server.closeAllConnections()
      }),
  }
}
