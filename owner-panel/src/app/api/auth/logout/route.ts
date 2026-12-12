import { rejectCrossSite } from '@/lib/auth/sameOrigin'
import { clearSession } from '@/lib/auth/session'

export const dynamic = 'force-dynamic'

export async function POST(req: Request) {
  const refused = rejectCrossSite(req, { json: false })

  if (refused) return refused

  await clearSession()

  return Response.json({ success: true, data: { signedOut: true } })
}
