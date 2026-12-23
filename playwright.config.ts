import { defineConfig, devices } from '@playwright/test';

// Run `node scripts/build-e2e.mjs` first. Tests serve the static exports:
//   out/            production build  -> port 4173
//   out-e2e-hooks/  test-hooks build  -> port 4174 (migration failure tests only)
// Low-RAM machine: one worker.
// Projects: chromium + mobile (all functional specs), migration (hooks build),
// firefox + webkit (smoke spec only), perf (§12 measurements, Chromium/CDP only).
const SPECIAL = /(migration|smoke|perf|pages)\.spec\.ts/;

export default defineConfig({
  testDir: 'tests/e2e',
  workers: 1,
  retries: 0,
  reporter: [['list']],
  use: { trace: 'retain-on-failure' },
  projects: [
    {
      name: 'chromium',
      testIgnore: SPECIAL,
      use: { ...devices['Desktop Chrome'], baseURL: 'http://localhost:4173' },
    },
    {
      name: 'mobile',
      testIgnore: SPECIAL,
      use: { ...devices['Pixel 7'], baseURL: 'http://localhost:4173' },
    },
    {
      name: 'migration',
      testMatch: /migration\.spec\.ts/,
      use: { ...devices['Desktop Chrome'], baseURL: 'http://localhost:4174' },
    },
    {
      name: 'firefox',
      testMatch: /smoke\.spec\.ts/,
      use: { ...devices['Desktop Firefox'], baseURL: 'http://localhost:4173' },
    },
    {
      name: 'webkit',
      testMatch: /smoke\.spec\.ts/,
      use: { ...devices['Desktop Safari'], baseURL: 'http://localhost:4173' },
    },
    {
      name: 'pages',
      testMatch: /pages\.spec\.ts/,
      use: { ...devices['Pixel 7'], baseURL: 'http://localhost:4175' },
    },
    {
      name: 'perf',
      testMatch: /perf\.spec\.ts/,
      use: { ...devices['Desktop Chrome'], baseURL: 'http://localhost:4173' },
    },
  ],
  webServer: [
    {
      command: 'npx serve out -l 4173 --no-clipboard',
      url: 'http://localhost:4173',
      reuseExistingServer: false,
      timeout: 60_000,
    },
    {
      command: 'npx serve out-e2e-hooks -l 4174 --no-clipboard',
      url: 'http://localhost:4174',
      reuseExistingServer: false,
      timeout: 60_000,
    },
    {
      command: 'npx serve out-pages -l 4175 --no-clipboard',
      url: 'http://localhost:4175/Brain-Checking-Game/',
      reuseExistingServer: false,
      timeout: 60_000,
    },
  ],
});
