/**
 * Errors the helpers throw for the SSOJet middleware to turn into a response.
 * They are recognized by a registry symbol, not `instanceof`, so they survive
 * being bundled into more than one chunk.
 */
const KIND = Symbol.for('@ssojet/astro.response')

type Kind = 'login' | 'unauthorized'

interface Branded {
  [KIND]: Kind
}

/**
 * Thrown by `requireUser()` when nobody is signed in. The middleware answers
 * with a 302 to `location` (`/auth/login?returnTo=...`).
 */
export class LoginRequiredError extends Error {
  readonly [KIND]: Kind = 'login'
  constructor(readonly location: string) {
    super('Sign-in required')
    this.name = 'LoginRequiredError'
  }
}

/**
 * Thrown by `getAccessToken()` when there is no session or it cannot be
 * refreshed. The middleware answers with a 401 JSON response.
 */
export class UnauthorizedError extends Error {
  readonly [KIND]: Kind = 'unauthorized'
  constructor() {
    super('Not signed in')
    this.name = 'UnauthorizedError'
  }
}

function kindOf(value: unknown): Kind | undefined {
  if (typeof value !== 'object' || value === null) return undefined
  const kind = (value as Partial<Branded>)[KIND]
  return kind === 'login' || kind === 'unauthorized' ? kind : undefined
}

/**
 * The SSOJet error inside `err`, if any. Astro may wrap an error thrown while
 * rendering, so the `cause` chain is followed a few levels.
 */
export function findSSOJetError(err: unknown): LoginRequiredError | UnauthorizedError | undefined {
  let current: unknown = err
  for (let depth = 0; depth < 5 && current !== undefined && current !== null; depth++) {
    if (kindOf(current) !== undefined) return current as LoginRequiredError | UnauthorizedError
    current = typeof current === 'object' ? (current as { cause?: unknown }).cause : undefined
  }
  return undefined
}

/** The response for an SSOJet error: a login redirect or a 401. */
export function responseFor(err: LoginRequiredError | UnauthorizedError): Response {
  if (kindOf(err) === 'login') {
    return new Response(null, {
      status: 302,
      headers: { Location: (err as LoginRequiredError).location, 'Cache-Control': 'no-store' },
    })
  }
  return new Response(JSON.stringify({ error: 'unauthorized' }), {
    status: 401,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  })
}
