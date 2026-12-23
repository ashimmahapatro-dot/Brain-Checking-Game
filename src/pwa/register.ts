import { withBase } from '@/lib/basePath';

// Registers the service worker in production builds only. Registration waits
// for the page's `load` event, so precaching (about 2.2 MiB) never competes
// with the first page's own scripts on a slow connection.
export function registerServiceWorker(): void {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;
  if (process.env.NODE_ENV !== 'production') return;
  const register = () =>
    navigator.serviceWorker.register(withBase('/sw.js'), { scope: withBase('/') }).catch((err: unknown) => {
      console.error('Service worker registration failed', err);
    });
  if (document.readyState === 'complete') void register();
  else window.addEventListener('load', () => void register(), { once: true });
}
