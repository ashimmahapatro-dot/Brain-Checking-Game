// URL prefix the app is served under: '' at a site root (local, tests),
// '/Brain-Checking-Game' on GitHub Pages. Set at build time by BASE_PATH
// (next.config.ts inlines it). Next adds it to <Link> hrefs itself; use
// withBase() for every other root-absolute URL (fetch, service worker, icons).
export const BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH ?? '';

export const withBase = (path: string): string => `${BASE_PATH}${path}`;
