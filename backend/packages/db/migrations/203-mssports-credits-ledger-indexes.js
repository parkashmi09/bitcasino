'use strict';

/**
 * Indexes for the sports credits ledger (audit 2026-12-12).
 *
 * Sports writes and voids through `mssports.credits_ledger` (its pool's search_path is
 * `mssports,public`). Migration 007 put the (match_id, market_type) index on `public.credits_ledger`
 * only, and 094 gave the mssports table just user_id / eventid / created_at. So the void and
 * settlement lookups by (match_id, market_type) and by bet_id (sportsVoidService.mjs,
 * settlementv2.mjs) scan the whole mssports ledger. Added here.
 *
 * Also drops `public.idx_credits_ledger_user_id` (baseline dump): its column is the leading column
 * of 007's `public.credits_ledger_user_created_idx (user_id, created_at DESC)`, so it only costs writes.
 * 094's mssports indexes are NOT duplicates — they sit on a different table — and stay.
 *
 * Idempotent. `down` drops the two new indexes and puts the baseline index back.
 */
async function up({ sequelize, transaction }) {
  const q = (sql) => sequelize.query(sql, { transaction });
  await q(`CREATE INDEX IF NOT EXISTS credits_ledger_match_market_idx
       ON mssports.credits_ledger (match_id, market_type)`);
  await q(`CREATE INDEX IF NOT EXISTS credits_ledger_bet_id_idx
       ON mssports.credits_ledger (bet_id)`);
  await q('DROP INDEX IF EXISTS public.idx_credits_ledger_user_id');
}

async function down({ sequelize, transaction }) {
  const q = (sql) => sequelize.query(sql, { transaction });
  await q('CREATE INDEX IF NOT EXISTS idx_credits_ledger_user_id ON public.credits_ledger (user_id)');
  await q('DROP INDEX IF EXISTS mssports.credits_ledger_bet_id_idx');
  await q('DROP INDEX IF EXISTS mssports.credits_ledger_match_market_idx');
}

module.exports = { up, down };
