package ai.pulselife.interruption

import android.app.AutomaticZenRule
import android.app.NotificationManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.service.notification.Condition
import android.service.notification.ZenPolicy
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

private const val PREFS_NAME = "pulselife_interruption_prefs"
private const val KEY_RULE_ID = "zen_rule_id"
private const val KEY_PREV_FILTER = "prev_interruption_filter"
private const val KEY_DID_SET_FILTER = "did_set_filter"

class PulseLifeInterruptionModule : Module() {
  private fun nm(): NotificationManager? {
    val ctx = appContext.reactContext ?: return null
    return ctx.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
  }

  private fun prefs() =
    appContext.reactContext?.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

  override fun definition() = ModuleDefinition {
    Name("PulseLifeInterruption")

    AsyncFunction("getCapabilities") {
      val manager = nm()
      val granted = manager?.isNotificationPolicyAccessGranted == true
      mapOf(
        "platform" to "android",
        "nativeAvailable" to true,
        "apiLevel" to Build.VERSION.SDK_INT,
        "requiresZenRule" to (Build.VERSION.SDK_INT >= 35),
        "canEnableSystemDnd" to true,
        "hasPolicyAccess" to granted,
        "familyControlsEnabled" to false,
        "perAppAllowListApiAvailable" to false
      )
    }

    AsyncFunction("openPolicyAccessSettings") {
      val ctx = appContext.reactContext ?: return@AsyncFunction false
      val intent = Intent(Settings.ACTION_NOTIFICATION_POLICY_ACCESS_SETTINGS).apply {
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      }
      ctx.startActivity(intent)
      true
    }

    AsyncFunction("openSystemModeSettings") {
      val ctx = appContext.reactContext ?: return@AsyncFunction false
      val candidates = listOf(
        Intent("android.settings.ZEN_MODE_PRIORITY_SETTINGS"),
        Intent(Settings.ACTION_NOTIFICATION_POLICY_ACCESS_SETTINGS),
        Intent(Settings.ACTION_SETTINGS)
      )
      for (intent in candidates) {
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        if (intent.resolveActivity(ctx.packageManager) != null) {
          ctx.startActivity(intent)
          return@AsyncFunction true
        }
      }
      false
    }

    AsyncFunction("enableFocusDnd") { allowStarredCalls: Boolean, allowRepeatCallers: Boolean ->
      val ctx = appContext.reactContext
      val manager = nm()
      if (ctx == null || manager == null) {
        return@AsyncFunction mapOf("activated" to false, "mode" to "unsupported", "reason" to "Missing Android context")
      }
      if (!manager.isNotificationPolicyAccessGranted) {
        return@AsyncFunction mapOf(
          "activated" to false,
          "mode" to (if (Build.VERSION.SDK_INT >= 35) "zen_rule" else "interruption_filter"),
          "reason" to "Do Not Disturb policy access not granted"
        )
      }

      if (Build.VERSION.SDK_INT >= 35) {
        val policyBuilder = ZenPolicy.Builder()
          .allowAlarms(true)
          .allowMedia(false)
          .allowSystem(false)
          .allowReminders(false)
          .allowEvents(false)
          .allowMessages(ZenPolicy.PEOPLE_TYPE_NONE)

        if (allowStarredCalls) {
          policyBuilder.allowCalls(ZenPolicy.PEOPLE_TYPE_STARRED)
        } else {
          policyBuilder.allowCalls(ZenPolicy.PEOPLE_TYPE_NONE)
        }
        policyBuilder.allowRepeatCallers(allowRepeatCallers)

        val ruleUri = Uri.parse("pulselife://focus-rule")
        val rule = AutomaticZenRule.Builder("PulseLife Focus", ruleUri)
          .setInterruptionFilter(NotificationManager.INTERRUPTION_FILTER_PRIORITY)
          .setZenPolicy(policyBuilder.build())
          .setEnabled(true)
          .setOwner(ComponentName(ctx.packageName, ctx.packageName + ".MainActivity"))
          .build()

        val existingId = prefs()?.getString(KEY_RULE_ID, null)
        val ruleId = if (existingId != null && manager.updateAutomaticZenRule(existingId, rule)) {
          existingId
        } else {
          manager.addAutomaticZenRule(rule)
        }

        if (ruleId != null) {
          prefs()?.edit()?.putString(KEY_RULE_ID, ruleId)?.apply()
          manager.setAutomaticZenRuleState(
            ruleId,
            Condition(ruleUri, "PulseLife Focus Active", Condition.STATE_TRUE)
          )
          return@AsyncFunction mapOf("activated" to true, "mode" to "zen_rule")
        }
        return@AsyncFunction mapOf("activated" to false, "mode" to "zen_rule", "reason" to "Could not activate AutomaticZenRule")
      } else {
        val p = prefs()
        if (p != null && !p.getBoolean(KEY_DID_SET_FILTER, false)) {
          p.edit()
            .putInt(KEY_PREV_FILTER, manager.currentInterruptionFilter)
            .putBoolean(KEY_DID_SET_FILTER, true)
            .apply()
        }

        var categories = NotificationManager.Policy.PRIORITY_CATEGORY_ALARMS
        if (allowStarredCalls) {
          categories = categories or NotificationManager.Policy.PRIORITY_CATEGORY_CALLS
        }
        if (allowRepeatCallers) {
          categories = categories or NotificationManager.Policy.PRIORITY_CATEGORY_REPEAT_CALLERS
        }

        val callSenders = if (allowStarredCalls) {
          NotificationManager.Policy.PRIORITY_SENDERS_STARRED
        } else {
          NotificationManager.Policy.PRIORITY_SENDERS_ANY
        }

        manager.notificationPolicy = NotificationManager.Policy(
          categories,
          callSenders,
          NotificationManager.Policy.PRIORITY_SENDERS_STARRED
        )
        manager.setInterruptionFilter(NotificationManager.INTERRUPTION_FILTER_PRIORITY)
        return@AsyncFunction mapOf("activated" to true, "mode" to "interruption_filter")
      }
    }

    AsyncFunction("disableFocusDnd") {
      val manager = nm() ?: return@AsyncFunction false
      val p = prefs()

      if (Build.VERSION.SDK_INT >= 35) {
        val ruleId = p?.getString(KEY_RULE_ID, null)
        if (ruleId != null) {
          try {
            val ruleUri = Uri.parse("pulselife://focus-rule")
            manager.setAutomaticZenRuleState(
              ruleId,
              Condition(ruleUri, "PulseLife Focus Ended", Condition.STATE_FALSE)
            )
            manager.removeAutomaticZenRule(ruleId)
          } catch (_: Throwable) {
          }
          p?.edit()?.remove(KEY_RULE_ID)?.apply()
        }
      }

      if (p?.getBoolean(KEY_DID_SET_FILTER, false) == true) {
        if (manager.isNotificationPolicyAccessGranted) {
          val prev = p.getInt(KEY_PREV_FILTER, NotificationManager.INTERRUPTION_FILTER_ALL)
          manager.setInterruptionFilter(prev)
        }
        p.edit().putBoolean(KEY_DID_SET_FILTER, false).remove(KEY_PREV_FILTER).apply()
      }

      true
    }

    AsyncFunction("getIosFocusFilterActive") {
      mapOf("active" to false, "title" to null)
    }
  }
}
