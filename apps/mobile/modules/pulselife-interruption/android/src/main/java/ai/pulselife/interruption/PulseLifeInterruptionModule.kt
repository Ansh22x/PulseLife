package ai.pulselife.interruption

import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import android.content.SharedPreferences
import android.os.Build
import android.os.PowerManager
import android.provider.Settings
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

private const val PREFS_NAME = "pulselife_interruption_prefs"
private const val KEY_ACTIVE = "focus_dnd_active"
private const val KEY_PREV_FILTER = "prev_interruption_filter"
private const val KEY_PREV_CATEGORIES = "prev_policy_categories"
private const val KEY_PREV_CALL_SENDERS = "prev_policy_call_senders"
private const val KEY_PREV_MSG_SENDERS = "prev_policy_msg_senders"
private const val KEY_PREV_EFFECTS = "prev_policy_effects"
// Written by the first version of this module, which built an AutomaticZenRule by hand.
private const val KEY_LEGACY_RULE_ID = "zen_rule_id"

/**
 * Focus-mode Do Not Disturb.
 *
 * Android's documented way to do this on every version is: setNotificationPolicy(policy) followed by
 * setInterruptionFilter(PRIORITY), and setInterruptionFilter(ALL) to end it.
 *  - Apps targeting Android 15+ (API 35): the system turns those calls into an app-scoped "implicit"
 *    AutomaticZenRule, toggled by setInterruptionFilter. We never touch the user's global DND settings.
 *  - Older versions / lower targetSdk: the calls change the global state, so we remember the previous filter
 *    and policy and restore them afterwards.
 * No hand-built AutomaticZenRule is needed (the earlier version used one with an Activity as its "owner",
 * which Android expects to be a ConditionProviderService).
 *
 * Every failure is returned with a machine-readable `code` and the real exception text so the UI can show it.
 */
class PulseLifeInterruptionModule : Module() {
  private fun nm(): NotificationManager? {
    val ctx = appContext.reactContext ?: return null
    return ctx.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
  }

  private fun prefs(): SharedPreferences? =
    appContext.reactContext?.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

  private fun usesImplicitRule(ctx: Context): Boolean =
    Build.VERSION.SDK_INT >= 35 && ctx.applicationInfo.targetSdkVersion >= 35

  private fun dndResult(activated: Boolean, mode: String, reason: String?, code: String, applied: Int?): Map<String, Any?> =
    mapOf(
      "activated" to activated,
      "mode" to mode,
      "reason" to reason,
      "code" to code,
      "appliedFilter" to applied
    )

  private fun removeLegacyRule(manager: NotificationManager) {
    val p = prefs()
    val id = p?.getString(KEY_LEGACY_RULE_ID, null) ?: return
    try {
      manager.removeAutomaticZenRule(id)
    } catch (ignored: Throwable) {
    }
    p?.edit()?.remove(KEY_LEGACY_RULE_ID)?.apply()
  }

  override fun definition() = ModuleDefinition {
    Name("PulseLifeInterruption")

    AsyncFunction("getCapabilities") {
      val ctx = appContext.reactContext
      val manager = nm()
      val granted = manager?.isNotificationPolicyAccessGranted == true
      mapOf(
        "platform" to "android",
        "nativeAvailable" to true,
        "apiLevel" to Build.VERSION.SDK_INT,
        "requiresZenRule" to (ctx != null && usesImplicitRule(ctx)),
        "canEnableSystemDnd" to true,
        "hasPolicyAccess" to granted,
        "familyControlsEnabled" to false,
        "perAppAllowListApiAvailable" to false
      )
    }

    // Everything needed to debug "DND does not turn on" from the app itself.
    AsyncFunction("getDiagnostics") {
      val ctx = appContext.reactContext
      val manager = nm()
      mapOf(
        "apiLevel" to Build.VERSION.SDK_INT,
        "targetSdk" to (ctx?.applicationInfo?.targetSdkVersion ?: 0),
        "manufacturer" to Build.MANUFACTURER,
        "model" to Build.MODEL,
        "policyAccessGranted" to (manager?.isNotificationPolicyAccessGranted == true),
        "currentFilter" to (manager?.currentInterruptionFilter ?: -1),
        "pulseLifeDndActive" to (prefs()?.getBoolean(KEY_ACTIVE, false) == true),
        "usesImplicitRule" to (ctx != null && usesImplicitRule(ctx)),
        "legacyRulePresent" to (prefs()?.getString(KEY_LEGACY_RULE_ID, null) != null)
      )
    }

    // true = screen is on/interactive, false = screen is off/locked.
    Function("isScreenInteractive") {
      val ctx = appContext.reactContext ?: return@Function null
      val pm = ctx.getSystemService(Context.POWER_SERVICE) as? PowerManager ?: return@Function null
      pm.isInteractive
    }

    AsyncFunction("openPolicyAccessSettings") {
      val ctx = appContext.reactContext ?: return@AsyncFunction false
      try {
        val intent = Intent(Settings.ACTION_NOTIFICATION_POLICY_ACCESS_SETTINGS).apply {
          addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        ctx.startActivity(intent)
        true
      } catch (ignored: Throwable) {
        false
      }
    }

    AsyncFunction("openSystemModeSettings") {
      val ctx = appContext.reactContext ?: return@AsyncFunction false
      // Do not pre-check with resolveActivity: on Android 11+ package visibility makes it return null for
      // system Settings screens even though startActivity works. Just try each one.
      val actions = listOf(
        "android.settings.ZEN_MODE_SETTINGS",
        "android.settings.ZEN_MODE_PRIORITY_SETTINGS",
        Settings.ACTION_NOTIFICATION_POLICY_ACCESS_SETTINGS,
        Settings.ACTION_SETTINGS
      )
      for (action in actions) {
        try {
          val intent = Intent(action).apply { addFlags(Intent.FLAG_ACTIVITY_NEW_TASK) }
          ctx.startActivity(intent)
          return@AsyncFunction true
        } catch (ignored: Throwable) {
          // try the next one
        }
      }
      false
    }

    AsyncFunction("enableFocusDnd") { allowStarredCalls: Boolean, allowRepeatCallers: Boolean ->
      val ctx = appContext.reactContext
      val manager = nm()
      if (ctx == null || manager == null) {
        return@AsyncFunction dndResult(false, "unsupported", "Android context or NotificationManager unavailable", "unsupported", null)
      }
      val implicit = usesImplicitRule(ctx)
      val mode = if (implicit) "zen_rule" else "interruption_filter"

      if (!manager.isNotificationPolicyAccessGranted) {
        return@AsyncFunction dndResult(false, mode, "Do Not Disturb access has not been granted to PulseLife", "no_permission", null)
      }

      try {
        removeLegacyRule(manager)
        val p = prefs()

        // Legacy (global) path only: remember what the user had so we can put it back.
        if (!implicit && p != null && !p.getBoolean(KEY_ACTIVE, false)) {
          val cur = manager.notificationPolicy
          p.edit()
            .putInt(KEY_PREV_FILTER, manager.currentInterruptionFilter)
            .putInt(KEY_PREV_CATEGORIES, cur.priorityCategories)
            .putInt(KEY_PREV_CALL_SENDERS, cur.priorityCallSenders)
            .putInt(KEY_PREV_MSG_SENDERS, cur.priorityMessageSenders)
            .putInt(KEY_PREV_EFFECTS, cur.suppressedVisualEffects)
            .apply()
        }
        p?.edit()?.putBoolean(KEY_ACTIVE, true)?.apply()

        // Explicit policy first: a default priority policy lets almost everything through and looks like
        // "nothing happened".
        var categories = NotificationManager.Policy.PRIORITY_CATEGORY_ALARMS
        if (allowStarredCalls) {
          categories = categories or NotificationManager.Policy.PRIORITY_CATEGORY_CALLS
        }
        if (allowRepeatCallers) {
          categories = categories or NotificationManager.Policy.PRIORITY_CATEGORY_REPEAT_CALLERS
        }
        val policy = NotificationManager.Policy(
          categories,
          NotificationManager.Policy.PRIORITY_SENDERS_STARRED,
          NotificationManager.Policy.PRIORITY_SENDERS_STARRED
        )
        manager.setNotificationPolicy(policy)
        manager.setInterruptionFilter(NotificationManager.INTERRUPTION_FILTER_PRIORITY)

        // Do not assume it worked: read the system state back (it can take a moment to apply).
        var applied = manager.currentInterruptionFilter
        var tries = 0
        while (
          (applied == NotificationManager.INTERRUPTION_FILTER_ALL ||
            applied == NotificationManager.INTERRUPTION_FILTER_UNKNOWN) && tries < 8
        ) {
          Thread.sleep(100)
          applied = manager.currentInterruptionFilter
          tries++
        }
        val ok = applied != NotificationManager.INTERRUPTION_FILTER_ALL &&
          applied != NotificationManager.INTERRUPTION_FILTER_UNKNOWN
        if (ok) {
          dndResult(true, mode, null, "ok", applied)
        } else {
          dndResult(
            false,
            mode,
            "Android accepted the request but Do Not Disturb is still off (current filter: $applied). " +
              "Some device makers block apps from changing it; check the status bar and system Do Not Disturb settings.",
            "not_applied",
            applied
          )
        }
      } catch (e: SecurityException) {
        dndResult(false, mode, "SecurityException: ${e.message}", "security_exception", null)
      } catch (e: Throwable) {
        dndResult(false, mode, "${e.javaClass.simpleName}: ${e.message}", "exception", null)
      }
    }

    // Always safe to call: it only undoes what PulseLife itself turned on.
    AsyncFunction("disableFocusDnd") {
      val ctx = appContext.reactContext
      val manager = nm()
      if (ctx == null || manager == null) {
        return@AsyncFunction false
      }
      try {
        removeLegacyRule(manager)
        val p = prefs()
        val wasActive = p?.getBoolean(KEY_ACTIVE, false) == true
        if (wasActive && manager.isNotificationPolicyAccessGranted) {
          if (usesImplicitRule(ctx)) {
            // Deactivates only PulseLife's own implicit rule; the user's other DND settings are untouched.
            manager.setInterruptionFilter(NotificationManager.INTERRUPTION_FILTER_ALL)
          } else {
            val categories = p!!.getInt(KEY_PREV_CATEGORIES, -1)
            if (categories != -1) {
              val callSenders = p.getInt(KEY_PREV_CALL_SENDERS, NotificationManager.Policy.PRIORITY_SENDERS_ANY)
              val msgSenders = p.getInt(KEY_PREV_MSG_SENDERS, NotificationManager.Policy.PRIORITY_SENDERS_ANY)
              val restored = if (Build.VERSION.SDK_INT >= 28) {
                NotificationManager.Policy(categories, callSenders, msgSenders, p.getInt(KEY_PREV_EFFECTS, 0))
              } else {
                NotificationManager.Policy(categories, callSenders, msgSenders)
              }
              manager.setNotificationPolicy(restored)
            }
            manager.setInterruptionFilter(
              p.getInt(KEY_PREV_FILTER, NotificationManager.INTERRUPTION_FILTER_ALL)
            )
          }
        }
        p?.edit()
          ?.putBoolean(KEY_ACTIVE, false)
          ?.remove(KEY_PREV_FILTER)
          ?.remove(KEY_PREV_CATEGORIES)
          ?.remove(KEY_PREV_CALL_SENDERS)
          ?.remove(KEY_PREV_MSG_SENDERS)
          ?.remove(KEY_PREV_EFFECTS)
          ?.apply()
        true
      } catch (ignored: Throwable) {
        false
      }
    }

    AsyncFunction("getIosFocusFilterActive") {
      mapOf("active" to false, "title" to null)
    }
  }
}
