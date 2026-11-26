# PulseLife Native Parity Matrix

Derived directly from `app/page.tsx` (web reference).  
Columns: `screen | web element | native replacement | status`

---

## Global Shell & Navigation

| screen | web element | native replacement | status |
| :--- | :--- | :--- | :--- |
| Global Shell | Top sticky header (`PulseLife` icon + title + status dot) | Native Expo Router stack/tab header with safe-area top inset (`useSafeAreaInsets`) | pending |
| Global Shell | Header `24/7 Reminders` toggle button (`handleToggleDailyReminders`) | Header icon button wired to `expo-notifications` permission + schedule state | pending |
| Global Shell | Header `Milestones` diagnostic drawer toggle (`showMilestoneBar`) | Dev-only diagnostics toggle (`__DEV__` or Profile settings sheet) | pending |
| Global Shell | Fixed bottom navigation bar (`Today`, `Nutrition`, `Workout`, `Progress`, `Profile`) | Expo Router `<Tabs>` (`(tabs)/index`, `nutrition`, `workout`, `progress`, `profile`) with native tab bar & haptics | pending |
| Global Shell | Auth gate (currently `getSessionUser` header/demo fallback on web) | Root layout auth gate (`expo-secure-store` session + email OTP / Apple / Google auth screens) | pending |

---

## Today / Home Dashboard (`M8`)

| screen | web element | native replacement | status |
| :--- | :--- | :--- | :--- |
| Today (M8) | Date switcher (`<`, formatted date pill, `>`, `Today` button) | Native date stepper bar (`Pressable` chevrons + `DateTimePicker` modal on date tap + `Today` pill) | pending |
| Today (M8) | Calorie Donut Ring SVG (`consumed`, `target`, `remaining`, `pct`) + `Log Food` shortcut (`setActiveTab('m3')`) | `@shopify/react-native-skia` arc donut + `router.push('/nutrition')` | pending |
| Today (M8) | Macro progress bars (`Protein`, `Carbs`, `Fat` g / target) | Native `View` progress bars using `packages/ui-tokens` colors & animated width | pending |
| Today (M8) | Water Intake card (`totalMl / targetMl`, `glasses`, progress bar) | `expo-sqlite` backed hydration card with instant local state + sync queue | pending |
| Today (M8) | Water quick-add buttons (`+250 ml (1 Glass)`, `+500 ml (Bottle)`) | `Pressable` buttons + `expo-haptics` medium impact + `expo-sqlite` write & sync queue | pending |
| Today (M8) | Daily Habits & Recovery Checklist (`checkbox` toggle per item, `Auto` badge) | `FlatList` / `Pressable` rows with animated check + `expo-haptics` + `expo-sqlite` write & sync queue | pending |
| Today (M8) | Add Custom Task input + `Add` button (`handleAddTodo`) | `TextInput` (`returnKeyType="done"`) + `Pressable` Add button writing to `expo-sqlite` + sync queue | pending |
| Today (M8) | Next Scheduled Workout card + `Start Workout` button (`setActiveTab('m6')`) | Native card with compound exercise preview + `router.push('/workout')` | pending |
| Today (M8) | Weight Trend Teaser card (`latestScaleWeight`, `emaWeight`, `weeklyRate`) + `View Chart` button (`setActiveTab('m5')`) | Native summary card + `router.push('/progress')` | pending |

---

## Nutrition — Food Diary (`M3`)

| screen | web element | native replacement | status |
| :--- | :--- | :--- | :--- |
| Nutrition (Hub) | Segmented sub-nav (`Food Diary`, `Database & Barcode`, `AI Meal Snap`) | Native segmented control (`@react-native-segmented-control/segmented-control` or native pill control) | pending |
| Food Diary (M3) | Date switcher (`<`, date display, `>`, `Today`) | Native date stepper bar synced with shared date state | pending |
| Food Diary (M3) | `Snap Meal` (`setActiveTab('m4')`) & `Add Meal` (`setIsAddModalOpen(true)`) CTAs | Native `Pressable` buttons opening AI Snap screen or Add Meal bottom sheet | pending |
| Food Diary (M3) | Daily Calorie & Macro Target Progress Card | Skia/View progress bars from `packages/ui-tokens` | pending |
| Food Diary (M3) | Meal Slot Cards (`Breakfast`, `Lunch`, `Snack`, `Dinner`) with slot totals & `+ Add` | Segmented control / collapsible slot sections with `+ Add` per slot | pending |
| Food Diary (M3) | Logged meal item row (`-10g` button, `+10g` button, `Trash` delete button) | `Swipeable` (`react-native-gesture-handler`) + `expo-haptics` for delete, `Pressable` `-10g`/`+10g` steppers | pending |
| Food Diary (M3) | Add Meal Modal (`Search Foods` vs `Custom Food Builder` tabs) | Native `@gorhom/bottom-sheet` or `Modal` (`presentationStyle="pageSheet"`) with segmented toggle | pending |
| Food Diary (M3) | Search Foods tab: query input, result list selection, `grams` input, live macro preview | `TextInput` + `FlatList` + `TextInput` (`keyboardType="decimal-pad"`) + `packages/domain` `itemMacros` preview | pending |
| Food Diary (M3) | Custom Food tab: `name`, `grams`, `per_100g` kcal/protein/carb/fat inputs + `Confirm & Log Meal` | Native `TextInput` fields (`decimal-pad` for numbers) + `Pressable` submit | pending |

---

## Nutrition — Food Search & Barcode (`M2`)

| screen | web element | native replacement | status |
| :--- | :--- | :--- | :--- |
| Food Search (M2) | Search query input (`searchQuery`) + live food results list (`handleSelectFood`) | `TextInput` (`clearButtonMode="while-editing"`) + `FlatList` results with USDA/OFF badges | pending |
| Food Search (M2) | Barcode Lookup input (`barcodeQuery`) + `Lookup` button (`handleBarcodeLookup`) | `expo-camera` live barcode scanner with torch toggle + manual barcode `TextInput` fallback | pending |
| Food Search (M2) | Barcode result card / error banner | Native result card + inline error state (404 / rate-limit 429 handling) | pending |

---

## Nutrition — AI Meal Snap (`M4`)

| screen | web element | native replacement | status |
| :--- | :--- | :--- | :--- |
| AI Meal Snap (M4) | Mode toggle (`Photo Snap` vs `Describe Text`) | Native segmented control | pending |
| AI Meal Snap (M4) | Photo upload / camera input & sample trigger (`runAnalyze()`) | `expo-image-picker` (camera + library) + `expo-image-manipulator` downscale -> existing Vision edge function | pending |
| AI Meal Snap (M4) | Text description input + `Analyze` button (`runAnalyze('text')`) | `TextInput` + `Pressable` calling existing analyze endpoint | pending |
| AI Meal Snap (M4) | Target meal slot selector (`breakfast`, `lunch`, `snack`, `dinner`) | Native segmented control / picker | pending |
| AI Meal Snap (M4) | Candidate review list: `<0.7` confidence gate checkbox (`handleToggleConfirmCandidate`) | Native `Switch` / `Pressable` confirmation gate blocking commit until confirmed | pending |
| AI Meal Snap (M4) | Candidate gram slider (`<input type="range">`) + live `computed_macros` | Native `Slider` (`@react-native-community/slider`) snapped to increments + `expo-haptics` selection tick | pending |
| AI Meal Snap (M4) | Corrections / candidate edits + `Commit N Item(s) to Slot` button (`handleCommitSnap`) | Native commit CTA posting corrections to existing table + `expo-haptics` success | pending |

---

## Workout — Active Session (`M6`)

| screen | web element | native replacement | status |
| :--- | :--- | :--- | :--- |
| Workout (Hub) | Segmented sub-nav (`Active Session`, `Routines & Plans`) | Native segmented control | pending |
| Active Session (M6) | Session Banner (`Start Workout` / `Finish Workout` buttons) | Native header banner + `Pressable` start/finish + completion summary `Modal` | pending |
| Active Session (M6) | Rest Timer card (`60s`, `90s`, `120s`, `180s` presets, `Play/Pause`, `Reset`) | Native countdown timer + `expo-notifications` scheduled local alert + `expo-haptics` timer pattern | pending |
| Active Session (M6) | Exercise Library panel (search input, muscle group filter pills, 12-exercise list) | `TextInput` + horizontal `ScrollView` filter pills + `FlatList` exercises | pending |
| Active Session (M6) | Plate Calculator card (`plateBarKg` 20kg / 15kg toggle + greedy plate breakdown) | Native bottom sheet (`@gorhom/bottom-sheet`) triggered from lift card, using `packages/domain` `calculatePlates` | pending |
| Active Session (M6) | Selected Exercise header + `History` modal button (`setIsHistoryOpen(true)`) | Native exercise header + `Modal` (`pageSheet`) showing past sessions & e1RM progression | pending |
| Active Session (M6) | Set Logger inputs (`Weight kg`, `Reps`, `RPE`, `Rest s`) + Ghost values + `Log Set` button | `TextInput` (`keyboardType="decimal-pad"` / `"number-pad"`), ghost placeholders, `Pressable` Log Set + `expo-haptics` | pending |
| Active Session (M6) | Session Summary Modal (`totalVolumeKg`, `completedSets`, `durationMin`, `Back to Dashboard`) | Native `Modal` summary sheet + `router.replace('/')` | pending |

---

## Workout — Routines & Plans (`M7`)

| screen | web element | native replacement | status |
| :--- | :--- | :--- | :--- |
| Routines & Plans (M7) | Plan Toast banner (dismiss `X`) | Native toast / inline alert banner | pending |
| Routines & Plans (M7) | Active Plan summary + Weekly Volume Landmarks (10–20 sets muscle bars) | Native volume progress bars (`packages/ui-tokens`) | pending |
| Routines & Plans (M7) | Structured Training Days cards (day index, exercises, `orderIndex+1` badge, `targetSets × repLow-repHigh`, `Compound` badge, `Start Exercise` tap) | `FlatList` day cards + `Pressable` exercise jump to Active Session | pending |
| Routines & Plans (M7) | AI Split Generator form: Goal (`lose`, `maintain`, `gain`), Days/Week (`3–6`), Experience (`beginner`, `intermediate`, `advanced`), Equipment input, `Generate` button | Native segmented selectors + `TextInput` + `Pressable` calling existing planner service/endpoint | pending |
| Routines & Plans (M7) | Saved Plans list + `Activate` button (`handleActivatePlan`) | `FlatList` of saved plans + `Pressable` Activate with haptic confirmation | pending |

---

## Progress — Weight & Trend (`M5`)

| screen | web element | native replacement | status |
| :--- | :--- | :--- | :--- |
| Progress (M5) | Target Adjustment Toast with `Undo` button (`handleUndoAdjustment`) | Native banner with `Undo` `Pressable` | pending |
| Progress (M5) | 4 Stat Cards (`Latest Scale Weight`, `7-Day Trend (EMA)`, `Weekly Rate`, `Goal vs Target Rate`) | 2x2 native grid cards using `packages/ui-tokens` | pending |
| Progress (M5) | Auto-Adjust Recommendation Banner (`Apply ±125 kcal` / `Test -125 kcal`) | Native alert card + `Pressable` apply/undo | pending |
| Progress (M5) | Interactive SVG EMA Line Chart with raw dots & `±0.4 kg` shaded band | `victory-native` + `@shopify/react-native-skia` line chart with shaded confidence band region | pending |
| Progress (M5) | Log Scale Weight form (`kg`, `date`, `note` inputs + submit) | `TextInput` (`keyboardType="decimal-pad"`), `DateTimePicker`, note `TextInput`, `Pressable` submit | pending |
| Progress (M5) | Weight History list + `Delete` button (`handleDeleteWeightEntry`) | `FlatList` + `Swipeable` delete with `expo-haptics` | pending |

---

## Profile & Targets (`M1` & Settings)

| screen | web element | native replacement | status |
| :--- | :--- | :--- | :--- |
| Profile (M1) | Biometrics form (`Weight kg`, `Height cm`, `Age`, `Sex`, `Goal`, `Activity Factor`) | `TextInput` (`decimal-pad` / `number-pad`) + native `Picker` / segmented controls | pending |
| Profile (M1) | `Save Target to Database` button + live `Calculated Target` / `BMR` / `TDEE` / `Macros` card | `Pressable` save + live `packages/domain` preview card | pending |
| Profile (Settings) | `24/7 Reminders` card (`Enable` / `Cancel All Reminders`) | `expo-notifications` permission & schedule toggle | pending |
| Profile (Settings) | `Native Haptics` card (`Tap Light`, `Tap Success` test buttons) | `expo-haptics` impact/notification test controls | pending |
| Profile (Settings) | `Offline & Serverless` status card + Auth Sign Out / Account Deletion (Phase 5) | Sync queue status indicator + `Sign Out` (clears `expo-secure-store`) + `Delete Account` edge function | pending |
