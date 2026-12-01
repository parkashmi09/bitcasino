import { api } from './api';
import { ENDPOINTS } from './endpoints';

/** Put the signed-in player on a referrer's team. Best effort: a refused code never fails a sign-up. */
export const joinTeam = (referralCode) =>
  api(ENDPOINTS.affiliateJoin, { method: 'POST', body: { referralCode } }).catch(() => {});

const NEW_ACCOUNT_MS = 15 * 60 * 1000;

/** Google signs in and signs up through one button: only an account it just made joins a team. */
export const isNewAccount = (me, now = Date.now()) => Math.abs(now - Date.parse(me?.created)) < NEW_ACCOUNT_MS;
