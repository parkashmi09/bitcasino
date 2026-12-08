import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { Icon } from '@/components/ui/Icon';
import { Skeleton } from '@/components/ui/Skeleton';
import { DepositDialog } from '@/components/layout/DepositDialog';
import { ClaimRewardDialog } from '@/components/rewards/ClaimRewardDialog';
import { WagerContribution } from '@/components/rewards/WagerContribution';
import { useRewards } from '@/hooks/useRewards';
import { useGates } from '@/hooks/useGates';
import {
  useBonusBalance,
  useClaimLossBonus,
  useClaimReload,
  useClaimUnlocked,
  useFirstDepositOffer,
  useGiftCardAction,
  useGiftCards,
  useGiftCardsClaimed,
  useLossBonus,
  useMyFreespins,
  useReloadCalendar,
  useReloadRewards,
  useReloadSummary,
  useWagerProgress,
  useWagerTasks,
} from '@/queries/rewards';
import { compareDecimal, formatBalance } from '@/lib/format';
import { cn } from '@/lib/cn';

/**
 * `/profile/rewards`.
 *
 * The account area's bonus list, reached from three places on the reference
 * and now on all three here: the `Rewards` row of the account menu, the
 * `Rewards` tab of the bar `ProfileLayout` draws over every account page —
 * the same bar the notifications page sits under — and the URL directly.
 *
 * Measured off the reference at a 1536px viewport, signed in:
 *
 *   claim row    right-aligned above the heading: a 16px `Claim reward`
 *                label beside a 40px `piccolo` square holding a plus
 *   heading      24px/32, weight 400, `bulma` — DM Sans, NOT the display face
 *                the rest of the site's headings use, same as Notifications
 *   grid         the reward cards, ~380px each across the full content width;
 *                three of them fit at 1536
 *   card         `gohan`, 8px radius, 16px pad, 16px between its blocks
 *   title        24px/32 bold
 *   body         16px/24 `bulma`
 *   callout      `goku` cut out of the card, 8px radius, 12px pad, a 24px
 *                `krillin` alert mark 12px from the text
 *   facts        label left, value right in bold — 16px, 8px apart
 *   reward       14px `trunks` caption over the granted offer in 20px bold
 *   terms        centred, 16px medium, underlined
 *   actions      two equal buttons, 44px tall, 16px apart
 *
 * ## The page is NOT the 750px reading column
 *
 * Notifications is a single list and the reference gives it 750px. This page
 * is a grid of cards and the reference runs it to the full width of `main` —
 * which is why `ProfileLayout` no longer caps its outlet and `Notifications`
 * carries its own `max-w` instead. Capping here would have squeezed three
 * cards' worth of grid into a 750px strip and left the claim control floating
 * in the middle of the page rather than at its end.
 *
 * ## Responsiveness
 *
 * The grid fits itself to the CONTAINER — `auto-fill` over a 320px minimum —
 * rather than counting columns off `sm:`/`xl:`. That is not a stylistic
 * preference here: the sidebar is 240px wide and stays mounted from `md` up,
 * so the content column is nowhere near the viewport width, and a `sm:`
 * (640px) rule for two columns puts two 224px cards side by side at a 768px
 * viewport — narrow enough to break the card's own title across five lines.
 * Measured against the container instead, the same page is one column until
 * the column really can hold two, two through the tablet range, and three at
 * 1536 where each card lands at ~400px — the reference's ~380px.
 *
 * `min(320px,100%)` rather than a bare `320px` is what keeps the track from
 * overflowing a container narrower than one card, which is the 320px-wide
 * phone the app still has to render on.
 *
 * ## What is real
 *
 * Three platform reads, no fixture:
 *
 *   offer      `GET /user/bonus/first-deposit` — shown only while THIS player
 *              is `eligible`. There is no opt-in on the platform (the bonus is
 *              applied by the deposit itself), so the card has no `Enable`.
 *   active     `GET /user/bonus-balance` — each locked bonus, its wagering
 *              progress, and for a gradual one the part unlocked so far, which
 *              `Claim` pays out (`POST /user/bonus-balance/claim`).
 *   history    the same read's ended bonuses.
 *
 * `Claim reward` redeems a code (`POST /user/bonus/redeem`) and is hidden when
 * the `bonus` gate is off. `Deposit` opens the header's drawer, mounted here
 * rather than threaded down through the layout.
 */

/** `player_bonuses.source` → name; the backend's own `LABEL` map. */
const SOURCE_LABEL = {
  first_deposit: 'First deposit bonus',
  spin_wheel: 'Spin wheel bonus',
  monthly_deposit: 'Deposit bonus',
};

export function Rewards() {
  const gates = useGates();
  const { claim } = useRewards();
  const offer = useFirstDepositOffer();
  const balance = useBonusBalance();
  const loss = useLossBonus();
  const wager = useWagerTasks();
  const bonusOn = gates.on('bonus');
  const giftOn = gates.on('giftCards');
  const reload = useReloadRewards({ enabled: bonusOn });
  const gifts = useGiftCards({ enabled: giftOn });
  const freespins = useMyFreespins({ enabled: gates.on('casino') });
  const [claimOpen, setClaimOpen] = useState(false);
  const [depositOpen, setDepositOpen] = useState(false);

  // The one Claim box takes bonus codes and gift card keys (hooks/useRewards.js).
  const canRedeem = gates.on('bonus') || gates.on('giftCards');
  const active = balance.data?.active ?? [];
  const history = balance.data?.history ?? [];
  const loading = offer.isPending || balance.isPending;
  const lossOn = Boolean(loss.data?.enabled);
  // The deposit rollover: one task once anything is deposited, gone while nothing is.
  const tasks = (wager.data?.tasks ?? []).filter((task) => task.status !== 'complete');
  const programs = RELOAD_PROGRAMS.filter((program) => reload.data?.[program.key]?.enabled);
  // A claimed or lapsed card moves to the claimed history below; the rest can still be taken.
  // A card past its end date that was never activated cannot be (the backend answers EXPIRED).
  const now = Date.now();
  const cards = (gifts.data ?? []).filter(
    (row) =>
      row.usergiftcards?.status !== 'Claimed' &&
      !row.usergiftcards?.expired &&
      !(!row.usergiftcards && row.giftcards?.endDate && new Date(row.giftcards.endDate).getTime() < now),
  );
  const spins = freespins.data ?? [];
  const empty =
    !offer.data && active.length === 0 && !lossOn && tasks.length === 0 &&
    programs.length === 0 && cards.length === 0 && spins.length === 0;

  return (
    <div className="grid gap-4">
      {/* The claim control. Label and button are one control in two parts —
          the reference wires both to the same dialog, so the text is a button
          rather than a caption sitting beside one. */}
      {canRedeem && (
        <div className="flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={() => setClaimOpen(true)}
            className="cursor-pointer text-base text-bulma transition-colors hover:text-piccolo"
          >
            Claim reward
          </button>
          <button
            type="button"
            onClick={() => setClaimOpen(true)}
            aria-label="Claim reward"
            className={cn(
              'grid size-10 shrink-0 cursor-pointer place-items-center rounded-i-sm',
              'bg-piccolo text-on-piccolo shadow-sm transition-colors',
              'hover:bg-piccolo-80 active:bg-piccolo-120',
            )}
          >
            <Icon name="plus" size={20} />
          </button>
        </div>
      )}

      {/* `font-primary` and `tracking-normal` both undo the base `h1` rule,
          which sets the display face and -0.01em. The reference's account
          headings are plain DM Sans at 24/32 with no tracking. */}
      <h1 className="font-primary text-2xl font-normal tracking-normal text-bulma">
        Rewards
      </h1>

      {loading ? (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(min(320px,100%),1fr))] gap-4">
          <Skeleton className="h-96 rounded-i-sm" />
        </div>
      ) : balance.isError ? (
        <p className="max-w-[750px] text-sm text-trunks">
          Could not load your rewards. Reload the page to try again.
        </p>
      ) : empty ? (
        <p className="max-w-[750px] text-sm text-trunks">
          You have no rewards right now.{canRedeem && ' Claim one with a code, or'}{' '}
          see what is running on the promotions page.
        </p>
      ) : (
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(320px,100%),1fr))] items-start gap-4">
          {offer.data && (
            <li>
              <OfferCard offer={offer.data} onDeposit={() => setDepositOpen(true)} />
            </li>
          )}
          {lossOn && (
            <li>
              <LossBonusCard loss={loss.data} />
            </li>
          )}
          {tasks.map((task) => (
            <li key={task.id}>
              <WagerCard task={task} />
            </li>
          ))}
          {active.map((bonus) => (
            <li key={bonus.id}>
              <BonusCard bonus={bonus} />
            </li>
          ))}
          {programs.map((program) => (
            <li key={program.key}>
              <ReloadCard program={program} state={reload.data[program.key]} />
            </li>
          ))}
          {cards.map((row) => (
            <li key={row.giftcards?.id}>
              <GiftCard row={row} />
            </li>
          ))}
          {spins.map((spin) => (
            <li key={spin.id}>
              <FreeSpinsCard spin={spin} />
            </li>
          ))}
        </ul>
      )}

      <WagerProgress />
      <WagerContribution currency={balance.data?.currency} />
      {bonusOn && <RewardTotals />}
      {history.length > 0 && <History rows={history} />}
      {giftOn && <GiftCardHistory />}

      {canRedeem && (
        <ClaimRewardDialog
          open={claimOpen}
          onClose={() => setClaimOpen(false)}
          onClaim={claim}
        />
      )}

      {/* Mounted only while open — unlike the claim dialog it reads the wallet,
          and an always-mounted copy would fetch balances on every visit to a
          page nobody opened a drawer from. The same rule `Layout` follows. */}
      {depositOpen && <DepositDialog open onClose={() => setDepositOpen(false)} />}
    </div>
  );
}

/**
 * The card shell every reward shares. A grid rather than a stack of margins
 * so every block is spaced by the same 16px, including the conditional ones.
 */
function Card({ title, description, facts, reward, children }) {
  return (
    <article className="grid gap-4 rounded-i-sm bg-gohan p-4">
      <h2 className="font-primary text-2xl leading-8 font-bold tracking-normal text-bulma">
        {title}
      </h2>

      {description && <p className="text-base leading-6 text-bulma">{description}</p>}

      <dl className="grid gap-2">
        {facts.filter(([, value]) => value).map(([label, value]) => (
          <Fact key={label} label={label} value={value} />
        ))}
      </dl>

      {reward && (
        <div className="grid gap-1">
          <span className="text-sm text-trunks">Reward</span>
          <div className="text-xl leading-7 font-bold text-bulma">{reward}</div>
        </div>
      )}

      {children}
    </article>
  );
}

/** The deposit offer the player can still get. */
function OfferCard({ offer, onDeposit }) {
  const { currency } = offer;
  const description = offer.wagerMultiplier
    ? `The bonus needs to be wagered ${offer.wagerMultiplier} times before you can withdraw it.`
    // Only a gradual-unlock bonus locks with no multiplier; a rollover one with none is paid in cash.
    : offer.wageringLock && offer.gradual
      ? 'The bonus stays locked until it has been wagered.'
      : 'The bonus is paid to your balance.';

  return (
    <Card
      title={offer.title}
      description={description}
      facts={[
        ['Minimum deposit amount:', `${formatBalance(offer.minDeposit)} ${currency}`],
        ['Expires:', offer.expiryDays && `${offer.expiryDays} days after it is credited`],
      ]}
      reward={offer.tiers.map((tier) => (
        <p key={tier.minDeposit}>
          {tier.percent}% from {formatBalance(tier.minDeposit)} {currency}
          {tier.maxBonus && (
            <span className="text-base font-normal text-trunks">
              {' '}(max {formatBalance(tier.maxBonus)})
            </span>
          )}
        </p>
      ))}
    >
      {/* A `Link`, not an `<a>`: `/terms` is a route in this app. */}
      <Link
        to="/terms"
        className="text-center text-base font-medium text-bulma underline underline-offset-2 transition-colors hover:text-piccolo"
      >
        Terms &amp; Conditions
      </Link>
      <Button size="lg" onClick={onDeposit}>
        Deposit
      </Button>
    </Card>
  );
}

/**
 * One locked bonus. A gradual one (`unlockMode: gradual`) pays out what each
 * bet unlocks; `Claim` takes every gradual bonus's unlocked part at once,
 * which is the only claim the platform has.
 */
function BonusCard({ bonus }) {
  const claim = useClaimUnlocked();
  const { currency } = bonus;
  const width = Math.min(100, Math.max(0, Number(bonus.progress) || 0));
  const claimable = bonus.claimable && compareDecimal(bonus.claimable, '0') > 0;

  return (
    <Card
      title={SOURCE_LABEL[bonus.source] ?? 'Bonus'}
      facts={[
        ['Wagered:', `${formatBalance(bonus.wagered)} / ${formatBalance(bonus.requiredWager)} ${currency}`],
        ['Unlocked:', bonus.unlocked && `${formatBalance(bonus.unlocked)} ${currency}`],
        ['Expiry date:', formatDate(bonus.expiresAt)],
      ]}
      reward={`${formatBalance(bonus.amount)} ${currency}`}
    >
      <div
        role="progressbar"
        aria-label="Wagering progress"
        aria-valuenow={width}
        aria-valuemin={0}
        aria-valuemax={100}
        className="h-2 overflow-hidden rounded-full bg-goku"
      >
        <div className="h-full rounded-full bg-piccolo" style={{ width: `${width}%` }} />
      </div>

      {claimable && (
        <Button size="lg" onClick={() => claim.mutate()} disabled={claim.isPending}>
          {claim.isPending ? 'Claiming…' : `Claim ${formatBalance(bonus.claimable)} ${currency}`}
        </Button>
      )}
      {claim.isError && (
        <p role="alert" className="text-sm text-chichi">
          {claim.error?.message || 'The claim was refused.'}
        </p>
      )}
    </Card>
  );
}

/** The deposit rollover (`GET /user/wager/tasks`): wagered against the target, in USD. */
function WagerCard({ task }) {
  const currency = task.currency ?? 'USD';
  const target = Number(task.target) || 0;
  const width = target > 0 ? Math.min(100, Math.max(0, (Number(task.wagered) / target) * 100)) : 100;

  return (
    <Card
      title="Wagering"
      description={task.label}
      facts={[
        ['Wagered:', `${formatBalance(task.wagered)} / ${formatBalance(task.target)} ${currency}`],
        ['Left to wager:', `${formatBalance(task.remaining)} ${currency}`],
        ['Since:', formatDate(task.since)],
      ]}
    >
      <div
        role="progressbar"
        aria-label="Wagering progress"
        aria-valuenow={Math.round(width)}
        aria-valuemin={0}
        aria-valuemax={100}
        className="h-2 overflow-hidden rounded-full bg-goku"
      >
        <div className="h-full rounded-full bg-piccolo" style={{ width: `${width}%` }} />
      </div>
      <p className="text-sm text-trunks">Withdrawals open once this is complete.</p>
    </Card>
  );
}

/** The rollover as one figure (`GET /user/wager/progress`, USD); hidden before any deposit. */
function WagerProgress() {
  const { data } = useWagerProgress();
  const target = Number(data?.target) || 0;
  if (!(target > 0)) return null;
  const width = data.met ? 100 : Math.min(100, Math.max(0, (Number(data.wagered) / target) * 100));

  return (
    <section className="grid max-w-[750px] gap-2 pt-4">
      <h2 className="text-base font-medium text-bulma">Deposit wagering</h2>
      <div className="grid gap-3 rounded-i-sm bg-gohan px-4 py-3 text-sm">
        <dl className="grid gap-2">
          {[
            ['Deposited', `${formatBalance(data.totalDeposited)} USD`],
            ['Multiplier', `${Number(data.multiplier)}×`],
            ['Wagered', `${formatBalance(data.wagered)} / ${formatBalance(data.target)} USD`],
            ['Left to wager', `${formatBalance(data.remaining)} USD`],
          ].map(([label, value]) => (
            <div key={label} className="flex items-baseline justify-between gap-3">
              <dt className="text-trunks">{label}</dt>
              <dd className="text-bulma tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
        <div
          role="progressbar"
          aria-label="Deposit wagering progress"
          aria-valuenow={Math.round(width)}
          aria-valuemin={0}
          aria-valuemax={100}
          className="h-2 overflow-hidden rounded-full bg-goku"
        >
          <div className="h-full rounded-full bg-piccolo" style={{ width: `${width}%` }} />
        </div>
        <p className="text-trunks">
          {data.met ? 'Complete: your deposits are fully wagered.' : 'Withdrawals open once this is complete.'}
          {data.locked && ' Held by support: playing does not clear it.'}
        </p>
      </div>
    </section>
  );
}

/** The loss bonus button, by the server's `state` (hash `LossBonus.jsx`). */
const LOSS_BUTTON = {
  no_deposit: 'Deposit to activate',
  active: 'Protection active',
  claimable: 'Claim',
  claimed: 'Claimed',
  expired: 'Expired',
  none: 'Nothing to claim',
};

/** The Super Admin's loss bonus (or Welcome Shield): the last window's net loss, its bonus, and Claim behind a confirm. */
function LossBonusCard({ loss }) {
  const claim = useClaimLossBonus();
  const [confirming, setConfirming] = useState(false);
  const { currency, state } = loss;
  const money = (amount) => `${formatBalance(String(amount ?? '0'))} ${currency}`;
  const range = loss.period ? `${formatDate(loss.period.from)} – ${formatDate(loss.period.to)}` : '';
  const wager = Number(loss.bonus) * Number(loss.wagerMultiplier);

  return (
    <Card
      title={loss.welcome ? 'Welcome Shield' : 'Loss bonus'}
      description={`Get ${Number(loss.percent)}% of your net loss back. Only real money wagers count.`}
      facts={[
        ['Bonus up to:', Number(loss.maxBonus) > 0 ? money(loss.maxBonus) : 'No cap'],
        ['Wager:', Number(loss.wagerMultiplier) > 0 && `${Number(loss.wagerMultiplier)}x`],
        [loss.welcome ? 'Protection:' : 'Last period:', state !== 'no_deposit' && range],
        ['Net loss:', state !== 'no_deposit' && money(loss.netLoss)],
        ['Claim before:', state === 'claimable' && formatDate(loss.claimExpiresAt)],
      ]}
      reward={state !== 'no_deposit' && money(loss.bonus)}
    >
      <Button size="lg" disabled={state !== 'claimable' || claim.isPending} onClick={() => setConfirming(true)}>
        {LOSS_BUTTON[state] ?? LOSS_BUTTON.none}
      </Button>
      {claim.isError && (
        <p role="alert" className="text-sm text-chichi">
          {claim.error?.message || 'The loss bonus could not be claimed.'}
        </p>
      )}

      <Dialog open={confirming} onClose={() => setConfirming(false)} title="Claim your loss bonus?">
        <div className="grid gap-4">
          <p className="text-base leading-6 text-bulma">
            You will receive {money(loss.bonus)}.{' '}
            {wager > 0
              ? `It is added to your bonus balance and becomes cash after you wager ${money(wager.toFixed(2))}.`
              : 'It is added to your balance straight away.'}
          </p>
          <div className="grid grid-cols-2 gap-4">
            <Button variant="secondary" size="lg" disabled={claim.isPending} onClick={() => setConfirming(false)}>
              Cancel
            </Button>
            <Button
              size="lg"
              disabled={claim.isPending}
              onClick={() => claim.mutate(undefined, { onSettled: () => setConfirming(false) })}
            >
              {claim.isPending ? 'Claiming…' : 'Confirm'}
            </Button>
          </div>
        </div>
      </Dialog>
    </Card>
  );
}

/** The two reload programs the backend runs (`reload-rewards`). */
const RELOAD_PROGRAMS = [
  { key: 'DAILY_RELOAD', title: 'Daily reload', text: (p) => `${Number(p)}% of what you wagered yesterday, back every day.` },
  { key: 'PRE_MONTHLY', title: 'Pre-monthly reload', text: (p) => `${Number(p)}% of what you wager from the 1st to the 14th, claimable from the 15th.` },
];

/** The calendar's first three days are the only ones with an amount (backend `calendar`). */
const RELOAD_DAYS = ['Yesterday:', 'Today:', 'Tomorrow:'];
const DAY_STATE = { claimed: 'claimed', claimable: 'ready', missed: 'missed', none: 'nothing earned', building: 'building', upcoming: 'upcoming' };

/** One reload program: what this period has earned and its claim; the Daily one shows its three live days. */
function ReloadCard({ program, state }) {
  const claim = useClaimReload();
  const daily = program.key === 'DAILY_RELOAD';
  const calendar = useReloadCalendar({ enabled: daily });
  const days = calendar.data?.days ?? [];
  const money = `${formatBalance(String(state.amount ?? '0'))} ${state.currency ?? ''}`.trim();
  const label = state.claimed
    ? 'Claimed'
    : !state.eligible
      ? `Unlocks at VIP level ${state.minVipLevel}`
      : !state.open && state.opensAt
        ? `Opens ${formatDate(state.opensAt)}`
        : state.claimable
          ? claim.isPending ? 'Claiming…' : `Claim ${money}`
          : 'Nothing to claim yet';

  return (
    <Card
      title={program.title}
      description={program.text(state.percent)}
      facts={[
        ['VIP level needed:', String(state.minVipLevel ?? 0)],
        ...(daily
          ? RELOAD_DAYS.map((day, i) => [
              day,
              days[i] && `${formatBalance(days[i].earnedUsd)} USD · ${DAY_STATE[days[i].state] ?? days[i].state}`,
            ])
          : []),
      ]}
      reward={money}
    >
      <Button size="lg" disabled={!state.claimable || claim.isPending} onClick={() => claim.mutate(program.key)}>
        {label}
      </Button>
      {claim.isError && (
        <p role="alert" className="text-sm text-chichi">
          {claim.error?.message || 'The reload could not be claimed.'}
        </p>
      )}
    </Card>
  );
}

/** What every reward has paid this account so far, in USD (`reload-rewards/summary`). */
function RewardTotals() {
  const { data } = useReloadSummary();
  if (!data || compareDecimal(String(data.total ?? '0'), '0') <= 0) return null;
  const rows = [
    ['Daily', data.daily],
    ['Weekly', data.weekly],
    ['Monthly', data.monthly],
    ['Pre-monthly', data.preMonthly],
    ['Rakeback', data.rakeback],
    ['Level-ups', data.ranks],
    ['Other', data.other],
  ].filter(([, value]) => compareDecimal(String(value ?? '0'), '0') > 0);

  return (
    <section className="grid max-w-[750px] gap-2 pt-4">
      <h2 className="text-base font-medium text-bulma">
        Total rewards received: {formatBalance(String(data.total))} USD
      </h2>
      <dl className="grid gap-2 rounded-i-sm bg-gohan px-4 py-3 text-sm">
        {rows.map(([label, value]) => (
          <div key={label} className="flex items-baseline justify-between gap-3">
            <dt className="text-trunks">{label}</dt>
            <dd className="text-bulma tabular-nums">{formatBalance(String(value))} USD</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

/** A gift card on offer: Activate starts its clock, Claim pays it once its deposit and wager conditions are met. */
function GiftCard({ row }) {
  const action = useGiftCardAction();
  const card = row.giftcards ?? {};
  const activated = row.usergiftcards?.status === 'Activated';
  const wager = row.wager ?? {};
  const go = (kind) => action.mutate({ action: kind, giftCardId: card.id });

  return (
    <Card
      title="Gift card"
      description={card.description}
      facts={[
        ['Deposit:', card.depositStatus && (row.deposit?.status ? 'Done' : `${formatBalance(String(card.depositAmount ?? 0))} USD in one deposit`)],
        ['Wagered:', card.wagerStatus && `${formatBalance(String(wager.totalUsdWager ?? 0))} / ${formatBalance(String(wager.requiredWagerUSD ?? 0))} USD`],
        ['Ends:', formatDate(card.endDate)],
      ]}
      reward={`${formatBalance(String(card.amount ?? 0))} ${card.currency ?? row.currency ?? ''}`.trim()}
    >
      <Button size="lg" disabled={action.isPending} onClick={() => go(activated ? 'claim' : 'activate')}>
        {action.isPending ? 'Please wait…' : activated ? 'Claim' : 'Activate'}
      </Button>
      {!activated && (
        <p className="text-sm text-trunks">Activating starts the card: deposits and bets count from then.</p>
      )}
      {action.isError && (
        <p role="alert" className="text-sm text-chichi">
          {action.error?.message || 'The gift card was refused.'}
        </p>
      )}
    </Card>
  );
}

/** Gift cards already paid out. */
function GiftCardHistory() {
  const { data } = useGiftCardsClaimed();
  if (!data?.length) return null;

  return (
    <section className="grid max-w-[750px] gap-2 pt-4">
      <h2 className="text-base font-medium text-bulma">Claimed gift cards</h2>
      <ul className="grid gap-2">
        {data.map((row) => (
          <li
            key={row.id}
            className="flex items-baseline justify-between gap-3 rounded-i-sm bg-gohan px-4 py-3 text-sm"
          >
            <span className="min-w-0 truncate text-bulma">{row.card?.description || 'Gift card'}</span>
            <span className="text-end text-bulma tabular-nums">
              {formatBalance(row.card?.amount ?? '0')} {row.card?.currency}
              <span className="block text-xs text-trunks">{formatDate(row.startDate)}</span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** An active free-spin campaign on a casino game (GIS). */
function FreeSpinsCard({ spin }) {
  return (
    <Card
      title="Free spins"
      description={spin.game?.name ? `On ${spin.game.name}.` : undefined}
      facts={[
        ['Spins left:', `${spin.quantityLeft ?? spin.quantity} / ${spin.quantity}`],
        ['Valid until:', formatDate(spin.validUntil)],
      ]}
    >
      {spin.game?.image && (
        <img src={spin.game.image} alt="" className="aspect-[4/3] w-full rounded-i-sm object-cover" />
      )}
    </Card>
  );
}

/** Ended bonuses — completed, expired or forfeited. */
function History({ rows }) {
  return (
    <section className="grid max-w-[750px] gap-2 pt-4">
      <h2 className="text-base font-medium text-bulma">History</h2>
      <ul className="grid gap-2">
        {rows.map((row) => (
          <li
            key={row.id}
            className="flex items-baseline justify-between gap-3 rounded-i-sm bg-gohan px-4 py-3 text-sm"
          >
            <span className="text-bulma">
              {SOURCE_LABEL[row.source] ?? 'Bonus'}{' '}
              <span className="text-trunks capitalize">· {row.status}</span>
            </span>
            <span className="text-end text-bulma tabular-nums">
              {formatBalance(row.amount)} {row.currency}
              <span className="block text-xs text-trunks">
                {formatDate(row.endedAt ?? row.grantedAt)}
              </span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * One `label: value` line. `dt`/`dd` in a flex row rather than a two-column
 * grid, so a long value stays hard against the card's end edge instead of
 * aligning to a column that the shorter of the two rows would define.
 */
function Fact({ label, value }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="text-base text-bulma">{label}</dt>
      <dd className="text-base font-bold text-bulma">{value}</dd>
    </div>
  );
}

/**
 * `01/06/2027` — the day-first form the reference prints. `en-GB` is pinned
 * so a browser set to `en-US` does not print the same date as `6/1/2027`.
 */
function formatDate(iso) {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}
