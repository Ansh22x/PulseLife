# PulseLife code review (mobile branch)

Static review + targeted fixes. The app was **not** run on a device/emulator (no RN toolchain in the review
environment). Domain math was verified by running it in Node; the rest was syntax-checked and type-checked with
third-party modules stubbed. **Please run on a device and walk the manual checklist below.**

## Fixed in this patch

| # | Severity | Problem | Fix |
|---|----------|---------|-----|
| 1 | Critical | `macroSplit` threw "Macro sum invariant violated" for realistic profiles (e.g. 120 kg, 140 cm, 76 y, sedentary, lose). It runs during render on Today/Nutrition/Profile/onboarding, so the app crashed on every launch once such a profile was saved. 32,167 of ~135k grid profiles threw. | Protein/fat are scaled to fit the budget (carbs floor at 0). 0 throws across 168k profiles, max deviation 0.2 kcal. Regression tests added. |
| 2 | High | Profile inputs were unvalidated; preview clamped values but Save stored raw ones (7.8 kg, 1.75 cm accepted). | `lib/targets.ts`: `validateBiometrics`, `parseDecimal` (comma decimals), `computeTargets` (clamped, never throws). Used by all 4 screens. |
| 3 | High | Every user got 14 fake demo weigh-ins (82.8 -> 81.2 kg); deleting all entries re-seeded them. | Seeding removed; legacy `wt_seed_*` rows deleted on upgrade; starting weight from onboarding becomes the first real entry. |
| 4 | High | "Apply calorie adjustment" did nothing (`saveProfile({...profile})`), Undo restored the same goal, and a "Test -125 kcal" debug button was shown. | Adjustment persisted in `local_profile.kcal_adjustment` (migrated), applied through `computeTargets` with the safety floor, real Undo, 14-day cooldown so it cannot stack. |
| 5 | Med | Weight trend assumed one entry per day; weekly rate/"2 weeks off track" used entry counts. Multiple same-day entries skewed EMA. | One entry per day (upsert); `weeklyRateByDate` uses real elapsed days; honest reason text ("need 14 days"). |
| 6 | Med | Meal parser split on the substring "and" ("sandwich", "salad"), and silently mapped unknown foods to a random DB item. | Word-boundary split, word-overlap matching, unmatched items reported to the user. |
| 7 | Med | "AI Meal Snap" ignored the photo entirely and ran the text parser on prefilled sample text. | Renamed "Meal Snap", no prefilled text, photo is reference-only and the UI says so. (Real photo analysis still open, see below.) |
| 8 | Med | Barcode lookup failed for the same product on iOS vs Android (UPC-A vs EAN-13 with leading 0); non-digits not stripped. | Normalised lookup. |
| 9 | Med | Exercise "ghost sets" showed the *current* session after the first logged set. | Ghost comes from the previous session. |
| 10 | Med | Rest timer froze/drifted when backgrounded; double alert (banner + notification) in foreground. | Absolute end-time countdown; foreground completion cancels the pending notification. |
| 11 | Med | Invalid set input still created an empty workout session; empty sessions were kept forever. | Validate first; empty sessions are deleted on finish. |
| 12 | Med | Default plan was always "gain / 4 day" and Today always showed day 1. | Default uses profile goal; Today rotates through plan days by completed sessions. |
| 13 | Med | "Reset profile" left old meals/weights/workouts, which the next profile inherited. | Reset wipes all user data (alert text updated). |
| 14 | Med | Android 13+: notification permission prompt never appears without a channel. | Channel created before requesting permission. |
| 15 | Med | `lib/supabase.ts` threw at import with empty env vars; Expo Router evaluates every route module in release builds, so this can crash launch. | Placeholder fallback + `isSupabaseConfigured`. |
| 16 | Low | Root gate navigated before the navigator mounted. | Waits for `useRootNavigationState().key`. |
| 17 | Low | Activity level could not be changed after onboarding. | Selector added to Profile. |
| 18 | Low | Deprecated core `SafeAreaView`; unused template `App.tsx`; exercise seed only inserted on empty table. | Swapped to `react-native-safe-area-context`; removed `App.tsx`; seed upserts every launch. |

## Still open (needs a product decision or more work)

1. **No real photo analysis.** `apps/web` has `/api/meals/analyze`, but mobile never calls it. Options: call it when online (needs a hosted API + auth), or an on-device/remote vision model.
2. **Food database is 22 items** and unknown barcodes dead-end. Integrate Open Food Facts / USDA lookup and "save custom food".
3. **Sync is dead code.** Nothing calls `flushSyncQueue`; the sign-in screen is unreachable (the gate redirects away); the queue grows forever while the UI says "N queued". Either wire it up (and map local todo ids) or remove the queue and Online chip. Also drop `usesAppleSignIn`/`expo-apple-authentication` if auth stays unused.
4. **Planner** (`packages/domain/src/planner.ts`): hardcoded exercise names, ignores goal and experience, clamps <3 days to 3, `findEx` silently falls back to the first exercise, and 12 exercises (1 core, 2 legs) cannot meet the 10-20 sets/muscle/week it claims. "Start Workout" does not preload the plan day's exercises.
5. "Auto" checklist items never auto-complete (water, protein, workout, weigh-in).
6. No undo/delete for water entries; water target fixed at 2500 ml. Workout sets cannot be edited or deleted; sessions never auto-close.
7. Today's selected date does not roll over at midnight if the app stays open.
8. "7-DAY EMA" label is really alpha=0.1 (~19-day span); the +/-0.4 kg band is decorative, not statistical.
9. Protein is computed from total body weight (very high for heavy users); raw vs cooked food ambiguity; "2 eggs" quantities are not parsed.
10. CI does not typecheck the mobile app (`pnpm --filter @pulselife/mobile typecheck`) and has no mobile tests.
11. `expo.autolinking.exclude: ["react-native-skia"]` does not match the real package name (`@shopify/react-native-skia`); remove or fix.

## Manual test checklist (device)

- Onboarding with 120 kg / 140 cm / 76 y / Sedentary / Lose: no crash, targets shown.
- Upgrade an existing install: Progress shows your profile weight, no demo weigh-ins; Today still loads.
- Log weight twice on one day: one entry. Log 14+ days (or edit dates) and confirm adjustment offer, apply, undo, and that Today's target changes.
- Meal Snap: "sandwich" -> "not found" alert; "200g chicken, rice" -> two items, rice needs confirmation.
- Scan a UPC-A barcode on iOS and Android -> same food.
- Workout: invalid set does not start a session; ghost set = previous session; background the app during rest and return.
- Profile -> Delete everything -> onboarding is empty and no old data appears.
- Android 13+: reminders toggle shows the permission prompt.
