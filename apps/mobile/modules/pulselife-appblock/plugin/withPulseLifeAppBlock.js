const { withAndroidManifest, withDangerousMod, withStringsXml, AndroidConfig } = require('@expo/config-plugins');
const fs = require('fs');
const path = require('path');

/**
 * Expo config plugin for PulseLifeAppBlock.
 * - Adds <queries> for MAIN + LAUNCHER apps (narrower than QUERY_ALL_PACKAGES).
 * - Registers PulseLifeAppBlockService (BIND_ACCESSIBILITY_SERVICE).
 * - Writes res/xml/pulselife_appblock_service.xml and description string.
 */
module.exports = function withPulseLifeAppBlock(config) {
  config = withStringsXml(config, (cfg) => {
    cfg.modResults = AndroidConfig.Strings.setStringItem(
      [
        {
          $: { name: 'pulselife_appblock_service_description' },
          _: 'PulseLife Focus App Blocker checks only the foreground app package name during active Focus/Study sessions or timed blocks so chosen distracting apps can be redirected back to your session. Nothing is sent off your device.',
        },
      ],
      cfg.modResults
    );
    return cfg;
  });

  config = withDangerousMod(config, [
    'android',
    async (cfg) => {
      const xmlDir = path.join(cfg.modRequest.platformProjectRoot, 'app', 'src', 'main', 'res', 'xml');
      fs.mkdirSync(xmlDir, { recursive: true });
      fs.writeFileSync(
        path.join(xmlDir, 'pulselife_appblock_service.xml'),
        `<accessibility-service xmlns:android="http://schemas.android.com/apk/res/android"
    android:accessibilityEventTypes="typeWindowStateChanged"
    android:accessibilityFeedbackType="feedbackGeneric"
    android:accessibilityFlags="flagReportViewIds|flagRetrieveInteractiveWindows"
    android:canRetrieveWindowContent="false"
    android:description="@string/pulselife_appblock_service_description"
    android:notificationTimeout="50" />
`,
        'utf8'
      );
      return cfg;
    },
  ]);

  return withAndroidManifest(config, (cfg) => {
    const manifest = cfg.modResults.manifest;

    // 1. Add <queries> for launchable apps (never QUERY_ALL_PACKAGES)
    manifest.queries = manifest.queries || [];
    const hasLauncherQuery = manifest.queries.some((q) =>
      (q.intent || []).some(
        (i) =>
          (i.action || []).some((a) => a?.$?.['android:name'] === 'android.intent.action.MAIN') &&
          (i.category || []).some((c) => c?.$?.['android:name'] === 'android.intent.category.LAUNCHER')
      )
    );
    if (!hasLauncherQuery) {
      manifest.queries.push({
        intent: [
          {
            action: [{ $: { 'android:name': 'android.intent.action.MAIN' } }],
            category: [{ $: { 'android:name': 'android.intent.category.LAUNCHER' } }],
          },
        ],
      });
    }

    // 2. Register AccessibilityService
    const app = AndroidConfig.Manifest.getMainApplicationOrThrow(cfg.modResults);
    app.service = app.service || [];
    const serviceName = 'ai.pulselife.appblock.PulseLifeAppBlockService';
    const hasService = app.service.some((s) => s?.$?.['android:name'] === serviceName);
    if (!hasService) {
      app.service.push({
        $: {
          'android:name': serviceName,
          'android:label': 'PulseLife Focus App Blocker',
          'android:permission': 'android.permission.BIND_ACCESSIBILITY_SERVICE',
          'android:exported': 'true',
        },
        'intent-filter': [
          {
            action: [{ $: { 'android:name': 'android.accessibilityservice.AccessibilityService' } }],
          },
        ],
        'meta-data': [
          {
            $: {
              'android:name': 'android.accessibilityservice',
              'android:resource': '@xml/pulselife_appblock_service',
            },
          },
        ],
      });
    }

    return cfg;
  });
};
