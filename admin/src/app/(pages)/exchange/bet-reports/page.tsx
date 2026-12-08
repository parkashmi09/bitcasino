import { Suspense } from 'react'

import View from '@/views/exchange/BetReports'

export const metadata = { title: 'Sports bet reports' }

export default function Page() {
  return (
    <Suspense>
      <View />
    </Suspense>
  )
}
