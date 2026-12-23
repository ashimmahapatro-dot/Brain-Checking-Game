/// <reference lib="webworker" />
// Service worker source. Bundled by esbuild and given its precache list by
// scripts/build-sw.mjs after `next build`, so it works with the static export
// regardless of the bundler Next uses.
import { Serwist, type PrecacheEntry } from 'serwist';

declare const self: ServiceWorkerGlobalScope & {
  __SW_MANIFEST: (PrecacheEntry | string)[];
};

const serwist = new Serwist({
  precacheEntries: self.__SW_MANIFEST,
  precacheOptions: {
    cleanupOutdatedCaches: true,
    // Next client navigation adds ?_rsc=... to payload requests.
    ignoreURLParametersMatching: [/.*/],
    directoryIndex: 'index.html',
  },
  skipWaiting: true,
  clientsClaim: true,
  navigationPreload: false,
});

serwist.addEventListeners();
