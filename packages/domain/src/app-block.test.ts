import { describe, expect, it } from 'vitest';
import {
  EMERGENCY_ALLOW_MINUTES,
  EMERGENCY_WAIT_SECONDS,
  filterBlockablePackages,
  isEmergencyAllowActive,
  isNeverBlockPackage,
} from './app-block';

describe('App Blocking domain rules', () => {
  it('never blocks PulseLife, SystemUI, Settings, dialers, launchers, or emergency apps', () => {
    expect(isNeverBlockPackage('ai.pulselife.app')).toBe(true);
    expect(isNeverBlockPackage('com.android.systemui')).toBe(true);
    expect(isNeverBlockPackage('com.android.settings')).toBe(true);
    expect(isNeverBlockPackage('com.google.android.dialer')).toBe(true);
    expect(isNeverBlockPackage('com.samsung.android.incallui')).toBe(true);
    expect(isNeverBlockPackage('com.android.emergency')).toBe(true);
    expect(isNeverBlockPackage('com.instagram.android')).toBe(false);

    expect(
      filterBlockablePackages([
        'ai.pulselife.app',
        'com.android.settings',
        'com.instagram.android',
        'com.instagram.android',
        'com.google.android.youtube',
      ])
    ).toEqual(['com.instagram.android', 'com.google.android.youtube']);
  });

  it('enforces emergency access timing (30s wait, 5m allow)', () => {
    expect(EMERGENCY_WAIT_SECONDS).toBe(30);
    expect(EMERGENCY_ALLOW_MINUTES).toBe(5);
    const until = new Date(1_700_000_000_000 + 5 * 60 * 1000).toISOString();
    expect(isEmergencyAllowActive('com.instagram.android', until, 'com.instagram.android', 1_700_000_060_000)).toBe(true);
    expect(isEmergencyAllowActive('com.instagram.android', until, 'com.google.android.youtube', 1_700_000_060_000)).toBe(false);
    expect(isEmergencyAllowActive('com.instagram.android', until, 'com.instagram.android', 1_700_000_400_000)).toBe(false);
  });
});
