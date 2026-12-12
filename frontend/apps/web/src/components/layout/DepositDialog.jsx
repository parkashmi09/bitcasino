import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Icon } from '@/components/ui/Icon';
import { Skeleton } from '@/components/ui/Skeleton';
import { CoinMark } from './WalletMenu';
import { CashierTransactions } from './CashierTransactions';
import { CashierFAQ } from './CashierFAQ';
import { WalletSettings } from './WalletSettings';
import { ClaimRewardDialog } from '@/components/rewards/ClaimRewardDialog';
import { useBalances, useDisplayCurrency, useFiatCurrency, useWalletCoins } from '@/hooks/useWallet';
import { useGates } from '@/hooks/useGates';
import { useAuth } from '@/auth/AuthProvider';
import { AUTO_PAYOUT_MAX, AUTO_PAYOUT_MIN, cashierTabs, depositError, payoutError, shownRail } from '@/components/wallet/cashier';
import { SwapPanel } from '@/components/wallet/SwapPanel';
import { VaultPanel } from '@/components/wallet/VaultPanel';
import { useExchangeRates } from '@/hooks/usePreferences';
import { useRewards } from '@/hooks/useRewards';
import { currencyMeta, currencyNetworks } from '@/data/currencies';
import QRCode from 'qrcode';
import { compareDecimal, formatBalance, formatFiat, percentOf } from '@/lib/format';
import {
  useBankAccountAction,
  useBankAccounts,
  useBankDetails,
  useDepositAddress,
  useSubmitWithdrawal,
  useCryptoNetworks,
  useSubmitFiatWithdrawal,
  usePaymentMethods,
  usePayoutCurrencies,
  useCreateDeposit,
  useCreateWithdrawalOrder,
  useWhitelist,
  useWithdrawalRequirements,
} from '@/queries/wallet';
import { AccountQr, ManualDepositPanel } from '@/components/wallet/ManualDepositPanel';
import { fiatDestinationReady, forfeitNotice, inrFormatError, limitLines, requirementLines, savedFor } from '@/components/wallet/withdrawRules';
import { cn } from '@/lib/cn';

/**
 * Where the header's Deposit button goes: the reference's wallet drawer.
 *
 * Read off bitcasino.io's own drawer rather than from memory, top to bottom —
 * see `docs/11-comparing-against-the-reference.md`:
 *
 *   chrome     full-height sheet on the end edge, 420px, `gohan` ground with
 *              WHITE cards on it; the close X is at the START of the bar and
 *              there is no title beside it
 *   heading    `Active balance`, 20px, directly under the bar
 *   balance    one white card: 40px coin mark, name over ticker, the amount
 *              over its fiat quote, and a chevron that expands the card into
 *              the currency list — the picker IS this card, not a rail of
 *              chips above it
 *   hint       a black tooltip, `Looking for a different currency?`, pointing
 *              at that chevron
 *   actions    Deposit / Buy / Withdraw as one segmented control, active half
 *              a white pill with a shadow; Deposit's glyph is a filled disc
 *   deposit    the exchange-or-wallet card with its `SMART DEPOSIT` strip,
 *              then the network row, then the QR and the address
 *   home       the landing the reference keeps under the actions on every
 *              tab: Rewards (Claim reward plus My Rewards), Recent
 *              transactions (history) and Support & Settings (settings, FAQ,
 *              Help Centre). The rows are real navigation — they close the
 *              sheet and change route — and Claim reward opens the same
 *              dialog the Rewards page does
 *
 * The previous pass had a centred `Currency` chip rail and a two-tab header,
 * which is a different screen wearing the same colours. Everything above is
 * the reference's order and the reference's geometry.
 *
 * ## What is real and what is waiting
 *
 * The balances, the currency choice and the fiat quote are real reads
 * (`GET /user/wallet/balances`, `GET /user/exchange-rate/rates`). The network
 * names are public facts, listed in `data/currencies.js`.
 *
 * The deposit ADDRESS is now real too, over the `GET_ADDRESS` socket event —
 * Phase 4. It is the one thing on this screen that must never be improvised,
 * because a player can send real money to whatever it shows, so `AddressPanel`
 * below has four explicit states and none of them falls back to something
 * plausible. Note especially the network caveat documented there: the platform
 * stores one address per coin with no chain, so for a multi-network coin the
 * address is NOT captioned with whichever network the player selected. The
 * panel carries the reference's always-on `warning-confirm-address` box and a
 * toggle that hides the QR rather than the address — the address is the thing
 * being checked, the QR is only a quicker way into it.
 *
 * Buy, and the exchange card's `SMART DEPOSIT`, are still unwired — they carry
 * the reference's shape and say plainly that they are not. Withdraw lands on
 * the selected coin's method card — `Withdraw <TICKER>`, network badged on the
 * disc, a picker where the coin runs on several chains — and tapping it drills
 * into the same form, bound to that coin and network, over
 * `SUBMIT_NEW_WITHDRAWL`.
 *
 * ## What the owner and the site allow
 *
 * The tabs, the coins and the Swap / Vault pages follow the gates
 * (`components/wallet/cashier.js`): a tab switched off is not drawn, and the
 * coin list is what `GET /user/wallet/balances` answers (INR alone for an
 * agent's player).
 *
 * The geometry is the reference's drawer, not a centred card, so the panel
 * slides in from the edge it is attached to (`animate-sheet-in`, see
 * `index.css`) rather than zooming out of the middle of the screen. Below
 * `sm` it is a full-bleed sheet.
 */

const ANIMATION_MS = 150;

const TABS = [
  { value: 'deposit', label: 'Deposit', icon: 'plus', disc: true },
  { value: 'withdraw', label: 'Withdraw', icon: 'send' },
];

/** So the currency hint is shown once in a player's life, not once a session. */
const HINT_KEY = 'bc.wallet-currency-hint';

export function DepositDialog({ open, onClose }) {
  const [tab, setTab] = useState('deposit');
  const [closing, setClosing] = useState(false);
  const [picking, setPicking] = useState(false);
  const [hint, setHint] = useState(false);
  const [claimOpen, setClaimOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [faqOpen, setFaqOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  /* Swap and Vault are pages of the drawer, like Wallet settings. */
  const [page, setPage] = useState(null);

  const [currency, setCurrency] = useDisplayCurrency();
  const [fiat] = useFiatCurrency();
  const { balances, status, reload } = useBalances();
  const { rates } = useExchangeRates();
  const { claim } = useRewards();
  const gates = useGates();
  const { user } = useAuth();
  /* What the owner and the site allow this player (see `components/wallet/cashier.js`). */
  const tabs = cashierTabs(gates, user?.withdraw_locked === true);
  const actions = TABS.filter((entry) => tabs.includes(entry.value));
  const coins = useWalletCoins(balances, status);

  const liveNetworks = useCryptoNetworks().data;
  const networks = useMemo(
    () => currencyNetworks(currency, Array.isArray(liveNetworks) ? liveNetworks.find((row) => row.coin === currency)?.networks : undefined),
    [currency, liveNetworks],
  );
  const [network, setNetwork] = useState(null);
  const [pickingNetwork, setPickingNetwork] = useState(false);
  /* The method a withdrawal is going out over: `null` shows the withdraw
     landing, otherwise the form, bound to that coin and network. */
  const [withdrawing, setWithdrawing] = useState(null);

  const openerRef = useRef(null);
  const panelRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;

    openerRef.current = document.activeElement;
    setClosing(false);
    setTab('deposit');
    setPicking(false);
    setPickingNetwork(false);
    setClaimOpen(false);
    setHistoryOpen(false);
    setFaqOpen(false);
    setSettingsOpen(false);
    setPage(null);
    setWithdrawing(null);

    try {
      setHint(localStorage.getItem(HINT_KEY) !== 'seen');
    } catch {
      // Storage disabled. Showing the hint is the harmless side of the guess.
      setHint(true);
    }

    const { overflow } = document.body.style;
    document.body.style.overflow = 'hidden';
    const id = window.setTimeout(() => panelRef.current?.focus(), 0);

    return () => {
      window.clearTimeout(id);
      document.body.style.overflow = overflow;
    };
  }, [open]);

  /* The chosen chain belongs to the coin, so it resets with it — a Tron
     selection surviving a switch to BTC would qualify the address panel with
     a network the coin does not run on. */
  useEffect(() => setNetwork(networks[0]?.id ?? null), [networks]);

  const dismissHint = useCallback(() => {
    setHint(false);
    try {
      localStorage.setItem(HINT_KEY, 'seen');
    } catch {
      // It will ask again next time. Not worth handling further.
    }
  }, []);

  /* Leaving the Withdraw tab drops any half-chosen method, so coming back
     always lands on the gateway list rather than mid-form. */
  const changeTab = (next) => {
    if (next !== 'withdraw') setWithdrawing(null);
    dismissHint();
    setTab(next);
  };

  // The coach mark is a one-time pointer, not a fixture: it goes away on its own.
  useEffect(() => {
    if (!hint) return undefined;
    const id = window.setTimeout(dismissHint, 6000);
    return () => window.clearTimeout(id);
  }, [hint, dismissHint]);

  const close = useCallback(() => {
    setClosing(true);
    window.setTimeout(() => {
      setClosing(false);
      onClose();
      openerRef.current?.focus?.();
    }, ANIMATION_MS);
  }, [onClose]);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event) => {
      // The claim sheet answers Escape itself; both listen on `window`, where
      // `stopPropagation` does not silence a sibling listener, so an Escape
      // in the sheet would otherwise collapse the drawer behind it too.
      if (claimOpen) return;
      if (event.key === 'Escape') {
        event.stopPropagation();
        // Each step is one level deep: the first Escape returns to the wallet
        // landing (or, from a method page, to that landing's gateway list),
        // the next one closes the drawer.
        if (faqOpen) setFaqOpen(false);
        else if (historyOpen) setHistoryOpen(false);
        else if (settingsOpen) setSettingsOpen(false);
        else if (page) setPage(null);
        else if (withdrawing) setWithdrawing(null);
        else close();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, claimOpen, historyOpen, faqOpen, settingsOpen, page, withdrawing, close]);

  if (!open && !closing) return null;

  const leaving = closing || !open;
  const meta = currencyMeta(currency);
  const amount = formatBalance(balances[currency] ?? '0', meta.decimals);
  const quote = formatFiat(balances[currency] ?? '0', rates[currency], rates[fiat], fiat);
  const chain = networks.find((entry) => entry.id === network) ?? networks[0] ?? null;
  // A tab the gates took away falls to the first one left.
  const active = actions.some((entry) => entry.value === tab) ? tab : actions[0]?.value;

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div
        role="presentation"
        onClick={close}
        className={cn(
          'absolute inset-0 bg-popo/50',
          leaving ? 'animate-overlay-out' : 'animate-overlay-in',
        )}
      />

      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label="Wallet"
        tabIndex={-1}
        className={cn(
          'relative flex h-full w-full flex-col bg-gohan text-bulma shadow-lg outline-none',
          'sm:max-w-[420px]',
          leaving ? 'animate-sheet-out' : 'animate-sheet-in',
        )}
      >
        {/* The reference puts the X alone at the start of the bar. No title:
            `Active balance` below is the heading, and repeating `Wallet`
            above it would be two headings for one screen. */}
        <div className="flex h-16 shrink-0 items-center px-2">
          <button
            type="button"
            onClick={close}
            aria-label="Close wallet"
            className="grid size-11 cursor-pointer place-items-center rounded-i-sm text-bulma transition-colors hover:bg-heles"
          >
            <Icon name="close" size={22} />
          </button>
        </div>

        <div
          className={cn(
            'min-h-0 flex-1 overflow-y-auto px-4 pb-8',
            'max-sm:pb-[calc(2rem+env(safe-area-inset-bottom))]',
          )}
        >
          {settingsOpen ? (
            <WalletSettings onBack={() => setSettingsOpen(false)} onNavigate={close} />
          ) : page === 'swap' ? (
            <SwapPanel currency={currency} coins={coins} balances={balances} onBack={() => setPage(null)} />
          ) : page === 'vault' ? (
            <VaultPanel currency={currency} coins={coins} balances={balances} onBack={() => setPage(null)} />
          ) : (
            <>
          <h2 className="mb-3 font-primary text-xl font-semibold">Active balance</h2>

          <div className="relative">
            <BalanceCard
              currency={currency}
              meta={meta}
              amount={amount}
              quote={quote}
              status={status}
              open={picking}
              onToggle={() => {
                setPicking((value) => !value);
                dismissHint();
              }}
              balances={balances}
              coins={coins}
              rates={rates}
              fiat={fiat}
              onPick={(code) => {
                setCurrency(code);
                setPicking(false);
              }}
              onReload={reload}
            />

            {/* The reference's coach mark: a black pill hanging off the
                chevron, dismissed by taking it up or by tapping it. */}
            {hint && !picking && (
              <button
                type="button"
                onClick={dismissHint}
                className={cn(
                  'absolute end-4 top-full z-10 -translate-y-4 cursor-pointer',
                  'max-w-[calc(100%-1rem)] rounded-i-sm bg-popo px-4 py-2.5 text-start',
                  'text-sm font-medium text-goten shadow-lg',
                )}
              >
                Looking for a different currency?
              </button>
            )}
          </div>

          {actions.length > 0 && (
            <Segmented tabs={actions} value={active} onChange={changeTab} hasHint={hint && !picking} />
          )}

          {active === 'deposit' && gates.autoDeposit() && (
            <div className="grid gap-3">
              {chain && (
                <NetworkRow
                  currency={currency}
                  chain={chain}
                  options={networks}
                  open={pickingNetwork}
                  onToggle={() => setPickingNetwork((value) => !value)}
                  onPick={(id) => {
                    setNetwork(id);
                    setPickingNetwork(false);
                  }}
                />
              )}

              {/* The crypto address is a chain's affair — a fiat currency like
                  INR has no chain, so showing the crypto panel for it would ask
                  the wallet for an address that cannot exist. Only coins with a
                  network get it; fiat falls to the F2Pay rail below. */}
              {chain && <AddressPanel currency={currency} chain={chain} networks={networks} />}

              {/* The F2Pay rail: an instant deposit for whichever currency F2Pay
                  offers (UPI in INR, USDT on TRON). Self-hiding when the provider
                  is off or does not cover the selected currency. */}
              <F2PayPanel currency={currency} />
            </div>
          )}

          {/* The manual transfer (owner deposit_mode manual/both + the admin's switch). Quiet
              beside the gateway rails: a coin with no house account just shows nothing. */}
          {active === 'deposit' && gates.manualDeposit() && (
            <div className={cn(gates.autoDeposit() && 'mt-3')}>
              <ManualDepositPanel currency={currency} crypto={Boolean(chain)} quiet={gates.autoDeposit()} />
            </div>
          )}

          {/* Kept for a withdraw-locked player so the drawer can say why. */}
          {active === 'withdraw' && !gates.on('withdraw') && (
            <Waiting
              icon="lock"
              title="Withdrawals are blocked"
              body="Withdrawals are blocked on this account. Please contact support."
            />
          )}

          {active === 'withdraw' && gates.on('withdraw') && (withdrawing ? (
            <WithdrawPage
              target={withdrawing}
              balance={balances[withdrawing.coin] ?? '0'}
              onBack={() => setWithdrawing(null)}
              onDone={reload}
            />
          ) : (
            <WithdrawMethod
              currency={currency}
              chain={chain}
              options={networks}
              open={pickingNetwork}
              onToggle={() => setPickingNetwork((value) => !value)}
              onOpen={() => setWithdrawing({ coin: currency, network: chain?.short })}
              onPick={(id) => {
                setNetwork(id);
                setWithdrawing({
                  coin: currency,
                  network: networks.find((entry) => entry.id === id)?.short,
                });
              }}
            />
          ))}

          {/* The reference keeps a landing page under the actions, whichever
              tab is showing: a route each for the account's rewards, its
              history and its settings. The rows are real navigation as well
              as decoration — `Layout` closes the drawer on route change, so
              a `Link` here both leaves the sheet and takes the player where
              it says. `Claim reward` is the one that stays put: it opens the
              same dialog the Rewards page does. */}
          <div className="mt-8 grid gap-5">
            {(tabs.includes('swap') || tabs.includes('vault')) && (
              <HomeSection title="Wallet">
                {tabs.includes('swap') && (
                  <HomeRow icon="sort" label="Swap" onClick={() => setPage('swap')} />
                )}
                {tabs.includes('vault') && (
                  <HomeRow icon="lock" label="Vault" onClick={() => setPage('vault')} />
                )}
              </HomeSection>
            )}

            <HomeSection title="Rewards">
              <HomeRow
                icon="gift"
                label="Claim reward"
                onClick={() => setClaimOpen(true)}
              />
              <HomeRow
                icon="medal"
                label="My Rewards"
                to="/profile/rewards"
                onNavigate={close}
              />
            </HomeSection>

            <HomeSection title="Recent transactions">
              <HomeRow
                icon="clock"
                label="Transaction history"
                onClick={() => setHistoryOpen(true)}
              />
            </HomeSection>

            <HomeSection title="Support & Settings">
              <HomeRow
                icon="cog"
                label="Wallet settings"
                onClick={() => setSettingsOpen(true)}
              />
              <HomeRow
                icon="info"
                label="FAQ"
                onClick={() => setFaqOpen(true)}
              />
              <HomeRow
                icon="help"
                label="Help Centre"
                to="/help-center/"
                external
                onNavigate={close}
              />
            </HomeSection>
          </div>
            </>
          )}
        </div>

        {/* The reference's transactions sheet lives above the landing: the
            `Recent transactions` row no longer leaves the wallet, it covers
            it — back action returns here, the gear goes to settings. */}
        {historyOpen && (
          <CashierTransactions
            onBack={() => setHistoryOpen(false)}
            onSettings={close}
          />
        )}

        {/* The FAQ sheet, the same shape as the transactions one: the
            `Support & Settings → FAQ` row opens it in the drawer instead of
            navigating away. */}
        {faqOpen && (
          <CashierFAQ
            onBack={() => setFaqOpen(false)}
            onNavigate={close}
          />
        )}
      </div>

      <ClaimRewardDialog
        open={claimOpen}
        onClose={() => setClaimOpen(false)}
        onClaim={claim}
      />
    </div>
  );
}

/**
 * One of the reference's `home_rewards` / `home_recent_txs` /
 * `home_configuration` sections: a hairline caption over stacked rows.
 */
function HomeSection({ title, children }) {
  return (
    <section className="grid gap-2">
      <span className="px-1 text-xs font-medium text-trunks">{title}</span>
      <div className="grid gap-2">{children}</div>
    </section>
  );
}

/**
 * A row in those sections, `min-h-14`, an icon tile at the start and a chevron
 * at the end. `to` makes it in-app navigation (the drawer closes and the route
 * changes), `external` makes it a plain link to the same path in a new tab,
 * and neither makes it a button that does `onClick`.
 */
function HomeRow({ icon, label, to, external, onNavigate, onClick }) {
  const className = cn(
    'flex min-h-14 w-full cursor-pointer items-center gap-2 rounded-i-md bg-goku p-2',
    'text-start transition-colors hover:bg-heles',
  );
  const content = (
    <>
      <span className="grid h-8 w-9 shrink-0 place-items-center">
        <Icon name={icon} size={20} />
      </span>
      <span className="min-w-0 flex-1 text-base font-medium text-bulma">{label}</span>
      <span className="grid h-8 w-4 shrink-0 place-items-center">
        <Icon name="chevron-right" size={18} className="text-trunks" />
      </span>
    </>
  );

  if (external) {
    return (
      <a href={to} target="_blank" rel="noreferrer" onClick={onNavigate} className={className}>
        {content}
      </a>
    );
  }
  if (to) {
    return (
      <Link to={to} onClick={onNavigate} className={className}>
        {content}
      </Link>
    );
  }
  return (
    <button type="button" onClick={onClick} className={className}>
      {content}
    </button>
  );
}

/**
 * The white card the whole drawer is anchored on, and the currency picker.
 *
 * One card doing both is the reference's decision and it is the right one:
 * the thing a player wants to change is the coin they are looking at, so the
 * control that changes it is the row showing it, expanded in place. The
 * chevron is the only affordance, and the list pushes the rest of the drawer
 * down rather than floating over it.
 */
function BalanceCard({
  currency,
  meta,
  amount,
  quote,
  status,
  open,
  onToggle,
  balances,
  coins,
  rates,
  fiat,
  onPick,
  onReload,
}) {
  /* Held coins first — a player with money in one has to find it without
     scrolling past twenty they do not hold — then everything else, in the
     wallet's own order. */
  const list = useMemo(() => {
    const held = coins.filter((code) => /[1-9]/.test(String(balances[code] ?? '')));
    return [...new Set([...held, currency, ...coins])];
  }, [balances, coins, currency]);

  return (
    <div className="overflow-hidden rounded-i-md border-[0.8px] border-beerus bg-goku">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        aria-label={`Active balance, ${meta.name}. Change currency`}
        className="flex w-full cursor-pointer items-center gap-2.5 px-4 py-3.5 text-start transition-colors hover:bg-heles sm:gap-3"
      >
        <CoinMark code={currency} size={40} />

        <span className="min-w-0 flex-1">
          <span className="block truncate text-base font-semibold text-bulma">{meta.name}</span>
          <span className="block text-sm text-trunks">{currency}</span>
        </span>

        {/* A crypto balance is eight places plus a ticker — `0.00000000 ETH`
            is 130px of digits, and on a 360px sheet that is most of the row.
            It steps down a size below `sm` so the coin's NAME still has room
            to be read rather than truncating to `Ethe…`. */}
        <span className="shrink-0 text-end">
          {status === 'loading' ? (
            <Skeleton className="h-4 w-20" />
          ) : (
            <span className="block text-[15px] font-semibold tabular-nums text-bulma sm:text-base">
              {amount} {currency}
            </span>
          )}
          {/* Only when a rate answered for both legs — see `formatFiat`. */}
          {quote && <span className="block text-sm tabular-nums text-trunks">{quote}</span>}
        </span>

        <Icon
          name="chevron-down"
          size={22}
          className={cn(
            'shrink-0 text-bulma transition-transform duration-150',
            open && 'rotate-180',
          )}
        />
      </button>

      {open && (
        <div className="border-t-[0.8px] border-beerus">
          {status === 'error' && (
            <div className="grid gap-2 px-4 py-6 text-center">
              <p className="text-sm text-bulma">Balances could not be loaded.</p>
              <button
                type="button"
                onClick={onReload}
                className="cursor-pointer text-sm font-medium text-piccolo hover:underline"
              >
                Try again
              </button>
            </div>
          )}

          {status === 'loading' && (
            <div className="grid gap-1 p-2">
              {[0, 1, 2, 3].map((row) => (
                <Skeleton key={row} className="h-12 rounded-i-sm" />
              ))}
            </div>
          )}

          {status !== 'loading' && status !== 'error' && (
            /* Capped so the list scrolls inside the card instead of pushing
               the QR a screen and a half down the sheet. */
            <ul className="grid max-h-[280px] gap-0.5 overflow-y-auto p-2">
              {list.map((code) => {
                const row = currencyMeta(code);
                const active = code === currency;
                const rowQuote = formatFiat(balances[code] ?? '0', rates[code], rates[fiat], fiat);

                return (
                  <li key={code}>
                    <button
                      type="button"
                      role="menuitemradio"
                      aria-checked={active}
                      onClick={() => onPick(code)}
                      className={cn(
                        'flex w-full cursor-pointer items-center gap-3 rounded-i-sm px-2 py-2',
                        'text-start transition-colors',
                        active ? 'bg-jiren' : 'hover:bg-heles',
                      )}
                    >
                      <CoinMark code={code} size={32} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium text-bulma">
                          {row.name}
                        </span>
                        <span className="block text-xs text-trunks">{code}</span>
                      </span>
                      <span className="shrink-0 text-end">
                        <span className="block text-sm font-medium tabular-nums text-bulma">
                          {formatBalance(balances[code] ?? '0', row.decimals)}
                        </span>
                        {rowQuote && (
                          <span className="block text-xs tabular-nums text-trunks">{rowQuote}</span>
                        )}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Deposit / Buy / Withdraw as the reference draws it: three equal halves in a
 * white track, the active one a pill lifted off it by a shadow rather than by
 * a fill, because the track is white too.
 *
 * `hasHint` pushes the control down while the coach mark is up — the tooltip
 * hangs below the balance card and would otherwise sit on top of it.
 */
function Segmented({ tabs, value, onChange, hasHint }) {
  return (
    <div
      role="tablist"
      aria-label="Wallet actions"
      className={cn(
        'my-4 grid gap-1 rounded-full border-[0.8px] border-beerus bg-goku p-1',
        hasHint && 'mt-8',
      )}
      style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }}
    >
      {tabs.map((tab) => {
        const active = tab.value === value;

        return (
          <button
            key={tab.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(tab.value)}
            className={cn(
              'flex h-11 cursor-pointer items-center justify-center gap-2 rounded-full',
              'text-sm font-medium transition-colors',
              active
                ? 'bg-goku text-bulma shadow-[0_1px_6px_rgb(0_0_0/0.14)]'
                : 'text-trunks hover:bg-heles',
            )}
          >
            {tab.disc ? (
              /* Deposit's `+` is a filled disc on the reference, not a bare
                 stroke like the other two — it is the primary action and the
                 disc is the whole of what says so. */
              <span
                className={cn(
                  'grid size-5 shrink-0 place-items-center rounded-full text-goku transition-colors',
                  active ? 'bg-bulma' : 'bg-trunks',
                )}
              >
                <Icon name={tab.icon} size={13} />
              </span>
            ) : (
              <Icon name={tab.icon} size={19} />
            )}
            {tab.label}
          </button>
        );
      })}
    </div>
  );
}

/** F2Pay's method codes as a player reads them; any other shows as sent. */
const F2PAY_METHOD_LABELS = { UpiMixed: 'UPI', PI_USDT_TRX: 'USDT · TRC20' };

/**
 * The F2Pay deposit rail, in bitcasino's own card style.
 *
 * ═════════════════════════════════════════════════════════════════════════
 * THIS STARTS A REAL PAYMENT, so nothing here is improvised:
 *
 * - The methods are the backend's own (`GET /user/payments/methods/f2pay`),
 *   filtered to the selected currency. An off or uncovered provider answers no
 *   method for it, and the panel renders NOTHING rather than a form that cannot
 *   reach a provider — the same way the crypto panel refuses to show an address
 *   it did not receive.
 * - The amount is a decimal STRING the whole way (`useCreateDeposit`), never
 *   `Number()`.
 * - The order is created, then the player LEAVES for F2Pay's cashier page; the
 *   provider's signed callback is what credits the wallet. So the button stays
 *   busy through the redirect and there is no "done" state to fake here.
 * ═════════════════════════════════════════════════════════════════════════
 */
function F2PayPanel({ currency }) {
  const { data: methods } = usePaymentMethods('f2pay');
  const available = useMemo(
    () => (methods ?? []).filter((entry) => entry.currency === currency),
    [methods, currency],
  );
  const [picked, setPicked] = useState(0);
  const [amount, setAmount] = useState('');
  const create = useCreateDeposit();

  // The chosen method belongs to the currency, so it resets with it.
  useEffect(() => {
    setPicked(0);
    setAmount('');
  }, [currency]);

  if (available.length === 0) return null;

  const method = available[picked] ?? available[0];
  const positive = /[1-9]/.test(amount || '');

  const submit = async (event) => {
    event.preventDefault();
    if (!positive || create.isPending) return;
    try {
      const order = await create.mutateAsync({
        provider: 'f2pay',
        currency,
        amount,
        method: method.method,
      });
      if (!order?.redirectUrl) throw new Error('The payment page did not open. Please try again.');
      // Stays busy: the page is leaving for F2Pay, which returns the player once paid.
      window.location.assign(order.redirectUrl);
    } catch {
      // `create.error` carries it; the panel below renders from that.
    }
  };

  return (
    <div className="overflow-hidden rounded-i-md border-[0.8px] border-beerus bg-goku">
      <div className="flex items-center gap-3 border-b-[0.8px] border-beerus px-4 py-3.5">
        <span className="grid size-9 shrink-0 place-items-center rounded-full bg-piccolo/10 text-piccolo">
          <Icon name="card" size={18} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-base font-semibold text-bulma">Instant deposit</span>
          <span className="block text-sm text-trunks">
            {available.length > 1
              ? `Pay in ${currency}`
              : F2PAY_METHOD_LABELS[method.method] ?? method.method}
          </span>
        </span>
      </div>

      <form onSubmit={submit} className="grid gap-3 p-4">
        {available.length > 1 && (
          <div className="grid gap-1.5">
            <span className="text-xs font-medium text-bulma">Pay with</span>
            <div className="grid grid-cols-2 gap-2">
              {available.map((row, index) => (
                <button
                  key={row.method}
                  type="button"
                  onClick={() => setPicked(index)}
                  className={cn(
                    'h-10 cursor-pointer rounded-i-sm border-[0.8px] text-sm font-medium transition-colors',
                    index === picked
                      ? 'border-piccolo bg-piccolo/10 text-bulma'
                      : 'border-beerus text-trunks hover:bg-heles',
                  )}
                >
                  {F2PAY_METHOD_LABELS[row.method] ?? row.method}
                </button>
              ))}
            </div>
          </div>
        )}

        <label className="grid gap-1.5">
          <span className="text-xs font-medium text-bulma">Deposit amount ({currency})</span>
          <input
            inputMode="decimal"
            value={amount}
            onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ''))}
            placeholder="0.00"
            className="h-11 w-full rounded-i-sm border-[0.8px] border-beerus bg-gohan px-3 text-sm tabular-nums text-bulma outline-none focus:border-piccolo"
          />
        </label>

        {create.isError && (
          <p role="alert" className="rounded-i-sm bg-dodoria/10 px-3 py-2 text-xs text-bulma">
            {depositError(create.error, 'Could not start the deposit.')}
          </p>
        )}

        <button
          type="submit"
          disabled={!positive || create.isPending}
          className="flex h-11 cursor-pointer items-center justify-center gap-1.5 rounded-i-sm bg-piccolo text-sm font-medium text-on-piccolo transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {create.isPending ? 'Loading…' : 'Deposit'}
          {!create.isPending && <Icon name="arrow-right" size={16} />}
        </button>

        <p className="text-center text-xs leading-relaxed text-trunks">
          You will pay on the page that opens. Your balance is credited automatically once the
          payment is confirmed.
        </p>
      </form>
    </div>
  );
}

/**
 * The chain the address would be issued on.
 *
 * A picker rather than a caption because for USDT the choice decides whether
 * the money arrives — an address on one chain is not an address on another —
 * and it collapses to a plain row for a coin that only has one.
 */
function NetworkRow({ currency, chain, options, open, onToggle, onPick }) {
  const single = options.length < 2;

  return (
    <div className="overflow-hidden rounded-i-md border-[0.8px] border-beerus bg-goku">
      <button
        type="button"
        onClick={single ? undefined : onToggle}
        aria-expanded={single ? undefined : open}
        aria-disabled={single || undefined}
        className={cn(
          'flex w-full items-center gap-3 px-4 py-3.5 text-start transition-colors',
          single ? 'cursor-default' : 'cursor-pointer hover:bg-heles',
        )}
      >
        <NetworkMark currency={currency} short={chain.short} />

        <span className="min-w-0 flex-1">
          <span className="block truncate text-base font-semibold text-bulma">{chain.label}</span>
          <span className="block text-sm text-trunks">{currencyMeta(currency).name}</span>
        </span>

        {!single && (
          <Icon
            name="chevron-down"
            size={22}
            className={cn(
              'shrink-0 text-bulma transition-transform duration-150',
              open && 'rotate-180',
            )}
          />
        )}
      </button>

      {open && !single && (
        <ul className="grid gap-0.5 border-t-[0.8px] border-beerus p-2">
          {options.map((option) => (
            <li key={option.id}>
              <button
                type="button"
                role="menuitemradio"
                aria-checked={option.id === chain.id}
                onClick={() => onPick(option.id)}
                className={cn(
                  'flex w-full cursor-pointer items-center gap-3 rounded-i-sm px-2 py-2',
                  'text-start text-sm font-medium transition-colors',
                  option.id === chain.id ? 'bg-jiren text-bulma' : 'text-bulma hover:bg-heles',
                )}
              >
                <NetworkMark currency={currency} short={option.short} size={32} />
                {option.label}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** The coin disc with the chain's ticker badged on its corner, as on the reference. */
function NetworkMark({ currency, short, size = 40 }) {
  return (
    <span className="relative shrink-0">
      <CoinMark code={currency} size={size} />
      <span
        className={cn(
          'absolute -end-1 -top-1 grid h-4 min-w-4 place-items-center rounded-full px-1',
          'bg-popo text-[9px] leading-none font-semibold text-goten',
        )}
        aria-hidden="true"
      >
        {short}
      </span>
    </span>
  );
}

/**
 * The QR and the address — a real `GET_ADDRESS` read over the wallet socket.
 *
 * ═════════════════════════════════════════════════════════════════════════
 * THIS IS THE ONE SURFACE IN THE APP THAT MUST NEVER GUESS.
 *
 * A player can send real money to whatever is shown here, and a deposit to a
 * wrong address is unrecoverable. So every state is explicit and none of them
 * falls back to something plausible:
 *
 *   loading      a skeleton the size of the card, not an empty frame
 *   error        says the address could not be read, with a retry
 *   unallocated  says no address is provisioned — `allocated: false` is a real
 *                answer from the platform, not a failure
 *   allocated    the address, and a QR encoding EXACTLY that string
 *
 * ── THE NETWORK CAVEAT, WHICH IS A REAL RISK ────────────────────────────
 *
 * `wallets` stores one address per (uid, coin) and has **no chain column**, so
 * the platform cannot say which network an address belongs to — it answers
 * `chain: null`. For a single-network coin that is fine and the network is
 * implied. For USDT it is not: TRC20, ERC20 and BEP20 are different addresses,
 * and sending to the wrong one loses the funds.
 *
 * So when the coin has several networks and the platform names none, this says
 * so instead of captioning the address with whichever network the player
 * happened to have selected above. Labelling it would be inventing the single
 * most dangerous fact on the screen.
 * ═════════════════════════════════════════════════════════════════════════
 */
/* Admin Bank details name a network as free text ('TRC20', 'Tron', 'BEP20'…): matched to a chain id. */
const HOUSE_NETWORK = { TRC20: 'TRC20', TRON: 'TRC20', TRX: 'TRC20', ERC20: 'ERC20', ETH: 'ERC20', ETHEREUM: 'ERC20', BEP20: 'BEP20', BSC: 'BEP20', BNB: 'BEP20', POLYGON: 'POLYGON', MATIC: 'POLYGON' };
const houseChain = (network) => HOUSE_NETWORK[String(network ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '')] ?? null;

function AddressPanel({ currency, chain: _chain, networks }) {
  const { data, isPending: addressPending, isError: addressError, error, refetch } = useDepositAddress(currency);
  const [copied, setCopied] = useState(false);
  const [showQr, setShowQr] = useState(true);

  /* No per-player address issued: the house wallet the site admin set for this coin and network
     (admin Bank details, with its uploaded QR) is the address. Its network is the admin's own
     statement, so it is labelled; a row for another network never stands in. */
  const houseRows = useBankDetails(currency);
  const playerAddress = data?.allocated ? data.address : null;
  const house = playerAddress
    ? null
    : (houseRows.data ?? []).find((row) => row.walletAddress && houseChain(row.network) === _chain?.id) ?? null;
  const address = playerAddress ?? house?.walletAddress ?? null;
  const isPending = addressPending || (!playerAddress && houseRows.isPending);
  const isError = addressError && !house;

  /** The network the PLATFORM names (or the admin, for a house wallet), never the one the player picked. */
  const confirmedChain = house ? _chain?.id : (data?.chain ?? null);
  const ambiguous = Boolean(address) && !confirmedChain && (networks?.length ?? 0) > 1;
  /* Only a confirmed network gets badged on to the QR. When the coin runs on
     several networks and the platform names none, the badge would be picking
     the one the player happened to have selected — the exact thing the rest
     of the panel refuses to do. */
  const badgeShort = ambiguous ? null : _chain?.short;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(address);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard denied or unavailable. The address is selectable as text,
      // which is the fallback — no error state for a convenience.
    }
  };

  return (
    <div className="grid justify-items-center gap-3 rounded-i-md border-[0.8px] border-beerus bg-goku px-6 py-8 text-center">
      {isPending ? (
        <Skeleton className="aspect-square w-40 rounded-i-sm" />
      ) : house?.hasQrImage && showQr ? (
        <AccountQr coin={String(currency).toUpperCase()} id={house.id} caption={false} />
      ) : address && showQr ? (
        <div className="relative">
          <AddressQr value={address} />
          {badgeShort && (
            <span className="absolute -bottom-1.5 -end-1.5">
              <NetworkMark currency={currency} short={badgeShort} size={26} />
            </span>
          )}
        </div>
      ) : (
        <span className="grid aspect-square w-40 place-items-center rounded-i-sm border border-dashed border-beerus">
          <Icon name="qr" size={72} className="text-beerus" />
        </span>
      )}

      {/* The reference's `warning-confirm-address` is permanent, not a state —
          the one thing the platform prints for every crypto deposit, and it
          stays up whether or not the QR is. The best-place check is the one a
          clipboard and a network picker together cannot make. */}
      {address && !isError && (
        <p
          role="note"
          className="flex items-start gap-2 rounded-i-sm bg-hit/10 px-3 py-2 text-start"
        >
          <Icon name="alert" size={16} className="mt-0.5 shrink-0 text-krillin" />
          <span className="text-xs leading-relaxed text-bulma">
            Please ensure both the wallet address and network are correct before
            sending. Incorrect transfers cannot be recovered.
          </span>
        </p>
      )}

      {isError ? (
        <>
          <p className="max-w-[280px] text-xs leading-relaxed text-trunks">
            {error?.code === 'SOCKET_TIMEOUT'
              ? 'The wallet connection did not respond. Nothing is shown until an address can be read.'
              : error?.code === 'EMAIL_NOT_VERIFIED'
                ? error.message
                : 'The deposit address could not be read. Nothing is shown until it can be.'}
          </p>
          <button
            type="button"
            onClick={() => refetch()}
            className="rounded-i-sm bg-beerus px-3 py-1.5 text-xs font-medium text-bulma transition-colors hover:bg-trunks/20"
          >
            Try again
          </button>
        </>
      ) : address ? (
        <>
          {/* `break-all` and not truncation: a partly shown address is one
              somebody can copy by hand and get wrong. */}
          <span className="w-full max-w-[300px] font-mono text-[11px] leading-4 break-all text-bulma">
            {address}
          </span>
          <span className="text-xs text-trunks">
            {house ? `${currencyMeta(currency).name} deposit address (${house.network})` : `Your ${currencyMeta(currency).name} address`}
          </span>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={copy}
              className="flex h-10 cursor-pointer items-center justify-center gap-2 rounded-i-sm bg-piccolo px-4 text-sm font-medium text-on-piccolo transition-colors hover:bg-piccolo-80"
            >
              <Icon name={copied ? 'check' : 'copy'} size={16} />
              {copied ? 'Copied' : 'Copy'}
            </button>
            <button
              type="button"
              onClick={() => setShowQr((value) => !value)}
              aria-pressed={showQr}
              aria-label={showQr ? 'Hide the address QR code' : 'Show the address QR code'}
              className="grid h-10 w-10 cursor-pointer place-items-center rounded-i-sm border-[0.8px] border-beerus bg-gohan text-bulma transition-colors hover:bg-heles"
            >
              <Icon name="qr" size={18} />
            </button>
          </div>

          {ambiguous && (
            <p
              role="alert"
              className="max-w-[300px] rounded-i-sm bg-hit/10 px-3 py-2 text-xs leading-relaxed text-bulma"
            >
              <strong className="font-semibold">Confirm the network first.</strong>{' '}
              {currency} exists on {networks.map((n) => n.label).join(', ')}, and this
              deployment does not record which one this address is on. Sending on the
              wrong network loses the deposit.
            </p>
          )}
        </>
      ) : (
        <p className="max-w-[280px] text-xs leading-relaxed text-trunks">
          No {currency} deposit address is provisioned for this account yet. The
          platform issues them per coin; nothing is shown here until one exists.
        </p>
      )}
    </div>
  );
}

/**
 * A QR of exactly the address string, rendered to a canvas.
 *
 * The value encoded is the same string shown beneath it — never a URI scheme
 * or an amount-carrying payment link, because a QR a player cannot read is a
 * QR they cannot check against the text.
 *
 * Errors are swallowed to a blank frame rather than surfaced: the address
 * itself is above it and copyable, so a failed render costs convenience, not
 * correctness.
 */
function AddressQr({ value }) {
  const ref = useRef(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    QRCode.toCanvas(canvas, value, { width: 160, margin: 1 }).catch(() => {});
  }, [value]);

  return (
    <span className="grid aspect-square w-40 place-items-center overflow-hidden rounded-i-sm bg-goten p-1">
      <canvas ref={ref} aria-label="Deposit address QR code" className="size-full" />
    </span>
  );
}

/**
 * The withdrawal form — `SUBMIT_NEW_WITHDRAWL` over the wallet socket.
 *
 * ═════════════════════════════════════════════════════════════════════════
 * THIS MOVES REAL MONEY AND IT TAKES THE ACCOUNT PASSWORD.
 *
 * Four rules, and each one is load-bearing:
 *
 * 1. **The password is never stored.** It lives in component state for the
 *    duration of the form and is cleared on submit, on success and on close.
 *    It is not in a query key, not in the cache, not in a ref. The socket
 *    frame is JSON in a byte array — TLS protects it, the encoding does not —
 *    so it travels exactly as a password on an HTTPS form post does.
 *
 * 2. **The amount is a decimal STRING the whole way.** Never `Number()`.
 *    Balances are `NUMERIC(30,8)` and a float cannot hold one; a withdrawal is
 *    the worst possible place to find a rounding error. The percentage
 *    shortcuts below do string arithmetic for the same reason.
 *
 * 3. **No automatic retry.** A withdrawal is not idempotent and the server has
 *    no request id to deduplicate on, so a retry after a timeout is how one
 *    payout becomes two. `useSubmitWithdrawal` inherits `retry: false`, and
 *    the button is disabled while a submit is in flight.
 *
 * 4. **The confirm step is not decoration.** An address typed one character
 *    wrong sends the money somewhere unrecoverable, so the form shows back
 *    what it is about to do and asks again before it emits.
 * ═════════════════════════════════════════════════════════════════════════
 *
 * The server verifies the password against the hash before anything moves, and
 * checks affordability inside the same transaction as the debit. Neither is
 * re-implemented here: the client's checks are there to spare a round trip and
 * to say what is wrong, not to be the control.
 */
/**
 * The Withdraw tab's landing: the reference's method card, but only for the
 * coin the balance card is showing — one card, `method_item_<coin>_withdraw
 * -<chain>`, not every coin the wallet knows. The coin's name over
 * `Withdraw <TICKER>`, the disc badged with whichever network is selected.
 *
 * A single-network coin is a straight button: tapping it opens the form.
 * A multi-network coin expands the same network picker the deposit side uses,
 * and tapping an option chooses that network AND opens the form for it.
 */
function WithdrawMethod({ currency, chain, options, open, onToggle, onOpen, onPick }) {
  const single = options.length < 2;

  return (
    <div className="overflow-hidden rounded-i-md border-[0.8px] border-beerus bg-goku">
      <button
        type="button"
        onClick={() => (single ? onOpen() : onToggle())}
        aria-expanded={single ? undefined : open}
        data-testid={`method_item_${currency.toLowerCase()}_withdraw-${chain?.id.toLowerCase()}`}
        className={cn(
          'flex w-full cursor-pointer items-center gap-3 px-4 py-3.5 text-start transition-colors',
          single && 'hover:bg-heles',
        )}
      >
        <NetworkMark currency={currency} short={chain?.short} />

        <span className="min-w-0 flex-1">
          <span className="block truncate text-base font-semibold text-bulma">
            {currencyMeta(currency).name}
          </span>
          <span className="block text-sm text-trunks">{`Withdraw ${currency}`}</span>
        </span>

        <Icon
          name={single ? 'chevron-right' : 'chevron-down'}
          size={22}
          className={cn(
            'shrink-0 text-bulma transition-transform duration-150',
            !single && open && 'rotate-180',
          )}
        />
      </button>

      {open && !single && (
        <ul className="grid gap-0.5 border-t-[0.8px] border-beerus p-2">
          {options.map((option) => (
            <li key={option.id}>
              <button
                type="button"
                role="menuitemradio"
                aria-checked={option.id === chain?.id}
                onClick={() => onPick(option.id)}
                className={cn(
                  'flex w-full cursor-pointer items-center gap-3 rounded-i-sm px-2 py-2',
                  'text-start text-sm font-medium transition-colors',
                  option.id === chain?.id ? 'bg-jiren text-bulma' : 'text-bulma hover:bg-heles',
                )}
              >
                <NetworkMark currency={currency} short={option.short} size={32} />
                {option.label}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * One method tapped open: the back action and heading in the same shape as
 * `WalletSettings`, then the withdrawal form bound to the selected coin — and
 * its network, because the chain is a real part of the submit.
 */
function WithdrawPage({ target, balance, onBack, onDone }) {
  const meta = currencyMeta(target.coin);
  const gates = useGates();
  const fiat = currencyNetworks(target.coin).length === 0;
  const payout = usePayoutCurrencies('f2pay', { enabled: fiat && gates.autoWithdraw() });
  const [picked, setPicked] = useState('manual');
  const manual = gates.manualWithdraw(fiat);
  const auto = fiat && gates.autoWithdraw() && (payout.data ?? []).includes(target.coin);
  const rail = shownRail({ manual, auto, picked });
  return (
    <div className="grid gap-6">
      <div>
        <button
          type="button"
          onClick={onBack}
          aria-label="Back"
          data-testid="back_action"
          className="grid size-8 cursor-pointer place-items-center rounded-i-sm border-[0.8px] border-beerus bg-gohan text-bulma transition-colors hover:bg-heles"
        >
          <Icon name="chevron-left" size={18} className="rtl:-scale-x-100" />
        </button>
      </div>

      <p className="font-primary text-xl font-medium">{`Withdraw ${target.coin}`}</p>

      {manual && auto && (
        <div role="radiogroup" aria-label="Withdraw type" className="grid grid-cols-2 gap-1 rounded-i-sm bg-beerus p-1">
          {[
            ['manual', 'Manual'],
            ['auto', 'Automatic'],
          ].map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={rail === id}
              onClick={() => setPicked(id)}
              className={cn(
                'h-9 rounded-i-xs text-xs font-medium transition-colors',
                rail === id ? 'bg-goku text-bulma shadow-sm' : 'text-trunks hover:text-bulma',
              )}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      {/* Nothing open for this coin: say so rather than draw a form the server refuses. */}
      {!rail ? (
        !payout.isLoading && (
          <Waiting
            icon="lock"
            title={`${fiat ? 'Bank' : 'Crypto'} withdrawals are not available right now`}
            body="This site does not pay this currency out on any open withdrawal rail."
          />
        )
      ) : rail === 'auto' ? (
        <AutoWithdrawForm currency={target.coin} balance={balance} decimals={meta.decimals} onDone={onDone} />
      ) : fiat ? (
        /* A fiat balance has no chain: it is paid to a bank account or UPI id, not an address. */
        <FiatWithdrawForm currency={target.coin} balance={balance} decimals={meta.decimals} onDone={onDone} />
      ) : (
        <WithdrawForm
          currency={target.coin}
          chain={target.network}
          balance={balance}
          decimals={meta.decimals}
          onDone={onDone}
        />
      )}
    </div>
  );
}

function WithdrawForm({ currency, chain, balance, decimals, onDone }) {
  const [address, setAddress] = useState('');
  const [amount, setAmount] = useState('');
  const [password, setPassword] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [done, setDone] = useState(null);

  const submit = useSubmitWithdrawal();
  // What the backend will still refuse (KYC, wagering, caps), and the player's saved addresses.
  const requirements = useWithdrawalRequirements(currency);
  const blockers = requirementLines(requirements.data);
  // Only bonus wagering left (or any active bonus): the player ticks the forfeit before submitting.
  const needsForfeit = forfeitNotice(requirements.data) !== null;
  const [forfeit, setForfeit] = useState(false);
  const whitelist = useWhitelist();
  const saved = savedFor(whitelist.data?.addresses, currency, chain);
  // "Withdraw only to saved addresses" is on: the destination is picked, never typed.
  const whitelistOnly = whitelist.data?.whitelistOnly === true;

  /** String-safe: take a percentage without ever making the balance a float. */
  const takePercent = (percent) => setAmount(percentOf(balance, percent, decimals));

  const overBalance = compareDecimal(amount || '0', balance) > 0;
  const positive = /[1-9]/.test(amount || '');
  const ready =
    address.trim().length > 0 &&
    positive &&
    !overBalance &&
    blockers.length === 0 &&
    (!needsForfeit || forfeit) &&
    (!whitelistOnly || saved.some((row) => row.address === address));

  const reset = () => {
    setAddress('');
    setAmount('');
    setPassword('');
    setConfirming(false);
  };

  const send = async () => {
    try {
      const result = await submit.mutateAsync({
        coin: currency,
        ...(chain ? { chain } : {}),
        amount,
        wallet: address,
        password,
        forfeitBonus: needsForfeit && forfeit,
      });
      // Cleared the moment it is no longer needed, before anything renders.
      setPassword('');
      setDone(result);
      reset();
      onDone?.();
    } catch (error) {
      // `submit.error` carries it; the panel below renders from that. The
      // password is deliberately kept so the player can correct only it.
      setConfirming(false);
      // A bonus became active since the gate was read: read it again so the forfeit shows.
      if (error?.code === 'BONUS_FORFEIT_REQUIRED') requirements.refetch();
    }
  };

  if (done) {
    return (
      <div className="grid justify-items-center gap-2 rounded-i-md border-[0.8px] border-beerus bg-goku px-6 py-10 text-center">
        <span className="grid size-14 place-items-center rounded-full bg-roshi/15 text-roshi">
          <Icon name="check" size={28} />
        </span>
        <p className="text-sm font-medium text-bulma">Withdrawal requested</p>
        <p className="text-xs leading-relaxed text-trunks">
          {formatBalance(done.amount ?? '0', decimals)} {done.coin ?? currency} is pending
          review. It leaves your balance now and appears in your history.
        </p>
        <button
          type="button"
          onClick={() => setDone(null)}
          className="mt-1 rounded-i-sm bg-beerus px-3 py-1.5 text-xs font-medium text-bulma transition-colors hover:bg-trunks/20"
        >
          Make another
        </button>
      </div>
    );
  }

  return (
    <form
      className="grid gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (!confirming) setConfirming(true);
      }}
    >
      <WithdrawGate req={requirements.data} forfeit={forfeit} onForfeit={setForfeit} disabled={confirming} />

      {(saved.length > 0 || whitelistOnly) && (
        <Field
          label="Saved address"
          hint={whitelistOnly ? 'Only saved addresses are allowed' : undefined}
        >
          <select
            value={saved.some((row) => row.address === address) ? address : ''}
            onChange={(e) => setAddress(e.target.value)}
            disabled={confirming}
            className="h-11 w-full rounded-i-sm border-[0.8px] border-beerus bg-goku px-3 text-sm text-bulma outline-none focus:border-piccolo"
          >
            <option value="">{saved.length ? 'Choose a saved address' : `No saved ${currency} address`}</option>
            {saved.map((row) => (
              <option key={row.id} value={row.address}>
                {`${row.label} · ${row.address.slice(0, 6)}…${row.address.slice(-4)}`}
              </option>
            ))}
          </select>
        </Field>
      )}

      {!whitelistOnly && (
      <Field label={`${currency} address`}>
        <input
          value={address}
          onChange={(e) => setAddress(e.target.value)}
          disabled={confirming}
          spellCheck={false}
          autoComplete="off"
          placeholder={`Destination ${currency} address`}
          className="h-11 w-full rounded-i-sm border-[0.8px] border-beerus bg-goku px-3 font-mono text-xs text-bulma outline-none focus:border-piccolo disabled:text-trunks"
        />
      </Field>
      )}

      <Field
        label="Amount"
        hint={`${formatBalance(balance, decimals)} ${currency} available`}
      >
        <input
          value={amount}
          onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ''))}
          disabled={confirming}
          inputMode="decimal"
          placeholder="0.00"
          className="h-11 w-full rounded-i-sm border-[0.8px] border-beerus bg-goku px-3 text-sm tabular-nums text-bulma outline-none focus:border-piccolo disabled:text-trunks"
        />
        {!confirming && (
          <div className="mt-1.5 flex gap-1.5">
            {[25, 50, 75, 100].map((percent) => (
              <button
                key={percent}
                type="button"
                onClick={() => takePercent(percent)}
                className="flex-1 rounded-i-xs bg-beerus py-1 text-[11px] font-medium text-bulma transition-colors hover:bg-trunks/20"
              >
                {percent === 100 ? 'Max' : `${percent}%`}
              </button>
            ))}
          </div>
        )}
        {overBalance && (
          <p role="alert" className="mt-1.5 text-[11px] text-dodoria">
            That is more than your {currency} balance.
          </p>
        )}
      </Field>

      {confirming && (
        <>
          {/* Shown back before it is sent. An address one character wrong is
              money gone, so the last thing the player reads is the thing that
              is about to happen — not a form they have stopped looking at. */}
          <div className="grid gap-1 rounded-i-md bg-goku px-3 py-2.5 text-xs">
            <Row label="Sending" value={`${formatBalance(amount, decimals)} ${currency}`} />
            {chain && <Row label="Network" value={chain} />}
            <Row label="To" value={address} mono />
          </div>

          <Field label="Account password" hint="Verified before anything moves.">
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password"
              className="h-11 w-full rounded-i-sm border-[0.8px] border-beerus bg-goku px-3 text-sm text-bulma outline-none focus:border-piccolo"
            />
          </Field>
        </>
      )}

      {submit.isError && (
        <p role="alert" className="rounded-i-sm bg-dodoria/10 px-3 py-2 text-xs text-bulma">
          {submit.error?.message || 'The withdrawal was refused.'}
        </p>
      )}

      {confirming ? (
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setConfirming(false)}
            disabled={submit.isPending}
            className="h-11 flex-1 rounded-i-sm bg-beerus text-sm font-medium text-bulma transition-colors hover:bg-trunks/20 disabled:opacity-50"
          >
            Back
          </button>
          <button
            type="button"
            onClick={send}
            // Disabled while in flight: a second click is a second payout.
            disabled={submit.isPending || password.length === 0}
            className="h-11 flex-1 rounded-i-sm bg-piccolo text-sm font-medium text-on-piccolo transition-opacity hover:opacity-90 disabled:opacity-50"
          >
            {submit.isPending ? 'Sending…' : 'Confirm withdrawal'}
          </button>
        </div>
      ) : (
        <button
          type="submit"
          disabled={!ready}
          className="h-11 rounded-i-sm bg-piccolo text-sm font-medium text-on-piccolo transition-opacity hover:opacity-90 disabled:opacity-50"
        >
          Review withdrawal
        </button>
      )}
    </form>
  );
}


const FIAT_INPUT =
  'h-11 w-full rounded-i-sm border-[0.8px] border-beerus bg-goku px-3 text-sm text-bulma outline-none focus:border-piccolo disabled:text-trunks';

function FiatWithdrawForm({ currency, balance, decimals, onDone }) {
  const [method, setMethod] = useState(currency === 'INR' ? 'upi' : 'bank');
  const [holder, setHolder] = useState('');
  const [upiId, setUpiId] = useState('');
  const [bankName, setBankName] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [ifsc, setIfsc] = useState('');
  const [amount, setAmount] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [done, setDone] = useState(false);
  // A saved payout account (`/bank-accounts`) by id, or 'new' for the fields below. The saved
  // formats are Indian (IFSC / UPI), so other fiat coins type their details each time.
  const savedAccounts = useBankAccounts({ enabled: currency === 'INR' });
  const accounts = currency === 'INR' && Array.isArray(savedAccounts.data) ? savedAccounts.data : [];
  const [picked, setPicked] = useState(null);
  const savedId = picked ?? (accounts.find((a) => a.isDefault) ?? accounts[0])?.id ?? 'new';
  const saved = accounts.find((account) => account.id === savedId) ?? null;
  const [keep, setKeep] = useState(true);
  const accountAction = useBankAccountAction();

  const submit = useSubmitFiatWithdrawal();
  const requirements = useWithdrawalRequirements(currency);
  const blockers = requirementLines(requirements.data);
  const needsForfeit = forfeitNotice(requirements.data) !== null;
  const [forfeit, setForfeit] = useState(false);

  const overBalance = compareDecimal(amount || '0', balance) > 0;
  const positive = /[1-9]/.test(amount || '');
  const ready =
    positive && !overBalance && blockers.length === 0 && (!needsForfeit || forfeit) &&
    (saved || fiatDestinationReady({ method, holder, upiId, bankName, accountNumber, ifsc }, currency));
  const typed =
    method === 'upi'
      ? { accountHolderName: holder.trim(), upiId: upiId.trim() }
      : { accountHolderName: holder.trim(), bankName: bankName.trim(), accountNumber: accountNumber.trim(), ifscCode: ifsc.trim().toUpperCase() };
  const details = saved ? { bankAccountId: saved.id } : typed;

  const send = async () => {
    try {
      // Saving is a convenience: a refused save (10 accounts, a bad IFSC) never blocks the payout.
      if (!saved && keep) {
        await accountAction.mutateAsync({ kind: 'add', body: { method, ...typed } }).catch(() => null);
      }
      await submit.mutateAsync({ currency, amount, details, forfeitBonus: needsForfeit && forfeit });
      setDone(true);
      onDone?.();
    } catch (error) {
      setConfirming(false);
      if (error?.code === 'BONUS_FORFEIT_REQUIRED') requirements.refetch();
    }
  };

  if (done) {
    return (
      <div className="grid justify-items-center gap-2 rounded-i-md border-[0.8px] border-beerus bg-goku px-6 py-10 text-center">
        <span className="grid size-14 place-items-center rounded-full bg-roshi/15 text-roshi">
          <Icon name="check" size={28} />
        </span>
        <p className="text-sm font-medium text-bulma">Withdrawal requested</p>
        <p className="text-xs leading-relaxed text-trunks">
          {formatBalance(amount || '0', decimals)} {currency} is pending review. Staff pay it to your account and it appears in your history.
        </p>
      </div>
    );
  }

  return (
    <form
      className="grid gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (ready && !confirming) setConfirming(true);
      }}
    >
      <WithdrawGate req={requirements.data} forfeit={forfeit} onForfeit={setForfeit} disabled={confirming} />

      {accounts.length > 0 && (
        <SavedAccounts
          accounts={accounts}
          value={savedId}
          onChange={setPicked}
          action={accountAction}
          disabled={confirming}
        />
      )}

      {!saved && (
      <>
      {currency === 'INR' && (
        <div role="radiogroup" aria-label="Pay out to" className="grid grid-cols-2 gap-1 rounded-i-sm bg-beerus p-1">
          {[
            ['upi', 'UPI'],
            ['bank', 'Bank account'],
          ].map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={method === id}
              disabled={confirming}
              onClick={() => setMethod(id)}
              className={cn(
                'h-9 rounded-i-xs text-xs font-medium transition-colors',
                method === id ? 'bg-goku text-bulma shadow-sm' : 'text-trunks hover:text-bulma',
              )}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      <Field label="Account holder name">
        <input value={holder} onChange={(e) => setHolder(e.target.value)} disabled={confirming} autoComplete="name" className={FIAT_INPUT} />
      </Field>

      {method === 'upi' ? (
        <Field label="UPI ID" hint={currency === 'INR' && inrFormatError('upiId', upiId)}>
          <input value={upiId} onChange={(e) => setUpiId(e.target.value)} disabled={confirming} placeholder="name@bank" spellCheck={false} autoComplete="off" className={FIAT_INPUT} />
        </Field>
      ) : (
        <>
          <Field label="Bank name">
            <input value={bankName} onChange={(e) => setBankName(e.target.value)} disabled={confirming} className={FIAT_INPUT} />
          </Field>
          <Field label="Account number" hint={currency === 'INR' && inrFormatError('accountNumber', accountNumber)}>
            <input value={accountNumber} onChange={(e) => setAccountNumber(e.target.value.replace(/\s/g, ''))} disabled={confirming} inputMode="numeric" autoComplete="off" className={FIAT_INPUT} />
          </Field>
          <Field label="IFSC code" hint={currency === 'INR' && inrFormatError('ifsc', ifsc)}>
            <input value={ifsc} onChange={(e) => setIfsc(e.target.value)} disabled={confirming} spellCheck={false} autoComplete="off" className={cn(FIAT_INPUT, 'uppercase')} />
          </Field>
        </>
      )}

      {currency === 'INR' && (
        <label className="flex cursor-pointer items-center gap-2 text-xs text-bulma select-none">
          <input
            type="checkbox"
            checked={keep}
            disabled={confirming}
            onChange={(e) => setKeep(e.target.checked)}
            className="size-4 cursor-pointer accent-piccolo"
          />
          Save this account for next time
        </label>
      )}
      </>
      )}

      <Field label="Amount" hint={`${formatBalance(balance, decimals)} ${currency} available`}>
        <input
          value={amount}
          onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ''))}
          disabled={confirming}
          inputMode="decimal"
          placeholder="0.00"
          className={cn(FIAT_INPUT, 'tabular-nums')}
        />
        {overBalance && (
          <p role="alert" className="mt-1.5 text-[11px] text-dodoria">
            That is more than your {currency} balance.
          </p>
        )}
      </Field>

      {confirming && (
        <div className="grid gap-1 rounded-i-md bg-goku px-3 py-2.5 text-xs">
          <Row label="Sending" value={`${formatBalance(amount, decimals)} ${currency}`} />
          <Row label="To" value={saved ? accountLine(saved) : method === 'upi' ? `${holder.trim()} · ${upiId.trim()}` : `${holder.trim()} · ${bankName.trim()} · ${accountNumber.trim()} · ${ifsc.trim().toUpperCase()}`} />
        </div>
      )}

      {submit.isError && (
        <p role="alert" className="rounded-i-sm bg-dodoria/10 px-3 py-2 text-xs text-bulma">
          {submit.error?.message || 'The withdrawal was refused.'}
        </p>
      )}

      {confirming ? (
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setConfirming(false)}
            disabled={submit.isPending}
            className="h-11 flex-1 rounded-i-sm bg-beerus text-sm font-medium text-bulma transition-colors hover:bg-trunks/20 disabled:opacity-50"
          >
            Back
          </button>
          <button
            type="button"
            onClick={send}
            disabled={submit.isPending}
            className="h-11 flex-1 rounded-i-sm bg-piccolo text-sm font-medium text-on-piccolo transition-opacity hover:opacity-90 disabled:opacity-50"
          >
            {submit.isPending ? 'Sending…' : 'Confirm withdrawal'}
          </button>
        </div>
      ) : (
        <button
          type="submit"
          disabled={!ready}
          className="h-11 rounded-i-sm bg-piccolo text-sm font-medium text-on-piccolo transition-opacity hover:opacity-90 disabled:opacity-50"
        >
          Review withdrawal
        </button>
      )}
    </form>
  );
}

/**
 * The automatic payout (F2Pay BANK_INR): straight to the player's bank account, no review. The
 * amount is held on request and refunded by the provider's callback if the payout fails.
 */
function AutoWithdrawForm({ currency, balance, decimals, onDone }) {
  const [holder, setHolder] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [ifsc, setIfsc] = useState('');
  const [amount, setAmount] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [done, setDone] = useState(false);

  const submit = useCreateWithdrawalOrder();
  const requirements = useWithdrawalRequirements(currency);
  const blockers = requirementLines(requirements.data);
  const needsForfeit = forfeitNotice(requirements.data) !== null;
  const [forfeit, setForfeit] = useState(false);

  const overBalance = compareDecimal(amount || '0', balance) > 0;
  const outOfRange = Boolean(amount) && (compareDecimal(amount, AUTO_PAYOUT_MIN) < 0 || compareDecimal(amount, AUTO_PAYOUT_MAX) > 0);
  const ready =
    /[1-9]/.test(amount || '') && !overBalance && !outOfRange && blockers.length === 0 && (!needsForfeit || forfeit) &&
    holder.trim() !== '' && accountNumber.trim() !== '' && ifsc.trim() !== '';
  const details = { account_name: holder.trim(), account_number: accountNumber.trim(), bank_code: ifsc.trim().toUpperCase() };

  const send = async () => {
    try {
      await submit.mutateAsync({ provider: 'f2pay', currency, amount, details, forfeitBonus: needsForfeit && forfeit });
      setDone(true);
      onDone?.();
    } catch (error) {
      setConfirming(false);
      if (error?.code === 'BONUS_FORFEIT_REQUIRED') requirements.refetch();
    }
  };

  if (done) {
    return (
      <div className="grid justify-items-center gap-2 rounded-i-md border-[0.8px] border-beerus bg-goku px-6 py-10 text-center">
        <span className="grid size-14 place-items-center rounded-full bg-roshi/15 text-roshi">
          <Icon name="check" size={28} />
        </span>
        <p className="text-sm font-medium text-bulma">Withdrawal requested</p>
        <p className="text-xs leading-relaxed text-trunks">
          {formatBalance(amount || '0', decimals)} {currency} is on its way to your bank account. If the bank payout fails, the amount comes back to your balance automatically.
        </p>
      </div>
    );
  }

  return (
    <form
      className="grid gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (ready && !confirming) setConfirming(true);
      }}
    >
      <WithdrawGate req={requirements.data} forfeit={forfeit} onForfeit={setForfeit} disabled={confirming} />

      <p className="text-xs text-trunks">
        Paid straight to your bank account, no review. If the payout fails, the amount comes back to your balance automatically.
      </p>

      <Field label="Account holder name">
        <input value={holder} onChange={(e) => setHolder(e.target.value)} disabled={confirming} maxLength={30} autoComplete="name" className={FIAT_INPUT} />
      </Field>
      <Field label="Account number">
        <input value={accountNumber} onChange={(e) => setAccountNumber(e.target.value.replace(/\D/g, ''))} disabled={confirming} maxLength={30} inputMode="numeric" autoComplete="off" className={FIAT_INPUT} />
      </Field>
      <Field label="IFSC code">
        <input value={ifsc} onChange={(e) => setIfsc(e.target.value.toUpperCase())} disabled={confirming} maxLength={11} placeholder="SBIN0001234" spellCheck={false} autoComplete="off" className={cn(FIAT_INPUT, 'uppercase')} />
      </Field>

      <Field label="Amount" hint={`${formatBalance(balance, decimals)} ${currency} available`}>
        <input
          value={amount}
          onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ''))}
          disabled={confirming}
          inputMode="decimal"
          placeholder="0.00"
          className={cn(FIAT_INPUT, 'tabular-nums')}
        />
        <p className={cn('mt-1.5 text-[11px]', outOfRange ? 'text-dodoria' : 'text-trunks')} role={outOfRange ? 'alert' : undefined}>
          Min 100 · Max 30,000 {currency}
        </p>
        {overBalance && (
          <p role="alert" className="mt-1.5 text-[11px] text-dodoria">
            That is more than your {currency} balance.
          </p>
        )}
      </Field>

      {confirming && (
        <div className="grid gap-1 rounded-i-md bg-goku px-3 py-2.5 text-xs">
          <Row label="Sending" value={`${formatBalance(amount, decimals)} ${currency}`} />
          <Row label="To" value={`${details.account_name} · ${details.account_number} · ${details.bank_code}`} />
        </div>
      )}

      {submit.isError && (
        <p role="alert" className="rounded-i-sm bg-dodoria/10 px-3 py-2 text-xs text-bulma">
          {payoutError(submit.error)}
        </p>
      )}

      {confirming ? (
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setConfirming(false)}
            disabled={submit.isPending}
            className="h-11 flex-1 rounded-i-sm bg-beerus text-sm font-medium text-bulma transition-colors hover:bg-trunks/20 disabled:opacity-50"
          >
            Back
          </button>
          <button
            type="button"
            onClick={send}
            disabled={submit.isPending}
            className="h-11 flex-1 rounded-i-sm bg-piccolo text-sm font-medium text-on-piccolo transition-opacity hover:opacity-90 disabled:opacity-50"
          >
            {submit.isPending ? 'Sending…' : 'Confirm withdrawal'}
          </button>
        </div>
      ) : (
        <button
          type="submit"
          disabled={!ready}
          className="h-11 rounded-i-sm bg-piccolo text-sm font-medium text-on-piccolo transition-opacity hover:opacity-90 disabled:opacity-50"
        >
          Review withdrawal
        </button>
      )}
    </form>
  );
}

/**
 * The withdrawal gate both forms share: what still blocks it, what is left of the cap and
 * today's limit, and the bonus forfeit the player must tick when a bonus is still active.
 */
function WithdrawGate({ req, forfeit, onForfeit, disabled }) {
  const blockers = requirementLines(req);
  const limits = limitLines(req);
  const lost = forfeitNotice(req);
  const onlyBonus = req?.ok === false && blockers.length === 0;
  return (
    <>
      {blockers.length > 0 && (
        <ul role="alert" className="grid gap-1 rounded-i-sm bg-krillin/10 px-3 py-2 text-xs text-bulma">
          {blockers.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      )}

      {limits.map((line) => (
        <p key={line} className="text-xs text-trunks">
          {line}
        </p>
      ))}

      {lost !== null && (
        <label className="flex items-start gap-2 rounded-i-sm bg-krillin/10 px-3 py-2 text-xs text-bulma">
          <input
            type="checkbox"
            checked={forfeit}
            onChange={(e) => onForfeit(e.target.checked)}
            disabled={disabled}
            className="mt-0.5 accent-piccolo"
          />
          <span>
            {`I forfeit my active bonus${lost ? ` (${lost})` : ''} with this withdrawal`}
            {onlyBonus ? ' — its wagering is the only thing left to complete' : ''}. The bonus and its winnings are removed.
          </span>
        </label>
      )}
    </>
  );
}

/** A saved account as one line: holder and the masked number or UPI id. */
function accountLine(account) {
  return account.method === 'upi'
    ? `${account.accountHolderName} · ${account.upiId}`
    : `${account.accountHolderName} · ${[account.bankName, account.accountNumberMasked, account.ifscCode].filter(Boolean).join(' · ')}`;
}

/**
 * The saved payout accounts (`/bank-accounts`) as a radio list over the form: pick one, make it
 * the default, remove it, or choose "New account" to type the details (and optionally save them).
 */
function SavedAccounts({ accounts, value, onChange, action, disabled }) {
  return (
    <div role="radiogroup" aria-label="Saved accounts" className="grid gap-1.5">
      <span className="text-xs font-medium text-bulma">Saved accounts</span>
      {accounts.map((account) => (
        <div
          key={account.id}
          className={cn(
            'flex items-center gap-2 rounded-i-sm border-[0.8px] bg-goku px-3 py-2',
            value === account.id ? 'border-piccolo' : 'border-beerus',
          )}
        >
          <button
            type="button"
            role="radio"
            aria-checked={value === account.id}
            disabled={disabled}
            onClick={() => onChange(account.id)}
            className="min-w-0 flex-1 cursor-pointer text-start"
          >
            <span className="block truncate text-xs text-bulma">{accountLine(account)}</span>
            <span className="block text-[11px] text-trunks">
              {account.method === 'upi' ? 'UPI' : 'Bank account'}
              {account.isDefault && ' · Default'}
            </span>
          </button>
          {!account.isDefault && (
            <button
              type="button"
              disabled={disabled || action.isPending}
              onClick={() => action.mutate({ kind: 'default', id: account.id })}
              className="shrink-0 cursor-pointer text-[11px] text-piccolo hover:underline disabled:opacity-50"
            >
              Make default
            </button>
          )}
          <button
            type="button"
            aria-label={`Remove ${accountLine(account)}`}
            disabled={disabled || action.isPending}
            onClick={() => {
              if (value === account.id) onChange('new');
              action.mutate({ kind: 'remove', id: account.id });
            }}
            className="grid size-6 shrink-0 cursor-pointer place-items-center rounded-i-xs text-trunks hover:bg-heles hover:text-bulma disabled:opacity-50"
          >
            <Icon name="close" size={14} />
          </button>
        </div>
      ))}
      <button
        type="button"
        role="radio"
        aria-checked={value === 'new'}
        disabled={disabled}
        onClick={() => onChange('new')}
        className={cn(
          'h-9 cursor-pointer rounded-i-sm border-[0.8px] bg-goku px-3 text-start text-xs text-bulma',
          value === 'new' ? 'border-piccolo' : 'border-beerus',
        )}
      >
        New account
      </button>
      {action.isError && (
        <p role="alert" className="text-[11px] text-dodoria">
          {action.error?.message || 'That change was refused.'}
        </p>
      )}
    </div>
  );
}

function Field({ label, hint, children }) {
  return (
    <label className="grid gap-1.5">
      <span className="flex items-baseline justify-between gap-2">
        <span className="text-xs font-medium text-bulma">{label}</span>
        {hint && <span className="text-[11px] text-trunks">{hint}</span>}
      </span>
      {children}
    </label>
  );
}

function Row({ label, value, mono = false }) {
  return (
    <span className="flex items-baseline justify-between gap-3">
      <span className="shrink-0 text-trunks">{label}</span>
      <span className={cn('min-w-0 text-end break-all text-bulma', mono && 'font-mono text-[11px]')}>
        {value}
      </span>
    </span>
  );
}

/**
 * The state a surface is in when the screen is built and the transport is not.
 * Deliberately plain — a dashed box says "nothing here yet" without pretending
 * to be a disabled version of something that works.
 */
function Waiting({ icon, title, body }) {
  return (
    <div className="grid justify-items-center gap-2 rounded-i-md border border-dashed border-beerus bg-goku px-6 py-10 text-center">
      <span className="grid size-14 place-items-center rounded-full bg-gohan text-trunks">
        <Icon name={icon} size={28} />
      </span>
      <p className="text-sm font-medium text-bulma">{title}</p>
      <p className="text-xs leading-relaxed text-trunks">{body}</p>
    </div>
  );
}
