# PulseLife — Focus, Study & Food Library v2 Review

## 1. What Was Built

### Phase 1 — Focus Mode + Study Zone
- **Domain (`packages/domain/src/focus.ts`, `focus.test.ts`):** Pure timestamp-based elapsed/remaining calculations (`computeSessionElapsedSeconds`, `computeSessionRemainingSeconds` clamped >= 0 against backward clock jumps), Pomodoro cycle planner (`buildPomodoroCycle`, default 25/5 x4 -> 15m, customizable), midnight-crossing local day splitter (`splitSessionAcrossLocalDays`), daily streaks (`computeFocusStreaks`), and today/7d/30d/per-subject stats (`computeFocusStats`).
- **SQLite Layer (`apps/mobile/lib/sqlite-focus.ts`, `apps/mobile/test/sqlite-focus.test.mjs`):** Idempotent migrations (`study_subjects`, `focus_sessions` with `PRAGMA table_info` + `ALTER TABLE` for `paused_at`, `focus_settings`), subject CRUD/archive, session lifecycle (`start`, `pause`, `resume`, `finish`, manual add/edit/delete), and `clearFocusDataLocal()` on profile reset. Tested with a `node:sqlite` (`DatabaseSync`) harness.
- **Native Interruption Module (`apps/mobile/modules/pulselife-interruption/`):**
  - Requires a **development build / prebuild** (Expo Go does not load local native modules).
  - Android Kotlin (`PulseLifeInterruptionModule.kt`) + Expo config plugin (`withPulseLifeInterruption.js`).
  - iOS Swift (`PulseLifeInterruptionModule.swift`) with `SetFocusFilterIntent` (`AppIntents`, iOS 16+) and `FAMILY_CONTROLS_ENABLED = false` feature flag.
- **Notifications & Safety (`apps/mobile/lib/notifications.ts`, `app/_layout.tsx`):** Suppresses PulseLife's own daily check-in reminders during active sessions and restores them on finish/abandon/launch reconciliation; schedules end-of-session alerts on a `bypassDnd` `focus-alarm` Android channel.
- **Focus Tab (`apps/mobile/app/(tabs)/focus.tsx`):** `Focus | Study | Stats` sub-tabs, distraction-free full-screen timer (`expo-keep-awake`), kill-and-reconcile banner, subject management, session history, daily bar chart, Focus Settings modal, and iOS Study Focus setup guide.

### Phase 2 — Food Library v2 (Offline)
- **Build Pipeline & Quality Gate (`scripts/build-food-db.mjs`):** Builds `apps/mobile/assets/food-library.db` (1.30 MB, < 8 MB limit) from public-domain USDA FoodData Central SR Legacy CSVs: 3,690 foods (1,650 core + 340 per pack across `south_asian`, `east_asian`, `mediterranean`, `middle_eastern`, `latin_american`, `us_western`), USDA household `servings`, and 168 ingredient-computed dishes (`is_estimate = 1`). Quality gate enforces energy check (within 15% of `4P + 4C + 9F`, alcohol excepted), no duplicates, no negatives, per-100g sanity bounds, and minimum pack counts (wired into `.github/workflows/ci.yml`).
- **Offline SQLite v2 (`apps/mobile/lib/sqlite-food-v2.ts`, `apps/mobile/test/sqlite-food-v2.test.mjs`):** Region pack toggles, FTS5 search (when available in `expo-sqlite`) with indexed `LIKE` + Levenshtein-1 typo-tolerant fallback, favorites, recents, `user_meals` ("Save Meal"), `food_overrides`, and `copyMealsBetweenDatesLocal`.
- **UI & Meal Snap (`nutrition.tsx`, `profile.tsx`, `create-profile.tsx`, `sqlite.ts`):** `Search | Recent | Favs | My Meals | Dishes` tabs, household measure chips, **Copy Yday**, **Save Meal**, local macro override editor, region pack toggles, **Data Sources & Licences** modal, and household measure support (`"2 roti, 1 cup rice"`) in `analyzeMealTextOffline`.

### Phase 3 — Polish & Verification
- **Today Focus Card (`apps/mobile/app/(tabs)/index.tsx`):** Displays today's focus/study minutes, 7-day total, current streak, and a quick jump to the **Focus** tab.

---

## 2. Platform Limits & Honest Behaviour

- **All Android versions use the same documented calls:** `setNotificationPolicy(policy)` then `setInterruptionFilter(PRIORITY)`; `setInterruptionFilter(ALL)` to end. The result is **read back** from the system and reported (`code`: `ok` | `no_permission` | `not_applied` | `security_exception` | `exception`), never assumed.
  - **Android 15+ (targetSdk 35+):** the system turns those calls into an app-scoped *implicit* `AutomaticZenRule`, so PulseLife never touches the user's global DND settings (the mode appears under the app's name in system Modes). The earlier hand-built `AutomaticZenRule` (with an Activity as its "owner", which Android expects to be a `ConditionProviderService`) was removed; leftovers from it are cleaned up automatically.
  - **Android 14 and below:** the call changes the global state, so the user's previous filter **and policy** are saved and restored on session end or launch reconciliation.
- **Per-app Allow-List (Android):** No public third-party API exists to add specific apps to a `ZenPolicy` bypass list; PulseLife provides a deep-link to system mode settings instead.
- **iOS:** Third-party apps cannot enable or disable system Focus programmatically. PulseLife silences its own reminders, provides a one-time Study Focus setup guide with an optional `SetFocusFilterIntent` (`AppIntents`, iOS 16+) to react to the user's Study Focus, and keeps `FamilyControls` / Screen Time disabled behind `FAMILY_CONTROLS_ENABLED = false` (requires Apple's `com.apple.developer.family-controls` entitlement).

---

## 3. Permissions

- `android.permission.ACCESS_NOTIFICATION_POLICY` (optional; deep-linked to system settings — timer continues working without it)
- `POST_NOTIFICATIONS` (Android 13+ / iOS local timer & reminder notifications)
- `CAMERA` & Photo Library (`expo-camera`, `expo-image-picker` for barcode scanning and reference meal photos)

---

## 4. Data Sources & Licences

- **USDA FoodData Central (SR Legacy):** U.S. Department of Agriculture, Agricultural Research Service — Public Domain (CC0 1.0). All food macros and household portion weights are sourced directly from USDA CSVs; no nutrition values are invented.
- **Common Dishes:** Computed deterministically from USDA FoodData Central ingredient weights and explicitly flagged as `ESTIMATE`.

---

## 5. Manual Device Test Checklist

- [ ] **DND Permission Granted (Android 14 vs 15+):** Start Focus session -> verify Priority mode activates (15+: a mode named after the app appears in system Modes settings) -> verify starred/repeat calls and alarms still ring -> finish/abandon -> verify DND is restored.
- [ ] **DND Permission Denied:** Deny Notification Policy Access -> start Focus session -> verify honest banner appears and timer still counts down normally.
- [ ] **Kill App Mid-Session:** Start a Focus/Study session, force-kill the app, wait 2 minutes, relaunch -> verify kill-and-reconcile banner recovers elapsed time; test both **Resume** and **Discard** (and confirm DND is cleaned up on Discard or when launching with no active session).
- [ ] **Phone Reboot Mid-Session:** Start a session, reboot device, reopen PulseLife -> verify elapsed time from `started_at` reconciles cleanly and DND is restored on finish/discard.
- [ ] **Timezone / Midnight Crossing:** Run a session across midnight or shift device timezone -> verify `splitSessionAcrossLocalDays` attributes minutes to the correct local calendar days and `useTodayRollover` advances Today/Nutrition.
- [ ] **iOS Study Focus Setup:** Follow the guided setup in Focus -> attach `PulseLife Study Focus` filter -> toggle Study Focus in Control Center -> verify Focus screen detects the filter state.
- [ ] **Food Library v2 Upgrade:** Install over an existing build with custom foods and diary entries -> verify `food-library.db` copies cleanly, custom foods/entries are preserved, search aliases (`roti`, `dal`) and household measures work, and Data Sources & Licences opens in Profile.

---

## 6. DND fix and Away Detection (follow-up)

### What was wrong with "DND fails to turn on"
1. The JS wrapper caught every native exception and returned a generic *"Failed to enable system DND"*, hiding the real cause. It now returns the exception class and message plus a `code`.
2. On Android 15+ the native module built an `AutomaticZenRule` whose owner was `MainActivity`. Replaced with the documented implicit-rule path (see section 2).
3. Starting a session without access only showed a banner. Now: a one-time prompt with an *Open settings* button, a **Grant / Turn on Do Not Disturb** button inside the full-screen timer, and DND is **turned on automatically when the user returns from settings** with access granted (before, it stayed off until the next session).
4. *Resume* after the app was killed did not re-enable DND or the end-of-session alert. Fixed. Launching with no session in progress now always switches off any leftover PulseLife DND.
5. *App Allow-List (System)* silently did nothing on Android 11+ (an `resolveActivity` pre-check is blocked by package visibility). Fixed.
6. On Android <= 14 the user's previous **policy** (not just the filter) is now restored too.
7. Added **Focus Settings -> Do Not Disturb troubleshooting**: *Check status* (API level, targetSdk, device, access granted?, current system filter), *Test for 5 s*, *Access settings*.

**The native Android module changed, so the app must be rebuilt** (`npx expo prebuild --clean && npx expo run:android`). A JS reload alone keeps the old native code. The Kotlin could not be compiled in the review environment; build it and run the checklist below.

### Away detection (leaving the app during a session)
- Modes (Focus Settings): **Off | Gentle (default) | Strict**. Gentle counts each absence, sends a nudge notification (on the bypass-DND channel) and lowers the focus score; the timer keeps running. Strict pauses the timer while away and ends the session as *abandoned* after N minutes away (default 10, 0 = never).
- Settings: ignore absences under N seconds (default 5), nudge after N seconds (default 20), count a locked screen as a distraction (default off, Android).
- Android: a native helper reports whether the screen was on, which separates *locked the phone* from *left the app*. iOS cannot make that distinction (it reports both as background).
- **It cannot tell the home screen from another app** without Usage Access or an Accessibility service (both sensitive permissions); the UI therefore says "left the app". A precise mode via `UsageStatsManager` is intentionally not included.
- Deliberate trips (opening the DND access settings) are not counted. Calls can be excused with one tap.
- Persistence: each absence is written to `focus_interruptions` immediately; after the app is killed while away, the open absence is closed at relaunch and marked `unknown`.
- Shown: live "Left the app N x - M away" line in the timer, a "You left the app for ..." banner with *Excuse*, distractions in the history list, and a focus score in the session-saved summary.
- Tests: `packages/domain/src/focus-away.test.ts` (19), `apps/mobile/test/sqlite-focus.test.mjs` (10), `apps/mobile/test/away-detection.test.mjs` (13, runs the real hook against the real database with a fake clock/AppState).

### Extra device checklist
- [ ] Fresh install, access NOT granted: start a session -> prompt appears -> *Open settings* -> enable PulseLife -> return -> DND turns on without restarting the session.
- [ ] Settings -> *Check status* shows access granted and the correct API level; *Test for 5 s* turns DND on, then off.
- [ ] Android 15+: Settings -> Notifications -> Modes shows a mode for PulseLife while a session runs, and it disappears afterwards.
- [ ] Upgrade over the previous build: no leftover DND, old settings kept, away settings default to Gentle.
- [ ] Gentle: press Home for 30 s -> counter increments, nudge arrives, banner appears on return.
- [ ] Strict: press Home -> timer pauses and resumes on return; stay away past the limit -> session ends as abandoned.
- [ ] Lock the phone for a minute -> not counted by default; counted when the switch is on.
- [ ] Open the DND access settings from the app -> not counted as a distraction.
- [ ] Receive a call during a session -> *Excuse* removes it from the count.
- [ ] Kill the app while away, relaunch -> recovered-session banner; the absence is closed as unknown.
- [ ] iOS: only silences PulseLife's reminders; the *Left the app* counter works but cannot separate a locked screen. The Swift module has no podspec, so verify on a Mac that it links (otherwise `nativeAvailable` is false on iOS).
