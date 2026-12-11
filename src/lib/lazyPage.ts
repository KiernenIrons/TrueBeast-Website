import { lazy, type ComponentType } from 'react';

// After a deploy, tabs that were already open still point at the old code files, which GitHub Pages no longer serves.
// Opening a page then fails to load its code and React renders nothing. Reload once instead: the fresh page
// gets the new files and lands on the same URL. The flag stops a reload loop if the file is really broken.
const FLAG = 'tb-chunk-reload';

export function reloadForNewVersion(): boolean {
  try {
    if (sessionStorage.getItem(FLAG)) return false;
    sessionStorage.setItem(FLAG, String(Date.now()));
  } catch { /* storage blocked: still try once */ }
  window.location.reload();
  return true;
}

export function lazyPage<T extends ComponentType<any>>(load: () => Promise<{ default: T }>) {
  return lazy(() => load().then(
    mod => { try { sessionStorage.removeItem(FLAG); } catch { /* ignore */ } return mod; },
    err => {
      if (reloadForNewVersion()) return new Promise<{ default: T }>(() => {}); // keep showing the loader until the reload
      throw err;
    },
  ));
}

/** For pages that stay open for hours without anyone touching them (OBS browser sources): check every few minutes
 *  whether a new version of the site went live, and reload into it. Does nothing in dev. Returns a stop function. */
export function watchForNewVersion(everyMs = 3 * 60_000): () => void {
  const mine = document.querySelector<HTMLScriptElement>('script[type="module"][src*="/assets/index-"]')?.src;
  if (!mine) return () => {};
  const myFile = new URL(mine).pathname;
  const check = () => fetch(`/?v=${Date.now()}`, { cache: 'no-store' })
    .then(r => (r.ok ? r.text() : ''))
    .then(html => {
      const live = html.match(/\/assets\/index-[\w-]+\.js/)?.[0];
      if (live && live !== myFile) window.location.reload();
    })
    .catch(() => { /* offline: try again next time */ });
  const t = setInterval(check, everyMs);
  return () => clearInterval(t);
}
