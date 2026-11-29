import { ENDPOINTS } from './endpoints';

/**
 * The user socket's SYNC_STATE, held for `api.js` — as hash-game-exchange
 * `services/liveStore.js`.
 *
 * `lib/realtime.js` fills it (on connect, on every push, every 30 s while the
 * tab is visible, when the tab comes back, and when a read or a landed write
 * asks). `api()` answers a plain GET for one of the paths below from it
 * instead of going over HTTP. Its own module so `api.js` can read it without
 * importing the socket.
 *
 * A key the backend did not send, a state older than FRESH_MS, a state from
 * before the last write, or a player key from another session: not answered
 * here, and the call goes over HTTP as before.
 */

/** API path -> the SYNC_STATE key that answers it, and whether it is the player's. */
export const SOCKET_READS = Object.freeze({
  [ENDPOINTS.branding]: { key: 'branding', player: false },
  [ENDPOINTS.region]: { key: 'region', player: false },
  [ENDPOINTS.currenciesPublic]: { key: 'currencies', player: false },
  [ENDPOINTS.avatarsPublic]: { key: 'avatars', player: false },
  [ENDPOINTS.me]: { key: 'me', player: true },
  [ENDPOINTS.profile]: { key: 'profile', player: true },
  [ENDPOINTS.walletBalances]: { key: 'balances', player: true },
  [ENDPOINTS.preferences]: { key: 'preferences', player: true },
});

const FRESH_MS = 6000;
const WAIT_MS = 2500;

let last = null;
let lastAt = 0;
/** The access token when the sync that produced `last` was asked (null = a visitor's). */
let lastToken = null;
let staleBefore = 0;
const waiters = new Set();

/* realtime.js registers how to ask for a state and whether the socket can answer one soon. */
let askSync = () => {};
let isActive = () => false;
export function connectLiveStore({ ask, active }) {
  askSync = ask;
  isActive = active;
}

function wake() {
  for (const w of [...waiters]) w();
}

export function publishLiveState(state, token, askedAt = Date.now()) {
  // A reply to a sync asked before the last write may predate it: not served.
  if (!state || askedAt < staleBefore) return;
  last = state;
  lastAt = Date.now();
  lastToken = token ?? null;
  wake();
}

/** C.CREDIT: the pushed balances replace the held ones, without making the rest look fresh. */
export function patchLiveBalances(credit) {
  if (!last?.signedIn || !last.balances) return false;
  last = { ...last, balances: { ...last.balances, ...credit } };
  return true;
}

/** Sign-in / sign-out, or the socket went down: nothing held answers for the new session. */
export function clearLiveState() {
  last = null;
  lastAt = 0;
  lastToken = null;
  wake();
}

/** A write went out: no state from before it answers a read. */
export function markLiveStale() {
  staleBefore = Date.now();
}

/** A write landed: stale as above, and a state built after it is asked for now. */
export function markLiveWritten() {
  markLiveStale();
  askSync();
}

export const liveState = () => last;

const copy = (value) => {
  try {
    return structuredClone(value);
  } catch {
    return value;
  }
};

/**
 * The value the socket holds for `path`, or `undefined` when it cannot answer.
 * With nothing fresh and the socket up (or still connecting), asks for a state
 * and waits up to `waitMs` for it, so a cold load does not fire the HTTP read
 * it is meant to replace.
 */
export async function liveRead(path, token, waitMs = WAIT_MS) {
  const read = SOCKET_READS[path];
  if (!read) return undefined;
  const fresh = () => Boolean(last) && Date.now() - lastAt <= FRESH_MS && lastAt >= staleBefore;
  const usable = () =>
    fresh() && (!read.player || (Boolean(last.signedIn) && Boolean(token) && Boolean(lastToken)));

  if (!usable()) {
    // A fresh state of another session (a sign-in the socket has not caught up with): HTTP now.
    if (fresh() || !isActive()) return undefined;
    askSync();
    await new Promise((resolve) => {
      const done = () => {
        clearTimeout(timer);
        waiters.delete(done);
        resolve();
      };
      const timer = setTimeout(done, waitMs);
      waiters.add(done);
    });
    if (!usable()) return undefined;
  }
  const value = last[read.key];
  return value === undefined || value === null ? undefined : copy(value);
}

/** Tests only. */
export function resetLiveStore() {
  clearLiveState();
  staleBefore = 0;
  waiters.clear();
  connectLiveStore({ ask: () => {}, active: () => false });
}
