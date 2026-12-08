import { Suspense } from 'react'

import WagerAdmin from '@/views/players/WagerAdmin'

export const metadata = { title: 'Wager Requirement' }

export default function Page() {
  return (
    <Suspense>
      <WagerAdmin />
    </Suspense>
  )
}
