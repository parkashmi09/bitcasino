'use strict';

const test = require('node:test');
const assert = require('node:assert');

const v = require('../affiliate.validators');
const { AffiliateService } = require('../affiliate.service');

/** Audit money #2: a staff-recorded reward is capped, in the reward currency, and only for a player in the caller's tree. */

test('recordReward body: positive, capped amount', () => {
  const body = (amount) => v.recordReward.body.safeParse({ ownerName: 'alice', memberName: 'bob', referralCode: 'X1', amount });
  assert.equal(body('100').success, true);
  assert.equal(body('1000000').success, true);
  assert.equal(body('1000000.01').success, false);
  assert.equal(body('0').success, false);
  assert.equal(body('-5').success, false);
  assert.equal(body('1e9').success, false);
});

test('recordReward: owner outside the caller tree is refused before any row is written', async () => {
  const created = [];
  const users = { alice: { id: 11, parent_staff_id: 7 } };
  const deps = {
    logger: null,
    db: { sequelize: {} },
    config: { ROOT_STAFF_ID: 1 },
    rewardMoney: { currency: async () => 'INR' },
    clients: { admin: { get: async (path) => ({ ids: path.includes('/staff/5/') ? [5] : [7] }) } },
    models: {
      Users: {
        findOne: async ({ where }) => {
          const u = Object.values(users).find((x) => (where.name ? users[where.name] === x : x.id === where.id));
          if (!u) return null;
          if (where.parent_staff_id && !where.parent_staff_id.includes(u.parent_staff_id)) return null;
          return { id: u.id };
        },
      },
      Rewards: { create: async (row) => (created.push(row), { get: () => row }) },
    },
  };
  const service = new AffiliateService(deps);
  // assertPlayerCapability is out of scope here.
  await assert.rejects(
    () => service.recordReward({ staff: { id: 5 }, ownerName: 'alice', amount: '10', coin: 'USDT' }),
    (err) => err.code === 'PLAYER_SCOPE_PLAYER_NOT_IN_YOUR_TREE' || err.status === 404
  );
  assert.equal(created.length, 0);
});
