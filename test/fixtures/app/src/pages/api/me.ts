import { requireUser } from '@ssojet/astro'
import type { APIRoute } from 'astro'

export const GET: APIRoute = (context) => {
  const user = requireUser(context)
  return Response.json({ sub: user.sub, email: user.email })
}
