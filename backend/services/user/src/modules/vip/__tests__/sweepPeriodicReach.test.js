'use strict';

const test = require('node:test');
const assert = require('node:assert');

// vip.service destructures these at require time; the real ones read the DB.
require('@ibitplay/auth').promotionsBlocked = async () => false;
const common = require('@ibitplay/common');
common.resolveVipLadder = async () => ({ levelFor: () => ({ card: 'diamond' }) });
const { VipService } = require('../vip.service');

/**
 * Players already paid for this period must not use up the per-tick ceiling,
 * or the first `limit` paying uids starve everyone after them. Mocked models.
 */
test('sweepPeriodic reaches paying players past the limit once the first ones are paid', async () => {
  const uids = [1, 2, 3, 4, 5];
  const Userwager = {
    findAll: async ({ limit, offset }) =>
      uids.slice(offset, offset + limit).map((uid) => ({ uid, wager: '1000000' })),
  };
  const vip = new VipService({ models: { Userwager }, db: {}, logger: null, rewardMoney: {}, rewardFormula: async () => ({}) });
  const paid = new Set([1, 2]); // already paid this period
  const visited = [];
  vip.awardPeriodic = async ({ userId }) => {
    visited.push(userId);
    if (paid.has(userId)) return { awarded: 0 };
    paid.add(userId);
    return { awarded: 1 };
  };

  const result = await vip.sweepPeriodic({ limit: 2, batchSize: 2 });
  assert.deepStrictEqual(visited, [1, 2, 3, 4]);
  assert.equal(result.awarded, 2);
});
