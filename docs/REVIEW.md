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

---

## 7. v2 Upgrades (Food Audit, Indian Diet, Search-First Workout, Study Analytics, App Blocking)

### What Was Built
- **Phase 0 & 1 — Food Data Pipeline Fix + Indian Foods & Dishes (`scripts/build-food-db.mjs`, `scripts/food-data/curated-dishes.mjs`, `indian-foods.mjs`, `indian-dishes.mjs`, `docs/FOOD-DATA.md`):**
  - Eliminated naive substring ingredient resolution and suffix padding; every dish ingredient resolves by explicit ID/exact name with a deny-list guard and plausibility gate (`2,475` foods, `206` distinct dishes, `0.96 MB`).
  - Word-boundary / prefix alias search in `sqlite-food-v2.ts` prevents `"roti"` -> rotisserie or `"dahi"` -> candy coating; diary entries store their own macro snapshot so history is never altered by seed updates.
  - Added Indian staples, dals, rotis/parathas, paneer, soya chunks, fish/meat, snacks, quick category filter chips in `nutrition.tsx`, and Hindi/Hinglish household measures in `analyzeMealTextOffline`.
- **Phase 2 — Search-First Workout Logging + My Routines (`packages/domain/src/workout.ts`, `apps/mobile/lib/exercises-seed.json`, `sqlite-fitness.ts`, `workout.tsx`, `index.tsx`):**
  - Removed `"Up next"` and all exercise auto-selection; Active Session is search-first with muscle chips, last-session prefill, and `"Add custom exercise"` (`custom_` IDs preserved across catalog upserts).
  - Expanded bundled catalog to **157 exercises** with movement-pattern tags and aliases (`bench`, `ohp`, `rdl`, `lat pulldown`).
  - Added `workout_routines` & `workout_routine_exercises`, `"Session saved"` -> `"Save as routine"` / `"Update routine"` (`deriveRoutineFromSession`), `"My Routines"` management, and pinned routine on Today (`"Log a workout"` fallback).
- **Phase 3 — Study Analytics, Personal Records & Offline Friends (`packages/domain/src/study-analytics.ts`, `study-share.ts`, `sqlite-focus.ts`, `focus.tsx`, `docs/LEADERBOARD-BACKEND.md`):**
  - Local hour-of-day splitting across midnight/DST, 30d/90d toggle, 24h bar chart, 7×24 weekday×hour heatmap, Best Hour / Best Weekday / Golden Window, and 7-active-day minimum threshold.
  - Personal Records (Longest Session, Best Day, Best Week, Longest Streak, Best Focus Score, Most-Studied Subject).
  - Offline `PLW1:` share codes & QR scan (`expo-camera`) with strict validation and explicit **"Self-reported — cannot be verified"** copy; documented future server requirements in `docs/LEADERBOARD-BACKEND.md`.
- **Phase 4 — App Blocking (`modules/pulselife-appblock`, `packages/domain/src/app-block.ts`, `sqlite-appblock.ts`, `app-blocker.ts`, `app/blocked.tsx`, `focus.tsx`, `docs/APP-BLOCKING.md`):**
  - Event-driven Android `AccessibilityService` (`TYPE_WINDOW_STATE_CHANGED`, no polling) behind a swappable `AppBlockerBackend` interface.
  - Never-block safety list (PulseLife, SystemUI, Settings, default launcher, default dialer/in-call UI, emergency), `<queries>` for `MAIN`+`LAUNCHER` (no `QUERY_ALL_PACKAGES`), Prominent Disclosure before Accessibility Settings, Android 13+ restricted-settings help, mid-session disable warning, 30s-delayed Emergency Access (5m, 1 app, recorded as distraction), and separate blocked-attempt counters.
  - iOS Family Controls (`ManagedSettings`) gated behind `PULSELIFE_IOS_FAMILY_CONTROLS` (off by default); UI honestly reports unavailability without Apple's entitlement.

### Additional Permissions & Data Sources
- **Android `BIND_ACCESSIBILITY_SERVICE` (`PulseLifeAppBlockService`):** Optional; requires Prominent Disclosure + Play Console Permissions Declaration Form for Play distribution. Alternative `UsageStatsManager` + overlay documented in `docs/APP-BLOCKING.md`.
- **Android `<queries>` (`MAIN` + `LAUNCHER`):** Narrower than `QUERY_ALL_PACKAGES` to list installed launchable apps.
- **Food Sources:** USDA FoodData Central (CC0 1.0 Public Domain); see `docs/FOOD-DATA.md` for IFCT 2017 licensing notes and recipe assumptions.

### Manual Device Checklists (Phases 0–4)
- **Routines & Search-First Workout:**
  - [ ] Open Workout tab -> confirm no exercise is auto-selected and `"Search an exercise to start"` is shown.
  - [ ] Search `"ohp"`, `"rdl"`, `"bench"` -> verify alias matches; search a nonsense name -> tap **Add custom exercise** -> verify `custom_` exercise persists across app relaunch.
  - [ ] Log sets, finish session -> verify **"Session saved"** sheet offers **Save routine** with `"<Muscle> day"` default -> save -> pin routine -> verify Today tab shows pinned routine.
  - [ ] Start a routine, log sets, finish -> verify **Update routine** option appears; delete a routine -> verify past workout history is intact.
- **Study Analytics & Friends:**
  - [ ] With `< 7` active days, verify Peak Study Hours shows `"Need 7 days of data"`; with `>= 7` days, verify 30d/90d toggle, 24h chart, 7×24 heatmap, and Golden Window.
  - [ ] Tap **Share my week** (test opt-in subjects switch on/off) -> scan or paste `PLW1:` code in **Add friend** -> verify leaderboard ranks `"You"` + friend and shows **"Self-reported — cannot be verified"**.
- **App Blocker (Android Development Build):**
  - [ ] Tap **Enable App Blocker** -> verify Prominent Disclosure modal appears before Accessibility Settings (and test Android 13+ "Allow restricted settings" link on sideloaded APK).
  - [ ] Select presets (e.g. YouTube, Instagram); select WhatsApp/Telegram and verify calling-screen warning appears.
  - [ ] Start a session -> open a blocked app -> verify redirect to Home + full-screen `Blocked` screen (`pulselife://blocked`) -> tap **Back to focus** -> verify blocked attempt count incremented.
  - [ ] Test **Emergency access (30s wait)** -> verify 30s countdown, 5-minute allow for that app, and distraction recorded.
  - [ ] Disable AccessibilityService in Android Settings mid-session -> return to PulseLife -> verify loud warning banner appears.
  - [ ] Receive an incoming phone call while blocking is active -> verify dialer/in-call UI is never blocked.
- **Food Search & Indian Dishes:**
  - [ ] Search `"roti"`, `"dal"`, `"dahi"`, `"chawal"`, `"paneer"`, `"soya"` -> verify no rotisserie chicken or candy-coating pollution at the top.
  - [ ] Tap quick filter chips (`Dal`, `Rice`, `Roti/Bread`, `Paneer`, `Chicken`, `Egg`, `Fish & Seafood`, `Veg Sabzi`, `Snacks`) and log `"2 roti, 1 katori dal, 1 plate chicken biryani"` via meal-text parser.
