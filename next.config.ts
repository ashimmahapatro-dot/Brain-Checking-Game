import type { NextConfig } from 'next';

// Static export: no server features, so the app runs fully offline from out/.
// BASE_PATH serves it under a sub-path (GitHub Pages: /Brain-Checking-Game).
const basePath = process.env.BASE_PATH ?? '';

const nextConfig: NextConfig = {
  output: 'export',
  basePath,
  trailingSlash: true,
  images: { unoptimized: true },
  reactStrictMode: true,
  env: {
    // Always defined so it is inlined as a constant: '' in production, which
    // lets the bundler drop the test-hook branch and its chunk entirely.
    // Only scripts/build-e2e.mjs sets it to '1' for migration-failure tests.
    NEXT_PUBLIC_TEST_HOOKS: process.env.NEXT_PUBLIC_TEST_HOOKS ?? '',
    NEXT_PUBLIC_BASE_PATH: basePath,
  },
};

export default nextConfig;
