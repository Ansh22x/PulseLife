import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo-modules-core';

export interface InterruptionCapabilities {
  platform: 'android' | 'ios' | 'web';
  nativeAvailable: boolean;
  apiLevel: number | null;
  requiresZenRule: boolean;
  canEnableSystemDnd: boolean;
  hasPolicyAccess: boolean;
  familyControlsEnabled: boolean;
  perAppAllowListApiAvailable: boolean;
}

export interface EnableFocusDndOptions {
  allowStarredCalls: boolean;
  allowRepeatCallers: boolean;
}

export interface DndResult {
  activated: boolean;
  mode: 'zen_rule' | 'interruption_filter' | 'unsupported';
  reason?: string;
}

export interface IosFocusFilterState {
  active: boolean;
  title: string | null;
}

interface NativeInterruptionModule {
  getCapabilities(): Promise<InterruptionCapabilities>;
  openPolicyAccessSettings(): Promise<boolean>;
  openSystemModeSettings(): Promise<boolean>;
  enableFocusDnd(allowStarredCalls: boolean, allowRepeatCallers: boolean): Promise<DndResult>;
  disableFocusDnd(): Promise<boolean>;
  getIosFocusFilterActive(): Promise<IosFocusFilterState>;
}

const NativeModule = requireOptionalNativeModule<NativeInterruptionModule>('PulseLifeInterruption');

export function isInterruptionNativeAvailable(): boolean {
  return NativeModule !== null;
}

export async function getInterruptionCapabilities(): Promise<InterruptionCapabilities> {
  if (NativeModule) {
    try {
      return await NativeModule.getCapabilities();
    } catch {
      // fall through to safe defaults
    }
  }
  return {
    platform: Platform.OS === 'android' ? 'android' : Platform.OS === 'ios' ? 'ios' : 'web',
    nativeAvailable: false,
    apiLevel: null,
    requiresZenRule: false,
    canEnableSystemDnd: false,
    hasPolicyAccess: false,
    familyControlsEnabled: false,
    perAppAllowListApiAvailable: false,
  };
}

export async function openPolicyAccessSettings(): Promise<boolean> {
  if (!NativeModule) return false;
  try {
    return await NativeModule.openPolicyAccessSettings();
  } catch {
    return false;
  }
}

export async function openSystemModeSettings(): Promise<boolean> {
  if (!NativeModule) return false;
  try {
    return await NativeModule.openSystemModeSettings();
  } catch {
    return false;
  }
}

export async function enableFocusDnd(options: EnableFocusDndOptions): Promise<DndResult> {
  if (!NativeModule) {
    return {
      activated: false,
      mode: 'unsupported',
      reason: 'Requires a native development build (not available in Expo Go).',
    };
  }
  try {
    return await NativeModule.enableFocusDnd(options.allowStarredCalls, options.allowRepeatCallers);
  } catch {
    return { activated: false, mode: 'unsupported', reason: 'Failed to enable system DND.' };
  }
}

export async function disableFocusDnd(): Promise<boolean> {
  if (!NativeModule) return false;
  try {
    return await NativeModule.disableFocusDnd();
  } catch {
    return false;
  }
}

export async function getIosFocusFilterActive(): Promise<IosFocusFilterState> {
  if (!NativeModule) return { active: false, title: null };
  try {
    return await NativeModule.getIosFocusFilterActive();
  } catch {
    return { active: false, title: null };
  }
}
