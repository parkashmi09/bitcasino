import { createContext, useContext, useEffect, useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocation, useNavigate } from 'react-router-dom';
import { api, invalidateSharedReads } from '@/lib/api';
import { ENDPOINTS } from '@/lib/endpoints';
import { ALL_ON, gateOf, makeGates } from '@/lib/gates';
import { AGENT_SITE, agentBaseTarget } from '@/lib/agentBase';
import { useAuth } from '@/auth/AuthProvider';
import { useBranding, useSiteConfig } from '@/queries/siteConfig';
import { startAnalytics } from '@/lib/analytics';
import { applyBranding, pageNameFor } from '@/lib/branding';
import { applyCustomPalette } from '@/lib/customPalette';
import { DEFAULT_THEME, applyTheme, readStoredTheme } from '@/lib/theme';
import { setSiteName, useLanguageGuard } from '@/lib/i18n';
import { subscribe } from '@/lib/socket';
import { queryKeys } from '@/queries/keys';
import { refreshBalances } from '@/hooks/useWallet';

/**
 * The owner's plan, the site admin's switches and the player's capabilities,
 * read once at the root and shared (`lib/gates.js`). Outside the provider
 * everything is on.
 *
 * Also the route guard: a direct visit to a switched-off section goes to `/`
 * once every read that could switch it has answered.
 */
const GatesContext = createContext(ALL_ON);

/** Backend content scope → first element of the query keys that show it (`queries/keys.js`). */
const GAMES = ['games', 'providers', 'lobby-category', 'lobby-categories', 'in-house-games'];
/* Every staff write is pushed; a scope not listed here (KYC queue, reports, staff…) changes nothing a
   player has on screen, so it triggers no re-read. */
const CONTENT_KEYS = {
  'admin:banners': ['content'],
  'admin:blogs': ['content'],
  'admin:promotions': ['promotions'],
  'admin:branding': ['site'],
  'admin:site-config': ['site', 'rewards', 'promotions'],
  'admin:features': ['site'],
  'admin:currencies': ['site', 'wallet'],
  'admin:vip-branding': ['rewards'],
  'admin:withdrawal-control': ['wallet'],
  'admin:manual-payments': ['wallet'],
  'admin:original-games': GAMES,
  'casino:games': GAMES,
  'casino:catalogue': GAMES,
  'casino:gis': GAMES,
  'casino:aggregators': GAMES,
  'casino:js-games': GAMES,
  'casino:house': GAMES,
  'casino:in-house': GAMES,
  'casino:original-games': GAMES,
  'casino:challenges': ['promotions'],
  'user:race': ['promotions'],
  'user:raffle': ['promotions'],
  'user:quests': ['promotions', 'rewards'],
  'user:bonus': ['promotions', 'rewards'],
  'user:player-bonuses': ['rewards', 'wallet'],
  'user:spin-wheel': ['promotions'],
  'user:reload-rewards': ['rewards'],
  'user:rakeback': ['rewards'],
  'user:loss-bonus': ['rewards'],
  'user:gift-cards': ['rewards'],
  'user:vip': ['rewards'],
  'user:medals': ['rewards'],
  'user:bank-details': ['wallet'],
  'user:payment-orders': ['wallet'],
  'user:psp': ['wallet'],
  'user:withdraw-requirements': ['wallet'],
  'user:fiat-deposit': ['wallet'],
  'user:fiat-withdraw': ['wallet'],
  'user:crypto-withdraw': ['wallet'],
  'user:wallet': ['wallet'],
  'user:kyc': ['account'],
  'admin:players': ['account'],
  'admin:locks': ['account'],
  'user:kyc-levels': ['account'],
};

/** `{ ready, on(gate), routeOn(href), can(cap), policy(key), flag(key), agentPlayer, canSignUp() }` */
export function useGates() {
  return useContext(GatesContext);
}

export function GatesProvider({ children }) {
  const { user, status, refreshUser } = useAuth();
  const { config, isPending: flagsPending } = useSiteConfig();
  const features = useQuery({
    queryKey: queryKeys.site.features(),
    queryFn: ({ signal }) => api(ENDPOINTS.ownerFeatures, { auth: false, signal }),
    // The owner changes the plan rarely; a refocus re-read picks it up.
    staleTime: 60 * 1000,
    refetchOnWindowFocus: true,
    retry: 1,
  });

  // `config.raw` is `{}` until the flags answer, which reads as all-on.
  const flags = flagsPending ? null : config.raw;
  const capabilities = status === 'authenticated' ? (user?.capabilities ?? null) : null;
  const demo = status === 'authenticated' && user?.demo === true;
  const ready = status !== 'loading' && !flagsPending && !features.isPending;

  const value = useMemo(
    () => makeGates({ flags, features: Array.isArray(features.data) ? features.data : null, capabilities, ready, agentSite: AGENT_SITE, demo }),
    [flags, features.data, capabilities, ready, demo],
  );

  // Each player belongs on their own side of /agent, judged once their capabilities have answered.
  const { agentPlayer } = value;
  useEffect(() => {
    if (!capabilities) return;
    const target = agentBaseTarget(window.location, agentPlayer);
    if (target) window.location.replace(target);
  }, [capabilities, agentPlayer]);

  // The owner's colour theme (styles/tokens.css [data-palette]); unset until the plan answers.
  // An owner-made theme (`custom_*`) has no CSS block: its colours ride on the row and go inline.
  const themeRow = Array.isArray(features.data) ? features.data.find((f) => f.feature === 'theme') : undefined;
  const palette = Array.isArray(features.data) ? value.policy('theme') : undefined;
  const customColours = themeRow?.palette;
  useEffect(() => {
    if (palette) document.documentElement.dataset.palette = palette;
    return applyCustomPalette(customColours);
  }, [palette, customColours]);

  // No toggle (theme_mode not 'switch'): everyone sees the site default, whatever was stored under 'switch'.
  const themeMode = ready ? value.themeMode() : null;
  useEffect(() => {
    if (themeMode && themeMode !== 'switch') applyTheme(DEFAULT_THEME, false);
    else if (themeMode === 'switch') applyTheme(readStoredTheme(), false);
  }, [themeMode]);

  // The owner's Google tag (owner panel → Features → Analytics), once the plan names one.
  const analytics = value.feature('analytics');
  useEffect(() => startAnalytics(analytics), [analytics]);

  // Off a language the owner switched off (owner panel → languages).
  useLanguageGuard();

  // The owner's name, title, meta and favicon (owner panel → Branding).
  const branding = useBranding();
  const { pathname } = useLocation();
  const pageName = pageNameFor(pathname);
  useEffect(() => applyBranding(branding, pageName), [branding, pageName]);
  // Every "Bitcasino" left in the page (text, alt/title/aria-label/placeholder) reads the owner's name: lib/i18n.js.
  useEffect(() => setSiteName(branding?.siteName), [branding]);

  // An admin or owner save pushes these to every player socket: re-read flags, plan and branding
  // now instead of waiting out the hour-long staleTime (hash `services/realtime.js` PUSHES).
  const queryClient = useQueryClient();
  useEffect(() => {
    // Not `/me`: SYNC_STATE already carries it after these pushes; a lock is `accountUpdated` below.
    // Past lib/api.js's 30 s shared GET first, or a second change within 30 s refetches the old answer.
    const refresh = () => {
      invalidateSharedReads();
      return queryClient.invalidateQueries({ queryKey: queryKeys.site.all });
    };
    // An admin content save pushes `contentUpdated {scopes}` (backend common/contentPush.js): re-read
    // what is on screen for those modules. A coin switched on/off changes which balances answer.
    const onContent = (payload) => {
      const prefixes = new Set((payload?.scopes ?? []).flatMap((scope) => CONTENT_KEYS[scope] ?? []));
      if (prefixes.size) queryClient.invalidateQueries({ predicate: (q) => prefixes.has(q.queryKey[0]) });
    };
    const offs = [
      ...['siteConfigUpdated', 'featuresUpdated'].map((event) => subscribe(event, refresh)),
      subscribe('contentUpdated', onContent),
      // An operator's lock changes `/me` (capabilities, withdraw_locked).
      subscribe('accountUpdated', () => refreshUser?.(), 'user'),
      subscribe('currenciesUpdated', () => { refresh(); refreshBalances(); }),
    ];
    return () => offs.forEach((off) => off());
  }, [queryClient, refreshUser]);

  const navigate = useNavigate();
  const off = ready && !value.routeOn(pathname);
  useEffect(() => {
    if (off) navigate('/', { replace: true });
  }, [off, navigate]);

  return <GatesContext.Provider value={value}>{children}</GatesContext.Provider>;
}

/** Keeps a gated page unmounted while its section is off or not answered, so it never fires its reads. */
export function RouteGate({ children }) {
  const gates = useGates();
  const { pathname } = useLocation();
  if (!gateOf(pathname) && gates.routeOn(pathname)) return children;
  if (!gates.ready || !gates.routeOn(pathname)) return null;
  return children;
}
