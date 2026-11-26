# PulseLife Standalone Serverless Mobile Deployment (Android & iOS)

PulseLife is now packaged as a **100% serverless, standalone, offline-first mobile app** for both **Android** and **iOS**.

The app runs **directly on the device** without needing an external Node.js backend or development computer running on localhost. All deterministic calculation engines (**"AI extracts, code computes"**) execute natively inside the client runtime with zero latency.

---

## 1. Generated Packages & Artifacts

| Platform | Location | Status | Details |
| :--- | :--- | :--- | :--- |
| **Android Standalone APK** | [PulseLife-debug.apk](file:///E:/Projects/pulse-life-web/dist-mobile/PulseLife-debug.apk) | **Built & Verified** | **5.16 MB** self-contained Android APK. Installs and runs 100% offline without any server. |
| **Android Native Project** | [android/](file:///E:/Projects/pulse-life-web/android/) | **Configured** | Complete Gradle project with native permissions, adaptive icons, and bundled static app assets. |
| **iOS Native Project** | [ios/App/](file:///E:/Projects/pulse-life-web/ios/App/) | **Configured** | Xcode workspace (`App.xcodeproj`) with bundled static app assets, Swift Package Manager, and permissions. |
| **Client Serverless Engine** | [serverless-bridge.ts](file:///E:/Projects/pulse-life-web/lib/client/serverless-bridge.ts) | **Active** | Local storage store, mock/offline API interceptor, and deterministic math engines. |

---

## 2. Serverless & Offline-First Architecture

PulseLife operates with full fidelity on disconnected mobile devices:

1. **Deterministic Calculation Engines On-Device**:
   - **Mifflin-St Jeor & TDEE**: Computes BMR and energy expenditure instantly.
   - **Target Calories & Macro Split**: Auto-calculates protein, carbs, and fat according to goals (`lose`, `maintain`, `gain`).
   - **Barbell Plate Calculator**: Solves exact plate loadings per side (25kg, 20kg, 15kg, 10kg, 5kg, 2.5kg, 1.25kg) with greedy algorithm.
   - **e1RM Brzycki & Epley Estimators**: Live 1-Rep Max calculations during workout set logging.
   - **Exponential Moving Average (EMA) & 14-Day Holt Linear Trend**: Smooths daily weight noise.
   - **Adaptive Weekly Calorie Adjustment**: Suggests ±125 kcal adjustment when off-track by >0.25%/wk.

2. **Client-Side Storage Engine (`LocalStorageStore`)**:
   - Pre-seeded with rich, realistic data for instant out-of-the-box usage:
     - Pre-configured user profile with calculated targets.
     - 5 daily to-dos across hydration, nutrition, workout, and recovery.
     - Full 3-Day Hypertrophy Push-Pull-Legs split routine.
     - 12 gym exercises with target muscles, equipment, and rest timers.
     - Common foods database with per-100g macros and barcode lookups.
     - Realistic 14-day weight log with trend line.
   - Automatically saves and persists any user change (water logged, workout sets, to-do checked, custom foods, weight entries, meals).

3. **Built-in Natural Language Meal Estimator**:
   - Analyzes meal text or camera photos on device, matching recognized foods against nutritional tables to calculate exact grams, calories, and macros offline.

---

## 3. How to Install & Run

### Android (Physical Phone or Emulator)
```bash
# Option 1: Direct ADB Install to connected device/emulator
adb install -r E:\Projects\pulse-life-web\dist-mobile\PulseLife-debug.apk

# Option 2: Sideload
# Copy PulseLife-debug.apk to your phone (via USB, Drive, or WhatsApp) and tap to install.
```

### iOS (macOS with Xcode)
```bash
# Open the iOS project in Xcode
npx cap open ios

# Or open directly:
# E:\Projects\pulse-life-web\ios\App\App.xcodeproj
```
In Xcode:
1. Select your Apple Developer Signing Team.
2. Select an iPhone simulator or physical iPhone.
3. Press **Cmd + R** to run.

---

## 4. Rebuilding the Standalone Mobile App

If you make modifications to the UI or business logic, run the automated one-click build script:
```powershell
powershell -ExecutionPolicy Bypass -File E:\Projects\pulse-life-web\scripts\build_mobile_serverless.ps1
```
This script automatically:
1. Compiles the Next.js static client bundle into `out/`.
2. Syncs the compiled web assets into Android and iOS native bundles (`npx cap sync`).
3. Compiles the Android APK via Gradle (`.\gradlew assembleDebug`).
4. Copies the updated APK to `dist-mobile/PulseLife-debug.apk`.
