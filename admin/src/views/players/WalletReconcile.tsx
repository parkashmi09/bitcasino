'use client'

import { useState } from 'react'

import { ScaleIcon } from 'lucide-react'

import DataTable, { type Column } from '@/components/shared/DataTable'
import StatusBadge from '@/components/shared/StatusBadge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { useApi } from '@/hooks/use-api'
import { formatAmount } from '@/lib/format'

type Line = { currency: string; balance: string; ledgerSum: string; sportsSum?: string; drift: string; balanced: boolean }

/**
 * `GET admin/user/wallet/:userId/reconcile` (wallet:adjust) — a read-only check: each balance
 * against the sum of its own ledger (plus sports exchange movements for INR). It changes nothing;
 * a non-zero drift means a balance moved without a ledger row.
 */
const WalletReconcile = ({ userId }: { userId: string }) => {
  const [run, setRun] = useState(false)
  const q = useApi<{ balanced: boolean; currencies: Line[] }>(run ? `admin/user/wallet/${userId}/reconcile` : null)

  const columns: Column<Line>[] = [
    { key: 'currency', header: 'Coin', cell: r => r.currency },
    { key: 'balance', header: 'Balance', align: 'right', cell: r => <span className='font-mono tabular-nums'>{formatAmount(r.balance)}</span> },
    { key: 'ledger', header: 'Ledger sum', align: 'right', cell: r => <span className='font-mono tabular-nums'>{formatAmount(r.ledgerSum)}</span> },
    { key: 'sports', header: 'Sports', align: 'right', cell: r => <span className='font-mono tabular-nums'>{r.sportsSum ? formatAmount(r.sportsSum) : '—'}</span> },
    { key: 'drift', header: 'Drift', align: 'right', cell: r => <span className='font-mono tabular-nums'>{formatAmount(r.drift)}</span> },
    { key: 'status', header: 'Status', cell: r => <StatusBadge value={r.balanced ? 'verified' : 'failed'} /> }
  ]

  return (
    <Card className='mt-4 shadow-none'>
      <CardContent className='flex flex-col gap-3 pt-6'>
        <div className='flex flex-wrap items-center justify-between gap-3'>
          <div>
            <p className='font-semibold'>Ledger check</p>
            <p className='text-muted-foreground text-sm'>Compares each balance with the sum of its ledger. Read-only: nothing is corrected.</p>
          </div>
          <Button variant='outline' disabled={q.isFetching} onClick={() => (run ? void q.refetch() : setRun(true))}>
            <ScaleIcon /> {run ? 'Check again' : 'Check ledger'}
          </Button>
        </div>
        {run && (
          <>
            {q.data && <p className={q.data.balanced ? 'text-success text-sm' : 'text-danger text-sm'}>{q.data.balanced ? 'Every balance matches its ledger.' : 'Drift found: a balance does not match its ledger.'}</p>}
            <DataTable columns={columns} rows={q.data?.currencies} rowKey={r => r.currency} loading={q.isLoading} error={q.error} dense emptyMessage='No wallet currencies.' />
          </>
        )}
      </CardContent>
    </Card>
  )
}

export default WalletReconcile
