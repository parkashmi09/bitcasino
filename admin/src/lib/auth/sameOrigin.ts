/**
 * Login-CSRF guard for the cookie-writing routes (/api/auth/session, /api/auth/logout, /api/branch/*).
 * A cross-site form can POST text/plain without a preflight; it cannot send same-origin fetch
 * metadata nor an Origin matching this host, and cannot send application/json without one.
 * Returns a 403 response to send back, or null when the request may go on.
 */
export function rejectCrossSite(req: Request, { json = true } = {}): Response | null {
  const site = req.headers.get('sec-fetch-site')
  const origin = req.headers.get('origin')
  let sameOrigin = site === 'same-origin'

  if (!site && origin) {
    try {
      sameOrigin = new URL(origin).host === req.headers.get('host')
    } catch {
      sameOrigin = false
    }
  }

  const jsonOk = !json || (req.headers.get('content-type') ?? '').toLowerCase().startsWith('application/json')

  if (sameOrigin && jsonOk) return null

  return Response.json({ success: false, error: { code: 'CROSS_SITE_REQUEST', message: 'Refused: not a same-origin request' } }, { status: 403 })
}
