import { Suspense } from 'react'

import View from '@/views/casino/GisPromos'

export const metadata = { title: 'Free spins & vouchers' }

export default function Page() {
  return (
    <Suspense>
      <View />
    </Suspense>
  )
}
