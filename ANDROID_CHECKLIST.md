# BRAINFORGE – Android and low-end device checklist (manual)

I can't run these myself: they need a real phone. Tick each item and note the phone model, Android and Chrome versions.
Everything here is ₹0. Nothing needs an account unless you pick route B.

**Device:** ______ **Android:** ______ **Chrome:** ______ **RAM:** ______ **Date:** ______

## 1. Get the app onto the phone (pick one route)
An installable PWA needs `https://` or `localhost`. Your PC's address on Wi-Fi (`http://192.168.x.x`) is **not** enough: Chrome will open it but won't offer Install, and the service worker won't run.

**Route A: USB, no account (recommended)**
1. Install Android *platform-tools* (free, Apache-2.0) on the PC. On the phone, turn on Developer options → USB debugging, then connect the cable.
2. On the PC, in the project folder:
   ```powershell
   npm run build
   ```
   ```powershell
   npx serve out -l 4173
   ```
3. In a second terminal:
   ```powershell
   adb reverse tcp:4173 tcp:4173
   ```
4. On the phone, open Chrome at `http://localhost:4173`.
   - After the first full load the app works without the cable. Re-run `adb reverse` only to install an update.

**Route B: GitHub Pages (set up 2026-12-23 at your request)**
- On the phone, open Chrome at https://ashimmahapatro-dot.github.io/Brain-Checking-Game/ and wait for the first full load. Every push to `main` redeploys it (`.github/workflows/pages.yml`).
- Progress does **not** carry over between routes: `localhost` and the Pages address are separate sites to the browser. To move it, use Settings → Download backup on the old one, then Settings → Import backup file on the new one.
- The Pages address is shared by all of your GitHub project sites (same `github.io` origin), so their saved data and storage quota are shared too.

## 2. Install
- [ ] Chrome offers "Install app" (menu ⋮ → Install app / Add to Home screen).
- [ ] The home-screen icon shows the 3×3 grid, is not cropped, and has no white box (maskable icon).
- [ ] It opens full screen (standalone), with no browser address bar.
- [ ] The splash/background colour is dark (#0f1117), with no white flash.

## 3. Offline play
- [ ] Turn on airplane mode, then open the app from the home screen. Home loads.
- [ ] Every tab opens offline: Progress, Workout, Practice, Assessment, Settings, Charts (from Progress) and "How scoring works".
- [ ] Complete a full daily workout offline. The results screen shows a score.
- [ ] Progress shows the workout as complete, and the puzzle count went up.

## 4. Interruptions and data safety
- [ ] Start the assessment and answer about 10 items. Swipe the app away (kill it), reopen it, choose Assessment → Resume. The same item comes back, marked "Resumed".
- [ ] Mid-workout, lock the phone for a minute and unlock it: the timer and answers behave sensibly, with no double answer.
- [ ] Restart the phone: all progress is still there.
- [ ] Home → saved-data box: note whether it says the browser **agreed to keep** the data or **may clear** it. ______
- [ ] Settings → Download backup: the file appears in Downloads (`brainforge-backup-YYYY-MM-DD.json`).
- [ ] Settings → Import backup file: pick that file. The confirmation shows the right counts. Replace, then check that Progress matches.
- [ ] Warning to remember: uninstalling the app or clearing Chrome's site data deletes **all** saved progress, including the automatic backups. Only a downloaded file survives.

## 5. Touch and layout
- [ ] The bottom tab bar is fully visible and not hidden behind the gesture bar.
- [ ] Every button and answer option is easy to tap; nothing is mis-tapped.
- [ ] No sideways scrolling on any screen (including the long Progress page and the charts).
- [ ] Rotate to landscape: still usable.
- [ ] Switch the phone between dark and light theme: the app follows and stays readable.
- [ ] Turn on large font (Settings → Display → Font size, largest): text wraps, with nothing cut off.
- [ ] Turn on "Remove animations" (Accessibility): no animations play.

## 6. Low-end behaviour
Use the oldest or cheapest phone available. Close other apps first.
- [ ] Cold start from the home-screen icon (offline) to a usable Home screen: about ______ s (target ≤ 1 s from the service worker; record what you see).
- [ ] A full workout: no stutter when moving to the next puzzle, and no app reload. Puzzle figures draw sharply.
- [ ] Optional, precise: Chrome on the PC → `chrome://inspect` → the phone's tab → Performance / Memory panels. Record the JS heap at the start and end of a workout: ______ MB → ______ MB (target ≤ 80 MB, < 20 % growth).
- [ ] Battery saver on: the timer still counts down correctly.

## 7. Result
- Passed: ______ / ______
- Problems (screen, steps, what happened):
  -
