'use strict';

const { sitePolicy, entitlements, operatorSettings } = require('@ibitplay/common');

const E = require('./email.errors');

/**
 * Email verification before a deposit. No deposit entry point (fiat, payment orders, crypto
 * address, P2P buy) goes ahead for a player whose `users.email_verified_at` is NULL — 403
 * EMAIL_NOT_VERIFIED, before anything else is done — while EITHER of these is on:
 *   - the owner's `deposit_email_verification` policy at `required` (and in the owner's plan);
 *   - the site admin's operator setting `require_email_verification` (Site config → Operator
 *     settings → "Verify email before transacting", as in hash's admin).
 * Both off (the defaults): nothing changes.
 */
const POLICY = 'deposit_email_verification';
const SETTING = 'require_email_verification';

/** The operator settings reader, set once by the container (`configure`); none = the setting reads as off. */
let settings = null;

function configure({ clients, logger, config } = {}) {
  settings = operatorSettings({ clients, logger, config });
}

async function ownerRequires(models) {
  if (!(await entitlements.isFeatureEntitled(POLICY))) return false;
  return (await sitePolicy.readPolicy(models, POLICY)) === 'required';
}

async function adminRequires() {
  if (!settings) return false;
  return String(await settings.read(SETTING, false)) === 'true';
}

async function required(models) {
  return (await ownerRequires(models)) || (await adminRequires());
}

async function assertDepositEmailVerified(models, userId) {
  if (!(await required(models))) return;
  const user = await models.Users.findByPk(userId, { attributes: ['email_verified_at'], raw: true });
  if (!user?.email_verified_at) throw E.NOT_VERIFIED();
}

/** Route guard, next to `denyAgentPlayer('deposit')`. */
function requireDepositEmail(models) {
  return async function requireDepositEmailMiddleware(req, _res, next) {
    try {
      if (req.user) await assertDepositEmailVerified(models, req.user.id);
      return next();
    } catch (error) {
      return next(error);
    }
  };
}

module.exports = { POLICY, SETTING, configure, required, assertDepositEmailVerified, requireDepositEmail };
