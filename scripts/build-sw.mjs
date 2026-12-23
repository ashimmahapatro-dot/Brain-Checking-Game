// Post-build step: bundle the service worker and inject the precache manifest
// listing every file in out/. Runs after `next build` (static export).
import { build } from 'esbuild';
import { injectManifest } from '@serwist/build';
import { existsSync } from 'node:fs';

if (!existsSync('out/index.html')) {
  console.error('build-sw: out/index.html missing. Run `next build` first.');
  process.exit(1);
}

await build({
  entryPoints: ['src/pwa/sw.ts'],
  outfile: '.sw-build/sw.js',
  bundle: true,
  format: 'iife',
  target: 'es2020',
  minify: true,
  legalComments: 'none',
});

const { count, size, warnings } = await injectManifest({
  swSrc: '.sw-build/sw.js',
  swDest: 'out/sw.js',
  globDirectory: 'out',
  globPatterns: ['**/*.{html,txt,js,css,json,webmanifest,svg,png,ico,woff2}'],
  globIgnores: ['sw.js', 'sw.js.map'],
  injectionPoint: 'self.__SW_MANIFEST',
  // Hashed Next assets don't need a revision query.
  dontCacheBustURLsMatching: /^_next\/static\//,
  maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
});

for (const w of warnings) console.warn('build-sw warning:', w);
console.log(`build-sw: precached ${count} files, ${(size / 1024).toFixed(1)} KiB`);
