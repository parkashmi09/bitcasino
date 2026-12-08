'use client'

import { useState } from 'react'

import { PlusIcon } from 'lucide-react'

import Can from '@/components/shared/Can'
import ConfirmDialog from '@/components/shared/ConfirmDialog'
import ErrorState from '@/components/shared/ErrorState'
import FormDialog from '@/components/shared/FormDialog'
import { SelectField, TextAreaField, TextField } from '@/components/shared/FormField'
import JsonView from '@/components/shared/JsonView'
import PageHeader from '@/components/shared/PageHeader'
import TabbedPage from '@/components/shared/TabbedPage'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { useApi, useApiMutation } from '@/hooks/use-api'
import { api } from '@/lib/api/client'
import { casinoSourceLabel } from '@/lib/casinoSource'

/**
 * Casino feed 1 (GIS) free-spin campaigns and free vouchers (`admin/casino/gis/*`).
 * Reads `casino:read`, writes `casino:manage`; the backend refuses all of it to agent-tree logins.
 * There is no list route: a campaign or voucher is looked up by its id.
 */
const BASE = 'admin/casino/gis'

const CURRENCIES = [
  { value: 'INR', label: 'INR' },
  { value: 'USDT', label: 'USDT' }
]

/** A `datetime-local` value as the provider's epoch seconds. */
const epoch = (v: string) => Math.floor(new Date(v).getTime() / 1000)
const posInt = (v: string) => /^\d+$/.test(v.trim()) && Number(v) > 0
const posNum = (v: string) => Number.isFinite(Number(v)) && Number(v) > 0

/** Look up one record by id and offer its cancel action. */
const Lookup = ({ kind }: { kind: 'freespins' | 'vouchers' }) => {
  const idKey = kind === 'freespins' ? 'freespinId' : 'voucherId'
  const [draft, setDraft] = useState('')
  const [id, setId] = useState('')
  const [reason, setReason] = useState('Canceled')
  const record = useApi<Record<string, unknown>>(id ? `${BASE}/${kind}` : null, { [idKey]: id }, { retry: false })

  const cancel = useApiMutation({
    fn: () => api.post(`${BASE}/${kind}/cancel`, kind === 'freespins' ? { freespinId: id } : { voucherId: id, reason }),
    invalidate: [['api', `${BASE}/${kind}`]],
    success: kind === 'freespins' ? 'Campaign cancelled' : 'Voucher cancelled'
  })

  return (
    <div className='grid gap-4'>
      <div className='flex flex-wrap gap-2'>
        <form
          className='flex gap-2'
          onSubmit={e => {
            e.preventDefault()
            setId(draft.trim())
          }}
        >
          <Input className='w-72' placeholder={kind === 'freespins' ? 'Freespin campaign id' : 'Voucher id'} value={draft} onChange={e => setDraft(e.target.value)} />
          <Button type='submit' variant='outline' disabled={!draft.trim()}>
            Look up
          </Button>
        </form>
        {/* Outside the lookup form: a dialog's submit bubbles through the portal to its React parent. */}
        {kind === 'freespins' ? <NewFreespin /> : <NewVoucher />}
      </div>
      {record.error && <ErrorState error={record.error} />}
      {record.data && (
        <Card>
          <CardContent className='grid gap-4'>
            <JsonView value={record.data} />
            <Can permission='casino:manage'>
              <div className='flex justify-end'>
                <ConfirmDialog
                  trigger={<Button variant='destructive'>Cancel {kind === 'freespins' ? 'campaign' : 'voucher'}</Button>}
                  title={`Cancel ${id}?`}
                  description='The provider is told too; the player loses what is left of it.'
                  confirmLabel='Cancel it'
                  destructive
                  onConfirm={() => cancel.mutateAsync()}
                >
                  {kind === 'vouchers' && (
                    <SelectField
                      id='gis-cancel-reason'
                      label='Reason'
                      value={reason}
                      onChange={setReason}
                      options={[
                        { value: 'Canceled', label: 'Cancelled by us' },
                        { value: 'Forfeited', label: 'Forfeited by the player' }
                      ]}
                    />
                  )}
                </ConfirmDialog>
              </div>
            </Can>
          </CardContent>
        </Card>
      )}
    </div>
  )
}

const NewFreespin = () => {
  const [f, setF] = useState({ playerId: '', playerName: '', currency: 'INR', quantity: '10', validFrom: '', validUntil: '', freespinId: '', gameUuid: '', betId: '', denomination: '', totalBetId: '' })
  const on = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value })

  const create = useApiMutation({
    fn: () =>
      api.post(`${BASE}/freespins`, {
        playerId: Number(f.playerId),
        playerName: f.playerName.trim(),
        currency: f.currency,
        quantity: Number(f.quantity),
        validFrom: epoch(f.validFrom),
        validUntil: epoch(f.validUntil),
        freespinId: f.freespinId.trim(),
        gameUuid: f.gameUuid.trim(),
        ...(f.totalBetId.trim() ? { totalBetId: f.totalBetId.trim() } : { betId: f.betId.trim(), denomination: Number(f.denomination) })
      }),
    success: 'Free spins granted'
  })

  return (
    <Can permission='casino:manage'>
      <FormDialog
        trigger={
          <Button type='button'>
            <PlusIcon /> New campaign
          </Button>
        }
        title='Grant free spins'
        description='Give one player a number of free spins on one game. Either a bet id and denomination, or a total bet id.'
        submitLabel='Grant'
        wide
        validate={() => ({
          playerId: posInt(f.playerId) ? '' : 'Player id',
          playerName: f.playerName.trim() ? '' : 'Required',
          quantity: posInt(f.quantity) && Number(f.quantity) <= 10_000 ? '' : '1 to 10000',
          validFrom: f.validFrom ? '' : 'Required',
          validUntil: f.validUntil && f.validFrom && epoch(f.validUntil) > epoch(f.validFrom) ? '' : 'After valid from',
          freespinId: f.freespinId.trim() ? '' : 'Required',
          gameUuid: f.gameUuid.trim() ? '' : 'Required',
          betId: f.totalBetId.trim() || (f.betId.trim() && posNum(f.denomination)) ? '' : 'Bet id + denomination, or a total bet id'
        })}
        onSubmit={() => create.mutateAsync()}
      >
        <div className='grid gap-4 sm:grid-cols-2'>
          <TextField id='fs-player' name='playerId' label='Player id' inputMode='numeric' value={f.playerId} onChange={on('playerId')} required />
          <TextField id='fs-name' name='playerName' label='Player name' value={f.playerName} onChange={on('playerName')} required />
          <TextField id='fs-id' name='freespinId' label='Campaign id' hint='Your own unique id' value={f.freespinId} onChange={on('freespinId')} required />
          <TextField id='fs-game' name='gameUuid' label='Game uuid' value={f.gameUuid} onChange={on('gameUuid')} required />
          <SelectField id='fs-currency' label='Currency' value={f.currency} onChange={v => setF({ ...f, currency: v })} options={CURRENCIES} />
          <TextField id='fs-qty' name='quantity' label='Spins' inputMode='numeric' value={f.quantity} onChange={on('quantity')} required />
          <TextField id='fs-from' name='validFrom' label='Valid from' type='datetime-local' value={f.validFrom} onChange={on('validFrom')} required />
          <TextField id='fs-until' name='validUntil' label='Valid until' type='datetime-local' value={f.validUntil} onChange={on('validUntil')} required />
          <TextField id='fs-bet' name='betId' label='Bet id' value={f.betId} onChange={on('betId')} />
          <TextField id='fs-denom' name='denomination' label='Denomination' inputMode='decimal' value={f.denomination} onChange={on('denomination')} />
          <TextField id='fs-total' name='totalBetId' label='Total bet id' hint='Instead of bet id + denomination' value={f.totalBetId} onChange={on('totalBetId')} />
        </div>
      </FormDialog>
    </Can>
  )
}

const NewVoucher = () => {
  const [f, setF] = useState({ playerId: '', voucherId: '', title: '', currency: 'INR', initialBalance: '', maxWinnings: '', validUntil: '', tableIds: '', shortTerms: '', termsAndConds: '' })
  const on = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value })
  const tableIds = f.tableIds.split(/[\s,]+/).filter(Boolean)

  const create = useApiMutation({
    fn: () =>
      api.post(`${BASE}/vouchers`, {
        playerId: Number(f.playerId),
        voucherId: f.voucherId.trim(),
        title: f.title.trim(),
        currency: f.currency,
        initialBalance: Number(f.initialBalance),
        maxWinnings: Number(f.maxWinnings),
        validUntil: epoch(f.validUntil),
        tableIds,
        ...(f.shortTerms.trim() ? { shortTerms: f.shortTerms.trim() } : {}),
        ...(f.termsAndConds.trim() ? { termsAndConds: f.termsAndConds.trim() } : {})
      }),
    success: 'Voucher issued'
  })

  return (
    <Can permission='casino:manage'>
      <FormDialog
        trigger={
          <Button type='button'>
            <PlusIcon /> New voucher
          </Button>
        }
        title='Issue a free voucher'
        description='Table credit for one player on the listed live tables, with a winnings cap.'
        submitLabel='Issue'
        wide
        validate={() => ({
          playerId: posInt(f.playerId) ? '' : 'Player id',
          voucherId: f.voucherId.trim() ? '' : 'Required',
          title: f.title.trim() ? '' : 'Required',
          initialBalance: posNum(f.initialBalance) ? '' : 'Above 0',
          maxWinnings: posNum(f.maxWinnings) ? '' : 'Above 0',
          validUntil: f.validUntil ? '' : 'Required',
          tableIds: tableIds.length ? '' : 'At least one table id'
        })}
        onSubmit={() => create.mutateAsync()}
      >
        <div className='grid gap-4 sm:grid-cols-2'>
          <TextField id='fv-player' name='playerId' label='Player id' inputMode='numeric' value={f.playerId} onChange={on('playerId')} required />
          <TextField id='fv-id' name='voucherId' label='Voucher id' hint='Your own unique id' value={f.voucherId} onChange={on('voucherId')} required />
          <TextField id='fv-title' name='title' label='Title' value={f.title} onChange={on('title')} required />
          <SelectField id='fv-currency' label='Currency' value={f.currency} onChange={v => setF({ ...f, currency: v })} options={CURRENCIES} />
          <TextField id='fv-balance' name='initialBalance' label='Initial balance' inputMode='decimal' value={f.initialBalance} onChange={on('initialBalance')} required />
          <TextField id='fv-max' name='maxWinnings' label='Max winnings' inputMode='decimal' value={f.maxWinnings} onChange={on('maxWinnings')} required />
          <TextField id='fv-until' name='validUntil' label='Valid until' type='datetime-local' value={f.validUntil} onChange={on('validUntil')} required />
          <TextField id='fv-tables' name='tableIds' label='Table ids' hint='Comma or space separated' value={f.tableIds} onChange={on('tableIds')} required />
        </div>
        <TextAreaField id='fv-short' name='shortTerms' label='Short terms' value={f.shortTerms} onChange={on('shortTerms')} />
        <TextAreaField id='fv-terms' name='termsAndConds' label='Terms and conditions' value={f.termsAndConds} onChange={on('termsAndConds')} />
      </FormDialog>
    </Can>
  )
}

/** Provider sync and the merchant-key check: casino:manage. */
const Integration = () => {
  const [check, setCheck] = useState<unknown>(null)

  const sync = useApiMutation({
    fn: () => api.post<{ providers: number }>(`${BASE}/sync/providers`),
    invalidate: [['api', 'admin/casino/games/providers']],
    success: r => `${r.providers} providers synced`
  })

  const validate = useApiMutation({ fn: () => api.get(`${BASE}/self-validate`), success: 'Provider answered', onSuccess: setCheck })

  return (
    <Can permission='casino:manage'>
      <div className='flex gap-2'>
        <Button variant='outline' disabled={sync.isPending} onClick={() => sync.mutate()}>
          {sync.isPending ? 'Syncing…' : 'Sync providers'}
        </Button>
        <Button variant='outline' disabled={validate.isPending} onClick={() => validate.mutate()}>
          {validate.isPending ? 'Checking…' : 'Self-validate'}
        </Button>
      </div>
      {check !== null && <JsonView value={check} className='mt-2' />}
    </Can>
  )
}

const GisPromos = () => (
  <div>
    <PageHeader title='Free spins & vouchers' description={`${casinoSourceLabel('gis')}: grant free-spin campaigns and table vouchers to a player, look one up by id, or cancel it.`} actions={<Integration />} />
    <TabbedPage
      tabs={[
        { value: 'freespins', label: 'Free spins', render: () => <Lookup kind='freespins' /> },
        { value: 'vouchers', label: 'Vouchers', render: () => <Lookup kind='vouchers' /> }
      ]}
    />
  </div>
)

export default GisPromos
