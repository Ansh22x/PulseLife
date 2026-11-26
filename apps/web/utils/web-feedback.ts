export async function initializeNativeAppLifecycle(_opts?: {
  onBackPress?: () => boolean;
  onResume?: () => void;
}) {
  // Web-only no-op; native lifecycle handled in apps/mobile via Expo Router & AppState
}

export async function hapticImpact(style: 'light' | 'medium' | 'heavy' = 'medium') {
  if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
    const ms = style === 'light' ? 10 : style === 'heavy' ? 30 : 20;
    try { navigator.vibrate(ms); } catch {}
  }
}

export async function hapticSuccess() {
  if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
    try { navigator.vibrate([15, 30, 20]); } catch {}
  }
}

export async function hapticWarning() {
  if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
    try { navigator.vibrate([30, 40, 30]); } catch {}
  }
}

export async function hapticSelection() {
  await hapticImpact('light');
}

export async function hapticTimerAlert() {
  if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
    try { navigator.vibrate([200, 100, 200, 100, 300]); } catch {}
  }
}

export async function requestNotificationPermissions(): Promise<boolean> {
  if (typeof Notification === 'undefined') return false;
  if (Notification.permission === 'granted') return true;
  if (Notification.permission !== 'denied') {
    const perm = await Notification.requestPermission();
    return perm === 'granted';
  }
  return false;
}

export async function scheduleRestTimerNotification(_seconds: number, _exerciseName?: string) {}
export async function cancelRestTimerNotification() {}
export async function scheduleDailyReminders() { return true; }
export async function cancelAllReminders() {}
