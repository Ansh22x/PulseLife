import {
  accessibilityAppBlockerBackend,
  AppBlockerBackend,
  AppBlockerCapabilities,
  InstalledLaunchableApp,
} from '../modules/pulselife-appblock/src';
import {
  getAppBlockSettingsLocal,
  isAppBlockingActiveNow,
  recordBlockedAttemptLocal,
} from './sqlite-appblock';

let currentBackend: AppBlockerBackend = accessibilityAppBlockerBackend;

/** Allows swapping the blocker backend (e.g. UsageStats + Overlay or test mock). */
export function setAppBlockerBackend(backend: AppBlockerBackend) {
  currentBackend = backend;
}

export function getAppBlockerBackend(): AppBlockerBackend {
  return currentBackend;
}

export function getAppBlockerCapabilities(): AppBlockerCapabilities {
  return currentBackend.getCapabilities();
}

export function listInstalledLaunchableApps(): InstalledLaunchableApp[] {
  return currentBackend.getLaunchableApps();
}

export function syncAppBlockerWithState(hasActiveSession: boolean, nowMs: number = Date.now()): {
  active: boolean;
  blockedPackages: string[];
  manualRemainingS: number;
} {
  const state = isAppBlockingActiveNow(hasActiveSession, nowMs);
  const st = getAppBlockSettingsLocal();
  const emergencyUntilMs = st.activeEmergencyUntil ? Date.parse(st.activeEmergencyUntil) : 0;
  currentBackend.setEmergencyAllow(st.activeEmergencyPkg, Number.isFinite(emergencyUntilMs) ? emergencyUntilMs : 0);
  currentBackend.setBlockingState(state.active, state.blockedPackages);
  return state;
}

export function drainNativeBlockedAttemptsIntoDb(sessionId: string | null): number {
  const drained = currentBackend.drainBlockedAttempts();
  for (const item of drained) {
    if (!item.packageName) continue;
    recordBlockedAttemptLocal({
      sessionId,
      packageName: item.packageName,
      appName: item.appName,
      attemptedAtIso:
        item.attemptedAtMs > 0 ? new Date(item.attemptedAtMs).toISOString() : new Date().toISOString(),
    });
  }
  return drained.length;
}
