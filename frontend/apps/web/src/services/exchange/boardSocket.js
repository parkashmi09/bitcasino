import { io } from 'socket.io-client';
import { SOCKET_BASE } from './site';
import { SPORTS_SOCKET_PATH } from './balanceSocket';

/**
 * ─── Sport boards pushed (sports socket) ─────────────────────────────────────────────────
 *
 * sports-service pushes the lobby's boards (backend modules/odds-events/sockets/boardPush.mjs):
 *
 *   client → 'subscribeSport' {sid} / 'unsubscribeSport' {sid}   (again on every reconnect)
 *   server → 'sportBoard' {sid, status, body, at}   the REST cricket/all-data reply, when it changed
 *   server → 'sportBoard' {sid, at}                 heartbeat (~2 s) while it did not
 *
 * ONE socket for every board on the page (the lobby's "all" view shows four); it closes when the
 * last board unsubscribes. No login: a board is the same for every viewer.
 */
let socket = null;
const subs = new Map(); // sid → Set<{ onBoard, onStatus }>

function ensureSocket() {
  if (socket) return socket;
  socket = io(SOCKET_BASE || undefined, {
    path: SPORTS_SOCKET_PATH,
    transports: ['websocket'],
    forceNew: true,
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 1000,
    reconnectionDelayMax: 5000,
  });
  const status = (up) => subs.forEach((set) => set.forEach((s) => s.onStatus?.(up)));
  socket.on('connect', () => {
    subs.forEach((_set, sid) => socket.emit('subscribeSport', { sid }));
    status(true);
  });
  socket.on('disconnect', () => status(false));
  socket.on('connect_error', () => status(false));
  socket.on('sportBoard', (m) => subs.get(String(m?.sid))?.forEach((s) => s.onBoard(m)));
  return socket;
}

/**
 * @param {{ sid:number|string, onBoard:(m:{ status?:number, body?:object, at:string }) => void,
 *   onStatus?:(connected:boolean) => void }} p
 * @returns {() => void} unsubscribe
 */
export function subscribeSportBoard({ sid, onBoard, onStatus }) {
  const key = String(sid);
  const entry = { onBoard, onStatus };
  const s = ensureSocket();
  if (!subs.has(key)) {
    subs.set(key, new Set());
    if (s.connected) s.emit('subscribeSport', { sid: key });
  }
  subs.get(key).add(entry);
  if (s.connected) onStatus?.(true);
  return () => {
    const set = subs.get(key);
    if (!set) return;
    set.delete(entry);
    if (set.size) return;
    subs.delete(key);
    if (socket?.connected) socket.emit('unsubscribeSport', { sid: key });
    if (!subs.size) {
      socket?.disconnect();
      socket = null;
    }
  };
}
