'use strict';

/**
 * Should the edge refuse this URL as a reach for the internal surface?
 *
 * The proxy forwards `new URL(req.originalUrl, base)` (proxy.js), and WHATWG URL
 * parsing turns `\` into `/` and resolves `..` / `%2e%2e` segments — so
 * `/api/v1/user/..\..\..\internal\user/x` arrives upstream as `/internal/user/x`
 * while the raw path never shows `/internal/`. The check therefore runs on that
 * same normalised pathname, and any URL carrying a backslash (raw or `%5c`) or a
 * dot segment is refused outright: no real client route needs one.
 */
function isInternalReach(originalUrl) {
  const raw = String(originalUrl ?? '').split(/[?#]/)[0];
  if (/\\|%5c/i.test(raw)) return true;
  if (/(^|\/)(\.|%2e){1,2}(\/|$)/i.test(raw)) return true;

  let pathname;
  try {
    pathname = new URL(String(originalUrl ?? ''), 'http://gateway.invalid').pathname;
  } catch {
    return true;
  }
  const internal = /(^|\/)internal(\/|$)/i;
  if (internal.test(pathname)) return true;
  try {
    return internal.test(decodeURIComponent(pathname));
  } catch {
    // Malformed escapes: nothing legitimate sends them.
    return true;
  }
}

module.exports = { isInternalReach };
