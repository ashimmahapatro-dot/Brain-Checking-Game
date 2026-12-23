import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { expect, test, type Browser, type CDPSession, type Page } from '@playwright/test';
import { answer } from './helpers';

// §12 performance measurements (Chromium + DevTools protocol). Results go to
// reports/performance.json; PERFORMANCE_REPORT.md summarises them.
// Targets are checked with soft assertions so every number is still recorded.

const ROUTES = ['/', '/dashboard/', '/workout/', '/practice/', '/assessment/', '/analytics/', '/settings/'];
const OUT = path.resolve(__dirname, '../../out');
const REPORT = path.resolve(__dirname, '../../reports/performance.json');

// Chrome DevTools "Slow 4G" preset (the same numbers Lighthouse uses for mobile).
const SLOW_4G = {
  offline: false,
  latency: 150 * 3.75,
  downloadThroughput: ((1.6 * 1024 * 1024) / 8) * 0.9,
  uploadThroughput: ((750 * 1024) / 8) * 0.9,
};
const CPU_SLOWDOWN = 4;
const RUNS = 3;

const TARGETS = { firstLcpMs: 3000, repeatLoadMs: 1000, initialJsGzipKb: 200, heapMb: 80, heapGrowth: 0.2 };

async function throttle(page: Page, network: boolean): Promise<CDPSession> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: CPU_SLOWDOWN });
  if (network) {
    await cdp.send('Network.enable');
    await cdp.send('Network.emulateNetworkConditions', SLOW_4G);
  }
  return cdp;
}

/** LCP of the current page (buffered entries; read 1 s after the page settles). */
function lcp(page: Page): Promise<number> {
  return page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        let v = 0;
        new PerformanceObserver((list) => {
          for (const e of list.getEntries()) v = e.startTime;
        }).observe({ type: 'largest-contentful-paint', buffered: true });
        setTimeout(() => resolve(v), 1000);
      }),
  );
}

const navTiming = (page: Page) =>
  page.evaluate(() => {
    const n = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming;
    return { domContentLoaded: n.domContentLoadedEventEnd, load: n.loadEventEnd };
  });

function htmlFor(route: string): string {
  return readFileSync(path.join(OUT, route === '/' ? 'index.html' : `${route.replace(/^\/|\/$/g, '')}/index.html`), 'utf8');
}

/**
 * gzip size of every <script src> in the route's exported HTML that a modern
 * browser downloads on first load. `noModule` scripts (legacy polyfills) are
 * skipped by every browser that supports modules, so they are not counted.
 */
function initialJs(route: string) {
  const srcs = [...htmlFor(route).matchAll(/<script([^>]*)>/g)]
    .filter((m) => !/\bnoModule\b/i.test(m[1]!))
    .map((m) => /\bsrc="([^"]+)"/.exec(m[1]!)?.[1])
    .filter((s): s is string => !!s);
  const files = [...new Set(srcs)].map((s) => {
    const buf = readFileSync(path.join(OUT, s.split('?')[0]!));
    return { src: s, raw: buf.length, gzip: gzipSync(buf).length };
  });
  return { route, files: files.length, rawKb: files.reduce((s, f) => s + f.raw, 0) / 1024, gzipKb: files.reduce((s, f) => s + f.gzip, 0) / 1024 };
}

async function firstLoad(browser: Browser, route: string) {
  const context = await browser.newContext({ baseURL: 'http://localhost:4173', viewport: { width: 412, height: 915 }, deviceScaleFactor: 2.625, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  await throttle(page, true);
  await page.goto(route, { waitUntil: 'load' });
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  const result = { route, lcpMs: Math.round(await lcp(page)), ...(await navTiming(page)) };
  await context.close();
  return result;
}

test('§12 performance measurements', async ({ browser }) => {
  test.setTimeout(600_000);
  const report: Record<string, unknown> = {
    measuredAt: new Date().toISOString(),
    browser: `Chromium ${browser.version()}`,
    conditions: { firstLoad: 'Slow 4G (562.5 ms RTT, 1.44 Mbps down) + 4× CPU slowdown, Pixel-7-sized viewport, empty cache, no service worker', repeat: 'offline, served by the service worker, 4× CPU slowdown' },
    targets: TARGETS,
  };

  // 1. Initial JS per route.
  const js = ROUTES.map(initialJs);
  report.initialJs = js;

  // 2. First load, throttled: 3 fresh runs per route, judged on the median.
  const first = [];
  for (const r of ROUTES) {
    const runs = [];
    for (let i = 0; i < RUNS; i++) runs.push(await firstLoad(browser, r));
    const lcps = runs.map((x) => x.lcpMs).sort((a, b) => a - b);
    first.push({ route: r, lcpMs: lcps[Math.floor(RUNS / 2)]!, lcpRunsMs: runs.map((x) => x.lcpMs), loadRunsMs: runs.map((x) => Math.round(x.load)) });
  }
  report.firstLoad = first;

  // 3. Repeat load, offline from the service worker.
  const ctx = await browser.newContext({ baseURL: 'http://localhost:4173' });
  const page = await ctx.newPage();
  await page.goto('/');
  await page.waitForFunction(async () => {
    await navigator.serviceWorker.ready;
    return navigator.serviceWorker.controller !== null;
  });
  await ctx.setOffline(true);
  await throttle(page, false);
  const repeat = [];
  for (const r of ROUTES) {
    await page.goto(r, { waitUntil: 'load' });
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    repeat.push({ route: r, lcpMs: Math.round(await lcp(page)), ...(await navTiming(page)) });
  }
  report.repeatOffline = repeat;
  await ctx.close();

  // 4. JS heap across a full 10-minute workout (no throttling; heap does not depend on CPU speed).
  const hctx = await browser.newContext({ baseURL: 'http://localhost:4173' });
  const hp = await hctx.newPage();
  const cdp = await hctx.newCDPSession(hp);
  await cdp.send('Performance.enable');
  const heap = async (gc: boolean) => {
    if (gc) await cdp.send('HeapProfiler.collectGarbage');
    const { metrics } = await cdp.send('Performance.getMetrics');
    return metrics.find((m) => m.name === 'JSHeapUsedSize')!.value / (1024 * 1024);
  };
  await hp.goto('/workout/');
  await hp.getByRole('radio', { name: '10 min' }).click();
  await hp.getByRole('button', { name: 'Start workout' }).click();
  await expect(hp.getByTestId('puzzle')).toBeVisible();
  const startMb = await heap(true);
  const total = Number((await hp.getByTestId('progress').textContent())!.match(/of (\d+)/)![1]);
  let peakMb = startMb;
  for (let i = 0; i < total; i++) {
    await answer(hp, i % 3 === 2 ? 'wrong' : 'correct');
    await hp.getByTestId('feedback').getByRole('button', { name: 'Next' }).click();
    peakMb = Math.max(peakMb, await heap(false));
  }
  await expect(hp.getByTestId('session-results')).toBeVisible();
  const endMb = await heap(true);
  report.heap = { items: total, startMb: +startMb.toFixed(2), endMb: +endMb.toFixed(2), peakMb: +peakMb.toFixed(2), growth: +((endMb - startMb) / startMb).toFixed(3), note: 'start and end after a forced GC; peak sampled after each item without GC' };
  await hctx.close();

  mkdirSync(path.dirname(REPORT), { recursive: true });
  writeFileSync(REPORT, JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));

  for (const j of js) expect.soft(j.gzipKb, `initial JS ${j.route}`).toBeLessThanOrEqual(TARGETS.initialJsGzipKb);
  for (const f of first) expect.soft(f.lcpMs, `first-load median LCP ${f.route}`).toBeLessThanOrEqual(TARGETS.firstLcpMs);
  for (const r of repeat) expect.soft(r.load, `offline repeat load ${r.route}`).toBeLessThanOrEqual(TARGETS.repeatLoadMs);
  expect.soft(peakMb, 'peak JS heap (MB)').toBeLessThanOrEqual(TARGETS.heapMb);
  expect.soft((endMb - startMb) / startMb, 'heap growth').toBeLessThan(TARGETS.heapGrowth);
});
