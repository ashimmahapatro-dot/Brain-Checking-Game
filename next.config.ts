import type { NextConfig } from 'next';

// Static export: no server features, so the app runs fully offline from out/.
const nextConfig: NextConfig = {
  output: 'export',
  trailingSlash: true,
  images: { unoptimized: true },
  reactStrictMode: true,
  env: {
    // Always defined so it is inlined as a constant: '' in production, which
    // lets the bundler drop the test-hook branch and its chunk entirely.
    // Only scripts/build-e2e.mjs sets it to '1' for migration-failure tests.
    NEXT_PUBLIC_TEST_HOOKS: process.env.NEXT_PUBLIC_TEST_HOOKS ?? '',
  },
};

export default nextConfig;
