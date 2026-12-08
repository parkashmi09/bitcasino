'use client'

import { useState } from 'react'

import Link from 'next/link'

import { PencilIcon } from 'lucide-react'

import useReportMoney from '@/components/shared/ReportMoney'
import DataTable, { type Column } from '@/components/shared/DataTable'
import FormDialog from '@/components/shared/FormDialog'
import PageHeader from '@/components/shared/PageHeader'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { useSession } from '@/contexts/SessionContext'
import { useApi, useApiMutation, useListState, usePagedApi } from '@/hooks/use-api'
import { api } from '@/lib/api/client'
import { cn } from '@/lib/utils'
import { MULTIPLIER_ERROR, SetMultiplierDialog, WAGER_API, WagerLockSwitch, validMultiplier } from './WagerTab'

/** One row of `GET admin/user/wager` — money in USD. */
type Row = {
  userId: number | string
  username: string | null
  email: string | null
  multiplier: string
  locked: boolean
  totalDeposited: string
  target: string
  wagered: string
  remaining: string
  percentage: string
  met: boolean
}

const CHANNELS = [
  { value: 'direct', label: 'Direct players' },
  { value: 'agent', label: 'Agent players' },
  { value: 'all', label: 'All players' }
]

/**
 * Wager requirement: each player's rollover (approved deposits × multiplier) against what they
 * have wagered, and the multiplier that sets it.
 *
 *   GET  admin/user/wager                     list (users:read, the caller's tree)
 *   GET  admin/user/wager/common              site-wide default
 *   POST admin/user/wager/:userId             one player's multiplier (users:write)
 *   POST admin/user/wager/:userId/lock        lock: "apply to all" skips the player
 *   POST admin/user/wager/bulk/multiplier     default + every unlocked player (house only)
 */
const WagerAdmin = () => {
  const money = useReportMoney()
  const { can, actor } = useSession()
  const canEdit = can('users:write')
  const canBulk = canEdit && actor?.direct === true
  const { state, set, query } = useListState(['channel', 'lockedOnly'], { channel: 'direct' })

  const list = usePagedApi<Row>(WAGER_API, {
    limit: query.limit,
    page: query.page,
    channel: state.channel || 'direct',
    search: query.search || undefined,
    lockedOnly: state.lockedOnly === 'true' ? true : undefined
  })

  const common = useApi<{ multiplier: string }>(`${WAGER_API}/common`)
  const defaultX = common.data?.multiplier

  const [globalX, setGlobalX] = useState('')
  const [confirmAll, setConfirmAll] = useState(false)
  const [editing, setEditing] = useState<Row | null>(null)

  const updateAll = useApiMutation({
    fn: () => api.post<{ updated: number; skippedLocked: number }>(`${WAGER_API}/bulk/multiplier`, { multiplier: globalX.trim() }),
    invalidate: [['paged', WAGER_API], ['api', `${WAGER_API}/common`]],
    success: r => `Multiplier set to ${globalX}× for ${r.updated} players (${r.skippedLocked} locked skipped)`,
    onSuccess: () => {
      setGlobalX('')
      setConfirmAll(false)
    }
  })

  const columns: Column<Row>[] = [
    {
      key: 'player',
      header: 'Player',
      cell: r => (
        <Link href={`/users/${r.userId}?tab=wager`} className='group block min-w-0'>
          <p className='truncate font-semibold group-hover:underline'>{r.username || '—'}</p>
          <p className='text-muted-foreground truncate text-xs'>
            {r.email || '—'} · <span className='font-mono'>{r.userId}</span>
          </p>
        </Link>
      )
    },
    { key: 'dep', header: 'Deposited', align: 'right', cell: r => <span className='tabular-nums'>{money.format(r.totalDeposited, 'USD')}</span> },
    { key: 'wager', header: 'Wagered', align: 'right', cell: r => <span className='tabular-nums'>{money.format(r.wagered, 'USD')}</span> },
    {
      key: 'target',
      header: 'Target',
      align: 'right',
      cell: r => (
        <div className='tabular-nums'>
          <p>{money.format(r.target, 'USD')}</p>
          <p className='text-muted-foreground text-xs'>deposits × {Number(r.multiplier)}</p>
        </div>
      )
    },
    {
      key: 'progress',
      header: 'Achieved',
      className: 'min-w-48',
      cell: r => {
        const pct = Number(r.percentage)

        return (
          <div className='flex items-center gap-3'>
            <div className='bg-muted h-1.5 flex-1 overflow-hidden rounded-full'>
              <div className={cn('h-full rounded-full', r.met ? 'bg-success' : 'bg-foreground/70')} style={{ width: `${Math.max(0, Math.min(100, pct))}%` }} />
            </div>
            <span className={cn('w-16 text-right text-sm font-semibold tabular-nums', r.met && 'text-success')}>{pct.toFixed(1)}%</span>
          </div>
        )
      }
    },
    {
      key: 'locked',
      header: 'Locked',
      cell: r => (canEdit ? <WagerLockSwitch userId={String(r.userId)} locked={r.locked} label={`Lock multiplier for ${r.username ?? r.userId}`} /> : r.locked ? 'Yes' : 'No')
    },
    ...(canEdit
      ? [
          {
            key: 'actions',
            header: '',
            align: 'right' as const,
            cell: (r: Row) => (
              <Button size='icon-sm' variant='ghost' title='Edit multiplier' aria-label={`Edit multiplier for ${r.username ?? r.userId}`} onClick={() => setEditing(r)}>
                <PencilIcon />
              </Button>
            )
          }
        ]
      : [])
  ]

  return (
    <div>
      <PageHeader
        title='Wager Requirement'
        description='Each player’s rollover: approved deposits (USD) × multiplier, against what they have wagered. A player cannot withdraw until the wager reaches the target.'
      />

      {canBulk && (
        <Card className='mb-4 flex flex-row flex-wrap items-center justify-between gap-4 p-5'>
          <div className='min-w-0'>
            <p className='font-semibold'>Default multiplier: {defaultX ? `${Number(defaultX)}×` : '—'}</p>
            <p className='text-muted-foreground mt-1 text-sm'>&quot;Apply to all&quot; sets the default and every player on the site, except locked ones.</p>
          </div>
          <div className='flex items-center gap-2'>
            <div className='relative'>
              <Input
                aria-label='New default multiplier'
                inputMode='decimal'
                placeholder={defaultX ?? ''}
                className='w-24 pr-7'
                value={globalX}
                onChange={e => setGlobalX(e.target.value.replace(/[^0-9.]/g, ''))}
              />
              <span className='text-muted-foreground pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-sm'>×</span>
            </div>
            <Button disabled={!validMultiplier(globalX)} title={MULTIPLIER_ERROR} onClick={() => setConfirmAll(true)}>
              Apply to all
            </Button>
          </div>
        </Card>
      )}

      <Card className='gap-0 p-4'>
        <DataTable
          columns={columns}
          rows={list.data?.rows}
          rowKey={r => String(r.userId)}
          loading={list.isLoading}
          fetching={list.isFetching}
          error={list.error}
          pagination={list.data?.pagination}
          onPageChange={p => set({ page: p })}
          onLimitChange={limit => set({ limit })}
          search={String(state.search ?? '')}
          onSearchChange={search => set({ search })}
          searchPlaceholder='Search username'
          emptyMessage='No players match.'
          toolbar={
            <div className='flex flex-wrap items-center gap-3'>
              <Select value={String(state.channel || 'direct')} onValueChange={v => set({ channel: String(v), page: 1 })}>
                <SelectTrigger className='w-40' aria-label='Players'>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {CHANNELS.map(c => (
                    <SelectItem key={c.value} value={c.value}>
                      {c.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <label className='flex items-center gap-2 text-sm'>
                <Switch checked={state.lockedOnly === 'true'} onCheckedChange={v => set({ lockedOnly: v ? 'true' : '', page: 1 })} />
                Locked only
              </label>
            </div>
          }
        />
      </Card>

      <FormDialog
        open={confirmAll}
        onOpenChange={setConfirmAll}
        trigger={null}
        title={`Set the multiplier to ${globalX}× for everyone?`}
        description='The default and every unlocked player on the site change. Locked players keep theirs.'
        submitLabel='Apply to all'
        onSubmit={() => updateAll.mutateAsync()}
      >
        <p className='text-muted-foreground text-sm'>Targets become approved deposits × {globalX || '—'}.</p>
      </FormDialog>

      {editing && (
        <SetMultiplierDialog
          userId={String(editing.userId)}
          name={editing.username}
          current={editing.multiplier}
          trigger={null}
          open
          onOpenChange={o => !o && setEditing(null)}
        />
      )}
    </div>
  )
}

export default WagerAdmin
