import { Suspense } from 'react'

import View from '@/views/casino/HouseEdge'

export const metadata = { title: 'House edge' }

export default function Page() {
  return (
    <Suspense>
      <View />
    </Suspense>
  )
}
