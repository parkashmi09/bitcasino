import { useEffect } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { ENDPOINTS, path } from '@/lib/endpoints';
import { subscribe } from '@/lib/socket';
import { queryKeys } from './keys';

/**
 * The player's own inbox (`GET /user/notifications`): deposits approved,
 * bonuses credited, staff broadcasts… Server-side read state, unlike the public
 * announcement feed in `queries/live.js`, whose read set lives in localStorage.
 *
 * Same contract as hash-game-exchange `services/notification.js`: rows
 * `{id, title, body, type, read, createdAt}`; `POST /:id/read` and `/read-all`
 * are the only writes. A new row is pushed to the player's sockets as
 * `notificationsUnread` `{unread, notification?}`: the count is set from it, the list re-read only
 * when it carries a new notice, and both re-read on a socket (re)connect. No poll.
 */

const INBOX_STALE_MS = 60 * 1000;

/** A backend row as the notifications page draws it. The id stays a string (bigint on the wire). */
export const toInboxItem = (row) => ({
  id: `n:${row?.id}`,
  serverId: String(row?.id ?? ''),
  title: String(row?.title ?? ''),
  body: String(row?.body ?? ''),
  at: row?.createdAt ?? null,
  read: Boolean(row?.read),
});

export function useInbox({ enabled = true } = {}) {
  const client = useQueryClient();

  useEffect(() => {
    if (!enabled) return undefined;
    const offs = [
      subscribe('notificationsUnread', (frame) => {
        if (Number.isFinite(Number(frame?.unread))) client.setQueryData(queryKeys.account.unread(), { unread: Number(frame.unread) });
        if (frame?.notification) client.invalidateQueries({ queryKey: queryKeys.account.notifications(), exact: true });
      }),
      // A push missed while down: the list and the count (a prefix of the list's key) again.
      subscribe('connect', () => client.invalidateQueries({ queryKey: queryKeys.account.notifications() })),
    ];
    return () => offs.forEach((off) => off());
  }, [client, enabled]);

  return useQuery({
    queryKey: queryKeys.account.notifications(),
    queryFn: ({ signal }) => api(ENDPOINTS.notifications, { query: { limit: 50 }, signal }),
    select: (rows) => (Array.isArray(rows) ? rows : []).map(toInboxItem),
    enabled,
    staleTime: INBOX_STALE_MS,
    retry: false,
  });
}

/** `id` = one row's `serverId`; none = every unread row. */
export function useMarkInboxRead() {
  const client = useQueryClient();

  return useMutation({
    mutationFn: (id) =>
      api(id ? path(ENDPOINTS.notificationRead, { id }) : ENDPOINTS.notificationsReadAll, { method: 'POST' }),
    retry: false,
    onSuccess: () => client.invalidateQueries({ queryKey: queryKeys.account.notifications() }),
  });
}
