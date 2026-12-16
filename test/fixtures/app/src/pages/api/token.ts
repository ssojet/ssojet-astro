import { getAccessToken } from '@ssojet/astro'
import type { APIRoute } from 'astro'

export const GET: APIRoute = async (context) => {
  const accessToken = await getAccessToken(context)
  return Response.json({ hasToken: accessToken.length > 0 })
}
