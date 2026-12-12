# PulseLife code review (mobile branch)

Static review + fixes in two rounds. The app was **not** run on a device/emulator (no React Native toolchain in
the review environment). What *was* verified by running code: all domain math (profiles, macros, trend, planner),
the meal-text parser, and the food-data energy audit. The rest was syntax-checked and type-checked with third-party
modules stubbed. **Run `pnpm install` (the lockfile is stale after dependency removals), then walk the manual
checklist at the bottom on a real device.**

Product decisions applied in round 2: **the app is fully offline** (sync/sign-in removed, no network lookups).

## Round 1 - critical correctness fixes

| Problem | Fix |
|---|---|
| `macroSplit` threw for realistic profiles (e.g. 120 kg / 140 cm / 76 y / sedentary / lose) and runs during render, so the app crashed on every launch once such a profile was saved. | Scales protein/fat to the budget; 0 throws over 842k profile+adjustment combinations; regression tests. |
| Profile inputs unvalidated (7.8 kg, 1.75 cm accepted); preview clamped but Save stored raw. | `lib/targets.ts`: `validateBiometrics`, `parseDecimal`, crash-proof `computeTargets`. |
| 14 fake demo weigh-ins injected for every user (and re-injected after deleting all). | Removed; legacy rows deleted on upgrade; onboarding weight becomes the first real entry. |
| "Apply calorie adjustment" did nothing. | Persisted adjustment, safety floor, real undo, 14-day cooldown. |
| Trend/weekly-rate assumed daily entries. | One entry per day, date-aware `weeklyRateByDate`. |
| Meal parser split "sandwich" at "and"; unknown foods mapped to random food. | Word-boundary parsing, scored matching, unmatched items reported. |
| Barcode UPC-A vs EAN-13 mismatch; ghost sets showed the current session; rest timer froze in background and double-alerted; invalid set created empty session; reset left old data; Android 13 notification prompt; root-gate navigation race; deprecated `SafeAreaView`. | Fixed (see git history / patch). |

## Round 2 - this patch

| Area | Change |
|---|---|
| **Sync removed** | Deleted sync queue, `flushSyncQueue`, Supabase client, unreachable sign-in screen, Online/"queued" UI. Dropped deps `@pulselife/supabase`, `expo-apple-authentication`, `expo-auth-session`, `expo-web-browser`, `expo-network`, plus unused `expo-crypto`, `victory-native`, `datetimepicker`; removed `usesAppleSignIn`, the bogus Skia autolinking exclude. Old installs drop the `sync_queue` table. |
| **Food database** | 22 -> 105 foods (meats, fish, dairy, grains, legumes, vegetables, fruits, nuts, oils, common prepared foods, South Asian staples). **Fixed a data error: "Chicken breast, raw" carried cooked values (165 kcal/31 g protein; raw is ~120/22.5).** Placeholder barcodes removed. Catalog is upserted on every launch so corrections reach existing installs. All values pass an energy-consistency audit (kcal vs 4P+4C+9F; only beer differs, due to alcohol). Values are approximate reference figures (USDA / standard tables); users should treat packaged products as authoritative. |
| **Custom foods** | Custom foods are now saved, searchable, scannable offline, and deletable (long-press). Unknown barcode -> "Add this product manually" attaches the barcode so the next scan finds it. Multi-word search ("chicken cooked"). |
| **Meal Snap parser** | Understands counts ("2 eggs", "3 bananas" = count x serving), plurals, whole-word preference ("oats" no longer picks "oatmeal", a 5x calorie error). Still text-only by design; the UI says so. |
| **Planner rewrite** | `buildDeterministicSplit` now builds plans from movement-pattern slots instead of hardcoded names. 2-6 day splits; goal sets rep ranges (cut = heavier, bulk = more reps); experience sets weekly volume bands; weekly sets balanced per muscle group (chest/back/legs/shoulders always 10-20, verified for 45 split/goal/level combinations on both the 12- and 52-exercise catalogs); compounds first and never trimmed below 3 sets; never substitutes an unrelated exercise (the old planner put **Bench Press into the "core" slot** whenever "Hanging Leg Raise" was missing from the catalog). Equipment filter supported. Web test expectations (labels, volume ranges) still hold. |
| **Exercise catalog** | 12 -> 52 exercises with movement-pattern tags; upserted on every launch. |
| **Workout screen** | New "Up next" card shows the plan's next day (rotates by completed sessions) with per-exercise set progress; tapping an exercise selects it and pre-fills weight/reps from last time. Plan generator offers 2-6 days. Logged sets can be deleted (numbering updates). Sessions left open >12 h are auto-closed. |
| **Checklist & water** | "Auto" items are now derived from real data (weigh-in logged, protein >= 90% of target, water target reached, workout logged) and cannot drift or be toggled by hand. Water target is ~35 ml/kg (was fixed 2,500 ml); undo-last-entry button. |
| **Midnight rollover** | Today and Nutrition move to the new day if you were viewing "today" when the clock passes midnight or the app resumes. |
| **CI** | Added domain and mobile `typecheck` steps (mobile typecheck has not been run against the real RN types; fix anything it reports). |

## Known limitations / not done

1. **No photo recognition** (by decision: fully offline). Meal Snap matches typed descriptions to the local database; photos are reference only.
2. **Food data is a curated reference set, not a complete database.** Branded products must be added once via Custom (then they are reusable). Raw/cooked ambiguity: "chicken breast 200g" matches the *raw* entry when raw/cooked is not stated - the matched name is always shown so the user can change it.
3. Protein targets use total body weight (high for very heavy users). Macro targets are estimates, not medical advice.
4. Alcohol calories are not modelled in macros.
5. The EMA trend uses alpha = 0.1 (~19-day span); the +/-0.4 kg band is decorative.
6. Seed foods/exercises are upserted by id: do not reuse seed ids for your own data.
7. Mobile has no automated tests (only the domain package does).

## Manual test checklist (device)

- Fresh install -> onboarding with 120 kg / 140 cm / 76 y / Sedentary / Lose: no crash, targets shown.
- Upgrade over the previous build: no demo weigh-ins; Today loads; old foods/exercises still present; `sync_queue` gone.
- Nutrition: search "chicken cooked"; Custom food saved and found again; scan an unknown barcode -> "Add this product manually" -> scan again finds it; long-press a custom food deletes it.
- Meal Snap: "2 eggs, 150g rice, pizza" -> eggs (count), rice, pizza (needs confirmation).
- Workout: generate 2, 4 and 6 day plans; "Up next" shows day 1, finish a session -> day 2; tap an exercise -> weight/reps pre-filled; delete a set; background the app during rest.
- Today: checklist items tick by themselves after logging weight/water/protein/a set; water Undo; leave the app past midnight and resume.
- Profile -> Delete everything -> onboarding is empty and no old data returns.
- Android 13+: reminders toggle shows the permission prompt.
