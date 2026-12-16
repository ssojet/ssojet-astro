import { ssojet } from './integration'

export default ssojet

export type { SessionData, UserClaims } from '@ssojet/server-js'
export {
  CallbackError,
  ConfigError,
  SessionError,
  SSOJetError,
  TokenError,
} from '@ssojet/server-js'
export { type AstroLike, getAccessToken, type RequireUserOptions, requireUser } from './helpers'
export { claimEquals, claimIncludes, toSessionUser } from './lib/claims'
export { CSRF_FIELD, CSRF_HEADER } from './lib/csrf'
export { LoginRequiredError, UnauthorizedError } from './lib/errors'
export { CALLBACK_PATH, LOGIN_PATH, LOGOUT_PATH, SESSION_PATH } from './lib/paths'
export { safeReturnTo } from './lib/return-to'
export type {
  SessionResponse,
  SessionUser,
  SSOJetIntegrationOptions,
  SSOJetLocals,
  SSOJetOptions,
} from './lib/types'
export { clientReturnTo, type LoginOptions, loginParams, loginUrl } from './url'
export { ssojet }
