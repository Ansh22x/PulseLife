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

export type DndFailureCode =
  | 'ok'
  | 'no_permission'
  | 'not_applied'
  | 'security_exception'
  | 'exception'
  | 'unsupported'
  | 'bridge_error';

export interface DndResult {
  activated: boolean;
  mode: 'zen_rule' | 'interruption_filter' | 'unsupported';
  /** Human-readable explanation when activated is false (includes the real native error text). */
  reason?: string;
  /** Machine-readable outcome so the UI can offer the right fix. */
  code?: DndFailureCode;
  /** NotificationManager interruption filter read back after enabling (1 all, 2 priority, 3 none, 4 alarms). */
  appliedFilter?: number | null;
}

export interface InterruptionDiagnostics {
  apiLevel: number;
  targetSdk: number;
  manufacturer: string;
  model: string;
  policyAccessGranted: boolean;
  currentFilter: number;
  pulseLifeDndActive: boolean;
  usesImplicitRule: boolean;
  legacyRulePresent: boolean;
}

export function interruptionFilterLabel(filter: number | null | undefined): string {
  switch (filter) {
    case 1:
      return 'All (Do Not Disturb off)';
    case 2:
      return 'Priority only';
    case 3:
      return 'Total silence';
    case 4:
      return 'Alarms only';
    case 0:
      return 'Unknown';
    default:
      return 'n/a';
  }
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
  getDiagnostics(): Promise<InterruptionDiagnostics>;
  isScreenInteractive(): boolean | null;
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
      code: 'unsupported',
      reason: 'Requires a native development build (not available in Expo Go).',
    };
  }
  try {
    return await NativeModule.enableFocusDnd(options.allowStarredCalls, options.allowRepeatCallers);
  } catch (e) {
    // Never hide the real cause: this used to return a generic "Failed to enable system DND".
    const detail = e instanceof Error ? `${e.name}: ${e.message}` : String(e);
    return {
      activated: false,
      mode: 'unsupported',
      code: 'bridge_error',
      reason: `Native call failed: ${detail}. If you just added or changed the native module, rebuild the app (npx expo prebuild --clean && npx expo run:android).`,
    };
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

/** Android: is the screen on? null when unknown (iOS, web, or no native module). Synchronous on purpose. */
export function isScreenInteractive(): boolean | null {
  if (!NativeModule || typeof NativeModule.isScreenInteractive !== 'function') return null;
  try {
    const v = NativeModule.isScreenInteractive();
    return typeof v === 'boolean' ? v : null;
  } catch {
    return null;
  }
}

export async function getInterruptionDiagnostics(): Promise<InterruptionDiagnostics | null> {
  if (!NativeModule || typeof NativeModule.getDiagnostics !== 'function') return null;
  try {
    return await NativeModule.getDiagnostics();
  } catch {
    return null;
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
