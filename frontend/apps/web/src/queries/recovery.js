import { useMutation } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { ENDPOINTS } from '@/lib/endpoints';

/**
 * Password recovery: the platform's email-link flow (backend `auth.service` forgotPassword /
 * completePasswordReset).
 *
 * 1. `POST /auth/forgot-password {email}` answers `{requested: true}` whether or not the address
 *    has an account, and mails a link `/reset-password?token=…` when it does.
 * 2. `POST /auth/reset-password {token, newPassword}` sets the password, revokes every session and
 *    mints none, so the player signs in again.
 *
 * Both are unauthenticated and never retried: one emails a real inbox, the other spends a
 * single-use token.
 */
export function useRequestResetLink() {
  return useMutation({
    mutationFn: (email) =>
      api(ENDPOINTS.forgotPassword, { method: 'POST', auth: false, body: { email } }),
    retry: false,
  });
}

/** `{token, newPassword}` → `{reset, revokedSessions}`, no session. */
export function useResetPassword() {
  return useMutation({
    meta: { success: 'Password changed. You can log in now.' },
    mutationFn: ({ token, newPassword }) =>
      api(ENDPOINTS.resetPassword, { method: 'POST', auth: false, body: { token, newPassword } }),
    retry: false,
  });
}

/**
 * Lost authenticator. `{identifier}` mails a code to the account's address — the answer is the
 * same `{requested: true}` whether or not the account exists or has 2FA, so the screen says what
 * was done, not what was found.
 */
export function useRequestTwoFactorReset() {
  return useMutation({
    mutationFn: ({ identifier }) =>
      api(ENDPOINTS.twoFactorReset, { method: 'POST', auth: false, body: { identifier: identifier.trim() } }),
    retry: false,
  });
}

/** `{identifier, code}` → `{reset: true}`: the second factor is off and the player signs in with the password. */
export function useConfirmTwoFactorReset() {
  return useMutation({
    mutationFn: ({ identifier, code }) =>
      api(ENDPOINTS.twoFactorResetConfirm, { method: 'POST', auth: false, body: { identifier: identifier.trim(), code } }),
    retry: false,
  });
}
