import ExpoModulesCore
#if canImport(FamilyControls) && PULSELIFE_IOS_FAMILY_CONTROLS
import FamilyControls
import ManagedSettings
#endif

public class PulseLifeAppBlockModule: Module {
  public func definition() -> ModuleDefinition {
    Name("PulseLifeAppBlock")

    Function("isFamilyControlsEntitled") { () -> Bool in
      #if canImport(FamilyControls) && PULSELIFE_IOS_FAMILY_CONTROLS
      return true
      #else
      return false
      #endif
    }

    Function("applyIosShield") { (_ active: Bool) -> Bool in
      #if canImport(FamilyControls) && PULSELIFE_IOS_FAMILY_CONTROLS
      if #available(iOS 16.0, *) {
        let store = ManagedSettingsStore()
        if !active {
          store.clearAllSettings()
        }
        return true
      }
      return false
      #else
      return false
      #endif
    }
  }
}
