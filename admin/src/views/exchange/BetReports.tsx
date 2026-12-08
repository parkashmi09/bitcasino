'use client'

import { useState } from 'react'

import { useQuery } from '@tanstack/react-query'

import DataTable, { type Column } from '@/components/shared/DataTable'
import DateTime from '@/components/shared/DateTime'
import Money from '@/components/shared/Money'
import PageHeader from '@/components/shared/PageHeader'
import StatusBadge from '@/components/shared/StatusBadge'
import TabbedPage from '@/components/shared/TabbedPage'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { DateRangePicker } from '@/components/ui/date-picker'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useApi } from '@/hooks/use-api'
import { api } from '@/lib/api/client'

/** Sports bet-admin reports (`admin/sports/bet-admin/*`, `sports:read`, scoped to the caller's staff tree). */
const BASE = 'admin/sports/bet-admin'

const GAME_TYPES = [
  { value: 'MO', label: 'Match odds' },
  { value: 'BM', label: 'Bookmaker' },
  { value: 'FAN', label: 'Fancy' }
]

const ALL = '__all__'
const gameTypeLabel = (v: string | null) => GAME_TYPES.find(g => g.value === v)?.label ?? v ?? '—'

/** A picked 'yyyy-MM-dd' end date covers that whole day (the route compares `created_at <= to`). */
const range = (from: string, to: string) => ({ from: from || undefined, to: to ? `${to}T23:59:59.999Z` : undefined })

type TickerBet = {
  id: string | number
  userId: string | number
  username: string | null
  matchId: string
  matchTitle: string | null
  gameType: string | null
  selection: string | null
  side: string | null
  odds: string
  stake: string
  liability: string
  status: string
  resultStatus: string | null
  ipAddress: string | null
  createdAt: string
}

type UserTotal = { userId: string | number; username: string | null; bets: number; staked: string; liability: string }
type GameRow = { gameType: string; matchId: string; matchTitle: string | null; bets: number; staked: string; won: number; lost: number }

const userCell = (r: { username: string | null; userId: string | number }) => (
  <div>
    <div>{r.username ?? '—'}</div>
    <div className='text-muted-foreground font-mono text-xs'>#{r.userId}</div>
  </div>
)

const matchCell = (r: { matchTitle: string | null; matchId: string }) => (
  <div>
    <div>{r.matchTitle ?? '—'}</div>
    <div className='text-muted-foreground font-mono text-xs'>{r.matchId}</div>
  </div>
)

const tickerColumns: Column<TickerBet>[] = [
  { key: 'at', header: 'Placed', cell: r => <DateTime value={r.createdAt} /> },
  { key: 'user', header: 'Player', cell: userCell },
  { key: 'match', header: 'Match', cell: matchCell },
  { key: 'market', header: 'Market', cell: r => <Badge variant='outline'>{gameTypeLabel(r.gameType)}</Badge> },
  { key: 'selection', header: 'Selection', cell: r => `${r.selection ?? '—'} · ${r.side ?? ''}` },
  { key: 'odds', header: 'Odds', align: 'right', cell: r => r.odds },
  { key: 'stake', header: 'Stake', align: 'right', cell: r => <Money value={r.stake} /> },
  { key: 'liability', header: 'Liability', align: 'right', cell: r => <Money value={r.liability} /> },
  { key: 'status', header: 'Status', cell: r => <StatusBadge value={r.resultStatus ?? r.status} /> },
  { key: 'ip', header: 'IP', cell: r => <span className='font-mono text-xs'>{r.ipAddress ?? '—'}</span> }
]

/** Latest bets, newest first; refreshes every 10 s. */
const Ticker = () => {
  const [limit, setLimit] = useState('50')
  const list = useApi<TickerBet[]>(`${BASE}/bets/ticker`, { limit }, { refetchInterval: 10_000 })

  return (
    <DataTable
      columns={tickerColumns}
      rows={list.data}
      rowKey={r => String(r.id)}
      loading={list.isLoading}
      fetching={list.isFetching}
      error={list.error}
      dense
      emptyMessage='No sports bets yet.'
      toolbar={
        <Select value={limit} onValueChange={v => v && setLimit(v)}>
          <SelectTrigger className='w-36'>
            <SelectValue>{(v: string) => `Last ${v} bets`}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            {['50', '100', '200'].map(v => (
              <SelectItem key={v} value={v}>
                Last {v} bets
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      }
    />
  )
}

const userColumns: Column<UserTotal>[] = [
  { key: 'user', header: 'Player', cell: userCell },
  { key: 'bets', header: 'Bets', align: 'right', cell: r => r.bets },
  { key: 'staked', header: 'Staked', align: 'right', cell: r => <Money value={r.staked} /> },
  { key: 'liability', header: 'Liability', align: 'right', cell: r => <Money value={r.liability} /> }
]

// shortcut: one page of the 200 biggest stakers (the route sends no total); add offset paging if trees grow past that.
const ByUser = () => {
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const list = useApi<UserTotal[]>(`${BASE}/bets/by-user`, { limit: 200, ...range(from, to) })

  return (
    <DataTable
      columns={userColumns}
      rows={list.data}
      rowKey={r => String(r.userId)}
      loading={list.isLoading}
      fetching={list.isFetching}
      error={list.error}
      dense
      emptyMessage='No bets in this period.'
      toolbar={<DateRangePicker aria-label='Date range' from={from} to={to} onChange={r => { setFrom(r.from); setTo(r.to) }} />}
    />
  )
}

const gameColumns: Column<GameRow>[] = [
  { key: 'match', header: 'Match', cell: matchCell },
  { key: 'market', header: 'Market', cell: r => <Badge variant='outline'>{gameTypeLabel(r.gameType)}</Badge> },
  { key: 'bets', header: 'Bets', align: 'right', cell: r => r.bets },
  { key: 'staked', header: 'Staked', align: 'right', cell: r => <Money value={r.staked} /> },
  { key: 'won', header: 'Won', align: 'right', cell: r => r.won },
  { key: 'lost', header: 'Lost', align: 'right', cell: r => r.lost }
]

/** Per match and market: bets, stake, won/lost — optionally for one player (the route is a POST). */
const GameReport = () => {
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [gameType, setGameType] = useState(ALL)
  const [draft, setDraft] = useState('')
  const [username, setUsername] = useState('')

  const body = { limit: 500, ...range(from, to), gameType: gameType === ALL ? undefined : gameType, username: username || undefined }

  const report = useQuery({
    queryKey: ['api', `${BASE}/reports/game`, body],
    queryFn: () => api.post<GameRow[]>(`${BASE}/reports/game`, body)
  })

  return (
    <DataTable
      columns={gameColumns}
      rows={report.data}
      rowKey={r => `${r.gameType}-${r.matchId}`}
      loading={report.isLoading}
      fetching={report.isFetching}
      error={report.error}
      dense
      emptyMessage='No bets match these filters.'
      toolbar={
        <>
          <form
            className='flex gap-2'
            onSubmit={e => {
              e.preventDefault()
              setUsername(draft.trim())
            }}
          >
            <Input placeholder='Username (optional)' className='w-44' value={draft} onChange={e => setDraft(e.target.value)} />
            <Button type='submit' variant='outline'>
              Apply
            </Button>
          </form>
          <Select value={gameType} onValueChange={v => v && setGameType(v)}>
            <SelectTrigger className='w-40'>
              <SelectValue>{(v: string) => (v === ALL ? 'All markets' : gameTypeLabel(v))}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>All markets</SelectItem>
              {GAME_TYPES.map(g => (
                <SelectItem key={g.value} value={g.value}>
                  {g.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <DateRangePicker aria-label='Date range' from={from} to={to} onChange={r => { setFrom(r.from); setTo(r.to) }} />
        </>
      }
    />
  )
}

const BetReports = () => (
  <div>
    <PageHeader title='Sports bet reports' description='Every sports bet placed by players under your staff tree: the live ticker, totals per player, and a per-match game report.' />
    <TabbedPage
      tabs={[
        { value: 'ticker', label: 'Live ticker', render: () => <Ticker /> },
        { value: 'by-user', label: 'Bets by player', render: () => <ByUser /> },
        { value: 'game', label: 'Game report', render: () => <GameReport /> }
      ]}
    />
  </div>
)

export default BetReports
