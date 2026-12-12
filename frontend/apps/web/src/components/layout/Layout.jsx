import { Suspense, useEffect, useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { Header } from './Header';
import { Footer } from './Footer';
import { Sidebar, MobileSidebar } from './Sidebar';
import { SearchDialog } from './SearchDialog';
import { DepositDialog } from './DepositDialog';
import { OperatorNotice } from './OperatorNotice';
import { RouteErrorBoundary } from './ErrorBoundary';
import { MobileBottomNav } from './MobileBottomNav';
import { useRecentlyPlayed } from '@/hooks/useRecentlyPlayed';
import { useFavourites } from '@/hooks/useFavourites';
import { RouteGate, useGates } from '@/hooks/useGates';
import { useAuth } from '@/auth/AuthProvider';
import { toast } from '@/lib/toast';
import { ForcedPasswordChange } from '@/pages/Security';
import { RequirePhone } from '@/components/account/PhoneDialog';
import { useVipRankUps } from '@/queries/rewards';

export function Layout() {
  const [menuOpen, setMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [depositOpen, setDepositOpen] = useState(false);
  const [railCollapsed, setRailCollapsed] = useState(false);
  const { pathname } = useLocation();
  const { status, user } = useAuth();
  const gates = useGates();
  // Rank-up rewards pay without a claim button, as on hash. Waits for `/auth/me`'s capabilities.
  useVipRankUps({
    enabled: status === 'authenticated' && gates.ready && gates.on('vip') && !gates.demo && Boolean(user?.capabilities?.promotions),
  });

  // The wallet is a signed-in surface: when the session ends (sign-out, or a refresh the server
  // refused) close it and say why, rather than leave it open on 401s.
  useEffect(() => {
    if (status !== 'anonymous' || !depositOpen) return;
    setDepositOpen(false);
    toast.info('Your session ended. Log in again to use your wallet.', { title: 'Signed out' });
  }, [status, depositOpen]);

  /**
   * The badge on the sidebar's `Recents` chip.
   *
   * Fetched here rather than inside the sidebar because `SidebarNav` renders
   * in two places: the desktop column, which stays in the tree at every width
   * (`hidden md:flex`, so it is mounted even on a phone), and the mobile sheet
   * whenever that is open. A hook call down there would be two requests per
   * page load for every signed-in visitor who opened the menu. One call up
   * here feeds both.
   *
   * `null` until the list actually arrives, which is what leaves the disc
   * empty rather than flashing a `0` that is about to become a 7. The hook
   * answers `idle` with an empty list for a signed-out visitor, but the row
   * itself does not render then either.
   */
  const { games, status: recentsStatus } = useRecentlyPlayed();
  const recentsCount = recentsStatus === 'ready' ? games.length : null;

  /**
   * The badge on the sidebar's favourites star. Unlike `recentsCount` this
   * needs no request — `useFavourites` reads the device and answers `0` rather
   * than `null` for a player with none — but it is subscribed here for the same
   * reason: `SidebarNav` is mounted twice, and one store read up here feeds
   * both the desktop column and the mobile sheet.
   */
  const { count: favouritesCount } = useFavourites();

  // Close the slide-over on navigation and lock scroll while it is open.
  useEffect(() => setMenuOpen(false), [pathname]);

  useEffect(() => {
    document.body.style.overflow = menuOpen ? 'hidden' : '';
    return () => {
      document.body.style.overflow = '';
    };
  }, [menuOpen]);

  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && setMenuOpen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className="min-h-dvh bg-goku">
      {/* No skip link. It is the first focusable thing in the document, so it
          takes the first Tab after every load and route change and paints
          itself over the brand — and the reference does not ship one. `main`
          keeps its id, so `#main` still works as a target. */}
      <MobileSidebar
        open={menuOpen}
        onClose={() => setMenuOpen(false)}
        recentsCount={recentsCount}
        favouritesCount={favouritesCount}
      />

      {/* Search is a dialog over the current page, not a route — the reference
          has no `/search`, and the field in the header opens this instead. */}
      <SearchDialog open={searchOpen} onClose={() => setSearchOpen(false)} />

      {/* `onOpenMenu` toggles rather than opens. The sheet it controls has no
          scrim and no close button — as on the reference — so this tab is the
          way back out of it as well as the way in. */}
      <MobileBottomNav
        onOpenSearch={() => setSearchOpen(true)}
        onOpenMenu={() => setMenuOpen((open) => !open)}
        onNavigate={() => setMenuOpen(false)}
        menuOpen={menuOpen}
      />

      {/* The header's Deposit button. Mounted only while it is open — unlike
          the search dialog it reads the wallet, and an always-mounted copy
          would fetch balances on every page load for a drawer nobody opened. */}
      {depositOpen && <DepositDialog open onClose={() => setDepositOpen(false)} />}

      {/* The operator's live banner. Always mounted, unlike the drawers: it is
          a PUSH with nothing to poll and nowhere to replay from, so a listener
          attached only while some panel is open would miss the notice
          entirely rather than showing it late. */}
      <OperatorNotice />

      {/* The sidebar is a full-height column that owns the brand, and the
          header starts to the right of it — the reference's shape, not a
          full-width bar with the nav hanging below it. */}
      <div className="mx-auto flex max-w-[1600px] overflow-x-clip">
        <Sidebar
          collapsed={railCollapsed}
          onToggle={() => setRailCollapsed((collapsed) => !collapsed)}
          recentsCount={recentsCount}
          favouritesCount={favouritesCount}
        />

        <div className="flex min-w-0 flex-1 flex-col">
          <Header
            onOpenSearch={() => setSearchOpen(true)}
            onOpenDeposit={() => setDepositOpen(true)}
          />
          {/* `md:pt-10` is the reference's gap between the header and the first
              block — it has none below `md`. No bottom padding: the footer is
              always last here and carries its own.

              `flex flex-col gap-8` is the reference's own content column, and
              the 32px it puts between EVERY section is the only thing spacing
              them. Sections therefore carry no trailing padding of their own —
              `Rail` had `pb-6`, `ThemeRail` `py-4` and `TrustSection` `mb-6`,
              which spaced the rails from each other but left the banner butted
              straight against the first rail's heading, since the banner had
              none. One gap on the parent cannot have that hole in it. */}
          <main
            id="main"
            className="flex min-w-0 flex-1 flex-col gap-8 px-4 pb-20 md:ps-8 md:pe-8 md:pt-10 md:pb-0"
          >
            {/* The boundary wraps the PAGE, not the shell.

                A component that throws while rendering takes its whole
                React tree down with it, and the shell around this outlet
                is the header carrying the balance and the deposit button.
                Scoped here, a page that throws leaves the player somewhere
                they can navigate out of; scoped at the root, it would
                leave them a white document.

                It does NOT catch failed requests — those are states, drawn
                by `QueryState` beside a page that still works. See the
                note in `ErrorBoundary.jsx`. */}
            <RouteErrorBoundary>
              <RouteGate>
                {/* Pages are lazy chunks (App.jsx): the shell stays while the first one loads. */}
                <Suspense fallback={null}>
                  <Outlet />
                </Suspense>
              </RouteGate>
            </RouteErrorBoundary>
            <Footer />
          </main>
          <ForcedPasswordChange />
          <RequirePhone />
        </div>
      </div>
    </div>
  );
}
