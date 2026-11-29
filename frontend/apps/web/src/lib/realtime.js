import { tokenStore } from '@/auth/tokenStore';
import { decode, getSocket, subscribe } from './socket';
import { EVENTS } from './socketEvents';
import { invalidateSharedReads } from './api';
import {
  clearLiveState,
  connectLiveStore,
  liveState,
  markLiveStale,
  patchLiveBalances,
  publishLiveState,
} from './liveStore';
import { playChime, primeChime } from './chime';
import { toast } from './toast';

/**
 * SYNC_STATE, the pushes that re-ask it, and the notice chime — as
 * hash-game-exchange `services/realtime.js`, on this site's shared user socket
 * (`lib/socket.js`, which keeps `subscribe` handlers across a re-opened socket).
 *
 *   SYNC_STATE   { me, profile, balances, preferences } signed in, plus
 *                { flags, features, currencies, branding, avatars, region }
 *                for everyone, in one scrambled reply (backend modules/sync/sockets.js)
 *                -> lib/liveStore.js, which answers those GETs in api.js.
 *   asked        on connect, on CREDIT / accountUpdated / featuresUpdated /
 *                siteConfigUpdated / currenciesUpdated, every 30 s while
 *                visible, when the tab comes back, and when liveStore asks.
 *   notificationsUnread with a `notification`: chime + toast of its title.
 *
 * THE REPLY IS SCRAMBLED, NOT ENCRYPTED: `d` = base64(JSON XOR
 * sha256(`${socket.id}:${SALT}`)). The salt is in this bundle; it only keeps a
 * devtools frame from reading as JSON.
 */
const SYNC_STATE = '3b84d3951808e13e1b8c65a67d6b7235';
const SALT = 'p567.sync.v1';
const TICK_MS = 30_000;
const ACK_MS = 8000;
const PUSHES = ['accountUpdated', 'featuresUpdated', 'siteConfigUpdated', 'currenciesUpdated'];
const BAD_NEWS = /_(rejected|failed)$/;

let started = false;
let inFlight = false;
/** Wanted while one was in flight: that reply may predate what wanted it, so ask again. */
let again = false;
/** A connect_error since the last connect: reads go to HTTP rather than wait. */
let failed = false;
/** When the last CREDIT landed: a sync asked before it carries older balances. */
let pushedAt = 0;
let keyFor = { id: null, key: null };
const toasted = new Set();

async function keyOf(id) {
  if (keyFor.id === id) return keyFor.key;
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${id}:${SALT}`));
  keyFor = { id, key: new Uint8Array(digest) };
  return keyFor.key;
}

export async function unscramble(d, id) {
  const key = await keyOf(id);
  const bytes = Uint8Array.from(atob(d), (c) => c.charCodeAt(0));
  for (let i = 0; i < bytes.length; i += 1) bytes[i] ^= key[i % key.length];
  return JSON.parse(new TextDecoder().decode(bytes));
}

const token = () => tokenStore.getAccess() ?? null;

function sync() {
  const socket = getSocket('user');
  if (!socket.connected || inFlight) return;
  inFlight = true;
  const id = socket.id;
  const askedAt = Date.now();
  const askedWith = token();
  socket.timeout(ACK_MS).emit(SYNC_STATE, null, (err, frame) => {
    inFlight = false;
    if (again) {
      again = false;
      sync();
    }
    if (err) return;
    let body;
    try {
      body = decode(frame);
    } catch {
      return;
    }
    if (body?.status !== true || typeof body.d !== 'string') return;
    unscramble(body.d, id).then(
      (state) => {
        // Signed in or out since it was asked: the reply is the other session's.
        if (Boolean(askedWith) !== Boolean(token())) return;
        // Asked before a CREDIT: keep the pushed balances, not this older read's.
        const pushed = askedAt < pushedAt ? liveState()?.balances : null;
        publishLiveState(pushed ? { ...state, balances: pushed } : state, askedWith, askedAt);
      },
      () => {},
    );
  });
}

function syncSoon() {
  if (inFlight) again = true;
  else sync();
}

const syncIfVisible = () => {
  if (document.visibilityState === 'visible') syncSoon();
};

/* `{ status, credit: { inr, usdt, … } }` (backend wallet.service creditPayload). useWallet applies
   it to its own state; this keeps the held state in step so a re-read answers the same. */
function applyCredit(data) {
  if (data?.credit && typeof data.credit === 'object') {
    const moved = Object.fromEntries(
      Object.entries(data.credit).map(([code, value]) => [code.toUpperCase(), value]),
    );
    if (patchLiveBalances(moved)) pushedAt = Date.now();
  }
  syncSoon();
}

/* An owner / operator save: whatever is held or shared from before it is stale. */
function applySitePush() {
  invalidateSharedReads();
  markLiveStale();
  syncSoon();
}

/* `{ status, unread, notification: { id, kind, title } }` (backend notifyPlayer). A frame with
   no `notification` is only a count; the bell's own subscriber re-reads either way. */
export function applyNotice(data) {
  const notice = data?.notification;
  if (!notice?.title) return;
  // Two tabs, or a reconnect replay, must not toast one notice twice.
  const id = String(notice.id ?? `${notice.kind}:${notice.title}`);
  if (toasted.has(id)) return;
  toasted.add(id);
  if (toasted.size > 200) toasted.delete(toasted.values().next().value);
  playChime();
  (BAD_NEWS.test(String(notice.kind ?? '')) ? toast.error : toast.success)(notice.title);
}

/** Once, at start-up (main.jsx). The user socket is opened for everyone. */
export function startRealtime() {
  if (started || typeof window === 'undefined') return;
  started = true;
  connectLiveStore({
    ask: syncSoon,
    active: () => {
      const socket = getSocket('user');
      return socket.connected || (socket.active && !failed);
    },
  });
  subscribe('connect', () => {
    failed = false;
    syncSoon();
  });
  subscribe('connect_error', () => {
    failed = true;
  });
  subscribe(EVENTS.CREDIT, applyCredit);
  PUSHES.forEach((event) => subscribe(event, applySitePush, 'user'));
  subscribe('notificationsUnread', applyNotice, 'user');
  let signedIn = Boolean(token());
  tokenStore.subscribe(() => {
    if (signedIn === Boolean(token())) return; // a refresh rotates the token for the same player
    signedIn = !signedIn;
    clearLiveState();
    if (signedIn) primeChime();
  });
  if (signedIn) primeChime();
  setInterval(syncIfVisible, TICK_MS);
  document.addEventListener('visibilitychange', syncIfVisible);
  syncSoon();
}
