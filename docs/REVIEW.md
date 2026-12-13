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

- **Android 15+ (API 35+):** Apps cannot mutate the global interruption filter directly; PulseLife creates and activates an app-owned `AutomaticZenRule` with a `ZenPolicy` allowing starred/repeat calls and alarms.
- **Android 14 and below (API 24–34):** Uses `NotificationManager.setNotificationPolicy` + `setInterruptionFilter(INTERRUPTION_FILTER_PRIORITY)`, saving and restoring the user's previous filter on session end or app launch reconciliation.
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

- [ ] **DND Permission Granted (Android 14 vs 15+):** Start Focus session -> verify `AutomaticZenRule` (15+) or Priority Mode (<=14) activates -> verify starred/repeat calls and alarms still ring -> finish/abandon -> verify DND is restored.
- [ ] **DND Permission Denied:** Deny Notification Policy Access -> start Focus session -> verify honest banner appears and timer still counts down normally.
- [ ] **Kill App Mid-Session:** Start a Focus/Study session, force-kill the app, wait 2 minutes, relaunch -> verify kill-and-reconcile banner recovers elapsed time; test both **Resume** and **Discard** (and confirm DND is cleaned up on Discard or when launching with no active session).
- [ ] **Phone Reboot Mid-Session:** Start a session, reboot device, reopen PulseLife -> verify elapsed time from `started_at` reconciles cleanly and DND is restored on finish/discard.
- [ ] **Timezone / Midnight Crossing:** Run a session across midnight or shift device timezone -> verify `splitSessionAcrossLocalDays` attributes minutes to the correct local calendar days and `useTodayRollover` advances Today/Nutrition.
- [ ] **iOS Study Focus Setup:** Follow the guided setup in Focus -> attach `PulseLife Study Focus` filter -> toggle Study Focus in Control Center -> verify Focus screen detects the filter state.
- [ ] **Food Library v2 Upgrade:** Install over an existing build with custom foods and diary entries -> verify `food-library.db` copies cleanly, custom foods/entries are preserved, search aliases (`roti`, `dal`) and household measures work, and Data Sources & Licences opens in Profile.
