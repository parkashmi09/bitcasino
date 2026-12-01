import { playChime } from './chime';

/**
 * OneSignal web push, as the other CFZ sites' `onesignal.js`, switched by this app's own gates
 * (`components/layout/PushPrompt.jsx`): the owner feature row `push_notifications` carries the
 * public App ID, and a site with push off never loads OneSignal's script.
 *
 * The backend sends to players by platform id (OneSignal's `external_id`); `setPushUser` ties this
 * browser to the signed-in player and unties it on sign-out, so the next person on a shared
 * machine does not receive the last one's messages.
 */
const SDK_URL = 'https://cdn.onesignal.com/sdks/web/v16/OneSignalSDK.page.js';

/** The App ID while push is on through OneSignal and configured, else null. */
export function pushAppId(row) {
  const appId = row?.variant === 'onesignal' ? row.config?.appId : null;
  return typeof appId === 'string' && /^[0-9a-fA-F-]{36}$/.test(appId) ? appId : null;
}

let started = false;
let ready = false;
// undefined = not known yet (session still restoring), null = signed out.
let user;

function deferred(fn) {
  window.OneSignalDeferred = window.OneSignalDeferred || [];
  window.OneSignalDeferred.push(async (OneSignal) => {
    try {
      await fn(OneSignal);
    } catch {
      /* the SDK refused (blocked, wrong origin): the site carries on without push */
    }
  });
}

const tie = async (OneSignal) => {
  if (user) await OneSignal.login(user);
  else if (user === null) await OneSignal.logout();
};

/** Load and start OneSignal. Safe to call again. */
export function startPush(appId) {
  if (started) return;
  started = true;
  const script = document.createElement('script');
  script.src = SDK_URL;
  script.defer = true;
  document.head.appendChild(script);
  deferred(async (OneSignal) => {
    await OneSignal.init({
      appId,
      // A local build is served over plain http; OneSignal refuses it otherwise.
      allowLocalhostAsSecureOrigin: ['localhost', '127.0.0.1'].includes(window.location.hostname),
      serviceWorkerPath: 'OneSignalSDKWorker.js',
    });
    ready = true;
    // Ours only while the site is open; playChime drops the socket notice's repeat of the same event.
    OneSignal.Notifications.addEventListener('foregroundWillDisplay', () => playChime());
    await tie(OneSignal);
  });
}

/** Tie this browser to a player id, or untie it (`null`). Before the SDK is up, the last call wins. */
export function setPushUser(id) {
  user = id == null ? null : String(id);
  if (ready) deferred(tie);
}

/** Ask the browser for permission; call from a click. */
export function requestPushPermission() {
  deferred((OneSignal) => OneSignal.Notifications.requestPermission());
}
