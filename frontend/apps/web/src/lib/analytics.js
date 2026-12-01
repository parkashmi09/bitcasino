/**
 * The owner's Google tag (owner panel → Features → Analytics; backend featureCatalogue ANALYTICS).
 * Its public id arrives with the feature row of `GET /admin/features/public`
 * (`{feature: 'analytics', variant: 'gtm' | 'gtag', config: {containerId | measurementId}}`), so
 * nothing is hard-coded in the HTML and a site with analytics off never loads a Google script.
 * Loaded once per page: turning it off takes effect on the next load (a loaded tag cannot be unloaded).
 */
const TAGS = {
  gtm: { field: 'containerId', pattern: /^GTM-[A-Z0-9]{4,12}$/, src: 'https://www.googletagmanager.com/gtm.js?id=' },
  gtag: { field: 'measurementId', pattern: /^G-[A-Z0-9]{4,12}$/, src: 'https://www.googletagmanager.com/gtag/js?id=' },
};

/** `{variant, id, src}` for a row whose id passes the owner panel's own pattern, else null. */
export function tagOf(row) {
  const tag = Object.hasOwn(TAGS, row?.variant ?? '') ? TAGS[row.variant] : null;
  const id = tag && row.config?.[tag.field];
  // Never put an unchecked string in a script URL.
  return typeof id === 'string' && tag.pattern.test(id) ? { variant: row.variant, id, src: tag.src + id } : null;
}

let loaded = false;

export function startAnalytics(row) {
  const tag = tagOf(row);
  if (loaded || !tag) return;
  loaded = true;

  window.dataLayer = window.dataLayer || [];
  if (tag.variant === 'gtm') {
    window.dataLayer.push({ 'gtm.start': Date.now(), event: 'gtm.js' });
  } else {
    window.gtag = function gtag() {
      // gtag.js reads the `arguments` object itself, not an array.
      window.dataLayer.push(arguments);
    };
    window.gtag('js', new Date());
    window.gtag('config', tag.id);
  }
  const script = document.createElement('script');
  script.async = true;
  script.src = tag.src;
  document.head.appendChild(script);
}
