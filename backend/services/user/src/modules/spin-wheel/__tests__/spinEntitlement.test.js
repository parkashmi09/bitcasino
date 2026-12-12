'use strict';

const test = require('node:test');
const assert = require('node:assert');

const { entitlements } = require('@ibitplay/common');

const { SpinWheelService } = require('../spinWheel.service');

/* spin() itself refuses when the owner took spin_wheel out of the plan, so the WHEELER socket is covered (audit 2026-12-12 #2). */
test('spin refuses with spin_wheel off', async (t) => {
  entitlements.configureEntitlements({ read: async () => ({ features: { spin_wheel: false }, flags: {} }) });
  t.after(() => entitlements.resetEntitlements());
  const service = new SpinWheelService({ models: {}, db: {}, rewardMoney: {} });
  await assert.rejects(() => service.spin({ userId: 1 }), { code: 'NOT_ENTITLED' });
});
