import { Suspense, lazy } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useParams } from 'react-router-dom';
import { Layout } from '@/components/layout/Layout';
import { Home } from '@/pages/Home';
import { NotFound } from '@/pages/NotFound';
import { ScrollToTop } from '@/components/layout/ScrollToTop';
import { RouteProgress } from '@/components/layout/RouteProgress';
import { useDeferredLocation } from '@/hooks/useDeferredLocation';
import { AuthProvider } from '@/auth/AuthProvider';
import { RedirectIfAuthenticated, RequireAuth } from '@/auth/guards';
import { GatesProvider } from '@/hooks/useGates';
import { Toaster } from '@/components/ui/Toaster';
import { IdleLogout } from '@/components/layout/IdleLogout';
import CookieConsent from '@/components/cookieConsent/CookieConsent';
import { PushPrompt } from '@/components/layout/PushPrompt';
import { RegionNotice } from '@/components/layout/RegionNotice';
import { AGENT_AUTH_CLOSED, AGENT_BASE, AGENT_SITE } from '@/lib/agentBase';

/* Route code-splitting: every page but the home page and the 404 is its own chunk, fetched on first
   visit. `useDeferredLocation` swaps routes in a transition, so the current page stays up while one loads. */
const page = (load, name) => lazy(() => load().then((m) => ({ default: m[name] })));
const Category = page(() => import('@/pages/Category'), 'Category');
const OriginalsPage = page(() => import('@/components/sections/OriginalsRail'), 'OriginalsPage');
const Recent = page(() => import('@/pages/Recent'), 'Recent');
const Favourites = page(() => import('@/pages/Favourites'), 'Favourites');
const Providers = page(() => import('@/pages/Providers'), 'Providers');
const Provider = page(() => import('@/pages/Provider'), 'Provider');
const Play = page(() => import('@/pages/Play'), 'Play');
const Sports = page(() => import('@/pages/Sports'), 'Sports');
const Login = page(() => import('@/pages/Login'), 'Login');
const GoogleLogin = page(() => import('@/pages/GoogleLogin'), 'GoogleLogin');
const SignUp = page(() => import('@/pages/SignUp'), 'SignUp');
const ForgotPassword = page(() => import('@/pages/ForgotPassword'), 'ForgotPassword');
const ProfileLayout = page(() => import('@/pages/ProfileLayout'), 'ProfileLayout');
const Notifications = page(() => import('@/pages/Notifications'), 'Notifications');
const Rewards = page(() => import('@/pages/Rewards'), 'Rewards');
const Account = page(() => import('@/pages/Account'), 'Account');
const Boosts = page(() => import('@/pages/Boosts'), 'Boosts');
const Security = page(() => import('@/pages/Security'), 'Security');
const Refer = page(() => import('@/pages/Refer'), 'Refer');
const Loyalty = page(() => import('@/pages/Loyalty'), 'Loyalty');
const Settings = page(() => import('@/pages/Settings'), 'Settings');
const Transactions = page(() => import('@/pages/Transactions'), 'Transactions');
const Blog = page(() => import('@/pages/Blog'), 'Blog');
const BlogPost = page(() => import('@/pages/BlogPost'), 'BlogPost');
const Promotions = page(() => import('@/pages/Promotions'), 'Promotions');
const Participations = page(() => import('@/pages/Participations'), 'Participations');
const League = page(() => import('@/pages/League'), 'League');
const PromotionDetail = page(() => import('@/pages/PromotionDetail'), 'PromotionDetail');
const WeeklyRakeback = page(() => import('@/pages/WeeklyRakeback'), 'WeeklyRakeback');
const SpinWheel = page(() => import('@/pages/SpinWheel'), 'SpinWheel');
const Raffle = page(() => import('@/pages/Raffle'), 'Raffle');
const Medals = page(() => import('@/pages/Medals'), 'Medals');
const Vip = page(() => import('@/pages/Vip'), 'Vip');
const Tournaments = page(() => import('@/pages/Tournaments'), 'Tournaments');
const TournamentList = page(() => import('@/pages/TournamentList'), 'TournamentList');
const TermsAndConditions = page(() => import('@/pages/TermsAndConditions'), 'TermsAndConditions');
const ResponsibleGaming = page(() => import('@/pages/ResponsibleGaming'), 'ResponsibleGaming');
const SelfExclusion = page(() => import('@/pages/SelfExclusion'), 'SelfExclusion');
const DisputeResolution = page(() => import('@/pages/DisputeResolution'), 'DisputeResolution');
const AmlPolicy = page(() => import('@/pages/AmlPolicy'), 'AmlPolicy');
const ProvablyFair = page(() => import('@/pages/ProvablyFair'), 'ProvablyFair');
const RewardTerms = page(() => import('@/pages/RewardTerms'), 'RewardTerms');
const PrivacyPolicy = page(() => import('@/pages/PrivacyPolicy'), 'PrivacyPolicy');
const BitcoinBreakdown = page(() => import('@/pages/BitcoinBreakdown'), 'BitcoinBreakdown');
const HelpCenter = page(() => import('@/pages/HelpCenter'), 'HelpCenter');
const HelpCategory = page(() => import('@/pages/HelpCategory'), 'HelpCategory');
const HelpArticle = page(() => import('@/pages/HelpArticle'), 'HelpArticle');
const OurLicense = page(() => import('@/pages/OurLicense'), 'OurLicense');

/**
 * `AuthProvider` sits inside the router rather than around it, for one reason:
 * every screen that reads the session is a route, and the provider's own
 * bootstrap — exchange the stored refresh token, then read `/me` — is what the
 * guards below wait on. Outside the router it would work identically and be one
 * more thing to reason about; inside, the session and the routes have the same
 * lifetime.
 */
/**
 * `/ref/:code` — a redirect, not a page.
 *
 * `replace` so the back button leaves the site rather than bouncing the
 * visitor between the referral URL and the form it forwards to.
 * `encodeURIComponent` because the code arrives from a URL somebody else
 * pasted, and it is about to become a query parameter.
 */
function ReferralLanding() {
  const { code } = useParams();
  return <Navigate to={`/register?ref=${encodeURIComponent(code ?? '')}`} replace />;
}

/**
 * The route tree, drawn from a deferred location.
 *
 * A synchronous SPA commits the destination the same frame a link is clicked,
 * so without help the page would paint under a loading bar that is only just
 * starting — the bar trailing a page that was already there. `Routes`
 * therefore renders `useDeferredLocation()` instead of the router's own: the
 * current page stays on screen while the bar runs to completion, and the
 * destination commits and paints exactly when the bar unmounts. `RouteProgress`
 * is outside `Routes` on purpose, so it still reads the real location and
 * starts the moment the click lands.
 */
function AppRoutes() {
  const display = useDeferredLocation();

  return (
    <>
      {/* Route-change loading bar. Outside Routes on purpose: the reference
          shows it on every internal navigation, auth screens included. */}
      <RouteProgress />
      {/* Follows the drawn page, not the URL: resetting at the click would jump the old page to the top. */}
      <ScrollToTop pathname={display.pathname} />
      <Suspense fallback={null}>
      <Routes location={display}>
          {/* Outside `Layout` on purpose: the reference drops the whole app
              shell on these two and splits the viewport instead.

              Both are wrapped: there is nothing to sign into when already
              signed in, and landing on a login form with a live session reads
              as the session having been lost. */}
          <Route
            path="login"
            element={
              <RedirectIfAuthenticated>
                <Login />
              </RedirectIfAuthenticated>
            }
          />
          {/* /agent has no sign-up, referral or password recovery: those pages are not mounted there. */}
          {AGENT_SITE ? AGENT_AUTH_CLOSED.map((path) => (
            <Route key={path} path={path} element={<Navigate to="/login" replace />} />
          )) : (
          <>
          {/* Google's return trip (`lib/googleAuth.js`). Not guarded: it signs the visitor in itself. */}
          <Route path="login/google" element={<GoogleLogin />} />
          <Route
            path="register"
            element={
              <RedirectIfAuthenticated>
                <SignUp />
              </RedirectIfAuthenticated>
            }
          />
          {/* Destinations the auth panels link out to. None of these screens is
              built yet, so they stub back rather than 404. */}
          {/* What the refer page's invite link points at. The reference's
              own link is `/ref/<code>`, and this keeps that shape while
              landing on the form that can use it: `SignUp` already reads
              `?ref=` and resolves it against
              `GET /profile/verify-referral/:code`. Outside `Layout` and
              outside the auth guards, because the whole point of the link is
              that a stranger opens it. */}
          <Route path="ref/:code" element={<ReferralLanding />} />
          {/* The backend hands out `/referal/<code>` (referrerResolver.js, admin players). */}
          <Route path="referal/:code" element={<ReferralLanding />} />
          {/* Password recovery. It WAS `<Navigate to="/login" />` — the link
              in the login panel's own footer sent a locked-out player back to
              the panel they had just failed at, which is to say the site had
              no account recovery at all.

              Behind `RedirectIfAuthenticated` like the other two auth
              screens: somebody already signed in who wants a new password
              wants `/profile/security`, which asks for the current one and
              needs no email round trip. */}
          <Route
            path="forgot-password"
            element={
              <RedirectIfAuthenticated>
                <ForgotPassword />
              </RedirectIfAuthenticated>
            }
          />
          {/* The link in the reset email (`auth.service` forgotPassword): `?token=` opens the new-password step. */}
          <Route path="reset-password" element={<ForgotPassword key="reset" />} />
          </>
          )}
          <Route path="terms" element={<Navigate to="/help-center/terms-and-conditions" replace />} />
          <Route path="privacy" element={<Navigate to="/help-center/privacy-policy" replace />} />

          <Route element={<Layout />}>
            <Route index element={<Home />} />
            {/* `mode` is explicit because `live-casino` and `crash` are BOTH a
                category and one of the platform's five curated collections,
                and they list different games — the collection is a row an
                operator picked, the category is every game of that type.
                Inferring from the slug would make one of these two routes
                permanently unreachable. */}
            <Route path="categories/originals" element={<OriginalsPage />} />
            <Route path="categories/:slug" element={<Category mode="category" />} />
            {/* Before the collection route in source order for readability
                only — React Router ranks a static segment above a dynamic one
                regardless, so `/games/recent` can never fall through to
                `games/:slug` and render an empty collection.

                Guarded: the list is the player's own history, behind
                `authenticate()` on the platform, so asking as a visitor is a
                guaranteed 401. `RequireAuth` sends them to log in and brings
                them back here. */}
            <Route
              path="games/recent"
              element={
                <RequireAuth>
                  <Recent />
                </RequireAuth>
              }
            />
            {/* The sidebar star's destination, at the reference's own singular
                slug (`href="/games/favourite"`). A static segment, like
                `games/recent` above, so it outranks `games/:slug` and never
                falls through to a collection read. Unguarded on purpose — the
                list is on this device, so there is nothing to sign in for; see
                `Favourites.jsx`. */}
            <Route path="games/favourite" element={<Favourites />} />
            {/* `/games` — the All Games page — is the one list fixed to no
                axis: everything, filterable by category and provider. It is a
                static segment, so React Router ranks it above `games/:slug`
                and the sidebar's `All Games` row lands here instead of in
                `NotFound`. */}
            <Route path="games" element={<Category mode="all" />} />
            <Route path="games/:slug" element={<Category mode="collection" />} />
            <Route path="providers" element={<Providers />} />
            {/* The studio index and one studio's catalogue are different pages
                on the reference — the detail view is a filterable game list. */}
            <Route path="providers/:slug" element={<Provider />} />
            <Route path="play/:category/:slug" element={<Play />} />
            {/* The provider's sportsbook or the native exchange — whichever the owner has on (lib/gates.js, pages/Sports.jsx). */}
            <Route path="sports/*" element={<Sports />} />

            {/* The Loyalty Club sheet, reached from the account menu's
                `Loyalty` row and the account tab bar's `Loyalty` tab. It is
                NOT under `/profile`: the reference redirects
                `/profile/loyalty` here and drops the tab bar, so the redirect
                below keeps that URL working. Unguarded, because the page is
                marketing — it reads `LOYALTY` only to mark the tier the
                account is on, and the reference serves it signed out too. */}
            <Route path="loyalty" element={<Loyalty />} />
            <Route path="profile/loyalty" element={<Navigate to="/loyalty" replace />} />

            {/* The account area. `ProfileLayout` is the tab bar the reference
                puts over every one of these; Notifications, Rewards and
                Account are the three with a page behind them so far, and
                `/profile` on its own goes to Notifications rather than
                rendering a bar over nothing. Guarded, because a signed-out
                visitor has none of the three — `RequireAuth` sends them to log
                in and brings them back here afterwards. */}
            <Route
              path="profile"
              element={
                <RequireAuth>
                  <ProfileLayout />
                </RequireAuth>
              }
            >
              <Route index element={<Navigate to="/profile/notifications" replace />} />
              <Route path="notifications" element={<Notifications />} />
              <Route path="rewards" element={<Rewards />} />
              <Route path="medals" element={<Medals />} />
              <Route path="account" element={<Account />} />
              <Route path="boosts" element={<Boosts />} />
              <Route path="security" element={<Security />} />
              <Route path="refer-a-friend" element={<Refer />} />
              <Route path="transactions" element={<Transactions />} />
              <Route path="settings" element={<Settings />} />
            </Route>

            {/* The list of campaigns, and the reference's own second tab
                beside it. `participations` is declared before the `:slug`
                redirect below, which would otherwise swallow it. */}
            <Route path="promotions" element={<Promotions />} />
            <Route path="promotions/participations" element={<Participations />} />
            {/* The campaigns with a page of their own, at the reference's own
                slugs — `data/promotionPages.js` is the list, and every entry
                there needs a route here or it falls through to the redirect
                below. The first two are home banner cards (League is also the
                sidebar's promo card); the third is the spin wheel over
                `/spin-wheel/*`, which used to be a panel on the index. */}
            <Route path="promotions/league-of-bitcasino" element={<League />} />
            <Route path="promotions/weekly-rakeback-2026" element={<WeeklyRakeback />} />
            <Route path="promotions/spin-the-wheel" element={<SpinWheel />} />
            <Route path="promotions/weekly-raffle" element={<Raffle />} />
            {/* The slugs those links carried before the pages existed, and the
                year-less form of the rakeback one. Kept so anything already
                pointing at them — a bookmark, an old build — lands on the page
                rather than on the index. */}
            <Route
              path="promotions/league"
              element={<Navigate to="/promotions/league-of-bitcasino" replace />}
            />
            <Route
              path="promotions/weekly-rakeback"
              element={<Navigate to="/promotions/weekly-rakeback-2026" replace />}
            />
            {/**
              * Every other `promotions/:slug` still redirects to the index.
              *
              * There is nothing behind those slugs: `bonus_events` has a name
              * and a window, no slug and no body, so a per-promotion page
              * would have to invent everything on it — which is exactly what
              * `data/league.js` does for the one campaign above, deliberately
              * and with the reason written down. Sending the visitor to the
              * list they came for beats a 404 or a fabricated page, and it is
              * one route to delete when the platform grows a detail read.
              */}
            <Route path="promotions/:slug" element={<Navigate to="/promotions" replace />} />
            {/* The operator's promotions (`GET /admin/promotions`): slugs are unique per segment. */}
            <Route path="promotions/:segment/:slug" element={<PromotionDetail />} />

            {/* The blog, over `GET /api/v1/admin/blogs` — public audience. */}
            <Route path="blog" element={<Blog />} />
            <Route path="blog/:slug" element={<BlogPost />} />
            <Route path="help-center/terms-and-conditions" element={<TermsAndConditions />} />
            <Route path="help-center/responsible-gaming" element={<ResponsibleGaming />} />
            <Route path="help-center/self-exclusion" element={<SelfExclusion />} />
            <Route path="help-center/dispute-resolution" element={<DisputeResolution />} />
            <Route path="help-center/aml" element={<AmlPolicy />} />
            <Route path="help-center/provably-fair" element={<ProvablyFair />} />
            <Route path="help-center/reward-terms" element={<RewardTerms />} />
            <Route path="help-center/privacy-policy" element={<PrivacyPolicy />} />
            {/* One data-driven category and article view covers every help topic.
                Add entries in data/helpArticles.js; no new page or route needed. */}
            <Route path="help-center/:categorySlug/:articleSlug" element={<HelpArticle />} />
            <Route path="help-center/:categorySlug" element={<HelpCategory />} />
            <Route path="help-center" element={<HelpCenter />} />
            <Route path="help-center/our-license" element={<OurLicense />} />
            <Route path="bitcoin-breakdown" element={<BitcoinBreakdown />} />
            {/* Tournaments is a real page now. `all/:filter` is the reference's
                own shape for the two `See all` links — `current` and `past` —
                and it is declared BEFORE nothing else can claim it, since
                there is no `/tournaments/:slug` route to shadow it: the
                reference's detail page is not built, so the cards' arrows do
                not link anywhere (see `TournamentCard`). */}
            <Route path="tournaments" element={<Tournaments />} />
            <Route path="tournaments/all/:filter" element={<TournamentList />} />
            {/* Real as of Phase 7 — `GET /user/bonus` carries the VIP level,
                the wager progress and the three periodic bonuses. */}
            <Route path="vip" element={<Vip />} />
            {/**
              * `testimonials` stays a redirect, and that is the intentional
              * one `docs/10`'s "Done when" allows for.
              *
              * On the reference it is a SECTION of the home page, not a page —
              * `Testimonials` is already rendered there. A route for it would
              * be a second copy of a block that is on the page it redirects
              * to.
              */}
            <Route path="testimonials" element={<Navigate to="/" replace />} />
            {/* hash-shaped paths the shared admin's banners and links use. */}
            <Route path="vip-detail" element={<Navigate to="/vip" replace />} />
            <Route path="deposit-offer" element={<Navigate to="/profile/rewards" replace />} />
            <Route path="affiliates" element={<Navigate to="/profile/refer-a-friend" replace />} />
            <Route path="*" element={<NotFound />} />
          </Route>
        </Routes>
      </Suspense>
      </>
    );
}

export default function App() {
  return (
    <BrowserRouter basename={AGENT_SITE ? AGENT_BASE : undefined}>
      <AuthProvider>
        <Toaster />
        <CookieConsent />
        <IdleLogout />
        <GatesProvider>
          <AppRoutes />
          <RegionNotice />
          <PushPrompt />
        </GatesProvider>
      </AuthProvider>
    </BrowserRouter>
  );
}
