# App Blocking Architecture, Platform Limits & Play Policy

## Honest Reality
No normal user-installed app on Android or iOS can make app blocking unbreakable. PulseLife provides **strong, honest friction** during active Focus/Study sessions and manual timed blocks, with no casual bypass inside the app. A determined user can still disable the system permission in Android Settings or uninstall PulseLife.

---

## Android Implementation (`modules/pulselife-appblock`)
- **Backend:** `PulseLifeAppBlockService` (`AccessibilityService`) listening strictly to `TYPE_WINDOW_STATE_CHANGED` (event-driven, zero polling, `canRetrieveWindowContent="false"`).
- **Never-Block Safety List:** Enforced in both domain logic (`packages/domain/src/app-block.ts`) and Kotlin (`PulseLifeAppBlockService.kt`):
  - PulseLife (`ai.pulselife.app`)
  - SystemUI (`com.android.systemui`)
  - Device Settings (`com.android.settings`)
  - Default launcher (`CATEGORY_HOME`)
  - Default dialer / phone / in-call UI (`TelecomManager.getDefaultDialerPackage`, `*incallui*`, `*telecom*`)
  - Emergency apps (`*emergency*`)
- **Installed App Discovery:** Uses a narrow `<queries>` manifest entry for `ACTION_MAIN` + `CATEGORY_LAUNCHER` (does **not** request `QUERY_ALL_PACKAGES`).
- **Friction & Emergency Access:**
  - Block list & session-blocking toggle cannot be disabled from inside PulseLife while a session is active.
  - Emergency access requires a **30-second countdown**, unlocks **one** app for **5 minutes**, and is recorded as a distraction.
  - Blocked attempts are counted separately from leaving PulseLife (`app_block_attempts`).

---

## Google Play Policy & Narrower Alternative
Google Play restricts `AccessibilityService` for non-accessibility purposes and requires:
1. A **prominent in-app disclosure** before sending the user to Accessibility Settings (explaining what is read—only the foreground package name—and that nothing is transmitted).
2. An approved **Permissions Declaration Form** in Play Console.

### Swappable Alternative: `UsageStatsManager` + `SYSTEM_ALERT_WINDOW`
PulseLife isolates all native blocker calls behind the `AppBlockerBackend` interface in `apps/mobile/modules/pulselife-appblock/src/index.ts` (and `apps/mobile/lib/app-blocker.ts`), so the backend can be swapped without changing UI or SQLite persistence:

| Aspect | `AccessibilityService` (Current) | `UsageStatsManager` + Overlay (Alternative) |
| --- | --- | --- |
| Detection | Event-driven (`TYPE_WINDOW_STATE_CHANGED`) | Polling (`queryEvents` every 500–1000 ms) |
| Battery / Latency | Very low battery; near-instant redirect | Higher wakeups; brief flash of target app |
| Permissions | Accessibility (Play Declaration Form) | Usage Access + Display Over Other Apps |
| Android 13+ Sideload | Restricted setting toggle in App Info | Same restricted setting flow for sideloads |

---

## iOS Implementation (Feature-Flagged)
- Apps on iOS **cannot** block other apps without Apple's **Family Controls (Screen Time)** entitlement (`com.apple.developer.family-controls`), which requires Apple approval.
- `PulseLifeAppBlockModule.swift` gates `FamilyControls` / `ManagedSettings` behind `#if canImport(FamilyControls) && PULSELIFE_IOS_FAMILY_CONTROLS` (off by default).
- When the entitlement is absent, PulseLife honestly reports in the UI that iOS app blocking is unavailable and never fakes it.

---

## Manual Device Test Checklist (Android)
1. Open Focus → App Blocking → tap **Enable App Blocker** → verify Prominent Disclosure modal appears before Accessibility Settings.
2. On Android 13+ sideloaded APK: verify App Info ("Allow restricted settings") deep link works.
3. Select Instagram/YouTube via one-tap presets; verify WhatsApp/Telegram displays the calling-screen warning.
4. Start a Focus session → open a blocked app → verify PulseLife sends you Home and opens the full-screen **Blocked** screen (`pulselife://blocked`).
5. Tap **Back to focus** → verify you return to the active session and the blocked attempt count incremented.
6. Trigger **Emergency access (30s wait)** → verify 30s countdown, 5-minute single-app allow, and distraction recorded.
7. Disable AccessibilityService in Android Settings mid-session → return to PulseLife → verify the loud mid-session warning banner appears.
8. Receive an incoming phone call while blocking is active → verify the dialer/in-call UI is never blocked.
