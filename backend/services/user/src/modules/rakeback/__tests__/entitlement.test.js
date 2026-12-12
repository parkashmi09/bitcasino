'use strict';

const test = require('node:test');
const assert = require('node:assert');

const { entitlements } = require('@ibitplay/common');

const { RakebackService } = require('../rakeback.service');
const { register } = require('../sockets');

/* Owner switched 'bonus' off: no accrual, no claim over the socket (audit 2026-12-12 #1). */
const deps = { models: {}, db: {}, wallet: {}, rewardMoney: {}, rewardFormula: async () => null };

test('rakeback with the bonus feature off', async (t) => {
  entitlements.configureEntitlements({ read: async () => ({ features: { bonus: false }, flags: {} }) });
  t.after(() => entitlements.resetEntitlements());

  await t.test('accrue is a no-op', async () => {
    const result = await new RakebackService(deps).accrue({ userId: 1, amount: '1', source: 's', ref: 'r' });
    assert.strictEqual(result.skipped, 'NOT_ENTITLED');
    assert.strictEqual(result.accrued, null);
  });

  await t.test('both socket events refuse', async () => {
    const handlers = {};
    register({ on: (event, spec) => (handlers[event] = spec.handle), deps });
    const events = Object.keys(handlers);
    assert.strictEqual(events.length, 2);
    for (const event of events) {
      const reply = await handlers[event](undefined, { userId: 1 });
      assert.strictEqual(reply.status, false);
      assert.strictEqual(reply.error.code, 'NOT_ENTITLED');
    }
  });
});
