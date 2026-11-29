import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { api, invalidateSharedReads } from './api';
import { ENDPOINTS } from './endpoints';
import {
  connectLiveStore,
  liveRead,
  liveState,
  markLiveStale,
  patchLiveBalances,
  publishLiveState,
  resetLiveStore,
} from './liveStore';
import { applyNotice, unscramble } from './realtime';
import { resetToasts, subscribeToasts } from './toast';
import { tokenStore } from '@/auth/tokenStore';

/**
 * The SYNC_STATE store (`liveStore.js`), the GETs `api()` answers from it, and
 * the GET sharing in `api()` — the hash-parity seam every startup read goes
 * through.
 */

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const envelope = (data) => json({ success: true, data });

const SITE = { signedIn: false, branding: { siteName: 'Live' }, currencies: [{ code: 'INR' }] };
const PLAYER = { ...SITE, signedIn: true, me: { id: '7' }, balances: { INR: '10.00' } };

beforeEach(() => {
  resetLiveStore();
  invalidateSharedReads();
  tokenStore.clear();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  tokenStore.clear();
});

describe('liveRead', () => {
  it('answers a public key from a fresh state, as a copy', async () => {
    publishLiveState(SITE, null);
    const branding = await liveRead(ENDPOINTS.branding, null);
    expect(branding).toEqual({ siteName: 'Live' });
    branding.siteName = 'changed';
    expect(liveState().branding.siteName).toBe('Live');
  });

  it('does not answer a key the state lacks, or a path it does not serve', async () => {
    publishLiveState(SITE, null);
    expect(await liveRead(ENDPOINTS.avatarsPublic, null)).toBeUndefined();
    expect(await liveRead(ENDPOINTS.bonus, null)).toBeUndefined();
  });

  it('answers a player key only for a signed-in state and a signed-in caller', async () => {
    publishLiveState(PLAYER, 'tok');
    expect(await liveRead(ENDPOINTS.walletBalances, 'rotated')).toEqual({ INR: '10.00' });
    expect(await liveRead(ENDPOINTS.walletBalances, null)).toBeUndefined();

    // Just signed in, socket still a visitor's: HTTP at once, not a wait.
    publishLiveState(SITE, 'tok');
    expect(await liveRead(ENDPOINTS.me, 'tok')).toBeUndefined();
  });

  it('serves nothing from before a write, and drops a reply asked before it', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    publishLiveState(SITE, null);
    const askedAt = Date.now();
    vi.setSystemTime(askedAt + 5);
    markLiveStale();
    expect(await liveRead(ENDPOINTS.branding, null)).toBeUndefined();
    publishLiveState({ ...SITE, branding: { siteName: 'old' } }, null, askedAt);
    expect(await liveRead(ENDPOINTS.branding, null)).toBeUndefined();
    vi.setSystemTime(askedAt + 10);
    publishLiveState(SITE, null);
    expect(await liveRead(ENDPOINTS.branding, null)).toEqual({ siteName: 'Live' });
  });

  it('does not answer from a state older than 6 s', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    publishLiveState(SITE, null);
    vi.setSystemTime(Date.now() + 6500);
    expect(await liveRead(ENDPOINTS.branding, null)).toBeUndefined();
  });

  it('asks for a state and waits for it while the socket is up', async () => {
    const ask = vi.fn(() => setTimeout(() => publishLiveState(SITE, null), 10));
    connectLiveStore({ ask, active: () => true });
    expect(await liveRead(ENDPOINTS.branding, null)).toEqual({ siteName: 'Live' });
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it('gives up after the wait, and does not wait at all when the socket is down', async () => {
    connectLiveStore({ ask: () => {}, active: () => true });
    expect(await liveRead(ENDPOINTS.branding, null, 20)).toBeUndefined();
    const ask = vi.fn();
    connectLiveStore({ ask, active: () => false });
    expect(await liveRead(ENDPOINTS.branding, null)).toBeUndefined();
    expect(ask).not.toHaveBeenCalled();
  });

  it('applies a CREDIT to the held balances', () => {
    expect(patchLiveBalances({ INR: '1' })).toBe(false);
    publishLiveState(PLAYER, 'tok');
    expect(patchLiveBalances({ INR: '25.00' })).toBe(true);
    expect(liveState().balances).toEqual({ INR: '25.00' });
  });
});

describe('the SYNC_STATE reply', () => {
  it('unscrambles base64(JSON XOR sha256(`${socket.id}:p567.sync.v1`))', async () => {
    // backend modules/sync/sockets.js scramble(), verbatim.
    const key = createHash('sha256').update('sock-1:p567.sync.v1').digest();
    const bytes = Buffer.from(JSON.stringify(PLAYER), 'utf8');
    for (let i = 0; i < bytes.length; i += 1) bytes[i] ^= key[i % key.length];
    expect(await unscramble(bytes.toString('base64'), 'sock-1')).toEqual(PLAYER);
  });
});

describe('a notice push', () => {
  it('toasts the title once per notice, as an error for a rejection', () => {
    const play = vi.fn(() => Promise.resolve());
    vi.stubGlobal('Audio', class { play = play; });
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(envelope({}));
    resetToasts();
    let shown = [];
    const off = subscribeToasts((items) => {
      shown = items;
    });

    applyNotice({ status: true, unread: 1 });
    applyNotice({ status: true, notification: { id: 91, kind: 'withdrawal_rejected', title: 'Withdrawal rejected' } });
    applyNotice({ status: true, notification: { id: 91, kind: 'withdrawal_rejected', title: 'Withdrawal rejected' } });

    expect(shown.map((t) => [t.tone, t.message])).toEqual([['error', 'Withdrawal rejected']]);
    expect(play).toHaveBeenCalledTimes(1);
    off();
    resetToasts();
  });
});

describe('api() GET sharing', () => {
  it('shares identical GETs in flight, each with its own copy', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => envelope({ n: [1] }));
    const [a, b] = await Promise.all([api('/api/v1/user/thing'), api('/api/v1/user/thing')]);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    a.n.push(2);
    expect(b.n).toEqual([1]);
    // No TTL on this path: the next read goes out again.
    await api('/api/v1/user/thing');
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it('does not share a GET that carries an AbortSignal', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => envelope({}));
    await Promise.all([
      api('/api/v1/user/thing', { signal: new AbortController().signal }),
      api('/api/v1/user/thing'),
    ]);
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it('keeps a TTL read until a write clears it', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => envelope({ flags: {} }));
    await api(ENDPOINTS.siteConfig);
    await api(ENDPOINTS.siteConfig);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    await api('/api/v1/user/preferences', { method: 'PATCH', body: { theme: 'dark' } });
    await api(ENDPOINTS.siteConfig);
    expect(fetchSpy).toHaveBeenCalledTimes(3);
  });

  it('does not share across tokens', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => envelope({ id: 1 }));
    tokenStore.set({ accessToken: 'a' });
    await api(ENDPOINTS.vip);
    tokenStore.set({ accessToken: 'b' });
    await api(ENDPOINTS.vip);
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it('answers a socket-read path from the live state without HTTP', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => envelope({ siteName: 'http' }));
    vi.useFakeTimers({ toFake: ['Date'] });
    publishLiveState(SITE, null);
    expect(await api(ENDPOINTS.branding)).toEqual({ siteName: 'Live' });
    expect(await api(ENDPOINTS.branding, { raw: true })).toEqual({ success: true, data: { siteName: 'Live' } });
    expect(fetchSpy).not.toHaveBeenCalled();

    // A write makes it stale: HTTP until a state built after the write lands.
    vi.setSystemTime(Date.now() + 5);
    await api('/api/v1/user/preferences', { method: 'PATCH', body: {} });
    expect(await api(ENDPOINTS.branding)).toEqual({ siteName: 'http' });
  });
});
