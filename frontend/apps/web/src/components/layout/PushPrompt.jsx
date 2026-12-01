import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { useAuth } from '@/auth/AuthProvider';
import { useGates } from '@/hooks/useGates';
import { api } from '@/lib/api';
import { ENDPOINTS } from '@/lib/endpoints';
import { subscribe } from '@/lib/socket';
import { pushAppId, requestPushPermission, setPushUser, startPush } from '@/lib/onesignal';
import './PushPrompt.css';

/**
 * Web push, only while the owner has it on and configured (`lib/onesignal.js`): starts the SDK,
 * ties the browser to the player, and shows the "allow notifications" soft-ask before the
 * browser's own dialog, so a "Not now" here costs nothing (a browser "Block" cannot be asked again).
 *
 * Copy, delay, cooldown and trigger come from site admin → Push notifications → Prompt & settings
 * (`GET /admin/push/prompt`): `on_visit` asks anyone, `after_login` a signed-in player,
 * `after_first_deposit` a player who has deposited.
 */
const DISMISSED_KEY = 'bc.push.dismissedAt';
const DAY_MS = 24 * 60 * 60 * 1000;

function readDismissed() {
  try {
    return Number(localStorage.getItem(DISMISSED_KEY)) || 0;
  } catch {
    return 0;
  }
}

export function PushPrompt() {
  const { status, user } = useAuth();
  const gates = useGates();
  const [prompt, setPrompt] = useState(null);
  const appId = pushAppId(gates.feature('push_notifications'));
  const signedIn = status === 'authenticated';
  // A demo account is thrown away: nothing is ever sent to it.
  const playerId = signedIn && !gates.demo ? user?.id : null;

  useEffect(() => {
    if (appId) startPush(appId);
  }, [appId]);

  useEffect(() => {
    if (appId && status !== 'loading') setPushUser(playerId);
  }, [appId, status, playerId]);

  useEffect(() => {
    if (!appId || status === 'loading' || status === 'password-change' || (signedIn && !playerId)) return undefined;
    if (typeof Notification === 'undefined' || Notification.permission !== 'default') return undefined;
    let alive = true;
    let timer = null;
    let offPush = null;

    api(ENDPOINTS.pushPrompt, { auth: false })
      .then((copy) => {
        if (!alive || !copy?.enabled) return;
        if (Date.now() - readDismissed() < (copy.cooldownDays || 0) * DAY_MS) return;
        const show = () => {
          timer = setTimeout(() => {
            if (Notification.permission === 'default') setPrompt(copy);
          }, (copy.delaySeconds || 0) * 1000);
        };
        if (copy.trigger === 'on_visit' || (copy.trigger === 'after_login' && playerId)) show();
        if (copy.trigger !== 'after_first_deposit' || !playerId) return;
        // Now if they have deposited, else when an approval's notification arrives.
        const check = () =>
          api(ENDPOINTS.firstDeposit)
            .then((terms) => {
              if (!alive || timer || !terms?.hasDeposited) return;
              offPush?.();
              show();
            })
            .catch(() => {});
        offPush = subscribe('notificationsUnread', check);
        check();
      })
      .catch(() => {});

    return () => {
      alive = false;
      clearTimeout(timer);
      offPush?.();
      setPrompt(null);
    };
  }, [appId, status, signedIn, playerId]);

  if (!prompt) return null;

  const later = () => {
    try {
      localStorage.setItem(DISMISSED_KEY, String(Date.now()));
    } catch {
      // Private mode: it asks again next visit.
    }
    setPrompt(null);
  };
  const allow = () => {
    requestPushPermission();
    setPrompt(null);
  };

  return (
    <div
      role="dialog"
      aria-labelledby="push-prompt-title"
      aria-describedby="push-prompt-text"
      className="fixed inset-x-4 top-4 z-[60] mx-auto grid max-w-96 gap-3 rounded-i-md border border-beerus bg-gohan p-4 shadow-lg"
    >
      <h2 id="push-prompt-title" className="font-primary text-base font-medium tracking-normal text-bulma">
        {prompt.title}
      </h2>
      <p id="push-prompt-text" className="text-sm text-trunks">
        {prompt.text}
      </p>
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="ghost" onClick={later}>
          {prompt.laterLabel}
        </Button>
        <Button onClick={allow}>{prompt.allowLabel}</Button>
      </div>
    </div>
  );
}
