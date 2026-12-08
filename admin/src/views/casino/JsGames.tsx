'use client'

import { useCallback, useMemo, useState } from 'react'

import { ImageIcon } from 'lucide-react'

import DateTime from '@/components/shared/DateTime'
import ErrorState from '@/components/shared/ErrorState'
import FormDialog from '@/components/shared/FormDialog'
import { TextField } from '@/components/shared/FormField'
import JsonView from '@/components/shared/JsonView'
import PageHeader from '@/components/shared/PageHeader'
import TabbedPage from '@/components/shared/TabbedPage'
import { Button } from '@/components/ui/button'
import { DateRangePicker } from '@/components/ui/date-picker'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useSession } from '@/contexts/SessionContext'
import { useApi, useApiMutation } from '@/hooks/use-api'
import { api } from '@/lib/api/client'
import { casinoSourceLabel } from '@/lib/casinoSource'
import { formatNumber } from '@/lib/format'
import OrderedList, { type OrderedItem } from './OrderedList'

/** Casino feed 2 (js-games) operator routes, `admin/casino/js-games/*`. */
const BASE = 'admin/casino/js-games'

type JsGame = { id: number; game_uid: string; game_name: string; game_type: string | null; game_icon: string | null; vendor: string | null; is_active: boolean }
type Facet = { name: string; games: number; curated: boolean; prioritized: number; updatedAt: string | null }
type Collection = { key: string; label: string; games: number; curated: boolean; updatedAt: string | null }
type Curated = { curated: boolean; updatedAt: string | null; games: JsGame[] }

const jsItem = (g: JsGame): OrderedItem => ({ id: g.game_uid, name: g.game_name, vendor: g.vendor, type: g.game_type, image: g.game_icon, inactive: !g.is_active })

const SCOPES = [
  { value: 'collection', label: 'Home collection' },
  { value: 'vendor', label: 'Provider' },
  { value: 'type', label: 'Type' }
] as const

type Scope = (typeof SCOPES)[number]['value']

/** A tile image URL for one game (`PUT v1/catalogue/:gameUid/icon`). */
const EditIcon = ({ game, onSaved }: { game: OrderedItem; onSaved: () => void }) => {
  const [icon, setIcon] = useState(game.image ?? '')

  const save = useApiMutation({
    fn: () => api.put(`${BASE}/v1/catalogue/${encodeURIComponent(game.id)}/icon`, { icon: icon.trim() }),
    invalidate: [['api', `${BASE}/v1/catalogue/search`]],
    success: 'Image updated',
    onSuccess: onSaved
  })

  return (
    <FormDialog
      trigger={
        <Button size='sm' variant='ghost'>
          <ImageIcon /> Image
        </Button>
      }
      title={`Tile image — ${game.name}`}
      validate={() => (/^https?:\/\/\S+$/.test(icon.trim()) ? null : { icon: 'An http(s) image URL' })}
      onSubmit={() => save.mutateAsync()}
    >
      <TextField id='js-icon' name='icon' label='Image URL' value={icon} onChange={e => setIcon(e.target.value)} required />
      {icon && <img src={icon} alt='' className='h-28 w-auto self-start rounded object-cover' />}
    </FormDialog>
  )
}

/** Order the js-games lobby: a home collection, or a provider's / type's pinned games. */
const CurationTab = () => {
  const { can } = useSession()
  const [scope, setScope] = useState<Scope>('collection')
  const [key, setKey] = useState('trending')

  const options = useApi<(Facet | Collection)[]>(`${BASE}/v1/${scope === 'collection' ? 'collections' : scope === 'vendor' ? 'vendors' : 'types'}`)
  const keyOf = (o: Facet | Collection) => ('key' in o ? o.key : o.name)
  const labelOf = (o: Facet | Collection) => ('label' in o ? o.label : o.name)

  const path = key ? `${BASE}/v1/curation/${scope}/${encodeURIComponent(key)}` : null
  const list = useApi<Curated>(path)
  const save = useApiMutation({ fn: (gameUids: string[]) => api.put(path as string, { gameUids }), invalidate: [['api', path], ['api', `${BASE}/v1/${scope}s`]], success: 'Order saved' })
  const items = useMemo(() => list.data?.games.map(jsItem), [list.data])

  const search = useCallback(
    async (q: string) =>
      (await api.get<JsGame[]>(`${BASE}/v1/catalogue/search`, { q, limit: 100, include_inactive: true, ...(scope === 'vendor' ? { vendor: key } : scope === 'type' ? { type: key } : {}) })).map(jsItem),
    [scope, key]
  )

  return (
    <div className='grid gap-4'>
      <div className='flex flex-wrap items-center gap-3'>
        <Select
          value={scope}
          onValueChange={v => {
            if (!v) return
            setScope(v as Scope)
            setKey(v === 'collection' ? 'trending' : '')
          }}
        >
          <SelectTrigger className='w-48'>
            <SelectValue>{(v: string) => SCOPES.find(s => s.value === v)?.label ?? v}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            {SCOPES.map(s => (
              <SelectItem key={s.value} value={s.value}>
                {s.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={key} onValueChange={v => v && setKey(v)}>
          <SelectTrigger className='w-64'>
            <SelectValue placeholder={`Choose a ${scope}…`}>{(v: string) => labelOf(options.data?.find(o => keyOf(o) === v) ?? { name: v, games: 0, curated: false, prioritized: 0, updatedAt: null })}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            {(options.data ?? []).map(o => (
              <SelectItem key={keyOf(o)} value={keyOf(o)}>
                {labelOf(o)} · {formatNumber(o.games)} games
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {list.data && (
          <span className='text-muted-foreground text-sm'>
            {list.data.curated && list.data.updatedAt ? (
              <>
                Saved <DateTime value={list.data.updatedAt} relative />.
              </>
            ) : (
              'Not curated yet.'
            )}
          </span>
        )}
      </div>
      {options.error && <ErrorState error={options.error} />}
      {list.error && <ErrorState error={list.error} />}
      {key ? (
        <OrderedList
          key={`${scope}:${key}`}
          items={items}
          loading={list.isLoading}
          search={search}
          onSave={ids => save.mutateAsync(ids)}
          canWrite={can('casino:manage')}
          max={500}
          rowAction={can('casino:manage') ? g => <EditIcon game={g} onSaved={() => void list.refetch()} /> : undefined}
          header={<span className='font-medium capitalize'>{scope}: {key}</span>}
        />
      ) : (
        <p className='text-muted-foreground text-sm'>Pick a {scope} to see and order its games.</p>
      )}
    </div>
  )
}

/** The provider's own v1 transaction list, for reconciliation. */
const TransactionsTab = () => {
  const today = new Date().toISOString().slice(0, 10)
  const [from, setFrom] = useState(today)
  const [to, setTo] = useState(today)
  const [pageNo, setPageNo] = useState(1)

  const run = useApiMutation({
    fn: (page: number) => api.post(`${BASE}/v1/transactions`, { fromDate: `${from}T00:00:00.000Z`, toDate: `${to || from}T23:59:59.999Z`, pageNo: page, pageSize: 100 })
  })

  // The route sends no total: a short page is the last one.
  const d = run.data as unknown
  const rows = Array.isArray(d) ? d : Array.isArray((d as { data?: unknown })?.data) ? (d as { data: unknown[] }).data : Array.isArray((d as { rows?: unknown })?.rows) ? (d as { rows: unknown[] }).rows : null
  const lastPage = rows !== null && rows.length < 100

  const load = (page: number) => {
    setPageNo(page)
    run.mutate(page)
  }

  return (
    <div className='grid gap-4'>
      <div className='flex flex-wrap items-center gap-2'>
        <DateRangePicker aria-label='Date range' from={from} to={to} onChange={r => { setFrom(r.from); setTo(r.to) }} />
        <Button disabled={!from || run.isPending} onClick={() => load(1)}>
          {run.isPending ? 'Loading…' : 'Fetch'}
        </Button>
        {run.data !== undefined && (
          <>
            <Button variant='outline' disabled={pageNo <= 1 || run.isPending} onClick={() => load(pageNo - 1)}>
              Previous
            </Button>
            <span className='text-muted-foreground text-sm'>Page {pageNo}</span>
            <Button variant='outline' disabled={run.isPending || lastPage} onClick={() => load(pageNo + 1)}>
              Next
            </Button>
          </>
        )}
      </div>
      {run.data !== undefined && <JsonView value={run.data} />}
    </div>
  )
}

/** v2's provider-side history (the provider's own payload). */
const HistoryTab = () => {
  const history = useApi<unknown>(`${BASE}/v2/history`, undefined, { retry: false })

  return history.error ? <ErrorState error={history.error} /> : history.isLoading ? <p className='text-muted-foreground text-sm'>Loading…</p> : <JsonView value={history.data} />
}

// No transfer screen: `v1/transfer` has no staff-tree check (see js-games admin.routes.js).
const JsGames = () => {
  return (
    <div>
      <PageHeader title={casinoSourceLabel('jsgames')} description='This feed’s lobby order and tile images, and the provider’s transaction lists.' />
      <TabbedPage
        tabs={[
          { value: 'curation', label: 'Lobby curation', render: () => <CurationTab /> },
          { value: 'transactions', label: 'Transactions (v1)', render: () => <TransactionsTab /> },
          { value: 'history', label: 'History (v2)', render: () => <HistoryTab /> },
        ]}
      />
    </div>
  )
}

export default JsGames
