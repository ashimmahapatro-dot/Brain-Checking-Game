# BRAINFORGE – Performance report (PLAN.md §12)

_Measured 2026-12-23 by `tests/e2e/perf.spec.ts` on this Windows machine, Chromium 151.0.7922.34 (Playwright), production build served from `out/`. Raw numbers: `reports/performance.json`. Re-run with `npm run test:e2e` (the `perf` project)._

These are **lab measurements in emulated conditions**, Chromium only. They are not measurements on a real phone (see `ANDROID_CHECKLIST.md`).

## Summary
| Target (§12) | Result | Verdict |
|---|---|---|
| First load, Slow 4G + 4× CPU: LCP ≤ 3.0 s | Median per route 1.66 – 2.98 s | **Pass, thin margin.** Single runs reached 3.05 s (assessment, 1 of 3). |
| Repeat / offline load ≤ 1.0 s | Load event 0.10 – 0.30 s, LCP 0.06 – 0.56 s (4× CPU, offline, from the service worker) | **Pass** |
| Initial JS (gzip) ≤ 200 KB | 144 – 162 KB per route | **Pass** |
| JS heap during a full workout ≤ 80 MB, growth < 20 % | Peak 7.6 MB; 4.68 → 5.48 MB after GC (+17.2 %) | **Pass** (growth margin is small; absolute size is tiny) |
| Offline: every screen and a full workout work offline | Full 10-minute workout played offline, then the dashboard and all other screens loaded offline (desktop and Pixel 7 emulation) | **Pass** (`pwa.spec.ts`) |

## Conditions
- **First load:** a fresh browser context per run (empty cache, no service worker). Pixel-7-sized viewport (412×915, DPR 2.625, touch). DevTools "Slow 4G": 562.5 ms RTT, 1.44 Mbps down, 0.68 Mbps up. 4× CPU slowdown. 3 runs per route; the **median** is judged.
- **Repeat load:** after one visit installed the service worker, the network was switched off and each route loaded in full, with 4× CPU slowdown. "Load" is `loadEventEnd` from Navigation Timing.
- **LCP:** the browser's `largest-contentful-paint` entries, read 1 s after load.
- **Initial JS:** gzip (Node zlib, default level) of every `<script src>` in each route's exported HTML. `noModule` scripts are excluded: the legacy polyfill (~112 KB raw) is never downloaded by browsers that support modules. With it included, `/workout/` would count 200.5 KB.
- **Heap:** CDP `JSHeapUsedSize` while playing a 16-item, 10-minute workout. Start (first puzzle shown) and end (results shown) are taken after a forced GC; the peak is sampled after each item without GC.

## First load per route (Slow 4G + 4× CPU)
| Route | LCP median | LCP runs (ms) | Load event runs (ms) | Initial JS gzip |
|---|---|---|---|---|
| `/` (Welcome) | 1,660 ms | 1756, 1644, 1660 | 2436, 2407, 2417 | 144.1 KB |
| `/dashboard/` | 2,704 ms | 2968, 2676, 2704 | 2612, 2386, 2415 | 151.5 KB |
| `/workout/` | 2,976 ms | 2984, 2892, 2976 | 2545, 2518, 2577 | 161.9 KB |
| `/practice/` | 2,884 ms | 2588, 2884, 2932 | 2366, 2505, 2531 | 161.9 KB |
| `/assessment/` | 2,948 ms | 2928, 3048, 2948 | 2516, 2563, 2513 | 160.1 KB |
| `/analytics/` | 2,784 ms | 2784, 2904, 2600 | 2433, 2503, 2376 | 150.1 KB |
| `/settings/` | 2,668 ms | 2656, 2668, 2896 | 2326, 2417, 2344 | 147.5 KB |

## Repeat load, offline (4× CPU)
| Route | Load event | LCP |
|---|---|---|
| `/` | 119 ms | 64 ms |
| `/dashboard/` | 227 ms | 420 ms |
| `/workout/` | 103 ms | 292 ms |
| `/practice/` | 227 ms | 448 ms |
| `/assessment/` | 212 ms | 436 ms |
| `/analytics/` | 171 ms | 312 ms |
| `/settings/` | 295 ms | 564 ms |

## Changes made because of these measurements
1. **Assessment intro no longer waits for its 288 KB puzzle file.** The intro shows at once; Start / Resume enable when the file has loaded. First-load LCP went from 3,440 ms to a 2,948 ms median.
2. **Service worker registers after the page `load` event,** so its 2.2 MiB precache doesn't compete with the first page's scripts on a slow link. The measured effect was small: after this change, LCP is dominated by script parse and hydration under 4× CPU.
3. **Measurement correction:** `noModule` polyfills are excluded from "initial JS", as described above.

## Findings and risks
- **First-load LCP on the interactive screens (2.7–3.0 s) has little headroom.** The largest paint on those screens is the card that appears after the app hydrates and reads IndexedDB; on a 4× slower CPU that takes ~1.2 s after the HTML arrives. A real low-end phone may be slower or faster than this emulation. Ways to gain headroom later, if needed: render more of each screen's static text into the HTML, or trim shared client code. Not done now.
- **First visit downloads ~2.2 MiB in the background** (all puzzle banks, for offline play). On a metered connection that is a one-off cost; afterwards only changed files are fetched.
- **Heap growth 17 % over one workout** is under the 20 % target, but on a ~5 MB heap. A longer session (several workouts without reloading) was not measured.
- **Not measured:** Firefox and WebKit performance (smoke-tested for function only), real Android devices, Linux.
