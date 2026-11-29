'use strict';

const test = require('node:test');
const assert = require('node:assert');

const { entitlements, sitePolicy } = require('@ibitplay/common');
const gate = require('../depositGate');

/**
 * The admin's `require_email_verification` operator setting turns the deposit email gate on by
 * itself, beside the owner's `deposit_email_verification` policy (either one = required). No
 * database: the owner policy and the settings endpoint are stubbed.
 */
test('the admin setting or the owner policy each require a verified email', async (t) => {
  const realEntitled = entitlements.isFeatureEntitled;
  const realPolicy = sitePolicy.readPolicy;
  t.after(() => {
    entitlements.isFeatureEntitled = realEntitled;
    sitePolicy.readPolicy = realPolicy;
  });

  let ownerOn = false;
  let adminValue = false;
  entitlements.isFeatureEntitled = async () => true;
  sitePolicy.readPolicy = async () => (ownerOn ? 'required' : 'none');
  // A fresh admin client each time, so the reader's 15 s cache never answers for the last case.
  const configure = () => gate.configure({ clients: { admin: { get: async () => ({ data: { require_email_verification: adminValue } }) } } });

  const models = { Users: { findByPk: async (id) => ({ email_verified_at: id === 1 ? new Date() : null }) } };

  for (const [owner, admin, required] of [[false, false, false], [true, false, true], [false, true, true], [false, 'true', true], [true, true, true]]) {
    ownerOn = owner;
    adminValue = admin;
    configure();
    assert.strictEqual(await gate.required(models), required, `owner ${owner}, admin ${admin}`);
    if (required) {
      await assert.rejects(gate.assertDepositEmailVerified(models, 2), (e) => /EMAIL_NOT_VERIFIED|NOT_VERIFIED/.test(e.code), 'unverified refused');
      await gate.assertDepositEmailVerified(models, 1); // verified passes
    } else {
      await gate.assertDepositEmailVerified(models, 2); // nothing required
    }
  }
});
