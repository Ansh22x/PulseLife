import ExpoModulesCore
import Foundation

#if canImport(AppIntents)
import AppIntents
#endif

// Feature flag: FamilyControls / Screen Time requires Apple's com.apple.developer.family-controls entitlement.
// Disabled by default until the entitlement is provisioned.
private let FAMILY_CONTROLS_ENABLED = false
private let FOCUS_FILTER_ACTIVE_KEY = "pulselife_ios_focus_filter_active"
private let FOCUS_FILTER_TITLE_KEY = "pulselife_ios_focus_filter_title"

#if canImport(AppIntents)
@available(iOS 16.0, *)
struct PulseLifeStudyFocusFilter: SetFocusFilterIntent {
  static var title: LocalizedStringResource = "PulseLife Study Focus"
  static var description: IntentDescription? = IntentDescription("Lets PulseLife know when your Study Focus is active.")

  @Parameter(title: "Silence PulseLife Reminders", default: true)
  var silenceReminders: Bool

  var displayRepresentation: DisplayRepresentation {
    DisplayRepresentation(title: "PulseLife Study Focus")
  }

  func perform() async throws -> some IntentResult {
    UserDefaults.standard.set(silenceReminders, forKey: FOCUS_FILTER_ACTIVE_KEY)
    UserDefaults.standard.set("Study Focus", forKey: FOCUS_FILTER_TITLE_KEY)
    return .result()
  }
}
#endif

public class PulseLifeInterruptionModule: Module {
  public func definition() -> ModuleDefinition {
    Name("PulseLifeInterruption")

    AsyncFunction("getCapabilities") {
      return [
        "platform": "ios",
        "nativeAvailable": true,
        "apiLevel": NSNull(),
        "requiresZenRule": false,
        "canEnableSystemDnd": false,
        "hasPolicyAccess": false,
        "familyControlsEnabled": FAMILY_CONTROLS_ENABLED,
        "perAppAllowListApiAvailable": false
      ]
    }

    AsyncFunction("openPolicyAccessSettings") {
      return false
    }

    AsyncFunction("openSystemModeSettings") {
      return false
    }

    AsyncFunction("enableFocusDnd") { (_: Bool, _: Bool) in
      return [
        "activated": false,
        "mode": "unsupported",
        "reason": "iOS does not permit third-party apps to enable system Focus programmatically."
      ]
    }

    AsyncFunction("disableFocusDnd") {
      return true
    }

    AsyncFunction("getIosFocusFilterActive") {
      let active = UserDefaults.standard.bool(forKey: FOCUS_FILTER_ACTIVE_KEY)
      let title = UserDefaults.standard.string(forKey: FOCUS_FILTER_TITLE_KEY)
      return [
        "active": active,
        "title": title ?? NSNull()
      ]
    }
  }
}
