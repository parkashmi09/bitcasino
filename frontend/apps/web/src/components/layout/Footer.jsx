import { useId, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { LanguageSelect } from '@/components/ui/LanguageSelect';
import { useLanguageLabel } from '@/lib/i18n';
import { Icon } from '@/components/ui/Icon';
import { cn } from '@/lib/cn';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { useSiteConfig } from '@/queries';
import { CURRENCY_ORDER } from '@/data/currencies';
import { useGates } from '@/hooks/useGates';
import { OPERATOR_NOTICE, SITE_NAME } from '@/lib/site';
import { brandName } from '@/lib/branding';
import { useBranding } from '@/queries/siteConfig';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { ENDPOINTS } from '@/lib/endpoints';
import { queryKeys } from '@/queries/keys';

/**
 * Fat footer, laid out to the reference site's measurements.
 *
 * Three bands separated by hairlines: an about/links/locale grid, a
 * payment + social + licence row, and an awards strip.
 *
 * The link columns are accordions below `2xl` (1536px) and plain columns at
 * and above it — the same switch the reference makes. Collapsed height is
 * `h-11` (44px), which is exactly `p-3` top + a 20px heading line + `p-3`
 * bottom, so the heading sits flush and everything under it is clipped.
 */

const ABOUT_PARAGRAPHS = [
  OPERATOR_NOTICE,
  'In order to register for this website, the user is required to accept the General Terms and Conditions . In the event the General Terms and Conditions are updated, existing users may choose to discontinue using the products and services before the said update shall become effective, which is a minimum of two weeks after it has been announced.',
  'Play responsibly - GamCare, Keep It Fun, Gambling Therapy.',
];

const LINK_COLUMNS = [
  {
    heading: 'Games',
    links: [
      { label: 'Slots', to: '/categories/video-slots' },
      { label: 'Roulette', to: '/categories/roulette' },
      { label: 'Live Baccarat', to: '/categories/baccarat' },
      { label: 'Blackjack', to: '/categories/blackjack' },
      { label: 'Live Casino', to: '/categories/live-casino' },
      // No video-poker category exists; those titles are filed under table games.
      { label: 'Video Poker', to: '/categories/table-games' },
      { label: 'Live Poker', to: '/categories/live-casino' },
      { label: 'Live Game Shows', to: '/categories/game-shows' },
      // `/sports` is gated (lib/gates.js): the exchange, the sportsbook, or the exchange beside `/sports/book`.
      { label: 'Sports', to: '/sports' },
      { label: 'All providers', to: '/providers' },
    ],
  },
  {
    heading: 'About',
    links: [
      { label: 'Loyalty Club', to: '/help-center/help-loyalty' },
      { label: 'Rewards', to: '/help-center/help-your-bonuses' },
      { label: 'Blog', to: '/blog' },
      { label: 'Affiliates', to: '/affiliates' },
      { label: 'Help Centre', to: '/help-center' },
      { label: 'Gaming License', to: '/help-center/our-license' },
    ],
  },
  {
    heading: 'Info',
    links: [
      { label: 'General terms and conditions', to: '/help-center/terms-and-conditions' },
      { label: 'Responsible gaming', to: '/help-center/responsible-gaming' },
      { label: 'Self-exclusion', to: '/help-center/self-exclusion' },
      { label: 'Dispute resolution', to: '/help-center/dispute-resolution' },
      { label: 'AML policy', to: '/help-center/aml' },
      { label: 'Fairness and RNG testing methods', to: '/help-center/provably-fair' },
      { label: 'Are the Games Provably Fair', to: '/help-center/help-getting-started/are-the-games-provably-fair--' },
      { label: 'KYC policies', to: '/help-center/help-getting-started/bitcasino-verification-kyc-faq' },
      { label: 'Account, pay-outs and rewards', to: '/help-center/reward-terms' },
      { label: 'Affiliate terms and conditions', to: '/help-center/help-terms-and-conditions/affiliate-terms' },
      { label: 'Privacy policy', to: '/help-center/privacy-policy' },
      { label: 'Benefits of Bitcoin', to: '/bitcoin-breakdown' },
    ],
  },
];


/**
 * The payment marks, keyed by the platform's own currency ticker.
 *
 * ═════════════════════════════════════════════════════════════════════════
 * WHICH OF THESE SHOWS IS THE OPERATOR'S DECISION, NOT THIS FILE'S.
 *
 * `GET /admin/site-config/public` carries a per-currency flag, and
 * `adapters/siteConfig.js` intersects it with the wallet's own
 * `SUPPORTED_CURRENCIES` allow-list. A footer advertising a coin the site has
 * switched off is an invitation to send money it cannot receive — which for a
 * deposit rail is not a cosmetic error.
 *
 * So the artwork lives here, keyed by ticker, and the ORDER and the SELECTION
 * come from the config. `TON` and `MATIC` have art and no ticker in
 * `SUPPORTED_CURRENCIES`, so they simply never resolve; a currency the
 * platform enables with no art here is dropped rather than drawn as a broken
 * image. Both directions fail quietly and visibly, which is the right way
 * round for a strip of logos.
 * ═════════════════════════════════════════════════════════════════════════
 */
const PAYMENT_MARKS = {
  USDT: { name: 'tether', src: '/images/footer/crypto/usdt.png' },
  USDC: { name: 'usdc', src: '/images/footer/crypto/usdc.png' },
  TRX: { name: 'tron', src: '/images/footer/crypto/trx.png' },
  ETH: { name: 'eth', src: '/images/footer/crypto/eth.png' },
  MATIC: { name: 'matic', src: '/images/footer/crypto/matic.png' },
  BTC: { name: 'btc', src: '/images/footer/crypto/btc.png' },
  BNB: { name: 'bnb', src: '/images/footer/crypto/bnb.svg' },
  XRP: { name: 'xrp', src: '/images/footer/crypto/xrp.png' },
  DOGE: { name: 'doge', src: '/images/footer/crypto/doge.svg' },
  ADA: { name: 'ada', src: '/images/footer/crypto/ada.svg' },
  LTC: { name: 'ltc', src: '/images/footer/crypto/ltc.png' },
};

/**
 * What renders before the config lands, and if it never does.
 *
 * `adapters/siteConfig.js` defaults every flag ON for an absent config row,
 * so this matches what a fully-enabled deployment shows and first paint does
 * not flicker a shorter strip into a longer one.
 */
const DEFAULT_PAYMENT_METHODS = Object.values(PAYMENT_MARKS);

const SOCIAL_LINKS = [
  { name: 'telegram', src: '/images/footer/social/telegram.png' },
  { name: 'youtube', src: '/images/footer/social/youtube.png' },
  { name: 'bitcointalk', src: '/images/footer/social/bitcointalk.png' },
  { name: 'twitter', src: '/images/footer/social/x.svg' },
  { name: 'tiktok', src: '/images/footer/social/tiktok.svg' },
];

const AWARDS = [
  { alt: 'EGR award 2020', src: '/images/footer/awards/crm-award-2020.png' },
  { alt: 'EGR award 2020', src: '/images/footer/awards/sm-award-2020.png' },
  { alt: 'EGR award 2021', src: '/images/footer/awards/egr-award-2021.png' },
  { alt: 'EGR award 2022', src: '/images/footer/awards/innovation-2022.png' },
  { alt: 'EGR award 2023', src: '/images/footer/awards/crypto-operator-2023.png' },
];

/** The breakpoint at which the link accordions unfold into plain columns. */
const UNFOLD_AT = '(min-width: 1536px)';

const COLLAPSED_HEIGHT = 44; // h-11 — p-3 + one 20px heading line + p-3
const HEADING_MARGIN = 16; // mb-4 below the heading, clipped while collapsed

function LinkColumn({ heading, links, wide }) {
  const gates = useGates();
  const [open, setOpen] = useState(false);
  const [openHeight, setOpenHeight] = useState(0);
  const bodyRef = useRef(null);
  const bodyId = useId();

  const toggle = () => {
    if (!open && bodyRef.current) {
      setOpenHeight(COLLAPSED_HEIGHT + HEADING_MARGIN + bodyRef.current.offsetHeight);
    }
    setOpen((value) => !value);
  };

  // Above 2xl the column is `h-full`; below it we drive the height so the
  // open/close transition has something to interpolate.
  const height = wide ? undefined : open ? openHeight : COLLAPSED_HEIGHT;

  return (
    <div
      style={{ height }}
      className="relative grid h-11 content-start overflow-hidden rounded-md bg-gohan p-3 transition-[height] duration-200 ease-in-out 2xl:h-full 2xl:rounded-none 2xl:bg-transparent 2xl:p-0"
    >
      <button
        type="button"
        onClick={toggle}
        aria-expanded={wide ? undefined : open}
        aria-controls={wide ? undefined : bodyId}
        className="mb-4 grid cursor-pointer grid-cols-[1fr_auto] items-center text-start 2xl:pointer-events-none 2xl:cursor-default"
      >
        <h2 className="font-primary text-sm font-normal leading-5 text-bulma">{heading}</h2>
        <Icon
          name="chevron-down"
          size={20}
          className={cn(
            'text-bulma transition-transform duration-200 2xl:hidden',
            open && 'rotate-180',
          )}
        />
      </button>

      <div id={bodyId} ref={bodyRef}>
        <nav aria-label={heading} className="grid justify-start gap-4">
          {links.filter((link) => gates.routeOn(link.to)).map((link) => (
            <Link
              key={link.label}
              to={link.to}
              className="text-xs leading-4 text-bulma no-underline transition-colors hover:text-piccolo"
            >
              {link.label}
            </Link>
          ))}
        </nav>
      </div>
    </div>
  );
}

/** Heading shared by the payment / social / licence / awards blocks. */
function BandHeading({ children }) {
  return (
    <h2 className="font-primary text-sm font-normal leading-5 text-bulma">{children}</h2>
  );
}

/** 40px square mark used for both payment methods and social links. Plain images: none has a page to open. */
function MarkRow({ items }) {
  return (
    <div className="flex flex-wrap gap-1">
      {items.map((item) => (
        <img
          key={item.name}
          src={item.src}
          alt={item.name}
          width={40}
          height={40}
          loading="lazy"
          decoding="async"
          className="block h-10 w-auto"
        />
      ))}
    </div>
  );
}

function FooterLanguage() {
  const { show } = useLanguageLabel();
  if (!show) return null;
  return (
    <div className="grid w-max gap-2 justify-self-center">
      <span className="relative block w-full">
        <label htmlFor="footer-language" className="sr-only">
          Language
        </label>
        <LanguageSelect
          id="footer-language"
          className="relative z-2 m-0 block h-10 w-full max-w-full cursor-pointer appearance-none rounded-md bg-goku px-4 pe-10 text-base leading-10 text-trunks shadow-[inset_0_0_0_1px_var(--color-beerus)] transition-shadow focus:outline-none"
        />
        <Icon
          name="chevron-down"
          size={20}
          strokeWidth={1.5}
          className="pointer-events-none absolute top-1/2 end-3 z-3 -translate-y-1/2 text-bulma"
        />
      </span>
    </div>
  );
}

/**
 * "N online" (`GET /user/presence`, public, a count with no identities). The backend pushes no
 * presence event, so it is re-read every 30 s. Hidden until it answers, on a failure, and on
 * `available: false` (no socket server: unknown, not zero).
 */
function OnlineCount() {
  const { data } = useQuery({
    queryKey: queryKeys.site.presence(),
    queryFn: ({ signal }) => api(ENDPOINTS.presence, { auth: false, signal }),
    staleTime: 30 * 1000,
    refetchInterval: 30 * 1000,
    retry: false,
  });
  if (!data?.available) return null;
  const count = Number(data.connections).toLocaleString('en-US');
  return (
    <p className="mt-5 flex items-center gap-2 text-sm leading-5 text-bulma" aria-label={`${count} online`}>
      <span aria-hidden="true" className="size-2 rounded-full bg-roshi" />
      <span className="tabular-nums">{count}</span> online
    </p>
  );
}

export function Footer() {
  const wide = useMediaQuery(UNFOLD_AT);
  const name = brandName(useBranding());
  const { agentPlayer } = useGates();

  /**
   * The marks to show, from the operator's own currency flags.
   *
   * `enabledCurrencies` filters `CURRENCY_ORDER` — the wallet's allow-list, in
   * the deployment's own preference order — by the site config's per-currency
   * flag, so the strip advertises exactly what this site can receive. A
   * currency with no artwork here is dropped rather than drawn broken.
   *
   * Falls back to the full set while the config is in flight, which is what an
   * unconfigured deployment resolves to anyway — so nothing flickers.
   */
  const { config, isPending: configPending } = useSiteConfig();

  const paymentMethods = configPending
    ? DEFAULT_PAYMENT_METHODS
    : config
        .enabledCurrencies(CURRENCY_ORDER)
        .map((code) => PAYMENT_MARKS[code])
        .filter(Boolean);

  return (
    // Negative margins cancel `main`'s padding so the footer supplies its own,
    // exactly as it does on the reference site: 20px below md, 32px above.
    <footer className="-mx-4 px-5 md:-mx-8 md:px-8">
      <div className="m-auto flex max-w-[99rem] py-6">
        <div className="mx-auto my-0 grid w-full gap-4 pt-0 pb-20 md:max-w-[97.5rem] md:pb-10 xl:w-full xl:max-w-[97rem] xl:pb-16">
          {/* About / links / locale */}
          <div className="grid gap-6 xl:grid-cols-[13.75rem_1fr_auto] xl:items-start xl:justify-between 2xl:gap-16">
            <div className="text-bulma">
              <h2 className="font-primary text-sm font-normal leading-5 text-bulma">
                About {name}
              </h2>
              {ABOUT_PARAGRAPHS.map((paragraph, index) => (
                <p key={paragraph.slice(0, 24)} className={cn('m-0 text-sm leading-5', index > 0 && 'mt-5')}>
                  {paragraph.replaceAll(SITE_NAME, name)}
                </p>
              ))}
              <OnlineCount />
            </div>

            <div className="grid items-start gap-1 2xl:grid-flow-col 2xl:gap-3">
              {LINK_COLUMNS.map((column) => (
                <LinkColumn
                  key={column.heading}
                  heading={column.heading}
                  links={column.links}
                  wide={wide}
                />
              ))}
            </div>

            <FooterLanguage />
          </div>

          <hr className="h-px border-0 bg-beerus" />

          {/* Payment methods / social / licences */}
          <div className="flex flex-col gap-4 lg:flex-row lg:justify-between">
            {!agentPlayer && (
              <>
                <div className="flex flex-col gap-4">
                  <BandHeading>Payment methods</BandHeading>
                  <MarkRow items={paymentMethods} />
                </div>

                <div className="flex flex-col gap-4">
                  <BandHeading>Follow us</BandHeading>
                  <MarkRow items={SOCIAL_LINKS} />
                </div>
              </>
            )}

            <div className="flex flex-col gap-4">
              <BandHeading>Licenses</BandHeading>
              <div className="flex flex-wrap items-center gap-4 text-bulma">
                <div className="flex flex-wrap items-center gap-4">
                  <img
                    src="/images/footer/licenses/cga.svg"
                    alt="CGA Verified Certificate Seal"
                    width={62}
                    height={39}
                    loading="lazy"
                    decoding="async"
                    className="block h-[39px] w-auto"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-4">
                  <svg
                    width="32"
                    height="16"
                    viewBox="0 0 32 16"
                    role="img"
                    aria-label="18 plus"
                    className="shrink-0"
                  >
                    <text
                      x="0"
                      y="14"
                      fontFamily="var(--font-primary)"
                      fontSize="16"
                      fontWeight="700"
                      fill="currentColor"
                    >
                      18+
                    </text>
                  </svg>
                  <svg width="72" height="18" viewBox="0 0 72 18" role="img" aria-label="Hub88">
                    <text
                      x="0"
                      y="15"
                      fontFamily="var(--font-primary)"
                      fontSize="18"
                      fontWeight="700"
                      fill="#00A9CE"
                    >
                      H
                    </text>
                    <text
                      x="12"
                      y="15"
                      fontFamily="var(--font-primary)"
                      fontSize="18"
                      fontWeight="700"
                      fill="#0F1724"
                    >
                      ub
                    </text>
                    <text
                      x="35"
                      y="15"
                      fontFamily="var(--font-primary)"
                      fontSize="18"
                      fontWeight="700"
                      fill="#2E9BD6"
                    >
                      88
                    </text>
                  </svg>
                </div>
              </div>
            </div>
          </div>

          {/* Awards */}
          <div className="flex flex-col gap-4">
            <hr className="h-px border-0 bg-beerus" />
            <div className="flex flex-col gap-4">
              <BandHeading>Awards</BandHeading>
              <div className="flex flex-wrap gap-1">
                {AWARDS.map((award) => (
                  <img
                    key={award.src}
                    src={award.src}
                    alt={award.alt}
                    width={120}
                    height={40}
                    loading="lazy"
                    decoding="async"
                    className="inline-block h-10 w-auto"
                  />
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </footer>
  );
}
