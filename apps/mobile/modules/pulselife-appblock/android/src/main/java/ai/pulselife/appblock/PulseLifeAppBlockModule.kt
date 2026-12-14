package ai.pulselife.appblock

import android.accessibilityservice.AccessibilityServiceInfo
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.view.accessibility.AccessibilityManager
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import org.json.JSONArray

class PulseLifeAppBlockModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("PulseLifeAppBlock")

    Function("isAccessibilityEnabled") {
      val ctx = appContext.reactContext ?: return@Function false
      isServiceEnabled(ctx)
    }

    Function("openAccessibilitySettings") {
      val ctx = appContext.reactContext ?: return@Function false
      val intent = Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS).apply {
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      }
      ctx.startActivity(intent)
      true
    }

    Function("openAppDetailsSettings") {
      val ctx = appContext.reactContext ?: return@Function false
      val intent = Intent(
        Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
        Uri.fromParts("package", ctx.packageName, null)
      ).apply {
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      }
      ctx.startActivity(intent)
      true
    }

    Function("getLaunchableApps") {
      val ctx = appContext.reactContext ?: return@Function emptyList<Map<String, String>>()
      val pm = ctx.packageManager
      val mainIntent = Intent(Intent.ACTION_MAIN, null).apply {
        addCategory(Intent.CATEGORY_LAUNCHER)
      }
      val resolved = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
        pm.queryIntentActivities(mainIntent, PackageManager.ResolveInfoFlags.of(0L))
      } else {
        @Suppress("DEPRECATION")
        pm.queryIntentActivities(mainIntent, 0)
      }
      val seen = HashSet<String>()
      val apps = ArrayList<Map<String, String>>()
      for (ri in resolved) {
        val pkg = ri.activityInfo?.packageName ?: continue
        if (pkg == ctx.packageName || seen.contains(pkg)) continue
        seen.add(pkg)
        val label = ri.loadLabel(pm)?.toString() ?: pkg
        apps.add(mapOf("packageName" to pkg, "appName" to label))
      }
      apps.sortBy { it["appName"]?.lowercase() ?: "" }
      apps
    }

    Function("setBlockingState") { active: Boolean, blockedPackages: List<String> ->
      val ctx = appContext.reactContext ?: return@Function false
      val prefs = ctx.getSharedPreferences(PulseLifeAppBlockService.PREFS_NAME, Context.MODE_PRIVATE)
      val arr = JSONArray()
      for (pkg in blockedPackages) {
        if (pkg.isNotBlank()) arr.put(pkg.trim())
      }
      prefs.edit()
        .putBoolean(PulseLifeAppBlockService.KEY_ACTIVE, active)
        .putString(PulseLifeAppBlockService.KEY_BLOCKED_PACKAGES, arr.toString())
        .apply()
      true
    }

    Function("setEmergencyAllow") { packageName: String?, untilMs: Double ->
      val ctx = appContext.reactContext ?: return@Function false
      val prefs = ctx.getSharedPreferences(PulseLifeAppBlockService.PREFS_NAME, Context.MODE_PRIVATE)
      prefs.edit()
        .putString(PulseLifeAppBlockService.KEY_EMERGENCY_PKG, packageName)
        .putLong(PulseLifeAppBlockService.KEY_EMERGENCY_UNTIL_MS, untilMs.toLong())
        .apply()
      true
    }

    Function("drainBlockedAttempts") {
      val ctx = appContext.reactContext ?: return@Function emptyList<Map<String, Any>>()
      val prefs = ctx.getSharedPreferences(PulseLifeAppBlockService.PREFS_NAME, Context.MODE_PRIVATE)
      val raw = prefs.getString(PulseLifeAppBlockService.KEY_ATTEMPTS_JSON, "[]") ?: "[]"
      prefs.edit().putString(PulseLifeAppBlockService.KEY_ATTEMPTS_JSON, "[]").apply()
      val out = ArrayList<Map<String, Any>>()
      try {
        val arr = JSONArray(raw)
        for (i in 0 until arr.length()) {
          val obj = arr.optJSONObject(i) ?: continue
          out.add(
            mapOf(
              "packageName" to obj.optString("packageName", ""),
              "appName" to obj.optString("appName", ""),
              "attemptedAtMs" to obj.optLong("attemptedAtMs", 0L)
            )
          )
        }
      } catch (_: Throwable) {
      }
      out
    }

    Function("getSdkInt") {
      Build.VERSION.SDK_INT
    }
  }

  private fun isServiceEnabled(ctx: Context): Boolean {
    val am = ctx.getSystemService(Context.ACCESSIBILITY_SERVICE) as? AccessibilityManager ?: return false
    val expected = ComponentName(ctx, PulseLifeAppBlockService::class.java)
    val enabled = am.getEnabledAccessibilityServiceList(AccessibilityServiceInfo.FEEDBACK_ALL_MASK)
    for (info in enabled) {
      val si = info.resolveInfo?.serviceInfo ?: continue
      if (si.packageName == expected.packageName && si.name == expected.className) {
        return true
      }
    }
    return false
  }
}
