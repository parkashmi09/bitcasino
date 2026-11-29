import { api } from './api';
import { ENDPOINTS } from './endpoints';

/**
 * The notice sound (as hash-game-exchange `services/chime.js`): the site
 * admin's Push -> soundUrl when one is set, else this build's
 * /sounds/notify.mp3. A second play inside GAP_MS is dropped, so two tabs' or
 * two transports' reports of one event chime once.
 */
const GAP_MS = 3000;

let audio = null;
let lastAt = 0;

function chime() {
  if (audio || typeof Audio === 'undefined') return audio;
  audio = new Audio('/sounds/notify.mp3');
  api(ENDPOINTS.pushPrompt, { auth: false })
    .then((prompt) => {
      if (prompt?.soundUrl) audio.src = prompt.soundUrl;
    })
    .catch(() => {});
  return audio;
}

/** Load it before the first notice. Safe to call repeatedly. */
export const primeChime = () => void chime();

/** Play once. A browser blocks sound until the player has clicked the page; that is silent. */
export function playChime() {
  const a = chime();
  const now = Date.now();
  if (!a || now - lastAt < GAP_MS) return;
  lastAt = now;
  try {
    a.currentTime = 0;
    Promise.resolve(a.play()).catch(() => {});
  } catch {
    /* no audio on this device */
  }
}
