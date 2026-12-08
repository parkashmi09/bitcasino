'use client'

import { useState } from 'react'

import { PencilIcon } from 'lucide-react'

import useReportMoney from '@/components/shared/ReportMoney'
import Can from '@/components/shared/Can'
import ErrorState from '@/components/shared/ErrorState'
import FormDialog from '@/components/shared/FormDialog'
import { TextField } from '@/components/shared/FormField'
import StatCard from '@/components/shared/StatCard'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { useApi, useApiMutation } from '@/hooks/use-api'
import { api } from '@/lib/api/client'

/** `GET admin/user/wager/:userId` — the rollover requirement: approved deposits (USD) × multiplier. */
type Progress = {
  userId: number | string
  multiplier: string
  locked: boolean
  totalDeposited: string
  target: string
  wagered: string
  remaining: string
  met: boolean
}

export const WAGER_API = 'admin/user/wager'

/** The backend's rule (wager.validators.js): a decimal with up to 4 places, above 0 and at most 100. */
export const validMultiplier = (v: string) => /^\d+(\.\d{1,4})?$/.test(v.trim()) && Number(v) > 0 && Number(v) <= 100

export const MULTIPLIER_ERROR = 'Above 0 and at most 100, up to 4 decimals'

/** Set one player's multiplier (`POST admin/user/wager/:userId`, users:write). */
export const SetMultiplierDialog = ({ userId, name, current, trigger, open, onOpenChange }: { userId: string; name?: string | null; current: string; trigger: React.ReactNode; open?: boolean; onOpenChange?: (o: boolean) => void }) => {
  const [value, setValue] = useState(current)

  const save = useApiMutation({
    fn: () => api.post(`${WAGER_API}/${userId}`, { multiplier: value.trim() }),
    invalidate: [['api', `${WAGER_API}/${userId}`], ['paged', WAGER_API]],
    success: `Wager multiplier set to ${value.trim()}×`
  })

  return (
    <FormDialog
      trigger={trigger}
      open={open}
      onOpenChange={o => {
        if (o) setValue(current)
        onOpenChange?.(o)
      }}
      title={`Wager multiplier for ${name ?? `#${userId}`}`}
      description='Rollover target = approved deposits × this multiplier. The player cannot withdraw until the wager reaches it.'
      validate={() => (validMultiplier(value) ? null : MULTIPLIER_ERROR)}
      onSubmit={() => save.mutateAsync()}
    >
      <TextField id='wager-x' label='Multiplier (× deposits)' inputMode='decimal' value={value} onChange={e => setValue(e.target.value.replace(/[^0-9.]/g, ''))} hint={MULTIPLIER_ERROR} />
    </FormDialog>
  )
}

/** Lock: the site-wide "apply to all" leaves this player's multiplier alone (`POST admin/user/wager/:userId/lock`). */
export const WagerLockSwitch = ({ userId, locked, label }: { userId: string; locked: boolean; label?: string }) => {
  const toggle = useApiMutation({
    fn: () => api.post(`${WAGER_API}/${userId}/lock`, { locked: !locked }),
    invalidate: [['api', `${WAGER_API}/${userId}`], ['paged', WAGER_API]],
    success: locked ? 'Unlocked: "Apply to all" changes this player again' : 'Locked: "Apply to all" leaves this player alone'
  })

  return <Switch checked={locked} disabled={toggle.isPending} aria-label={label ?? 'Lock multiplier'} onCheckedChange={() => toggle.mutate(undefined)} />
}

/** Player detail → Wager tab. */
const WagerTab = ({ userId, name }: { userId: string; name?: string | null }) => {
  const money = useReportMoney()
  const q = useApi<Progress>(`${WAGER_API}/${userId}`)
  const p = q.data

  if (q.error) return <ErrorState error={q.error} />

  return (
    <div className='flex flex-col gap-4'>
      <div className='grid grid-cols-2 gap-4 lg:grid-cols-4'>
        <StatCard label='Deposited' value={money.format(p?.totalDeposited, 'USD')} loading={q.isLoading} hint='Approved deposits, every rail, in USD' />
        <StatCard label='Target' value={money.format(p?.target, 'USD')} loading={q.isLoading} hint={p ? `deposits × ${Number(p.multiplier)}` : undefined} />
        <StatCard label='Wagered' value={money.format(p?.wagered, 'USD')} loading={q.isLoading} />
        <StatCard label='Remaining' value={money.format(p?.remaining, 'USD')} loading={q.isLoading} hint={p ? (p.met ? 'Target met' : 'Target not met yet') : undefined} />
      </div>

      {p && (
        <div className='flex flex-wrap items-center gap-4 rounded-md border p-4'>
          <p className='font-semibold'>Multiplier: {Number(p.multiplier)}×</p>
          <Can permission='users:write'>
            <SetMultiplierDialog
              userId={userId}
              name={name}
              current={p.multiplier}
              trigger={
                <Button variant='outline' size='sm'>
                  <PencilIcon /> Change
                </Button>
              }
            />
            <label className='flex items-center gap-2 text-sm'>
              <WagerLockSwitch userId={userId} locked={p.locked} />
              Locked — site-wide changes skip this player
            </label>
          </Can>
        </div>
      )}
    </div>
  )
}

export default WagerTab
