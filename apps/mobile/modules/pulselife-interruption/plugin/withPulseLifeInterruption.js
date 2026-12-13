const { withAndroidManifest } = require('@expo/config-plugins');

/**
 * Expo config plugin for PulseLifeInterruption.
 * Adds android.permission.ACCESS_NOTIFICATION_POLICY so users can grant Focus DND access.
 * Requires a native development build / prebuild (Expo Go will not load local native modules).
 */
module.exports = function withPulseLifeInterruption(config) {
  return withAndroidManifest(config, (cfg) => {
    const manifest = cfg.modResults.manifest;
    manifest['uses-permission'] = manifest['uses-permission'] || [];
    const perm = 'android.permission.ACCESS_NOTIFICATION_POLICY';
    const exists = manifest['uses-permission'].some(
      (item) => item?.$?.['android:name'] === perm
    );
    if (!exists) {
      manifest['uses-permission'].push({
        $: { 'android:name': perm },
      });
    }
    return cfg;
  });
};
