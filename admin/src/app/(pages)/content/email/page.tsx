import { Suspense } from 'react'

import EmailPlayers from '@/views/players/EmailPlayers'

export const metadata = { title: 'Email players' }

export default function Page() {
  return (
    <Suspense>
      <EmailPlayers />
    </Suspense>
  )
}
