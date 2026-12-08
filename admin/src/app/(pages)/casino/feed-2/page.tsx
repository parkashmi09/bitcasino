import { Suspense } from 'react'

import View from '@/views/casino/JsGames'

export const metadata = { title: 'Casino feed 2' }

export default function Page() {
  return (
    <Suspense>
      <View />
    </Suspense>
  )
}
