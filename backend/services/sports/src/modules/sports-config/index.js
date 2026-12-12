'use strict';

/**
 * Back-office sports configuration — mssports API group 3, `/api/admin` part.
 *
 *   controllers/   SportsLockController (sport locks per user/staff), betLockController (market
 *                  locks), bettingConfigController (buffer seconds, per-market limits, max odds,
 *                  auto-void, result source links, virtual limits), commissionConfigController
 *
 * Routes are mssports' `/api/admin/...`, under `/api/v1/admin/sports/config`; the gateway keeps
 * the TENEXCH paths.
 */
module.exports = {
  name: 'sports-config',
  service: 'sports',
  basePath: '/config',

  routers: {
    admin: require('./routes/admin.routes'),
  },

  /**
   * Per-event bet-limit overrides of finished matches: stamped when the match leaves the board,
   * deleted BET_LIMIT_GRACE_MINUTES later (lib/jobs/betLimitCleanupJob.mjs). Runs in sports-worker,
   * which skips a tick while the previous run is still going.
   */
  jobs: [
    {
      name: 'sports-config:bet-limit-cleanup',
      intervalMs: Number(process.env.BET_LIMIT_CLEANUP_INTERVAL_MS || 60 * 1000),
      run: async () => {
        const { runBetLimitCleanup } = require('../../lib/jobs/betLimitCleanupJob.mjs');
        return runBetLimitCleanup();
      },
    },
  ],
};
