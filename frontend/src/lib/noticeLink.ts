/**
 * "Open in the CRM" links in email alerts are /?notice=<id>. When the person isn't signed in,
 * the link goes through /login and Google sign-in, so the id is kept in this browser tab
 * (sessionStorage) until the app has loaded and can open it.
 */
const KEY = 'dabaran-crm-open-notice';

/** Login page: remember the notice from the link, if any. */
export function rememberNoticeLink(search: string) {
  const id = new URLSearchParams(search).get('notice');
  if (id) sessionStorage.setItem(KEY, id);
}

/** App: the notice to open (from the address or remembered through sign-in), read once. */
export function takeNoticeLink(): string | null {
  const fromUrl = new URLSearchParams(window.location.search).get('notice');
  if (fromUrl) window.history.replaceState(null, '', window.location.pathname);
  const remembered = sessionStorage.getItem(KEY);
  sessionStorage.removeItem(KEY);
  return fromUrl || remembered;
}
