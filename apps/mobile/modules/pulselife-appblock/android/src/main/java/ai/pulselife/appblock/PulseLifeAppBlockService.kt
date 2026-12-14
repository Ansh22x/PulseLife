package ai.pulselife.appblock

import android.accessibilityservice.AccessibilityService
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.telecom.TelecomManager
import android.view.accessibility.AccessibilityEvent
import org.json.JSONArray
import org.json.JSONObject

class PulseLifeAppBlockService : AccessibilityService() {

  companion object {
    const val PREFS_NAME = "pulselife_appblock_prefs"
    const val KEY_ACTIVE = "blocking_active"
    const val KEY_BLOCKED_PACKAGES = "blocked_packages_json"
    const val KEY_EMERGENCY_PKG = "emergency_pkg"
    const val KEY_EMERGENCY_UNTIL_MS = "emergency_until_ms"
    const val KEY_ATTEMPTS_JSON = "blocked_attempts_json"

    private val STATIC_NEVER_BLOCK = setOf(
      "ai.pulselife.app",
      "com.android.systemui",
      "com.android.settings",
      "com.android.dialer",
      "com.google.android.dialer",
      "com.samsung.android.dialer",
      "com.samsung.android.incallui",
      "com.android.incallui",
      "com.android.phone",
      "com.android.server.telecom",
      "com.android.emergency",
      "com.google.android.apps.nexuslauncher",
      "com.sec.android.app.launcher",
      "com.miui.home",
      "com.oppo.launcher",
      "com.oneplus.launcher",
      "com.android.launcher3"
    )
  }

  private var lastBlockedPkg: String? = null
  private var lastBlockedAtMs: Long = 0L

  override fun onAccessibilityEvent(event: AccessibilityEvent?) {
    if (event == null || event.eventType != AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED) return
    val pkg = event.packageName?.toString()?.trim() ?: return
    if (pkg.isEmpty()) return

    val prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
    if (!prefs.getBoolean(KEY_ACTIVE, false)) return

    if (isNeverBlock(pkg)) return

    val now = System.currentTimeMillis()
    val emergencyPkg = prefs.getString(KEY_EMERGENCY_PKG, null)
    val emergencyUntil = prefs.getLong(KEY_EMERGENCY_UNTIL_MS, 0L)
    if (emergencyPkg == pkg && now < emergencyUntil) return

    val blockedJson = prefs.getString(KEY_BLOCKED_PACKAGES, "[]") ?: "[]"
    val blockedSet = parseStringSet(blockedJson)
    if (!blockedSet.contains(pkg)) return

    // Debounce duplicate window events within 1200ms for the same package
    if (pkg == lastBlockedPkg && now - lastBlockedAtMs < 1200L) return
    lastBlockedPkg = pkg
    lastBlockedAtMs = now

    recordAttempt(prefs, pkg, now)

    performGlobalAction(GLOBAL_ACTION_HOME)

    val appLabel = resolveAppLabel(pkg)
    val uri = Uri.Builder()
      .scheme("pulselife")
      .authority("blocked")
      .appendQueryParameter("pkg", pkg)
      .appendQueryParameter("label", appLabel)
      .build()

    val launchIntent = Intent(Intent.ACTION_VIEW, uri).apply {
      addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP)
      setPackage(packageName)
    }
    try {
      startActivity(launchIntent)
    } catch (_: Throwable) {
      // Fallback: if deep link activity resolution fails, stay on Home screen.
    }
  }

  override fun onInterrupt() {
    // No-op
  }

  private fun isNeverBlock(pkg: String): Boolean {
    val lower = pkg.lowercase()
    if (lower == packageName.lowercase()) return true
    if (STATIC_NEVER_BLOCK.contains(lower)) return true
    if (lower.contains("incallui") || lower.contains("telecom") || lower.contains("emergency")) return true

    try {
      val telecom = getSystemService(Context.TELECOM_SERVICE) as? TelecomManager
      val dialer = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) telecom?.defaultDialerPackage else null
      if (!dialer.isNullOrEmpty() && dialer.equals(pkg, ignoreCase = true)) return true
    } catch (_: Throwable) {
    }

    try {
      val homeIntent = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME)
      val resolved = packageManager.resolveActivity(homeIntent, PackageManager.MATCH_DEFAULT_ONLY)
      val launcherPkg = resolved?.activityInfo?.packageName
      if (!launcherPkg.isNullOrEmpty() && launcherPkg.equals(pkg, ignoreCase = true)) return true
    } catch (_: Throwable) {
    }

    return false
  }

  private fun resolveAppLabel(pkg: String): String {
    return try {
      val info = packageManager.getApplicationInfo(pkg, 0)
      packageManager.getApplicationLabel(info).toString()
    } catch (_: Throwable) {
      pkg
    }
  }

  private fun parseStringSet(jsonStr: String): Set<String> {
    return try {
      val arr = JSONArray(jsonStr)
      val out = HashSet<String>(arr.length())
      for (i in 0 until arr.length()) {
        val item = arr.optString(i, "")
        if (item.isNotEmpty()) out.add(item)
      }
      out
    } catch (_: Throwable) {
      emptySet()
    }
  }

  private fun recordAttempt(prefs: android.content.SharedPreferences, pkg: String, nowMs: Long) {
    try {
      val existing = prefs.getString(KEY_ATTEMPTS_JSON, "[]") ?: "[]"
      val arr = JSONArray(existing)
      val entry = JSONObject().apply {
        put("packageName", pkg)
        put("appName", resolveAppLabel(pkg))
        put("attemptedAtMs", nowMs)
      }
      arr.put(entry)
      // Keep bounded to last 200 events in SharedPreferences
      val trimmed = if (arr.length() > 200) {
        val next = JSONArray()
        for (i in (arr.length() - 200) until arr.length()) {
          next.put(arr.get(i))
        }
        next
      } else {
        arr
      }
      prefs.edit().putString(KEY_ATTEMPTS_JSON, trimmed.toString()).apply()
    } catch (_: Throwable) {
    }
  }
}
