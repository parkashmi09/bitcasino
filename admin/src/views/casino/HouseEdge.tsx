'use client'

import { useState } from 'react'

import { PencilIcon } from 'lucide-react'

import Can from '@/components/shared/Can'
import ConfirmDialog from '@/components/shared/ConfirmDialog'
import DataTable, { type Column } from '@/components/shared/DataTable'
import FormDialog from '@/components/shared/FormDialog'
import { SelectField, TextAreaField, TextField } from '@/components/shared/FormField'
import PageHeader from '@/components/shared/PageHeader'
import StatCard from '@/components/shared/StatCard'
import StatusBadge from '@/components/shared/StatusBadge'
import { Button } from '@/components/ui/button'
import { useApi, useApiMutation, useListState, usePagedApi } from '@/hooks/use-api'
import { api } from '@/lib/api/client'

/** The in-house games' per-player win counters (`admin/casino/house`): reads `reports:read`, writes `config:write`. */
const BASE = 'admin/casino/house'

type HouseRow = { id: number; userId: string | null; name: string | null; max: string; current: string }
type Clock = { hour: number; iso: string; serverHour: number; serverOffsetMinutes: number }

const invalidate = [['paged', BASE], ['api', `${BASE}/ticker`]]
const counter = (v: string) => /^\d+$/.test(v.trim()) && Number(v) <= 10_000

const EditCounters = ({ row }: { row: HouseRow }) => {
  const [max, setMax] = useState(String(parseInt(row.max, 10) || 0))
  const [current, setCurrent] = useState(String(parseInt(row.current, 10) || 0))

  const save = useApiMutation({
    fn: () => api.post(BASE, { userId: Number(row.userId), max: Number(max), current: Number(current) }),
    invalidate,
    success: 'Counters saved'
  })

  return (
    <FormDialog
      trigger={
        <Button size='sm' variant='ghost'>
          <PencilIcon /> Edit
        </Button>
      }
      title={`House counters — ${row.name ?? `#${row.userId}`}`}
      description='The player may win while current is below max.'
      validate={() => ({ max: counter(max) ? '' : 'A whole number, 0 to 10000', current: counter(current) ? '' : 'A whole number, 0 to 10000' })}
      onSubmit={() => save.mutateAsync()}
    >
      <TextField id='house-max' name='max' label='Max' inputMode='numeric' value={max} onChange={e => setMax(e.target.value)} required />
      <TextField id='house-current' name='current' label='Current' inputMode='numeric' value={current} onChange={e => setCurrent(e.target.value)} required />
    </FormDialog>
  )
}

/** Reset (max 50, current 0) or "win" (max 0 — nobody may win) for everyone or for named players. */
const BulkSet = () => {
  const [preset, setPreset] = useState('reset')
  const [scope, setScope] = useState('selected')
  const [ids, setIds] = useState('')
  const userIds = ids.split(/[\s,]+/).filter(Boolean).map(Number)

  const run = useApiMutation({
    fn: () => api.post<{ affected: number }>(`${BASE}/bulk`, { preset, scope, ...(scope === 'selected' ? { userIds } : {}) }),
    invalidate,
    success: r => `${r.affected} players updated`
  })

  return (
    <FormDialog
      trigger={<Button variant='outline'>Bulk set</Button>}
      title='Bulk set house counters'
      description='"All players" rewrites every player on the site.'
      submitLabel='Apply'
      destructive={scope === 'all'}
      validate={() =>
        scope === 'selected' && (!userIds.length || userIds.length > 1000 || userIds.some(n => !Number.isInteger(n) || n <= 0)) ? { userIds: 'Enter 1 to 1000 player ids, comma or space separated' } : null
      }
      onSubmit={() => run.mutateAsync()}
    >
      <SelectField
        id='house-preset'
        label='Preset'
        value={preset}
        onChange={setPreset}
        options={[
          { value: 'reset', label: 'Reset (max 50, current 0)' },
          { value: 'win', label: 'Win (max 0, current 0)' }
        ]}
      />
      <SelectField
        id='house-scope'
        label='Players'
        value={scope}
        onChange={setScope}
        options={[
          { value: 'selected', label: 'Named players' },
          { value: 'all', label: 'All players' }
        ]}
      />
      {scope === 'selected' && <TextAreaField id='house-ids' name='userIds' label='Player ids' value={ids} onChange={e => setIds(e.target.value)} placeholder='101, 102, 103' />}
    </FormDialog>
  )
}

const TickerSwitch = ({ running }: { running: boolean }) => {
  const toggle = useApiMutation({
    fn: () => api.post(`${BASE}/ticker`, { running: !running }),
    invalidate,
    success: running ? 'Ticker stopped' : 'Ticker started'
  })

  return (
    <ConfirmDialog
      trigger={<Button variant={running ? 'destructive' : 'default'}>{running ? 'Stop ticker' : 'Start ticker'}</Button>}
      title={running ? 'Stop the house ticker?' : 'Start the house ticker?'}
      description='The ticker moves every player’s counters once a minute.'
      onConfirm={() => toggle.mutateAsync()}
    />
  )
}

const HouseEdge = () => {
  const { state, set } = useListState()
  const list = usePagedApi<HouseRow>(BASE, { limit: state.limit, page: state.page })
  const ticker = useApi<{ running: boolean }>(`${BASE}/ticker`)
  const clock = useApi<Clock>(`${BASE}/clock`)

  const columns: Column<HouseRow>[] = [
    {
      key: 'player',
      header: 'Player',
      cell: r => (
        <div>
          <div>{r.name ?? '—'}</div>
          <div className='text-muted-foreground font-mono text-xs'>#{r.userId ?? '—'}</div>
        </div>
      )
    },
    { key: 'max', header: 'Max', align: 'right', cell: r => parseInt(r.max, 10) },
    { key: 'current', header: 'Current', align: 'right', cell: r => parseInt(r.current, 10) },
    { key: 'can', header: 'May win', cell: r => <StatusBadge value={Number(r.current) < Number(r.max)} /> },
    { key: 'edit', header: '', align: 'right', cell: r => (r.userId ? <Can permission='config:write'><EditCounters row={r} /></Can> : null) }
  ]

  return (
    <div className='grid gap-4'>
      <PageHeader
        title='House edge'
        description='Per-player counters for the in-house games: a player may win while current is below max. The ticker walks them once a minute.'
        actions={
          <Can permission='config:write'>
            <div className='flex gap-2'>
              <BulkSet />
              {ticker.data && <TickerSwitch running={ticker.data.running} />}
            </div>
          </Can>
        }
      />
      <div className='grid grid-cols-2 gap-4 lg:grid-cols-4'>
        <StatCard label='Ticker' value={ticker.data ? (ticker.data.running ? 'Running' : 'Stopped') : '—'} loading={ticker.isLoading} />
        <StatCard label='Server time (UTC)' value={clock.data ? new Date(clock.data.iso).toISOString().slice(11, 16) : '—'} loading={clock.isLoading} hint={clock.data ? `Server hour ${clock.data.serverHour}, offset ${clock.data.serverOffsetMinutes} min` : undefined} />
      </div>
      <DataTable
        columns={columns}
        rows={list.data?.rows}
        rowKey={r => r.id}
        loading={list.isLoading}
        fetching={list.isFetching}
        error={list.error}
        pagination={list.data?.pagination}
        onPageChange={page => set({ page })}
        onLimitChange={limit => set({ limit })}
        emptyMessage='No house counters yet.'
      />
    </div>
  )
}

export default HouseEdge
