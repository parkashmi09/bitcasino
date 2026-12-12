'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { money } = require('@ibitplay/common');

const { WalletService } = require('../wallet.service');

/** A key already used for ANOTHER player is a conflict, not a replay that pays nobody. Mocked repo. */
test('replay of a key that belongs to another player is IDEMPOTENCY_CONFLICT', async () => {
  const db = { transaction: async (fn) => fn({}) };
  const svc = new WalletService({ models: {}, db, config: {}, logger: null, clients: {} });
  svc.repo.findByIdempotencyKey = async () => ({
    id: 1, user_id: 7, amount: money.toMinor('10'), currency: 'INR', balance: '10', idempotency_key: 'k', meta: {},
  });
  const input = { amount: '10', currency: 'INR', reason: 'bet', idempotencyKey: 'k' };

  const same = await svc.credit({ ...input, userId: 7 });
  assert.equal(same.replayed, true);

  await assert.rejects(() => svc.credit({ ...input, userId: 8 }), (e) => e.code === 'WALLET_IDEMPOTENCY_CONFLICT');
});
