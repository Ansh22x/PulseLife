import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo-modules-core';

export interface InstalledLaunchableApp {
  packageName: string;
  appName: string;
}

export interface NativeBlockedAttempt {
  packageName: string;
  appName: string;
  attemptedAtMs: number;
}

export interface AppBlockerCapabilities {
  available: boolean;
  platform: 'android' | 'ios' | 'other';
  accessibilityEnabled: boolean;
  sdkInt: number;
  iosFamilyControlsEntitled: boolean;
}

export interface AppBlockerBackend {
  getCapabilities(): AppBlockerCapabilities;
  getLaunchableApps(): InstalledLaunchableApp[];
  setBlockingState(active: boolean, blockedPackages: string[]): boolean;
  setEmergencyAllow(packageName: string | null, untilMs: number): boolean;
  drainBlockedAttempts(): NativeBlockedAttempt[];
  openAccessibilitySettings(): boolean;
  openAppDetailsSettings(): boolean;
}

interface NativeAppBlockShape {
  isAccessibilityEnabled?: () => boolean;
  openAccessibilitySettings?: () => boolean;
  openAppDetailsSettings?: () => boolean;
  getLaunchableApps?: () => InstalledLaunchableApp[];
  setBlockingState?: (active: boolean, blockedPackages: string[]) => boolean;
  setEmergencyAllow?: (packageName: string | null, untilMs: number) => boolean;
  drainBlockedAttempts?: () => NativeBlockedAttempt[];
  getSdkInt?: () => number;
  isFamilyControlsEntitled?: () => boolean;
  applyIosShield?: (active: boolean) => boolean;
}

function getNative(): NativeAppBlockShape | null {
  try {
    return requireOptionalNativeModule<NativeAppBlockShape>('PulseLifeAppBlock');
  } catch {
    return null;
  }
}

export const accessibilityAppBlockerBackend: AppBlockerBackend = {
  getCapabilities(): AppBlockerCapabilities {
    const mod = getNative();
    if (Platform.OS === 'android') {
      return {
        available: Boolean(mod),
        platform: 'android',
        accessibilityEnabled: Boolean(mod?.isAccessibilityEnabled?.()),
        sdkInt: mod?.getSdkInt?.() ?? 0,
        iosFamilyControlsEntitled: false,
      };
    }
    if (Platform.OS === 'ios') {
      return {
        available: Boolean(mod?.isFamilyControlsEntitled?.()),
        platform: 'ios',
        accessibilityEnabled: false,
        sdkInt: 0,
        iosFamilyControlsEntitled: Boolean(mod?.isFamilyControlsEntitled?.()),
      };
    }
    return {
      available: false,
      platform: 'other',
      accessibilityEnabled: false,
      sdkInt: 0,
      iosFamilyControlsEntitled: false,
    };
  },

  getLaunchableApps(): InstalledLaunchableApp[] {
    const mod = getNative();
    if (!mod?.getLaunchableApps) return [];
    try {
      return mod.getLaunchableApps();
    } catch {
      return [];
    }
  },

  setBlockingState(active: boolean, blockedPackages: string[]): boolean {
    const mod = getNative();
    if (Platform.OS === 'ios') {
      return Boolean(mod?.applyIosShield?.(active));
    }
    return Boolean(mod?.setBlockingState?.(active, blockedPackages));
  },

  setEmergencyAllow(packageName: string | null, untilMs: number): boolean {
    const mod = getNative();
    return Boolean(mod?.setEmergencyAllow?.(packageName, untilMs));
  },

  drainBlockedAttempts(): NativeBlockedAttempt[] {
    const mod = getNative();
    if (!mod?.drainBlockedAttempts) return [];
    try {
      return mod.drainBlockedAttempts();
    } catch {
      return [];
    }
  },

  openAccessibilitySettings(): boolean {
    const mod = getNative();
    return Boolean(mod?.openAccessibilitySettings?.());
  },

  openAppDetailsSettings(): boolean {
    const mod = getNative();
    return Boolean(mod?.openAppDetailsSettings?.());
  },
};
