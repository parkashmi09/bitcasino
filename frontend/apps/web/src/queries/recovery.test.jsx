import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

import { useRequestResetLink, useResetPassword } from './recovery';
import { ENDPOINTS } from '@/lib/endpoints';
import { tokenStore } from '@/auth/tokenStore';

/**
 * Password recovery on the platform's email-link flow. The things easy to get wrong:
 * - Both calls are unauthenticated: a stale token in memory must not reach the wire (and a 401
 *   must not trigger a refresh mid-flow).
 * - The reset body is exactly `{token, newPassword}`: the backend schema is `.strict()`.
 * - Nothing retries: one call emails a real inbox, the other spends a single-use token.
 */

const envelope = (data) =>
  new Response(JSON.stringify({ success: true, data }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });

const refusal = (status, code, message, details) =>
  new Response(JSON.stringify({ success: false, error: { code, message, details } }), {
    status,
    headers: { 'content-type': 'application/json' },
  });

function wrapper() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return function Wrapper({ children }) {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  };
}

/** Capture one request and answer it. */
function stub(response) {
  const seen = [];
  vi.spyOn(globalThis, 'fetch').mockImplementation((url, init) => {
    seen.push({ url: String(url), init });
    return Promise.resolve(typeof response === 'function' ? response() : response);
  });
  return seen;
}

const bodyOf = (call) => JSON.parse(call.init.body);

/** Headers, whatever shape `api.js` built them in. */
const headerOf = (call, name) => {
  const headers = call.init.headers;
  if (!headers) return null;
  if (typeof headers.get === 'function') return headers.get(name);
  const key = Object.keys(headers).find((k) => k.toLowerCase() === name.toLowerCase());
  return key ? headers[key] : null;
};

beforeEach(() => {
  /* A token IS staged, deliberately. The point of the assertions below is
     that having one in memory changes nothing about these three calls — a
     visitor can reach `/forgot-password` with a stale session in the tab. */
  tokenStore.set({ accessToken: 'a-stale-access-token', refreshToken: 'r' });
});

afterEach(() => {
  tokenStore.clear();
  vi.restoreAllMocks();
});

describe('step one — requesting a link', () => {
  it('posts only the address to forgot-password', async () => {
    const seen = stub(envelope({ requested: true }));

    const { result } = renderHook(() => useRequestResetLink(), { wrapper: wrapper() });
    await result.current.mutateAsync('player@example.test');

    expect(seen[0].url).toContain(ENDPOINTS.forgotPassword);
    expect(bodyOf(seen[0])).toEqual({ email: 'player@example.test' });
    expect(headerOf(seen[0], 'authorization')).toBeFalsy();
  });

  it('does not retry — every attempt is an email to a real inbox', async () => {
    const seen = stub(() => refusal(500, 'INTERNAL', 'boom'));

    const { result } = renderHook(() => useRequestResetLink(), { wrapper: wrapper() });
    await expect(result.current.mutateAsync('player@example.test')).rejects.toBeTruthy();
    expect(seen).toHaveLength(1);
  });
});

describe('step two — setting the password', () => {
  it('posts exactly {token, newPassword}, with no authorization header', async () => {
    const seen = stub(envelope({ reset: true, revokedSessions: 2 }));

    const { result } = renderHook(() => useResetPassword(), { wrapper: wrapper() });
    await result.current.mutateAsync({ token: 'tok-123', newPassword: 'a-brand-new-passphrase' });

    expect(seen[0].url).toContain(ENDPOINTS.resetPassword);
    expect(bodyOf(seen[0])).toEqual({ token: 'tok-123', newPassword: 'a-brand-new-passphrase' });
    expect(headerOf(seen[0], 'authorization')).toBeFalsy();
  });

  it('answers the revoked-session count and NO session', async () => {
    stub(envelope({ reset: true, revokedSessions: 3 }));

    const { result } = renderHook(() => useResetPassword(), { wrapper: wrapper() });
    const answer = await result.current.mutateAsync({ token: 'tok-123', newPassword: 'a-brand-new-passphrase' });

    expect(answer).toEqual({ reset: true, revokedSessions: 3 });
    expect(answer.accessToken).toBeUndefined();
  });

  it('surfaces password reuse under its own code', async () => {
    stub(refusal(422, 'AUTH_PASSWORD_REUSED', 'The new password must be different from the current one'));

    const { result } = renderHook(() => useResetPassword(), { wrapper: wrapper() });
    await expect(
      result.current.mutateAsync({ token: 'tok-123', newPassword: 'the-same-one-as-before' }),
    ).rejects.toMatchObject({ code: 'AUTH_PASSWORD_REUSED' });
  });
});
