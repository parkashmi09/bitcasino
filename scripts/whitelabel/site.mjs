/**
 * bitcasino's own part of the whitelabel setup script: the one file in scripts/whitelabel that
 * differs per site (lib.mjs, steps.mjs and worker.mjs are the same on every site).
 *
 * The player app is the Vite build of the frontend/ workspace (apps/web), served by the web server
 * from frontend/apps/web/dist. It calls the API on its OWN origin (relative /api, /socket.io,
 * /casino-socket, /ws), so the player site also routes those paths to the copy's services.
 */
export const SITE = {
  key: 'bitcasino',
  frontend: {
    kind: 'static',
    installDir: 'frontend',
    buildDir: 'frontend',
    dist: 'frontend/apps/web/dist',
    envFile: 'frontend/apps/web/.env.local',
    env: ({ wl }) => ({ VITE_SITE_NAME: wl.name }),
    // The stream / scorecard vendors are shared: the same hosts as the parent's player site.
    sharedEnv: ['VITE_SPORTSBOOK_GAME_UID', 'VITE_SPORTS_STREAM_BASE', 'VITE_SCORECARD_BASE', 'VITE_SCORE_SOCKET_URL'],
    /* [path, upstreamPath?, service?]: HTTP and WebSocket to the gateway, except the casino socket,
       which polls first — the gateway carries only upgrades on /ws — so it goes to casino-service. */
    gatewayRoutes: [
      ['/api/'],
      ['/socket.io/'],
      ['/casino-socket/', '/socket.io/', 'casino'],
      ['/ws/'],
    ],
  },
  /* Bitcasino's own words, swapped before the build: the brand as a whole word (identifiers are
     untouched) and its domain. */
  rebrand: {
    dirs: ['frontend/apps/web/src', 'frontend/apps/web/index.html'],
    files: /\.(jsx?|html)$/,
    rules: [
      [/\bbitcasino\.io\b/gi, 'domain'],
      [/\bBit[Cc]asino\b/g, 'name'],
      [/\bBITCASINO\b/g, 'name'],
    ],
  },
};
